'use strict';

const { TaskQueue } = require('../utils/queue');

/**
 * Background memory work: summaries and AI memory extraction. Runs on a
 * single-concurrency queue so it can never flood a provider or block a reply.
 */
class UtilityTasks {
    constructor({ ai, memory, db, logger, config, concurrency = 1 }) {
        this.ai = ai;
        this.memory = memory;
        this.db = db;
        this.logger = logger;
        this.config = config;
        this.queue = new TaskQueue({ concurrency, logger });
    }

    afterExchange({ chatId, userId, text = '', assistantText = '', isGroup = false }) {
        if (!this.ai?.enabled) return;
        if (!this.memory.isMemoryEnabled({ userId, chatId })) return;

        if (this.memory.shouldSummarize(chatId)) {
            this.memory.markSummaryAttempt(chatId);
            this._enqueue('summary', async () => {
                const payload = this.memory.getSummarizePayload(chatId);
                if (!payload.messages) return;
                const summary = await this.ai.summarize({
                    summary: payload.summary,
                    messages: payload.messages
                });
                if (summary) this.memory.setSummary(chatId, summary);
                this.db?.audit({ actor: 'memory', action: 'memory.summary', group: chatId, details: `messages=${payload.messageCount}` });
            });
        }

        if (this.memory.shouldExtract(chatId)) {
            this.memory.markExtraction(chatId);
            this._enqueue('extract', async () => {
                const payload = this.memory.getSummarizePayload(chatId);
                const existing = this.memory.listFacts(userId, { limit: 30 });
                const facts = await this.ai.extractMemories({
                    conversation: payload.messages,
                    existing
                });
                if (facts.length) {
                    const stored = this.memory.storeAiFacts({ userId, chatId, facts });
                    this.db?.audit({
                        actor: 'memory',
                        action: 'memory.extract',
                        group: isGroup ? chatId : '',
                        target: userId,
                        details: `stored=${stored.length}`
                    });
                }
            });
        }
    }

    _enqueue(label, task) {
        if (this.queue.pending > 20) {
            this.logger?.debug(`[memory] utility queue busy; skipping ${label}`);
            return;
        }
        this.queue.add(task, label).catch(error => {
            this.logger?.debug(`[memory] ${label} task failed: ${error.message}`);
        });
    }

    close() {
        this.queue.close();
    }
}

module.exports = { UtilityTasks };
