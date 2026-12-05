'use strict';

const { groupContext, resolveTargets, mentionOf, descriptionOf, protectedTarget } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'demote',
    aliases: ['تنزيل-مشرف', 'خفض'],
    description: 'Demote a group admin (bot must be admin).',
    usage: 'demote @user',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true, requireBotAdmin: true });
        const { targets } = resolveTargets(group.metadata, message, argsText);
        if (!targets.length) throw new CommandError('no target', 'حدد العضو بمنشن أو رد أو رقم.');
        const lines = [];
        for (const target of targets) {
            if (!target.isAdmin) {
                lines.push(`${mentionOf(target)} مش مشرف أصلًا.`);
                continue;
            }
            if (protectedTarget(ctx, client, target)) {
                lines.push(`${mentionOf(target)} محمي.`);
                continue;
            }
            try {
                const result = await ctx.groupManager.updateParticipants(client, message.from, [target.jid], 'demote');
                const status = result[0] || { status: 'unknown', ok: false };
                lines.push(`${mentionOf(target)}: ${descriptionOf(status)}`);
                ctx.db.audit({
                    actor: ctx.permissions.getActorId(message),
                    action: 'group.demote',
                    group: message.from,
                    target: [...target.numbers][0],
                    details: `status=${status.status}`
                });
            } catch (error) {
                lines.push(`${mentionOf(target)}: ❌ ${error.message}`);
            }
        }
        await message.send({ text: lines.join('\n'), mentions: targets.map(target => target.jid) });
    }
};
