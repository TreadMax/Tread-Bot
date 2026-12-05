'use strict';

const { getTargetOrFail, downloadOrFail, probeBuffer, mediaExtension } = require('../../src/commands/mediaHelpers');
const { formatBytes } = require('../../src/utils/text');
const { formatDuration } = require('../../src/utils/time');

function streamLine(stream) {
    if (!stream) return '';
    const parts = [];
    parts.push(stream.codec_type === 'video' ? 'فيديو' : stream.codec_type === 'audio' ? 'صوت' : stream.codec_type);
    if (stream.codec_name) parts.push(stream.codec_name);
    if (stream.width && stream.height) parts.push(`${stream.width}x${stream.height}`);
    if (stream.channels) parts.push(`${stream.channels}ch`);
    if (stream.bit_rate) parts.push(`${Math.round(Number(stream.bit_rate) / 1000)}kbps`);
    return parts.join(' · ');
}

module.exports = {
    name: 'mediainfo',
    aliases: ['معلومات-الملف'],
    description: 'Show media metadata for a replied audio/video/document.',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        let target;
        try {
            target = await getTargetOrFail(message, ['video', 'audio', 'document'], 'اعمل رد على ملف صوت/فيديو.');
        } catch (error) {
            await message.reply(error.userMessage);
            return;
        }
        await message.react('⏳');
        try {
            const media = await downloadOrFail(target, ctx.config.media.maxMb * 1024 * 1024);
            const extension = mediaExtension(media.mimetype, 'mp4');
            const info = await probeBuffer(media.buffer, extension);
            const format = info.format || {};
            const streams = info.streams || [];
            const lines = [
                '📼 *معلومات الملف*',
                `الحجم: ${formatBytes(media.buffer.length)}`,
                format.format_name ? `الصيغة: ${format.format_name}` : '',
                format.duration ? `المدة: ${formatDuration(Number(format.duration) * 1000, 'ar')}` : '',
                format.bit_rate ? `Bitrate: ${Math.round(Number(format.bit_rate) / 1000)} kbps` : '',
                '',
                '*الstreams:*',
                ...streams.map(streamLine).filter(Boolean)
            ].filter(Boolean);
            await message.reply(lines.join('\n'));
            await message.react('✅');
        } catch (error) {
            await message.react('❌');
            await message.reply(`❌ ${error.userMessage || 'ما قدرت أقرأ الملف. تأكد إن ffprobe مثبت.'}`);
        }
    }
};
