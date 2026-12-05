'use strict';

const { MOTIVATIONS, pickRandom } = require('../../src/content');

module.exports = {
    name: 'motivate',
    aliases: ['تحفيز', 'شجعني'],
    description: 'Send a short motivational message.',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        await message.reply(`🔥 ${pickRandom(MOTIVATIONS)}`);
    }
};
