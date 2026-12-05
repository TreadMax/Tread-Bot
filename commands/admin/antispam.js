'use strict';

const { groupContext } = require('./_helpers');
const { parseOnOff } = require('../../src/commands/helpers');

module.exports = {
    name: 'antispam',
    aliases: ['منع-التكرار', 'مكافحة-السبام'],
    description: 'Detect repeated messages (admin).',
    usage: 'antispam on|off|kick|warn',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const raw = String(argsText || '').trim().toLowerCase();
        if (!raw) {
            await message.reply([
                `♻️ مكافحة التكرار: ${group.config.antispam ? 'مفعّلة' : 'مقفولة'}`,
                `العقوبة: ${group.config.antispamAction === 'kick' ? 'طرد بعد وصول التحذيرات' : 'تحذير'}`,
                'الاستخدام: `!antispam on|off` · `!antispam kick|warn`'
            ].join('\n'));
            return;
        }
        if (raw === 'kick' || raw === 'warn') {
            ctx.groupManager.updateConfig(message.from, { antispam: true, antispamAction: raw });
            await message.reply(raw === 'kick'
                ? '✅ مكافحة التكرار مفعّلة، والعقوبة طرد بعد الوصول لحد التحذيرات (البوت لازم يكون مشرف).'
                : '✅ مكافحة التكرار مفعّلة، والعقوبة تحذير.');
            return;
        }
        const enabled = parseOnOff(raw, null);
        if (enabled === null) {
            await message.reply('الاستخدام: `!antispam on|off|kick|warn`');
            return;
        }
        ctx.groupManager.updateConfig(message.from, { antispam: enabled });
        await message.reply(enabled ? '✅ مكافحة التكرار مفعّلة.' : '⚠️ مكافحة التكرار مقفولة.');
    }
};
