'use strict';

const { QUOTES, pickByTopic, pickRandom } = require('../../src/content');

module.exports = {
    name: 'quote',
    aliases: ['حكمة', 'اقتباس'],
    description: 'Get a quote, optionally filtered by a topic.',
    usage: 'quote [topic]',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const topic = argsText.trim();
        const quote = topic ? pickByTopic(QUOTES, topic) : pickRandom(QUOTES);
        if (!quote) {
            await message.reply(`ما لقيت اقتباس عن "${topic}". جرب كلمة تانية أو من غير موضوع.`);
            return;
        }
        await message.reply(`💬 ${quote}`);
    }
};
