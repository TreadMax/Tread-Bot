'use strict';

const { groupContext } = require('./_helpers');

module.exports = {
    name: 'setrules',
    aliases: ['ضبط-القوانين', 'حدد-القوانين'],
    description: 'Set or clear the group rules (admin).',
    usage: 'setrules <text> | setrules clear',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const text = String(argsText || '').trim();
        if (!text) {
            await message.reply('اكتب القوانين بعد الأمر، أو `!setrules clear` لمسحها.');
            return;
        }
        if (text.toLowerCase() === 'clear' || text === 'مسح') {
            ctx.groupManager.updateConfig(message.from, { rules: '' });
            await message.reply('🗑️ اتمسحت القوانين.');
            return;
        }
        if (text.length > 2000) {
            await message.reply('القوانين طويلة شديد (الحد 2000 حرف).');
            return;
        }
        ctx.groupManager.updateConfig(message.from, { rules: text });
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'group.set_rules', group: message.from });
        await message.reply('✅ اتضبطت قوانين القروب. الأعضاء يشوفوها بـ `!rules`.');
    }
};
