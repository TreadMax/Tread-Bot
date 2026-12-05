'use strict';

const { getTargetOrFail, downloadOrFail, sendBuffer } = require('../../src/commands/mediaHelpers');
const { toImage } = require('../../src/media/imageOps');

module.exports = {
    name: 'toimg',
    aliases: ['لصورة', 'صورة-من-ملصق'],
    description: 'Convert a sticker to a normal image.',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        await message.react('⏳');
        try {
            const target = await getTargetOrFail(message, ['sticker', 'image'], 'اعمل رد على ملصق أو صورة.');
            const media = await downloadOrFail(target, ctx.config.media.maxImageMb * 1024 * 1024);
            const png = await toImage(media.buffer, { format: 'png' });
            await sendBuffer(message, png, {
                mimetype: 'image/png',
                caption: '🖼️ الصورة من الملصق',
                fileName: 'sticker.png'
            });
            await message.react('✅');
        } catch (error) {
            await message.react('❌');
            await message.reply(`❌ ${error.userMessage || 'ما قدرت أحول الملصق.'}`);
        }
    }
};
