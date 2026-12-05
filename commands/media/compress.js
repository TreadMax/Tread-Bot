'use strict';

const fs = require('node:fs');
const { getMediaTarget, downloadTarget, writeTemp, removeDir } = require('../../src/commands/helpers');
const { compressImage } = require('../../src/media/imageOps');
const { compressVideo } = require('../../src/media/video');
const { ensureFfmpeg } = require('../../src/media/ffmpeg');

module.exports = {
    name: 'compress',
    aliases: ['ضغط', 'صغر-الحجم'],
    description: 'Compress an image or video.',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const target = getMediaTarget(message, ['image', 'video']);
        if (!target) {
            await message.reply('اعمل رد على صورة أو فيديو مع الأمر `!compress`.');
            return;
        }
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

            if (target.type === 'image') {
                const output = await compressImage(media.buffer, { quality: 70 });
                await message.send({ image: output, mimetype: 'image/jpeg', caption: '✅ صورة مضغوطة' });
            } else {
                const ffmpeg = await ensureFfmpeg();
                if (!ffmpeg.available) {
                    await message.reply('❌ ضغط الفيديو يحتاج ffmpeg، وهو غير متوفر.');
                    return;
                }
                const temp = writeTemp(media.buffer, 'mp4', 'tread-compress-');
                dir = temp.dir;
                const result = await compressVideo(temp.file, { crf: 28, maxWidth: 854 });
                const buffer = fs.readFileSync(result.filePath);
                removeDir(result.dir);
                await message.send({ video: buffer, mimetype: 'video/mp4', caption: '✅ فيديو مضغوط' });
            }
            await message.react('✅');
        } catch (error) {
            await message.react('❌');
            await message.reply(`❌ ${error.userMessage || 'ما قدرت أضغط الملف.'}`);
        } finally {
            if (dir) removeDir(dir);
        }
    }
};
