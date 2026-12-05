'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { CommandError, getMediaTarget, downloadTarget, writeTemp, removeDir } = require('./helpers');
const { ensureFfmpeg, probe, MediaError } = require('../media/ffmpeg');
const { formatBytes } = require('../utils/text');

async function requireFfmpeg(message) {
    const info = await ensureFfmpeg();
    if (!info.available) {
        await message.reply('❌ ffmpeg ما متوفر على السيرفر، العملية دي ما بتشتغل هسي.');
        return null;
    }
    return info;
}

async function getTargetOrFail(message, allowedTypes, hint = 'اعمل رد على الصورة أو الملف المطلوب.') {
    const target = getMediaTarget(message, allowedTypes);
    if (!target) throw new CommandError('no media', `ما لقيت الملف المطلوب. ${hint}`);
    return target;
}

async function downloadOrFail(target, maxBytes = 30 * 1024 * 1024) {
    const media = await downloadTarget(target);
    if (!media) throw new CommandError('download failed', 'ما قدرت أنزل الملف دا، جرب تاني.');
    if (media.buffer.length > maxBytes) {
        throw new CommandError('too large', `الملف كبير (${formatBytes(media.buffer.length)}). الحد ${formatBytes(maxBytes)}.`);
    }
    return media;
}

async function withTempInput(media, extension, task) {
    const temp = writeTemp(media.buffer, extension);
    try {
        return await task(temp);
    } finally {
        removeDir(temp.dir);
    }
}

async function probeBuffer(buffer, extension = 'mp4') {
    const temp = writeTemp(buffer, extension);
    try {
        const data = await probe(temp.file);
        return data;
    } finally {
        removeDir(temp.dir);
    }
}

async function sendFile(message, filePath, { mimetype, caption = '', asDocument = false, fileName = '' } = {}) {
    const source = { url: filePath };
    const name = fileName || path.basename(filePath);
    if (asDocument) {
        return message.send({ document: source, mimetype, fileName: name, caption });
    }
    if (String(mimetype || '').startsWith('video/')) {
        return message.send({ video: source, mimetype, caption });
    }
    if (String(mimetype || '').startsWith('audio/')) {
        return message.send({ audio: source, mimetype });
    }
    if (String(mimetype || '').startsWith('image/')) {
        return message.send({ image: source, mimetype, caption });
    }
    return message.send({ document: source, mimetype, fileName: name, caption });
}

async function sendBuffer(message, buffer, { mimetype, caption = '', asDocument = false, fileName = 'file' } = {}) {
    if (asDocument) return message.send({ document: buffer, mimetype, fileName, caption });
    if (String(mimetype || '').startsWith('image/')) return message.send({ image: buffer, mimetype, caption });
    if (String(mimetype || '').startsWith('audio/')) return message.send({ audio: buffer, mimetype });
    if (String(mimetype || '').startsWith('video/')) return message.send({ video: buffer, mimetype, caption });
    return message.send({ document: buffer, mimetype, fileName, caption });
}

function parseDimension(value, { max = 4096 } = {}) {
    const match = String(value || '').trim().match(/^(\d{1,4})\s*[x×]\s*(\d{1,4})$/i);
    if (!match) return null;
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!width || !height || width > max || height > max) return null;
    return { width, height };
}

async function cleanupFiles(...dirs) {
    for (const dir of dirs) removeDir(dir);
}

function mediaExtension(mimetype, fallback = 'bin') {
    const map = {
        'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
        'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
        'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
        'application/pdf': 'pdf'
    };
    return map[String(mimetype || '').split(';')[0].toLowerCase()] || fallback;
}

module.exports = {
    requireFfmpeg,
    getTargetOrFail,
    downloadOrFail,
    withTempInput,
    probeBuffer,
    sendFile,
    sendBuffer,
    parseDimension,
    cleanupFiles,
    mediaExtension,
    MediaError,
    fs,
    path
};
