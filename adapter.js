// adapter.js — turns a raw Baileys message into a simple, friendly object.
//
// Baileys gives us deeply nested "proto" messages. The rest of the bot (triggers,
// commands, quote/media context) only wants simple fields like message.body,
// message.hasQuotedMsg, message.reply(...). This file is the single place that
// knows about Baileys' message format.

const { loadBaileys } = require('./baileys');

// ---------- small helpers ----------

// "249912345678:12@s.whatsapp.net" / "123456789@lid" -> "249912345678" / "123456789"
function numberPart(jid) {
    if (!jid) return '';
    return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
}

// WhatsApp now has two identities per person: phone JID (@s.whatsapp.net) and LID (@lid).
// The bot has both too, so we collect both numbers.
function getBotNumbers(sock) {
    const ids = [sock?.user?.id, sock?.user?.lid];
    return new Set(ids.map(numberPart).filter(Boolean));
}

function toSeconds(ts) {
    if (!ts) return 0;
    if (typeof ts === 'object' && typeof ts.toNumber === 'function') return ts.toNumber();
    return Number(ts) || 0;
}

// ---------- reading the message content ----------

// Messages can be wrapped (disappearing messages, view-once, ...). Unwrap them.
const WRAPPERS = [
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'documentWithCaptionMessage'
];

function unwrap(message) {
    let current = message;
    for (let i = 0; i < 5 && current; i++) {
        const wrapper = WRAPPERS.find(name => current[name] && current[name].message);
        if (!wrapper) break;
        current = current[wrapper].message;
    }
    return current || null;
}

const TYPE_MAP = {
    conversation: 'chat',
    extendedTextMessage: 'chat',
    imageMessage: 'image',
    videoMessage: 'video',
    stickerMessage: 'sticker',
    audioMessage: 'audio',
    documentMessage: 'document'
};

const TEXT_KEYS = new Set(['extendedTextMessage', 'imageMessage', 'videoMessage', 'documentMessage']);

const MEDIA_KEYS = new Set(['imageMessage', 'videoMessage', 'stickerMessage', 'audioMessage', 'documentMessage']);

function describeContent(content) {
    const key = content
        ? Object.keys(content).find(k => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage')
        : null;
    const part = key ? content[key] : null;

    // Only these kinds of messages carry text the user typed
    // (reactions also have a "text" field, but that is just the emoji, so we ignore it)
    let body = '';
    if (key === 'conversation' && typeof part === 'string') body = part;          // plain string
    else if (TEXT_KEYS.has(key) && part && typeof part === 'object') body = part.text || part.caption || '';

    return {
        type: TYPE_MAP[key] || key || 'unknown',
        body: String(body).trim(),
        hasMedia: MEDIA_KEYS.has(key),
        mimetype: (part && part.mimetype) || '',
        contextInfo: (part && typeof part === 'object' && part.contextInfo) || null
    };
}

// ---------- media download ----------

async function downloadMedia(sock, fakeOrRealMsg, mimetype) {
    const { downloadMediaMessage } = await loadBaileys();
    const pino = require('pino');
    const buffer = await downloadMediaMessage(
        fakeOrRealMsg,
        'buffer',
        {},
        { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
    );
    if (!buffer || !buffer.length) return null;
    return { buffer, mimetype: mimetype || '' };
}

// ---------- sent-message store (Baileys uses it to re-send if a phone could not decrypt) ----------

const sentMessages = new Map();
const MAX_STORED = 500;

function rememberSent(sent) {
    if (!sent || !sent.key || !sent.key.id || !sent.message) return;
    sentMessages.set(sent.key.id, sent.message);
    if (sentMessages.size > MAX_STORED) {
        sentMessages.delete(sentMessages.keys().next().value);
    }
}

function getStoredMessage(key) {
    return key && key.id ? sentMessages.get(key.id) : undefined;
}

// ---------- the adapter ----------

function adaptMessage(sock, rawMsg) {
    const key = rawMsg.key || {};
    const chatId = key.remoteJid || '';
    const isGroup = chatId.endsWith('@g.us');

    const info = describeContent(unwrap(rawMsg.message));
    const ctx = info.contextInfo;
    const botNumbers = getBotNumbers(sock);

    // Who sent it? In groups: participant. In private chats: the chat itself.
    // "Alt" fields carry the other identity (phone <-> LID) when WhatsApp provides it.
    const sender = isGroup ? (key.participant || '') : chatId;
    const senderAlt = isGroup ? (key.participantAlt || '') : (key.remoteJidAlt || '');
    const senderNumbers = [sender, senderAlt].map(numberPart).filter(Boolean);

    // The message this one replies to (if any)
    let quoted = null;
    if (ctx && ctx.quotedMessage) {
        const qInfo = describeContent(unwrap(ctx.quotedMessage));
        const qSender = ctx.participant || '';
        const qFromMe = botNumbers.has(numberPart(qSender));
        const qMsg = {
            key: {
                remoteJid: chatId,
                id: ctx.stanzaId,
                fromMe: qFromMe,
                participant: isGroup ? qSender : undefined
            },
            message: ctx.quotedMessage
        };

        quoted = {
            body: qInfo.body,
            type: qInfo.type,
            hasMedia: qInfo.hasMedia,
            mimetype: qInfo.mimetype,
            fromMe: qFromMe,
            author: qSender,
            download: () => downloadMedia(sock, qMsg, qInfo.mimetype)
        };
    }

    return {
        raw: rawMsg,
        rawKey: key,
        id: key.id,
        from: chatId,              // chat id (used as memory / cooldown key)
        isGroup,
        groupSubject: '',
        sender,                    // main sender id
        senderNumbers,             // all known number-parts of the sender (for owner check)
        pushName: rawMsg.pushName || '',
        body: info.body,
        type: info.type,
        hasMedia: info.hasMedia,
        mimetype: info.mimetype,
        mentionedJids: (ctx && ctx.mentionedJid) || [],
        hasQuotedMsg: Boolean(quoted),
        quoted,

        download: () => downloadMedia(sock, rawMsg, info.mimetype),

        // Delete this message (used by antilink/antispam; requires bot admin).
        delete: async () => {
            await sock.sendMessage(chatId, { delete: rawMsg.key });
        },

        // Reply (quotes the original message)
        reply: async (content) => {
            const payload = typeof content === 'string' ? { text: content } : content;
            const sent = await sock.sendMessage(chatId, payload, { quoted: rawMsg });
            rememberSent(sent);
            return sent;
        },

        // Send to the same chat without quoting
        send: async (content) => {
            const payload = typeof content === 'string' ? { text: content } : content;
            const sent = await sock.sendMessage(chatId, payload);
            rememberSent(sent);
            return sent;
        },

        // Edit one of the bot's own messages
        edit: async (sentKey, text) => {
            return sock.sendMessage(chatId, { text, edit: sentKey });
        },

        // React to this message with an emoji (pass '' to remove the reaction)
        react: async (emoji) => {
            try {
                await sock.sendMessage(chatId, { react: { text: emoji, key: rawMsg.key } });
            } catch (_) { /* not important */ }
        },

        startTyping: async () => {
            try { await sock.sendPresenceUpdate('composing', chatId); } catch (_) { /* not important */ }
        },
        stopTyping: async () => {
            try { await sock.sendPresenceUpdate('paused', chatId); } catch (_) { /* not important */ }
        }
    };
}

module.exports = { adaptMessage, numberPart, getBotNumbers, getStoredMessage, toSeconds };
