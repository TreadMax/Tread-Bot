'use strict';

const { groupContext } = require('./_helpers');

module.exports = {
    name: 'lock',
    aliases: ['قفل'],
    description: 'Alias for mute (only admins can send).',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        await groupContext(ctx, client, message, { requireAdmin: true, requireBotAdmin: true });
        try {
            await ctx.groupManager.setAnnouncement(client, message.from, true);
            ctx.groupManager.updateConfig(message.from, { muted: true });
            await message.reply('🔒 القروب اتقفل. المشرفين بس بيقدروا يكتبوا.');
        } catch (error) {
            await message.reply(`❌ فشل القفل: ${error.message}`);
        }
    }
};
