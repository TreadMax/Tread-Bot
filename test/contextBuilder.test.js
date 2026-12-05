'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRequest } = require('../src/ai/contextBuilder');
const { makeConfig } = require('./helpers');

const config = () => makeConfig({ AI_CONTEXT_MAX_CHARS: '4000' });

test('the current message is not duplicated from history', () => {
    const request = buildRequest({
        persona: 'PERSONA',
        memoryContext: {
            history: [
                { role: 'user', text: 'hello' },
                { role: 'assistant', text: 'hi' },
                { role: 'user', text: 'how are you?' }
            ],
            summary: '',
            facts: [],
            groupFacts: []
        },
        current: { text: 'how are you?' },
        runtime: { isGroup: false, senderName: 'A', ownerVerified: false, intent: { type: 'question' } },
        config: config()
    });
    const userMessages = request.messages.filter(message => message.role === 'user' && message.text === 'how are you?');
    assert.equal(userMessages.length, 1);
    assert.equal(request.meta.historyMessages, 2);
});

test('group mode prefixes speakers and never injects private facts', () => {
    const request = buildRequest({
        persona: 'PERSONA',
        memoryContext: {
            history: [{ role: 'user', text: 'hello', senderName: 'Ali' }],
            summary: '',
            facts: [{ type: 'name', text: 'PRIVATE FACT' }],
            groupFacts: [{ type: 'rule', text: 'GROUP FACT' }]
        },
        current: { text: 'hi' },
        runtime: { isGroup: true, groupName: 'Test', senderName: 'Ali', ownerVerified: false, intent: {} },
        config: config()
    });
    const historyText = request.messages.map(message => message.text).join('\n');
    assert.match(historyText, /\[Ali\]: hello/);
    assert.match(request.system, /GROUP FACT/);
    assert.doesNotMatch(request.system, /PRIVATE FACT/);
});

test('private context includes private facts', () => {
    const request = buildRequest({
        persona: 'PERSONA',
        memoryContext: {
            history: [],
            summary: 'previous summary',
            facts: [{ type: 'name', text: 'PRIVATE FACT' }],
            groupFacts: []
        },
        current: { text: 'hello' },
        runtime: { isGroup: false, senderName: 'A', ownerVerified: true, intent: {} },
        config: config()
    });
    assert.match(request.system, /PRIVATE FACT/);
    assert.match(request.system, /previous summary/);
    assert.match(request.system, /المالك الموثّق/);
});

test('history is trimmed to the character budget', () => {
    const history = Array.from({ length: 30 }, (_, index) => ({
        role: index % 2 === 0 ? 'user' : 'assistant',
        text: `message ${index} ` + 'x'.repeat(200)
    }));
    const request = buildRequest({
        persona: 'PERSONA',
        memoryContext: { history, summary: '', facts: [], groupFacts: [] },
        current: { text: 'current' },
        runtime: { isGroup: false, senderName: 'A', ownerVerified: false, intent: {} },
        config: makeConfig({ AI_CONTEXT_MAX_CHARS: '2000' })
    });
    assert.ok(request.meta.trimmedMessages > 0);
    assert.ok(request.messages.length < history.length + 1);
    assert.equal(request.messages[request.messages.length - 1].text, 'current');
});

test('attachments are attached only to the current message', () => {
    const request = buildRequest({
        persona: 'PERSONA',
        memoryContext: { history: [{ role: 'user', text: 'old' }], summary: '', facts: [], groupFacts: [] },
        current: {
            text: 'look',
            images: [{ mimeType: 'image/png', data: 'AAAA' }],
            audio: { mimeType: 'audio/ogg', data: 'BBBB' }
        },
        runtime: { isGroup: false, senderName: 'A', ownerVerified: false, intent: {} },
        config: config()
    });
    const current = request.messages[request.messages.length - 1];
    assert.equal(current.images.length, 1);
    assert.equal(current.audio.mimeType, 'audio/ogg');
    assert.equal(request.messages[0].images, undefined);
});
