'use strict';

const crypto = require('node:crypto');

class QueueCancelledError extends Error {
    constructor(message = 'cancelled') {
        super(message);
        this.name = 'QueueCancelledError';
        this.code = 'CANCELLED';
    }
}

/**
 * Bounded download queue with per-job cancellation. Unlike the old single
 * `busy` flag, this allows a configurable number of concurrent downloads and
 * lets the owner cancel a specific job.
 */
class JobQueue {
    constructor({ concurrency = 2, logger = null } = {}) {
        this.concurrency = Math.max(1, Number(concurrency) || 1);
        this.logger = logger;
        this.pending = [];
        this.running = new Map();
        this.active = 0;
    }

    run(task, options = {}) {
        const id = options.id || crypto.randomUUID();
        const job = {
            id,
            task,
            signal: options.signal,
            onCancel: options.onCancel || null,
            state: 'queued',
            createdAt: Date.now()
        };

        const promise = new Promise((resolve, reject) => {
            job.resolve = resolve;
            job.reject = reject;
            if (job.signal?.aborted) {
                reject(new QueueCancelledError());
                return;
            }
            if (job.signal) {
                job.signal.addEventListener('abort', () => this.cancel(id), { once: true });
            }
            this.pending.push(job);
            this._pump();
        });
        promise.jobId = id;
        job.promise = promise;
        this._jobs().set(id, job);
        return promise;
    }

    _jobs() {
        if (!this._jobMap) this._jobMap = new Map();
        return this._jobMap;
    }

    cancel(id) {
        const job = this._jobs().get(id);
        if (!job) return false;
        if (job.state === 'queued') {
            const index = this.pending.indexOf(job);
            if (index !== -1) this.pending.splice(index, 1);
            job.state = 'cancelled';
            job.reject(new QueueCancelledError());
            this._jobs().delete(id);
            return true;
        }
        if (job.state === 'running' || job.state === 'cancelling') {
            job.state = 'cancelling';
            try {
                if (job.onCancel) job.onCancel();
            } catch (error) {
                this.logger?.warn(`[queue] cancel handler failed: ${error.message}`);
            }
            return true;
        }
        return false;
    }

    cancelAll() {
        for (const id of [...this._jobs().keys()]) this.cancel(id);
    }

    _pump() {
        while (this.active < this.concurrency && this.pending.length > 0) {
            const job = this.pending.shift();
            if (job.state !== 'queued') continue;
            job.state = 'running';
            this.active += 1;
            this.running.set(job.id, job);
            Promise.resolve()
                .then(() => job.task())
                .then(value => {
                    if (job.state !== 'cancelling') {
                        job.state = 'done';
                        job.resolve(value);
                    }
                })
                .catch(error => {
                    job.state = job.state === 'cancelling' ? 'cancelled' : 'failed';
                    job.reject(job.state === 'cancelled' ? new QueueCancelledError() : error);
                })
                .finally(() => {
                    this.active -= 1;
                    this.running.delete(job.id);
                    this._jobs().delete(job.id);
                    this._pump();
                });
        }
    }

    list() {
        return [...this._jobs().values()].map(job => ({
            id: job.id,
            state: job.state,
            createdAt: job.createdAt
        }));
    }

    get size() {
        return this._jobs().size;
    }
}

module.exports = { JobQueue, QueueCancelledError };
