const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

const MAX_MB = Number(process.env.DL_MAX_MB) || 64;
const DOWNLOAD_TIMEOUT_MS = 3 * 60 * 1000;
const FORMAT_LIST_TIMEOUT_MS = 60 * 1000;
const MAX_STDOUT_BYTES = 64 * 1024 * 1024;
const MAX_STDERR_BYTES = 1024 * 1024;
const BINARY_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const COOKIES_FILE = process.env.COOKIES_FILE || path.join(__dirname, 'cookies.txt');
const PROXY = process.env.YTDLP_PROXY || '';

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

const BIN_DIR = path.join(__dirname, 'bin');
const WORK_DIR = path.join(__dirname, 'downloads');
const TMP_DIR = path.join(WORK_DIR, '.tmp');

const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const BIN_PATH = process.env.YTDLP_PATH || path.join(BIN_DIR, exeName);

const ffmpegExe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
let ffmpegDir = null;          // directory to pass via --ffmpeg-location, null = rely on PATH
let ffmpegAvailable = null;    // true / false after ensureReady()

fs.rmSync(WORK_DIR, { recursive: true, force: true });
fs.mkdirSync(TMP_DIR, { recursive: true });
fs.mkdirSync(BIN_DIR, { recursive: true });
process.env.TMPDIR = TMP_DIR;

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

    const host = url.hostname.toLowerCase();
    const ok = ALLOWED_HOSTS.some(allowed => host === allowed || host.endsWith('.' + allowed));
    return ok ? url : null;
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
            fs.renameSync(tmp, dest);
            return;
        } catch (err) {
            lastError = err;
            fs.rmSync(tmp, { force: true });
        }
    }
    throw lastError;
}

function runBinary(binPath, args, timeoutMs) {
    return new Promise((resolve, reject) => {
        const child = spawn(binPath, args, {
            env: { ...process.env, TMPDIR: TMP_DIR, TEMP: TMP_DIR, TMP: TMP_DIR },
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true
        });

        // Collect raw Buffers instead of concatenating strings chunk by chunk:
        // slicing a multi-byte UTF-8 character (Arabic titles!) at a chunk edge corrupts it.
        const outChunks = [];
        const errChunks = [];
        let outSize = 0;

        const getStdout = () => Buffer.concat(outChunks).toString('utf8');
        const getStderr = () => {
            const buf = Buffer.concat(errChunks);
            return (buf.length > MAX_STDERR_BYTES ? buf.subarray(buf.length - MAX_STDERR_BYTES) : buf).toString('utf8');
        };

        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT', stderr: getStderr() }));
        }, timeoutMs);

        child.stdout.on('data', (d) => {
            if (outSize >= MAX_STDOUT_BYTES) return;
            outChunks.push(d);
            outSize += d.length;
        });
        child.stderr.on('data', (d) => { errChunks.push(d); });

        child.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });

        child.on('close', (exitCode) => {
            clearTimeout(timer);
            const stdout = getStdout();
            const stderr = getStderr();
            if (exitCode === 0) return resolve({ stdout, stderr });
            reject(Object.assign(new Error(`yt-dlp exited with code ${exitCode}`), { exitCode, stderr, stdout }));
        });
    });
}

function run(args, timeoutMs) {
    return runBinary(BIN_PATH, args, timeoutMs);
}

// Windows: winget installs ffmpeg under %LOCALAPPDATA%\Microsoft\WinGet\Packages,
// and processes started before the install (PM2!) do not see the updated PATH.
function findWingetFfmpeg() {
    if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return null;
    const root = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    let packages;
    try {
        packages = fs.readdirSync(root);
    } catch (_) {
        return null;
    }
    for (const pkg of packages) {
        if (!/^Gyan\.FFmpeg/i.test(pkg)) continue;
        const pkgDir = path.join(root, pkg);
        let versions;
        try {
            versions = fs.readdirSync(pkgDir);
        } catch (_) {
            continue;
        }
        for (const version of versions) {
            const bin = path.join(pkgDir, version, 'bin', ffmpegExe);
            if (fs.existsSync(bin)) return bin;
        }
    }
    return null;
}

// Locate ffmpeg once. The bot can use a bundled copy in ./bin, FFMPEG_PATH, winget, or the PATH.
async function detectFfmpeg() {
    const fromEnv = (process.env.FFMPEG_PATH || '').trim();
    if (fromEnv) {
        try {
            const stat = fs.statSync(fromEnv);
            const bin = stat.isDirectory() ? path.join(fromEnv, ffmpegExe) : fromEnv;
            await runBinary(bin, ['-version'], 15000);
            ffmpegDir = stat.isDirectory() ? fromEnv : path.dirname(fromEnv);
            return true;
        } catch (_) { /* fall through */ }
    }

    if (fs.existsSync(path.join(BIN_DIR, ffmpegExe))) {
        try {
            await runBinary(path.join(BIN_DIR, ffmpegExe), ['-version'], 15000);
            ffmpegDir = BIN_DIR;
            return true;
        } catch (_) { /* fall through */ }
    }

    const wingetBin = findWingetFfmpeg();
    if (wingetBin) {
        try {
            await runBinary(wingetBin, ['-version'], 15000);
            ffmpegDir = path.dirname(wingetBin);
            return true;
        } catch (_) { /* fall through */ }
    }

    try {
        await runBinary(ffmpegExe, ['-version'], 15000);
        ffmpegDir = null; // yt-dlp will find it on PATH
        return true;
    } catch (_) {
        return false;
    }
}

function ffmpegArgs() {
    return ffmpegDir ? ['--ffmpeg-location', ffmpegDir] : [];
}

let readyPromise = null;

function ensureReady() {
    if (!readyPromise) {
        readyPromise = (async () => {
            const custom = Boolean(process.env.YTDLP_PATH);
            const exists = fs.existsSync(BIN_PATH);
            const old = exists && Date.now() - fs.statSync(BIN_PATH).mtimeMs > BINARY_MAX_AGE_MS;

            if (!custom && (!exists || old)) {
                console.log('[downloader] Downloading yt-dlp (about 35 MB)...');
                try {
                    await downloadBinary(BIN_PATH);
                } catch (err) {
                    if (!exists) throw new Error(`could not download yt-dlp: ${err.message}`);
                    console.warn('[downloader] Could not update yt-dlp, using the old copy:', err.message);
                }
            }

            const { stdout } = await run(['--version'], 60000);
            console.log(`[downloader] yt-dlp is ready (version ${stdout.trim()})`);

            ffmpegAvailable = await detectFfmpeg().catch(() => false);
            if (ffmpegAvailable) {
                console.log(`[downloader] ffmpeg is ready${ffmpegDir ? ` (${ffmpegDir})` : ' (from PATH)'}`);
            } else {
                console.warn('[downloader] ffmpeg NOT found. High-quality video (merging video+audio) will not work.');
                console.warn('[downloader] Install ffmpeg, put ffmpeg/ffprobe in ./bin, or set FFMPEG_PATH.');
            }
        })().catch((err) => {
            readyPromise = null;
            throw err;
        });
    }
    return readyPromise;
}

let busy = false;
function tryAcquire() {
    if (busy) return false;
    busy = true;
    return true;
}
function release() {
    busy = false;
}

function baseArgs(url) {
    const host = url.hostname.toLowerCase();
    const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');

    const args = [
        '--no-playlist',
        '--no-warnings',
        '--no-progress',
        '--no-mtime',
        '--socket-timeout', '20'
    ];

    if (isYouTube) args.push('--js-runtimes', `node:${process.execPath}`);
    if (fs.existsSync(COOKIES_FILE)) args.push('--cookies', COOKIES_FILE);
    if (PROXY) args.push('--proxy', PROXY);
    args.push(...ffmpegArgs());

    args.push(url.href);
    return args;
}

function explainError(err, fallbackMsg = 'Link is not working or unavailable.') {
    const text = `${err.stderr || ''} ${err.message || ''}`.toLowerCase();

    if (err.code === 'TIMEOUT') return 'Request timed out. Try again.';
    if (err.code === 'ENOENT' || err.code === 'EACCES') return 'Downloader is not available on this server.';

    if (text.includes('ffmpeg') || text.includes('ffprobe')) {
        return 'This quality needs ffmpeg to combine video and audio, but ffmpeg is not installed on the server. Try a lower quality or audio.';
    }
    if (text.includes('javascript runtime') || text.includes('js runtime') || text.includes('ejs') || text.includes('nsig')) {
        return 'YouTube needs a JavaScript runtime (Node.js) that the server could not use.';
    }
    if (text.includes('max-filesize') || text.includes('larger than max')) {
        return `File exceeds the ${MAX_MB}MB limit. Choose a lower quality.`;
    }
    if (text.includes('no such option') || text.includes('unrecognized arguments')) {
        return 'The server\'s yt-dlp is too old for this bot. Delete bin/yt-dlp* and restart to update it.';
    }
    if (text.includes('could not download yt-dlp')) {
        return 'The server could not download yt-dlp. Upload the yt-dlp binary into ./bin or set YTDLP_PATH.';
    }
    if (text.includes('not a bot') || text.includes('confirm you') || text.includes('sign in to confirm')) {
        return 'This platform blocked the server. Try another link or add cookies.txt.';
    }
    if (text.includes('private')) return 'This media is private.';
    if (text.includes('login required') || text.includes('rate-limit reached') || text.includes('log in') || text.includes('cookies')) {
        return 'Login is required for this link.';
    }
    if (text.includes('unsupported url')) return 'This link is not supported.';
    if (text.includes('unable to extract') || text.includes('failed to extract')) {
        return 'Could not read this link. The platform may have changed or blocked the server.';
    }
    if (text.includes('getaddrinfo') || text.includes('enotfound') || text.includes('network is unreachable') || text.includes('connection refused') || text.includes('certificate')) {
        return 'The server could not reach the platform. Check the server network and try again.';
    }
    if (text.includes('unavailable') || text.includes('removed') || text.includes('not found') || text.includes('404')) {
        return 'This link is unavailable or removed.';
    }
    return fallbackMsg;
}

function extractJsonObject(text) {
    const str = String(text || '');
    const start = str.indexOf('{');
    if (start === -1) {
        throw new Error('No JSON object found in yt-dlp output');
    }

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < str.length; i++) {
        const ch = str[i];

        if (escaped) {
            escaped = false;
            continue;
        }

        if (ch === '\\' && inString) {
            escaped = true;
            continue;
        }

        if (ch === '"') {
            inString = !inString;
            continue;
        }

        if (!inString) {
            if (ch === '{') depth++;
            else if (ch === '}') {
                depth--;
                if (depth === 0) {
                    return JSON.parse(str.slice(start, i + 1));
                }
            }
        }
    }

    throw new Error('Incomplete JSON object in yt-dlp output');
}

async function listFormats(url) {
    await ensureReady();

    try {
        const args = ['--dump-single-json', ...baseArgs(url)];
        const { stdout } = await run(args, FORMAT_LIST_TIMEOUT_MS);

        const info = extractJsonObject(stdout);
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

            // Without ffmpeg we cannot merge a video-only stream with audio,
            // so only offer formats that are already complete.
            if (!ffmpegAvailable && !hasAudio) continue;

            const sizeBytes = Number(f.filesize || f.filesize_approx) || 0;
            if (sizeBytes && sizeBytes > MAX_MB * 1024 * 1024) continue;

            if (seenLabels.has(label)) continue;
            seenLabels.add(label);

            const selector = hasAudio ? String(f.format_id) : `${f.format_id}+ba[ext=m4a]/${f.format_id}+ba/b`;

            videoOptions.push({
                label,
                formatSelector: selector,
                ext
            });

            if (videoOptions.length >= 6) break;
        }

        const hasAudioStream =
            rawFormats.some(f => f && f.acodec && f.acodec !== 'none') ||
            Boolean(info.url);

        if (videoOptions.length === 0 && info.url && (ffmpegAvailable || (info.acodec && info.acodec !== 'none'))) {
            videoOptions.push({
                label: info.height ? `${info.height}p (${info.ext || 'mp4'})` : `Best (${info.ext || 'mp4'})`,
                formatSelector: 'b[ext=mp4]/b',
                ext: info.ext || 'mp4'
            });
        }

        if (videoOptions.length === 0 && !hasAudioStream) {
            throw Object.assign(new Error('no formats'), {
                userMessage: ffmpegAvailable === false
                    ? 'No ready-to-send video format was found. Install ffmpeg on the server to enable higher qualities.'
                    : 'No formats available for this link.'
            });
        }

        return {
            title: (info.title || '').trim(),
            videoOptions,
            hasAudio: hasAudioStream
        };
    } catch (err) {
        const detail = String(err.stderr || '').trim();
        if (detail) {
            console.error('[downloader] yt-dlp could not read the link:\n' + detail.slice(-1500));
        }
        if (!err.userMessage) {
            err.userMessage = explainError(err, 'Link is not working.');
        }
        throw err;
    }
}

function buildDownloadArgs(url, outDir, option) {
    const args = [
        '--no-playlist',
        '--no-warnings',
        '--no-progress',
        '--no-mtime',
        '--restrict-filenames',
        '--socket-timeout', '20',
        '--max-filesize', `${MAX_MB}M`,
        '-o', path.join(outDir, '%(id)s.%(ext)s'),
        '--no-simulate',
        '--print', 'after_move:%(filepath)s|~|%(title)s'
    ];

    if (option.mode === 'audio') {
        args.push('-f', 'ba[ext=m4a]/ba/b');
    } else {
        args.push('-f', option.formatSelector || 'b[ext=mp4]/b');
        if (ffmpegAvailable) args.push('--merge-output-format', 'mp4');
    }

    const host = url.hostname.toLowerCase();
    const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
    if (isYouTube) args.push('--js-runtimes', `node:${process.execPath}`);
    if (fs.existsSync(COOKIES_FILE)) args.push('--cookies', COOKIES_FILE);
    if (PROXY) args.push('--proxy', PROXY);
    args.push(...ffmpegArgs());

    args.push(url.href);
    return args;
}

async function download(url, option = {}) {
    await ensureReady();

    const jobDir = fs.mkdtempSync(path.join(WORK_DIR, 'job-'));
    const cleanup = () => fs.rmSync(jobDir, { recursive: true, force: true });

    try {
        const { stdout } = await run(buildDownloadArgs(url, jobDir, option), DOWNLOAD_TIMEOUT_MS);

        let filePath = null;
        let title = '';
        const line = stdout.split('\n').map(l => l.trim()).filter(l => l.includes('|~|')).pop();
        if (line) {
            const [printedPath, ...rest] = line.split('|~|');
            title = rest.join('|~|').trim();
            if (fs.existsSync(printedPath)) filePath = printedPath;
        }

        if (!filePath) {
            const files = fs.readdirSync(jobDir)
                .filter(name => !/\.(part|ytdl|json|temp)$/i.test(name))
                .map(name => path.join(jobDir, name))
                .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
            filePath = files[0] || null;
        }

        if (!filePath) {
            throw Object.assign(new Error('no output file'), {
                userMessage: `File exceeds ${MAX_MB}MB or could not be saved.`
            });
        }

        const size = fs.statSync(filePath).size;
        if (size > MAX_MB * 1024 * 1024) {
            throw Object.assign(new Error('file too large'), {
                userMessage: `File exceeds the ${MAX_MB}MB limit.`
            });
        }

        return { filePath, title, ext: path.extname(filePath).slice(1).toLowerCase(), size, cleanup };
    } catch (err) {
        cleanup();
        if (!err.userMessage) {
            console.error('[downloader] yt-dlp failed:', String(err.stderr || err.message).slice(-800));
            err.userMessage = explainError(err, 'Download failed.');
        }
        throw err;
    }
}

module.exports = {
    findUrl,
    getAllowedUrl,
    ensureReady,
    listFormats,
    download,
    tryAcquire,
    release,
    MAX_MB
};