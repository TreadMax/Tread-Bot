'use strict';

const { getTargetOrFail, downloadOrFail } = require('../../src/commands/mediaHelpers');
const { CommandError } = require('../../src/commands/helpers');
const { isImageMime } = require('../../src/media/imageOps');

/**
 * Factory for simple image -> image commands. Each command still has its own
 * dedicated file; this only removes duplicated download/error plumbing.
 */
function makeImageCommand({ name, aliases = [], description, usage, outputMime = 'image/png', run }) {
    return {
        name,
        aliases,
        description,
        usage,
        category: 'media',

        async execute(client, message, argsText, ctx) {
            await message.react('⏳');
            try {
                const target = await getTargetOrFail(message, ['image', 'sticker'], 'اعمل رد على صورة.');
                if (target.type !== 'sticker' && !isImageMime(target.mimetype) && !target.mimetype) {
                    throw new CommandError('not an image', 'الميديا دي مش صورة.');
                }
                const maxBytes = ctx.config.media.maxImageMb * 1024 * 1024;
                const media = await downloadOrFail(target, maxBytes);
                const result = await run({ media, argsText: String(argsText || '').trim(), ctx, message, target });
                if (result?.buffer) {
                    await message.send({
                        image: result.buffer,
                        mimetype: result.mimetype || outputMime,
                        caption: result.caption || ''
                    });
                }
                await message.react('✅');
            } catch (error) {
                await message.react('❌');
                await message.reply(`❌ ${error.userMessage || error.message}`);
            }
        }
    };
}

module.exports = { makeImageCommand };
