'use strict';

const { groupContext, resolveTargets, cleanReason, protectedTarget, mentionOf } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'warn',
    aliases: ['تحذير', 'انذر'],
    description: 'Warn a group member. Usage: warn @user reason',
    usage: 'warn @user [reason]',
    category: 'admin',
    groupOnly: true,
    groupAdminOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: true });
        const { targets, unmatched } = resolveTargets(group.metadata, message, argsText);
        if (!targets.length) {
            throw new CommandError('no target', `حدد العضو بمنشن أو رد أو رقم.${unmatched.length ? ` (${unmatched.join(', ')} مش عضو)` : ''}`);
        }
        const reason = cleanReason(argsText) || 'بدون سبب محدد';
        const lines = [];
        for (const target of targets) {
            if (target.isAdmin) {
                lines.push(`${mentionOf(target)} مشرف، ما ينفع تحذرو.`);
                continue;
            }
            const protectedRole = protectedTarget(ctx, client, target);
            if (protectedRole) {
                lines.push(`${mentionOf(target)} ${protectedRole}، محمي.`);
                continue;
            }
            const record = ctx.groupManager.addWarning(message.from, [...target.numbers][0], reason, {
                by: ctx.permissions.getActorId(message)
            });
            let line = `⚠️ ${mentionOf(target)} تحذير ${record.count}/${group.config.warnLimit}: ${reason}`;
            if (record.count >= group.config.warnLimit && group.config.autoKick && group.botIsAdmin) {
                try {
                    const result = await ctx.groupManager.updateParticipants(client, message.from, [target.jid], 'remove');
                    line += result[0]?.ok ? '\n🚪 واتطرد بسبب وصوله للحد.' : '\n⚠️ الحد وصل، لكن الطرد فشل.';
                } catch (_) {
                    line += '\n⚠️ الحد وصل، لكن الطرد فشل.';
                }
            }
            lines.push(line);
        }
        await message.send({ text: lines.join('\n'), mentions: targets.map(target => target.jid) });
    }
};
