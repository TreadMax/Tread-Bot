'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AIManager } = require('../src/ai/aiManager');
const { ProviderHealth } = require('../src/ai/providerHealth');
const { RetryManager } = require('../src/ai/retryManager');
const { AIError, AIServiceError, CATEGORY } = require('../src/ai/errors');
const { makeConfig, makeDb, makeMemory, silentLogger, tempRoot, cleanup } = require('./helpers');

function scriptedProvider(id, model, outcomes) {
    const calls = [];
    return {
        calls,
        async complete(payload) {
            calls.push(payload);
            const outcome = outcomes.length > 1 ? outcomes.shift() : outcomes[0];
            if (outcome instanceof Error) throw outcome;
            return {
                text: `reply-${id}`,
                usage: { inputTokens: 10, outputTokens: 3, totalTokens: 13 },
                model,
                provider: id,
                transport: 'test'
            };
        }
    };
}

function buildAi({ root, nowRef, outcomes = {} }) {
    const config = makeConfig({ __root: root, AI_RETRY_COUNT: '0' });
    const db = makeDb(config);
    const memory = makeMemory(config, db);
    const health = new ProviderHealth({ config, db, logger: silentLogger(), now: () => nowRef.value });
    const retry = new RetryManager({ maxRetries: 0, sleep: async () => {} });
    const providers = {
        gpt: scriptedProvider('gpt', 'gpt-6.2-sol', outcomes.gpt || [new AIError('gpt down', { category: CATEGORY.SERVER, status: 503 })]),
        deepseek: scriptedProvider('deepseek', 'deepseek-v4.1-flash', outcomes.deepseek || [new AIError('deepseek down', { category: CATEGORY.NETWORK })]),
        gemini: scriptedProvider('gemini', 'gemini-3.5-flash', outcomes.gemini || [new AIError('gemini down', { category: CATEGORY.SERVER, status: 500 })])
    };
    const ai = new AIManager({
        config,
        db,
        logger: silentLogger(),
        memory,
        providers,
        health,
        retry,
        personaBuilder: () => 'TEST PERSONA'
    });
    return { config, db, memory, health, ai, providers };
}

function request(overrides = {}) {
    return {
        chatId: '249111111111@s.whatsapp.net',
        userId: '249111111111',
        isGroup: false,
        text: 'hello',
        senderName: 'Tester',
        ...overrides
    };
}

test('GPT failure falls over to DeepSeek', async () => {
    const root = tempRoot();
    const nowRef = { value: 1_000_000 };
    const { ai, providers, db } = buildAi({ root, nowRef, outcomes: { deepseek: [] } });
    const result = await ai.generate(request());
    assert.equal(result.provider, 'deepseek');
    assert.equal(result.text, 'reply-deepseek');
    assert.equal(providers.gpt.calls.length, 1);
    assert.equal(providers.deepseek.calls.length, 1);
    assert.equal(providers.gemini.calls.length, 0);
    assert.equal(db.aiStats.get('deepseek').totalTokens, 13);
    db.close();
    cleanup(root);
});

test('all providers failing produces a structured AIServiceError', async () => {
    const root = tempRoot();
    const nowRef = { value: 2_000_000 };
    const { ai, db } = buildAi({ root, nowRef });
    await assert.rejects(() => ai.generate(request()), error => {
        assert.ok(error instanceof AIServiceError);
        assert.equal(error.attempts.length, 3);
        return true;
    });
    db.close();
    cleanup(root);
});

test('auth failure cools a provider down and it is skipped next time', async () => {
    const root = tempRoot();
    const nowRef = { value: 3_000_000 };
    const { ai, providers, db } = buildAi({
        root,
        nowRef,
        outcomes: {
            gpt: [new AIError('bad key', { category: CATEGORY.AUTH, status: 401 })],
            deepseek: [new Error('temporary')],
            gemini: []
        }
    });
    // First call: GPT auth -> DeepSeek gets a retryable network-ish error -> Gemini.
    const first = await ai.generate(request());
    assert.equal(first.provider, 'gemini');
    assert.equal(providers.gpt.calls.length, 1);

    // Second call within cooldown: GPT is skipped entirely.
    const second = await ai.generate(request());
    assert.equal(second.provider, 'gemini');
    assert.equal(providers.gpt.calls.length, 1, 'GPT must not be retried during cooldown');
    db.close();
    cleanup(root);
});

test('a provider is retried after its cooldown expires', async () => {
    const root = tempRoot();
    const nowRef = { value: 4_000_000 };
    let gptCalls = 0;
    const { ai, db } = buildAi({
        root,
        nowRef,
        outcomes: {
            gpt: [new AIError('server', { category: CATEGORY.SERVER, status: 503 })],
            deepseek: []
        }
    });
    // Make GPT succeed after the first failure.
    const gptProvider = ai.providers.gpt;
    const originalComplete = gptProvider.complete.bind(gptProvider);
    gptProvider.complete = async (payload) => {
        gptCalls += 1;
        if (gptCalls === 1) return originalComplete(payload);
        return { text: 'gpt recovered', usage: null, model: 'gpt-6.2-sol', provider: 'gpt', transport: 'test' };
    };

    const first = await ai.generate(request());
    assert.notEqual(first.provider, 'gpt');
    nowRef.value += 31 * 60 * 1000; // beyond the base cooldown
    const second = await ai.generate(request());
    assert.equal(second.provider, 'gpt');
    assert.equal(second.text, 'gpt recovered');
    db.close();
    cleanup(root);
});

test('manual mode keeps fallback and honours explicit fallback off', async () => {
    const root = tempRoot();
    const nowRef = { value: 5_000_000 };
    const { ai, providers, db } = buildAi({
        root,
        nowRef,
        outcomes: {
            gemini: [new AIError('gemini down', { category: CATEGORY.SERVER, status: 503 })],
            deepseek: []
        }
    });

    ai.setMode('gemini');
    const result = await ai.generate(request());
    assert.equal(result.provider, 'deepseek', 'manual Gemini should still fall back when it fails');

    ai.setFallbackEnabled(false);
    await assert.rejects(() => ai.generate(request()), error => error instanceof AIServiceError);
    const deepseekCallsBefore = providers.deepseek.calls.length;
    await assert.rejects(() => ai.generate(request()));
    assert.equal(providers.deepseek.calls.length, deepseekCallsBefore, 'fallback off must not call other providers');
    db.close();
    cleanup(root);
});

test('audio requests only go to audio-capable providers', async () => {
    const root = tempRoot();
    const nowRef = { value: 6_000_000 };
    const { ai, providers, db } = buildAi({ root, nowRef, outcomes: { gemini: [] } });
    const result = await ai.generate(request({ audio: { mimeType: 'audio/ogg', data: 'AAAA' } }));
    assert.equal(result.provider, 'gemini');
    assert.equal(providers.gpt.calls.length, 0);
    assert.equal(providers.deepseek.calls.length, 0);
    db.close();
    cleanup(root);
});

test('ai.reset clears cooldowns and returns to auto', async () => {
    const root = tempRoot();
    const nowRef = { value: 7_000_000 };
    const { ai, providers, db } = buildAi({
        root,
        nowRef,
        outcomes: {
            gpt: [new AIError('bad key', { category: CATEGORY.AUTH, status: 401 })],
            deepseek: [new AIError('bad key', { category: CATEGORY.AUTH, status: 401 })],
            gemini: [new AIError('bad key', { category: CATEGORY.AUTH, status: 401 })]
        }
    });
    await assert.rejects(() => ai.generate(request()));
    assert.equal(ai.getMode(), 'auto');
    ai.setMode('gpt');
    ai.reset();
    assert.equal(ai.getMode(), 'auto');
    assert.equal(ai.health.isAvailable('gpt'), true);
    assert.equal(providers.gpt.calls.length, 1);
    db.close();
    cleanup(root);
});
