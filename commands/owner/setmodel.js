'use strict';

module.exports = {
    name: 'setmodel',
    aliases: ['الموديل', 'اختيار-الموديل'],
    description: 'Select AI mode/provider or change a provider model (owner).',
    usage: 'setmodel [provider] [model-id]',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const parts = String(argsText || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) {
            const status = ctx.ai.status();
            const lines = [
                '🧩 *إعداد الموديل*',
                `الوضع: ${status.mode}`,
                ...status.providers.filter(provider => provider.enabled).map(provider => `• ${provider.id}: ${provider.model}`),
                '',
                'الاستخدام:',
                '• `!setmodel auto`',
                '• `!setmodel gpt` — اختيار GPT مع بقاء fallback',
                '• `!setmodel gpt gpt-6.2-sol` — تغيير الموديل نفسه'
            ];
            await message.reply(lines.join('\n'));
            return;
        }

        const provider = parts[0].toLowerCase();
        try {
            if (['auto', 'gpt', 'deepseek', 'gemini'].includes(provider) && parts.length === 1) {
                ctx.ai.setMode(provider);
                ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'ai.set_mode', details: provider });
                await message.reply(`✅ الوضع بقى: ${provider}`);
                return;
            }
            const model = parts.slice(1).join(' ');
            if (!model) {
                await message.reply('اكتب الموديل بعد اسم المزود: `!setmodel gpt gpt-6.2-sol`');
                return;
            }
            const saved = ctx.ai.setModel(provider, model);
            ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'ai.set_model', details: `${provider}=${saved}` });
            await message.reply(`✅ ${provider} بقى ${saved}.\nلو الموديل غير موجود عند المزود، البوت هيسجل الخطأ ويعمل fallback.`);
        } catch (error) {
            await message.reply(`❌ ${error.userMessage || error.message}`);
        }
    }
};
