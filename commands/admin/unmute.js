'use strict';

const { groupContext } = require('./_helpers');

module.exports = {
    name: 'unmute',
    aliases: ['افتح-القروب', 'فتح-الكتابة'],
    description: 'Re-open the group for all members.',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true, requireBotAdmin: true });
        try {
            await ctx.groupManager.setAnnouncement(client, message.from, false);
            ctx.groupManager.updateConfig(message.from, { muted: false });
            await message.reply('🔊 القروب اتفتح: كل الأعضاء بيقدروا يرسلوا.');
        } catch (error) {
            await message.reply(`❌ واتساب رفض الفتح: ${error.message}`);
        }
    }
};
