'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const BIN_DIR = path.join(ROOT, 'bin');
const exe = process.platform === 'win32' ? '.exe' : '';

class MediaError extends Error {
    constructor(message, { code = 'MEDIA_ERROR', userMessage = '', stderr = '' } = {}) {
        super(message);
        this.name = 'MediaError';
        this.code = code;
        this.userMessage = userMessage || message;
        this.stderr = stderr;
    }
}

function runProcess(bin, args, { timeoutMs = 15000, cwd, maxBytes = 2 * 1024 * 1024 } = {}) {
    return new Promise((resolve, reject) => {
        let child;
        try {
            child = spawn(bin, args, {
                cwd,
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true
            });
        } catch (error) {
            reject(new MediaError(error.message, { code: 'ENOENT', userMessage: 'الأداة غير متوفرة على السيرفر' }));
            return;
        }

        const out = [];
        const err = [];
        let size = 0;
        const timer = setTimeout(() => {
            try { child.kill('SIGKILL'); } catch (_) { /* ignore */ }
            reject(new MediaError('process timeout', { code: 'TIMEOUT', userMessage: 'العملية اتأخرت شديد' }));
        }, timeoutMs);

        child.stdout.on('data', chunk => {
            if (size < maxBytes) {
                out.push(chunk);
                size += chunk.length;
            }
        });
        child.stderr.on('data', chunk => {
            err.push(chunk);
            if (err.length > 200) err.shift();
        });
        child.on('error', error => {
            clearTimeout(timer);
            reject(new MediaError(error.message, {
                code: error.code || 'SPAWN_ERROR',
                userMessage: error.code === 'ENOENT' ? 'الأداة غير متوفرة على السيرفر' : 'فشل تشغيل الأداة'
            }));
        });
        child.on('close', code => {
            clearTimeout(timer);
            const stdout = Buffer.concat(out).toString('utf8');
            const stderr = Buffer.concat(err).toString('utf8');
            if (code === 0) resolve({ stdout, stderr });
            else reject(new MediaError(`process exited ${code}`, {
                code: 'EXIT',
                userMessage: 'الأداة فشلت في تنفيذ العملية',
                stderr: stderr.slice(-3000)
            }));
        });
    });
}

function wingetFfmpegCandidates() {
    if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return [];
    const root = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    let packages = [];
    try {
        packages = fs.readdirSync(root);
    } catch (_) {
        return [];
    }
    const candidates = [];
    for (const pkg of packages) {
        if (!/^Gyan\.FFmpeg/i.test(pkg)) continue;
        let versions = [];
        try { versions = fs.readdirSync(path.join(root, pkg)); } catch (_) { continue; }
        for (const version of versions) {
            candidates.push(path.join(root, pkg, version, 'bin', `ffmpeg${exe}`));
        }
    }
    return candidates;
}

function candidatesFor(name) {
    const envPath = name === 'ffmpeg' ? process.env.FFMPEG_PATH : process.env.FFPROBE_PATH;
    const list = [];
    if (envPath) {
        try {
            const stat = fs.statSync(envPath);
            list.push(stat.isDirectory() ? path.join(envPath, `${name}${exe}`) : envPath);
        } catch (_) { /* ignore */ }
    }
    list.push(path.join(BIN_DIR, `${name}${exe}`));
    if (name === 'ffmpeg') list.push(...wingetFfmpegCandidates());
    return [...new Set(list.filter(Boolean))];
}

let detectPromise = null;
let info = { ffmpeg: null, ffprobe: null, dir: null, available: false };

async function verify(bin) {
    const result = await runProcess(bin, ['-version'], { timeoutMs: 10000, maxBytes: 20000 });
    return /ffmpeg version|ffprobe version/i.test(result.stdout);
}

async function detect() {
    let ffmpeg = null;
    for (const candidate of candidatesFor('ffmpeg')) {
        if (!fs.existsSync(candidate)) continue;
        try {
            if (await verify(candidate)) { ffmpeg = candidate; break; }
        } catch (_) { /* try next */ }
    }

    if (!ffmpeg) {
        try {
            if (await verify(`ffmpeg${exe}`)) ffmpeg = `ffmpeg${exe}`;
        } catch (_) { /* not on PATH */ }
    }

    let ffprobe = null;
    if (ffmpeg) {
        const dir = path.isAbsolute(ffmpeg) ? path.dirname(ffmpeg) : null;
        const probeCandidates = [
            ...(dir ? [path.join(dir, `ffprobe${exe}`)] : []),
            ...candidatesFor('ffprobe')
        ];
        for (const candidate of [...new Set(probeCandidates)]) {
            if (!fs.existsSync(candidate)) continue;
            try {
                if (await verify(candidate)) { ffprobe = candidate; break; }
            } catch (_) { /* try next */ }
        }
        if (!ffprobe) {
            try {
                if (await verify(`ffprobe${exe}`)) ffprobe = `ffprobe${exe}`;
            } catch (_) { /* not on PATH */ }
        }
    }

    info = {
        ffmpeg,
        ffprobe,
        dir: ffmpeg && path.isAbsolute(ffmpeg) ? path.dirname(ffmpeg) : null,
        available: Boolean(ffmpeg)
    };
    return info;
}

async function ensureFfmpeg() {
    if (!detectPromise) detectPromise = detect().catch(error => {
        detectPromise = null;
        throw error;
    });
    return detectPromise;
}

function getInfo() {
    return { ...info };
}

async function runFfmpeg(args, { timeoutMs = 120000, cwd } = {}) {
    const current = await ensureFfmpeg();
    if (!current.ffmpeg) {
        throw new MediaError('ffmpeg is not installed', {
            code: 'FFMPEG_MISSING',
            userMessage: 'ffmpeg ما متوفر على السيرفر، العملية دي ما بتشتغل هسي.'
        });
    }
    return runProcess(current.ffmpeg, ['-hide_banner', '-nostdin', '-y', ...args], { timeoutMs, cwd });
}

async function probe(filePath) {
    const current = await ensureFfmpeg();
    if (!current.ffprobe) {
        throw new MediaError('ffprobe is not installed', {
            code: 'FFPROBE_MISSING',
            userMessage: 'ffprobe ما متوفر على السيرفر.'
        });
    }
    const { stdout } = await runProcess(
        current.ffprobe,
        ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        { timeoutMs: 30000, maxBytes: 2 * 1024 * 1024 }
    );
    return JSON.parse(stdout);
}

module.exports = {
    MediaError,
    runProcess,
    ensureFfmpeg,
    runFfmpeg,
    probe,
    getInfo,
    BIN_DIR
};
