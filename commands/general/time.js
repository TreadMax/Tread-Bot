'use strict';

const { formatTime, isValidTimeZone } = require('../../src/utils/time');

const ZONES = {
    الخرطوم: 'Africa/Khartoum', khartoum: 'Africa/Khartoum',
    القاهرة: 'Africa/Cairo', cairo: 'Africa/Cairo',
    الرياض: 'Asia/Riyadh', riyadh: 'Asia/Riyadh',
    دبي: 'Asia/Dubai', dubai: 'Asia/Dubai',
    لندن: 'Europe/London', london: 'Europe/London',
    باريس: 'Europe/Paris', paris: 'Europe/Paris',
    نيويورك: 'America/New_York', 'new york': 'America/New_York',
    اسطنبول: 'Europe/Istanbul', istanbul: 'Europe/Istanbul',
    الدوحة: 'Asia/Qatar', doha: 'Asia/Qatar'
};

module.exports = {
    name: 'time',
    aliases: ['وقت', 'الساعة'],
    description: 'Show the current time.',
    usage: 'time [city|IANA timezone]',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const requested = argsText.trim();
        const zone = ZONES[requested.toLowerCase()] || ZONES[requested] ||
            (isValidTimeZone(requested) ? requested : ctx.config.timezone);
        const label = requested && zone !== ctx.config.timezone ? requested : zone;
        const text = `🕒 الوقت الآن في ${label}: *${formatTime(new Date(), zone)}*`;
        await message.reply(text);
    }
};
