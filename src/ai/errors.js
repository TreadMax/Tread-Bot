'use strict';

// Error taxonomy. The failover policy depends on these categories: retrying
// an invalid key forever is worse than replying with a clear error.

const CATEGORY = Object.freeze({
    AUTH: 'auth',
    PERMISSION: 'permission',
    NOT_FOUND: 'not_found',
    TIMEOUT: 'timeout',
    RATE_LIMIT: 'rate_limit',
    QUOTA: 'quota',
    SERVER: 'server',
    NETWORK: 'network',
    INVALID_REQUEST: 'invalid_request',
    CONTEXT_LENGTH: 'context_length',
    CANCELLED: 'cancelled',
    CONFIG: 'config',
    NO_PROVIDER: 'no_provider',
    UNKNOWN: 'unknown'
});

const RETRYABLE = new Set([
    CATEGORY.TIMEOUT,
    CATEGORY.RATE_LIMIT,
    CATEGORY.SERVER,
    CATEGORY.NETWORK
]);

class AIError extends Error {
    constructor(message, options = {}) {
        super(message);
        this.name = 'AIError';
        this.category = options.category || CATEGORY.UNKNOWN;
        this.status = options.status || 0;
        this.provider = options.provider || '';
        this.model = options.model || '';
        this.retryable = options.retryable !== undefined ? options.retryable : RETRYABLE.has(this.category);
        this.retryAfterMs = Number(options.retryAfterMs) || 0;
        this.bodySnippet = options.bodySnippet ? String(options.bodySnippet).slice(0, 500) : '';
        this.cause = options.cause;
        this.attempts = options.attempts;
        this.retryAt = options.retryAt;
        this.code = options.code || this.category;
    }

    toJSON() {
        return {
            name: this.name,
            message: this.message,
            category: this.category,
            status: this.status,
            provider: this.provider,
            model: this.model,
            retryable: this.retryable,
            retryAfterMs: this.retryAfterMs,
            bodySnippet: this.bodySnippet
        };
    }
}

class AIServiceError extends AIError {
    constructor(message, { attempts = [], cause } = {}) {
        super(message, { category: CATEGORY.NO_PROVIDER, cause });
        this.name = 'AIServiceError';
        this.attempts = attempts;
    }
}

function parseRetryAfter(headers) {
    if (!headers) return 0;
    const value = typeof headers.get === 'function'
        ? headers.get('retry-after')
        : (headers['retry-after'] || headers['Retry-After']);
    if (!value) return 0;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
    return 0;
}

function bodyToText(body) {
    if (!body) return '';
    if (typeof body === 'string') return body;
    try {
        return JSON.stringify(body);
    } catch (_) {
        return String(body);
    }
}

function quotaHint(text) {
    const value = String(text || '').toLowerCase();
    return /insufficient_quota|quota|billing|credit|余额|额度|配额|exceeded your current quota|out of credits/.test(value);
}

function contextHint(text) {
    return /context[_ ]length|maximum context|too many tokens|token limit|context window|reduce the length/.test(String(text || '').toLowerCase());
}

function responseHint(text) {
    return /\/v1\/responses|use responses|responses api|not supported for chat|please use .*responses/.test(String(text || '').toLowerCase());
}

function classifyStatus(status, body = '') {
    const text = bodyToText(body);
    if (status === 401) return CATEGORY.AUTH;
    if (status === 403) return CATEGORY.PERMISSION;
    if (status === 404) return CATEGORY.NOT_FOUND;
    if (status === 408) return CATEGORY.TIMEOUT;
    if (status === 429) return quotaHint(text) ? CATEGORY.QUOTA : CATEGORY.RATE_LIMIT;
    if (status === 400 || status === 413 || status === 422) {
        return contextHint(text) ? CATEGORY.CONTEXT_LENGTH : CATEGORY.INVALID_REQUEST;
    }
    if (status >= 500) return CATEGORY.SERVER;
    if (status >= 400) return CATEGORY.INVALID_REQUEST;
    return CATEGORY.UNKNOWN;
}

function networkCode(error) {
    return String(error?.code || error?.cause?.code || error?.errno || '').toUpperCase();
}

const NETWORK_CODES = new Set([
    'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT',
    'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET'
]);

/**
 * Normalise provider/SDK/network errors into AIError. `defaults` may carry
 * provider/model/status/headers/body explicitly.
 */
function classifyError(error, defaults = {}) {
    if (error instanceof AIError) {
        if (!error.provider && defaults.provider) error.provider = defaults.provider;
        if (!error.model && defaults.model) error.model = defaults.model;
        return error;
    }

    const status = Number(
        defaults.status ||
        error?.status ||
        error?.statusCode ||
        error?.response?.status ||
        (typeof error?.code === 'number' ? error.code : 0)
    ) || 0;
    const body = defaults.body || error?.body || error?.response?.data || error?.errorDetails || '';
    const bodyText = bodyToText(body);
    const message = String(error?.message || error || 'unknown error');
    const code = networkCode(error);

    if (error?.name === 'AbortError' || error?.name === 'TimeoutError' || code === 'ABORT_ERR') {
        return new AIError('AI request timed out', {
            category: CATEGORY.TIMEOUT,
            ...defaults,
            cause: error
        });
    }

    if (status) {
        const category = classifyStatus(status, bodyText || message);
        return new AIError(message.slice(0, 300), {
            category,
            status,
            ...defaults,
            retryAfterMs: defaults.retryAfterMs || parseRetryAfter(defaults.headers),
            bodySnippet: bodyText,
            cause: error
        });
    }

    if (NETWORK_CODES.has(code) || /fetch failed|network|socket hang up|getaddrinfo|connection (?:refused|reset)/i.test(message)) {
        return new AIError(message.slice(0, 300), {
            category: CATEGORY.NETWORK,
            ...defaults,
            cause: error
        });
    }

    if (/api key|unauthorized|invalid key|无效的令牌|authentication/i.test(message)) {
        return new AIError(message.slice(0, 300), { category: CATEGORY.AUTH, ...defaults, cause: error });
    }

    if (/model not found|invalid model|no available channel|unknown model/i.test(message)) {
        return new AIError(message.slice(0, 300), { category: CATEGORY.NOT_FOUND, ...defaults, cause: error });
    }

    return new AIError(message.slice(0, 300), { category: CATEGORY.UNKNOWN, ...defaults, cause: error });
}

function isRetryable(category) {
    return RETRYABLE.has(category);
}

function friendlyMessage(category, lang = 'ar') {
    const ar = {
        [CATEGORY.AUTH]: 'إعدادات الذكاء الاصطناعي فيها مشكلة (مفتاح غير صالح). المالك لازم يراجع الإعدادات.',
        [CATEGORY.PERMISSION]: 'المزود رفض الوصول للحساب. راجع صلاحيات المفتاح مع المالك.',
        [CATEGORY.NOT_FOUND]: 'موديل الذكاء الاصطناعي غير متاح حاليًا. جرب تاني بعد شوية.',
        [CATEGORY.TIMEOUT]: 'الرد اتأخر شديد. جرب سؤالك تاني بعد لحظة.',
        [CATEGORY.RATE_LIMIT]: 'ضغط على الخدمة شوية. جرب تاني بعد دقيقة.',
        [CATEGORY.QUOTA]: 'رصيد الذكاء الاصطناعي خلص. المالك لازم يراجع حساب المزود.',
        [CATEGORY.SERVER]: 'خدمة الذكاء الاصطناعي عندها مشكلة مؤقتة. جرب تاني بعد شوية.',
        [CATEGORY.NETWORK]: 'ما قدرت أوصل لخدمة الذكاء الاصطناعي. جرب تاني بعد شوية.',
        [CATEGORY.INVALID_REQUEST]: 'الطلب دا ما قدرت أرسلو للموديل. جرب صيغة تانية.',
        [CATEGORY.CONTEXT_LENGTH]: 'المحادثة طويلة شديد على الموديل. جرب !reset وابدأ من جديد.',
        [CATEGORY.NO_PROVIDER]: 'كل مزودي الذكاء الاصطناعي مشغولين أو فيهم مشكلة هسي. جرب تاني بعد شوية.',
        [CATEGORY.CONFIG]: 'الذكاء الاصطناعي ما متظبط على السيرفر. راجع إعدادات المالك.',
        [CATEGORY.CANCELLED]: 'الطلب اتلغى.',
        [CATEGORY.UNKNOWN]: 'حصلت مشكلة غير متوقعة. جرب تاني بعد شوية.'
    };
    const en = {
        [CATEGORY.AUTH]: 'The AI provider key is invalid. The owner needs to fix the configuration.',
        [CATEGORY.PERMISSION]: 'The provider denied access. Check the key permissions.',
        [CATEGORY.NOT_FOUND]: 'That AI model is not available right now.',
        [CATEGORY.TIMEOUT]: 'The AI took too long. Try again in a moment.',
        [CATEGORY.RATE_LIMIT]: 'The AI service is busy. Try again in a minute.',
        [CATEGORY.QUOTA]: 'The AI quota is exhausted. The owner needs to check the provider account.',
        [CATEGORY.SERVER]: 'The AI service has a temporary problem. Try again shortly.',
        [CATEGORY.NETWORK]: 'Could not reach the AI service. Try again shortly.',
        [CATEGORY.INVALID_REQUEST]: 'The request could not be processed. Try rephrasing it.',
        [CATEGORY.CONTEXT_LENGTH]: 'This conversation is too long for the model. Try !reset.',
        [CATEGORY.NO_PROVIDER]: 'All AI providers are unavailable right now. Try again shortly.',
        [CATEGORY.CONFIG]: 'AI is not configured on this server.',
        [CATEGORY.CANCELLED]: 'Request cancelled.',
        [CATEGORY.UNKNOWN]: 'Something unexpected happened. Try again shortly.'
    };
    return (lang === 'en' ? en : ar)[category] || (lang === 'en' ? en.unknown : ar.unknown);
}

module.exports = {
    AIError,
    AIServiceError,
    CATEGORY,
    classifyStatus,
    classifyError,
    isRetryable,
    friendlyMessage,
    parseRetryAfter,
    responseHint,
    quotaHint,
    contextHint,
    bodyToText,
    RETRYABLE
};
