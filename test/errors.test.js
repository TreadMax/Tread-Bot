'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    classifyStatus,
    classifyError,
    CATEGORY,
    isRetryable,
    friendlyMessage
} = require('../src/ai/errors');

test('HTTP status classification distinguishes fatal and transient errors', () => {
    assert.equal(classifyStatus(401), CATEGORY.AUTH);
    assert.equal(classifyStatus(403), CATEGORY.PERMISSION);
    assert.equal(classifyStatus(404), CATEGORY.NOT_FOUND);
    assert.equal(classifyStatus(408), CATEGORY.TIMEOUT);
    assert.equal(classifyStatus(429, 'rate limit'), CATEGORY.RATE_LIMIT);
    assert.equal(classifyStatus(429, 'insufficient_quota'), CATEGORY.QUOTA);
    assert.equal(classifyStatus(500), CATEGORY.SERVER);
    assert.equal(classifyStatus(503), CATEGORY.SERVER);
    assert.equal(classifyStatus(400, 'maximum context length exceeded'), CATEGORY.CONTEXT_LENGTH);
    assert.equal(classifyStatus(400, 'bad image'), CATEGORY.INVALID_REQUEST);
});

test('error categories control retryability', () => {
    assert.equal(isRetryable(CATEGORY.TIMEOUT), true);
    assert.equal(isRetryable(CATEGORY.RATE_LIMIT), true);
    assert.equal(isRetryable(CATEGORY.SERVER), true);
    assert.equal(isRetryable(CATEGORY.NETWORK), true);
    assert.equal(isRetryable(CATEGORY.AUTH), false);
    assert.equal(isRetryable(CATEGORY.NOT_FOUND), false);
    assert.equal(isRetryable(CATEGORY.QUOTA), false);
    assert.equal(isRetryable(CATEGORY.INVALID_REQUEST), false);
});

test('network and abort errors become AIError categories', () => {
    const network = classifyError(Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' }), { provider: 'gpt' });
    assert.equal(network.category, CATEGORY.NETWORK);
    assert.equal(network.provider, 'gpt');

    const aborted = classifyError(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    assert.equal(aborted.category, CATEGORY.TIMEOUT);
});

test('authentication hints in message are recognised', () => {
    const error = classifyError(new Error('invalid api key provided'), { provider: 'gemini' });
    assert.equal(error.category, CATEGORY.AUTH);
});

test('friendly messages exist in Arabic and English', () => {
    assert.ok(friendlyMessage(CATEGORY.QUOTA, 'ar').length > 10);
    assert.ok(friendlyMessage(CATEGORY.NO_PROVIDER, 'en').length > 10);
});
