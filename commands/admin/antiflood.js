'use strict';

const { groupContext } = require('./_helpers');
const { parseOnOff } = require('../../src/commands/helpers');

module.exports = {
    name: 'antiflood',
    aliases: ['منع-الاغراق', 'مكافحة-الاغراق'],
    description: 'Detect message flooding (admin).',
    usage: 'antiflood on|off',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const enabled = parseOnOff(String(argsText || '').trim(), null);
        if (enabled === null) {
            await message.reply(`🌊 مكافحة الإغراق: ${group.config.antiflood ? 'مفعّلة' : 'مقفولة'}\nالاستخدام: \`!antiflood on|off\``);
            return;
        }
        ctx.groupManager.updateConfig(message.from, { antiflood: enabled });
        await message.reply(enabled
            ? `✅ مكافحة الإغراق مفعّلة.${group.botIsAdmin ? '' : '\n⚠️ البوت مش مشرف، فالحذف التلقائي مش هيعمل.'}`
            : '⚠️ مكافحة الإغراق مقفولة.');
    }
};
