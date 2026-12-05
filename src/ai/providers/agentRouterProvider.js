'use strict';

const {
    AIError,
    CATEGORY,
    classifyStatus,
    classifyError,
    parseRetryAfter,
    responseHint
} = require('../errors');
const { transportUrl } = require('../modelConfig');
const { redactString } = require('../../security/redact');

function normalizeUsage(usage = {}) {
    if (!usage || typeof usage !== 'object') return null;
    const input = Number(usage.input_tokens ?? usage.prompt_tokens ?? usage.promptTokenCount ?? 0) || 0;
    const output = Number(usage.output_tokens ?? usage.completion_tokens ?? usage.candidatesTokenCount ?? 0) || 0;
    const total = Number(usage.total_tokens ?? usage.totalTokenCount ?? input + output) || input + output;
    if (!input && !output && !total) return null;
    return { inputTokens: input, outputTokens: output, totalTokens: total };
}

function extractChatText(data) {
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map(part => {
                if (typeof part === 'string') return part;
                if (part && typeof part.text === 'string') return part.text;
                return '';
            })
            .join('');
    }
    return '';
}

function extractResponsesText(data) {
    if (typeof data?.output_text === 'string') return data.output_text;
    if (!Array.isArray(data?.output)) return '';
    let text = '';
    for (const item of data.output) {
        if (!item) continue;
        if (typeof item.text === 'string' && (!item.type || item.type === 'text' || item.type === 'output_text')) {
            text += item.text;
            continue;
        }
        if (Array.isArray(item.content)) {
            for (const part of item.content) {
                if (part && (part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') {
                    text += part.text;
                }
            }
        }
    }
    return text;
}

function extractAnthropicText(data) {
    if (!Array.isArray(data?.content)) return '';
    return data.content
        .map(part => (part && part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
        .join('');
}

function imageBlock(image) {
    return {
        type: 'image_url',
        image_url: { url: `data:${image.mimeType};base64,${image.data}` }
    };
}

function anthropicImageBlock(image) {
    return {
        type: 'image',
        source: {
            type: 'base64',
            media_type: image.mimeType,
            data: image.data
        }
    };
}

class AgentRouterProvider {
    constructor({ provider, config, logger, fetchImpl }) {
        this.provider = provider;
        this.id = provider.id;
        this.label = provider.label;
        this.model = provider.model;
        this.baseUrl = provider.baseUrl;
        this.apiKey = provider.apiKey;
        this.transport = provider.transport;
        this.activeTransport = provider.transport;
        this.timeoutMs = config.ai.timeoutMs;
        this.autoTransportFallback = config.ai.autoTransportFallback;
        this.version = config.version;
        this.logger = logger;
        this.fetchImpl = fetchImpl || globalThis.fetch;
    }

    _headers(transport) {
        const headers = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
            'User-Agent': `TreadBot/${this.version}`
        };
        if (transport === 'anthropic') {
            headers['x-api-key'] = this.apiKey;
            headers['anthropic-version'] = '2023-06-01';
        }
        return headers;
    }

    _chatBody({ system, messages, maxOutputTokens, temperature }) {
        const chatMessages = [];
        if (system) chatMessages.push({ role: 'system', content: system });
        for (const message of messages) {
            const images = message.images || [];
            if (images.length) {
                chatMessages.push({
                    role: message.role === 'assistant' ? 'assistant' : 'user',
                    content: [
                        ...(message.text ? [{ type: 'text', text: message.text }] : []),
                        ...images.map(imageBlock)
                    ]
                });
            } else {
                chatMessages.push({
                    role: message.role === 'assistant' ? 'assistant' : 'user',
                    content: message.text || ''
                });
            }
        }
        const body = {
            model: this.model,
            messages: chatMessages
        };
        if (maxOutputTokens) body.max_tokens = maxOutputTokens;
        if (Number.isFinite(temperature)) body.temperature = temperature;
        return body;
    }

    _responsesBody({ system, messages, maxOutputTokens }) {
        const input = messages.map(message => {
            const role = message.role === 'assistant' ? 'assistant' : 'user';
            if (message.images && message.images.length) {
                return {
                    role,
                    content: [
                        ...(message.text ? [{ type: 'input_text', text: message.text }] : []),
                        ...message.images.map(image => ({
                            type: 'input_image',
                            image_url: `data:${image.mimeType};base64,${image.data}`
                        }))
                    ]
                };
            }
            return { role, content: String(message.text || '') };
        });
        const body = {
            model: this.model,
            input
        };
        if (system) body.instructions = system;
        if (maxOutputTokens) body.max_output_tokens = maxOutputTokens;
        // Deliberately no temperature: GPT-6.x reasoning models reject it on
        // some gateways. If a gateway needs it, use the chat transport.
        return body;
    }

    _anthropicBody({ system, messages, maxOutputTokens, temperature }) {
        const combined = [];
        for (const message of messages) {
            const role = message.role === 'assistant' ? 'assistant' : 'user';
            const content = [];
            if (message.text) content.push({ type: 'text', text: message.text });
            for (const image of message.images || []) content.push(anthropicImageBlock(image));
            if (!content.length) continue;
            const last = combined[combined.length - 1];
            if (last && last.role === role) last.content.push(...content);
            else combined.push({ role, content });
        }
        const body = {
            model: this.model,
            max_tokens: maxOutputTokens || 1024,
            messages: combined
        };
        if (system) body.system = system;
        if (Number.isFinite(temperature)) body.temperature = temperature;
        return body;
    }

    _buildBody(transport, payload) {
        if (transport === 'responses') return this._responsesBody(payload);
        if (transport === 'anthropic') return this._anthropicBody(payload);
        return this._chatBody(payload);
    }

    async _post(url, body, transport) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        let response;
        try {
            response = await this.fetchImpl(url, {
                method: 'POST',
                headers: this._headers(transport),
                body: JSON.stringify(body),
                signal: controller.signal
            });
        } catch (error) {
            throw classifyError(error, { provider: this.id, model: this.model });
        } finally {
            clearTimeout(timer);
        }

        let text = '';
        try {
            text = await response.text();
        } catch (error) {
            throw classifyError(error, { provider: this.id, model: this.model, status: response.status });
        }

        let data = null;
        try {
            data = text ? JSON.parse(text) : {};
        } catch (_) {
            // A gateway/WAF may return HTML. Keep a short, redacted snippet.
            const snippet = redactString(text).slice(0, 300);
            throw new AIError(`invalid JSON response from provider (HTTP ${response.status}): ${snippet}`, {
                category: response.ok ? CATEGORY.SERVER : classifyStatus(response.status, text),
                status: response.status,
                provider: this.id,
                model: this.model,
                bodySnippet: snippet,
                retryAfterMs: parseRetryAfter(response.headers)
            });
        }

        if (!response.ok) {
            const errorText = typeof data === 'string' ? data : JSON.stringify(data);
            const message = data?.error?.message || data?.message || errorText || `HTTP ${response.status}`;
            throw new AIError(redactString(String(message)).slice(0, 300), {
                category: classifyStatus(response.status, errorText),
                status: response.status,
                provider: this.id,
                model: this.model,
                bodySnippet: redactString(errorText).slice(0, 500),
                retryAfterMs: parseRetryAfter(response.headers)
            });
        }

        return data;
    }

    _parse(transport, data) {
        let text = '';
        if (transport === 'responses') text = extractResponsesText(data) || extractChatText(data);
        else if (transport === 'anthropic') text = extractAnthropicText(data);
        else text = extractChatText(data);

        const usage = normalizeUsage(data?.usage || data?.usageMetadata);
        const finishReason = data?.choices?.[0]?.finish_reason || data?.stop_reason || data?.status || '';

        if (!String(text || '').trim()) {
            throw new AIError(`provider returned an empty response${finishReason ? ` (${finishReason})` : ''}`, {
                category: CATEGORY.UNKNOWN,
                provider: this.id,
                model: this.model,
                bodySnippet: redactString(JSON.stringify(data)).slice(0, 500)
            });
        }
        return { text: String(text).trim(), usage, finishReason, provider: this.id, model: this.model, transport };
    }

    _canProbe(error) {
        if (![CATEGORY.NOT_FOUND, CATEGORY.INVALID_REQUEST].includes(error.category)) return false;
        if (error.status === 404) return true;
        return responseHint(error.bodySnippet) || responseHint(error.message);
    }

    async complete(payload) {
        if (!this.apiKey) {
            throw new AIError('AgentRouter API key is missing', {
                category: CATEGORY.CONFIG,
                provider: this.id,
                model: this.model
            });
        }
        if (typeof this.fetchImpl !== 'function') {
            throw new AIError('fetch is unavailable in this Node.js runtime', {
                category: CATEGORY.CONFIG,
                provider: this.id
            });
        }

        const transports = [this.activeTransport];
        if (this.autoTransportFallback) {
            for (const candidate of ['chat', 'responses', 'anthropic']) {
                if (!transports.includes(candidate)) transports.push(candidate);
            }
        }

        let lastError = null;
        for (let index = 0; index < transports.length; index++) {
            const transport = transports[index];
            const url = transportUrl({ ...this.provider, transport });
            try {
                const body = this._buildBody(transport, payload);
                const data = await this._post(url, body, transport);
                if (transport !== this.activeTransport) {
                    this.logger?.warn(`[ai] ${this.id} switched transport ${this.activeTransport} -> ${transport}`);
                    this.activeTransport = transport;
                }
                return this._parse(transport, data);
            } catch (rawError) {
                const error = classifyError(rawError, { provider: this.id, model: this.model });
                lastError = error;
                const probe = index === 0 && this.autoTransportFallback && this._canProbe(error);
                if (!probe) throw error;
                this.logger?.debug(`[ai] ${this.id} transport ${transport} is not usable (${error.category}); probing another transport`);
            }
        }
        throw lastError || new AIError('AgentRouter request failed', { category: CATEGORY.UNKNOWN, provider: this.id });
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
            transport: result.transport,
            latencyMs: Date.now() - started,
            sample: result.text.slice(0, 40)
        };
    }
}

module.exports = { AgentRouterProvider, normalizeUsage };
