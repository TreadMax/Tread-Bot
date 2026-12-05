'use strict';

const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'groups',
    aliases: ['القروبات', 'المجموعات'],
    description: 'List known groups (owner).',
    usage: 'groups [search]',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const search = String(argsText || '').trim().toLowerCase();
        let groups = ctx.db.groups.all()
            .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        if (search) {
            groups = groups.filter(group =>
                String(group.id).includes(search) ||
                String(group.subject || '').toLowerCase().includes(search)
            );
        }
        if (!groups.length) {
            await message.reply('ما لقيت قروبات مطابقة.');
            return;
        }
        const lines = [
            `👥 *القروبات* (${groups.length})`,
            '',
            ...groups.slice(0, 20).map(group => {
                const config = group.config || {};
                const flags = [
                    config.antilink ? 'antilink' : '',
                    config.antispam ? 'antispam' : '',
                    config.antiflood ? 'antiflood' : '',
                    config.welcome?.enabled ? 'welcome' : '',
                    config.goodbye?.enabled ? 'goodbye' : ''
                ].filter(Boolean).join(', ') || 'بدون حماية';
                return `• *${group.subject || 'بدون اسم'}*\n  ID: ${group.id}\n  ${flags}\n  رسائل: ${group.stats?.messages || 0} · أوامر: ${group.stats?.commands || 0}`;
            }),
            groups.length > 20 ? `\n… و${groups.length - 20} قروب كمان.` : ''
        ].filter(Boolean);
        const chunks = splitMessage(lines.join('\n'), 3500);
        for (const chunk of chunks) await message.reply(chunk);
    }
};
