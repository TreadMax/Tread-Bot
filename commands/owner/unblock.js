'use strict';

const { targetFrom } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'unblock',
    aliases: ['الغاء-الحظر', 'إلغاء-الحظر'],
    description: 'Unblock a user (owner).',
    usage: 'unblock <number|@mention>',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const number = targetFrom(message, argsText);
        if (!number) throw new CommandError('missing target', 'حدد الرقم أو اعمل منشن للمستخدم.');
        const removed = ctx.permissions.unblock(number);
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'user.unblock', target: number, details: `removed=${removed}` });
        await message.reply(removed ? `✅ اتشال الحظر عن ${number}.` : `ما لقيت ${number} في قائمة الحظر.`);
    }
};
