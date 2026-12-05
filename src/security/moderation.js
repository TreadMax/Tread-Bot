'use strict';

const { containsLink, extractUrls, normalizeForMatch, truncate } = require('../utils/text');

const SPAM_WINDOW_MS = 60 * 1000;
const SPAM_IDENTICAL_LIMIT = 3;
const FLOOD_WINDOW_MS = 15 * 1000;
const FLOOD_LIMIT = 15;
const NOTICE_COOLDOWN_MS = 60 * 1000;

class ModerationService {
    constructor({ db, config, logger, now = () => Date.now() }) {
        this.db = db;
        this.config = config;
        this.logger = logger;
        this.now = now;
        this.recent = new Map();
        this.lastNotice = new Map();
    }

    _entry(key) {
        let entry = this.recent.get(key);
        if (!entry) {
            entry = { times: [], texts: [] };
            this.recent.set(key, entry);
        }
        return entry;
    }

    _prune(entry, now) {
        entry.times = entry.times.filter(time => now - time <= SPAM_WINDOW_MS);
        entry.texts = entry.texts.filter(item => now - item.at <= SPAM_WINDOW_MS);
    }

    async _delete(sock, message) {
        if (!message.raw?.key) return false;
        try {
            await sock.sendMessage(message.from, { delete: message.raw.key });
            return true;
        } catch (error) {
            this.logger?.warn(`[moderation] could not delete message: ${error.message}`);
            return false;
        }
    }

    _noticeAllowed(key) {
        const now = this.now();
        const last = this.lastNotice.get(key) || 0;
        if (now - last < NOTICE_COOLDOWN_MS) return false;
        this.lastNotice.set(key, now);
        return true;
    }

    async _punish({ sock, message, metadata, botIsAdmin, groupConfig, reason }) {
        const userId = message.senderNumbers?.[0] || message.sender;
        const deleted = botIsAdmin ? await this._delete(sock, message) : false;
        const warning = this.db.warnings.get(`${message.from}::${userId}`) || null;
        const groupManager = this.groupManager;
        const record = groupManager
            ? groupManager.addWarning(message.from, userId, reason, { by: 'automod' })
            : (() => {
                const key = `${message.from}::${userId}`;
                const next = warning || { groupId: message.from, userId, count: 0, reasons: [] };
                next.count += 1;
                next.reasons = [...(next.reasons || []), { reason, by: 'automod', at: new Date(this.now()).toISOString() }].slice(-20);
                next.updatedAt = new Date(this.now()).toISOString();
                this.db.warnings.set(key, next);
                return next;
            })();

        const warnLimit = Number(groupConfig.warnLimit) || 3;
        let kicked = false;
        if ((groupConfig.autoKick || groupConfig.antispamAction === 'kick') && record.count >= warnLimit && botIsAdmin) {
            try {
                await sock.groupParticipantsUpdate(message.from, [message.sender], 'remove');
                kicked = true;
                this.db.audit({
                    actor: 'automod',
                    action: 'group.auto_kick',
                    group: message.from,
                    target: userId,
                    details: reason
                });
            } catch (error) {
                this.logger?.warn(`[moderation] auto-kick failed: ${error.message}`);
            }
        }

        if (this._noticeAllowed(`${message.from}::${userId}`)) {
            const text = kicked
                ? `⚠️ ${truncate(userId, 20)} اتطرد بسبب تكرار المخالفة (${reason}).`
                : `⚠️ ${truncate(userId, 20)} عندك تحذير (${record.count}/${warnLimit}): ${reason}.`;
            try {
                await sock.sendMessage(message.from, {
                    text,
                    mentions: message.sender ? [message.sender] : []
                });
            } catch (_) { /* group may be unavailable */ }
        }

        this.db.audit({
            actor: 'automod',
            action: 'group.moderation',
            group: message.from,
            target: userId,
            details: `${reason}; deleted=${deleted}; warnings=${record.count}; kicked=${kicked}`
        });

        return { handled: true, action: kicked ? 'kicked' : 'warned', reason, deleted, warningCount: record.count, kicked };
    }

    /**
     * Inspect a group message. Returns {handled:false} when the message may
     * continue to commands/AI, or {handled:true,...} when it was acted on.
     */
    async inspect({ sock, message, groupConfig, metadata, botIsAdmin = false, isPrivileged = false, groupManager = null }) {
        if (!message.isGroup || isPrivileged) return { handled: false };
        this.groupManager = groupManager;
        const now = this.now();
        const key = `${message.from}::${message.sender || 'unknown'}`;
        const entry = this._entry(key);
        this._prune(entry, now);
        entry.times.push(now);
        const normalized = normalizeForMatch(message.body || '');
        if (normalized && normalized.length >= 4) entry.texts.push({ text: normalized, at: now });

        // Anti-link
        if (groupConfig.antilink && containsLink(message.body)) {
            const links = extractUrls(message.body).slice(0, 2).join(', ');
            return this._punish({
                sock,
                message,
                metadata,
                botIsAdmin,
                groupConfig,
                reason: `لينك ممنوع${links ? `: ${truncate(links, 60)}` : ''}`
            });
        }

        // Anti-spam: the same message repeated quickly.
        if (groupConfig.antispam && normalized) {
            const repeats = entry.texts.filter(item => item.text === normalized).length;
            if (repeats >= SPAM_IDENTICAL_LIMIT) {
                return this._punish({
                    sock,
                    message,
                    metadata,
                    botIsAdmin,
                    groupConfig,
                    reason: 'تكرار نفس الرسالة'
                });
            }
        }

        // Anti-flood: too many messages in a short window.
        if (groupConfig.antiflood && entry.times.length >= FLOOD_LIMIT) {
            return this._punish({
                sock,
                message,
                metadata,
                botIsAdmin,
                groupConfig,
                reason: `إرسال سريع (${entry.times.length} رسالة/${Math.round(FLOOD_WINDOW_MS / 1000)}ث)`
            });
        }

        if (this.recent.size > 5000) {
            for (const [entryKey, value] of this.recent.entries()) {
                if (!value.times.length || now - value.times[value.times.length - 1] > SPAM_WINDOW_MS) {
                    this.recent.delete(entryKey);
                }
            }
        }

        return { handled: false };
    }
}

module.exports = { ModerationService, SPAM_WINDOW_MS, SPAM_IDENTICAL_LIMIT, FLOOD_WINDOW_MS, FLOOD_LIMIT };
