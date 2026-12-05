'use strict';

const { AIError, CATEGORY, classifyError } = require('../errors');
const { redactString } = require('../../security/redact');

function cleanMime(mime) {
    return String(mime || '').split(';')[0].trim().toLowerCase();
}

function mergeConsecutive(contents) {
    const merged = [];
    for (const item of contents) {
        const last = merged[merged.length - 1];
        if (last && last.role === item.role) {
            last.parts.push(...item.parts);
        } else {
            merged.push(item);
        }
    }
    return merged;
}

class GeminiProvider {
    constructor({ provider, config, logger, GoogleGenAIClass = null }) {
        this.provider = provider;
        this.id = provider.id;
        this.label = provider.label;
        this.model = provider.model;
        this.apiKey = provider.apiKey;
        this.timeoutMs = config.ai.timeoutMs;
        this.logger = logger;
        this.GoogleGenAIClass = GoogleGenAIClass;
        this.client = null;
    }

    _client() {
        if (this.client) return this.client;
        let GoogleGenAI = this.GoogleGenAIClass;
        if (!GoogleGenAI) {
            ({ GoogleGenAI } = require('@google/genai'));
        }
        this.client = new GoogleGenAI({
            apiKey: this.apiKey,
            httpOptions: { timeout: this.timeoutMs }
        });
        return this.client;
    }

    _contents(messages) {
        const contents = [];
        for (const message of messages) {
            const role = message.role === 'assistant' ? 'model' : 'user';
            const parts = [];
            if (message.text) parts.push({ text: String(message.text) });
            for (const image of message.images || []) {
                if (!image?.data) continue;
                parts.push({ inlineData: { mimeType: cleanMime(image.mimeType), data: image.data } });
            }
            if (message.audio?.data) {
                parts.push({ inlineData: { mimeType: cleanMime(message.audio.mimeType), data: message.audio.data } });
            }
            if (message.pdf?.data) {
                parts.push({ inlineData: { mimeType: cleanMime(message.pdf.mimeType), data: message.pdf.data } });
            }
            if (parts.length) contents.push({ role, parts });
        }
        return mergeConsecutive(contents);
    }

    async complete({ system, messages, maxOutputTokens, temperature, audio, pdf }) {
        if (!this.apiKey) {
            throw new AIError('Gemini API key is missing', {
                category: CATEGORY.CONFIG,
                provider: this.id,
                model: this.model
            });
        }

        const contents = this._contents(messages);
        // Gemini needs at least one user turn.
        if (!contents.length || !contents.some(item => item.role === 'user')) {
            contents.push({ role: 'user', parts: [{ text: 'ping' }] });
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        const config = {
            systemInstruction: system || undefined,
            maxOutputTokens,
            temperature,
            abortSignal: controller.signal
        };

        let response;
        try {
            response = await this._client().models.generateContent({
                model: this.model,
                contents,
                config
            });
        } catch (error) {
            const status = Number(error?.status || error?.code || error?.response?.status) || 0;
            const body = error?.errorDetails || error?.statusText || '';
            const classified = classifyError(error, {
                provider: this.id,
                model: this.model,
                status,
                body
            });
            if (classified.category === CATEGORY.UNKNOWN && /quota|resource_exhausted|429/i.test(String(error?.message || ''))) {
                classified.category = /quota/i.test(String(error.message)) ? CATEGORY.QUOTA : CATEGORY.RATE_LIMIT;
                classified.retryable = classified.category === CATEGORY.RATE_LIMIT;
            }
            throw classified;
        } finally {
            clearTimeout(timer);
        }

        let text = '';
        try {
            text = typeof response.text === 'function' ? response.text() : response.text;
        } catch (_) {
            text = '';
        }
        if (!text && Array.isArray(response.candidates)) {
            const parts = response.candidates?.[0]?.content?.parts || [];
            text = parts.map(part => part.text || '').join('');
        }
        if (!String(text || '').trim()) {
            throw new AIError('Gemini returned an empty response', {
                category: CATEGORY.UNKNOWN,
                provider: this.id,
                model: this.model,
                bodySnippet: redactString(JSON.stringify(response?.candidates?.[0]?.finishReason || '')).slice(0, 200)
            });
        }

        const metadata = response.usageMetadata || {};
        const inputTokens = Number(metadata.promptTokenCount) || 0;
        const outputTokens = Number(metadata.candidatesTokenCount) || 0;
        const totalTokens = Number(metadata.totalTokenCount) || inputTokens + outputTokens;

        return {
            text: String(text).trim(),
            usage: totalTokens ? { inputTokens, outputTokens, totalTokens } : null,
            finishReason: response.candidates?.[0]?.finishReason || '',
            provider: this.id,
            model: this.model,
            transport: 'sdk'
        };
    }

    async checkHealth() {
        const started = Date.now();
        const result = await this.complete({
            system: 'Health check. Reply with OK only.',
            messages: [{ role: 'user', text: 'ping' }],
            maxOutputTokens: 32,
            temperature: 0
        });
        return {
            ok: true,
            provider: this.id,
            model: this.model,
            transport: 'sdk',
            latencyMs: Date.now() - started,
            sample: result.text.slice(0, 40)
        };
    }
}

module.exports = { GeminiProvider };
