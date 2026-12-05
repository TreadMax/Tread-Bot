'use strict';

function stripControlChars(text) {
    return String(text || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function normalizeWhitespace(text) {
    return stripControlChars(text).replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
}

function normalizeForMatch(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[ً-ٰٟۖ-ۭ]/g, '') // Arabic diacritics
        .replace(/[إأآا]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function truncate(text, max) {
    const value = String(text || '');
    if (value.length <= max) return value;
    if (max <= 1) return value.slice(0, max);
    return value.slice(0, max - 1) + '…';
}

function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Split a long AI reply into WhatsApp-friendly chunks. Prefers paragraph
 * breaks, then sentence boundaries, then a hard cut. Never returns empty
 * chunks and never drops text.
 */
function splitMessage(text, limit = 3500) {
    const value = normalizeWhitespace(text);
    if (!value) return [];
    if (value.length <= limit) return [value];

    const chunks = [];
    let remaining = value;

    while (remaining.length > limit) {
        let cut = -1;
        const window = remaining.slice(0, limit + 1);
        const paragraph = window.lastIndexOf('\n\n');
        if (paragraph > limit * 0.4) cut = paragraph;
        if (cut === -1) {
            const line = window.lastIndexOf('\n');
            if (line > limit * 0.4) cut = line;
        }
        if (cut === -1) {
            const sentence = Math.max(
                window.lastIndexOf('. '),
                window.lastIndexOf('؟ '),
                window.lastIndexOf('! '),
                window.lastIndexOf('، ')
            );
            if (sentence > limit * 0.4) cut = sentence + 1;
        }
        if (cut === -1) cut = limit;

        const chunk = remaining.slice(0, cut).trim();
        if (chunk) chunks.push(chunk);
        remaining = remaining.slice(cut).trim();
    }

    if (remaining) chunks.push(remaining);
    return chunks;
}

function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = n / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

function hashText(text) {
    // Small, dependency-free FNV-1a hash. Not security sensitive.
    let hash = 0x811c9dc5;
    const value = String(text || '');
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16);
}

const URL_REGEX = /https?:\/\/[^\s<>"'`]+/gi;

function extractUrls(text) {
    const matches = String(text || '').match(URL_REGEX) || [];
    return matches.map(url => url.replace(/[)\]}>.,;:!?،؛]+$/u, ''));
}

function containsLink(text) {
    return extractUrls(text).length > 0;
}

module.exports = {
    stripControlChars,
    normalizeWhitespace,
    normalizeForMatch,
    truncate,
    escapeRegExp,
    splitMessage,
    formatBytes,
    hashText,
    extractUrls,
    containsLink
};
