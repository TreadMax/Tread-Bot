'use strict';

const { groupContext } = require('./_helpers');
const { parseOnOff } = require('../../src/commands/helpers');

module.exports = {
    name: 'antilink',
    aliases: ['منع-الروابط'],
    description: 'Delete links from non-admins (admin; bot must be admin to delete).',
    usage: 'antilink on|off',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const enabled = parseOnOff(String(argsText || '').trim(), null);
        if (enabled === null) {
            await message.reply(`🔗 منع الروابط: ${group.config.antilink ? 'مفعّل' : 'مقفول'}\nالاستخدام: \`!antilink on|off\``);
            return;
        }
        ctx.groupManager.updateConfig(message.from, { antilink: enabled });
        await message.reply(enabled
            ? `✅ منع الروابط مفعّل.${group.botIsAdmin ? '' : '\n⚠️ البوت مش مشرف، فما هيلدر يحذف الرسائل — بس بيسجل المخالفة.'}`
            : '⚠️ منع الروابط مقفول.');
    }
};
