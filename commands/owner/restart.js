'use strict';

const { requireConfirm } = require('./_helpers');

module.exports = {
    name: 'restart',
    aliases: ['اعادة-تشغيل', 'إعادة-تشغيل'],
    description: 'Restart the bot process (owner).',
    usage: 'restart confirm',
    category: 'owner',
    ownerOnly: true,
    maintenanceAllowed: true,

    async execute(client, message, argsText, ctx) {
        requireConfirm(argsText, '!restart confirm');
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'system.restart' });
        await message.reply('♻️ هعمل إعادة تشغيل هسي. لو البوت مشغّل بـ PM2 أو لوحة استضافة، هيرجع تلقائيًا.');
        setTimeout(() => {
            try { if (client?.end) client.end(undefined); } catch (_) { /* ignore */ }
            process.exit(0);
        }, 1200);
    }
};
