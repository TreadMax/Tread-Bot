'use strict';

const { safeFetchJson } = require('../../src/utils/safeFetch');
const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'lyrics',
    aliases: ['كلمات', 'كلمات-الاغنية'],
    description: 'Fetch song lyrics. Usage: lyrics artist - title',
    usage: 'lyrics artist - title',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const raw = String(argsText || '').trim();
        const match = raw.match(/^(.+?)\s+[-–—]\s+(.+)$/);
        if (!match) {
            await message.reply('الاستخدام: `!lyrics الفنان - اسم الأغنية`');
            return;
        }
        const artist = match[1].trim();
        const title = match[2].trim();
        if (artist.length > 80 || title.length > 120) {
            await message.reply('اسم الفنان أو الأغنية طويل شديد.');
            return;
        }
        try {
            const data = await safeFetchJson(
                `${ctx.config.integrations.lyricsBaseUrl}/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
                { timeoutMs: 15000 }
            );
            const lyrics = String(data.lyrics || '').replace(/\r/g, '').trim();
            if (!lyrics) {
                await message.reply(`ما لقيت كلمات لـ "${title}" لـ ${artist}.`);
                return;
            }
            const chunks = splitMessage(`🎵 *${title}* — ${artist}\n\n${lyrics}`, 3500).slice(0, 4);
            for (const chunk of chunks) await message.reply(chunk);
        } catch (error) {
            await message.reply(`ما لقيت كلمات لـ "${title}" لـ ${artist}. جرّب كتابة الاسم بطريقة تانية.`);
        }
    }
};
