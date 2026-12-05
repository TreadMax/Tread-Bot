'use strict';

const { groupContext, resolveTargets, cleanReason, protectedTarget, mentionOf, descriptionOf } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'ban',
    aliases: ['حظر-عضو', 'امنع'],
    description: 'Kick and block a member from the group and the bot.',
    usage: 'ban @user [reason]',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true, requireBotAdmin: true });
        const { targets } = resolveTargets(group.metadata, message, argsText);
        if (!targets.length) throw new CommandError('no target', 'حدد العضو بمنشن أو رد أو رقم.');
        const reason = cleanReason(argsText) || 'حظر إداري';
        const lines = [];
        for (const target of targets) {
            if (target.isAdmin) {
                lines.push(`${mentionOf(target)} مشرف، ما ينفع تحظرو مباشرة.`);
                continue;
            }
            if (protectedTarget(ctx, client, target)) {
                lines.push(`${mentionOf(target)} محمي، ما ينفع تحظرو.`);
                continue;
            }
            const number = [...target.numbers][0];
            let kickStatus = null;
            try {
                const result = await ctx.groupManager.updateParticipants(client, message.from, [target.jid], 'remove');
                kickStatus = result[0] || { status: 'unknown', ok: false };
            } catch (error) {
                kickStatus = { status: error.message, ok: false };
            }
            ctx.permissions.block(number, { by: ctx.permissions.getActorId(message), reason });
            ctx.db.audit({
                actor: ctx.permissions.getActorId(message),
                action: 'group.ban',
                group: message.from,
                target: number,
                details: `${reason}; kick=${kickStatus.status}`
            });
            lines.push(`${mentionOf(target)}: 🚫 اتحظر من البوت ${kickStatus.ok ? 'واتطرد من القروب' : 'لكن الطرد فشل'}.`);
        }
        await message.send({ text: lines.join('\n'), mentions: targets.map(target => target.jid) });
    }
};
