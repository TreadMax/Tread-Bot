'use strict';

const { findUrl, getAllowedUrl, getVideoInfo } = require('../../downloader');
const { formatDuration } = require('../../src/utils/time');
const { truncate } = require('../../src/utils/text');

function formatNumber(value) {
    return Number(value || 0).toLocaleString('en-US');
}

module.exports = {
    name: 'videoinfo',
    aliases: ['معلومات-الفيديو'],
    description: 'Show metadata for a supported video link.',
    usage: 'videoinfo <link>',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const raw = String(argsText || '').trim();
        const link = findUrl(raw) || (message.quoted ? findUrl(message.quoted.body) : null);
        if (!link) {
            await message.reply('الصق رابط فيديو مدعوم: `!videoinfo https://youtu.be/...`');
            return;
        }
        const url = getAllowedUrl(link);
        if (!url) {
            await message.reply('الرابط دا غير مدعوم.');
            return;
        }
        await message.react('⏳');
        try {
            const info = await getVideoInfo(url);
            const lines = [
                `🎬 *${truncate(info.title || 'بدون عنوان', 160)}*`,
                info.uploader ? `القناة: ${info.uploader}` : '',
                info.duration ? `المدة: ${formatDuration(info.duration * 1000, 'ar')}` : '',
                info.viewCount ? `المشاهدات: ${formatNumber(info.viewCount)}` : '',
                info.likeCount ? `الإعجابات: ${formatNumber(info.likeCount)}` : '',
                info.uploadDate ? `تاريخ النشر: ${info.uploadDate}` : '',
                `الجودات المتاحة: ${info.formats}`,
                info.webpageUrl ? `الرابط: ${info.webpageUrl}` : '',
                info.description ? `\n${truncate(info.description, 500)}` : ''
            ].filter(Boolean);
            await message.reply(lines.join('\n'));
            await message.react('✅');
        } catch (error) {
            await message.react('❌');
            await message.reply(`❌ ${error.userMessage || 'ما قدرت أجيب معلومات الفيديو.'}`);
        }
    }
};
