'use strict';

module.exports = {
    name: 'setprefix',
    aliases: ['البادئة', 'بادئة'],
    description: 'Change the command prefix (owner).',
    usage: 'setprefix !',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const prefix = String(argsText || '').trim();
        if (!prefix || prefix.length > 3 || /\s/.test(prefix)) {
            await message.reply('البادئة لازم تكون 1-3 رموز بدون مسافات. مثال: `!setprefix .`');
            return;
        }
        ctx.db.setSetting('command:prefix', prefix);
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'settings.prefix', details: prefix });
        await message.reply(`✅ البادئة بقت *${prefix}*\nمثال: \`${prefix}help\`\nالبادئة *${prefix}* هتشتغل فورًا.`);
    }
};
