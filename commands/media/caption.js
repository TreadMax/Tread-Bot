'use strict';

const { getAttachmentInputs } = require('../../mediaContext');
const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'caption',
    aliases: ['وصف', 'اوصف'],
    description: 'Describe an image (or a video frame) with AI.',
    usage: 'caption [custom instruction]',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        if (!ctx.ai.enabled) {
            await message.reply('وصف الصور يحتاج مزود ذكاء اصطناعي متظبط.');
            return;
        }
        const attachments = await getAttachmentInputs(message, ctx.config);
        if (!attachments.images.length) {
            await message.reply('اعمل رد على صورة أو فيديو مع `!caption`.');
            return;
        }
        const custom = String(argsText || '').trim();
        try {
            await message.startTyping();
            const result = await ctx.ai.generateUtility({
                system: 'أنت مساعد بصري دقيق. تكتب بالعربي السوداني البسيط وبدون اختراع تفاصيل غير ظاهرة.',
                prompt: custom || 'اوصف الصورة دي وصف واضح ومختصر: المحتوى، النص الظاهر إن وجد، والمشهد العام.',
                images: attachments.images,
                maxOutputTokens: 500,
                temperature: 0.3
            });
            const chunks = splitMessage(`🖼️ *الوصف*\n\n${result.text}`, 3500);
            for (const chunk of chunks) await message.reply(chunk);
        } catch (error) {
            await message.reply(ctx.ai.friendlyError(error));
        } finally {
            await message.stopTyping().catch(() => {});
        }
    }
};
