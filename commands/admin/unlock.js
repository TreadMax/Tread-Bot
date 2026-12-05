'use strict';

const { groupContext } = require('./_helpers');

module.exports = {
    name: 'unlock',
    aliases: ['افتح'],
    description: 'Alias for unmute.',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        await groupContext(ctx, client, message, { requireAdmin: true, requireBotAdmin: true });
        try {
            await ctx.groupManager.setAnnouncement(client, message.from, false);
            ctx.groupManager.updateConfig(message.from, { muted: false });
            await message.reply('🔓 القروب اتفتح للجميع.');
        } catch (error) {
            await message.reply(`❌ فشل الفتح: ${error.message}`);
        }
    }
};
