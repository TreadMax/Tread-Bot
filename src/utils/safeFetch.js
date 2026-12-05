'use strict';

// SSRF-safe fetch helpers. Every URL that is influenced by a user (search
// links, shorten, media URLs) must pass assertPublicUrl before it is fetched.
// Redirects are followed manually so each hop is re-validated.

const dns = require('node:dns').promises;
const net = require('node:net');

class SsrfError extends Error {
    constructor(message) {
        super(message);
        this.name = 'SsrfError';
        this.code = 'SSRF_BLOCKED';
    }
}

class HttpError extends Error {
    constructor(message, { status, body, url, headers } = {}) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        this.body = body;
        this.url = url;
        this.headers = headers;
        this.code = `HTTP_${status}`;
    }
}

function normalizeHost(host) {
    return String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function parseIpv4(ip) {
    const parts = String(ip).split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    return parts;
}

function isPrivateIpv4(ip) {
    const parts = parseIpv4(ip);
    if (!parts) return false; // not an IPv4 literal
    const [a, b, c] = parts;
    if (a === 0) return true;                       // 0.0.0.0/8
    if (a === 10) return true;                      // 10/8
    if (a === 127) return true;                     // loopback
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true;        // link-local + metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && c === 0) return true;
    if (a === 192 && b === 0 && c === 2) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;                      // multicast + reserved
    return false;
}

function isPrivateIpv6(ip) {
    const text = String(ip).toLowerCase().split('%')[0];
    if (text === '::' || text === '::1') return true;
    if (text.startsWith('fe8') || text.startsWith('fe9') || text.startsWith('fea') || text.startsWith('feb')) return true; // fe80::/10
    if (text.startsWith('fc') || text.startsWith('fd')) return true; // ULA
    if (text.startsWith('ff')) return true; // multicast
    if (text.startsWith('2001:db8')) return true; // documentation

    const mapped = text.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIpv4(mapped[1]);

    // 6to4 (2002:xxxx:xxxx::) embeds an IPv4 address in the next 32 bits.
    const sixToFour = text.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4})/);
    if (sixToFour) {
        const high = parseInt(sixToFour[1], 16);
        const low = parseInt(sixToFour[2], 16);
        return isPrivateIpv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
    }
    return false;
}

function isPrivateIp(ip) {
    if (!ip) return true;
    if (net.isIPv4(ip)) return isPrivateIpv4(ip);
    if (net.isIPv6(ip)) return isPrivateIpv6(ip);
    return false;
}

function hostMatches(host, allowed) {
    const h = normalizeHost(host);
    const a = normalizeHost(allowed);
    return h === a || h.endsWith(`.${a}`);
}

async function resolveHost(hostname, lookup = dns.lookup) {
    if (net.isIP(hostname)) {
        return [{ address: hostname, family: net.isIPv6(hostname) ? 6 : 4 }];
    }
    const records = await lookup(hostname, { all: true, verbatim: true });
    if (Array.isArray(records)) return records;
    return [records];
}

/**
 * Returns the parsed URL if it is a public http(s) URL. Throws SsrfError
 * otherwise. `lookup` is injectable for tests.
 */
async function assertPublicUrl(input, options = {}) {
    const {
        lookup = dns.lookup,
        allowHosts = null,
        allowHttp = false,
        allowPrivate = false
    } = options;

    let url;
    try {
        url = input instanceof URL ? new URL(input.toString()) : new URL(String(input));
    } catch (_) {
        throw new SsrfError('الرابط غير صالح');
    }

    if (!['http:', 'https:'].includes(url.protocol)) throw new SsrfError('الرابط لازم يبدأ بـ http أو https');
    if (url.protocol === 'http:' && !allowHttp) throw new SsrfError('الرابط لازم يكون https');
    if (url.username || url.password) throw new SsrfError('الرابط فيه بيانات دخول ودا مرفوض');

    const hostname = normalizeHost(url.hostname);
    if (!hostname) throw new SsrfError('الرابط بدون عنوان');
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.internal')) {
        throw new SsrfError('العنوان دا داخلي ومرفوض');
    }
    if (allowHosts && allowHosts.length && !allowHosts.some(host => hostMatches(hostname, host))) {
        throw new SsrfError('الموقع دا غير مسموح');
    }

    const addresses = await resolveHost(hostname, lookup);
    if (!addresses.length) throw new SsrfError('ما قدرت أتحقق من عنوان الموقع');
    for (const record of addresses) {
        if (!allowPrivate && isPrivateIp(record.address)) {
            throw new SsrfError('العنوان دا داخلي ومرفوض');
        }
    }
    return url;
}

async function readBodyLimited(response, maxBytes) {
    if (!response || !response.body) return '';
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
                throw new Error(`response exceeds ${maxBytes} bytes`);
            }
            chunks.push(Buffer.from(value));
        }
    } finally {
        try { reader.releaseLock(); } catch (_) { /* ignore */ }
    }
    return Buffer.concat(chunks).toString('utf8');
}

async function safeFetch(input, options = {}) {
    const {
        method = 'GET',
        headers = {},
        body,
        timeoutMs = 15000,
        maxBytes = 2 * 1024 * 1024,
        maxRedirects = 3,
        lookup = dns.lookup,
        allowHosts = null,
        allowHttp = false,
        allowPrivate = false,
        fetchImpl = globalThis.fetch
    } = options;

    if (typeof fetchImpl !== 'function') throw new Error('fetch is not available');

    let current = await assertPublicUrl(input, { lookup, allowHosts, allowHttp, allowPrivate });
    let currentMethod = method;
    let currentBody = body;

    for (let redirects = 0; redirects <= maxRedirects; redirects++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const onAbort = () => controller.abort();
        if (options.signal) {
            if (options.signal.aborted) controller.abort();
            else options.signal.addEventListener('abort', onAbort, { once: true });
        }

        let response;
        try {
            response = await fetchImpl(current.toString(), {
                method: currentMethod,
                headers,
                body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
                redirect: 'manual',
                signal: controller.signal
            });
        } catch (error) {
            if (error && (error.name === 'AbortError' || error.code === 'ABORT_ERR')) {
                throw new HttpError('انتهى وقت الطلب', { status: 408, url: current.toString() });
            }
            throw error;
        } finally {
            clearTimeout(timer);
            if (options.signal) options.signal.removeEventListener('abort', onAbort);
        }

        if ([301, 302, 303, 307, 308].includes(response.status)) {
            const location = response.headers.get('location');
            if (!location) throw new HttpError('redirect without location', { status: response.status, url: current.toString() });
            const next = new URL(location, current);
            current = await assertPublicUrl(next, { lookup, allowHosts, allowHttp, allowPrivate });
            if (response.status === 303) {
                currentMethod = 'GET';
                currentBody = undefined;
            }
            continue;
        }

        const text = await readBodyLimited(response, maxBytes);
        return {
            ok: response.ok,
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            url: current.toString(),
            text,
            json() {
                return JSON.parse(text);
            }
        };
    }

    throw new HttpError('too many redirects', { status: 310, url: current.toString() });
}

async function safeFetchJson(input, options = {}) {
    const response = await safeFetch(input, options);
    if (!response.ok) {
        throw new HttpError(`HTTP ${response.status}`, {
            status: response.status,
            body: response.text.slice(0, 1000),
            url: response.url,
            headers: response.headers
        });
    }
    try {
        return response.json();
    } catch (_) {
        throw new HttpError('invalid JSON response', { status: response.status, body: response.text.slice(0, 500), url: response.url });
    }
}

module.exports = {
    SsrfError,
    HttpError,
    isPrivateIp,
    isPrivateIpv4,
    isPrivateIpv6,
    assertPublicUrl,
    safeFetch,
    safeFetchJson,
    normalizeHost,
    hostMatches
};
