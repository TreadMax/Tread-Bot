'use strict';

module.exports = {
    name: 'setpersona',
    aliases: ['الشخصية', 'شخصية'],
    description: 'Add owner instructions to Tread\'s persona (owner).',
    usage: 'setpersona <text> | setpersona reset',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const text = String(argsText || '').trim();
        if (!text) {
            const current = ctx.db.getSetting('persona:extra', '');
            await message.reply(current
                ? `📝 *توجيهات المالك الحالية:*\n${current}\n\nلتغييرها: \`!setpersona <نص>\`\nلمسحها: \`!setpersona reset\``
                : 'ما في توجيهات شخصية مضافة. استخدم `!setpersona <نص>` لإضافة توجيهات للمالك.');
            return;
        }
        if (text.toLowerCase() === 'reset' || text === 'مسح') {
            ctx.db.deleteSetting('persona:extra');
            ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'persona.reset' });
            await message.reply('✅ اتمسحت توجيهات المالك. الشخصية الأساسية باقية.');
            return;
        }
        if (text.length > 1500) {
            await message.reply('النص طويل شديد (الحد 1500 حرف).');
            return;
        }
        ctx.db.setSetting('persona:extra', text);
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'persona.set', details: text.slice(0, 300) });
        await message.reply('✅ اتضافت توجيهات المالك. هتطبق على GPT وDeepSeek وGemini كلهم.');
    }
};
