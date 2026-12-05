'use strict';

const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'summarize',
    aliases: ['لخص', 'تلخيص'],
    description: 'Summarize text or a replied-to message with AI.',
    usage: 'summarize <text>',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        let text = String(argsText || '').trim();
        if (!text && message.quoted?.body) text = message.quoted.body;
        if (!text) {
            await message.reply('اكتب النص بعد الأمر أو اعمل رد على رسالة طويلة: `!summarize`');
            return;
        }
        if (text.length < 30) {
            await message.reply('النص قصير شديد على التلخيص.');
            return;
        }
        if (text.length > 6000) {
            await message.reply('النص طويل شديد (الحد 6000 حرف).');
            return;
        }
        if (!ctx.ai.enabled) {
            await message.reply('التلخيص يحتاج مزود ذكاء اصطناعي متظبط.');
            return;
        }

        try {
            await message.startTyping();
            const result = await ctx.ai.generateUtility({
                system: 'أنت خبير تلخيص. ما تضيفش معلومات من عندك. اكتب بالعربي السوداني البسيط.',
                prompt: `لخص النص التالي في 3-6 نقاط قصيرة، واحفظ الأسماء والأرقام المهمة:\n\n${text}`,
                maxOutputTokens: 500,
                temperature: 0.2
            });
            const chunks = splitMessage(`📝 *الملخص*\n\n${result.text}`, 3500);
            for (const chunk of chunks) await message.reply(chunk);
        } catch (error) {
            await message.reply(ctx.ai.friendlyError(error));
        } finally {
            await message.stopTyping().catch(() => {});
        }
    }
};
