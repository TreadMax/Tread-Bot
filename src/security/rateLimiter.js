'use strict';

/**
 * Sliding-window rate limiter. Returns retryAfter so commands can tell the
 * user how long to wait instead of silently dropping messages.
 */
class RateLimiter {
    constructor({ now = () => Date.now() } = {}) {
        this.now = now;
        this.buckets = new Map();
        this.operations = 0;
    }

    consume(key, limit, windowMs) {
        const mapKey = String(key || 'unknown');
        const now = this.now();
        const windowStart = now - windowMs;
        let bucket = this.buckets.get(mapKey);
        if (!bucket) {
            bucket = [];
            this.buckets.set(mapKey, bucket);
        }

        while (bucket.length && bucket[0] <= windowStart) bucket.shift();

        if (bucket.length >= limit) {
            const retryAfterMs = Math.max(0, bucket[0] + windowMs - now);
            return { allowed: false, remaining: 0, retryAfterMs };
        }

        bucket.push(now);
        this._maybeCleanup(now, windowMs);
        return { allowed: true, remaining: Math.max(0, limit - bucket.length), retryAfterMs: 0 };
    }

    reset(key) {
        this.buckets.delete(String(key || 'unknown'));
    }

    _maybeCleanup(now, windowMs) {
        this.operations += 1;
        if (this.operations % 500 !== 0) return;
        const oldest = now - Math.max(windowMs * 2, 60000);
        for (const [key, bucket] of this.buckets.entries()) {
            if (!bucket.length || bucket[bucket.length - 1] < oldest) this.buckets.delete(key);
        }
    }

    snapshot() {
        return { buckets: this.buckets.size };
    }
}

module.exports = { RateLimiter };
