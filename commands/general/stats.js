'use strict';

const { formatDuration } = require('../../src/utils/time');

function formatCount(value) {
    return Number(value || 0).toLocaleString('en-US');
}

module.exports = {
    name: 'stats',
    aliases: ['احصائيات', 'إحصائيات'],
    description: 'Show your usage stats (owner sees global stats).',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const actor = ctx.permissions.getActorId(message);
        const user = ctx.memory.getUser(actor);
        const owner = ctx.permissions.isOwner(message);
        const global = ctx.stats.snapshot();
        const usage = ctx.ai.usage();

        if (owner) {
            const lines = [
                '📊 *إحصائيات البوت*',
                `شغال من: ${formatDuration(process.uptime() * 1000, 'ar')}`,
                `رسائل: ${formatCount(global.counters.messages)}`,
                `أوامر: ${formatCount(global.counters.commands)}`,
                `ردود AI: ${formatCount(global.counters.aiReplies)}`,
                `فشل AI: ${formatCount(global.counters.aiFailures)}`,
                `تحميلات: ${formatCount(global.counters.downloads)}`,
                `مستخدمون: ${formatCount(ctx.memory.stats().users)}`,
                `محادثات محفوظة: ${formatCount(ctx.memory.stats().chats)}`,
                `حقائق: ${formatCount(ctx.memory.stats().facts)}`,
                '',
                '*استخدام AI:*',
                `Tokens: ${formatCount(usage.totals.totalTokens)} (in ${formatCount(usage.totals.inputTokens)} / out ${formatCount(usage.totals.outputTokens)})`,
                ...Object.entries(usage.providers).map(([id, record]) =>
                    `• ${id}: ${formatCount(record.requests)} طلب · ${formatCount(record.failures)} فشل`
                )
            ];
            await message.reply(lines.join('\n'));
            return;
        }

        const lines = [
            '📊 *إحصائياتك*',
            `الرسائل: ${formatCount(user?.messageCount)}`,
            `رسائل القروبات: ${formatCount(user?.groupMessageCount)}`,
            `أول ظهور: ${user?.firstSeen ? new Date(user.firstSeen).toLocaleDateString('ar-SD') : 'غير معروف'}`,
            `آخر ظهور: ${user?.lastSeen ? new Date(user.lastSeen).toLocaleDateString('ar-SD') : 'غير معروف'}`,
            `حقائق محفوظة: ${formatCount(ctx.memory.listFacts(actor, { limit: 500 }).length)}`,
            `البوت شغال من: ${formatDuration(process.uptime() * 1000, 'ar')}`
        ];
        await message.reply(lines.join('\n'));
    }
};
