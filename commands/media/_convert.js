'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { getMediaTarget, downloadTarget, writeTemp, removeDir } = require('../../src/commands/helpers');
const { mediaExtension, requireFfmpeg } = require('../../src/commands/mediaHelpers');

/**
 * Factory for ffmpeg conversion commands. The command file stays dedicated;
 * only the plumbing is shared.
 */
function makeConvertCommand({ name, aliases = [], description, usage, targetTypes, convert, sendAs, outputMime, caption = '' }) {
    return {
        name,
        aliases,
        description,
        usage,
        category: 'media',

        async execute(client, message, argsText, ctx) {
            const target = getMediaTarget(message, targetTypes);
            if (!target) {
                await message.reply(`اعمل رد على الميديا المطلوبة مع الأمر \`!${name}\`.`);
                return;
            }
            const ffmpeg = await requireFfmpeg(message);
            if (!ffmpeg) return;

            await message.react('⏳');
            let inputDir = null;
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
                const extension = mediaExtension(media.mimetype, target.type === 'video' ? 'mp4' : target.type === 'audio' ? 'ogg' : 'bin');
                const temp = writeTemp(media.buffer, extension, `tread-${name}-`);
                inputDir = temp.dir;
                const result = await convert(temp.file);
                const buffer = fs.readFileSync(result.filePath);
                removeDir(result.dir);

                if (sendAs === 'audio') {
                    await message.send({ audio: buffer, mimetype: outputMime || result.mimetype, ptt: false });
                } else if (sendAs === 'video') {
                    await message.send({ video: buffer, mimetype: outputMime || result.mimetype, caption });
                } else if (sendAs === 'document') {
                    await message.send({
                        document: buffer,
                        mimetype: outputMime || result.mimetype,
                        fileName: `tread-${name}.${result.ext || 'bin'}`,
                        caption
                    });
                } else {
                    await message.send({ image: buffer, mimetype: outputMime || result.mimetype });
                }
                await message.react('✅');
            } catch (error) {
                await message.react('❌');
                await message.reply(`❌ ${error.userMessage || 'فشل التحويل.'}`);
            } finally {
                if (inputDir) removeDir(inputDir);
            }
        }
    };
}

module.exports = { makeConvertCommand };
