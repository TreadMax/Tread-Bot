// !dl — downloads a video (or its audio) from a link and sends it back.
//
// Usage:
//   !dl <link>              video
//   !dl audio <link>        audio only
//   reply to a message that contains a link and write !dl

const path = require('path');
const { findUrl, getAllowedUrl, download, tryAcquire, release, MAX_MB, ensureReady } = require('../downloader');
const { isAllowedByCooldown } = require('../cooldown');

const COOLDOWN_MS = 15000; // each person can start one download every 15 seconds

// Start preparing yt-dlp right away (first run downloads it), without blocking the bot
ensureReady().catch((err) => console.error('[downloader] Not ready yet:', err.message));

const MIME_BY_EXT = {
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4',
    webm: 'video/webm', mkv: 'video/x-matroska',
    m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg'
};

const HELP =
    '📥 _Media Download_\n\n' +
    '• _!dl_ link ← Video\n' +
    '• _!dl audio_ link ← Audio only\n' +
    '• Or reply to a message with a link and type _!dl_';

// What kind of WhatsApp message should we send for this file?
function buildPayload(result, wantsAudio) {
    const mimetype = MIME_BY_EXT[result.ext] || 'application/octet-stream';
    const source = { url: result.filePath };
    const caption = result.title ? `🎬 ${result.title.slice(0, 150)}` : undefined;

    if (wantsAudio && ['m4a', 'mp3', 'aac', 'ogg', 'opus'].includes(result.ext)) {
        return { payload: { audio: source, mimetype }, note: '' };
    }

    const note = wantsAudio ? 'ما قدرت أطلّع الصوت لحالو، دا الفيديو كامل:' : '';

    if (['mp4', 'm4v', 'mov'].includes(result.ext)) {
        return { payload: { video: source, mimetype: 'video/mp4', caption }, note };
    }

    // Formats WhatsApp may not play inline (webm, mkv, ...): send as a document
    return {
        payload: { document: source, mimetype, fileName: path.basename(result.filePath), caption },
        note
    };
}

module.exports = {
    name: 'dl',
    aliases: ['download', 'تحميل', 'تنزيل', 'نزل', 'حمل'],
    description: 'Download a video/audio from a link (YouTube, TikTok, Instagram, ...).',

    async execute(client, message, argsText) {
        const wantsAudio = /(^|\s)(audio|mp3|music|صوت|اغنية|أغنية)(\s|$)/i.test(argsText);

        // The link can be in the command itself, or in the message we are replying to
        const rawLink = findUrl(argsText) || (message.quoted ? findUrl(message.quoted.body) : null);
        if (!rawLink) {
            await message.react('❌');
            return;
        }

        const url = getAllowedUrl(rawLink);
        if (!url) {
            await message.reply('❌ الموقع دا ما مدعوم.\n\n' + HELP);
            return;
        }

        if (!isAllowedByCooldown('dl:' + message.from, message.sender || message.from, COOLDOWN_MS)) {
            await message.react('⏳');
            return;
        }

        if (!tryAcquire()) {
            await message.react('⏳');
            return;
        }

        console.log(`[download] ${wantsAudio ? 'audio' : 'video'} ${url.href}`);
        await message.react('⏳');
        //await message.startTyping();

        let result = null;
        try {
            result = await download(url, { audioOnly: wantsAudio });

            const { payload, note } = buildPayload(result, wantsAudio);
            if (note) await message.reply(note);
            await message.reply(payload);

            await message.react('✅');
            console.log(`[download] sent ${result.ext} (${(result.size / 1024 / 1024).toFixed(1)} MB)`);
        } catch (err) {
            console.error('[download] failed:', err.message);
            await message.react('❌');
            await message.reply('❌ ' + (err.userMessage || 'حصل خطأ وأنا بحمّل، جرب تاني.'));
        } finally {
            if (result) result.cleanup();
            release();
            await message.stopTyping();
        }
    }
};
