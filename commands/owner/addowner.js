'use strict';

const { targetFrom } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'addowner',
    aliases: ['اضف-مالك', 'أضف-مالك'],
    description: 'Add another bot owner (owner).',
    usage: 'addowner <number|@mention>',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const number = targetFrom(message, argsText);
        if (!number) throw new CommandError('missing target', 'حدد رقم المالك الجديد أو اعمل منشن.');
        const result = ctx.permissions.addOwner(number, ctx.permissions.getActorId(message));
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'owner.add', target: number, details: result.reason || '' });
        await message.reply(result.added || result.reason === 'already-env-owner'
            ? `✅ ${number} بقى مالك.`
            : `ما قدرت أضيف ${number}.`);
    }
};
