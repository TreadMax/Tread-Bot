'use strict';

/**
 * Serialises work per key (chat id). A slow AI request in one chat never
 * blocks another chat, while messages in the same chat stay in order.
 */
class KeyedQueue {
    constructor({ maxPendingPerKey = 25, logger = null } = {}) {
        this.maxPendingPerKey = maxPendingPerKey;
        this.logger = logger;
        this.entries = new Map();
    }

    run(key, task) {
        const mapKey = String(key || 'unknown');
        let entry = this.entries.get(mapKey);
        if (!entry) {
            entry = { tail: Promise.resolve(), pending: 0 };
            this.entries.set(mapKey, entry);
        }

        if (entry.pending >= this.maxPendingPerKey) {
            if (this.logger) this.logger.warn(`queue full for chat ${mapKey}; dropping message`);
            return Promise.reject(Object.assign(new Error('queue_full'), { code: 'QUEUE_FULL' }));
        }

        entry.pending += 1;
        const result = entry.tail.then(() => task(), () => task());
        entry.tail = result
            .catch(() => { /* individual task errors are returned to caller */ })
            .finally(() => {
                entry.pending -= 1;
                if (entry.pending === 0 && this.entries.get(mapKey) === entry) {
                    this.entries.delete(mapKey);
                }
            });
        return result;
    }

    get size() {
        return this.entries.size;
    }

    pendingFor(key) {
        return this.entries.get(String(key || 'unknown'))?.pending || 0;
    }
}

/**
 * Bounded-concurrency task queue. Used by background memory work and
 * media jobs where unbounded Promise.all would exhaust memory/CPU.
 */
class TaskQueue {
    constructor({ concurrency = 2, logger = null } = {}) {
        this.concurrency = Math.max(1, concurrency);
        this.logger = logger;
        this.active = 0;
        this.queue = [];
        this.closed = false;
    }

    add(task, label = '') {
        if (this.closed) return Promise.reject(new Error('queue_closed'));
        return new Promise((resolve, reject) => {
            this.queue.push({ task, resolve, reject, label });
            this._pump();
        });
    }

    _pump() {
        while (this.active < this.concurrency && this.queue.length > 0) {
            const job = this.queue.shift();
            this.active += 1;
            Promise.resolve()
                .then(job.task)
                .then(job.resolve, job.reject)
                .finally(() => {
                    this.active -= 1;
                    this._pump();
                });
        }
    }

    async drain() {
        while (this.active > 0 || this.queue.length > 0) {
            await new Promise(resolve => setTimeout(resolve, 25));
        }
    }

    close() {
        this.closed = true;
        for (const job of this.queue.splice(0)) {
            job.reject(new Error('queue_closed'));
        }
    }

    get pending() {
        return this.queue.length + this.active;
    }
}

module.exports = { KeyedQueue, TaskQueue };
