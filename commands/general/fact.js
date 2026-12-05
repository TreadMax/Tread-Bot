'use strict';

const { FACTS, pickRandom } = require('../../src/content');

module.exports = {
    name: 'fact',
    aliases: ['معلومة', 'حقيقة'],
    description: 'Share an interesting fact.',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        await message.reply(`💡 ${pickRandom(FACTS)}`);
    }
};
