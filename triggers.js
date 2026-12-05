// triggers.js — decides WHEN the bot should answer with AI, and what to send.

const { numberPart, getBotNumbers } = require('./adapter');

const DEBUG = process.env.DEBUG_TRIGGERS === 'true'; // set DEBUG_TRIGGERS=true to see details

function log(...args) {
    if (DEBUG) console.log('[triggers]', ...args);
}

// Remove "!ask" and @mentions from the text
function clean(text) {
    return String(text || '').replace(/^!ask\s*/i, '').replace(/@\d+/g, '').trim();
}

function getMediaFallbackText(message) {
    if (message.type === 'sticker') return 'Sent a sticker';
    if (message.type === 'image') return 'Sent an image';
    if (message.type === 'video') return 'Sent a video';
    if (message.type === 'audio') return 'Sent a voice note';
    if (message.type === 'document') return 'Sent a document';
    return '';
}

function isBotMentioned(sock, message) {
    const mentioned = (message.mentionedJids || []).map(numberPart).filter(Boolean);
    if (mentioned.length === 0) return false;

    const botNumbers = getBotNumbers(sock);
    log('mentioned =', mentioned, '| bot numbers =', [...botNumbers]);
    return mentioned.some(n => botNumbers.has(n));
}

function isReplyToBot(message) {
    return Boolean(message.quoted && message.quoted.fromMe);
}

function groupMode() {
    const mode = String(process.env.GROUP_TRIGGER || 'mention_or_reply').toLowerCase();
    return ['mention', 'mention_or_reply', 'all'].includes(mode) ? mode : 'mention_or_reply';
}

// Returns null (stay silent) or { reason, prompt }
function getTrigger(sock, message, text, config = null) {
    const effectiveText = text || getMediaFallbackText(message);

    if (!effectiveText && !message.hasQuotedMsg && !message.hasMedia) return null;

    // 1. Explicit !ask works everywhere (the !ask command also handles it).
    if (/^!ask(\s|$)/i.test(effectiveText)) {
        return { reason: 'ask', prompt: clean(effectiveText) || 'Hello' };
    }

    // 2. Private chat: always answer.
    if (!message.isGroup) {
        return { reason: 'dm', prompt: clean(effectiveText) || getMediaFallbackText(message) || 'What do you think about this?' };
    }

    // 3. Groups: behaviour is configurable. The safe default preserves the
    // old behaviour (mention or reply to the bot).
    const mode = config?.whatsapp?.groupTrigger || groupMode();
    if (mode === 'all') {
        const prefix = config?.commandPrefix || '!';
        if (String(effectiveText).startsWith(prefix)) return null;
        return { reason: 'group-all', prompt: clean(effectiveText) || getMediaFallbackText(message) || 'What do you think about this?' };
    }
    if (isBotMentioned(sock, message)) {
        return { reason: 'mention', prompt: clean(effectiveText) || getMediaFallbackText(message) || 'What do you think about this?' };
    }
    if (mode !== 'mention' && isReplyToBot(message)) {
        return { reason: 'reply', prompt: clean(effectiveText) || getMediaFallbackText(message) || 'What do you think about this?' };
    }

    return null;
}

module.exports = { getTrigger, clean };
