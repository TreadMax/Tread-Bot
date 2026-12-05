'use strict';

const { requireConfirm } = require('./_helpers');

module.exports = {
    name: 'shutdown',
    aliases: ['ايقاف', 'إيقاف'],
    description: 'Stop the bot process (owner).',
    usage: 'shutdown confirm',
    category: 'owner',
    ownerOnly: true,
    maintenanceAllowed: true,

    async execute(client, message, argsText, ctx) {
        requireConfirm(argsText, '!shutdown confirm');
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'system.shutdown' });
        await message.reply('🛑 هوقف البوت هسي. لو في process manager هيعيد تشغيله تلقائيًا.');
        setTimeout(() => process.exit(0), 1200);
    }
};
