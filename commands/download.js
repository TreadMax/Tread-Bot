'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const {
    findUrl,
    getAllowedUrl,
    listFormats,
    download,
    searchAndDownload,
    cancelDownload,
    listDownloads
} = require('../downloader');
const { RateLimiter } = require('../src/security/rateLimiter');

const PENDING_TTL_MS = 3 * 60 * 1000;
const pendingSelections = new Map();
const activeJobs = new Map();
const limiter = new RateLimiter();

const MIME_BY_EXT = {
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4',
    webm: 'video/webm', mkv: 'video/x-matroska',
    m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg'
};

function isAudioRequested(text) {
    return /(^|\s)(audio|mp3|music|صوت|اغنية|أغنية|سمعني)(\s|$)/i.test(String(text || ''));
}

function buildMenuText(title, videoOptions, hasAudio) {
    const lines = [];
    if (title) lines.push(`🎬 *${title.slice(0, 120)}*`);
    lines.push('اختار الجودة أو اكتب *audio*:');
    lines.push('');
    videoOptions.forEach((option, index) => lines.push(`${index + 1}. ${option.label}`));
    if (hasAudio) lines.push('• *audio*');
    lines.push('');
    lines.push('للإلغاء: `!dl cancel`');
    return lines.join('\n');
}

function buildPayload(result, isAudio) {
    const mimetype = MIME_BY_EXT[result.ext] || 'application/octet-stream';
    const source = { url: result.filePath };
    const caption = result.title ? result.title.slice(0, 150) : undefined;

    if (isAudio && ['m4a', 'mp3', 'aac', 'ogg', 'opus'].includes(result.ext)) {
        return { audio: source, mimetype, ptt: false };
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
    if (choice === 'audio' && entry.hasAudio) return { mode: 'audio', label: 'audio' };
    const number = Number(choice);
    if (Number.isInteger(number) && number >= 1 && number <= entry.videoOptions.length) {
        const picked = entry.videoOptions[number - 1];
        return { mode: 'video', label: picked.label, formatSelector: picked.formatSelector };
    }
    return null;
}

function progressText(progress, title = '') {
    const percent = Number.isFinite(progress?.percent) ? `${progress.percent.toFixed(1)}%` : '';
    const speed = progress?.speed || '';
    const eta = progress?.eta || '';
    return [
        '⬇️ جاري التحميل...',
        title ? `🎬 ${title.slice(0, 100)}` : '',
        [percent, speed, eta ? `متبقي ${eta}` : ''].filter(Boolean).join(' · ')
    ].filter(Boolean).join('\n');
}

async function updateStatus(controllerMessage, statusMessage, text) {
    if (!statusMessage) return;
    try { await controllerMessage.edit?.(statusMessage.key, text); } catch (_) { /* optional */ }
}

async function sendResult(message, result, mode) {
    const payload = buildPayload(result, mode === 'audio');
    await message.reply(payload);
}

async function downloadWithProgress(message, url, option = {}) {
    const actor = message.sender || message.from;
    const key = `${message.from}::${actor}`;
    const jobId = crypto.randomUUID();
    let statusMessage = null;
    activeJobs.set(key, { jobId, startedAt: Date.now() });

    try {
        statusMessage = await message.reply('⬇️ بديت التحميل...');
        const result = await download(url, {
            ...option,
            jobId,
            onProgress: progress => updateStatus(message, statusMessage, progressText(progress, option.title))
        });
        await updateStatus(message, statusMessage, '✅ التحميل اكتمل، بجهز الملف للإرسال...');
        await sendResult(message, result, option.mode);
        await updateStatus(message, statusMessage, `✅ تم · ${result.title ? result.title.slice(0, 100) : result.ext.toUpperCase()}`);
        result.cleanup();
        return result;
    } catch (error) {
        await updateStatus(message, statusMessage, `❌ ${error.userMessage || 'التحميل فشل.'}`);
        if (!statusMessage) await message.reply(`❌ ${error.userMessage || 'التحميل فشل.'}`);
        throw error;
    } finally {
        const current = activeJobs.get(key);
        if (current?.jobId === jobId) activeJobs.delete(key);
    }
}

async function downloadSearchWithProgress(message, query, option = {}) {
    const actor = message.sender || message.from;
    const key = `${message.from}::${actor}`;
    const jobId = crypto.randomUUID();
    let statusMessage = null;
    activeJobs.set(key, { jobId, startedAt: Date.now() });

    try {
        statusMessage = await message.reply(`🔎 بديت أدور على: ${query.slice(0, 100)}`);
        const result = await searchAndDownload(query, {
            ...option,
            jobId,
            onProgress: progress => updateStatus(message, statusMessage, progressText(progress, query))
        });
        await updateStatus(message, statusMessage, '✅ لقيتها، بجهز الملف...');
        await sendResult(message, result, option.mode || 'audio');
        await updateStatus(message, statusMessage, `✅ تم · ${result.title ? result.title.slice(0, 100) : 'الصوت'}`);
        result.cleanup();
        return result;
    } catch (error) {
        await updateStatus(message, statusMessage, `❌ ${error.userMessage || 'ما قدرت أجيب الملف.'}`);
        if (!statusMessage) await message.reply(`❌ ${error.userMessage || 'ما قدرت أجيب الملف.'}`);
        throw error;
    } finally {
        const current = activeJobs.get(key);
        if (current?.jobId === jobId) activeJobs.delete(key);
    }
}

async function openQualityMenu(message, url) {
    const actor = message.sender || message.from;
    const rate = limiter.consume(`dl:${message.from}:${actor}`, 5, 60000);
    if (!rate.allowed) {
        const seconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
        await message.reply(`⏳ استنى ${seconds} ثانية قبل ما تطلب تحميل تاني.`);
        return;
    }

    await message.react('⏳');
    try {
        const meta = await listFormats(url);
        const menuText = buildMenuText(meta.title, meta.videoOptions, meta.hasAudio);
        const key = `${message.from}::${actor}`;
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
    } catch (error) {
        console.error('[download] listFormats failed:', error.message);
        await message.react('❌');
        await message.reply(error.userMessage || 'الرابط ما شغال.');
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
    try {
        await downloadWithProgress(message, entry.url, { ...chosen, title: entry.title });
        await message.react('✅');
        if (entry.linkMessage) await entry.linkMessage.react('✅').catch(() => {});
    } catch (error) {
        await message.react('❌');
    }
    return true;
}

module.exports = {
    name: 'dl',
    aliases: ['download', 'تحميل', 'تنزيل', 'نزل', 'حمل'],
    description: 'Download video/audio from a supported link.',
    usage: 'dl [audio] <link> | dl cancel | dl status',
    category: 'media',

    handleQualitySelection,
    openQualityMenu,

    async execute(client, message, argsText, ctx) {
        const args = String(argsText || '').trim();
        const lower = args.toLowerCase();

        if (lower === 'cancel' || lower === 'الغاء' || lower === 'إلغاء') {
            const key = `${message.from}::${message.sender || message.from}`;
            const job = activeJobs.get(key);
            if (!job) {
                await message.reply('ما في تحميل شغال هنا هسي.');
                return;
            }
            const cancelled = cancelDownload(job.jobId);
            await message.reply(cancelled ? '🛑 طلبت إلغاء التحميل.' : 'ما قدرت ألغي التحميل دا.');
            return;
        }

        if (lower === 'status' || lower === 'حالة') {
            const jobs = listDownloads();
            await message.reply(jobs.length
                ? `📥 *التحميلات النشطة*\n${jobs.map(job => `• ${job.id.slice(0, 8)} — ${job.state}`).join('\n')}`
                : 'ما في تحميلات نشطة.');
            return;
        }

        const rawLink = findUrl(args) || (message.quoted ? findUrl(message.quoted.body) : null);
        if (!rawLink) {
            await message.reply('الاستخدام: `!dl <الرابط>` أو `!dl audio <الرابط>` أو اعمل رد على رسالة فيها رابط.');
            return;
        }
        const url = getAllowedUrl(rawLink);
        if (!url) {
            await message.react('❌');
            await message.reply('الرابط دا غير مدعوم.');
            return;
        }

        if (ctx?.mediaLimiter) {
            const actor = ctx.permissions.getActorId(message);
            const rate = ctx.mediaLimiter.consume(`media:${actor}`, ctx.config.security.mediaRateLimit, ctx.config.security.mediaRateWindowMs);
            if (!rate.allowed) {
                const seconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
                await message.reply(`⏳ استنى ${seconds} ثانية قبل ما تنزل حاجة تانية.`);
                return;
            }
        }

        if (isAudioRequested(args)) {
            try {
                await downloadWithProgress(message, url, { mode: 'audio' });
            } catch (_) { /* already reported */ }
            return;
        }
        await openQualityMenu(message, url);
    }
};

module.exports.downloadWithProgress = downloadWithProgress;
module.exports.downloadSearchWithProgress = downloadSearchWithProgress;
