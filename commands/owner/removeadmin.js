'use strict';

const { targetFrom } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'removeadmin',
    aliases: ['احذف-ادمن', 'امسح-ادمن'],
    description: 'Remove a bot-level admin (owner).',
    usage: 'removeadmin <number|@mention>',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const number = targetFrom(message, argsText);
        if (!number) throw new CommandError('missing target', 'حدد الرقم أو اعمل منشن.');
        const removed = ctx.permissions.removeBotAdmin(number);
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'admin.remove', target: number, details: `removed=${removed}` });
        await message.reply(removed ? `✅ اتشال ${number} من أدمنية البوت.` : `ما لقيت ${number} في قائمة الأدمنية.`);
    }
};
