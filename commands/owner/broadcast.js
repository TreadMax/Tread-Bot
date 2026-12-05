'use strict';

const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'broadcast',
    aliases: ['اذاعة', 'إذاعة'],
    description: 'Send a message to every known chat (owner).',
    usage: 'broadcast <message>',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const text = String(argsText || '').trim();
        if (!text) throw new CommandError('missing text', 'اكتب نص الإذاعة.');
        if (text.length > 2000) throw new CommandError('too long', 'النص طويل شديد (الحد 2000).');

        const chats = new Set([
            ...ctx.db.histories.keys(),
            ...ctx.db.groups.keys(),
            ...ctx.db.users.all().flatMap(user => user.chats || [])
        ]);
        const targets = [...chats].filter(chat => chat && !chat.endsWith('@broadcast') && !chat.endsWith('@newsletter'));
        if (!targets.length) {
            await message.reply('ما في محادثات معروفة للإذاعة.');
            return;
        }

        await message.reply(`📢 بديت الإذاعة لـ ${targets.length} محادثة...`);
        let sent = 0;
        let failed = 0;
        for (const chatId of targets) {
            try {
                await client.sendMessage(chatId, { text: `📢 ${text}` });
                sent += 1;
            } catch (_) {
                failed += 1;
            }
            await new Promise(resolve => setTimeout(resolve, 700));
        }
        ctx.db.audit({
            actor: ctx.permissions.getActorId(message),
            action: 'system.broadcast',
            details: `sent=${sent} failed=${failed}`
        });
        await message.reply(`✅ الإذاعة خلصت. تم الإرسال: ${sent} · فشل: ${failed}.`);
    }
};
