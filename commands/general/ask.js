'use strict';

module.exports = {
    name: 'ask',
    aliases: ['اسأل', 'سأل'],
    description: 'Ask the AI directly, even in a group (no mention needed).',
    usage: 'ask <question>',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        let text = String(argsText || '').trim();
        if (!text && message.quoted?.body) text = message.quoted.body;
        if (!text) {
            await message.reply('اكتب سؤالك بعد الأمر، مثلاً: *!ask شنو أفضل طريقة أتعلم Node.js؟*');
            return;
        }
        if (text.length > ctx.config.security.maxInputChars) {
            await message.reply(`السؤال طويل شديد (الحد ${ctx.config.security.maxInputChars} حرف).`);
            return;
        }

        const ownerVerified = ctx.permissions.isOwner(message);
        const actor = ctx.permissions.getActorId(message);
        if (!ownerVerified) {
            const rate = ctx.aiLimiter.consume(`ai:${actor}`, ctx.config.security.aiRateLimit, ctx.config.security.aiRateWindowMs);
            if (!rate.allowed) {
                const seconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
                await message.reply(`⏳ استنى ${seconds} ثانية قبل ما ترسل طلب تاني.`);
                return;
            }
        }

        await ctx.replyPipeline.replyWithAI({
            message,
            text,
            ownerVerified,
            reason: 'ask-command'
        });
    }
};
