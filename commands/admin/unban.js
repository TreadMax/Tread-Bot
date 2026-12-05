'use strict';

const { groupContext, resolveTargets, mentionOf } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'unban',
    aliases: ['الغاء-حظر-عضو', 'فك-الحظر'],
    description: 'Remove a user from the bot block list (does not re-add to the group).',
    usage: 'unban @user|number',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const { targets, unmatched } = resolveTargets(group.metadata, message, argsText);
        const numbers = new Set(targets.flatMap(target => [...target.numbers]));
        for (const number of unmatched) numbers.add(number);
        if (!numbers.size) throw new CommandError('no target', 'حدد العضو أو اكتب الرقم.');
        const lines = [];
        for (const number of numbers) {
            const removed = ctx.permissions.unblock(number);
            lines.push(removed ? `✅ ${number} اتشال من الحظر.` : `• ${number} ما كان محظور.`);
            if (removed) {
                ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'group.unban', group: message.from, target: number });
            }
        }
        lines.push('ملاحظة: فك الحظر ما بيرجع العضو للقروب تلقائيًا.');
        await message.send({ text: lines.join('\n'), mentions: targets.map(target => target.jid) });
    }
};
