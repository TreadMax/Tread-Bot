'use strict';

module.exports = {
    name: 'setname',
    aliases: ['اسم-البوت'],
    description: 'Change the WhatsApp profile name of the bot (owner).',
    usage: 'setname Tread',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const name = String(argsText || '').trim();
        if (name.length < 1 || name.length > 25) {
            await message.reply('اسم البروفايل لازم يكون بين 1 و25 حرف.');
            return;
        }
        if (typeof client.updateProfileName !== 'function') {
            await message.reply('نسخة Baileys دي ما بتدعم تغيير اسم البروفايل.');
            return;
        }
        try {
            await client.updateProfileName(name);
            ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'profile.set_name', details: name });
            await message.reply(`✅ اسم بروفايل البوت بقى: ${name}`);
        } catch (error) {
            await message.reply(`❌ واتساب رفض التغيير: ${error.message}`);
        }
    }
};
