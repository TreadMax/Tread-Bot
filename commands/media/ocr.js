'use strict';

const { getAttachmentInputs } = require('../../mediaContext');
const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'ocr',
    aliases: ['نص-الصورة', 'استخراج-النص'],
    description: 'Extract text from an image or PDF using AI vision.',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        if (!ctx.ai.enabled) {
            await message.reply('استخراج النص يحتاج مزود ذكاء اصطناعي متظبط.');
            return;
        }
        const attachments = await getAttachmentInputs(message, ctx.config);
        if (!attachments.images.length && !attachments.pdf) {
            await message.reply('اعمل رد على صورة أو ملف PDF مع `!ocr`.');
            return;
        }
        try {
            await message.startTyping();
            const result = await ctx.ai.generateUtility({
                system: 'أنت أداة OCR دقيقة. استخرج النص كما هو، وحافظ على ترتيب الأسطر. ما تخترعش نص غير موجود.',
                prompt: 'استخرج كل النص الظاهر في المرفق. لو ما في نص واضح اكتب: "ما لقيت نص واضح".',
                images: attachments.images,
                pdf: attachments.pdf,
                maxOutputTokens: 1500,
                temperature: 0
            });
            const chunks = splitMessage(`📄 *النص المستخرج*\n\n${result.text}`, 3500);
            for (const chunk of chunks) await message.reply(chunk);
        } catch (error) {
            await message.reply(ctx.ai.friendlyError(error));
        } finally {
            await message.stopTyping().catch(() => {});
        }
    }
};
