'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { runFfmpeg, MediaError } = require('./ffmpeg');
const { tempDir } = require('../utils/files');

function extOf(filePath) {
    return path.extname(String(filePath || '')).toLowerCase();
}

async function toAudio(inputPath, { format = 'mp3', bitrate = '128k' } = {}) {
    const dir = tempDir('tread-audio-');
    const output = path.join(dir, `output.${format === 'm4a' ? 'm4a' : 'mp3'}`);
    try {
        const args = ['-i', inputPath, '-vn'];
        if (format === 'm4a') args.push('-c:a', 'aac', '-b:a', bitrate);
        else args.push('-c:a', 'libmp3lame', '-b:a', bitrate);
        args.push(output);
        await runFfmpeg(args);
        return { filePath: output, dir, ext: path.extname(output).slice(1), mimetype: format === 'm4a' ? 'audio/mp4' : 'audio/mpeg' };
    } catch (error) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        throw error;
    }
}

async function toMp4(inputPath, { crf = 23, maxWidth = 1280 } = {}) {
    const dir = tempDir('tread-video-');
    const output = path.join(dir, 'output.mp4');
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vf', `scale='min(${maxWidth},iw)':-2`,
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf),
            '-c:a', 'aac', '-b:a', '128k',
            '-movflags', '+faststart',
            output
        ]);
        return { filePath: output, dir, ext: 'mp4', mimetype: 'video/mp4' };
    } catch (error) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        throw error;
    }
}

async function imageToVideo(inputPath, { duration = 3, width = 720, height = 720 } = {}) {
    const dir = tempDir('tread-imgvid-');
    const output = path.join(dir, 'output.mp4');
    try {
        await runFfmpeg([
            '-loop', '1',
            '-i', inputPath,
            '-t', String(Math.min(15, Math.max(1, duration))),
            '-vf', `scale=${Math.max(2, width)}:${Math.max(2, height)}:force_original_aspect_ratio=decrease,pad=${Math.max(2, width)}:${Math.max(2, height)}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
            '-r', '25',
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
            '-an',
            output
        ]);
        return { filePath: output, dir, ext: 'mp4', mimetype: 'video/mp4' };
    } catch (error) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        throw error;
    }
}

async function videoToSticker(inputPath) {
    const dir = tempDir('tread-vsticker-');
    const output = path.join(dir, 'sticker.webp');
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-t', '6',
            '-vf', 'fps=15,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
            '-c:v', 'libwebp', '-lossless', '0', '-q:v', '60', '-loop', '0',
            '-an',
            output
        ]);
        return { filePath: output, dir, ext: 'webp', mimetype: 'image/webp' };
    } catch (error) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        throw error;
    }
}

async function compressVideo(inputPath, { crf = 28, maxWidth = 854 } = {}) {
    const dir = tempDir('tread-vcompress-');
    const output = path.join(dir, 'output.mp4');
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vf', `scale='min(${maxWidth},iw)':-2`,
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf),
            '-c:a', 'aac', '-b:a', '96k',
            '-movflags', '+faststart',
            output
        ]);
        return { filePath: output, dir, ext: 'mp4', mimetype: 'video/mp4' };
    } catch (error) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        throw error;
    }
}

async function extractFrame(inputPath) {
    const dir = tempDir('tread-frame-');
    const output = path.join(dir, 'frame.jpg');
    try {
        await runFfmpeg([
            '-i', inputPath,
            '-vf', "thumbnail,scale='min(1280,iw)':-2",
            '-frames:v', '1',
            '-q:v', '3',
            output
        ]);
        return { filePath: output, dir, ext: 'jpg', mimetype: 'image/jpeg' };
    } catch (error) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        throw error;
    }
}

function isVideoExt(filePath) {
    return ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.3gp'].includes(extOf(filePath));
}

function isAudioExt(filePath) {
    return ['.mp3', '.m4a', '.ogg', '.opus', '.aac', '.wav', '.flac', '.webm'].includes(extOf(filePath));
}

module.exports = {
    toAudio,
    toMp4,
    imageToVideo,
    videoToSticker,
    compressVideo,
    extractFrame,
    isVideoExt,
    isAudioExt,
    MediaError
};
