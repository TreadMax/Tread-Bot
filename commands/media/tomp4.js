'use strict';

const fs = require('node:fs');
const { getMediaTarget, downloadTarget, writeTemp, removeDir } = require('../../src/commands/helpers');
const { toMp4 } = require('../../src/media/video');
const { requireFfmpeg } = require('../../src/commands/mediaHelpers');

module.exports = {
    name: 'tomp4',
    aliases: ['لفيديو', 'فيديو'],
    description: 'Convert media to MP4 video.',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const target = getMediaTarget(message, ['video', 'audio', 'document']);
        if (!target) {
            await message.reply('اعمل رد على فيديو أو ملف صوتي مع `!tomp4`.');
            return;
        }
        const ffmpeg = await requireFfmpeg(message);
        if (!ffmpeg) return;
        await message.react('⏳');
        let dir = null;
        try {
            const media = await downloadTarget(target);
            if (!media) {
                await message.reply('❌ ما قدرت أنزل الميديا.');
                return;
            }
            if (media.buffer.length > ctx.config.media.maxMb * 1024 * 1024) {
                await message.reply(`❌ الملف كبير (الحد ${ctx.config.media.maxMb}MB).`);
                return;
            }
            const extension = target.type === 'audio' ? 'ogg' : 'mp4';
            const temp = writeTemp(media.buffer, extension, 'tread-tomp4-');
            dir = temp.dir;
            const result = await toMp4(temp.file, { crf: 23, maxWidth: 1280 });
            const buffer = fs.readFileSync(result.filePath);
            removeDir(result.dir);
            await message.send({ video: buffer, mimetype: 'video/mp4', caption: '✅ MP4' });
            await message.react('✅');
        } catch (error) {
            await message.react('❌');
            await message.reply(`❌ ${error.userMessage || 'فشل التحويل.'}`);
        } finally {
            if (dir) removeDir(dir);
        }
    }
};
