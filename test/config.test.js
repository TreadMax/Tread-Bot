'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildConfig } = require('../src/config');
const { tempRoot, cleanup } = require('./helpers');

test('config enables both AgentRouter providers when the key is present', () => {
    const root = tempRoot();
    const config = buildConfig({
        NODE_ENV: 'test',
        AGENTROUTER_API_KEY: 'test-key',
        DATA_DIR: `${root}/data`,
        BACKUP_DIR: `${root}/backups`,
        LOG_DIR: `${root}/logs`,
        OWNER_ID: '249111111111'
    });
    assert.equal(config.ai.enabled, true);
    assert.equal(config.ai.providers.gpt.enabled, true);
    assert.equal(config.ai.providers.deepseek.enabled, true);
    assert.equal(config.ai.providers.gemini.enabled, false);
    assert.equal(config.ai.providers.gpt.model, 'gpt-6.2-sol');
    assert.equal(config.ai.providers.deepseek.model, 'deepseek-v4.1-flash');
    assert.equal(config.ai.primaryProvider, 'gpt');
    cleanup(root);
});

test('config runs with only Gemini', () => {
    const root = tempRoot();
    const config = buildConfig({
        NODE_ENV: 'test',
        GEMINI_API_KEY: 'gemini-key',
        DATA_DIR: `${root}/data`,
        BACKUP_DIR: `${root}/backups`,
        LOG_DIR: `${root}/logs`,
        OWNER_ID: '249111111111'
    });
    assert.equal(config.ai.enabled, true);
    assert.equal(config.ai.providers.gemini.enabled, true);
    assert.equal(config.ai.providers.gpt.enabled, false);
    cleanup(root);
});

test('config does not crash when no AI provider is configured', () => {
    const root = tempRoot();
    const config = buildConfig({
        NODE_ENV: 'test',
        DATA_DIR: `${root}/data`,
        BACKUP_DIR: `${root}/backups`,
        LOG_DIR: `${root}/logs`
    });
    assert.equal(config.ai.enabled, false);
    assert.ok(config.warnings.some(warning => warning.includes('No AI provider')));
    cleanup(root);
});

test('invalid AgentRouter base URL falls back safely', () => {
    const root = tempRoot();
    const config = buildConfig({
        NODE_ENV: 'test',
        AGENTROUTER_API_KEY: 'k',
        AGENTROUTER_BASE_URL: 'not a url',
        DATA_DIR: `${root}/data`,
        BACKUP_DIR: `${root}/backups`,
        LOG_DIR: `${root}/logs`
    });
    assert.equal(config.ai.providers.gpt.baseUrl, 'https://agentrouter.org/v1');
    assert.ok(config.warnings.some(warning => warning.includes('AGENTROUTER_BASE_URL')));
    cleanup(root);
});

test('owner ids and transports are parsed', () => {
    const root = tempRoot();
    const config = buildConfig({
        NODE_ENV: 'test',
        GEMINI_API_KEY: 'g',
        AGENTROUTER_API_KEY: 'a',
        OWNER_ID: '249111111111, 249222222222',
        AGENTROUTER_GPT_TRANSPORT: 'chat',
        AGENTROUTER_DEEPSEEK_TRANSPORT: 'anthropic',
        DATA_DIR: `${root}/data`,
        BACKUP_DIR: `${root}/backups`,
        LOG_DIR: `${root}/logs`
    });
    assert.deepEqual(config.ownerIds, ['249111111111', '249222222222']);
    assert.equal(config.ai.providers.gpt.transport, 'chat');
    assert.equal(config.ai.providers.deepseek.transport, 'anthropic');
    cleanup(root);
});
