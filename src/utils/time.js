'use strict';

const UNIT_MS = {
    s: 1000,
    sec: 1000,
    secs: 1000,
    second: 1000,
    seconds: 1000,
    ثانية: 1000,
    ثانيه: 1000,
    ثواني: 1000,
    m: 60 * 1000,
    min: 60 * 1000,
    mins: 60 * 1000,
    minute: 60 * 1000,
    minutes: 60 * 1000,
    دقيقة: 60 * 1000,
    دقيقه: 60 * 1000,
    دقائق: 60 * 1000,
    دقايق: 60 * 1000,
    h: 60 * 60 * 1000,
    hr: 60 * 60 * 1000,
    hrs: 60 * 60 * 1000,
    hour: 60 * 60 * 1000,
    hours: 60 * 60 * 1000,
    ساعة: 60 * 60 * 1000,
    ساعه: 60 * 60 * 1000,
    ساعات: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    day: 24 * 60 * 60 * 1000,
    days: 24 * 60 * 60 * 1000,
    يوم: 24 * 60 * 60 * 1000,
    أيام: 24 * 60 * 60 * 1000,
    ايام: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
    week: 7 * 24 * 60 * 60 * 1000,
    weeks: 7 * 24 * 60 * 60 * 1000,
    أسبوع: 7 * 24 * 60 * 60 * 1000,
    اسبوع: 7 * 24 * 60 * 60 * 1000
};

function unitMs(unit) {
    const key = String(unit || '').trim().toLowerCase();
    return UNIT_MS[key] || UNIT_MS[unit] || 0;
}

/**
 * Parse duration strings like "10m", "1h30m", "2 days", "٥ دقائق".
 * Returns milliseconds or null. Arabic-Indic digits are converted first.
 */
function parseDuration(input) {
    if (input === undefined || input === null) return null;
    let text = String(input).trim();
    if (!text) return null;
    text = text.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    text = text.replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

    const token = /(\d+(?:\.\d+)?)\s*([A-Za-z؀-ۿ]+)/gu;
    let total = 0;
    let matched = false;
    let match;
    while ((match = token.exec(text)) !== null) {
        const amount = Number.parseFloat(match[1]);
        const ms = unitMs(match[2]);
        if (!ms || !Number.isFinite(amount) || amount < 0) return null;
        total += amount * ms;
        matched = true;
    }
    if (!matched) return null;
    return total > 0 ? Math.round(total) : null;
}

function formatDuration(ms, lang = 'ar') {
    const total = Math.max(0, Math.round(Number(ms) || 0));
    const days = Math.floor(total / 86400000);
    const hours = Math.floor((total % 86400000) / 3600000);
    const minutes = Math.floor((total % 3600000) / 60000);
    const seconds = Math.floor((total % 60000) / 1000);
    const parts = [];
    if (days) parts.push(lang === 'ar' ? `${days} يوم` : `${days}d`);
    if (hours) parts.push(lang === 'ar' ? `${hours} ساعة` : `${hours}h`);
    if (minutes) parts.push(lang === 'ar' ? `${minutes} دقيقة` : `${minutes}m`);
    if (seconds && !days && !hours) parts.push(lang === 'ar' ? `${seconds} ثانية` : `${seconds}s`);
    return parts.length ? parts.join(' ') : (lang === 'ar' ? 'أقل من ثانية' : 'less than a second');
}

function formatTime(date = new Date(), timeZone = 'Africa/Khartoum', locale = 'ar-SD') {
    try {
        return new Intl.DateTimeFormat(locale, {
            timeZone,
            hour: '2-digit',
            minute: '2-digit',
            hour12: true
        }).format(date);
    } catch (_) {
        return date.toISOString().slice(11, 16);
    }
}

function formatDate(date = new Date(), timeZone = 'Africa/Khartoum', locale = 'ar-SD') {
    try {
        return new Intl.DateTimeFormat(locale, {
            timeZone,
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        }).format(date);
    } catch (_) {
        return date.toISOString().slice(0, 10);
    }
}

function formatDateTime(date = new Date(), timeZone = 'Africa/Khartoum', locale = 'ar-SD') {
    return `${formatDate(date, timeZone, locale)} - ${formatTime(date, timeZone, locale)}`;
}

function isValidTimeZone(timeZone) {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
        return true;
    } catch (_) {
        return false;
    }
}

function zonedParts(date, timeZone) {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
    const parts = {};
    for (const part of formatter.formatToParts(date)) {
        if (part.type !== 'literal') parts[part.type] = Number(part.value);
    }
    return parts;
}

function zoneOffsetMs(date, timeZone) {
    const parts = zonedParts(date, timeZone);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    return asUtc - date.getTime();
}

/**
 * Convert a wall-clock time ("21:30") in a specific IANA time zone to a real
 * Date. If the time already passed today, it means tomorrow.
 */
function zonedClockToDate(clock, timeZone, now = new Date()) {
    const match = String(clock || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;

    const parts = zonedParts(now, timeZone);
    const build = (dayOffset) => {
        const utcGuess = Date.UTC(parts.year, parts.month - 1, parts.day + dayOffset, hours, minutes, 0);
        let result = new Date(utcGuess);
        for (let i = 0; i < 2; i++) {
            const offset = zoneOffsetMs(result, timeZone);
            result = new Date(utcGuess - offset);
        }
        return result;
    };

    let result = build(0);
    if (result.getTime() <= now.getTime()) result = build(1);
    return result;
}

/**
 * Parse a reminder time: a duration ("10m") or a clock time ("21:30").
 * Clock times in the past move to tomorrow.
 */
function parseWhen(input, now = new Date()) {
    const duration = parseDuration(input);
    if (duration) return new Date(now.getTime() + duration);

    const clock = String(input || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (clock) {
        const hours = Number(clock[1]);
        const minutes = Number(clock[2]);
        if (hours > 23 || minutes > 59) return null;
        const when = new Date(now);
        when.setHours(hours, minutes, 0, 0);
        if (when.getTime() <= now.getTime()) when.setDate(when.getDate() + 1);
        return when;
    }
    return null;
}

module.exports = {
    parseDuration,
    parseWhen,
    formatDuration,
    formatTime,
    formatDate,
    formatDateTime,
    isValidTimeZone,
    zonedClockToDate
};
