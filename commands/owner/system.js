'use strict';

const { formatBytes } = require('../../src/utils/text');
const { formatDuration } = require('../../src/utils/time');
const { getDownloadInfo } = require('../../downloader');
const { getInfo: getFfmpegInfo } = require('../../src/media/ffmpeg');

module.exports = {
    name: 'system',
    aliases: ['نظام', 'السيرفر'],
    description: 'Detailed runtime report (owner).',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const snapshot = ctx.stats.snapshot();
        const dbStats = ctx.db.stats();
        const aiStatus = ctx.ai.status();
        const memoryStats = ctx.memory.stats();
        let downloads = {};
        try { downloads = getDownloadInfo(); } catch (_) { /* ignore */ }
        const ffmpeg = getFfmpegInfo();

        const lines = [
            '🖥️ *حالة النظام*',
            `Node ${process.version} · PID ${process.pid}`,
            `شغال من: ${formatDuration(process.uptime() * 1000, 'ar')}`,
            `RSS: ${formatBytes(snapshot.memory.rss)} · Heap: ${formatBytes(snapshot.memory.heapUsed)}/${formatBytes(snapshot.memory.heapTotal)}`,
            '',
            '*قاعدة البيانات:*',
            ...Object.entries(dbStats.collections).map(([name, count]) => `• ${name}: ${count}`),
            `الملفات: ${formatBytes(Object.values(dbStats.disk).reduce((sum, item) => sum + item.bytes, 0))}`,
            '',
            '*الذاكرة:*',
            `• مستخدمون: ${memoryStats.users} · محادثات: ${memoryStats.chats} · رسائل: ${memoryStats.messages} · حقائق: ${memoryStats.facts}`,
            '',
            '*AI:*',
            `• ${aiStatus.enabled ? `${aiStatus.mode} · fallback=${aiStatus.fallbackEnabled}` : 'مقفول'}`,
            ...aiStatus.chain.map(provider => `• ${provider.label}: ${provider.available ? 'متاح' : 'كولداون'}`),
            '',
            '*المهام:*',
            `• المعلقة: ${ctx.scheduler.stats().pending} · المكتملة: ${ctx.scheduler.stats().done}`,
            '',
            '*الميديا:*',
            `• ffmpeg: ${ffmpeg.available ? 'جاهز' : 'ناقص'} · ffprobe: ${ffmpeg.ffprobe ? 'جاهز' : 'ناقص'}`,
            `• تحميلات نشطة: ${downloads.queue?.length || 0} · concurrency: ${downloads.concurrency || '?'}`,
            '',
            '*العدادات:*',
            ...Object.entries(snapshot.counters).map(([name, value]) => `• ${name}: ${value}`)
        ];
        await message.reply(lines.join('\n'));
    }
};
