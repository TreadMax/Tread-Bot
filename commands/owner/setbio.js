'use strict';

module.exports = {
    name: 'setbio',
    aliases: ['الحالة', 'بايو'],
    description: 'Change the WhatsApp profile status of the bot (owner).',
    usage: 'setbio <text>',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const bio = String(argsText || '').trim();
        if (bio.length < 1 || bio.length > 139) {
            await message.reply('الحالة لازم تكون بين 1 و139 حرف.');
            return;
        }
        if (typeof client.updateProfileStatus !== 'function') {
            await message.reply('نسخة Baileys دي ما بتدعم تغيير الحالة.');
            return;
        }
        try {
            await client.updateProfileStatus(bio);
            ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'profile.set_bio', details: bio });
            await message.reply('✅ اتغيرت حالة بروفايل البوت.');
        } catch (error) {
            await message.reply(`❌ واتساب رفض التغيير: ${error.message}`);
        }
    }
};
