'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function ensureDir(dir, mode) {
    fs.mkdirSync(dir, { recursive: true, ...(mode ? { mode } : {}) });
    return dir;
}

function atomicWriteFile(filePath, data, options = {}) {
    ensureDir(path.dirname(filePath));
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
        fs.writeFileSync(tmp, data, options);
        try {
            if (options.mode) fs.chmodSync(tmp, options.mode);
        } catch (_) { /* chmod is best effort on Windows */ }
        fs.renameSync(tmp, filePath);
        return true;
    } catch (error) {
        try { fs.rmSync(tmp, { force: true }); } catch (_) { /* ignore */ }
        throw error;
    }
}

function atomicWriteJson(filePath, value, options = {}) {
    return atomicWriteFile(filePath, JSON.stringify(value, null, 2) + '\n', {
        encoding: 'utf8',
        ...options
    });
}

function readJsonFile(filePath, fallback = null) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_) {
        return fallback;
    }
}

function readJsonFileStrict(filePath) {
    const text = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(text);
}

function timestampSlug(date = new Date()) {
    return date.toISOString().replace(/[:.]/g, '-');
}

function safeFileName(name, fallback = 'file') {
    const cleaned = String(name || '')
        .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
        .replace(/\.+$/g, '')
        .trim()
        .slice(0, 120);
    return cleaned || fallback;
}

function fileSize(filePath) {
    try {
        return fs.statSync(filePath).size;
    } catch (_) {
        return 0;
    }
}

function directorySize(dir) {
    let total = 0;
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
        return 0;
    }
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) total += directorySize(full);
        else if (entry.isFile()) total += fileSize(full);
    }
    return total;
}

function cleanupOldDirectories(dir, maxAgeMs, options = {}) {
    const keep = new Set(options.keep || []);
    const removed = [];
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
        return removed;
    }
    const now = Date.now();
    for (const entry of entries) {
        if (!entry.isDirectory() || keep.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        try {
            const stat = fs.statSync(full);
            if (now - stat.mtimeMs > maxAgeMs) {
                fs.rmSync(full, { recursive: true, force: true });
                removed.push(full);
            }
        } catch (_) { /* another job may have removed it */ }
    }
    return removed;
}

function tailFile(filePath, lines = 50, maxBytes = 200000) {
    let fd;
    try {
        const stat = fs.statSync(filePath);
        const start = Math.max(0, stat.size - maxBytes);
        const buffer = Buffer.alloc(stat.size - start);
        fd = fs.openSync(filePath, 'r');
        fs.readSync(fd, buffer, 0, buffer.length, start);
        return buffer.toString('utf8').split('\n').slice(-lines).join('\n');
    } catch (_) {
        return '';
    } finally {
        if (fd !== undefined) {
            try { fs.closeSync(fd); } catch (_) { /* ignore */ }
        }
    }
}

function tempDir(prefix = 'tread-') {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

module.exports = {
    ensureDir,
    atomicWriteFile,
    atomicWriteJson,
    readJsonFile,
    readJsonFileStrict,
    timestampSlug,
    safeFileName,
    fileSize,
    directorySize,
    cleanupOldDirectories,
    tailFile,
    tempDir
};
