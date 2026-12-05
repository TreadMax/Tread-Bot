const path = require('path');
const { findUrl, getAllowedUrl, listFormats, download, tryAcquire, release, ensureReady } = require('../downloader');
const { isAllowedByCooldown } = require('../cooldown');

const COOLDOWN_MS = 15000;
const PENDING_TTL_MS = 3 * 60 * 1000;
const pendingSelections = new Map();

ensureReady().catch((err) => console.error('[downloader] Not ready yet:', err.message));

const MIME_BY_EXT = {
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4',
    webm: 'video/webm', mkv: 'video/x-matroska',
    m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg'
};

function isAudioRequested(text) {
    return /(^|\s)(audio|mp3|music|صوت|اغنية|أغنية)(\s|$)/i.test(String(text || ''));
}

function buildMenuText(title, videoOptions, hasAudio) {
    const lines = [];
    if (title) lines.push(`🎬 *${title.slice(0, 120)}*`);
    lines.push('Choose a quality or *audio*:');
    lines.push('');

    videoOptions.forEach((opt, idx) => {
        lines.push(`${idx + 1}. ${opt.label}`);
    });

    if (hasAudio) {
        lines.push('• *audio*');
    }

    return lines.join('\n');
}

function buildPayload(result, isAudio) {
    const mimetype = MIME_BY_EXT[result.ext] || 'application/octet-stream';
    const source = { url: result.filePath };
    const caption = result.title ? result.title.slice(0, 150) : undefined;

    if (isAudio && ['m4a', 'mp3', 'aac', 'ogg', 'opus'].includes(result.ext)) {
        return { audio: source, mimetype };
    }

    if (['mp4', 'm4v', 'mov', 'webm', 'mkv'].includes(result.ext)) {
        return { video: source, mimetype, caption };
    }

    return {
        document: source,
        mimetype,
        fileName: path.basename(result.filePath),
        caption
    };
}

function resolveChoice(entry, rawText) {
    const choice = String(rawText || '').trim().toLowerCase();
    if (!choice) return null;

    if (choice === 'audio' && entry.hasAudio) {
        return { mode: 'audio', label: 'audio' };
    }

    const num = Number(choice);
    if (Number.isInteger(num) && num >= 1 && num <= entry.videoOptions.length) {
        const picked = entry.videoOptions[num - 1];
        return { mode: 'video', label: picked.label, formatSelector: picked.formatSelector };
    }

    return null;
}

async function openQualityMenu(message, url) {
    await message.react('⏳');

    try {
        const meta = await listFormats(url);
        const menuText = buildMenuText(meta.title, meta.videoOptions, meta.hasAudio);

        const key = `${message.from}::${message.sender || message.from}`;
        pendingSelections.set(key, {
            url,
            linkMessage: message,
            title: meta.title,
            videoOptions: meta.videoOptions,
            hasAudio: meta.hasAudio,
            createdAt: Date.now()
        });

        await message.reply(menuText);
        await message.react('✅');
    } catch (err) {
        console.error('[download] listFormats failed:', err.message);
        await message.react('❌');
        await message.reply(err.userMessage || 'Link is not working.');
    }
}

async function downloadDirect(linkMsg, url, mode) {
    if (!isAllowedByCooldown('dl:' + linkMsg.from, linkMsg.sender || linkMsg.from, COOLDOWN_MS)) {
        await linkMsg.react('⏳');
        return;
    }

    if (!tryAcquire()) {
        await linkMsg.react('⏳');
        return;
    }

    await linkMsg.react('⏳');

    let result = null;
    try {
        result = await download(url, { mode });
        const payload = buildPayload(result, mode === 'audio');
        await linkMsg.reply(payload);
        await linkMsg.react('✅');
    } catch (err) {
        console.error('[download] failed:', err.message);
        await linkMsg.react('❌');
        await linkMsg.reply(err.userMessage || 'Download failed.');
    } finally {
        if (result) result.cleanup();
        release();
    }
}

async function handleQualitySelection(message, text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return false;

    const key = `${message.from}::${message.sender || message.from}`;
    const entry = pendingSelections.get(key);
    if (!entry) return false;

    if (Date.now() - entry.createdAt > PENDING_TTL_MS) {
        pendingSelections.delete(key);
        return false;
    }

    const chosen = resolveChoice(entry, trimmed);
    if (!chosen) return false;

    pendingSelections.delete(key);
    await message.react('⏳');

    let result = null;
    try {
        result = await download(entry.url, chosen);
        const payload = buildPayload(result, chosen.mode === 'audio');
        await message.reply(payload);
        await message.react('✅');
        if (entry.linkMessage) {
            await entry.linkMessage.react('✅');
        }
    } catch (err) {
        console.error('[download] selection failed:', err.message);
        await message.react('❌');
        await message.reply(err.userMessage || 'Download failed.');
    } finally {
        if (result) result.cleanup();
        release();
    }

    return true;
}

module.exports = {
    name: 'dl',
    aliases: ['download', 'تحميل', 'تنزيل', 'نزل', 'حمل'],
    description: 'Show available qualities or download audio/video.',
    handleQualitySelection,
    openQualityMenu,
    downloadDirect,

    async execute(client, message, argsText) {
        const wantsAudio = isAudioRequested(argsText);
        const rawLink = findUrl(argsText) || (message.quoted ? findUrl(message.quoted.body) : null);

        if (!rawLink) {
            await message.react('❌');
            await message.reply('Invalid or missing link.');
            return;
        }

        const url = getAllowedUrl(rawLink);
        if (!url) {
            await message.react('❌');
            await message.reply('Link is not supported.');
            return;
        }

        if (wantsAudio) {
            await downloadDirect(message, url, 'audio');
            return;
        }

        await openQualityMenu(message, url);
    }
};