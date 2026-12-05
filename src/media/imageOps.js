'use strict';

const { MediaError } = require('./ffmpeg');

let sharpModule = null;

function loadSharp() {
    if (sharpModule) return sharpModule;
    try {
        sharpModule = require('sharp');
        sharpModule.cache({ memory: 64, files: 0, items: 50 });
        return sharpModule;
    } catch (error) {
        throw new MediaError('sharp is not installed', {
            code: 'SHARP_MISSING',
            userMessage: 'مكتبة معالجة الصور (sharp) ما متثبتة على السيرفر.'
        });
    }
}

const IMAGE_MIMES = new Set([
    'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
    'image/heic', 'image/heif', 'image/avif', 'image/tiff'
]);

function isImageMime(mime) {
    return IMAGE_MIMES.has(String(mime || '').split(';')[0].toLowerCase());
}

async function metadata(buffer) {
    return loadSharp()(buffer, { failOn: 'none' }).metadata();
}

async function toSticker(buffer, { animated = false } = {}) {
    const sharp = loadSharp();
    return sharp(buffer, { animated, failOn: 'none' })
        .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 80, loop: 0, delay: animated ? 40 : undefined })
        .toBuffer();
}

async function toImage(buffer, { format = 'png' } = {}) {
    const sharp = loadSharp();
    const pipeline = sharp(buffer, { animated: false, failOn: 'none' });
    if (format === 'jpeg' || format === 'jpg') return pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
    return pipeline.png().toBuffer();
}

async function resize(buffer, { width, height }) {
    return loadSharp()(buffer, { failOn: 'none' })
        .resize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), { fit: 'inside', withoutEnlargement: true })
        .toBuffer();
}

async function resizeGifOrImage(buffer, { width, height }) {
    return loadSharp()(buffer, { animated: true, failOn: 'none' })
        .resize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), { fit: 'inside', withoutEnlargement: true })
        .toBuffer();
}

async function cropSquare(buffer, size) {
    return loadSharp()(buffer, { failOn: 'none' })
        .resize(size, size, { fit: 'cover', position: 'centre' })
        .toBuffer();
}

async function cropTo(buffer, width, height) {
    return loadSharp()(buffer, { failOn: 'none' })
        .resize(width, height, { fit: 'cover', position: 'centre' })
        .toBuffer();
}

async function blur(buffer, sigma = 10) {
    return loadSharp()(buffer, { failOn: 'none' })
        .blur(Math.min(100, Math.max(0.3, sigma)))
        .toBuffer();
}

async function enhance(buffer) {
    return loadSharp()(buffer, { failOn: 'none' })
        .normalise()
        .sharpen({ sigma: 1.1 })
        .modulate({ saturation: 1.05 })
        .toBuffer();
}

async function compressImage(buffer, { quality = 70 } = {}) {
    return loadSharp()(buffer, { failOn: 'none' })
        .jpeg({ quality: Math.min(100, Math.max(10, quality)), mozjpeg: true })
        .toBuffer();
}

module.exports = {
    loadSharp,
    isImageMime,
    metadata,
    toSticker,
    toImage,
    resize,
    resizeGifOrImage,
    cropSquare,
    cropTo,
    blur,
    enhance,
    compressImage,
    IMAGE_MIMES
};
