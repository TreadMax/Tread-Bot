'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildConfig } = require('../src/config');
const { createDatabase } = require('../src/database');
const { createMemoryManager } = require('../src/memory/memoryManager');

function silentLogger() {
    return {
        debug() {},
        info() {},
        warn() {},
        error() {},
        child() { return this; }
    };
}

function tempRoot(prefix = 'tread-test-') {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeConfig(overrides = {}) {
    const root = overrides.__root || tempRoot();
    delete overrides.__root;
    const env = {
        NODE_ENV: 'test',
        DATA_DIR: path.join(root, 'data'),
        BACKUP_DIR: path.join(root, 'backups'),
        LOG_DIR: path.join(root, 'logs'),
        DOWNLOADS_DIR: path.join(root, 'downloads'),
        GEMINI_API_KEY: 'test-gemini-key',
        AGENTROUTER_API_KEY: 'test-agentrouter-key',
        OWNER_ID: '249111111111',
        AI_RETRY_COUNT: '0',
        MEMORY_AI_EXTRACTION: 'false',
        MEMORY_EXTRACTION_ENABLED: 'false',
        LOG_LEVEL: 'error',
        ...overrides
    };
    const config = buildConfig(env);
    config.__root = root;
    return config;
}

function makeDb(config) {
    return createDatabase({
        dataDir: config.storage.dataDir,
        backupDir: config.storage.backupDir,
        logger: silentLogger(),
        botVersion: config.version,
        debounceMs: 0,
        backupKeep: 3,
        auditKeep: 500
    });
}

function makeMemory(config, db, now) {
    return createMemoryManager({ db, config, logger: silentLogger(), now });
}

function makeMessage(overrides = {}) {
    const replies = [];
    const sends = [];
    const reactions = [];
    const edits = [];
    const message = {
        raw: { key: { id: overrides.id || `msg-${Math.random()}` } },
        rawKey: { id: overrides.id || `msg-${Math.random()}` },
        id: overrides.id || `msg-${Math.random()}`,
        from: '249111111111@s.whatsapp.net',
        isGroup: false,
        groupSubject: '',
        sender: '249111111111@s.whatsapp.net',
        senderNumbers: ['249111111111'],
        pushName: 'Tester',
        body: '',
        type: 'chat',
        hasMedia: false,
        mimetype: '',
        mentionedJids: [],
        hasQuotedMsg: false,
        quoted: null,
        replies,
        sends,
        reactions,
        edits,
        reply: async (content) => {
            replies.push(content);
            return { key: { id: `sent-${replies.length}` }, message: content };
        },
        send: async (content) => {
            sends.push(content);
            return { key: { id: `sent-${sends.length}` }, message: content };
        },
        edit: async (key, text) => {
            edits.push({ key, text });
            return { key, message: text };
        },
        react: async (emoji) => { reactions.push(emoji); },
        delete: async () => {},
        startTyping: async () => {},
        stopTyping: async () => {},
        download: async () => null,
        ...overrides
    };
    return message;
}

function fakeProvider(id, model, behaviour = 'ok') {
    const calls = [];
    return {
        calls,
        async complete(payload) {
            calls.push(payload);
            if (behaviour === 'ok') {
                return {
                    text: `reply from ${id}`,
                    usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
                    model,
                    provider: id,
                    transport: 'test'
                };
            }
            throw behaviour;
        },
        async checkHealth() {
            return { provider: id, ok: true, model, latencyMs: 1 };
        }
    };
}

function cleanup(root) {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}

module.exports = {
    silentLogger,
    tempRoot,
    makeConfig,
    makeDb,
    makeMemory,
    makeMessage,
    fakeProvider,
    cleanup
};
