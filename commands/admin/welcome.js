'use strict';

const { groupContext } = require('./_helpers');
const { parseOnOff } = require('../../src/commands/helpers');

module.exports = {
    name: 'welcome',
    aliases: ['ترحيب', 'الترحيب'],
    description: 'Configure the group welcome message (admin).',
    usage: 'welcome [on|off|set <text>]',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const raw = String(argsText || '').trim();
        const [actionRaw, ...rest] = raw.split(/\s+/);
        const action = (actionRaw || '').toLowerCase();

        if (!raw) {
            const welcome = group.config.welcome;
            await message.reply([
                `👋 الترحيب: ${welcome.enabled ? 'مفعّل' : 'مقفول'}`,
                `النص: ${welcome.text}`,
                '',
                '• `!welcome on|off`',
                '• `!welcome set <النص>`',
                'المتغيرات: {user} و{group}'
            ].join('\n'));
            return;
        }

        if (action === 'set' || action === 'ضبط') {
            const text = rest.join(' ').trim();
            if (!text) {
                await message.reply('اكتب نص الترحيب بعد `set`.');
                return;
            }
            if (text.length > 500) {
                await message.reply('النص طويل شديد (الحد 500).');
                return;
            }
            ctx.groupManager.updateConfig(message.from, { welcome: { text, enabled: true } });
            await message.reply('✅ اتضبط نص الترحيب واتفعّل.');
            return;
        }

        const enabled = parseOnOff(action, null);
        if (enabled === null) {
            await message.reply('الاستخدام: `!welcome on|off|set <النص>`');
            return;
        }
        ctx.groupManager.updateConfig(message.from, { welcome: { enabled } });
        await message.reply(enabled ? '✅ الترحيب مفعّل.' : '⚠️ الترحيب مقفول.');
    }
};
