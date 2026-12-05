'use strict';

const { findUrl, getAllowedUrl } = require('../downloader');
const { downloadWithProgress, downloadSearchWithProgress } = require('../download');

module.exports = {
    name: 'play',
    aliases: ['شغل', 'أغنية', 'اغنية', 'سمعني'],
    description: 'Search and send audio, or download audio from a link.',
    usage: 'play <song name|link>',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const raw = String(argsText || '').trim();
        if (!raw) {
            await message.reply('اكتب اسم الأغنية أو الرابط: `!play محمد وردي` أو `!play https://youtu.be/...`');
            return;
        }

        const actor = ctx.permissions.getActorId(message);
        const rate = ctx.mediaLimiter.consume(`media:${actor}`, ctx.config.security.mediaRateLimit, ctx.config.security.mediaRateWindowMs);
        if (!rate.allowed) {
            const seconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
            await message.reply(`⏳ استنى ${seconds} ثانية قبل ما تطلب أغنية تانية.`);
            return;
        }

        const rawLink = findUrl(raw);
        try {
            if (rawLink) {
                const url = getAllowedUrl(rawLink);
                if (!url) {
                    await message.reply('الرابط دا غير مدعوم.');
                    return;
                }
                await downloadWithProgress(message, url, { mode: 'audio' });
            } else {
                if (raw.length > 200) {
                    await message.reply('اسم الأغنية طويل شديد.');
                    return;
                }
                await downloadSearchWithProgress(message, raw, { mode: 'audio' });
            }
        } catch (_) {
            // downloadWithProgress already sent a friendly error.
        }
    }
};
