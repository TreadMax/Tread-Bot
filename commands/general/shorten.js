'use strict';

const { extractUrls } = require('../../src/utils/text');
const { assertPublicUrl, safeFetch, SsrfError } = require('../../src/utils/safeFetch');

module.exports = {
    name: 'shorten',
    aliases: ['قصّر', 'اختصر-الرابط'],
    description: 'Shorten a public URL.',
    usage: 'shorten https://example.com/long-link',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const raw = extractUrls(argsText)[0] || extractUrls(message.quoted?.body || '')[0];
        if (!raw) {
            await message.reply('الصق رابط http(s) بعد الأمر: `!shorten https://example.com/...`');
            return;
        }
        let url;
        try {
            url = await assertPublicUrl(raw, { allowHttp: true });
        } catch (error) {
            await message.reply(error instanceof SsrfError ? error.message : 'الرابط غير صالح.');
            return;
        }
        try {
            const endpoint = `${ctx.config.integrations.tinyUrlBaseUrl}?url=${encodeURIComponent(url.toString())}`;
            const response = await safeFetch(endpoint, { timeoutMs: 12000, maxBytes: 4096 });
            const short = String(response.text || '').trim();
            if (!response.ok || !/^https?:\/\//i.test(short)) {
                await message.reply('خدمة الاختصار ما رجعت رابط صالح.');
                return;
            }
            await message.reply(`🔗 ${short}`);
        } catch (error) {
            await message.reply('خدمة الاختصار ما ردّت هسي.');
        }
    }
};
