'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RetryManager } = require('../src/ai/retryManager');
const { AIError, CATEGORY } = require('../src/ai/errors');

test('transient failures are retried with backoff', async () => {
    const sleeps = [];
    const manager = new RetryManager({
        maxRetries: 2,
        baseDelayMs: 100,
        sleep: async ms => { sleeps.push(ms); },
        random: () => 0.5
    });
    let attempts = 0;
    const result = await manager.execute(async () => {
        attempts += 1;
        if (attempts < 3) throw new AIError('busy', { category: CATEGORY.SERVER, status: 503 });
        return 'ok';
    });
    assert.equal(result, 'ok');
    assert.equal(attempts, 3);
    assert.equal(sleeps.length, 2);
    assert.ok(sleeps[1] > sleeps[0]);
});

test('auth errors are not retried', async () => {
    const manager = new RetryManager({ maxRetries: 5, sleep: async () => {}, random: () => 0.5 });
    let attempts = 0;
    await assert.rejects(() => manager.execute(async () => {
        attempts += 1;
        throw new AIError('bad key', { category: CATEGORY.AUTH, status: 401 });
    }), error => error.category === CATEGORY.AUTH);
    assert.equal(attempts, 1);
});

test('retry-after is respected within the delay cap', async () => {
    const sleeps = [];
    const manager = new RetryManager({
        maxRetries: 1,
        baseDelayMs: 10,
        maxDelayMs: 5000,
        sleep: async ms => { sleeps.push(ms); },
        random: () => 0.5
    });
    await assert.rejects(() => manager.execute(async () => {
        throw new AIError('slow down', { category: CATEGORY.RATE_LIMIT, status: 429, retryAfterMs: 2000 });
    }));
    assert.equal(sleeps.length, 1);
    assert.equal(sleeps[0], 2000);
});

test('after retries are exhausted the last error is thrown', async () => {
    const manager = new RetryManager({ maxRetries: 1, sleep: async () => {}, random: () => 0 });
    let attempts = 0;
    await assert.rejects(() => manager.execute(async () => {
        attempts += 1;
        throw new AIError('down', { category: CATEGORY.NETWORK });
    }));
    assert.equal(attempts, 2);
});
