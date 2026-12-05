'use strict';

// Central configuration. Everything that reads process.env should go through
// this module when possible so validation, defaults and redaction stay in one
// place. Keep secrets in the returned object ONLY; never log the object.

const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');

function str(value, fallback = '') {
    if (value === undefined || value === null) return fallback;
    const trimmed = String(value).trim();
    return trimmed === '' ? fallback : trimmed;
}

function bool(value, fallback = false) {
    if (value === undefined || value === null || value === '') return fallback;
    const v = String(value).trim().toLowerCase();
    if (['1', 'true', 'yes', 'on', 'y'].includes(v)) return true;
    if (['0', 'false', 'no', 'off', 'n'].includes(v)) return false;
    return fallback;
}

function int(value, fallback, min = -Infinity, max = Infinity) {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

function float(value, fallback, min = -Infinity, max = Infinity) {
    const n = Number.parseFloat(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
}

function csv(value) {
    return String(value || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
}

function safeUrl(value, fallback, warnings, label) {
    const raw = str(value, fallback);
    try {
        const url = new URL(raw);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocol must be http(s)');
        return url.toString().replace(/\/+$/, '');
    } catch (error) {
        warnings.push(`${label} is not a valid URL; using ${fallback} (${error.message})`);
        return fallback;
    }
}

function packageVersion() {
    try {
        return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '0.0.0';
    } catch (_) {
        return '0.0.0';
    }
}

const PROVIDER_IDS = ['gpt', 'deepseek', 'gemini'];
const PROVIDER_ALIASES = {
    gpt: 'gpt', sol: 'gpt', 'gpt-6.2-sol': 'gpt', openai: 'gpt',
    deepseek: 'deepseek', flash: 'deepseek', 'deepseek-v4.1-flash': 'deepseek',
    gemini: 'gemini', google: 'gemini'
};

function normalizeProviderId(value) {
    const key = String(value || '').trim().toLowerCase();
    return PROVIDER_ALIASES[key] || null;
}

/**
 * Pure config builder (no dotenv, no side effects). `env` defaults to
 * process.env, but tests pass plain objects.
 */
function buildConfig(env = process.env) {
    const warnings = [];

    const dataDir = path.resolve(ROOT, str(env.DATA_DIR, 'data'));
    const backupDir = path.resolve(ROOT, str(env.BACKUP_DIR, 'backups'));
    const logDir = path.resolve(ROOT, str(env.LOG_DIR, 'logs'));
    const downloadsDir = path.resolve(ROOT, str(env.DOWNLOADS_DIR, 'downloads'));
    const authDir = path.resolve(ROOT, str(env.WHATSAPP_AUTH_DIR, 'baileys_auth'));

    const agentRouterKey = str(env.AGENTROUTER_API_KEY);
    const geminiKey = str(env.GEMINI_API_KEY);
    const agentRouterBaseUrl = safeUrl(
        env.AGENTROUTER_BASE_URL,
        'https://agentrouter.org/v1',
        warnings,
        'AGENTROUTER_BASE_URL'
    );

    const transportFor = (id, fallback) => {
        const raw = str(env[`AGENTROUTER_${id.toUpperCase()}_TRANSPORT`], fallback).toLowerCase();
        return ['chat', 'responses', 'anthropic'].includes(raw) ? raw : fallback;
    };

    const providers = {
        gpt: {
            id: 'gpt',
            kind: 'agentrouter',
            label: 'GPT-6.2 Sol',
            model: str(env.AGENTROUTER_GPT_MODEL, 'gpt-6.2-sol'),
            baseUrl: agentRouterBaseUrl,
            apiKey: agentRouterKey,
            transport: transportFor('gpt', 'responses'),
            priority: 1,
            enabled: Boolean(agentRouterKey),
            capabilities: {
                text: true,
                vision: bool(env.AGENTROUTER_GPT_VISION, true),
                audio: false,
                pdf: false
            }
        },
        deepseek: {
            id: 'deepseek',
            kind: 'agentrouter',
            label: 'DeepSeek V4.1 Flash',
            model: str(env.AGENTROUTER_DEEPSEEK_MODEL, 'deepseek-v4.1-flash'),
            baseUrl: agentRouterBaseUrl,
            apiKey: agentRouterKey,
            transport: transportFor('deepseek', 'chat'),
            priority: 2,
            enabled: Boolean(agentRouterKey),
            capabilities: {
                text: true,
                vision: bool(env.AGENTROUTER_DEEPSEEK_VISION, false),
                audio: false,
                pdf: false
            }
        },
        gemini: {
            id: 'gemini',
            kind: 'gemini',
            label: 'Gemini',
            model: str(env.GEMINI_MODEL, 'gemini-3.5-flash'),
            baseUrl: '',
            apiKey: geminiKey,
            transport: 'sdk',
            priority: 3,
            enabled: Boolean(geminiKey),
            capabilities: {
                text: true,
                vision: true,
                audio: true,
                pdf: true
            }
        }
    };

    const primaryRaw = str(env.AI_PRIMARY_PROVIDER, 'gpt');
    const primaryProvider = normalizeProviderId(primaryRaw) || 'gpt';
    if (primaryProvider !== normalizeProviderId(primaryRaw)) {
        warnings.push(`AI_PRIMARY_PROVIDER="${primaryRaw}" is unknown; using gpt`);
    }

    const maxMessages = int(env.MEMORY_MAX_MESSAGES, 20, 4, 200);
    const config = {
        root: ROOT,
        botName: str(env.BOT_NAME, 'Tread'),
        version: packageVersion(),
        env: str(env.NODE_ENV, 'development'),
        isProd: str(env.NODE_ENV, 'development') === 'production',
        timezone: str(env.TZ, 'Africa/Khartoum'),
        defaultLanguage: str(env.DEFAULT_LANGUAGE, 'ar').toLowerCase() === 'en' ? 'en' : 'ar',

        ownerIds: csv(env.OWNER_ID),
        adminIds: csv(env.ADMIN_IDS),
        pairingPhone: String(env.PAIRING_PHONE || '').replace(/\D/g, ''),

        commandPrefix: str(env.COMMAND_PREFIX, '!').slice(0, 3) || '!',
        maintenance: bool(env.MAINTENANCE_MODE, false),

        whatsapp: {
            authDir,
            maxMessageAgeSeconds: int(env.MAX_MESSAGE_AGE_SECONDS, 120, 0, 86400),
            cooldownMs: int(env.AI_COOLDOWN_MS, 2000, 0, 120000),
            reconnectMaxMs: int(env.RECONNECT_MAX_MS, 30000, 1000, 300000),
            groupTrigger: ['mention', 'mention_or_reply', 'all'].includes(str(env.GROUP_TRIGGER, 'mention_or_reply'))
                ? str(env.GROUP_TRIGGER, 'mention_or_reply')
                : 'mention_or_reply',
            syncFullHistory: bool(env.SYNC_FULL_HISTORY, false)
        },

        ai: {
            enabled: false,
            primaryProvider,
            autoSwitch: bool(env.AI_AUTO_SWITCH, true),
            fallbackEnabled: bool(env.AI_FALLBACK_ENABLED, true),
            retryCount: int(env.AI_RETRY_COUNT, 2, 0, 6),
            retryBaseMs: int(env.AI_RETRY_BASE_MS, 700, 50, 10000),
            timeoutMs: int(env.AI_TIMEOUT_MS, 60000, 5000, 300000),
            cooldownBaseMs: int(env.AI_COOLDOWN_BASE_MS, 30000, 1000, 600000),
            cooldownMaxMs: int(env.AI_COOLDOWN_MAX_MS, 1800000, 60000, 86400000),
            maxOutputTokens: int(env.AI_MAX_OUTPUT_TOKENS, 1200, 64, 8192),
            utilityMaxOutputTokens: int(env.AI_UTILITY_MAX_TOKENS, 400, 32, 4096),
            temperature: float(env.AI_TEMPERATURE, 0.7, 0, 2),
            contextMaxChars: int(env.AI_CONTEXT_MAX_CHARS, 24000, 2000, 200000),
            historyMaxMessages: maxMessages,
            autoTransportFallback: bool(env.AGENTROUTER_AUTO_TRANSPORT, true),
            providers
        },

        memory: {
            persist: bool(env.MEMORY_PERSIST, true),
            maxMessages,
            maxThreads: int(env.MEMORY_MAX_THREADS, 500, 10, 100000),
            ttlHours: int(env.MEMORY_TTL_HOURS, 168, 0, 87600),
            factTtlHours: int(env.MEMORY_FACT_TTL_HOURS, 0, 0, 87600),
            maxFactsPerUser: int(env.MEMORY_MAX_FACTS, 120, 10, 2000),
            extractionEnabled: bool(env.MEMORY_EXTRACTION_ENABLED, true),
            aiExtraction: bool(env.MEMORY_AI_EXTRACTION, true),
            extractionEvery: int(env.MEMORY_EXTRACTION_EVERY, 10, 2, 100),
            summarizeAfter: int(env.MEMORY_SUMMARIZE_AFTER, 30, 10, 500),
            summaryMaxChars: int(env.MEMORY_SUMMARY_MAX_CHARS, 1200, 200, 6000)
        },

        storage: {
            dataDir,
            backupDir,
            logDir,
            downloadsDir,
            backupKeep: int(env.BACKUP_KEEP, 10, 1, 100),
            auditKeep: int(env.AUDIT_KEEP, 5000, 100, 100000)
        },

        security: {
            maxInputChars: int(env.MAX_INPUT_CHARS, 8000, 200, 50000),
            commandRateLimit: int(env.COMMAND_RATE_LIMIT, 10, 1, 100),
            commandRateWindowMs: int(env.COMMAND_RATE_WINDOW_MS, 60000, 1000, 600000),
            aiRateLimit: int(env.AI_RATE_LIMIT, 15, 1, 200),
            aiRateWindowMs: int(env.AI_RATE_WINDOW_MS, 60000, 1000, 600000),
            mediaRateLimit: int(env.MEDIA_RATE_LIMIT, 5, 1, 100),
            mediaRateWindowMs: int(env.MEDIA_RATE_WINDOW_MS, 60000, 1000, 600000),
            maxUrlLength: int(env.MAX_URL_LENGTH, 2048, 64, 8192)
        },

        media: {
            maxMb: int(env.DL_MAX_MB, 64, 1, 512),
            maxImageMb: int(env.IMAGE_MAX_MB, 20, 1, 100),
            maxAudioMb: int(env.AUDIO_MAX_MB, 20, 1, 100),
            maxDocumentMb: int(env.PDF_MAX_MB, 20, 1, 100),
            concurrency: int(env.DL_CONCURRENCY, 2, 1, 10),
            timeoutMs: int(env.DL_TIMEOUT_MS, 180000, 10000, 900000),
            ffmpegTimeoutMs: int(env.FFMPEG_TIMEOUT_MS, 120000, 5000, 900000),
            staleJobHours: int(env.DL_STALE_JOB_HOURS, 6, 1, 168),
            progressEveryMs: int(env.DL_PROGRESS_EVERY_MS, 5000, 1000, 60000)
        },

        integrations: {
            searchProvider: str(env.SEARCH_PROVIDER, '').toLowerCase(),
            braveKey: str(env.BRAVE_SEARCH_API_KEY),
            tavilyKey: str(env.TAVILY_API_KEY),
            removeBgKey: str(env.REMOVEBG_API_KEY),
            lyricsBaseUrl: str(env.LYRICS_API_URL, 'https://api.lyrics.ovh/v1').replace(/\/+$/, ''),
            dictionaryBaseUrl: str(env.DICTIONARY_API_URL, 'https://api.dictionaryapi.dev/api/v2/entries/en').replace(/\/+$/, ''),
            wikipediaBaseUrl: str(env.WIKIPEDIA_API_URL, 'https://{lang}.wikipedia.org/w/api.php'),
            weatherBaseUrl: str(env.WEATHER_API_URL, 'https://api.open-meteo.com/v1').replace(/\/+$/, ''),
            geocodeBaseUrl: str(env.GEOCODE_API_URL, 'https://geocoding-api.open-meteo.com/v1').replace(/\/+$/, ''),
            tinyUrlBaseUrl: str(env.TINYURL_API_URL, 'https://tinyurl.com/api-create.php').replace(/\/+$/, '')
        },

        logging: {
            level: str(env.LOG_LEVEL, 'info').toLowerCase(),
            toFile: bool(env.LOG_TO_FILE, true),
            maxBytes: int(env.LOG_MAX_BYTES, 5 * 1024 * 1024, 65536, 100 * 1024 * 1024),
            files: int(env.LOG_FILES, 3, 1, 20),
            debugTriggers: bool(env.DEBUG_TRIGGERS, false)
        },

        downloader: {
            binaryPath: str(env.YTDLP_PATH),
            cookiesFile: str(env.COOKIES_FILE),
            proxy: str(env.YTDLP_PROXY),
            updateMaxAgeMs: int(env.YTDLP_MAX_AGE_HOURS, 72, 1, 8760) * 3600 * 1000
        },

        warnings
    };

    config.ai.enabled = Object.values(providers).some(p => p.enabled);
    if (!config.ai.enabled) {
        warnings.push('No AI provider is configured (set GEMINI_API_KEY and/or AGENTROUTER_API_KEY). AI features will reply with a setup message.');
    }
    if (config.ownerIds.length === 0) {
        warnings.push('OWNER_ID is empty. Owner-only commands are disabled until an owner is configured.');
    }
    if (normalizeProviderId(primaryRaw) === null) {
        config.ai.primaryProvider = 'gpt';
    }
    config.ai.primaryProvider = primaryProvider;
    return config;
}

let cached = null;
function loadConfig() {
    if (!cached) cached = buildConfig(process.env);
    return cached;
}

function resetConfigForTests() {
    cached = null;
}

module.exports = {
    buildConfig,
    loadConfig,
    resetConfigForTests,
    normalizeProviderId,
    helpers: { str, bool, int, float, csv },
    PROVIDER_IDS
};
