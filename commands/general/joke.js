'use strict';

const { JOKES, pickRandom } = require('../../src/content');

module.exports = {
    name: 'joke',
    aliases: ['نكتة', 'نكته', 'ضحكني'],
    description: 'Tell a joke.',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        await message.reply(`😂 ${pickRandom(JOKES)}`);
    }
};
