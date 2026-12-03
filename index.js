require('dotenv').config();

if (!process.env.GEMINI_API_KEY) {
    console.error('❌ GEMINI_API_KEY_Missing. Make sure the .env file exists and contains the key.');
    process.exit(1);
}

const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const { GoogleGenAI } = require('@google/genai');
const { getTrigger } = require('./triggers');
const { loadCommands, handleCommand } = require('./handler');
const { getHistory, appendMessage, clearHistory } = require('./memory');
const { getQuotedContext, formatPromptWithQuote } = require('./quoteContext');
const { getVisualInput } = require('./mediaContext');
const { isAllowedByCooldown } = require('./cooldown');
const { TREAD_PERSONA_INSTRUCTION } = require('./persona');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Normalize IDs like "249912345678@c.us" or "123456789@lid" -> "249912345678"
function extractNumberPart(rawId) {
    if (!rawId) return '';
    return String(rawId).split('@')[0].replace(/\D/g, '');
}

// Supports comma-separated values in OWNER_ID (e.g., phone number and/or LID)
const configuredOwnerIds = new Set(
    String(process.env.OWNER_ID || '')
        .split(',')
        .map(val => extractNumberPart(val))
        .filter(Boolean)
);

function getSenderIds(message) {
    if (!message) return [];
    const candidates = [message.author, message.from].filter(Boolean);
    return candidates
        .map(extractNumberPart)
        .filter(Boolean);
}

function isVerifiedOwner(message) {
    if (configuredOwnerIds.size === 0 || !message) return false;
    const senderNums = getSenderIds(message);
    return senderNums.some(num => configuredOwnerIds.has(num));
}

loadCommands();

const client = new Client({
    authStrategy: new LocalAuth({
        clientId: 'tread-bot-session',
        dataPath: './bot-session'
    }),
    authTimeoutMs: 60000,
    qrMaxRetries: 5,
    puppeteer: {
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
        ]
    }
});

client.on('qr', (qr) => {
    console.log('Scan this QR code with WhatsApp:');
    qrcode.generate(qr, { small: true });
});

client.on('authenticated', () => {
    console.log('Authenticated successfully.');
});

client.on('auth_failure', (msg) => {
    console.error('Authentication failure:', msg);
});

client.on('ready', () => {
    console.log('Bot is ready and online!');
});

process.on('unhandledRejection', (reason) => {
    console.error('[process] Unhandled Rejection:', reason);
});

process.on('uncaughtException', (err) => {
    console.error('[process] Uncaught Exception:', err);
});

async function shutdown(signal) {
    console.log(`\n[process] Received ${signal}, shutting down cleanly...`);
    try {
        await client.destroy();
    } catch (_) {
        // Ignore cleanup errors during shutdown
    }
    process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

client.on('message', async (message) => {
    try {
        if (!message || message.fromMe) return;

        const text = (message.body || '').trim();

        if (/^!(reset|نسيان)$/i.test(text)) {
            clearHistory(message.from);
            await message.reply('تمام يا زول، مسحت ذاكرة المحادثة هنا وبدينا من جديد.');
            return;
        }

        const wasCommand = await handleCommand(client, message, text);
        if (wasCommand) return;

        const trigger = await getTrigger(client, message, text);
        if (!trigger || !trigger.prompt) return;

        const senderId = message.author || message.from;
        if (!isAllowedByCooldown(message.from, senderId, 2000)) {
            return;
        }

        const ownerVerified = isVerifiedOwner(message);
        console.log(
            `[smart reply] reason=${trigger.reason} owner=${ownerVerified} ` +
            `from=${message.from} author=${message.author || 'none'} ids=${getSenderIds(message).join(',')} ` +
            `prompt="${trigger.prompt}"`
        );

        const chat = await message.getChat();
        await chat.sendStateTyping();

        const quotedContext = await getQuotedContext(message);
        const promptWithContext = formatPromptWithQuote(trigger.prompt, quotedContext);
        const visualInput = await getVisualInput(message);

        const finalUserText = ownerVerified
            ? `[System Note: Current sender is verified owner Tread.]\n${promptWithContext}`
            : `[System Note: Current sender is a regular chat member, NOT verified owner.]\n${promptWithContext}`;

        const currentUserParts = [{ text: finalUserText }];
        if (visualInput && visualInput.inlineData) {
            currentUserParts.push({ inlineData: visualInput.inlineData });
        }

        const previousHistory = getHistory(message.from);
        const contents = [
            ...previousHistory,
            { role: 'user', parts: currentUserParts }
        ];

        const response = await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents,
            config: {
                systemInstruction: TREAD_PERSONA_INSTRUCTION
            }
        });

        const replyText = (response.text || '').trim();
        if (!replyText) return;

        const memoryUserNote = visualInput
            ? `${promptWithContext}\n[Attached ${visualInput.kind}: ${visualInput.mimeType}]`
            : promptWithContext;

        appendMessage(message.from, 'user', memoryUserNote);
        appendMessage(message.from, 'model', replyText);

        await message.reply(replyText);
    } catch (error) {
        console.error('Message handling error:', error?.status || '', error?.message || error);
        try {
            await message.reply('ياخ حصلت مشكلة بسيطة عندي هسي، جرب راسلني تاني بعد شوية.');
        } catch (_) {
            // Ignore reply failure if message/chat is unavailable
        }
    }
});

client.initialize();