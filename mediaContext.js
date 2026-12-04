// mediaContext.js — extracts actual image/sticker media for Gemini multimodal input

const SUPPORTED_IMAGE_MIMES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif'
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB safety limit

// `target` is either the message itself or message.quoted (both have type + download())
async function extractImagePart(target) {
    if (!target || (target.type !== 'image' && target.type !== 'sticker')) return null;

    try {
        const media = await target.download();
        if (!media || !media.buffer) return null;

        const mime = (media.mimetype || '').toLowerCase();
        if (!SUPPORTED_IMAGE_MIMES.has(mime)) return null;
        if (media.buffer.length > MAX_IMAGE_BYTES) return null;

        return {
            inlineData: {
                data: media.buffer.toString('base64'),
                mimeType: mime
            },
            kind: target.type,
            mimeType: mime
        };
    } catch (err) {
        console.error('[mediaContext] Failed to download media:', err.message);
        return null;
    }
}

// Checks the current message first, then the quoted message if present
async function getVisualInput(message) {
    if (!message) return null;

    const current = await extractImagePart(message);
    if (current) return current;

    if (message.quoted) {
        return extractImagePart(message.quoted);
    }

    return null;
}

module.exports = {
    getVisualInput
};
