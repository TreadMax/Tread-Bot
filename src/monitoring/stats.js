'use strict';

class Stats {
    constructor({ db = null, startedAt = Date.now() } = {}) {
        this.db = db;
        this.startedAt = startedAt;
        this.counters = new Map();
        this.errors = 0;
    }

    inc(name, by = 1) {
        const key = String(name);
        const value = (this.counters.get(key) || 0) + by;
        this.counters.set(key, value);
        if (this.db) this.db.bumpStat(`counter:${key}`, by);
        return value;
    }

    get(name) {
        return this.counters.get(String(name)) || 0;
    }

    snapshot() {
        const memory = process.memoryUsage();
        return {
            startedAt: new Date(this.startedAt).toISOString(),
            uptimeSeconds: Math.floor(process.uptime()),
            pid: process.pid,
            node: process.version,
            platform: process.platform,
            arch: process.arch,
            memory: {
                rss: memory.rss,
                heapUsed: memory.heapUsed,
                heapTotal: memory.heapTotal,
                external: memory.external
            },
            counters: Object.fromEntries(this.counters.entries())
        };
    }
}

module.exports = { Stats };
