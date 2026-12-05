'use strict';

const { requireConfirm, targetFrom } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'clearmemory',
    aliases: ['امسح-الذاكرة'],
    description: 'Clear stored memory (owner).',
    usage: 'clearmemory confirm | clearmemory user <number> confirm | clearmemory global confirm',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const tokens = String(argsText || '').trim().split(/\s+/).filter(Boolean);
        const sub = (tokens[0] || '').toLowerCase();
        const actor = ctx.permissions.getActorId(message);

        if (sub === 'user') {
            const number = targetFrom(message, argsText);
            if (!number) throw new CommandError('missing target', 'حدد رقم المستخدم.');
            requireConfirm(argsText, `!clearmemory user ${number} confirm`);
            const removed = ctx.memory.clearUser(number);
            ctx.db.audit({ actor, action: 'memory.owner_clear_user', target: number, details: `removed=${removed}` });
            await message.reply(`🗑️ اتمسحت ${removed} حقيقة للمستخدم ${number}.`);
            return;
        }

        if (sub === 'global') {
            requireConfirm(argsText, '!clearmemory global confirm');
            let chats = 0;
            let facts = 0;
            for (const chatId of ctx.db.histories.keys()) {
                ctx.memory.clearChat(chatId);
                chats += 1;
            }
            for (const fact of ctx.db.memories.all()) {
                ctx.db.memories.delete(fact.id);
                facts += 1;
            }
            ctx.db.audit({ actor, action: 'memory.owner_clear_global', details: `chats=${chats} facts=${facts}` });
            await message.reply(`🗑️ اتمسح كل السياق: ${chats} محادثة و${facts} حقيقة.`);
            return;
        }

        requireConfirm(argsText, '!clearmemory confirm');
        ctx.memory.clearChat(message.from);
        ctx.db.audit({ actor, action: 'memory.owner_clear_chat', group: message.isGroup ? message.from : '' });
        await message.reply('🗑️ اتمسحت ذاكرة هذه المحادثة.');
    }
};
