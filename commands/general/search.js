'use strict';

const { safeFetchJson } = require('../../src/utils/safeFetch');
const { truncate } = require('../../src/utils/text');

function providerFor(config) {
    const integrations = config.integrations;
    if (integrations.searchProvider === 'brave') return integrations.braveKey ? 'brave' : null;
    if (integrations.searchProvider === 'tavily') return integrations.tavilyKey ? 'tavily' : null;
    if (integrations.braveKey) return 'brave';
    if (integrations.tavilyKey) return 'tavily';
    return null;
}

function format(results) {
    return results.slice(0, 5).map((item, index) => {
        const description = truncate(String(item.description || '').replace(/\s+/g, ' ').trim(), 220);
        return `${index + 1}. *${truncate(item.title || 'بدون عنوان', 120)}*\n${item.url}${description ? `\n${description}` : ''}`;
    }).join('\n\n');
}

module.exports = {
    name: 'search',
    aliases: ['بحث', 'ابحث'],
    description: 'Web search (requires BRAVE_SEARCH_API_KEY or TAVILY_API_KEY).',
    usage: 'search query',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const query = String(argsText || '').trim();
        if (!query) {
            await message.reply('اكتب كلمة البحث: `!search أخبار السودان`');
            return;
        }
        if (query.length > 300) {
            await message.reply('الاستعلام طويل شديد.');
            return;
        }

        const provider = providerFor(ctx.config);
        if (!provider) {
            await message.reply(
                '🔒 البحث الخارجي ما متظبط.\n' +
                'المالك يقدر يفعّلو بإضافة `BRAVE_SEARCH_API_KEY` أو `TAVILY_API_KEY` في .env ثم إعادة التشغيل.'
            );
            return;
        }

        try {
            let results = [];
            if (provider === 'brave') {
                const url = new URL('https://api.search.brave.com/res/v1/web/search');
                url.searchParams.set('q', query);
                url.searchParams.set('count', '5');
                url.searchParams.set('safesearch', 'moderate');
                const data = await safeFetchJson(url.toString(), {
                    timeoutMs: 15000,
                    headers: {
                        Accept: 'application/json',
                        'X-Subscription-Token': ctx.config.integrations.braveKey,
                        'User-Agent': `TreadBot/${ctx.config.version}`
                    }
                });
                results = (data.web?.results || []).map(item => ({
                    title: item.title,
                    url: item.url,
                    description: item.description
                }));
            } else {
                const data = await safeFetchJson('https://api.tavily.com/search', {
                    method: 'POST',
                    timeoutMs: 20000,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        api_key: ctx.config.integrations.tavilyKey,
                        query,
                        max_results: 5,
                        search_depth: 'basic',
                        include_answer: false
                    })
                });
                results = (data.results || []).map(item => ({
                    title: item.title,
                    url: item.url,
                    description: item.content
                }));
            }

            if (!results.length) {
                await message.reply(`ما لقيت نتائج عن "${query}".`);
                return;
            }
            await message.reply(`🔎 *نتائج البحث (${provider})*\n\n${format(results)}`);
        } catch (error) {
            await message.reply('خدمة البحث ما ردّت هسي. جرب تاني بعد شوية.');
        }
    }
};
