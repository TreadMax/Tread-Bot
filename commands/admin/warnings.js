'use strict';

const { groupContext, resolveTargets, mentionOf } = require('./_helpers');
const { numberPart } = require('../../src/security/permissions');

module.exports = {
    name: 'warnings',
    aliases: ['تحذيرات', 'انذارات'],
    description: 'Show warnings for you or a member.',
    usage: 'warnings [@user]',
    category: 'admin',
    groupOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: false });
        const { targets } = resolveTargets(group.metadata, message, argsText);
        const requestedOther = targets.length > 0 && !targets.some(target => target.numbers.has(ctx.permissions.getActorId(message)));

        if (requestedOther && !group.requesterIsAdmin) {
            await message.reply('🔒 تشوف تحذيرات عضو تاني متاح للمشرفين بس. تقدر تكتب `!warnings` عشان تشوف تحذيراتك.');
            return;
        }

        if (!targets.length) {
            const actor = ctx.permissions.getActorId(message);
            const record = ctx.groupManager.getWarnings(message.from, actor);
            await message.reply(record
                ? `⚠️ عندك ${record.count} تحذير:\n${record.reasons.map(item => `• ${item.reason} (${new Date(item.at).toLocaleDateString('ar-SD')})`).join('\n')}`
                : '✅ ما عندك تحذيرات في القروب دا.');
            return;
        }

        const lines = [];
        for (const target of targets) {
            const record = ctx.groupManager.getWarnings(message.from, [...target.numbers][0]);
            lines.push(`${mentionOf(target)}: ${record ? `${record.count} تحذير` : 'ما عندو تحذيرات'}`);
            if (record) {
                lines.push(...record.reasons.map(item => `• ${item.reason} — ${new Date(item.at).toLocaleDateString('ar-SD')}`));
            }
            lines.push('');
        }
        await message.send({ text: lines.join('\n').trim(), mentions: targets.map(target => target.jid) });
    }
};
