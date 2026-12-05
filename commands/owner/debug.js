'use strict';

const { getInfo: getFfmpegInfo } = require('../../src/media/ffmpeg');
const { getDownloadInfo } = require('../../downloader');
const pkg = require('../../package.json');

module.exports = {
    name: 'debug',
    aliases: ['تشخيص', 'ديبج'],
    description: 'Diagnostics without exposing secrets (owner).',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const status = ctx.ai.status();
        let downloadInfo = {};
        try { downloadInfo = getDownloadInfo(); } catch (_) { /* ignore */ }
        const ffmpeg = getFfmpegInfo();
        const flags = {
            GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
            AGENTROUTER_API_KEY: Boolean(process.env.AGENTROUTER_API_KEY),
            OWNER_ID: Boolean(process.env.OWNER_ID),
            PAIRING_PHONE: Boolean(process.env.PAIRING_PHONE),
            BRAVE_SEARCH_API_KEY: Boolean(process.env.BRAVE_SEARCH_API_KEY),
            TAVILY_API_KEY: Boolean(process.env.TAVILY_API_KEY),
            REMOVEBG_API_KEY: Boolean(process.env.REMOVEBG_API_KEY)
        };

        const lines = [
            '🧪 *تشخيص*',
            `Node: ${process.version} · ${process.platform}/${process.arch}`,
            `PID: ${process.pid} · ENV: ${ctx.config.env} · v${ctx.config.version}`,
            `المسار: ${ctx.config.root}`,
            '',
            '*المفاتيح (موجود/ناقص فقط):*',
            ...Object.entries(flags).map(([key, present]) => `• ${key}: ${present ? '✅' : '❌'}`),
            '',
            '*AI:*',
            `• enabled=${status.enabled} mode=${status.mode} fallback=${status.fallbackEnabled}`,
            ...status.providers.filter(provider => provider.enabled).map(provider =>
                `• ${provider.id}: ${provider.model} (${provider.transport}) key=${provider.key}`
            ),
            '',
            '*التخزين:*',
            `• data: ${ctx.config.storage.dataDir}`,
            `• logs: ${ctx.config.storage.logDir}`,
            `• auth: ${ctx.config.whatsapp.authDir}`,
            `• collections: ${Object.entries(ctx.db.stats().collections).map(([key, value]) => `${key}=${value}`).join(', ')}`,
            '',
            '*الميديا:*',
            `• ffmpeg: ${ffmpeg.available ? ffmpeg.ffmpeg : 'ناقص'}`,
            `• ffprobe: ${ffmpeg.ffprobe || 'ناقص'}`,
            `• yt-dlp: ${downloadInfo.ytdlpPath || 'غير معروف'} (${downloadInfo.ytdlpPresent ? 'موجود' : 'ناقص'})`,
            `• download queue: ${downloadInfo.queue?.length || 0}`,
            '',
            '*الحزم المعلنة:*',
            ...Object.entries(pkg.dependencies || {}).map(([name, version]) => `• ${name} ${version}`)
        ];
        await message.reply(lines.join('\n'));
    }
};
