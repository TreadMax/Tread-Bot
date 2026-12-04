// triggers.js — decides WHEN the bot should answer with AI, and what to send to the AI

const { numberPart, getBotNumbers } = require('./adapter');

const DEBUG = process.env.DEBUG_TRIGGERS === 'true'; // set DEBUG_TRIGGERS=true in .env to see details

function log(...args) {
    if (DEBUG) console.log('[triggers]', ...args);
}

// Remove "!ask" and @mentions from the text
function clean(text) {
    return text.replace(/^!ask\s*/i, '').replace(/@\d+/g, '').trim();
}

// Text we pretend the user wrote when they sent only an image/sticker/video
function getMediaFallbackText(message) {
    if (message.type === 'sticker') return 'Sent a sticker';
    if (message.type === 'image') return 'Sent an image';
    if (message.type === 'video') return 'Sent a video';
    return '';
}

// Was the bot tagged in this message?
// Mentions can arrive as the phone id OR as a LID, so we compare the number part against both.
function isBotMentioned(sock, message) {
    const mentioned = (message.mentionedJids || []).map(numberPart).filter(Boolean);
    if (mentioned.length === 0) return false;

    const botNumbers = getBotNumbers(sock);
    log('mentioned =', mentioned, '| bot numbers =', [...botNumbers]);

    return mentioned.some(n => botNumbers.has(n));
}

// Is this message a reply to one of the bot's own messages?
function isReplyToBot(message) {
    return Boolean(message.quoted && message.quoted.fromMe);
}

// Returns null (stay silent) or { reason, prompt }
function getTrigger(sock, message, text) {
    const effectiveText = text || getMediaFallbackText(message);

    // Nothing to answer (reactions, system messages, audio/documents with no text...)
    if (!effectiveText && !message.hasQuotedMsg) return null;

    // 1. Explicit !ask works everywhere
    if (/^!ask(\s|$)/i.test(effectiveText)) {
        return { reason: 'ask', prompt: clean(effectiveText) || 'Hello' };
    }

    // 2. Private chat: always answer
    if (!message.isGroup) {
        return { reason: 'dm', prompt: clean(effectiveText) || 'What do you think about this?' };
    }

    // 3. Group: answer only if the bot is tagged or someone replied to the bot
    if (isBotMentioned(sock, message)) {
        return { reason: 'mention', prompt: clean(effectiveText) || 'What do you think about this?' };
    }
    if (isReplyToBot(message)) {
        return { reason: 'reply', prompt: clean(effectiveText) || 'What do you think about this?' };
    }

    return null;
}

module.exports = { getTrigger };
