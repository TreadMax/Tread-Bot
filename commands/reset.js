'use strict';

module.exports = {
    name: 'reset',
    aliases: ['نسيان', 'مسح-المحادثة'],
    description: 'Clear this chat\'s short-term memory (facts are preserved unless you ask to clear them).',
    usage: 'reset [facts confirm|all confirm]',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const actor = ctx.permissions.getActorId(message);
        const owner = ctx.permissions.isOwner(message);
        const tokens = String(argsText || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        const action = tokens[0] || '';
        const confirmed = tokens.includes('confirm');

        if (message.isGroup && !owner) {
            try {
                const metadata = await ctx.groupManager.getMetadata(client, message.from);
                const isAdmin = ctx.groupManager.constructor.isGroupAdmin(metadata, message);
                if (!isAdmin) {
                    await message.reply('🔒 مسح ذاكرة القروب متاح للمشرفين أو المالك بس.');
                    return;
                }
            } catch (_) {
                await message.reply('ما قدرت أتحقق من صلاحياتك في القروب هسي.');
                return;
            }
        }

        if (action === 'facts' || action === 'حقائق') {
            if (message.isGroup) {
                await message.reply('مسح الحقائق الخاصة متاح في الخاص بس.');
                return;
            }
            if (!confirmed) {
                await message.reply('⚠️ دا هيمسح كل حقائقك الخاصة. للتأكيد: `!reset facts confirm`');
                return;
            }
            const removed = ctx.memory.clearUser(actor);
            ctx.db.audit({ actor, action: 'memory.reset_facts', target: actor, details: `removed=${removed}` });
            await message.reply(`🗑️ اتمسحت ${removed} حقيقة من ذاكرتك الطويلة.`);
            return;
        }

        if (action === 'all' || action === 'كل') {
            if (!confirmed) {
                await message.reply('⚠️ دا هيمسح المحادثة وكل حقائقك. للتأكيد: `!reset all confirm`');
                return;
            }
            const removed = message.isGroup ? 0 : ctx.memory.clearUser(actor);
            ctx.memory.clearChat(message.from);
            ctx.db.audit({ actor, action: 'memory.reset_all', group: message.isGroup ? message.from : '', target: actor, details: `facts=${removed}` });
            await message.reply('🧹 مسحت المحادثة والحقائق الخاصة. بدينا من جديد.');
            return;
        }

        ctx.memory.clearChat(message.from);
        ctx.db.audit({ actor, action: 'memory.reset_chat', group: message.isGroup ? message.from : '', target: actor });
        await message.reply('🧹 مسحت ذاكرة المحادثة دي وبدينا من جديد. حقائقك الطويلة محفوظة.');
    }
};
