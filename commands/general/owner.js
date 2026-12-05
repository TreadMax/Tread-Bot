'use strict';

const { maskId } = require('../../src/security/redact');

module.exports = {
    name: 'owner',
    aliases: ['المالك', 'تريد'],
    description: 'Show the bot owner.',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const owners = [...ctx.permissions.getOwnerIds()];
        if (!owners.length) {
            await message.reply('المالك لسه ما متظبط في الإعدادات.');
            return;
        }
        if (!ctx.permissions.isOwner(message)) {
            await message.reply('👑 البوت دا تابع لـ Tread. ما بعرض بيانات التواصل هنا للخصوصية؛ لو عندك أمر إداري تواصل مع الإدارة.');
            return;
        }
        const lines = [
            '👑 *المالك*',
            'Tread',
            '',
            '*معرّفات المالك المسجلة:*',
            ...owners.map(number => `• ${number}`),
            '',
            `عدد المالكين: ${owners.length}`
        ];
        await message.reply(lines.join('\n'));
    }
};
