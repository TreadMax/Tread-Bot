'use strict';

module.exports = {
    name: 'about',
    aliases: ['عن', 'حول'],
    description: 'Information about Tread.',
    category: 'general',
    maintenanceAllowed: true,

    async execute(client, message, argsText, ctx) {
        const aiStatus = ctx.ai.status();
        const providers = aiStatus.providers
            .filter(provider => provider.enabled)
            .map(provider => `• ${provider.label} (${provider.model}) — ${provider.health?.available ? 'متاح' : 'غير متاح'}`)
            .join('\n') || 'ما في مزود متظبط هسي.';

        const text = [
            `🤖 *${ctx.config.botName}* — إصدار ${ctx.config.version}`,
            'مساعد واتساب ذكي بشخصية سودانية، ذاكرة موحدة، وأوامر للميديا والإدارة.',
            '',
            '*مزودو الذكاء الاصطناعي:*',
            providers,
            '',
            `*الوضع:* ${aiStatus.enabled ? aiStatus.mode : 'الذكاء الاصطناعي مقفول'}`,
            `*الذاكرة:* ${ctx.memory.stats().facts} حقيقة محفوظة لـ ${ctx.memory.stats().users} مستخدم`,
            `${ctx.config.botName} من إنشاء Tread.`
        ].join('\n');
        await message.reply(text);
    }
};
