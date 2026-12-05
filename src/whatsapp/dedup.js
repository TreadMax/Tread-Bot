'use strict';

/**
 * Duplicate delivery protection. WhatsApp/Baileys can re-deliver the same
 * message after a reconnect; processing it twice would produce duplicate AI
 * replies and duplicate memory entries.
 */
class SeenMessages {
    constructor({ max = 5000, ttlMs = 10 * 60 * 1000, now = () => Date.now() } = {}) {
        this.max = max;
        this.ttlMs = ttlMs;
        this.now = now;
        this.map = new Map();
    }

    has(id) {
        const key = String(id || '');
        if (!key) return false;
        const at = this.map.get(key);
        if (!at) return false;
        if (this.now() - at > this.ttlMs) {
            this.map.delete(key);
            return false;
        }
        return true;
    }

    /** Returns true the first time, false if already seen. */
    check(id) {
        const key = String(id || '');
        if (!key) return true;
        if (this.has(key)) return false;
        this.map.set(key, this.now());
        this._trim();
        return true;
    }

    _trim() {
        if (this.map.size <= this.max) return;
        const now = this.now();
        for (const [key, at] of this.map.entries()) {
            if (now - at > this.ttlMs || this.map.size > this.max) this.map.delete(key);
            if (this.map.size <= this.max) break;
        }
    }

    get size() {
        return this.map.size;
    }

    clear() {
        this.map.clear();
    }
}

module.exports = { SeenMessages };
