'use strict';

const { groupContext } = require('./_helpers');
const { GroupManager } = require('../../src/group/groupManager');
const { mentionFor } = require('../../src/commands/helpers');

module.exports = {
    name: 'admins',
    aliases: ['المشرفين', 'المشرفون'],
    description: 'List group admins.',
    category: 'admin',
    groupOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: false });
        const admins = (group.metadata.participants || []).filter(participant => GroupManager.isAdmin(participant));
        if (!admins.length) {
            await message.reply('ما في مشرفين متاحين في البيانات.');
            return;
        }
        const lines = admins.map(participant => {
            const jid = participant.id || participant.phoneNumber || participant.lid || '';
            const role = participant.admin === 'superadmin' ? '👑 مالك القروب' : '🛡️ مشرف';
            return `${role}: ${mentionFor(jid)}${participant.name || participant.notify ? ` (${participant.name || participant.notify})` : ''}`;
        });
        await message.send({
            text: `👥 *مشرفو ${group.metadata.subject || 'القروب'}*\n\n${lines.join('\n')}`,
            mentions: admins.map(participant => participant.id).filter(Boolean)
        });
    }
};
