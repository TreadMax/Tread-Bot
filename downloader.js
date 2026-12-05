'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const { ensureFfmpeg, getInfo: getFfmpegInfo } = require('./src/media/ffmpeg');
const { JobQueue } = require('./src/downloader/queue');
const { assertPublicUrl } = require('./src/utils/safeFetch');
const { cleanupOldDirectories } = require('./src/utils/files');

// All tunables are env-driven so a panel user can change them without code.
const MAX_MB = Number(process.env.DL_MAX_MB) || 64;
const DOWNLOAD_TIMEOUT_MS = Number(process.env.DL_TIMEOUT_MS) || 3 * 60 * 1000;
const FORMAT_LIST_TIMEOUT_MS = Number(process.env.DL_FORMAT_TIMEOUT_MS) || 60 * 1000;
const MAX_STDOUT_BYTES = 64 * 1024 * 1024;
const MAX_STDERR_BYTES = 1024 * 1024;
const BINARY_MAX_AGE_MS = (Number(process.env.YTDLP_MAX_AGE_HOURS) || 72) * 3600 * 1000;
const CONCURRENCY = Math.max(1, Number(process.env.DL_CONCURRENCY) || 2);
const PROGRESS_EVERY_MS = Number(process.env.DL_PROGRESS_EVERY_MS) || 5000;
const STALE_JOB_HOURS = Number(process.env.DL_STALE_JOB_HOURS) || 6;

const COOKIES_FILE = process.env.COOKIES_FILE || path.join(__dirname, 'cookies.txt');
const PROXY = process.env.YTDLP_PROXY || '';
const BIN_DIR = path.join(__dirname, 'bin');
const WORK_DIR = path.join(__dirname, 'downloads');
const TMP_DIR = path.join(WORK_DIR, '.tmp');

const ALLOWED_HOSTS = [
    'youtube.com', 'youtu.be',
    'tiktok.com',
    'instagram.com',
    'facebook.com', 'fb.watch',
    'twitter.com', 'x.com',
    'reddit.com', 'redd.it',
    'pinterest.com', 'pin.it',
    'snapchat.com',
    'soundcloud.com',
    'vimeo.com',
    'twitch.tv',
    'threads.net', 'threads.com'
];

const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const BIN_PATH = process.env.YTDLP_PATH || path.join(BIN_DIR, exeName);

const QUEUE = new JobQueue({ concurrency: CONCURRENCY });
const activeDirs = new Set();

fs.mkdirSync(WORK_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });
fs.mkdirSync(BIN_DIR, { recursive: true });
process.env.TMPDIR = TMP_DIR;

let ffmpegAvailable = null;
let ffmpegDir = null;

function findUrl(text) {
    const match = String(text || '').match(/https?:\/\/[^\s<>"'`]+/i);
    if (!match) return null;
    return match[0].replace(/[)\]}>.,;:!?،؛]+$/u, '');
}

function getAllowedUrl(text) {
    let url;
    try {
        url = new URL(text);
    } catch (_) {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const ok = ALLOWED_HOSTS.some(allowed => host === allowed || host.endsWith('.' + allowed));
    return ok ? url : null;
}

/**
 * Async validation adds DNS/IP checks on top of the host allowlist, which
 * blocks DNS-rebinding and private-address tricks before yt-dlp is spawned.
 */
async function validateAllowedUrl(text) {
    const url = getAllowedUrl(text);
    if (!url) {
        throw Object.assign(new Error('unsupported url'), {
            code: 'UNSUPPORTED_URL',
            userMessage: 'الرابط دا غير مدعوم.'
        });
    }
    try {
        await assertPublicUrl(url, { allowHosts: ALLOWED_HOSTS, allowHttp: true });
    } catch (error) {
        throw Object.assign(new Error(error.message), {
            code: 'SSRF_BLOCKED',
            userMessage: 'الرابط دا غير مسموح.'
        });
    }
    return url;
}

function pickAsset() {
    if (process.platform === 'win32') return 'yt-dlp.exe';
    if (process.platform === 'darwin') return 'yt-dlp_macos';
    const arm = process.arch === 'arm64';
    const musl = fs.existsSync('/lib/ld-musl-x86_64.so.1') || fs.existsSync('/lib/ld-musl-aarch64.so.1');
    if (musl) return arm ? 'yt-dlp_musllinux_aarch64' : 'yt-dlp_musllinux';
    return arm ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

async function downloadBinary(dest) {
    const asset = pickAsset();
    const urls = [
        `https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/latest/download/${asset}`,
        `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`
    ];

    let lastError;
    for (const url of urls) {
        const tmp = dest + '.download';
        try {
            const res = await fetch(url, { redirect: 'follow' });
            if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
            await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
            if (fs.statSync(tmp).size < 5 * 1024 * 1024) throw new Error('downloaded file is too small');
            fs.chmodSync(tmp, 0o755);
            try {
                fs.renameSync(tmp, dest);
            } catch (_) {
                fs.rmSync(dest, { force: true });
                fs.renameSync(tmp, dest);
            }
            return;
        } catch (err) {
            lastError = err;
            fs.rmSync(tmp, { force: true });
        }
    }
    throw lastError;
}

function runBinary(binPath, args, options = {}) {
    const {
        timeoutMs = FORMAT_LIST_TIMEOUT_MS,
        onProgress = null,
        onChild = null,
        signal = null,
        cwd = undefined
    } = options;

    return new Promise((resolve, reject) => {
        let child;
        try {
            child = spawn(binPath, args, {
                cwd,
                env: { ...process.env, TMPDIR: TMP_DIR, TEMP: TMP_DIR, TMP: TMP_DIR },
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true
            });
        } catch (error) {
            reject(Object.assign(error, { userMessage: 'أداة التحميل غير متوفرة على السيرفر.' }));
            return;
        }

        const outChunks = [];
        const errChunks = [];
        let outSize = 0;
        let killedByUs = false;
        let lineBuffer = '';

        const kill = () => {
            killedByUs = true;
            try { child.kill('SIGKILL'); } catch (_) { /* ignore */ }
        };
        if (onChild) onChild(kill);
        if (signal) {
            if (signal.aborted) kill();
            else signal.addEventListener('abort', kill, { once: true });
        }

        const getStdout = () => Buffer.concat(outChunks).toString('utf8');
        const getStderr = () => {
            const buf = Buffer.concat(errChunks);
            return (buf.length > MAX_STDERR_BYTES ? buf.subarray(buf.length - MAX_STDERR_BYTES) : buf).toString('utf8');
        };

        const timer = setTimeout(() => {
            kill();
            const error = new Error('timeout');
            error.code = 'TIMEOUT';
            error.stderr = getStderr();
            error.userMessage = 'التحميل اتأخر شديد، جرب رابط أو جودة تانية.';
            reject(error);
        }, timeoutMs);

        child.stdout.on('data', (data) => {
            if (outSize >= MAX_STDOUT_BYTES) return;
            outChunks.push(data);
            outSize += data.length;
            if (!onProgress) return;
            lineBuffer += data.toString('utf8');
            const lines = lineBuffer.split(/\r?\n/);
            lineBuffer = lines.pop() || '';
            for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith('download:')) continue;
                const [percentRaw, speed, eta] = trimmed.slice('download:'.length).split('|').map(part => (part || '').trim());
                const percent = Number.parseFloat(String(percentRaw).replace('%', ''));
                onProgress({
                    percent: Number.isFinite(percent) ? percent : null,
                    speed: speed || '',
                    eta: eta || '',
                    raw: trimmed
                });
            }
        });
        child.stderr.on('data', (data) => { errChunks.push(data); });

        child.on('error', (error) => {
            clearTimeout(timer);
            reject(Object.assign(error, { userMessage: 'أداة التحميل غير متوفرة على السيرفر.' }));
        });

        child.on('close', (exitCode) => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', kill);
            if (killedByUs) {
                const error = new Error('cancelled');
                error.code = 'CANCELLED';
                error.userMessage = 'تم إلغاء التحميل.';
                reject(error);
                return;
            }
            const stdout = getStdout();
            const stderr = getStderr();
            if (exitCode === 0) return resolve({ stdout, stderr });
            reject(Object.assign(new Error(`yt-dlp exited with code ${exitCode}`), {
                exitCode,
                stderr,
                stdout
            }));
        });
    });
}

function run(args, timeoutMs = FORMAT_LIST_TIMEOUT_MS, options = {}) {
    return runBinary(BIN_PATH, args, { timeoutMs, ...options });
}

function ffmpegArgs() {
    return ffmpegDir ? ['--ffmpeg-location', ffmpegDir] : [];
}

function baseArgs(target) {
    const href = target instanceof URL ? target.href : String(target);
    const host = target instanceof URL ? target.hostname.toLowerCase() : '';
    const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com') || /^ytsearch\d*:/.test(href);

    const args = [
        '--no-playlist',
        '--no-warnings',
        '--no-colors',
        '--no-mtime',
        '--socket-timeout', '20'
    ];
    if (isYouTube) args.push('--js-runtimes', `node:${process.execPath}`);
    if (fs.existsSync(COOKIES_FILE)) args.push('--cookies', COOKIES_FILE);
    if (PROXY) args.push('--proxy', PROXY);
    args.push(...ffmpegArgs());
    args.push(href);
    return args;
}

let readyPromise = null;

function cleanupStaleJobs() {
    const removed = cleanupOldDirectories(WORK_DIR, STALE_JOB_HOURS * 3600 * 1000, {
        keep: ['.tmp', ...activeDirs]
    });
    for (const dir of removed) {
        try {
            if (path.basename(dir).startsWith('job-')) {
                console.log(`[downloader] removed stale job ${path.basename(dir)}`);
            }
        } catch (_) { /* ignore */ }
    }
    return removed.length;
}

function ensureReady() {
    if (!readyPromise) {
        readyPromise = (async () => {
            cleanupStaleJobs();

            const custom = Boolean(process.env.YTDLP_PATH);
            const exists = fs.existsSync(BIN_PATH);
            const old = exists && Date.now() - fs.statSync(BIN_PATH).mtimeMs > BINARY_MAX_AGE_MS;

            if (!custom && (!exists || old)) {
                console.log('[downloader] Downloading/updating yt-dlp...');
                try {
                    await downloadBinary(BIN_PATH);
                } catch (err) {
                    if (!exists) throw new Error(`could not download yt-dlp: ${err.message}`);
                    console.warn('[downloader] Could not update yt-dlp, using the old copy:', err.message);
                }
            }

            const { stdout } = await run(['--version'], 60000);
            console.log(`[downloader] yt-dlp is ready (version ${stdout.trim()})`);

            const ffmpeg = await ensureFfmpeg().catch(() => null);
            ffmpegAvailable = Boolean(ffmpeg?.available);
            ffmpegDir = ffmpeg?.dir || null;
            if (ffmpegAvailable) {
                console.log(`[downloader] ffmpeg is ready${ffmpegDir ? ` (${ffmpegDir})` : ' (from PATH)'}`);
            } else {
                console.warn('[downloader] ffmpeg NOT found. High-quality merged video will be limited.');
            }
        })().catch((err) => {
            readyPromise = null;
            throw err;
        });
    }
    return readyPromise;
}

// Kept for backwards compatibility with older commands. New code uses the
// job queue, which enforces concurrency itself.
let legacyBusy = false;
function tryAcquire() {
    if (legacyBusy) return false;
    legacyBusy = true;
    return true;
}
function release() {
    legacyBusy = false;
}

function explainError(err, fallbackMsg = 'الرابط ما شغال أو غير متاح.') {
    const text = `${err.stderr || ''} ${err.message || ''}`.toLowerCase();
    if (err.code === 'CANCELLED') return 'تم إلغاء التحميل.';
    if (err.code === 'TIMEOUT') return 'التحميل اتأخر شديد، جرب رابط أو جودة تانية.';
    if (err.code === 'ENOENT' || err.code === 'EACCES') return 'أداة التحميل غير متوفرة على السيرفر.';
    if (err.code === 'SSRF_BLOCKED') return 'الرابط دا غير مسموح.';
    if (!ffmpegAvailable && (text.includes('ffmpeg') || text.includes('ffprobe'))) {
        return 'الجودة دي تحتاج ffmpeg عشان تدمج الصوت والصورة، وffmpeg ما متوفر على السيرفر. جرب جودة أقل أو صوت.';
    }
    if (text.includes('javascript runtime') || text.includes('js runtime') || text.includes('ejs') || text.includes('nsig')) {
        return 'يوتيوب محتاج JavaScript runtime (Node.js) والسيرفر ما قدر يستخدمو.';
    }
    if (text.includes('max-filesize') || text.includes('larger than max')) return `الملف أكبر من ${MAX_MB}MB. اختار جودة أقل.`;
    if (text.includes('no such option') || text.includes('unrecognized arguments')) {
        return 'نسخة yt-dlp قديمة. امسح bin/yt-dlp* وأعد التشغيل عشان تتحدث.';
    }
    if (text.includes('could not download yt-dlp')) return 'السيرفر ما قدر ينزل yt-dlp. ارفع الملف في مجلد bin أو ظبط YTDLP_PATH.';
    if (text.includes('not a bot') || text.includes('confirm you') || text.includes('sign in to confirm')) {
        return 'الموقع حجب السيرفر. جرب رابط تاني أو ضيف cookies.txt.';
    }
    if (text.includes('private')) return 'المحتوى دا خاص.';
    if (text.includes('login required') || text.includes('rate-limit reached') || text.includes('log in') || text.includes('cookies')) {
        return 'الرابط دا يحتاج تسجيل دخول.';
    }
    if (text.includes('unsupported url')) return 'الرابط دا غير مدعوم.';
    if (text.includes('unable to extract') || text.includes('failed to extract')) {
        return 'ما قدرت أقرأ الرابط. الموقع ممكن يكون غيّر حاجة أو حجب السيرفر.';
    }
    if (text.includes('getaddrinfo') || text.includes('enotfound') || text.includes('network is unreachable') || text.includes('connection refused') || text.includes('certificate')) {
        return 'السيرفر ما قدر يوصل للموقع. جرب تاني.';
    }
    if (text.includes('unavailable') || text.includes('removed') || text.includes('not found') || text.includes('404')) {
        return 'الرابط غير متاح أو اتحذف.';
    }
    return fallbackMsg;
}

function extractJsonObject(text) {
    const str = String(text || '');
    const start = str.indexOf('{');
    if (start === -1) throw new Error('No JSON object found in yt-dlp output');

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < str.length; i++) {
        const ch = str[i];
        if (escaped) { escaped = false; continue; }
        if (ch === '\\' && inString) { escaped = true; continue; }
        if (ch === '"') { inString = !inString; continue; }
        if (!inString) {
            if (ch === '{') depth++;
            else if (ch === '}') {
                depth--;
                if (depth === 0) return JSON.parse(str.slice(start, i + 1));
            }
        }
    }
    throw new Error('Incomplete JSON object in yt-dlp output');
}

function buildFormatOptions(info) {
    const rawFormats = Array.isArray(info.formats) ? info.formats : [];
    const seenLabels = new Set();
    const videoOptions = [];
    const candidates = rawFormats
        .filter(f => f && f.format_id && f.vcodec && f.vcodec !== 'none')
        .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));

    for (const f of candidates) {
        const height = Number(f.height) || 0;
        const ext = f.ext || 'mp4';
        const label = height ? `${height}p (${ext})` : `${f.format_note || f.format_id} (${ext})`;
        const hasAudio = Boolean(f.acodec && f.acodec !== 'none');
        if (!ffmpegAvailable && !hasAudio) continue;
        const sizeBytes = Number(f.filesize || f.filesize_approx) || 0;
        if (sizeBytes && sizeBytes > MAX_MB * 1024 * 1024) continue;
        if (seenLabels.has(label)) continue;
        seenLabels.add(label);
        videoOptions.push({
            label,
            formatSelector: hasAudio ? String(f.format_id) : `${f.format_id}+ba[ext=m4a]/${f.format_id}+ba/b`,
            ext
        });
        if (videoOptions.length >= 6) break;
    }

    const hasAudioStream = rawFormats.some(f => f && f.acodec && f.acodec !== 'none') || Boolean(info.url);
    if (videoOptions.length === 0 && info.url && (ffmpegAvailable || (info.acodec && info.acodec !== 'none'))) {
        videoOptions.push({
            label: info.height ? `${info.height}p (${info.ext || 'mp4'})` : `Best (${info.ext || 'mp4'})`,
            formatSelector: 'b[ext=mp4]/b',
            ext: info.ext || 'mp4'
        });
    }
    return { videoOptions, hasAudioStream, rawFormats };
}

async function listFormats(url, options = {}) {
    await ensureReady();
    const parsed = url instanceof URL ? url : await validateAllowedUrl(String(url));

    try {
        const args = ['--dump-single-json', '--no-progress', ...baseArgs(parsed)];
        const { stdout } = await run(args, FORMAT_LIST_TIMEOUT_MS, {
            signal: options.signal,
            timeoutMs: FORMAT_LIST_TIMEOUT_MS
        });
        const info = extractJsonObject(stdout);
        const { videoOptions, hasAudioStream } = buildFormatOptions(info);

        if (videoOptions.length === 0 && !hasAudioStream) {
            throw Object.assign(new Error('no formats'), {
                userMessage: ffmpegAvailable === false
                    ? 'ما لقيت جودة فيديو جاهزة للإرسال. ثبّت ffmpeg عشان الجودات الأعلى تشتغل.'
                    : 'ما في جودات متاحة للرابط دا.'
            });
        }

        return {
            title: String(info.title || '').trim(),
            duration: Number(info.duration) || 0,
            uploader: String(info.uploader || '').trim(),
            thumbnail: String(info.thumbnail || ''),
            webpageUrl: String(info.webpage_url || parsed.href),
            videoOptions,
            hasAudio: hasAudioStream
        };
    } catch (err) {
        const detail = String(err.stderr || '').trim();
        if (detail) console.error('[downloader] yt-dlp could not read the link:\n' + detail.slice(-1500));
        if (!err.userMessage) err.userMessage = explainError(err, 'الرابط ما شغال.');
        throw err;
    }
}

function buildDownloadArgs(target, outDir, option = {}) {
    const args = [
        '--no-playlist',
        '--no-warnings',
        '--no-colors',
        '--newline',
        '--no-mtime',
        '--restrict-filenames',
        '--socket-timeout', '20',
        '--max-filesize', `${MAX_MB}M`,
        '--progress-template', 'download:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
        '-o', path.join(outDir, '%(id)s.%(ext)s'),
        '--no-simulate',
        '--print', 'after_move:%(filepath)s|~|%(title)s'
    ];

    if (String(target).startsWith('ytsearch')) {
        args.push('--playlist-items', '1');
    }
    if (option.mode === 'audio') {
        args.push('-f', 'ba[ext=m4a]/ba/b');
    } else {
        args.push('-f', option.formatSelector || 'b[ext=mp4]/b');
        if (ffmpegAvailable) args.push('--merge-output-format', 'mp4');
    }

    const href = target instanceof URL ? target.href : String(target);
    const host = target instanceof URL ? target.hostname.toLowerCase() : '';
    const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com') || /^ytsearch\d*:/.test(href);
    if (isYouTube) args.push('--js-runtimes', `node:${process.execPath}`);
    if (fs.existsSync(COOKIES_FILE)) args.push('--cookies', COOKIES_FILE);
    if (PROXY) args.push('--proxy', PROXY);
    args.push(...ffmpegArgs());
    args.push(href);
    return args;
}

function locateOutput(jobDir, stdout) {
    let filePath = null;
    let title = '';
    const line = stdout.split('\n').map(l => l.trim()).filter(l => l.includes('|~|')).pop();
    if (line) {
        const [printedPath, ...rest] = line.split('|~|');
        title = rest.join('|~|').trim();
        if (printedPath && fs.existsSync(printedPath)) filePath = printedPath;
    }
    if (!filePath) {
        const files = fs.readdirSync(jobDir)
            .filter(name => !/\.(part|ytdl|json|temp)$/i.test(name))
            .map(name => path.join(jobDir, name))
            .filter(file => fs.statSync(file).isFile())
            .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
        filePath = files[0] || null;
    }
    return { filePath, title };
}

async function runDownload(target, option = {}) {
    await ensureReady();

    const jobId = option.jobId || crypto.randomUUID();
    const jobDir = fs.mkdtempSync(path.join(WORK_DIR, 'job-'));
    activeDirs.add(path.basename(jobDir));
    let childKill = null;
    let cleaned = false;

    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        activeDirs.delete(path.basename(jobDir));
        try { fs.rmSync(jobDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
    };

    let lastProgress = 0;
    const progress = option.onProgress
        ? (value) => {
            const now = Date.now();
            if (now - lastProgress < PROGRESS_EVERY_MS) return;
            lastProgress = now;
            try { option.onProgress(value); } catch (_) { /* ignore UI errors */ }
        }
        : null;

    try {
        const { stdout } = await QUEUE.run(
            () => run(buildDownloadArgs(target, jobDir, option), DOWNLOAD_TIMEOUT_MS, {
                timeoutMs: DOWNLOAD_TIMEOUT_MS,
                onProgress: progress,
                onChild: kill => { childKill = kill; },
                signal: option.signal
            }),
            {
                id: jobId,
                signal: option.signal,
                onCancel: () => { if (childKill) childKill(); }
            }
        );

        const { filePath, title } = locateOutput(jobDir, stdout);
        if (!filePath) {
            throw Object.assign(new Error('no output file'), {
                userMessage: `الملف أكبر من ${MAX_MB}MB أو ما قدر يتنزل.`
            });
        }

        const size = fs.statSync(filePath).size;
        if (size > MAX_MB * 1024 * 1024) {
            throw Object.assign(new Error('file too large'), { userMessage: `الملف أكبر من ${MAX_MB}MB.` });
        }

        return {
            jobId,
            filePath,
            title,
            ext: path.extname(filePath).slice(1).toLowerCase(),
            size,
            cleanup
        };
    } catch (err) {
        cleanup();
        if (!err.userMessage) {
            console.error('[downloader] yt-dlp failed:', String(err.stderr || err.message).slice(-800));
            err.userMessage = explainError(err, 'التحميل فشل.');
        }
        throw err;
    }
}

async function download(url, option = {}) {
    const parsed = url instanceof URL ? url : await validateAllowedUrl(String(url));
    return runDownload(parsed, option);
}

/**
 * yt-dlp search download (used by !play when the user sends a song name).
 * The query is never passed through a shell; it is a single argv entry.
 */
async function searchAndDownload(query, option = {}) {
    const cleaned = String(query || '').replace(/[\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) {
        throw Object.assign(new Error('empty query'), { userMessage: 'اكتب اسم الأغنية أو الرابط.' });
    }
    if (cleaned.length > 200) {
        throw Object.assign(new Error('query too long'), { userMessage: 'الاسم طويل شديد.' });
    }
    return runDownload(`ytsearch1:${cleaned}`, option);
}

async function getVideoInfo(url) {
    await ensureReady();
    const parsed = await validateAllowedUrl(String(url));
    const { stdout } = await run(
        ['--dump-single-json', '--no-progress', ...baseArgs(parsed)],
        FORMAT_LIST_TIMEOUT_MS
    );
    const info = extractJsonObject(stdout);
    return {
        title: info.title || '',
        id: info.id || '',
        uploader: info.uploader || info.channel || '',
        duration: Number(info.duration) || 0,
        viewCount: Number(info.view_count) || 0,
        likeCount: Number(info.like_count) || 0,
        uploadDate: info.upload_date || '',
        description: String(info.description || '').slice(0, 600),
        thumbnail: info.thumbnail || '',
        webpageUrl: info.webpage_url || parsed.href,
        formats: (info.formats || []).length
    };
}

function cancelDownload(jobId) {
    return QUEUE.cancel(jobId);
}

function listDownloads() {
    return QUEUE.list();
}

function getDownloadInfo() {
    const ffmpeg = getFfmpegInfo();
    return {
        ytdlpPath: BIN_PATH,
        ytdlpPresent: fs.existsSync(BIN_PATH),
        ffmpegAvailable,
        ffmpegPath: ffmpeg.ffmpeg,
        ffprobePath: ffmpeg.ffprobe,
        maxMb: MAX_MB,
        concurrency: CONCURRENCY,
        queue: QUEUE.list(),
        allowedHosts: [...ALLOWED_HOSTS]
    };
}

module.exports = {
    findUrl,
    getAllowedUrl,
    validateAllowedUrl,
    ensureReady,
    listFormats,
    download,
    searchAndDownload,
    getVideoInfo,
    cancelDownload,
    listDownloads,
    getDownloadInfo,
    tryAcquire,
    release,
    MAX_MB,
    MAX_MB_BYTES: MAX_MB * 1024 * 1024,
    ALLOWED_HOSTS
};
