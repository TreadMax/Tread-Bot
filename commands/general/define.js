'use strict';

const { safeFetchJson } = require('../../src/utils/safeFetch');
const { detectLanguage } = require('../../src/ai/intent');

module.exports = {
    name: 'define',
    aliases: ['معنى', 'تعريف'],
    description: 'Define an English word (Arabic words use the AI).',
    usage: 'define word',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const word = String(argsText || '').trim();
        if (!word) {
            await message.reply('اكتب الكلمة: `!define serendipity`');
            return;
        }

        if (detectLanguage(word) === 'ar') {
            if (!ctx.ai.enabled) {
                await message.reply('تعريف الكلمات العربية يحتاج مزود ذكاء اصطناعي متظبط.');
                return;
            }
            try {
                const result = await ctx.ai.generateUtility({
                    system: 'أنت معجم عربي دقيق. اشرح باختصار وبالعامية السودانية البسيطة.',
                    prompt: `عرّف الكلمة أو العبارة دي: "${word}". اذكر المعنى، ومثال قصير لو ممكن.`,
                    maxOutputTokens: 350,
                    temperature: 0.2
                });
                await message.reply(`📚 *${word}*\n\n${result.text}`);
            } catch (error) {
                await message.reply(ctx.ai.friendlyError(error));
            }
            return;
        }

        if (!/^[A-Za-z][A-Za-z'-]{1,40}$/.test(word)) {
            await message.reply('الكلمة لازم تكون إنجليزية وبسيطة (حروف فقط).');
            return;
        }

        try {
            const data = await safeFetchJson(`${ctx.config.integrations.dictionaryBaseUrl}/${encodeURIComponent(word.toLowerCase())}`, {
                timeoutMs: 12000,
                headers: { 'User-Agent': `TreadBot/${ctx.config.version}` }
            });
            const entry = Array.isArray(data) ? data[0] : null;
            if (!entry) {
                await message.reply(`ما لقيت تعريف للكلمة "${word}".`);
                return;
            }
            const phonetic = entry.phonetic || entry.phonetics?.find(item => item.text)?.text || '';
            const meanings = (entry.meanings || []).slice(0, 3).map(meaning => {
                const definition = meaning.definitions?.[0];
                return [
                    `*${meaning.partOfSpeech || 'meaning'}*`,
                    definition?.definition || '',
                    definition?.example ? `مثال: ${definition.example}` : ''
                ].filter(Boolean).join('\n');
            }).filter(Boolean);
            await message.reply([
                `📚 *${entry.word || word}*${phonetic ? ` ${phonetic}` : ''}`,
                '',
                ...meanings
            ].join('\n'));
        } catch (error) {
            if (error.status === 404) {
                await message.reply(`ما لقيت تعريف للكلمة "${word}".`);
            } else {
                await message.reply('خدمة القاموس ما ردّت هسي. جرب تاني بعد شوية.');
            }
        }
    }
};
