'use strict';

const { groupContext, resolveTargets, cleanReason, protectedTarget, mentionOf, descriptionOf } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'kick',
    aliases: ['اطرد', 'أطرد'],
    description: 'Remove a member from the group (bot must be admin).',
    usage: 'kick @user [reason]',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true, requireBotAdmin: true });
        const { targets } = resolveTargets(group.metadata, message, argsText);
        if (!targets.length) throw new CommandError('no target', 'حدد العضو بمنشن أو رد أو رقم.');
        const reason = cleanReason(argsText);
        const lines = [];
        for (const target of targets) {
            if (target.isAdmin) {
                lines.push(`${mentionOf(target)} مشرف، لازم تنزلو من الإشراف الأول.`);
                continue;
            }
            if (protectedTarget(ctx, client, target)) {
                lines.push(`${mentionOf(target)} محمي، ما ينفع تطردو.`);
                continue;
            }
            try {
                const result = await ctx.groupManager.updateParticipants(client, message.from, [target.jid], 'remove');
                const status = result[0] || { status: 'unknown', ok: false };
                lines.push(`${mentionOf(target)}: ${descriptionOf(status)}`);
                ctx.db.audit({
                    actor: ctx.permissions.getActorId(message),
                    action: 'group.kick',
                    group: message.from,
                    target: [...target.numbers][0],
                    details: `${reason}; status=${status.status}`
                });
            } catch (error) {
                lines.push(`${mentionOf(target)}: ❌ ${error.message}`);
            }
        }
        await message.send({ text: lines.join('\n'), mentions: targets.map(target => target.jid) });
    }
};
