// downloader.js — downloads videos/audio from links using yt-dlp.
//
// yt-dlp is a separate program (not an npm package). Your host has no terminal,
// so this file downloads the yt-dlp binary by itself the first time (into ./bin)
// and runs it for every download.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

// ---------- settings (you can change these) ----------

const MAX_MB = Number(process.env.DL_MAX_MB) || 64;            // biggest file we are willing to send
const DOWNLOAD_TIMEOUT_MS = 3 * 60 * 1000;                     // give up after 3 minutes
const BINARY_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;             // refresh yt-dlp at startup if older than 3 days
const COOKIES_FILE = process.env.COOKIES_FILE || path.join(__dirname, 'cookies.txt');
const PROXY = process.env.YTDLP_PROXY || '';

// Only these sites are allowed (so nobody can make the bot fetch random/internal addresses)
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

// ---------- folders ----------

const BIN_DIR = path.join(__dirname, 'bin');
const WORK_DIR = path.join(__dirname, 'downloads');
const TMP_DIR = path.join(WORK_DIR, '.tmp');

const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const BIN_PATH = process.env.YTDLP_PATH || path.join(BIN_DIR, exeName);

// Start clean, and make temporary files go to our own folder.
// (yt-dlp unpacks itself into the temp folder, and Baileys also uses it for media uploads.)
fs.rmSync(WORK_DIR, { recursive: true, force: true });
fs.mkdirSync(TMP_DIR, { recursive: true });
fs.mkdirSync(BIN_DIR, { recursive: true });
process.env.TMPDIR = TMP_DIR;

// ---------- links ----------

// First http(s) link inside a text (trailing punctuation removed)
function findUrl(text) {
    const match = String(text || '').match(/https?:\/\/[^\s<>"'`]+/i);
    if (!match) return null;
    return match[0].replace(/[)\]}>.,;:!?،؛]+$/u, '');
}

// Returns a URL object if the link is on an allowed site, otherwise null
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

// ---------- the yt-dlp program ----------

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

// Runs yt-dlp with the given arguments
function run(args, timeoutMs) {
    return new Promise((resolve, reject) => {
        const child = spawn(BIN_PATH, args, {
            env: { ...process.env, TMPDIR: TMP_DIR, TEMP: TMP_DIR, TMP: TMP_DIR },
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true
        });

        let stdout = '';
        let stderr = '';
        const keepEnd = (text) => (text.length > 200000 ? text.slice(-100000) : text);

        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT', stderr }));
        }, timeoutMs);

        child.stdout.on('data', (d) => { stdout = keepEnd(stdout + d); });
        child.stderr.on('data', (d) => { stderr = keepEnd(stderr + d); });

        child.on('error', (err) => {          // e.g. ENOENT (missing) or EACCES (not executable)
            clearTimeout(timer);
            reject(err);
        });

        child.on('close', (exitCode) => {
            clearTimeout(timer);
            if (exitCode === 0) return resolve({ stdout, stderr });
            reject(Object.assign(new Error(`yt-dlp exited with code ${exitCode}`), { exitCode, stderr, stdout }));
        });
    });
}

let readyPromise = null;

// Makes sure yt-dlp exists and works. Safe to call many times.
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
        })().catch((err) => {
            readyPromise = null;              // try again next time
            throw err;
        });
    }
    return readyPromise;
}

// ---------- one download at a time (the host has little memory) ----------

let busy = false;
function tryAcquire() {
    if (busy) return false;
    busy = true;
    return true;
}
function release() {
    busy = false;
}

// ---------- downloading ----------

function buildArgs(url, outDir, audioOnly) {
    const host = url.hostname.toLowerCase();
    const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');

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

    if (audioOnly) {
        // No ffmpeg on the host, so we take an audio-only stream as it is (usually .m4a)
        args.push('-f', 'ba[ext=m4a]/ba/b');
    } else {
        // One file that already has video + audio, up to ~720p, H.264 preferred (plays everywhere)
        args.push('-f', 'b[ext=mp4]/b', '-S', 'res:720,vcodec:h264');
    }

    // YouTube needs a JavaScript runtime; we use the Node that is running the bot
    if (isYouTube) args.push('--js-runtimes', `node:${process.execPath}`);

    if (fs.existsSync(COOKIES_FILE)) args.push('--cookies', COOKIES_FILE);
    if (PROXY) args.push('--proxy', PROXY);

    args.push(url.href);
    return args;
}

// Turns a technical error into a friendly Arabic message
function explainError(err) {
    const text = `${err.stderr || ''} ${err.message || ''}`.toLowerCase();

    if (err.code === 'TIMEOUT') return 'التحميل أخد وقت طويل وأوقفتو. جرب رابط تاني أو بعد شوية.';
    if (err.code === 'ENOENT' || err.code === 'EACCES') return 'أداة التحميل ما شغالة على السيرفر دا (yt-dlp).';
    if (text.includes('not a bot') || text.includes('confirm you')) {
        return 'يوتيوب حاجب السيرفر دا (بيحجب سيرفرات الاستضافة). جرب تيك توك أو انستغرام.';
    }
    if (text.includes('private')) return 'الفيديو دا خاص (Private) وما بقدر أحملو.';
    if (text.includes('login required') || text.includes('rate-limit reached') || text.includes('log in') || text.includes('cookies')) {
        return 'الموقع دا طالب تسجيل دخول للفيديو دا (محتاج cookies).';
    }
    if (text.includes('unsupported url')) return 'الرابط دا ما مدعوم.';
    if (text.includes('unavailable') || text.includes('removed') || text.includes('not found') || text.includes('404')) {
        return 'الفيديو دا غير متاح أو اتمسح.';
    }
    if (text.includes('no video') || text.includes('there is no video')) return 'ما لقيت فيديو في الرابط دا (ممكن يكون صور بس).';
    return 'ما قدرت أحمل الرابط دا.';
}

// Returns { filePath, title, ext, size, cleanup }. Call cleanup() when you finished sending the file.
async function download(url, { audioOnly = false } = {}) {
    await ensureReady();

    const jobDir = fs.mkdtempSync(path.join(WORK_DIR, 'job-'));
    const cleanup = () => fs.rmSync(jobDir, { recursive: true, force: true });

    try {
        const { stdout } = await run(buildArgs(url, jobDir, audioOnly), DOWNLOAD_TIMEOUT_MS);

        // The printed line looks like:  /path/file.mp4|~|Video title
        let filePath = null;
        let title = '';
        const line = stdout.split('\n').map(l => l.trim()).filter(l => l.includes('|~|')).pop();
        if (line) {
            const [printedPath, ...rest] = line.split('|~|');
            title = rest.join('|~|').trim();
            if (fs.existsSync(printedPath)) filePath = printedPath;
        }

        // Fallback: take the biggest finished file in the job folder
        if (!filePath) {
            const files = fs.readdirSync(jobDir)
                .filter(name => !/\.(part|ytdl|json|temp)$/i.test(name))
                .map(name => path.join(jobDir, name))
                .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
            filePath = files[0] || null;
        }

        if (!filePath) {
            throw Object.assign(new Error('no output file'), {
                userMessage: `ما نزل ملف. ممكن الحجم أكبر من ${MAX_MB}MB أو الرابط ما فيهو فيديو.`
            });
        }

        const size = fs.statSync(filePath).size;
        if (size > MAX_MB * 1024 * 1024) {
            throw Object.assign(new Error('file too large'), { userMessage: `الملف أكبر من ${MAX_MB}MB وما بقدر أرسلو.` });
        }

        return { filePath, title, ext: path.extname(filePath).slice(1).toLowerCase(), size, cleanup };
    } catch (err) {
        cleanup();
        if (!err.userMessage) {
            console.error('[downloader] yt-dlp failed:', String(err.stderr || err.message).slice(-800));
            err.userMessage = explainError(err);
        }
        throw err;
    }
}

module.exports = {
    findUrl,
    getAllowedUrl,
    ensureReady,
    download,
    tryAcquire,
    release,
    MAX_MB
};
