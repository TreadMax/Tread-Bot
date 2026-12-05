'use strict';

const { AIError, AIServiceError, CATEGORY, classifyError } = require('./errors');
const { ProviderHealth } = require('./providerHealth');
const { RetryManager } = require('./retryManager');
const { AgentRouterProvider } = require('./providers/agentRouterProvider');
const { GeminiProvider } = require('./providers/geminiProvider');
const { buildChain, enabledProviders, needsFromAttachments, describeProvider, normalizeProviderIdSafe } = require('./modelConfig');
const { buildRequest } = require('./contextBuilder');
const { classifyIntent } = require('./intent');
const { splitForWhatsApp, friendlyError, formatModelName } = require('./responseFormatter');
const { redactString } = require('../security/redact');

function parseJsonLoose(text) {
    const value = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try {
        return JSON.parse(value);
    } catch (_) { /* fall through */ }
    const start = value.indexOf('{');
    const end = value.lastIndexOf('}');
    if (start !== -1 && end > start) {
        try {
            return JSON.parse(value.slice(start, end + 1));
        } catch (_) { /* fall through */ }
    }
    return null;
}

class AIManager {
    constructor({ config, db, logger, memory, providers = {}, health, retry, personaBuilder, fetchImpl }) {
        this.config = config;
        this.db = db;
        this.logger = logger;
        this.memory = memory;
        this.health = health || new ProviderHealth({ config, db, logger });
        this.retry = retry || new RetryManager({
            maxRetries: config.ai.retryCount,
            baseDelayMs: config.ai.retryBaseMs,
            maxDelayMs: Math.min(config.ai.cooldownMaxMs, 15000),
            logger
        });
        this.personaBuilder = personaBuilder;
        this.fetchImpl = fetchImpl;
        this.providers = { ...providers };
        this.stickyProvider = null;
        this.lastProviderId = null;
        this.lastModel = null;

        if (!Object.keys(this.providers).length) {
            for (const provider of enabledProviders(config)) {
                if (provider.kind === 'agentrouter') {
                    this.providers[provider.id] = new AgentRouterProvider({
                        provider,
                        config,
                        logger,
                        fetchImpl
                    });
                } else if (provider.kind === 'gemini') {
                    this.providers[provider.id] = new GeminiProvider({ provider, config, logger });
                }
            }
        }
    }

    get enabled() {
        return this.config.ai.enabled && Object.keys(this.providers).length > 0;
    }

    getMode() {
        const raw = this.db.getSetting('ai:mode', 'auto');
        if (raw === 'auto') return 'auto';
        return normalizeProviderIdSafe(raw) || 'auto';
    }

    getFallbackEnabled() {
        const value = this.db.getSetting('ai:fallback', this.config.ai.fallbackEnabled);
        return value !== false;
    }

    _chain(needs = {}) {
        return buildChain(this.config, {
            mode: this.getMode(),
            fallbackEnabled: this.getFallbackEnabled(),
            needs,
            stickyProvider: this.stickyProvider
        });
    }

    _persona(runtime) {
        if (typeof this.personaBuilder === 'function') {
            return this.personaBuilder(runtime);
        }
        return String(this.personaBuilder || '');
    }

    /**
     * Generate a reply using unified memory. The caller commits the exchange
     * to history only after the reply was successfully delivered.
     */
    async generate({
        chatId,
        userId,
        isGroup = false,
        groupId = '',
        groupName = '',
        senderName = '',
        text = '',
        images = [],
        audio = null,
        pdf = null,
        quoted = null,
        ownerVerified = false,
        placeholder = '',
        intent = null
    }) {
        if (!this.enabled) {
            throw new AIError('No AI provider is configured', { category: CATEGORY.CONFIG });
        }

        const messageIntent = intent || classifyIntent(text);
        const memoryContext = this.memory.buildContext({
            chatId,
            userId,
            isGroup,
            groupId,
            senderName,
            groupName
        });
        if (!memoryContext.memoryEnabled) {
            memoryContext.facts = [];
            memoryContext.summary = '';
        }

        const persona = this._persona({
            isGroup,
            ownerVerified,
            intent: messageIntent,
            groupName,
            senderName
        });

        const request = buildRequest({
            persona,
            memoryContext,
            current: { text, images, audio, pdf, placeholder },
            quoted,
            runtime: {
                isGroup,
                groupName,
                senderName,
                ownerVerified,
                intent: messageIntent
            },
            config: this.config
        });

        const needs = needsFromAttachments({ images, audio, pdf });
        const result = await this._run(request, needs, {
            kind: 'chat',
            maxOutputTokens: this.config.ai.maxOutputTokens,
            temperature: this.config.ai.temperature
        });

        return {
            ...result,
            providerLabel: formatModelName(result.provider, this.config.ai.providers[result.provider]),
            intent: messageIntent,
            requestMeta: request.meta
        };
    }

    /**
     * Utility requests (translation, summaries, memory extraction) skip the
     * persona and prefer the cheapest available provider.
     */
    async generateUtility({
        system = 'You are a precise utility assistant. Follow the instruction exactly.',
        prompt,
        json = false,
        maxOutputTokens = this.config.ai.utilityMaxOutputTokens,
        temperature = 0.2,
        images = [],
        audio = null,
        pdf = null,
        preferCheap = true
    }) {
        if (!this.enabled) {
            throw new AIError('No AI provider is configured', { category: CATEGORY.CONFIG });
        }
        if (!prompt) throw new AIError('empty prompt', { category: CATEGORY.INVALID_REQUEST });

        const needs = needsFromAttachments({ images, audio, pdf });
        let chain = this._chain(needs);
        if (preferCheap) {
            const cheapOrder = ['gemini', 'deepseek', 'gpt'];
            chain = [...chain].sort((a, b) => {
                const ai = cheapOrder.indexOf(a.id);
                const bi = cheapOrder.indexOf(b.id);
                return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
            });
        }

        const request = {
            system: json
                ? `${system}\nReturn ONLY valid JSON. No markdown fences, no commentary.`
                : system,
            messages: [{
                role: 'user',
                text: prompt,
                images,
                audio,
                pdf
            }]
        };

        return this._run(request, needs, {
            kind: 'utility',
            maxOutputTokens,
            temperature,
            chain
        });
    }

    async _run(request, needs = {}, options = {}) {
        const chain = options.chain || this._chain(needs);
        if (!chain.length) {
            throw new AIServiceError('No configured provider supports this request', { attempts: [] });
        }

        const attempts = [];
        const available = chain.filter(provider => this.health.isAvailable(provider.id));
        if (!available.length) {
            const retryAt = this.health.earliestRetryAt();
            throw new AIServiceError('All providers are cooling down', {
                attempts: chain.map(provider => ({
                    provider: provider.id,
                    model: provider.model,
                    skipped: 'cooldown',
                    cooldownMs: this.health.cooldownRemaining(provider.id)
                })),
                cause: new AIError('providers cooling down', {
                    category: CATEGORY.RATE_LIMIT,
                    retryAt
                })
            });
        }

        for (const provider of available) {
            const instance = this.providers[provider.id];
            if (!instance) {
                attempts.push({ provider: provider.id, skipped: 'not_initialised' });
                continue;
            }

            this.health.recordRequest(provider.id);
            const started = Date.now();
            try {
                const result = await this.retry.execute(
                    () => instance.complete({
                        system: request.system,
                        messages: request.messages,
                        maxOutputTokens: options.maxOutputTokens,
                        temperature: options.temperature
                    }),
                    {
                        providerId: provider.id,
                        onRetry: ({ attempt, delay, error }) => {
                            this.logger?.debug(
                                `[ai] ${provider.id} attempt ${attempt} failed (${error.category}); retrying in ${delay}ms`
                            );
                        }
                    }
                );

                const latencyMs = Date.now() - started;
                this.health.recordSuccess(provider.id, { latencyMs });
                this._recordUsage(provider.id, result.usage);
                this.lastProviderId = provider.id;
                this.lastModel = result.model;
                if (!this.config.ai.autoSwitch) {
                    if (provider.id === this.config.ai.primaryProvider) this.stickyProvider = null;
                    else this.stickyProvider = provider.id;
                }
                if (this.db) this.db.bumpStat('aiRequests');
                this.logger?.info(
                    `[ai] replied via ${provider.id}/${result.model} in ${latencyMs}ms ` +
                    `(transport=${result.transport || 'sdk'})`
                );

                return {
                    text: result.text,
                    provider: provider.id,
                    model: result.model,
                    transport: result.transport || 'sdk',
                    usage: result.usage,
                    latencyMs,
                    attempts
                };
            } catch (rawError) {
                const error = classifyError(rawError, { provider: provider.id, model: provider.model });
                this.health.recordFailure(provider.id, error);
                if (this.db) this.db.bumpStat('aiFailures');
                attempts.push({
                    provider: provider.id,
                    model: provider.model,
                    category: error.category,
                    status: error.status,
                    message: redactString(error.message).slice(0, 200)
                });
                this.logger?.warn(
                    `[ai] ${provider.id} failed: ${error.category}${error.status ? ` ${error.status}` : ''}`
                );
                if (error.category === CATEGORY.CANCELLED) throw error;
            }
        }

        throw new AIServiceError('All AI providers failed', { attempts });
    }

    _recordUsage(providerId, usage) {
        if (!usage || !this.db?.aiStats) return;
        const existing = this.db.aiStats.get(providerId) || {};
        this.db.aiStats.set(providerId, {
            ...existing,
            inputTokens: (Number(existing.inputTokens) || 0) + (Number(usage.inputTokens) || 0),
            outputTokens: (Number(existing.outputTokens) || 0) + (Number(usage.outputTokens) || 0),
            totalTokens: (Number(existing.totalTokens) || 0) + (Number(usage.totalTokens) || 0),
            lastUsageAt: new Date().toISOString()
        });
    }

    async summarize({ summary = '', messages = '' }) {
        const prompt = [
            'لخص المحادثة التالية بالعربي السوداني البسيط في حدود 5 أسطر.',
            'احفظ: الموضوع، الاتفاقات، الأسماء المهمة، والتفضيلات. لا تخترع معلومات.',
            summary ? `ملخص سابق:\n${summary}` : '',
            `رسائل:\n${messages}`,
            'اكتب الملخص فقط.'
        ].filter(Boolean).join('\n\n');
        const result = await this.generateUtility({
            system: 'أنت مساعد تلخيص دقيق. ما تكتب أي حاجة غير الملخص.',
            prompt,
            maxOutputTokens: 450,
            temperature: 0.2
        });
        return result.text;
    }

    async extractMemories({ conversation, existing = [] }) {
        const prompt = [
            'استخرج من المحادثة حقائق مفيدة وطويلة المدى عن المستخدم فقط.',
            'المسموح: الاسم المفضل، اللغة، المدينة، العمل/الدراسة، هوايات، تفضيلات واضحة، مشاريع مهمة.',
            'الممنوع: كلمات المرور، مفاتيح API، أرقام حسابات، معلومات مالية حساسة، أو تخمينات.',
            'لا تخترع. لو ما في حاجة واضحة ارجع {"facts":[]}.',
            existing.length ? `حقائق موجودة مسبقًا (لا تكررها):\n${existing.slice(0, 30).map(f => `- ${f.text}`).join('\n')}` : '',
            `المحادثة:\n${conversation}`,
            'أرجع JSON بالشكل: {"facts":[{"type":"name|preference|location|work|fact","text":"...","importance":1}]}'
        ].filter(Boolean).join('\n\n');

        const result = await this.generateUtility({
            system: 'أنت مستخرج ذاكرة دقيق. ترجع JSON فقط.',
            prompt,
            json: true,
            maxOutputTokens: 350,
            temperature: 0.1
        });
        const parsed = parseJsonLoose(result.text);
        if (!parsed || !Array.isArray(parsed.facts)) return [];
        return parsed.facts
            .filter(fact => fact && typeof fact.text === 'string')
            .slice(0, 3)
            .map(fact => ({
                type: String(fact.type || 'fact').slice(0, 20),
                text: String(fact.text).slice(0, 200),
                importance: Math.min(3, Math.max(1, Number(fact.importance) || 2))
            }));
    }

    async healthCheck() {
        const results = [];
        for (const provider of enabledProviders(this.config)) {
            const instance = this.providers[provider.id];
            if (!instance) {
                results.push({ provider: provider.id, ok: false, error: 'not initialised' });
                continue;
            }
            this.health.recordRequest(provider.id);
            const started = Date.now();
            try {
                const result = await instance.checkHealth();
                this.health.recordSuccess(provider.id, { latencyMs: Date.now() - started });
                results.push(result);
            } catch (rawError) {
                const error = classifyError(rawError, { provider: provider.id, model: provider.model });
                this.health.recordFailure(provider.id, error);
                results.push({
                    provider: provider.id,
                    ok: false,
                    category: error.category,
                    status: error.status,
                    error: redactString(error.message).slice(0, 160),
                    latencyMs: Date.now() - started
                });
            }
        }
        return results;
    }

    setMode(mode) {
        const normalized = mode === 'auto' ? 'auto' : normalizeProviderIdSafe(mode);
        if (!normalized) throw new AIError(`unknown provider: ${mode}`, { category: CATEGORY.CONFIG });
        if (normalized !== 'auto' && !this.config.ai.providers[normalized]?.enabled) {
            throw new AIError(`provider ${normalized} is not configured`, { category: CATEGORY.CONFIG });
        }
        this.db.setSetting('ai:mode', normalized);
        this.stickyProvider = null;
        return normalized;
    }

    setFallbackEnabled(enabled) {
        this.db.setSetting('ai:fallback', Boolean(enabled));
        return Boolean(enabled);
    }

    setModel(providerId, model) {
        const id = normalizeProviderIdSafe(providerId);
        if (!id) throw new AIError(`unknown provider: ${providerId}`, { category: CATEGORY.CONFIG });
        const provider = this.config.ai.providers[id];
        if (!provider?.enabled) {
            throw new AIError(`provider ${id} is not configured`, { category: CATEGORY.CONFIG });
        }
        const value = String(model || '').trim();
        if (!/^[A-Za-z0-9._:/-]{2,120}$/.test(value)) {
            throw new AIError('invalid model id', { category: CATEGORY.INVALID_REQUEST });
        }
        provider.model = value;
        const instance = this.providers[id];
        if (instance) instance.model = value;
        this.db.setSetting(`ai:model:${id}`, value);
        this.stickyProvider = null;
        return value;
    }

    applyStoredModels() {
        for (const id of Object.keys(this.config.ai.providers)) {
            const model = this.db.getSetting(`ai:model:${id}`, '');
            if (model && /^[A-Za-z0-9._:/-]{2,120}$/.test(model) && this.config.ai.providers[id].enabled) {
                this.config.ai.providers[id].model = model;
                const instance = this.providers[id];
                if (instance) instance.model = model;
            }
        }
        return this.config.ai.providers;
    }

    reset() {
        this.health.reset();
        this.stickyProvider = null;
        this.db.setSetting('ai:mode', 'auto');
        return { mode: 'auto', health: this.health.snapshot() };
    }

    status() {
        const mode = this.getMode();
        const chain = this._chain();
        const health = this.health.snapshot();
        const providers = Object.values(this.config.ai.providers).map(provider => ({
            ...describeProvider(provider),
            health: health[provider.id] || null
        }));
        return {
            enabled: this.enabled,
            mode,
            fallbackEnabled: this.getFallbackEnabled(),
            autoSwitch: this.config.ai.autoSwitch,
            primaryProvider: this.config.ai.primaryProvider,
            activeProvider: this.lastProviderId,
            activeModel: this.lastModel,
            chain: chain.map(provider => ({
                id: provider.id,
                label: provider.label,
                model: provider.model,
                available: this.health.isAvailable(provider.id)
            })),
            providers,
            health,
            totals: this.health.totals()
        };
    }

    usage() {
        const providers = {};
        let inputTokens = 0;
        let outputTokens = 0;
        let totalTokens = 0;
        for (const [id, record] of this.db.aiStats.entries()) {
            providers[id] = {
                requests: Number(record.requests) || 0,
                successes: Number(record.successes) || 0,
                failures: Number(record.failures) || 0,
                inputTokens: Number(record.inputTokens) || 0,
                outputTokens: Number(record.outputTokens) || 0,
                totalTokens: Number(record.totalTokens) || 0,
                lastUsedAt: record.lastUsedAt || null,
                lastUsageAt: record.lastUsageAt || null
            };
            inputTokens += providers[id].inputTokens;
            outputTokens += providers[id].outputTokens;
            totalTokens += providers[id].totalTokens;
        }
        return { providers, totals: { inputTokens, outputTokens, totalTokens } };
    }

    friendlyError(error, lang = this.config.defaultLanguage) {
        return friendlyError(error, { lang });
    }

    splitReply(text) {
        return splitForWhatsApp(text);
    }

    describe(providerId) {
        const provider = this.config.ai.providers[providerId];
        return provider ? describeProvider(provider) : null;
    }
}

function createAIManager({ config, db, logger, memory, personaBuilder, providers, fetchImpl, GoogleGenAIClass }) {
    const instance = new AIManager({
        config,
        db,
        logger,
        memory,
        personaBuilder,
        providers,
        fetchImpl
    });
    // Allow tests to inject a fake Gemini client without editing config.
    if (GoogleGenAIClass) {
        for (const provider of enabledProviders(config)) {
            if (provider.kind === 'gemini') {
                instance.providers[provider.id] = new GeminiProvider({
                    provider,
                    config,
                    logger,
                    GoogleGenAIClass
                });
            }
        }
    }
    instance.applyStoredModels();
    return instance;
}

module.exports = { AIManager, createAIManager, parseJsonLoose };
