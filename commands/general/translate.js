'use strict';

const LANG_NAMES = {
    ar: 'العربية السودانية البسيطة',
    en: 'English',
    fr: 'French',
    es: 'Spanish',
    de: 'German',
    it: 'Italian',
    tr: 'Turkish',
    ru: 'Russian',
    zh: 'Chinese',
    hi: 'Hindi',
    ur: 'Urdu',
    sw: 'Swahili',
    am: 'Amharic',
    so: 'Somali',
    ha: 'Hausa'
};

module.exports = {
    name: 'translate',
    aliases: ['ترجم', 'ترجمة'],
    description: 'Translate text using the configured AI providers.',
    usage: 'translate <lang> <text>',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        if (!ctx.ai.enabled) {
            await message.reply('الترجمة تحتاج مزود ذكاء اصطناعي متظبط. المالك يضيف المفتاح في .env.');
            return;
        }
        let raw = String(argsText || '').trim();
        if (!raw && message.quoted?.body) raw = message.quoted.body;
        if (!raw) {
            await message.reply('الاستخدام: `!translate en السلام عليكم` أو اعمل رد على نص.');
            return;
        }

        let target = 'ar';
        const match = raw.match(/^([A-Za-z]{2,3})\s+([\s\S]+)$/);
        if (match && LANG_NAMES[match[1].toLowerCase()]) {
            target = match[1].toLowerCase();
            raw = match[2].trim();
        }
        if (!raw) {
            await message.reply('اكتب النص المطلوب ترجمته.');
            return;
        }
        if (raw.length > 3000) {
            await message.reply('النص طويل شديد (الحد 3000 حرف).');
            return;
        }

        try {
            await message.startTyping();
            const result = await ctx.ai.generateUtility({
                system: 'You are a professional translator. Return only the translation, without notes or quotation marks.',
                prompt: `Translate the following text to ${LANG_NAMES[target]} (${target}). Keep names and technical terms accurate.\n\n${raw}`,
                maxOutputTokens: Math.min(1500, Math.max(200, raw.length)),
                temperature: 0.1
            });
            await message.reply(`🌐 *${LANG_NAMES[target]}*\n\n${result.text}`);
        } catch (error) {
            await message.reply(ctx.ai.friendlyError(error));
        } finally {
            await message.stopTyping().catch(() => {});
        }
    }
};
