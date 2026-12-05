'use strict';

const { collectHealth, formatHealth } = require('../../src/monitoring/health');
const { splitMessage } = require('../../src/utils/text');
const { getDownloadInfo } = require('../../downloader');

module.exports = {
    name: 'health',
    aliases: ['صحة', 'فحص'],
    description: 'System and AI health report (owner).',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const report = collectHealth({
            config: ctx.config,
            db: ctx.db,
            memory: ctx.memory,
            ai: ctx.ai,
            scheduler: ctx.scheduler,
            downloader: { getDownloadInfo },
            stats: ctx.stats,
            connection: { state: ctx.connectionState || 'unknown' }
        });
        const text = formatHealth(report, ctx.config.defaultLanguage);
        const chunks = splitMessage(text, 3500);
        for (const chunk of chunks) await message.reply(chunk);
    }
};
