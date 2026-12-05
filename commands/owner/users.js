'use strict';

const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'users',
    aliases: ['المستخدمين', 'المستخدمون'],
    description: 'List known users (owner).',
    usage: 'users [search]',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const search = String(argsText || '').trim().toLowerCase();
        const owners = ctx.permissions.getOwnerIds();
        const admins = ctx.permissions.getBotAdminIds();
        let users = ctx.db.users.all()
            .sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')));
        if (search) {
            users = users.filter(user =>
                String(user.id).includes(search) ||
                String(user.name || '').toLowerCase().includes(search)
            );
        }
        if (!users.length) {
            await message.reply('ما لقيت مستخدمين مطابقين.');
            return;
        }
        const lines = [
            `👥 *المستخدمون* (${users.length})`,
            '',
            ...users.slice(0, 25).map(user => {
                const flags = [
                    owners.has(user.id) ? '👑' : '',
                    admins.has(user.id) ? '🛡️' : '',
                    ctx.db.blocked.has(user.id) ? '🚫' : ''
                ].filter(Boolean).join(' ');
                return `• ${user.id}${user.name ? ` — ${user.name}` : ''} ${flags}\n  رسائل: ${user.messageCount || 0} · آخر ظهور: ${user.lastSeen ? new Date(user.lastSeen).toLocaleDateString('ar-SD') : '?'}`;
            }),
            users.length > 25 ? `\n… و${users.length - 25} مستخدم كمان.` : ''
        ].filter(Boolean);
        const chunks = splitMessage(lines.join('\n'), 3500);
        for (const chunk of chunks) await message.reply(chunk);
    }
};
