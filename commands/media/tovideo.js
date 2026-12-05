'use strict';

const fs = require('node:fs');
const { getTargetOrFail, downloadOrFail, requireFfmpeg, mediaExtension } = require('../../src/commands/mediaHelpers');
const { imageToVideo } = require('../../src/media/video');
const { writeTemp, removeDir } = require('../../src/commands/helpers');

module.exports = {
    name: 'tovideo',
    aliases: ['لفيديو-قصير', 'صورة-فيديو'],
    description: 'Turn an image or sticker into a short MP4 video.',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const ffmpeg = await requireFfmpeg(message);
        if (!ffmpeg) return;
        await message.react('⏳');
        let dir = null;
        try {
            const target = await getTargetOrFail(message, ['image', 'sticker'], 'اعمل رد على صورة.');
            const media = await downloadOrFail(target, ctx.config.media.maxImageMb * 1024 * 1024);
            const temp = writeTemp(media.buffer, mediaExtension(media.mimetype, 'png'), 'tread-tovideo-');
            dir = temp.dir;
            const result = await imageToVideo(temp.file, { duration: 3, width: 720, height: 720 });
            const buffer = fs.readFileSync(result.filePath);
            removeDir(result.dir);
            await message.send({ video: buffer, mimetype: 'video/mp4', caption: '🎬 فيديو قصير من الصورة' });
            await message.react('✅');
        } catch (error) {
            await message.react('❌');
            await message.reply(`❌ ${error.userMessage || 'ما قدرت أعمل الفيديو.'}`);
        } finally {
            if (dir) removeDir(dir);
        }
    }
};
