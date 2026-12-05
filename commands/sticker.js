'use strict';

const fs = require('node:fs');
const { getMediaTarget, downloadTarget, writeTemp, removeDir } = require('../src/commands/helpers');
const { toSticker } = require('../src/media/imageOps');
const { videoToSticker } = require('../src/media/video');
const { ensureFfmpeg } = require('../src/media/ffmpeg');

module.exports = {
    name: 'sticker',
    aliases: ['ملصق', 'ستيكر'],
    description: 'Turn an image, GIF or short video into a WhatsApp sticker.',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const target = getMediaTarget(message, ['image', 'sticker', 'video']);
        if (!target) {
            await message.reply('❌ أرسل صورة/فيديو مع كلمة *!sticker*، أو اعمل رد على الميديا.');
            return;
        }

        const actor = ctx.permissions.getActorId(message);
        const rate = ctx.mediaLimiter.consume(`media:${actor}`, ctx.config.security.mediaRateLimit, ctx.config.security.mediaRateWindowMs);
        if (!rate.allowed) {
            const seconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
            await message.reply(`⏳ استنى ${seconds} ثانية.`);
            return;
        }

        await message.react('⏳');
        let tempDir = null;
        try {
            const media = await downloadTarget(target);
            if (!media) {
                await message.reply('❌ ما قدرت أنزل الميديا دي.');
                return;
            }
            if (media.buffer.length > ctx.config.media.maxImageMb * 1024 * 1024 && target.type !== 'video') {
                await message.reply('❌ الصورة كبيرة شديد.');
                return;
            }

            if (target.type === 'video') {
                const ffmpeg = await ensureFfmpeg();
                if (!ffmpeg.available) {
                    await message.reply('❌ تحويل الفيديو لملصق يحتاج ffmpeg، وهو غير متوفر على السيرفر.');
                    return;
                }
                const temp = writeTemp(media.buffer, 'mp4', 'tread-sticker-');
                tempDir = temp.dir;
                const result = await videoToSticker(temp.file);
                const buffer = fs.readFileSync(result.filePath);
                removeDir(result.dir);
                await message.send({ sticker: buffer });
            } else if (target.type === 'sticker' && media.mimetype === 'image/webp') {
                await message.send({ sticker: media.buffer });
            } else {
                const sticker = await toSticker(media.buffer, { animated: media.mimetype === 'image/gif' });
                await message.send({ sticker });
            }
            await message.react('✅');
        } catch (error) {
            console.error('[sticker] failed:', error.message);
            await message.react('❌');
            await message.reply(`❌ ما قدرت أعمل الملصق. ${error.userMessage || ''}`.trim());
        } finally {
            if (tempDir) removeDir(tempDir);
        }
    }
};
