'use strict';

const { formatDate, isValidTimeZone } = require('../../src/utils/time');

module.exports = {
    name: 'date',
    aliases: ['تاريخ', 'اليوم'],
    description: 'Show today\'s date.',
    usage: 'date [IANA timezone]',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const requested = argsText.trim();
        const zone = isValidTimeZone(requested) ? requested : ctx.config.timezone;
        await message.reply(`📅 تاريخ اليوم: *${formatDate(new Date(), zone)}*`);
    }
};
