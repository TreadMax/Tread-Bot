'use strict';

const crypto = require('node:crypto');
const { parseDuration, parseWhen, zonedClockToDate, formatDuration } = require('../utils/time');
const { numberPart } = require('../security/permissions');

const TICK_MS = 10000;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 60000;

class Scheduler {
    constructor({ db, config, logger, getSock, now = () => Date.now() }) {
        this.db = db;
        this.config = config;
        this.logger = logger;
        this.getSock = getSock;
        this.now = now;
        this.timer = null;
        this.ticking = false;
    }

    start() {
        if (this.timer) return;
        this._recover();
        this.timer = setInterval(() => {
            this.tick().catch(error => this.logger?.error('[scheduler] tick failed:', error.message));
        }, TICK_MS);
        if (typeof this.timer.unref === 'function') this.timer.unref();
        this.logger?.info('[scheduler] started');
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    _recover() {
        for (const task of this.db.tasks.all()) {
            if (task.status === 'sending') {
                task.status = 'pending';
                task.dueAt = new Date(this.now()).toISOString();
                this.db.tasks.set(task.id, task);
            }
        }
        this._cleanup();
    }

    _cleanup() {
        const cutoff = this.now() - 7 * 24 * 3600 * 1000;
        for (const task of this.db.tasks.all()) {
            if (['done', 'failed', 'cancelled'].includes(task.status)) {
                const at = Date.parse(task.completedAt || task.createdAt || 0);
                if (Number.isFinite(at) && at < cutoff) this.db.tasks.delete(task.id);
            }
        }
    }

    resolveWhen(input, now = new Date()) {
        const duration = parseDuration(input);
        if (duration) return new Date(now.getTime() + duration);
        return zonedClockToDate(input, this.config.timezone, now) || parseWhen(input, now);
    }

    add({ type = 'remind', chatId, userId, userJid = '', text = '', when, createdBy = '' }) {
        if (!chatId) throw new Error('missing chat');
        const due = when instanceof Date ? when : this.resolveWhen(when);
        if (!due || Number.isNaN(due.getTime())) throw new Error('وقت غير صالح');
        const delay = due.getTime() - this.now();
        if (delay <= 0) throw new Error('الوقت المطلوب فات');
        if (delay > 30 * 24 * 3600 * 1000) throw new Error('أقصى مدة 30 يوم');

        const pending = this.db.tasks.all().filter(task => task.chatId === chatId && task.userId === userId && task.status === 'pending');
        if (pending.length >= 20) throw new Error('عندك 20 مهمة معلقة، خلص واحدة الأول');

        const task = {
            id: crypto.randomUUID(),
            type,
            chatId,
            userId,
            userJid,
            text: String(text || '').slice(0, 2000),
            dueAt: due.toISOString(),
            createdAt: new Date(this.now()).toISOString(),
            createdBy,
            status: 'pending',
            attempts: 0
        };
        this.db.tasks.set(task.id, task);
        return task;
    }

    cancel(id, userId) {
        const task = this.db.tasks.get(String(id));
        if (!task) return { ok: false, reason: 'not_found' };
        if (userId && task.userId !== userId) return { ok: false, reason: 'not_owner' };
        if (task.status !== 'pending') return { ok: false, reason: 'not_pending' };
        task.status = 'cancelled';
        task.completedAt = new Date(this.now()).toISOString();
        this.db.tasks.set(task.id, task);
        return { ok: true, task };
    }

    list(chatId, userId, limit = 10) {
        return this.db.tasks.all()
            .filter(task => task.chatId === chatId && (!userId || task.userId === userId) && task.status === 'pending')
            .sort((a, b) => String(a.dueAt).localeCompare(String(b.dueAt)))
            .slice(0, limit);
    }

    async tick() {
        if (this.ticking) return;
        this.ticking = true;
        try {
            const now = this.now();
            const due = this.db.tasks.all().filter(task => task.status === 'pending' && Date.parse(task.dueAt) <= now);
            for (const task of due) {
                await this._fire(task);
            }
            this._cleanup();
        } finally {
            this.ticking = false;
        }
    }

    async _fire(task) {
        const sock = this.getSock();
        if (!sock) return;

        task.status = 'sending';
        this.db.tasks.set(task.id, task);

        const number = numberPart(task.userJid || task.userId);
        const mention = task.userJid && String(task.userJid).includes('@') ? [task.userJid] : (number ? [`${number}@s.whatsapp.net`] : []);
        const prefix = task.type === 'timer' ? '⏲️ الوقت خلص' : '⏰ تذكير';
        const text = task.text ? `${prefix}: ${task.text}${number ? `\n@${number}` : ''}` : `${prefix}${number ? ` @${number}` : ''}`;

        try {
            await sock.sendMessage(task.chatId, { text, mentions: mention });
            task.status = 'done';
            task.completedAt = new Date(this.now()).toISOString();
            this.db.tasks.set(task.id, task);
            this.db.audit({ actor: 'scheduler', action: `task.${task.type}`, group: task.chatId, details: `fired ${task.id}` });
        } catch (error) {
            task.attempts = (Number(task.attempts) || 0) + 1;
            if (task.attempts >= MAX_ATTEMPTS) {
                task.status = 'failed';
                task.completedAt = new Date(this.now()).toISOString();
            } else {
                task.status = 'pending';
                task.dueAt = new Date(this.now() + RETRY_DELAY_MS).toISOString();
            }
            this.db.tasks.set(task.id, task);
            this.logger?.warn(`[scheduler] could not fire task ${task.id}: ${error.message}`);
        }
    }

    formatList(tasks) {
        return tasks.map(task => {
            const remaining = Math.max(0, Date.parse(task.dueAt) - this.now());
            return `• ${task.type === 'timer' ? '⏲️' : '⏰'} ${task.text || '(بدون نص)'} — بعد ${formatDuration(remaining, this.config.defaultLanguage)}`;
        }).join('\n');
    }

    stats() {
        const all = this.db.tasks.all();
        return {
            total: all.length,
            pending: all.filter(task => task.status === 'pending').length,
            done: all.filter(task => task.status === 'done').length,
            failed: all.filter(task => task.status === 'failed').length
        };
    }
}

function createScheduler(options) {
    return new Scheduler(options);
}

module.exports = { Scheduler, createScheduler, TICK_MS };
