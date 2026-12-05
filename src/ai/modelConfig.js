'use strict';

const { normalizeProviderId, PROVIDER_IDS } = require('../config');
const { AIError, CATEGORY } = require('./errors');

function enabledProviders(config) {
    return PROVIDER_IDS
        .map(id => config.ai.providers[id])
        .filter(provider => provider && provider.enabled);
}

function supports(provider, needs = {}) {
    const capabilities = provider.capabilities || {};
    if (needs.vision && !capabilities.vision) return false;
    if (needs.audio && !capabilities.audio) return false;
    if (needs.pdf && !capabilities.pdf) return false;
    if (needs.text === false && !capabilities.text) return false;
    return true;
}

/**
 * Build the ordered provider chain for a request.
 *
 * auto: configured priority (GPT -> DeepSeek -> Gemini), optionally pinned
 *       first when autoSwitch is off and a sticky fallback succeeded.
 * manual: selected provider first, then the rest only when fallback is on.
 */
function buildChain(config, { mode = 'auto', fallbackEnabled = true, needs = {}, stickyProvider = null } = {}) {
    const providers = enabledProviders(config);
    const eligible = providers.filter(provider => supports(provider, needs));
    const byPriority = [...eligible].sort((a, b) => a.priority - b.priority);

    if (mode === 'auto') {
        if (stickyProvider && !config.ai.autoSwitch) {
            const sticky = byPriority.find(provider => provider.id === stickyProvider);
            if (sticky) return [sticky, ...byPriority.filter(provider => provider.id !== sticky.id)];
        }
        return byPriority;
    }

    const selectedId = normalizeProviderId(mode);
    const selected = eligible.find(provider => provider.id === selectedId);
    if (!selected) {
        return fallbackEnabled ? byPriority : [];
    }
    if (!fallbackEnabled) return [selected];
    return [selected, ...byPriority.filter(provider => provider.id !== selected.id)];
}

function transportUrl(provider) {
    if (!provider || provider.kind !== 'agentrouter') return '';
    const base = String(provider.baseUrl || '').replace(/\/+$/, '');
    if (provider.transport === 'chat') return `${base}/chat/completions`;
    if (provider.transport === 'responses') return `${base}/responses`;
    if (provider.transport === 'anthropic') {
        return /\/v1$/i.test(base) ? `${base}/messages` : `${base}/v1/messages`;
    }
    return `${base}/chat/completions`;
}

function maskKey(key) {
    const value = String(key || '');
    if (!value) return 'missing';
    if (value.length <= 8) return '***';
    return `${value.slice(0, 3)}***${value.slice(-3)}`;
}

function normalizeProviderIdSafe(value) {
    return normalizeProviderId(value);
}

function describeProvider(provider) {
    return {
        id: provider.id,
        label: provider.label,
        kind: provider.kind,
        model: provider.model,
        transport: provider.transport,
        baseUrl: provider.baseUrl,
        key: maskKey(provider.apiKey),
        enabled: provider.enabled,
        capabilities: provider.capabilities
    };
}

function requireProvider(config, id) {
    const normalized = normalizeProviderId(id);
    const provider = normalized ? config.ai.providers[normalized] : null;
    if (!provider || !provider.enabled) {
        throw new AIError(`provider ${id} is not configured`, {
            category: CATEGORY.CONFIG,
            provider: normalized || String(id)
        });
    }
    return provider;
}

function needsFromAttachments({ images = [], audio = null, pdf = null } = {}) {
    return {
        vision: Array.isArray(images) && images.length > 0,
        audio: Boolean(audio),
        pdf: Boolean(pdf)
    };
}

module.exports = {
    enabledProviders,
    supports,
    buildChain,
    transportUrl,
    maskKey,
    normalizeProviderIdSafe,
    describeProvider,
    requireProvider,
    needsFromAttachments
};
