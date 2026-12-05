'use strict';

const { CATEGORY, classifyError, isRetryable } = require('./errors');

class RetryManager {
    constructor({ maxRetries = 2, baseDelayMs = 700, maxDelayMs = 15000, sleep, random = Math.random, logger } = {}) {
        this.maxRetries = Math.max(0, maxRetries);
        this.baseDelayMs = Math.max(50, baseDelayMs);
        this.maxDelayMs = Math.max(this.baseDelayMs, maxDelayMs);
        this.sleep = sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
        this.random = random;
        this.logger = logger;
    }

    delayFor(error, attempt) {
        if (error && error.retryAfterMs > 0) return Math.min(this.maxDelayMs, error.retryAfterMs);
        const exponential = Math.min(this.maxDelayMs, this.baseDelayMs * Math.pow(2, attempt));
        // Full jitter avoids several chats retrying at the same instant.
        return Math.round(exponential * (0.75 + this.random() * 0.5));
    }

    async execute(task, options = {}) {
        const { providerId = '', onRetry = null } = options;
        let lastError = null;

        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
            try {
                return await task(attempt);
            } catch (rawError) {
                const error = classifyError(rawError, { provider: providerId });
                lastError = error;
                if (!isRetryable(error.category) || attempt >= this.maxRetries || error.category === CATEGORY.CANCELLED) {
                    throw error;
                }
                const delay = this.delayFor(error, attempt);
                if (this.logger) {
                    this.logger.debug(
                        `[ai] retry ${attempt + 1}/${this.maxRetries} for ${providerId || 'provider'} ` +
                        `in ${delay}ms after ${error.category}`
                    );
                }
                if (onRetry) onRetry({ attempt: attempt + 1, delay, error });
                await this.sleep(delay);
            }
        }
        throw lastError;
    }
}

module.exports = { RetryManager };
