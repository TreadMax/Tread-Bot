'use strict';

const { groupContext } = require('./_helpers');

module.exports = {
    name: 'mute',
    aliases: ['اسكت-القروب', 'قفل-الكتابة'],
    description: 'Close the group so only admins can send messages.',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true, requireBotAdmin: true });
        try {
            await ctx.groupManager.setAnnouncement(client, message.from, true);
            ctx.groupManager.updateConfig(message.from, { muted: true });
            await message.reply('🔇 القروب اتقفل: المشرفين بس اللي بيقدروا يرسلوا.');
        } catch (error) {
            await message.reply(`❌ واتساب رفض القفل: ${error.message}`);
        }
    }
};
