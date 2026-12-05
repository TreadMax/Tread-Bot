'use strict';

// Central redaction helpers. Logs and audit entries must never contain API
// keys, bearer tokens, cookies or full phone numbers.

const MASK = '[redacted]';

const SECRET_PATTERNS = [
    [/\b(sk-[A-Za-z0-9_-]{6,})\b/g, 'sk-[redacted]'],
    [/\b(AIza[0-9A-Za-z_-]{10,})\b/g, 'AIza[redacted]'],
    [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[redacted]'],
    [/((?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|pwd)\s*["']?\s*[:=]\s*["']?)[^\s"',;}]+/gi, '$1[redacted]'],
    [/(cookie\s*:\s*)[^\n\r]+/gi, '$1[redacted]'],
    [/(set-cookie\s*:\s*)[^\n\r]+/gi, '$1[redacted]']
];

function redactString(value) {
    let text = String(value === undefined || value === null ? '' : value);
    for (const [pattern, replacement] of SECRET_PATTERNS) {
        text = text.replace(pattern, replacement);
    }
    // Full WhatsApp JIDs / phone numbers. Keep the last 4 digits so an owner
    // can still recognise a chat while the full identifier stays private.
    text = text.replace(/\b(\d{8,15})(?=@(?:s\.whatsapp\.net|lid|g\.us))/g, (_, digits) => `***${digits.slice(-4)}`);
    return text;
}

function maskId(id) {
    const raw = String(id || '');
    if (!raw) return 'unknown';
    const digits = raw.replace(/\D/g, '');
    if (digits.length <= 4) return raw;
    return `***${digits.slice(-4)}`;
}

function redactValue(value, depth = 0) {
    if (depth > 6) return '[depth-limit]';
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return redactString(value);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (value instanceof Error) {
        return {
            name: value.name,
            message: redactString(value.message),
            code: value.code,
            status: value.status,
            category: value.category,
            stack: value.stack ? redactString(String(value.stack).split('\n').slice(0, 8).join('\n')) : undefined
        };
    }
    if (Array.isArray(value)) return value.slice(0, 50).map(item => redactValue(item, depth + 1));
    if (typeof value === 'object') {
        const out = {};
        for (const [key, item] of Object.entries(value)) {
            if (/^(apiKey|api_key|key|token|password|secret|cookie|authorization|auth)$/i.test(key)) {
                out[key] = item ? MASK : item;
            } else {
                out[key] = redactValue(item, depth + 1);
            }
        }
        return out;
    }
    return String(value);
}

module.exports = { redactString, redactValue, maskId };
