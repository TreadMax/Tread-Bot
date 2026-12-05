require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

const { loadConfig } = require('./src/config');
const { createLogger, setLogger } = require('./src/logger');
const { initDatabase } = require('./src/database');
const { createMemoryManager } = require('./src/memory/memoryManager');
const { createAIManager } = require('./src/ai/aiManager');
const { createScheduler } = require('./src/scheduler/scheduler');
const { Stats } = require('./src/monitoring/stats');
const { Permissions } = require('./src/security/permissions');
const { RateLimiter } = require('./src/security/rateLimiter');
const { GroupManager } = require('./src/group/groupManager');
const { ModerationService } = require('./src/security/moderation');
const { SeenMessages } = require('./src/whatsapp/dedup');
const { KeyedQueue } = require('./src/utils/queue');
const { UtilityTasks } = require('./src/ai/utilityTasks');
const { createReplyPipeline } = require('./src/ai/replyPipeline');
const { buildPersona } = require('./persona');
const { configureMemory } = require('./memory');
const { loadCommands, handleCommand } = require('./handler');
const { adaptMessage, numberPart, getStoredMessage, toSeconds } = require('./adapter');
const { getTrigger, clean } = require('./triggers');
const { getQuotedContext } = require('./quoteContext');
const { findUrl, getAllowedUrl } = require('./downloader');
const { handleQualitySelection, openQualityMenu } = require('./commands/download');
const { ensureFfmpeg } = require('./src/media/ffmpeg');
const { loadBaileys, getMakeWASocket } = require('./baileys');

// ---------------------------------------------------------------------------
// 1. Configuration and shared services
// ---------------------------------------------------------------------------

const config = loadConfig();
const logger = createLogger(config);
setLogger(logger);

let currentSock = null;
let connectionState = 'starting';
let shuttingDown = false;

for (const warning of config.warnings) logger.warn(`[config] ${warning}`);

const db = initDatabase(config, logger);
const memory = createMemoryManager({ db, config, logger });
configureMemory(memory);

const permissions = new Permissions({ config, db, logger });
const groupManager = new GroupManager({ db, config, logger });
const stats = new Stats({ db });
const ai = createAIManager({
    config,
    db,
    logger,
    memory,
    personaBuilder: runtime => {
        const base = buildPersona(runtime);
        const extra = db.getSetting('persona:extra', '');
        return extra ? `${base}\n\n## 16. توجيهات إضافية من المالك\n${extra}` : base;
    }
});
const utility = new UtilityTasks({ ai, memory, db, logger, config, concurrency: 1 });
const replyPipeline = createReplyPipeline({ config, ai, memory, db, logger, stats, utility });
const moderation = new ModerationService({ db, config, logger });
const scheduler = createScheduler({ db, config, logger, getSock: () => currentSock });

const commandLimiter = new RateLimiter();
const aiLimiter = new RateLimiter();
const mediaLimiter = new RateLimiter();
const dedup = new SeenMessages();
const chatQueue = new KeyedQueue({ logger });

const ctx = {
    config,
    db,
    logger,
    memory,
    ai,
    utility,
    replyPipeline,
    permissions,
    groupManager,
    scheduler,
    stats,
    moderation,
    commandLimiter,
    aiLimiter,
    mediaLimiter,
    dedup,
    chatQueue,
    startedAt: Date.now()
};

Object.defineProperty(ctx, 'connectionState', {
    enumerable: true,
    get: () => connectionState
});

// ---------------------------------------------------------------------------
// 2. Command loading + cleanup
// ---------------------------------------------------------------------------

loadCommands({ logger });
memory.prune();
ensureFfmpeg()
    .then(info => {
        if (info.available) logger.info(`[media] ffmpeg ready${info.dir ? ` (${info.dir})` : ''}`);
        else logger.warn('[media] ffmpeg not found; video/audio conversion commands will be unavailable.');
    })
    .catch(error => logger.warn(`[media] ffmpeg detection failed: ${error.message}`));

if (config.ai.enabled) {
    const enabled = Object.values(config.ai.providers).filter(provider => provider.enabled);
    logger.info(`[ai] enabled providers: ${enabled.map(provider => `${provider.id} (${provider.model}, ${provider.transport})`).join(', ')}`);
} else {
    logger.warn('[ai] no provider configured. Add GEMINI_API_KEY and/or AGENTROUTER_API_KEY to .env.');
}

// ---------------------------------------------------------------------------
// 3. Incoming message handling
// ---------------------------------------------------------------------------

function actorOf(message) {
    return message.senderNumbers?.[0] || numberPart(message.sender || message.from);
}

async function handleMessage(sock, rawMsg) {
    if (!rawMsg.message || (rawMsg.key && rawMsg.key.fromMe)) return;

    const jid = (rawMsg.key && rawMsg.key.remoteJid) || '';
    if (!jid || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return;

    const sentAt = toSeconds(rawMsg.messageTimestamp);
    if (sentAt && Math.floor(Date.now() / 1000) - sentAt > config.whatsapp.maxMessageAgeSeconds) return;

    // Duplicate delivery protection (reconnects can replay messages).
    if (!dedup.check(rawMsg.key?.id)) {
        stats.inc('duplicates');
        return;
    }
    stats.inc('messages');

    let message;
    try {
        message = adaptMessage(sock, rawMsg);
    } catch (error) {
        logger.warn(`[message] adapter failed: ${error.message}`);
        stats.inc('errors');
        return;
    }

    const actor = actorOf(message);
    if (permissions.isBlocked(message) && !permissions.isOwner(message)) {
        stats.inc('blockedMessages');
        return;
    }

    memory.touchUser({
        userId: actor,
        jid: message.sender || message.from,
        name: message.pushName,
        numbers: message.senderNumbers,
        isGroupMember: message.isGroup,
        chatId: message.from
    });

    let metadata = null;
    let groupConfig = null;
    let requesterIsGroupAdmin = false;
    let botIsGroupAdmin = false;
    if (message.isGroup) {
        try {
            metadata = await groupManager.getMetadata(sock, message.from);
            message.groupSubject = metadata?.subject || '';
            groupConfig = groupManager.getConfig(message.from);
            groupManager.bumpStat(message.from, 'messages');
            requesterIsGroupAdmin = GroupManager.isGroupAdmin(metadata, message);
            botIsGroupAdmin = GroupManager.botIsAdmin(sock, metadata);
        } catch (error) {
            logger.debug(`[group] metadata unavailable: ${error.message}`);
        }
    }

    // Group protection runs before commands/AI.
    if (message.isGroup && groupConfig && (groupConfig.antilink || groupConfig.antispam || groupConfig.antiflood)) {
        const result = await moderation.inspect({
            sock,
            message,
            groupConfig,
            metadata,
            botIsAdmin: botIsGroupAdmin,
            isPrivileged: requesterIsGroupAdmin || permissions.isOwner(message),
            groupManager
        }).catch(error => {
            logger.warn(`[moderation] failed: ${error.message}`);
            return { handled: false };
        });
        if (result.handled) {
            stats.inc('moderationActions');
            return;
        }
    }

    // Quality/audio selection from a previous !dl menu.
    try {
        const handledSelection = await handleQualitySelection(message, message.body);
        if (handledSelection) return;
    } catch (error) {
        logger.warn(`[download] selection failed: ${error.message}`);
    }

    // A bare link in a DM / mention opens the quality menu (old behaviour).
    const directRawLink = findUrl(message.body);
    const botNumPart = numberPart(sock.user?.id);
    const botLidPart = numberPart(sock.user?.lid);
    const isMentioningBot = (message.mentionedJids || []).some(mentioned => {
        const number = numberPart(mentioned);
        return number && ((botNumPart && number === botNumPart) || (botLidPart && number === botLidPart));
    });
    const isDirectLinkContext = directRawLink &&
        !message.body.startsWith(config.commandPrefix) &&
        (!message.isGroup || isMentioningBot || Boolean(message.quoted && message.quoted.fromMe));

    if (isDirectLinkContext) {
        const allowed = getAllowedUrl(directRawLink);
        if (!allowed) {
            await message.react('❌').catch(() => {});
            await message.reply('الرابط دا غير مدعوم.').catch(() => {});
            return;
        }
        await openQualityMenu(message, allowed).catch(error => logger.warn(`[download] menu failed: ${error.message}`));
        return;
    }

    // Commands first. A known command always wins over AI.
    const wasCommand = await handleCommand(sock, message, message.body, ctx);
    if (wasCommand) {
        if (message.isGroup) groupManager.bumpStat(message.from, 'commands');
        return;
    }

    // Decide whether the AI should answer at all.
    const trigger = getTrigger(sock, message, message.body, config);
    if (!trigger || !trigger.prompt) return;

    const ownerVerified = permissions.isOwner(message);

    if (!ownerVerified) {
        const rate = aiLimiter.consume(`ai:${actor}`, config.security.aiRateLimit, config.security.aiRateWindowMs);
        if (!rate.allowed) {
            const seconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
            await message.reply(`⏳ استنى ${seconds} ثانية قبل ما ترسل طلبات تانية.`).catch(() => {});
            return;
        }
    }

    if (isMentioningBot === false && message.isGroup && config.logging.debugTriggers) {
        logger.debug(`[trigger] ${trigger.reason} chat=${message.from} sender=${actor} prompt=${trigger.prompt.slice(0, 120)}`);
    }

    const prompt = clean(trigger.prompt) || trigger.prompt;
    chatQueue.run(message.from, async () => {
        const result = await replyPipeline.replyWithAI({
            message,
            text: prompt,
            ownerVerified,
            reason: trigger.reason
        });
        if (result?.ok && message.isGroup) groupManager.bumpStat(message.from, 'aiReplies');
    }).catch(error => {
        if (error.code === 'QUEUE_FULL') {
            logger.warn(`[queue] chat ${message.from} is busy; dropping message`);
        } else {
            logger.error(`[message] pipeline failed: ${error.message}`);
            stats.inc('errors');
        }
    });
}

// ---------------------------------------------------------------------------
// 4. WhatsApp connection
// ---------------------------------------------------------------------------

let reconnectAttempts = 0;
let reconnectTimer = null;

function scheduleReconnect(delayMs) {
    if (shuttingDown || reconnectTimer) return;
    const delay = Math.max(1000, Math.round(delayMs * (0.8 + Math.random() * 0.4)));
    logger.info(`[whatsapp] reconnecting in ${Math.round(delay / 1000)}s...`);
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        startBot().catch(onStartError);
    }, delay);
    if (typeof reconnectTimer.unref === 'function') reconnectTimer.unref();
}

function onStartError(error) {
    logger.error(`[whatsapp] startup error: ${error?.message || error}`);
    stats.inc('errors');
    reconnectAttempts += 1;
    scheduleReconnect(Math.min(config.whatsapp.reconnectMaxMs, 2000 * 2 ** (reconnectAttempts - 1)));
}

async function startBot() {
    const baileys = await loadBaileys();
    const makeWASocket = getMakeWASocket(baileys);
    const {
        useMultiFileAuthState,
        makeCacheableSignalKeyStore,
        fetchLatestBaileysVersion,
        Browsers,
        DisconnectReason
    } = baileys;

    const REASON = {
        loggedOut: 401,
        forbidden: 403,
        connectionReplaced: 440,
        restartRequired: 515,
        ...(DisconnectReason || {})
    };

    if (process.platform !== 'win32') {
        try {
            fs.mkdirSync(config.whatsapp.authDir, { recursive: true, mode: 0o700 });
            fs.chmodSync(config.whatsapp.authDir, 0o700);
        } catch (_) { /* best effort */ }
    }

    const wsLogger = pino({ level: process.env.LOG_LEVEL_BAILEYS || 'silent' });
    const { state, saveCreds } = await useMultiFileAuthState(config.whatsapp.authDir);

    let version;
    if (typeof fetchLatestBaileysVersion === 'function') {
        try {
            ({ version } = await fetchLatestBaileysVersion());
        } catch (error) {
            logger.warn(`[whatsapp] could not fetch latest version: ${error.message}`);
        }
    }

    const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, wsLogger)
        },
        logger: wsLogger,
        browser: Browsers && Browsers.ubuntu ? Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '22.04.4'],
        markOnlineOnConnect: false,
        syncFullHistory: config.whatsapp.syncFullHistory,
        getMessage: async key => getStoredMessage(key)
    });

    currentSock = sock;
    sock.ev.on('creds.update', saveCreds);

    const pairingPhone = config.pairingPhone;
    let pairingRequested = false;

    sock.ev.on('connection.update', async update => {
        const { connection, lastDisconnect, qr } = update;

        if (qr && !sock.authState.creds.registered) {
            if (pairingPhone) {
                if (!pairingRequested) {
                    pairingRequested = true;
                    try {
                        const code = await sock.requestPairingCode(pairingPhone);
                        const pretty = (code.match(/.{1,4}/g) || [code]).join('-');
                        logger.info(`[whatsapp] pairing code for ${pairingPhone}: ${pretty}`);
                        logger.info('[whatsapp] On the phone: WhatsApp > Linked devices > Link a device > Link with phone number instead');
                    } catch (error) {
                        pairingRequested = false;
                        logger.error(`[whatsapp] failed to request pairing code: ${error.message}`);
                    }
                }
            } else {
                logger.info('[whatsapp] scan this QR code with WhatsApp (Linked devices > Link a device):');
                qrcode.generate(qr, { small: true });
            }
        }

        if (connection === 'connecting') {
            connectionState = 'connecting';
            logger.info('[whatsapp] connecting...');
        }

        if (connection === 'open') {
            reconnectAttempts = 0;
            connectionState = 'open';
            scheduler.start();
            logger.info(`[whatsapp] authenticated. id=${sock.user?.id} lid=${sock.user?.lid || 'n/a'}`);
            logger.info(`[whatsapp] ${config.botName} ${config.version} is online. AI mode: ${ai.enabled ? ai.getMode() : 'disabled'}`);
        }

        if (connection === 'close') {
            connectionState = 'closed';
            if (shuttingDown) return;

            const error = lastDisconnect?.error;
            const code = error?.output?.statusCode;
            const reason = error?.message || code || 'unknown';
            logger.warn(`[whatsapp] connection closed (code=${code ?? 'n/a'}): ${reason}`);
            stats.inc('reconnects');

            if (code === REASON.loggedOut) {
                logger.error('[whatsapp] session logged out. Clearing auth state so you can link again.');
                fs.rmSync(config.whatsapp.authDir, { recursive: true, force: true });
                reconnectAttempts = 0;
                scheduleReconnect(3000);
                return;
            }

            if (code === REASON.connectionReplaced) {
                logger.error('[whatsapp] session opened somewhere else (another bot copy). Not reconnecting.');
                return;
            }

            if (code === REASON.forbidden) {
                logger.error('[whatsapp] WhatsApp refused the connection (403). Not retrying.');
                return;
            }

            if (code === REASON.restartRequired) {
                scheduleReconnect(500);
                return;
            }

            reconnectAttempts += 1;
            scheduleReconnect(Math.min(config.whatsapp.reconnectMaxMs, 2000 * 2 ** (reconnectAttempts - 1)));
        }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
        if (type !== 'notify') return;
        for (const rawMsg of messages) {
            handleMessage(sock, rawMsg).catch(error => {
                logger.error(`[message] unhandled error: ${error.message}`);
                stats.inc('errors');
            });
        }
    });

    sock.ev.on('group-participants.update', update => {
        groupManager.handleParticipantsUpdate({ sock, update, logger })
            .catch(error => logger.warn(`[group] participant event failed: ${error.message}`));
    });

    sock.ev.on('groups.update', updates => {
        for (const update of updates || []) {
            if (!update.id) continue;
            const record = groupManager.ensureRecord(update.id);
            if (update.subject) record.subject = update.subject;
            update.recordVersion = Date.now();
            db.groups.set(update.id, record);
            groupManager.invalidate(update.id);
        }
    });
}

// ---------------------------------------------------------------------------
// 5. Process lifecycle
// ---------------------------------------------------------------------------

process.on('unhandledRejection', reason => {
    logger.error('[process] unhandled rejection:', reason);
});

process.on('uncaughtException', error => {
    logger.error('[process] uncaught exception:', error);
});

function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`[process] received ${signal}, shutting down...`);
    try { scheduler.stop(); } catch (_) { /* ignore */ }
    try { utility.close(); } catch (_) { /* ignore */ }
    try {
        if (currentSock && typeof currentSock.end === 'function') currentSock.end(undefined);
    } catch (_) { /* ignore */ }
    try { db.flush(); } catch (_) { /* ignore */ }
    setTimeout(() => process.exit(0), 300);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

if (require.main === module) {
    startBot().catch(onStartError);
}

module.exports = { handleMessage, startBot, shutdown, ctx };
