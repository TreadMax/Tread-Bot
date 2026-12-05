'use strict';

const { targetFrom } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'addadmin',
    aliases: ['اضف-ادمن', 'أضف-أدمن'],
    description: 'Add a bot-level admin (owner).',
    usage: 'addadmin <number|@mention>',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const number = targetFrom(message, argsText);
        if (!number) throw new CommandError('missing target', 'حدد الرقم أو اعمل منشن.');
        ctx.permissions.addBotAdmin(number, ctx.permissions.getActorId(message));
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'admin.add', target: number });
        await message.reply(`✅ ${number} بقى أدمن بوت (أوامر إدارة البوت، مش المالك).`);
    }
};
