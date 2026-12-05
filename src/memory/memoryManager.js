'use strict';

const crypto = require('node:crypto');
const { extractFacts } = require('./extractor');
const { normalizeForMatch, truncate } = require('../utils/text');

const MAX_FACT_TEXT = 300;
const MAX_HISTORY_TEXT = 4000;

function iso(ms) {
    return new Date(ms).toISOString();
}

function defaultProfile(config) {
    return {
        nickname: '',
        language: config.defaultLanguage,
        timezone: config.timezone,
        memoryEnabled: true
    };
}

function formatFact(fact) {
    return fact.text;
}

/**
 * Unified, provider-independent memory.
 *
 * Privacy model:
 *  - DM history/facts belong to one user and are never injected into a group.
 *  - Group history is visible to group members (it is public chat content).
 *  - Group facts belong to the group, not to any member.
 *  - Per-member facts learned in a group are stored privately and are only
 *    used in that member's DM with the bot.
 */
class MemoryManager {
    constructor({ db, config, logger, now = () => Date.now() }) {
        this.db = db;
        this.config = config;
        this.logger = logger;
        this.now = now;
    }

    // ---------------- conversation history ----------------

    _newHistory(chatId) {
        return {
            chatId,
            messages: [],
            summary: '',
            messageCount: 0,
            sinceSummary: 0,
            createdAt: iso(this.now()),
            updatedAt: iso(this.now()),
            summaryUpdatedAt: 0
        };
    }

    _history(chatId) {
        return this.db.histories.get(chatId) || this._newHistory(chatId);
    }

    getHistory(chatId) {
        return this._history(chatId).messages.slice();
    }

    getSummary(chatId) {
        return this._history(chatId).summary || '';
    }

    /**
     * Append one message. `meta.userId` lets the manager honour the user's
     * "memory off" preference.
     */
    appendMessage(chatId, role, text, meta = {}) {
        if (!chatId || !text || !String(text).trim()) return null;
        const normalizedRole = role === 'model' || role === 'assistant' ? 'assistant' : 'user';
        if (meta.userId && !this.isMemoryEnabled({ userId: meta.userId, chatId })) return null;

        const record = this._history(chatId);
        record.messages.push({
            role: normalizedRole,
            text: truncate(String(text).trim(), MAX_HISTORY_TEXT),
            at: iso(this.now()),
            senderId: meta.senderId || '',
            senderName: meta.senderName || '',
            meta: meta.kind ? { kind: meta.kind } : undefined
        });
        record.messageCount += 1;
        record.sinceSummary += 1;
        record.updatedAt = iso(this.now());

        if (record.messages.length > this.config.memory.maxMessages) {
            record.messages.splice(0, record.messages.length - this.config.memory.maxMessages);
        }

        this.db.histories.set(chatId, record);
        this._enforceThreadLimit(chatId);
        return record;
    }

    appendExchange(chatId, { userText, assistantText, userMeta = {}, assistantMeta = {} } = {}) {
        const userRecord = this.appendMessage(chatId, 'user', userText, userMeta);
        if (userRecord === null) return null;
        return this.appendMessage(chatId, 'assistant', assistantText, assistantMeta);
    }

    clearChat(chatId, { keepSummary = false } = {}) {
        const record = this._history(chatId);
        record.messages = [];
        record.messageCount = 0;
        record.sinceSummary = 0;
        if (!keepSummary) {
            record.summary = '';
            record.summaryUpdatedAt = 0;
        }
        record.updatedAt = iso(this.now());
        this.db.histories.set(chatId, record);
        return record;
    }

    _enforceThreadLimit(currentChatId) {
        const max = this.config.memory.maxThreads;
        if (this.db.histories.size <= max) return;
        const entries = this.db.histories.entries()
            .filter(([chatId]) => chatId !== currentChatId)
            .sort((a, b) => String(a[1].updatedAt).localeCompare(String(b[1].updatedAt)));
        const overflow = this.db.histories.size - max;
        for (let i = 0; i < overflow && i < entries.length; i++) {
            this.db.histories.delete(entries[i][0]);
        }
    }

    // ---------------- user profiles ----------------

    touchUser({ userId, jid = '', name = '', numbers = [], isGroupMember = false, chatId = '' }) {
        if (!userId) return null;
        const record = this.db.users.get(userId) || {
            id: userId,
            jids: [],
            numbers: [],
            name: '',
            firstSeen: iso(this.now()),
            lastSeen: iso(this.now()),
            messageCount: 0,
            groupMessageCount: 0,
            profile: defaultProfile(this.config),
            chats: []
        };

        record.lastSeen = iso(this.now());
        record.messageCount = (record.messageCount || 0) + 1;
        if (isGroupMember) record.groupMessageCount = (record.groupMessageCount || 0) + 1;
        if (jid && !record.jids.includes(jid)) record.jids = [...record.jids, jid].slice(-5);
        for (const number of numbers || []) {
            if (number && !record.numbers.includes(number)) record.numbers = [...record.numbers, number].slice(-5);
        }
        if (name) record.name = String(name).slice(0, 80);
        if (chatId && !record.chats.includes(chatId)) record.chats = [...record.chats, chatId].slice(-50);
        record.profile = { ...defaultProfile(this.config), ...(record.profile || {}) };
        this.db.users.set(userId, record);
        return record;
    }

    getUser(userId) {
        return this.db.users.get(userId) || null;
    }

    updateProfile(userId, patch = {}) {
        const record = this.db.users.get(userId);
        if (!record) return null;
        record.profile = { ...defaultProfile(this.config), ...(record.profile || {}), ...patch };
        record.updatedAt = iso(this.now());
        this.db.users.set(userId, record);
        return record.profile;
    }

    isMemoryEnabled({ userId = '', chatId = '' }) {
        if (this.db.getSetting('memory:global', true) === false) return false;
        if (userId && this.db.getSetting(`memory:user:${userId}`, true) === false) return false;
        if (chatId && this.db.getSetting(`memory:chat:${chatId}`, true) === false) return false;
        return true;
    }

    setMemoryEnabled({ userId = '', chatId = '', enabled }) {
        if (userId) this.db.setSetting(`memory:user:${userId}`, Boolean(enabled));
        if (chatId) this.db.setSetting(`memory:chat:${chatId}`, Boolean(enabled));
        return Boolean(enabled);
    }

    // ---------------- long-term facts ----------------

    _facts(ownerId, { includeExpired = false } = {}) {
        const now = this.now();
        return this.db.memories.all().filter(fact => {
            if (fact.ownerId !== ownerId) return false;
            if (!includeExpired && fact.expiresAt && Date.parse(fact.expiresAt) <= now) return false;
            return true;
        });
    }

    addFact({ ownerId, chatId = '', scope = 'user', type = 'fact', text, visibility = 'private', importance = 2, source = 'user', ttlHours = null }) {
        if (!ownerId || !text || !String(text).trim()) return null;
        const normalizedText = truncate(String(text).trim(), MAX_FACT_TEXT);
        const normalized = normalizeForMatch(normalizedText);
        if (!normalized) return null;
        if (!['user', 'group'].includes(scope)) scope = 'user';
        if (visibility === 'group' && scope !== 'group') visibility = 'private';

        const existing = this._facts(ownerId).find(fact => fact.normalized === normalized);
        if (existing) {
            existing.updatedAt = iso(this.now());
            existing.importance = Math.max(existing.importance || 0, importance);
            existing.type = type || existing.type;
            this.db.memories.set(existing.id, existing);
            return { fact: existing, created: false };
        }

        const facts = this._facts(ownerId);
        if (facts.length >= this.config.memory.maxFactsPerUser) {
            const candidates = facts
                .sort((a, b) => (a.importance || 0) - (b.importance || 0) || String(a.updatedAt).localeCompare(String(b.updatedAt)));
            const removeCount = facts.length - this.config.memory.maxFactsPerUser + 1;
            for (let i = 0; i < removeCount && i < candidates.length; i++) {
                this.db.memories.delete(candidates[i].id);
            }
        }

        const ttl = ttlHours === null ? this.config.memory.factTtlHours : Number(ttlHours);
        const fact = {
            id: crypto.randomUUID(),
            ownerId,
            chatId,
            scope,
            type,
            text: normalizedText,
            normalized,
            visibility: visibility === 'group' ? 'group' : 'private',
            importance,
            source,
            createdAt: iso(this.now()),
            updatedAt: iso(this.now()),
            expiresAt: ttl > 0 ? iso(this.now() + ttl * 3600000) : null
        };
        this.db.memories.set(fact.id, fact);
        return { fact, created: true };
    }

    listFacts(ownerId, { includeExpired = false, limit = 100, scope = null } = {}) {
        return this._facts(ownerId, { includeExpired })
            .filter(fact => !scope || fact.scope === scope)
            .sort((a, b) => (b.importance || 0) - (a.importance || 0) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
            .slice(0, limit);
    }

    searchFacts(ownerId, query, { limit = 20 } = {}) {
        const tokens = normalizeForMatch(query).split(' ').filter(token => token.length > 1);
        if (!tokens.length) return [];
        return this._facts(ownerId)
            .map(fact => {
                let score = 0;
                for (const token of tokens) {
                    if (fact.normalized.includes(token)) score += 1;
                }
                return { fact, score };
            })
            .filter(item => item.score > 0)
            .sort((a, b) => b.score - a.score || (b.fact.importance || 0) - (a.fact.importance || 0))
            .slice(0, limit)
            .map(item => item.fact);
    }

    getFact(id) {
        return this.db.memories.get(id) || null;
    }

    deleteFact(id, ownerId, { force = false } = {}) {
        const fact = this.db.memories.get(id);
        if (!fact) return false;
        if (!force && fact.ownerId !== ownerId) return false;
        this.db.memories.delete(id);
        return true;
    }

    clearUser(ownerId, { deleteProfile = false } = {}) {
        let removed = 0;
        for (const fact of this._facts(ownerId, { includeExpired: true })) {
            if (this.db.memories.delete(fact.id)) removed += 1;
        }
        if (deleteProfile) this.db.users.delete(ownerId);
        return removed;
    }

    exportUser(ownerId) {
        const user = this.getUser(ownerId);
        const facts = this._facts(ownerId, { includeExpired: true });
        const historyEntries = this.db.histories.entries().filter(([chatId]) => chatId.includes(ownerId));
        return {
            format: 'tread-user-memory',
            version: 1,
            exportedAt: iso(this.now()),
            user,
            facts,
            chats: historyEntries.map(([chatId, record]) => ({
                chatId,
                messages: record.messages.length,
                summary: record.summary || ''
            }))
        };
    }

    // ---------------- extraction ----------------

    extractAndStore({ userId, chatId = '', text, isGroup = false }) {
        if (!this.config.memory.extractionEnabled || !userId || !text) return [];
        const candidates = extractFacts(text);
        const stored = [];
        for (const candidate of candidates) {
            const result = this.addFact({
                ownerId: userId,
                chatId,
                scope: 'user',
                type: candidate.type,
                text: candidate.text,
                visibility: 'private',
                importance: candidate.importance,
                source: 'heuristic'
            });
            if (result && result.created) stored.push(result.fact);
        }
        return stored;
    }

    storeAiFacts({ userId, chatId = '', facts = [] }) {
        if (!this.config.memory.aiExtraction || !userId || !Array.isArray(facts)) return [];
        const stored = [];
        for (const fact of facts.slice(0, 3)) {
            if (!fact || !fact.text) continue;
            const result = this.addFact({
                ownerId: userId,
                chatId,
                scope: 'user',
                type: String(fact.type || 'fact').slice(0, 30),
                text: fact.text,
                visibility: 'private',
                importance: Math.min(3, Math.max(1, Number(fact.importance) || 2)),
                source: 'ai'
            });
            if (result && result.created) stored.push(result.fact);
        }
        return stored;
    }

    // ---------------- context ----------------

    buildContext({ chatId, userId, isGroup = false, groupId = '', senderName = '', groupName = '' }) {
        const record = this._history(chatId);
        const profile = this.getUser(userId)?.profile || defaultProfile(this.config);

        let facts = [];
        let groupFacts = [];
        if (isGroup) {
            groupFacts = this.listFacts(groupId, { limit: 30, scope: 'group' });
            // Deliberately no private user facts here. A group is public.
        } else {
            facts = this.listFacts(userId, { limit: 30 });
        }

        return {
            history: record.messages.map(message => ({
                role: message.role,
                text: message.text,
                senderName: message.senderName || '',
                at: message.at
            })),
            summary: record.summary || '',
            profile: isGroup
                ? { name: senderName || profile.nickname || '', language: profile.language || this.config.defaultLanguage }
                : {
                    name: profile.nickname || this.getUser(userId)?.name || '',
                    language: profile.language || this.config.defaultLanguage,
                    timezone: profile.timezone || this.config.timezone
                },
            facts: facts.map(fact => ({ type: fact.type, text: formatFact(fact), importance: fact.importance })),
            groupFacts: groupFacts.map(fact => ({ type: fact.type, text: formatFact(fact), importance: fact.importance })),
            groupName: groupName || '',
            privacy: isGroup ? 'group' : 'private',
            memoryEnabled: this.isMemoryEnabled({ userId, chatId })
        };
    }

    getSummarizePayload(chatId) {
        const record = this._history(chatId);
        const messages = record.messages
            .map(message => `${message.role === 'user' ? 'User' : 'Tread'}: ${message.text}`)
            .join('\n');
        return {
            summary: record.summary || '',
            messages: truncate(messages, 8000),
            messageCount: record.messages.length,
            sinceSummary: record.sinceSummary
        };
    }

    shouldSummarize(chatId) {
        const record = this._history(chatId);
        if (record.messages.length < 6) return false;
        if (record.sinceSummary < this.config.memory.summarizeAfter) return false;
        const lastAttempt = Number(record.lastSummaryAttemptAt) || 0;
        return this.now() - lastAttempt > 60000;
    }

    markSummaryAttempt(chatId) {
        const record = this._history(chatId);
        record.lastSummaryAttemptAt = this.now();
        this.db.histories.set(chatId, record);
    }

    shouldExtract(chatId) {
        if (!this.config.memory.extractionEnabled || !this.config.memory.aiExtraction) return false;
        const record = this._history(chatId);
        if (record.messages.length < 4) return false;
        const since = (Number(record.messageCount) || 0) - (Number(record.lastExtractionAtCount) || 0);
        return since >= this.config.memory.extractionEvery;
    }

    markExtraction(chatId) {
        const record = this._history(chatId);
        record.lastExtractionAtCount = Number(record.messageCount) || 0;
        record.lastExtractionAt = iso(this.now());
        this.db.histories.set(chatId, record);
    }

    setSummary(chatId, summary) {
        const record = this._history(chatId);
        record.summary = truncate(String(summary || '').trim(), this.config.memory.summaryMaxChars);
        record.sinceSummary = 0;
        record.summaryUpdatedAt = this.now();
        record.updatedAt = iso(this.now());
        this.db.histories.set(chatId, record);
        return record.summary;
    }

    // ---------------- maintenance ----------------

    prune() {
        const now = this.now();
        let histories = 0;
        let facts = 0;
        const ttlHours = this.config.memory.ttlHours;
        if (ttlHours > 0) {
            for (const [chatId, record] of this.db.histories.entries()) {
                const updated = Date.parse(record.updatedAt || 0);
                if (Number.isFinite(updated) && now - updated > ttlHours * 3600000) {
                    this.db.histories.delete(chatId);
                    histories += 1;
                }
            }
        }
        for (const fact of this.db.memories.all()) {
            if (fact.expiresAt && Date.parse(fact.expiresAt) <= now) {
                this.db.memories.delete(fact.id);
                facts += 1;
            }
        }
        return { histories, facts };
    }

    stats() {
        return {
            users: this.db.users.size,
            chats: this.db.histories.size,
            messages: this.db.histories.all().reduce((sum, record) => sum + (record.messages?.length || 0), 0),
            facts: this.db.memories.size
        };
    }
}

function createMemoryManager({ db, config, logger, now }) {
    return new MemoryManager({ db, config, logger, now });
}

module.exports = { MemoryManager, createMemoryManager, defaultProfile, formatFact };
