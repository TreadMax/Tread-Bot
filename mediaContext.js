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

async function extractImagePart(msg) {
    if (!msg) return null;

    const isImageOrSticker =
        msg.type === 'image' ||
        msg.type === 'sticker' ||
        Boolean(msg.hasMedia);

    if (!isImageOrSticker) return null;

    try {
        const media = await msg.downloadMedia();
        if (!media || !media.data || !media.mimetype) {
            return null;
        }

        // Only pass supported image/sticker mime types as inlineData
        if (!SUPPORTED_IMAGE_MIMES.has(media.mimetype.toLowerCase())) {
            return null;
        }

        return {
            inlineData: {
                data: media.data,
                mimeType: media.mimetype
            },
            kind: msg.type || 'image',
            mimeType: media.mimetype
        };
    } catch (err) {
        console.error('[mediaContext] Failed to download media:', err.message);
        return null;
    }
}

// Checks current message first, then quoted message if present
async function getVisualInput(message) {
    if (!message) return null;

    // 1. Check current message if it's an image or sticker
    if (message.type === 'image' || message.type === 'sticker') {
        const currentPart = await extractImagePart(message);
        if (currentPart) return currentPart;
    }

    // 2. Otherwise check quoted message if replying to an image or sticker
    if (message.hasQuotedMsg) {
        try {
            const quoted = await message.getQuotedMessage();
            if (quoted && (quoted.type === 'image' || quoted.type === 'sticker' || quoted.hasMedia)) {
                const quotedPart = await extractImagePart(quoted);
                if (quotedPart) return quotedPart;
            }
        } catch (err) {
            console.error('[mediaContext] Failed to read quoted media:', err.message);
        }
    }

    return null;
}

module.exports = {
    getVisualInput
};