'use strict';

const { CATEGORY, classifyError } = require('./errors');

const LONG_COOLDOWNS = {
    [CATEGORY.AUTH]: 30 * 60 * 1000,
    [CATEGORY.PERMISSION]: 30 * 60 * 1000,
    [CATEGORY.NOT_FOUND]: 60 * 60 * 1000,
    [CATEGORY.QUOTA]: 30 * 60 * 1000,
    [CATEGORY.INVALID_REQUEST]: 5 * 60 * 1000,
    [CATEGORY.CONTEXT_LENGTH]: 2 * 60 * 1000
};

class ProviderHealth {
    constructor({ config, db, logger, now = () => Date.now() }) {
        this.config = config;
        this.db = db;
        this.logger = logger;
        this.now = now;
        this.states = new Map();
        for (const provider of Object.values(config.ai.providers)) {
            const saved = db?.aiStats?.get(provider.id) || {};
            this.states.set(provider.id, {
                id: provider.id,
                enabled: provider.enabled,
                status: provider.enabled ? 'unknown' : 'disabled',
                cooldownUntil: 0,
                consecutiveFailures: 0,
                requests: Number(saved.requests) || 0,
                successes: Number(saved.successes) || 0,
                failures: Number(saved.failures) || 0,
                totalLatencyMs: Number(saved.totalLatencyMs) || 0,
                lastUsedAt: saved.lastUsedAt || null,
                lastSuccessAt: saved.lastSuccessAt || null,
                lastErrorAt: saved.lastErrorAt || null,
                lastErrorCategory: saved.lastErrorCategory || null,
                lastErrorMessage: saved.lastErrorMessage || '',
                lastErrorStatus: saved.lastErrorStatus || 0
            });
        }
    }

    _state(id) {
        if (!this.states.has(id)) {
            this.states.set(id, {
                id,
                enabled: false,
                status: 'disabled',
                cooldownUntil: 0,
                consecutiveFailures: 0,
                requests: 0,
                successes: 0,
                failures: 0,
                totalLatencyMs: 0,
                lastUsedAt: null,
                lastSuccessAt: null,
                lastErrorAt: null,
                lastErrorCategory: null,
                lastErrorMessage: '',
                lastErrorStatus: 0
            });
        }
        return this.states.get(id);
    }

    _persist(state) {
        if (!this.db?.aiStats) return;
        const existing = this.db.aiStats.get(state.id) || {};
        this.db.aiStats.set(state.id, {
            ...existing,
            providerId: state.id,
            requests: state.requests,
            successes: state.successes,
            failures: state.failures,
            totalLatencyMs: state.totalLatencyMs,
            consecutiveFailures: state.consecutiveFailures,
            lastUsedAt: state.lastUsedAt,
            lastSuccessAt: state.lastSuccessAt,
            lastErrorAt: state.lastErrorAt,
            lastErrorCategory: state.lastErrorCategory,
            lastErrorMessage: state.lastErrorMessage,
            lastErrorStatus: state.lastErrorStatus,
            cooldownUntil: state.cooldownUntil
        });
    }

    recordRequest(id) {
        const state = this._state(id);
        state.requests += 1;
        state.lastUsedAt = new Date(this.now()).toISOString();
        this._persist(state);
    }

    recordSuccess(id, { latencyMs = 0 } = {}) {
        const state = this._state(id);
        state.successes += 1;
        state.consecutiveFailures = 0;
        state.cooldownUntil = 0;
        state.status = 'healthy';
        state.totalLatencyMs += Math.max(0, Number(latencyMs) || 0);
        state.lastSuccessAt = new Date(this.now()).toISOString();
        this._persist(state);
        return state;
    }

    cooldownFor(state, error) {
        const category = error.category;
        const fixed = LONG_COOLDOWNS[category];
        if (fixed) return fixed;

        const base = this.config.ai.cooldownBaseMs;
        const max = this.config.ai.cooldownMaxMs;
        const exponent = Math.max(0, state.consecutiveFailures - 1);
        const computed = Math.min(max, base * Math.pow(2, exponent));
        if (category === CATEGORY.RATE_LIMIT && error.retryAfterMs > 0) {
            return Math.min(max, Math.max(computed, error.retryAfterMs));
        }
        return computed;
    }

    recordFailure(id, rawError) {
        const state = this._state(id);
        const error = classifyError(rawError, { provider: id });
        state.failures += 1;
        state.consecutiveFailures += 1;
        state.lastUsedAt = new Date(this.now()).toISOString();
        state.lastErrorAt = new Date(this.now()).toISOString();
        state.lastErrorCategory = error.category;
        state.lastErrorMessage = String(error.message || '').slice(0, 300);
        state.lastErrorStatus = error.status || 0;
        state.cooldownUntil = this.now() + this.cooldownFor(state, error);
        state.status = 'cooldown';
        this._persist(state);
        if (this.logger) {
            this.logger.warn(
                `[ai] ${id} failed (${error.category}${error.status ? ` ${error.status}` : ''}); ` +
                `cooling down ${Math.round((state.cooldownUntil - this.now()) / 1000)}s`
            );
        }
        return state;
    }

    isAvailable(id) {
        const state = this._state(id);
        if (!state.enabled) return false;
        return state.cooldownUntil <= this.now();
    }

    cooldownRemaining(id) {
        const state = this._state(id);
        return Math.max(0, state.cooldownUntil - this.now());
    }

    statusOf(id) {
        const state = this._state(id);
        if (!state.enabled) return 'disabled';
        if (state.cooldownUntil > this.now()) return 'cooldown';
        return state.status;
    }

    reset(id = null) {
        if (id) {
            const state = this._state(id);
            state.cooldownUntil = 0;
            state.consecutiveFailures = 0;
            state.status = state.enabled ? 'unknown' : 'disabled';
            state.lastErrorCategory = null;
            state.lastErrorMessage = '';
            this._persist(state);
            return [state];
        }
        for (const state of this.states.values()) {
            state.cooldownUntil = 0;
            state.consecutiveFailures = 0;
            state.status = state.enabled ? 'unknown' : 'disabled';
            state.lastErrorCategory = null;
            state.lastErrorMessage = '';
            this._persist(state);
        }
        return [...this.states.values()];
    }

    snapshot() {
        const out = {};
        for (const [id, state] of this.states.entries()) {
            const averageLatency = state.successes > 0 ? Math.round(state.totalLatencyMs / state.successes) : 0;
            out[id] = {
                status: this.statusOf(id),
                available: this.isAvailable(id),
                cooldownRemainingMs: this.cooldownRemaining(id),
                consecutiveFailures: state.consecutiveFailures,
                requests: state.requests,
                successes: state.successes,
                failures: state.failures,
                averageLatencyMs: averageLatency,
                lastUsedAt: state.lastUsedAt,
                lastSuccessAt: state.lastSuccessAt,
                lastErrorAt: state.lastErrorAt,
                lastErrorCategory: state.lastErrorCategory,
                lastErrorStatus: state.lastErrorStatus,
                lastErrorMessage: state.lastErrorMessage
            };
        }
        return out;
    }

    earliestRetryAt() {
        const now = this.now();
        const enabled = [...this.states.values()].filter(state => state.enabled);
        if (!enabled.length) return null;
        const times = enabled.map(state => state.cooldownUntil > now ? state.cooldownUntil : now);
        return Math.min(...times);
    }

    totals() {
        let requests = 0;
        let successes = 0;
        let failures = 0;
        for (const state of this.states.values()) {
            requests += state.requests;
            successes += state.successes;
            failures += state.failures;
        }
        return { requests, successes, failures };
    }
}

module.exports = { ProviderHealth };
