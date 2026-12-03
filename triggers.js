// triggers.js — decides WHEN the bot should answer with AI, and what to send to the AI

const DEBUG = true; // set to false when everything works

function log(...args) {
    if (DEBUG) console.log('[triggers]', ...args);
}

// "249912345678@c.us" -> "249912345678"
function userPart(id) {
    const serialized = typeof id === 'string' ? id : (id && id._serialized) || '';
    return serialized.split('@')[0];
}

// Remove "!ask" and @mentions from the text
function clean(text) {
    return text.replace(/^!ask\s*/i, '').replace(/@\d+/g, '').trim();
}

// Build fallback text when a message has media (like sticker or image) and no text
function getMediaFallbackText(message) {
    if (message.type === 'sticker') return 'Sent a sticker';
    if (message.type === 'image') return 'Sent an image';
    if (message.type === 'video') return 'Sent a video';
    if (message.hasMedia) return `Sent ${message.type || 'media'}`;
    return '';
}

// Was the bot tagged in this message?
async function isBotMentioned(client, message) {
    const mentionedIds = message.mentionedIds || [];
    if (mentionedIds.length === 0) return false;

    const myUser = client.info && client.info.wid ? client.info.wid.user : null;
    if (!myUser) return false;

    log('mentionedIds =', mentionedIds, '| bot user =', myUser);

    // Check 1: compare the number part of each mentioned id with the bot's number
    if (mentionedIds.map(userPart).includes(myUser)) return true;

    // Check 2: ask WhatsApp for the mentioned contacts and see if one of them is me
    try {
        const contacts = await message.getMentions();
        return contacts.some(contact => contact.isMe);
    } catch (err) {
        log('getMentions failed:', err.message);
        return false;
    }
}

// Is this message a reply to one of the bot's own messages?
async function isReplyToBot(message) {
    if (!message.hasQuotedMsg) return false;

    try {
        const quoted = await message.getQuotedMessage();
        return Boolean(quoted && quoted.fromMe);
    } catch (err) {
        log('getQuotedMessage failed:', err.message);
        return false;
    }
}

// Returns null (stay silent) or { reason, prompt }
async function getTrigger(client, message, text) {
    // Ignore WhatsApp Status updates
    if (message.from === 'status@broadcast') return null;

    const isGroup = message.from.endsWith('@g.us');
    const hasMediaOrQuote = Boolean(message.hasMedia || message.hasQuotedMsg);

    // Stay silent only if there is no text AND no media/quoted message
    if (!text && !hasMediaOrQuote) return null;

    const mediaFallback = getMediaFallbackText(message);
    const effectiveText = text || mediaFallback;

    // 1. Explicit !ask works everywhere
    if (/^!ask(\s|$)/i.test(effectiveText)) {
        return { reason: 'ask', prompt: clean(effectiveText) || 'Hello' };
    }

    // 2. Private chat: answer text, media, or replies
    if (!isGroup) {
        return {
            reason: 'dm',
            prompt: clean(effectiveText) || 'What do you think about this?'
        };
    }

    // 3. Group: answer only if the bot is tagged or replied to
    if (await isBotMentioned(client, message)) {
        return {
            reason: 'mention',
            prompt: clean(effectiveText) || 'What do you think about this?'
        };
    }
    if (await isReplyToBot(message)) {
        return {
            reason: 'reply',
            prompt: clean(effectiveText) || 'What do you think about this?'
        };
    }

    return null;
}

module.exports = { getTrigger };