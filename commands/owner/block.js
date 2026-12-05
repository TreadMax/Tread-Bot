'use strict';

const { targetFrom } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'block',
    aliases: ['احظر', 'حظر'],
    description: 'Block a user from using the bot (owner).',
    usage: 'block <number|@mention>',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const number = targetFrom(message, argsText);
        if (!number) throw new CommandError('missing target', 'حدد الرقم أو اعمل منشن للمستخدم.');
        if (ctx.permissions.getOwnerIds().has(number)) throw new CommandError('owner', 'ما تقدر تحظر المالك.');
        ctx.permissions.block(number, {
            by: ctx.permissions.getActorId(message),
            reason: argsText.replace(/\d+/g, '').trim()
        });
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'user.block', target: number });
        await message.reply(`🚫 تم حظر ${number} من استخدام البوت.`);
    }
};
