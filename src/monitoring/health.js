'use strict';

const { formatBytes } = require('../utils/text');
const { formatDuration } = require('../utils/time');
const { directorySize } = require('../utils/files');

function collectHealth({ config, db, memory, ai, scheduler, downloader, stats, connection }) {
    const snapshot = stats?.snapshot ? stats.snapshot() : null;
    let dataBytes = 0;
    try { dataBytes = directorySize(config.storage.dataDir); } catch (_) { /* ignore */ }
    const aiStatus = ai ? ai.status() : { enabled: false };
    return {
        bot: {
            name: config.botName,
            version: config.version,
            env: config.env,
            node: process.version,
            uptimeSeconds: snapshot?.uptimeSeconds || Math.floor(process.uptime()),
            memory: snapshot?.memory || process.memoryUsage(),
            pid: process.pid
        },
        connection: connection || { state: 'unknown' },
        ai: {
            enabled: aiStatus.enabled,
            mode: aiStatus.mode,
            fallbackEnabled: aiStatus.fallbackEnabled,
            chain: aiStatus.chain,
            totals: aiStatus.totals
        },
        memory: memory ? memory.stats() : null,
        database: {
            collections: db ? db.stats().collections : {},
            dataBytes
        },
        scheduler: scheduler ? scheduler.stats() : null,
        downloads: downloader ? downloader.getDownloadInfo() : null,
        counters: snapshot?.counters || {},
        at: new Date().toISOString()
    };
}

function formatHealth(report, lang = 'ar') {
    const lines = [];
    if (lang === 'en') {
        lines.push(`🩺 *${report.bot.name} health*`);
        lines.push(`Node ${report.bot.node} · uptime ${formatDuration(report.bot.uptimeSeconds * 1000, 'en')}`);
        lines.push(`Memory: ${formatBytes(report.bot.memory.rss)} RSS`);
        lines.push(`WhatsApp: ${report.connection?.state || 'unknown'}`);
        lines.push(`AI: ${report.ai.enabled ? `${report.ai.mode} · fallback ${report.ai.fallbackEnabled ? 'on' : 'off'}` : 'disabled'}`);
        for (const provider of report.ai.chain || []) {
            lines.push(`• ${provider.label}: ${provider.available ? 'available' : 'cooling down'}`);
        }
        lines.push(`Memory store: ${report.memory?.users || 0} users · ${report.memory?.facts || 0} facts · ${report.memory?.chats || 0} chats`);
        lines.push(`Data: ${formatBytes(report.database.dataBytes)}`);
        lines.push(`Downloads: ${report.downloads?.queue?.length || 0} active/queued · ffmpeg ${report.downloads?.ffmpegAvailable ? 'ready' : 'missing'}`);
        return lines.join('\n');
    }

    lines.push(`🩺 *صحة ${report.bot.name}*`);
    lines.push(`Node ${report.bot.node} · شغال من ${formatDuration(report.bot.uptimeSeconds * 1000, 'ar')}`);
    lines.push(`الذاكرة: ${formatBytes(report.bot.memory.rss)} RSS`);
    lines.push(`واتساب: ${report.connection?.state || 'غير معروف'}`);
    lines.push(`الذكاء الاصطناعي: ${report.ai.enabled ? `${report.ai.mode} · fallback ${report.ai.fallbackEnabled ? 'شغال' : 'مقفول'}` : 'مقفول'}`);
    for (const provider of report.ai.chain || []) {
        lines.push(`• ${provider.label}: ${provider.available ? 'متاح' : 'في كولداون'}`);
    }
    lines.push(`الذاكرة المخزنة: ${report.memory?.users || 0} مستخدم · ${report.memory?.facts || 0} حقيقة · ${report.memory?.chats || 0} محادثة`);
    lines.push(`البيانات: ${formatBytes(report.database.dataBytes)}`);
    lines.push(`التحميل: ${report.downloads?.queue?.length || 0} نشط/منتظر · ffmpeg ${report.downloads?.ffmpegAvailable ? 'جاهز' : 'ناقص'}`);
    return lines.join('\n');
}

module.exports = { collectHealth, formatHealth };
