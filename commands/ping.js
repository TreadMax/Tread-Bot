'use strict';

const { formatDuration } = require('../src/utils/time');

module.exports = {
    name: 'ping',
    aliases: ['بنق', 'بنغ'],
    description: 'Check that the bot is online.',
    category: 'general',
    maintenanceAllowed: true,

    async execute(client, message, argsText, ctx) {
        const startTime = Date.now();
        const sent = await message.reply('🏓 Pong!');
        const latency = Date.now() - startTime;
        const aiStatus = ctx?.ai?.status ? ctx.ai.status() : { enabled: false, mode: 'disabled' };
        const finalText = [
            '🏓 *Pong!*',
            `زمن الرد: ${latency} ms`,
            `شغال من: ${formatDuration(process.uptime() * 1000, 'ar')}`,
            `AI: ${aiStatus.enabled ? `${aiStatus.mode} (${aiStatus.activeProvider || 'لسه ما استخدم'})` : 'مقفول'}`
        ].join('\n');

        try {
            await message.edit(sent.key, finalText);
        } catch (_) {
            await message.reply(finalText);
        }
    }
};
