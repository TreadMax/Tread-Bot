'use strict';

const { numberPart } = require('../security/permissions');

const DEFAULT_CONFIG = {
    welcome: {
        enabled: false,
        text: 'أهلين {user} في {group} 🌹'
    },
    goodbye: {
        enabled: false,
        text: 'مع السلامة {user} 👋'
    },
    antilink: false,
    antispam: false,
    antiflood: false,
    warnLimit: 3,
    autoKick: false,
    rules: '',
    muted: false,
    createdAt: null,
    updatedAt: null
};

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

class GroupManager {
    constructor({ db, config, logger, now = () => Date.now() }) {
        this.db = db;
        this.config = config;
        this.logger = logger;
        this.now = now;
        this.metadataCache = new Map();
        this.cacheTtlMs = 30000;
    }

    getRecord(groupId) {
        return this.db.groups.get(groupId) || null;
    }

    ensureRecord(groupId, metadata = null) {
        let record = this.db.groups.get(groupId);
        if (!record) {
            record = {
                id: groupId,
                subject: metadata?.subject || '',
                config: clone(DEFAULT_CONFIG),
                createdAt: new Date(this.now()).toISOString(),
                updatedAt: new Date(this.now()).toISOString(),
                stats: { messages: 0, commands: 0 }
            };
            this.db.groups.set(groupId, record);
        }
        if (!record.config) record.config = clone(DEFAULT_CONFIG);
        record.config = { ...clone(DEFAULT_CONFIG), ...record.config };
        record.config.welcome = { ...DEFAULT_CONFIG.welcome, ...(record.config.welcome || {}) };
        record.config.goodbye = { ...DEFAULT_CONFIG.goodbye, ...(record.config.goodbye || {}) };
        if (metadata?.subject) record.subject = metadata.subject;
        return record;
    }

    getConfig(groupId) {
        return clone(this.ensureRecord(groupId).config);
    }

    updateConfig(groupId, patch = {}) {
        const record = this.ensureRecord(groupId);
        const next = { ...record.config, ...patch };
        if (patch.welcome) next.welcome = { ...record.config.welcome, ...patch.welcome };
        if (patch.goodbye) next.goodbye = { ...record.config.goodbye, ...patch.goodbye };
        if (next.warnLimit !== undefined) next.warnLimit = Math.min(20, Math.max(1, Number(next.warnLimit) || 3));
        next.updatedAt = new Date(this.now()).toISOString();
        record.config = next;
        record.updatedAt = next.updatedAt;
        this.db.groups.set(groupId, record);
        return clone(next);
    }

    bumpStat(groupId, key, by = 1) {
        const record = this.ensureRecord(groupId);
        record.stats = record.stats || {};
        record.stats[key] = (Number(record.stats[key]) || 0) + by;
        this.db.groups.set(groupId, record);
    }

    async getMetadata(sock, groupId, { force = false } = {}) {
        const cached = this.metadataCache.get(groupId);
        if (!force && cached && this.now() - cached.at < this.cacheTtlMs) return cached.metadata;
        const metadata = await sock.groupMetadata(groupId);
        this.metadataCache.set(groupId, { metadata, at: this.now() });
        return metadata;
    }

    invalidate(groupId) {
        if (groupId) this.metadataCache.delete(groupId);
        else this.metadataCache.clear();
    }

    static isAdmin(participant) {
        return ['admin', 'superadmin'].includes(String(participant?.admin || '').toLowerCase());
    }

    static participantMatches(participant, numbers) {
        if (!participant || !numbers) return false;
        const candidates = [participant.id, participant.lid, participant.phoneNumber, participant.jid]
            .map(numberPart)
            .filter(Boolean);
        return candidates.some(number => numbers.has(number));
    }

    static findParticipant(metadata, numbers) {
        return (metadata?.participants || []).find(participant => GroupManager.participantMatches(participant, numbers));
    }

    static isGroupAdmin(metadata, message) {
        const numbers = new Set(message?.senderNumbers || []);
        if (!numbers.size) return false;
        const participant = GroupManager.findParticipant(metadata, numbers);
        return participant ? GroupManager.isAdmin(participant) : false;
    }

    static botIsAdmin(sock, metadata) {
        const botNumbers = new Set(
            [sock?.user?.id, sock?.user?.lid].map(numberPart).filter(Boolean)
        );
        if (!botNumbers.size) return false;
        const participant = GroupManager.findParticipant(metadata, botNumbers);
        return participant ? GroupManager.isAdmin(participant) : false;
    }

    async permissionsFor(sock, message) {
        const metadata = await this.getMetadata(sock, message.from);
        return {
            metadata,
            requesterIsAdmin: GroupManager.isGroupAdmin(metadata, message),
            botIsAdmin: GroupManager.botIsAdmin(sock, metadata)
        };
    }

    async updateParticipants(sock, groupId, participants, action) {
        const result = await sock.groupParticipantsUpdate(groupId, participants, action);
        this.invalidate(groupId);
        return (result || []).map(item => ({
            jid: item.jid || item.participant || '',
            status: String(item.status || item.code || 'unknown'),
            ok: ['200', '201', '204', 'success', 'ok'].includes(String(item.status || item.code || '').toLowerCase())
        }));
    }

    async setAnnouncement(sock, groupId, enabled) {
        await sock.groupSettingUpdate(groupId, enabled ? 'announcement' : 'not_announcement');
        this.invalidate(groupId);
        return true;
    }

    async updateSubject(sock, groupId, subject) {
        await sock.groupUpdateSubject(groupId, subject);
        this.invalidate(groupId);
        return true;
    }

    async updateDescription(sock, groupId, description) {
        await sock.groupUpdateDescription(groupId, description);
        this.invalidate(groupId);
        return true;
    }

    /**
     * Resolve command targets from mentions, a quoted participant, or a raw
     * phone number. Returns WhatsApp JIDs.
     */
    resolveTargets(message, argsText = '') {
        const targets = new Set();
        for (const jid of message.mentionedJids || []) targets.add(jid);
        if (message.quoted?.author) {
            const author = String(message.quoted.author);
            if (author.endsWith('@s.whatsapp.net') || author.endsWith('@lid')) targets.add(author);
        }
        const numbers = String(argsText || '').replace(/@\d+/g, ' ').match(/\+?\d{8,15}/g) || [];
        for (const raw of numbers) {
            const digits = raw.replace(/\D/g, '');
            if (digits) targets.add(`${digits}@s.whatsapp.net`);
        }
        return [...targets];
    }

    resolveTargetIds(targets) {
        return new Set(targets.map(numberPart).filter(Boolean));
    }

    addWarning(groupId, userId, reason = '', { by = 'system' } = {}) {
        const key = `${groupId}::${userId}`;
        const record = this.db.warnings.get(key) || {
            groupId,
            userId,
            count: 0,
            reasons: [],
            createdAt: new Date(this.now()).toISOString()
        };
        record.count += 1;
        record.reasons = [...(record.reasons || []), {
            reason: String(reason || '').slice(0, 300),
            by,
            at: new Date(this.now()).toISOString()
        }].slice(-20);
        record.updatedAt = new Date(this.now()).toISOString();
        this.db.warnings.set(key, record);
        return record;
    }

    getWarnings(groupId, userId) {
        return this.db.warnings.get(`${groupId}::${userId}`) || null;
    }

    resetWarnings(groupId, userId) {
        return this.db.warnings.delete(`${groupId}::${userId}`);
    }

    formatTemplate(template, { user = '', group = '', desc = '' } = {}) {
        return String(template || '')
            .replace(/\{user\}/g, user)
            .replace(/\{group\}/g, group)
            .replace(/\{desc\}/g, desc);
    }

    async handleParticipantsUpdate({ sock, update, logger }) {
        const groupId = update?.id;
        const action = update?.action;
        const participants = update?.participants || [];
        if (!groupId || !participants.length) return;

        if (['promote', 'demote', 'remove'].includes(action)) {
            this.db.audit({
                actor: 'whatsapp',
                action: `group.${action}`,
                group: groupId,
                details: participants.join(', ')
            });
        }

        if (!['add', 'remove'].includes(action)) return;
        const config = this.getConfig(groupId);
        const setting = action === 'add' ? config.welcome : config.goodbye;
        if (!setting?.enabled) return;

        let metadata = null;
        try {
            metadata = await this.getMetadata(sock, groupId, { force: true });
        } catch (_) { /* group may be gone or bot removed */ }

        const groupName = metadata?.subject || this.getRecord(groupId)?.subject || groupId;
        const botNumbers = new Set([sock?.user?.id, sock?.user?.lid].map(numberPart).filter(Boolean));

        for (const participantJid of participants) {
            const number = numberPart(participantJid);
            if (!number || botNumbers.has(number)) continue;
            const participant = GroupManager.findParticipant(metadata, new Set([number]));
            const displayName = participant?.name || participant?.notify || number;
            const text = this.formatTemplate(setting.text, {
                user: `@${number}`,
                group: groupName,
                desc: metadata?.desc || ''
            });
            try {
                await sock.sendMessage(groupId, { text, mentions: [participantJid] });
            } catch (error) {
                logger?.warn(`[group] could not send ${action} message: ${error.message}`);
            }
        }
    }
}

module.exports = { GroupManager, DEFAULT_CONFIG, clone };
