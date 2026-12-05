'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate } = require('../src/utils/math');
const { parseDuration, formatDuration, zonedClockToDate } = require('../src/utils/time');
const { splitMessage, normalizeForMatch, formatBytes } = require('../src/utils/text');
const { splitForWhatsApp, friendlyError } = require('../src/ai/responseFormatter');
const { AIError, CATEGORY } = require('../src/ai/errors');

test('calculator handles precedence, parentheses and functions without eval', () => {
    assert.equal(calculate('2+2*3'), 8);
    assert.equal(calculate('(2+2)*3'), 12);
    assert.equal(calculate('2^3^2'), 512);
    assert.equal(calculate('sqrt(81)+abs(-4)'), 13);
    assert.equal(calculate('10%3'), 1);
    assert.throws(() => calculate('process.exit()'));
    assert.throws(() => calculate('1/0'));
});

test('Arabic and English durations parse', () => {
    assert.equal(parseDuration('10m'), 600000);
    assert.equal(parseDuration('1h30m'), 5400000);
    assert.equal(parseDuration('٢ دقائق'), 120000);
    assert.equal(parseDuration('2 days'), 172800000);
    assert.equal(parseDuration('nonsense'), null);
    assert.match(formatDuration(3661000, 'ar'), /ساعة/);
});

test('wall-clock times respect a time zone', () => {
    const now = new Date('2026-12-06T10:00:00Z');
    const result = zonedClockToDate('21:30', 'Africa/Khartoum', now);
    assert.ok(result instanceof Date);
    assert.equal(result.getTime() > now.getTime(), true);
});

test('normalisation is Arabic-friendly', () => {
    assert.equal(normalizeForMatch('إسمي أحمد'), 'اسمي احمد');
});

test('long messages are split without losing text', () => {
    const text = Array.from({ length: 20 }, (_, index) => `Line ${index} ` + 'x'.repeat(100)).join('\n\n');
    const chunks = splitMessage(text, 500);
    assert.ok(chunks.length > 1);
    assert.equal(chunks.join('\n').replace(/\s+/g, ' ').trim(), text.replace(/\s+/g, ' ').trim());
});

test('response formatter caps chunk count and provides friendly errors', () => {
    const chunks = splitForWhatsApp('a'.repeat(30000), { limit: 1000, maxChunks: 2 });
    assert.equal(chunks.length, 2);
    assert.ok(chunks[1].includes('طويل'));
    const message = friendlyError(new AIError('x', { category: CATEGORY.QUOTA }));
    assert.match(message, /رصيد|كوota|quota/i);
});

test('formatBytes is readable', () => {
    assert.match(formatBytes(1024), /KB/);
    assert.match(formatBytes(5 * 1024 * 1024), /MB/);
});
