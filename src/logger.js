'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { redactString, redactValue } = require('./security/redact');

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

function timestamp() {
    return new Date().toISOString();
}

function formatArgs(args) {
    return args.map(arg => {
        if (typeof arg === 'string') return redactString(arg);
        if (arg instanceof Error) return JSON.stringify(redactValue(arg));
        if (arg && typeof arg === 'object') {
            try {
                return JSON.stringify(redactValue(arg));
            } catch (_) {
                return redactString(String(arg));
            }
        }
        return String(arg);
    }).join(' ');
}

class Logger {
    constructor(options = {}) {
        this.levelName = LEVELS[options.level] !== undefined ? options.level : 'info';
        this.level = LEVELS[this.levelName] ?? LEVELS.info;
        this.bindings = options.bindings || {};
        this.toFile = options.toFile !== false && Boolean(options.logDir);
        this.logDir = options.logDir;
        this.filePath = this.logDir ? path.join(this.logDir, 'bot.log') : null;
        this.maxBytes = options.maxBytes || 5 * 1024 * 1024;
        this.files = options.files || 3;
        this._fileBroken = false;
        if (this.toFile) {
            try {
                fs.mkdirSync(this.logDir, { recursive: true });
            } catch (_) {
                this._fileBroken = true;
            }
        }
    }

    setLevel(level) {
        if (LEVELS[level] !== undefined) {
            this.levelName = level;
            this.level = LEVELS[level];
        }
    }

    child(bindings) {
        return new Logger({
            level: this.levelName,
            bindings: { ...this.bindings, ...bindings },
            logDir: this.logDir,
            toFile: this.toFile,
            maxBytes: this.maxBytes,
            files: this.files
        });
    }

    _rotateIfNeeded() {
        if (!this.filePath || this._fileBroken) return;
        try {
            const stat = fs.statSync(this.filePath);
            if (stat.size < this.maxBytes) return;
            for (let i = this.files - 1; i >= 1; i--) {
                const from = i === 1 ? this.filePath : `${this.filePath}.${i - 1}`;
                const to = `${this.filePath}.${i}`;
                if (fs.existsSync(from)) fs.renameSync(from, to);
            }
        } catch (error) {
            if (error.code !== 'ENOENT') this._fileBroken = true;
        }
    }

    _write(level, args) {
        if ((LEVELS[level] ?? 0) > this.level) return;
        const prefix = Object.keys(this.bindings).length
            ? ` ${Object.entries(this.bindings).map(([k, v]) => `${k}=${v}`).join(' ')}`
            : '';
        const line = `${timestamp()} ${level.toUpperCase()}${prefix} ${formatArgs(args)}`;
        const consoleFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
        try {
            consoleFn(line);
        } catch (_) { /* console may be unavailable in some hosts */ }

        if (!this.toFile || !this.filePath || this._fileBroken) return;
        try {
            this._rotateIfNeeded();
            fs.appendFileSync(this.filePath, line + '\n', 'utf8');
        } catch (_) {
            this._fileBroken = true;
        }
    }

    error(...args) { this._write('error', args); }
    warn(...args) { this._write('warn', args); }
    info(...args) { this._write('info', args); }
    debug(...args) { this._write('debug', args); }
}

let defaultLogger = null;

function createLogger(config) {
    const logging = config && config.logging ? config.logging : {};
    return new Logger({
        level: logging.level || 'info',
        logDir: config && config.storage ? config.storage.logDir : undefined,
        toFile: logging.toFile !== false,
        maxBytes: logging.maxBytes,
        files: logging.files
    });
}

function getLogger() {
    if (!defaultLogger) defaultLogger = new Logger({ level: 'info', toFile: false });
    return defaultLogger;
}

function setLogger(logger) {
    defaultLogger = logger;
}

module.exports = { Logger, createLogger, getLogger, setLogger, LEVELS };
