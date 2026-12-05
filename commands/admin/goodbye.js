'use strict';

const { groupContext } = require('./_helpers');
const { parseOnOff } = require('../../src/commands/helpers');

module.exports = {
    name: 'goodbye',
    aliases: ['وداع', 'الوداع'],
    description: 'Configure the group goodbye message (admin).',
    usage: 'goodbye [on|off|set <text>]',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const raw = String(argsText || '').trim();
        const [actionRaw, ...rest] = raw.split(/\s+/);
        const action = (actionRaw || '').toLowerCase();

        if (!raw) {
            const goodbye = group.config.goodbye;
            await message.reply([
                `👋 الوداع: ${goodbye.enabled ? 'مفعّل' : 'مقفول'}`,
                `النص: ${goodbye.text}`,
                '',
                '• `!goodbye on|off`',
                '• `!goodbye set <النص>`',
                'المتغيرات: {user} و{group}'
            ].join('\n'));
            return;
        }

        if (action === 'set' || action === 'ضبط') {
            const text = rest.join(' ').trim();
            if (!text) {
                await message.reply('اكتب نص الوداع بعد `set`.');
                return;
            }
            if (text.length > 500) {
                await message.reply('النص طويل شديد (الحد 500).');
                return;
            }
            ctx.groupManager.updateConfig(message.from, { goodbye: { text, enabled: true } });
            await message.reply('✅ اتضبط نص الوداع واتفعّل.');
            return;
        }

        const enabled = parseOnOff(action, null);
        if (enabled === null) {
            await message.reply('الاستخدام: `!goodbye on|off|set <النص>`');
            return;
        }
        ctx.groupManager.updateConfig(message.from, { goodbye: { enabled } });
        await message.reply(enabled ? '✅ الوداع مفعّل.' : '⚠️ الوداع مقفول.');
    }
};
