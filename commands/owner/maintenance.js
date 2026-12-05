'use strict';

const { parseOnOff } = require('../../src/commands/helpers');

module.exports = {
    name: 'maintenance',
    aliases: ['صيانة', 'وضع-الصيانة'],
    description: 'Turn maintenance mode on/off (owner).',
    usage: 'maintenance on|off|status',
    category: 'owner',
    ownerOnly: true,
    maintenanceAllowed: true,

    async execute(client, message, argsText, ctx) {
        const action = String(argsText || '').trim().toLowerCase();
        if (!action || action === 'status' || action === 'حالة') {
            const enabled = ctx.db.getSetting('maintenance', ctx.config.maintenance);
            await message.reply(`🛠️ وضع الصيانة: ${enabled ? 'مفعّل' : 'مقفول'}`);
            return;
        }
        const enabled = parseOnOff(action, null);
        if (enabled === null) {
            await message.reply('الاستخدام: `!maintenance on|off|status`');
            return;
        }
        ctx.db.setSetting('maintenance', enabled);
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'system.maintenance', details: String(enabled) });
        await message.reply(enabled
            ? '🛠️ وضع الصيانة مفعّل. غير المالك ما يقدر يستخدم الأوامر (ما عدا help/ping).'
            : '✅ وضع الصيانة مقفول. البوت رجع طبيعي.');
    }
};
