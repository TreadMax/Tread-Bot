'use strict';

const path = require('node:path');
const { tailFile } = require('../../src/utils/files');
const { redactString } = require('../../src/security/redact');
const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'logs',
    aliases: ['سجل', 'السجل'],
    description: 'Show the last N log lines (owner).',
    usage: 'logs [1-200]',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const count = Math.min(200, Math.max(1, Number(argsText) || 40));
        const file = path.join(ctx.config.storage.logDir, 'bot.log');
        const raw = tailFile(file, count);
        if (!raw) {
            await message.reply('ملف السجل فاضي أو ما موجود.');
            return;
        }
        const safe = redactString(raw);
        const chunks = splitMessage(`📜 *آخر ${count} سطر*\n\n\`\`\`\n${safe}\n\`\`\``, 3500).slice(0, 4);
        for (const chunk of chunks) await message.reply(chunk);
    }
};
