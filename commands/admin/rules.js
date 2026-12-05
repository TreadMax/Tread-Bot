'use strict';

const { groupContext } = require('./_helpers');

module.exports = {
    name: 'rules',
    aliases: ['قوانين', 'القوانين'],
    description: 'Show the group rules.',
    category: 'admin',
    groupOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: false });
        await message.reply(group.config.rules
            ? `📜 *قوانين ${group.metadata.subject || 'القروب'}*\n\n${group.config.rules}`
            : '📜 ما في قوانين مضافة للقروب دا. المشرف يقدر يضيفها بـ `!setrules <النص>`.');
    }
};
