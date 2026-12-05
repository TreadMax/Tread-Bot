'use strict';

const pick = require('../pick');

module.exports = {
    name: 'choose',
    aliases: ['اختارلي', 'قرر'],
    description: 'Choose one option from a list.',
    usage: 'choose tea, coffee, juice',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        return pick.execute(client, message, argsText, ctx);
    }
};
