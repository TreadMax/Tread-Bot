'use strict';

const { normalizeWhitespace, splitMessage, truncate } = require('../utils/text');
const { friendlyMessage, CATEGORY } = require('./errors');

function formatResponse(text, { maxChars = 4000 } = {}) {
    let value = normalizeWhitespace(String(text || ''));
    if (!value) return '';
    value = value.replace(/^(?:Tread|Assistant|Bot)\s*:\s*/i, '');
    value = value.replace(/\n{3,}/g, '\n\n');
    return truncate(value, maxChars);
}

function splitForWhatsApp(text, { limit = 3500, maxChunks = 4 } = {}) {
    const formatted = formatResponse(text, { maxChars: limit * maxChunks });
    if (!formatted) return [];
    const chunks = splitMessage(formatted, limit);
    if (chunks.length <= maxChunks) return chunks;
    const kept = chunks.slice(0, maxChunks);
    kept[kept.length - 1] = `${kept[kept.length - 1]}\n… (الرد طويل، اختصرتو)`;
    return kept;
}

function friendlyError(error, { lang = 'ar' } = {}) {
    const category = error?.category || CATEGORY.UNKNOWN;
    return friendlyMessage(category, lang);
}

function formatModelName(providerId, provider) {
    if (provider?.label) return provider.label;
    if (providerId === 'gpt') return 'GPT';
    if (providerId === 'deepseek') return 'DeepSeek';
    if (providerId === 'gemini') return 'Gemini';
    return providerId || 'AI';
}

module.exports = { formatResponse, splitForWhatsApp, friendlyError, formatModelName };
