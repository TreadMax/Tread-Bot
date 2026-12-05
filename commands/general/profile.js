'use strict';

const { isValidTimeZone } = require('../../src/utils/time');

module.exports = {
    name: 'profile',
    aliases: ['بروفايل', 'ملفي'],
    description: 'Show or edit your profile.',
    usage: 'profile [set name|lang|timezone <value>]',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const actor = ctx.permissions.getActorId(message);
        const user = ctx.memory.getUser(actor);
        const profile = user?.profile || {};

        if (message.isGroup) {
            await message.reply(`👤 ${message.pushName || user?.name || actor}\nتعديل البروفايل متاح في الخاص بس عشان الخصوصية.`);
            return;
        }

        const parts = String(argsText || '').trim().split(/\s+/);
        if (parts[0]?.toLowerCase() === 'set') {
            const field = (parts[1] || '').toLowerCase();
            const value = parts.slice(2).join(' ').trim();
            if (!value) {
                await message.reply('الاستخدام: `!profile set name <الاسم>` أو `!profile set lang ar|en` أو `!profile set timezone Africa/Khartoum`');
                return;
            }
            if (field === 'name' || field === 'nickname' || field === 'اسم') {
                if (value.length < 2 || value.length > 30) {
                    await message.reply('الاسم لازم يكون بين 2 و30 حرف.');
                    return;
                }
                ctx.memory.updateProfile(actor, { nickname: value });
                await message.reply(`✅ الاسم المفضل بقى: ${value}`);
                return;
            }
            if (field === 'lang' || field === 'language' || field === 'لغة') {
                if (!['ar', 'en'].includes(value.toLowerCase())) {
                    await message.reply('اللغات المتاحة: ar أو en.');
                    return;
                }
                ctx.memory.updateProfile(actor, { language: value.toLowerCase() });
                await message.reply(`✅ اللغة المفضلة: ${value.toLowerCase()}`);
                return;
            }
            if (field === 'timezone' || field === 'tz' || field === 'توقيت') {
                if (!isValidTimeZone(value)) {
                    await message.reply('المنطقة الزمنية غير صالحة. مثال: Africa/Khartoum');
                    return;
                }
                ctx.memory.updateProfile(actor, { timezone: value });
                await message.reply(`✅ التوقيت: ${value}`);
                return;
            }
            await message.reply('الحقل دا غير معروف. استخدم name أو lang أو timezone.');
            return;
        }

        const facts = ctx.memory.listFacts(actor, { limit: 500 });
        const lines = [
            '👤 *بروفايلك*',
            `الاسم: ${profile.nickname || user?.name || message.pushName || 'غير محدد'}`,
            `اللغة: ${profile.language || ctx.config.defaultLanguage}`,
            `التوقيت: ${profile.timezone || ctx.config.timezone}`,
            `الذاكرة: ${ctx.memory.isMemoryEnabled({ userId: actor, chatId: message.from }) ? 'مفعّلة' : 'مقفولة'}`,
            `الرسائل: ${user?.messageCount || 0}`,
            `الحقائق المحفوظة: ${facts.length}`,
            '',
            'للتعديل: `!profile set name <اسم>`'
        ];
        await message.reply(lines.join('\n'));
    }
};
