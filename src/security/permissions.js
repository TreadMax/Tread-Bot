'use strict';

function numberPart(jid) {
    if (!jid) return '';
    return String(jid).split('@')[0].split(':')[0].replace(/\D/g, '');
}

function parseNumbers(values = []) {
    const out = new Set();
    for (const value of values) {
        for (const part of String(value || '').split(',')) {
            const number = numberPart(part);
            if (number) out.add(number);
        }
    }
    return out;
}

class PermissionError extends Error {
    constructor(message, code = 'FORBIDDEN') {
        super(message);
        this.name = 'PermissionError';
        this.code = code;
    }
}

class Permissions {
    constructor({ config, db, logger }) {
        this.config = config;
        this.db = db;
        this.logger = logger;
        this.envOwnerIds = parseNumbers(config.ownerIds);
        this.envAdminIds = parseNumbers(config.adminIds);
    }

    getOwnerIds() {
        const ids = new Set(this.envOwnerIds);
        for (const number of this.db.owners.keys()) ids.add(number);
        return ids;
    }

    getBotAdminIds() {
        const ids = new Set(this.getOwnerIds());
        for (const number of this.envAdminIds) ids.add(number);
        for (const number of this.db.admins.keys()) ids.add(number);
        return ids;
    }

    getActorId(message) {
        const numbers = message?.senderNumbers || [];
        return numbers[0] || numberPart(message?.sender || message?.from || '');
    }

    isOwner(message) {
        const owners = this.getOwnerIds();
        if (!owners.size) return false;
        return (message?.senderNumbers || []).some(number => owners.has(number));
    }

    isBotAdmin(message) {
        const admins = this.getBotAdminIds();
        if (!admins.size) return false;
        return (message?.senderNumbers || []).some(number => admins.has(number));
    }

    isBlocked(message) {
        if (!message) return false;
        for (const number of message.senderNumbers || []) {
            if (this.db.blocked.has(number)) return true;
        }
        return false;
    }

    block(id, { by = '', reason = '' } = {}) {
        const number = numberPart(id);
        if (!number) throw new PermissionError('رقم غير صالح');
        this.db.blocked.set(number, {
            id: number,
            by: numberPart(by) || 'owner',
            reason: String(reason || '').slice(0, 200),
            at: new Date().toISOString()
        });
        return number;
    }

    unblock(id) {
        const number = numberPart(id);
        if (!number) return false;
        return this.db.blocked.delete(number);
    }

    addOwner(id, by = '') {
        const number = numberPart(id);
        if (!/^\d{8,15}$/.test(number)) throw new PermissionError('رقم المالك غير صالح');
        if (this.envOwnerIds.has(number)) return { number, added: false, reason: 'already-env-owner' };
        this.db.owners.set(number, {
            number,
            addedBy: numberPart(by) || 'owner',
            addedAt: new Date().toISOString()
        });
        return { number, added: true };
    }

    removeOwner(id) {
        const number = numberPart(id);
        if (!number) return { removed: false, reason: 'invalid' };
        if (this.envOwnerIds.has(number)) return { removed: false, reason: 'env-owner-protected' };
        return { removed: this.db.owners.delete(number), number };
    }

    addBotAdmin(id, by = '') {
        const number = numberPart(id);
        if (!/^\d{8,15}$/.test(number)) throw new PermissionError('رقم غير صالح');
        this.db.admins.set(number, {
            number,
            addedBy: numberPart(by) || 'owner',
            addedAt: new Date().toISOString()
        });
        return number;
    }

    removeBotAdmin(id) {
        const number = numberPart(id);
        if (!number) return false;
        return this.db.admins.delete(number);
    }

    assertOwner(message) {
        if (!this.isOwner(message)) throw new PermissionError('الأمر دا للمالك بس', 'OWNER_ONLY');
        return true;
    }

    assertBotAdmin(message) {
        if (!this.isBotAdmin(message)) throw new PermissionError('الأمر دا للإدارة بس', 'ADMIN_ONLY');
        return true;
    }

    assertNotBlocked(message) {
        if (this.isBlocked(message)) throw new PermissionError('إنت محظور من استخدام البوت', 'BLOCKED');
        return true;
    }
}

module.exports = { Permissions, PermissionError, numberPart, parseNumbers };
