'use strict';

const { safeFetchJson } = require('../../src/utils/safeFetch');
const { splitMessage, truncate } = require('../../src/utils/text');

const LANGS = new Set(['ar', 'en', 'fr', 'es', 'de', 'it', 'ru', 'tr', 'id', 'zh', 'fa', 'ur']);

module.exports = {
    name: 'wiki',
    aliases: ['ويكي', 'ويكيبيديا'],
    description: 'Search Wikipedia and return a summary.',
    usage: 'wiki [lang] topic',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        let raw = String(argsText || '').trim();
        if (!raw) {
            await message.reply('اكتب موضوع البحث: `!wiki السودان` أو `!wiki en Nile`');
            return;
        }
        let lang = 'ar';
        const match = raw.match(/^([a-z]{2})\s+([\s\S]+)$/);
        if (match && LANGS.has(match[1])) {
            lang = match[1];
            raw = match[2].trim();
        }
        if (!raw) {
            await message.reply('اكتب موضوع البحث بعد اللغة.');
            return;
        }
        if (raw.length > 120) {
            await message.reply('الموضوع طويل شديد.');
            return;
        }

        const base = ctx.config.integrations.wikipediaBaseUrl.replace('{lang}', lang);
        const searchUrl = new URL(base);
        searchUrl.searchParams.set('action', 'query');
        searchUrl.searchParams.set('list', 'search');
        searchUrl.searchParams.set('srsearch', raw);
        searchUrl.searchParams.set('srlimit', '1');
        searchUrl.searchParams.set('format', 'json');
        searchUrl.searchParams.set('utf8', '1');

        try {
            const search = await safeFetchJson(searchUrl.toString(), {
                timeoutMs: 15000,
                headers: { 'User-Agent': `TreadBot/${ctx.config.version}` }
            });
            const hit = search?.query?.search?.[0];
            if (!hit?.title) {
                await message.reply(`ما لقيت صفحة ويكيبيديا عن "${raw}".`);
                return;
            }

            const extractUrl = new URL(base);
            extractUrl.searchParams.set('action', 'query');
            extractUrl.searchParams.set('prop', 'extracts');
            extractUrl.searchParams.set('explaintext', '1');
            extractUrl.searchParams.set('exintro', '1');
            extractUrl.searchParams.set('titles', hit.title);
            extractUrl.searchParams.set('format', 'json');
            extractUrl.searchParams.set('utf8', '1');

            const extract = await safeFetchJson(extractUrl.toString(), {
                timeoutMs: 15000,
                headers: { 'User-Agent': `TreadBot/${ctx.config.version}` }
            });
            const pages = extract?.query?.pages || {};
            const page = Object.values(pages)[0];
            const summary = truncate(String(page?.extract || hit.snippet || '').replace(/<[^>]+>/g, ''), 1400);
            if (!summary) {
                await message.reply(`لقيت صفحة "${hit.title}" بس ما فيها ملخص متاح.`);
                return;
            }
            const link = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`;
            const chunks = splitMessage(`📖 *${hit.title}*\n\n${summary}\n\n${link}`, 3500);
            for (const chunk of chunks) await message.reply(chunk);
        } catch (error) {
            await message.reply('ويكيبيديا ما ردّت هسي. جرب تاني بعد شوية.');
        }
    }
};
