'use strict';

// mediaContext.js — turn WhatsApp attachments into provider-safe inline data.
//
// Images/stickers (and a single frame from a video) go to vision-capable
// providers. Audio and PDFs only go to providers that advertise support
// (currently Gemini).

const fs = require('node:fs');
const path = require('node:path');
const { tempDir } = require('./src/utils/files');
const { extractFrame } = require('./src/media/video');
const { MediaError } = require('./src/media/ffmpeg');

const IMAGE_MIMES = new Set([
    'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
    'image/heic', 'image/heif', 'image/avif'
]);
const AUDIO_MIMES = new Set([
    'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav',
    'audio/x-wav', 'audio/webm', 'audio/flac', 'audio/opus', 'audio/amr'
]);

const DEFAULT_LIMITS = {
    image: 10 * 1024 * 1024,
    audio: 20 * 1024 * 1024,
    pdf: 20 * 1024 * 1024,
    video: 64 * 1024 * 1024
};

function cleanMime(mime) {
    return String(mime || '').split(';')[0].trim().toLowerCase();
}

function limitsFrom(config) {
    const media = config?.media || {};
    return {
        image: (media.maxImageMb || 10) * 1024 * 1024,
        audio: (media.maxAudioMb || 20) * 1024 * 1024,
        pdf: (media.maxDocumentMb || 20) * 1024 * 1024,
        video: (media.maxMb || 64) * 1024 * 1024
    };
}

async function withDownloaded(target, limits, maxBytes, callback) {
    if (!target || typeof target.download !== 'function') return null;
    let media;
    try {
        media = await target.download();
    } catch (error) {
        console.error('[mediaContext] download failed:', error.message);
        return null;
    }
    if (!media?.buffer?.length) return null;
    if (media.buffer.length > maxBytes) {
        console.warn(`[mediaContext] attachment too large (${media.buffer.length} > ${maxBytes})`);
        return null;
    }
    return callback(media);
}

function inline(media, mime, kind) {
    return {
        inlineData: {
            data: media.buffer.toString('base64'),
            mimeType: cleanMime(mime)
        },
        kind,
        mimeType: cleanMime(mime)
    };
}

async function imageFrom(target, config) {
    if (!target || !['image', 'sticker'].includes(target.type)) return null;
    const limits = limitsFrom(config);
    return withDownloaded(target, limits, limits.image, (media) => {
        const mime = cleanMime(media.mimetype || (target.type === 'sticker' ? 'image/webp' : ''));
        if (!IMAGE_MIMES.has(mime)) return null;
        return inline(media, mime, target.type);
    });
}

async function frameFromVideo(target, config) {
    if (!target || target.type !== 'video') return null;
    const limits = limitsFrom(config);
    return withDownloaded(target, limits, limits.video, async (media) => {
        const dir = tempDir('tread-vframe-');
        const input = path.join(dir, 'input.mp4');
        try {
            fs.writeFileSync(input, media.buffer);
            const frame = await extractFrame(input);
            const buffer = fs.readFileSync(frame.filePath);
            if (buffer.length > limits.image) return null;
            return {
                inlineData: {
                    data: buffer.toString('base64'),
                    mimeType: frame.mimetype
                },
                kind: 'video-frame',
                mimeType: frame.mimetype
            };
        } catch (error) {
            if (!(error instanceof MediaError) || error.code !== 'FFMPEG_MISSING') {
                console.error('[mediaContext] video frame extraction failed:', error.message);
            }
            return null;
        } finally {
            try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
        }
    });
}

async function audioFrom(target, config) {
    if (!target || target.type !== 'audio') return null;
    const limits = limitsFrom(config);
    return withDownloaded(target, limits, limits.audio, (media) => {
        const mime = cleanMime(media.mimetype || 'audio/ogg');
        if (!AUDIO_MIMES.has(mime)) return null;
        return inline(media, mime, 'audio');
    });
}

async function pdfFrom(target, config) {
    if (!target || target.type !== 'document') return null;
    const limits = limitsFrom(config);
    return withDownloaded(target, limits, limits.pdf, (media) => {
        const mime = cleanMime(media.mimetype || '');
        if (mime !== 'application/pdf') return null;
        return inline(media, 'application/pdf', 'document');
    });
}

async function attachmentFrom(target, config) {
    if (!target) return null;
    if (target.type === 'image' || target.type === 'sticker') return imageFrom(target, config);
    if (target.type === 'video') return frameFromVideo(target, config);
    if (target.type === 'audio') return audioFrom(target, config);
    if (target.type === 'document') return pdfFrom(target, config);
    return null;
}

/**
 * Backwards-compatible visual input: current message first, then quoted.
 */
async function getVisualInput(message, config = null) {
    if (!message) return null;
    const current = await attachmentFrom(message, config);
    if (current && (current.kind === 'image' || current.kind === 'sticker' || current.kind === 'video-frame')) return current;
    if (message.quoted) {
        const quoted = await attachmentFrom(message.quoted, config);
        if (quoted && (quoted.kind === 'image' || quoted.kind === 'sticker' || quoted.kind === 'video-frame')) return quoted;
    }
    return null;
}

async function getAudioInput(message, config = null) {
    if (!message) return null;
    const current = await audioFrom(message, config) || await audioFrom(message.quoted, config);
    return current || null;
}

async function getPdfInput(message, config = null) {
    if (!message) return null;
    return await pdfFrom(message, config) || await pdfFrom(message.quoted, config) || null;
}

/**
 * Collect all attachments for a single AI request. At most one image and one
 * audio/PDF attachment are sent to keep requests small and predictable.
 */
async function getAttachmentInputs(message, config = null) {
    const result = { images: [], audio: null, pdf: null, kinds: [] };
    if (!message) return result;

    const targets = [message, message.quoted].filter(Boolean);
    for (const target of targets) {
        if (result.images.length === 0) {
            const image = await imageFrom(target, config) || await frameFromVideo(target, config);
            if (image) {
                result.images.push({ mimeType: image.mimeType, data: image.inlineData.data });
                result.kinds.push(image.kind);
            }
        }
        if (!result.audio) {
            const audio = await audioFrom(target, config);
            if (audio) {
                result.audio = { mimeType: audio.mimeType, data: audio.inlineData.data };
                result.kinds.push('audio');
            }
        }
        if (!result.pdf) {
            const pdf = await pdfFrom(target, config);
            if (pdf) {
                result.pdf = { mimeType: pdf.mimeType, data: pdf.inlineData.data };
                result.kinds.push('document');
            }
        }
    }
    return result;
}

function getPlaceholder(message) {
    if (!message) return '';
    const type = message.type;
    if (type === 'image') return 'أرسل صورة';
    if (type === 'sticker') return 'أرسل ملصق';
    if (type === 'video') return 'أرسل فيديو';
    if (type === 'audio') return 'أرسل تسجيل صوتي';
    if (type === 'document') return 'أرسل ملف';
    return '';
}

module.exports = {
    getVisualInput,
    getAudioInput,
    getPdfInput,
    getAttachmentInputs,
    getPlaceholder,
    imageFrom,
    videoFrameFrom: frameFromVideo,
    audioFrom,
    pdfFrom,
    attachmentFrom,
    IMAGE_MIMES,
    AUDIO_MIMES,
    DEFAULT_LIMITS
};
