'use strict';

module.exports = {
    name: 'pick',
    aliases: ['اختار', 'اختر'],
    description: 'Pick a random option from a list.',
    usage: 'pick tea, coffee, juice',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const text = String(argsText || '').trim();
        if (!text) {
            await message.reply('اعطيني خيارين على الأقل: `!pick شاي, قهوة, عصير`');
            return;
        }
        let options = text.includes(',') || text.includes('،')
            ? text.split(/[,،]/)
            : text.split(/\s+أو\s+|\s+or\s+|\s+/i);
        options = [...new Set(options.map(item => item.trim()).filter(Boolean))];
        if (options.length < 2) {
            await message.reply('محتاج خيارين على الأقل عشان أختار.');
            return;
        }
        if (options.length > 20) {
            await message.reply('الخيارات كتيرة شديد (الحد 20).');
            return;
        }
        const chosen = options[Math.floor(Math.random() * options.length)];
        await message.reply(`🎯 أنا أختار: *${chosen}*`);
    }
};
