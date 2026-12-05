'use strict';

// Structured, zero-native-dependency storage.
//
// Why JSON and not SQLite? This bot is deployed on shared game panels
// (Katabump/Pterodactyl) where installing better-sqlite3 requires a compiler
// and Python. A crash there is a worse failure than losing SQL features. The
// store below is atomic, backed up, migrated and structured by collection;
// each collection is small enough for this workload (one WhatsApp account).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JsonStore } = require('./jsonStore');
const { ensureDir, atomicWriteJson, readJsonFileStrict, timestampSlug } = require('../utils/files');
const { redactValue } = require('../security/redact');

const SCHEMA_VERSION = 1;
const COLLECTION_NAMES = [
    'users', 'groups', 'histories', 'memories', 'settings', 'owners',
    'admins', 'warnings', 'blocked', 'aiStats', 'audit', 'tasks',
    'polls', 'commandStats', 'stats', 'meta'
];

let instance = null;

function createDatabase({ dataDir, backupDir, logger, botVersion = '2.0.0', debounceMs = 250, backupKeep = 10, auditKeep = 5000 }) {
    ensureDir(dataDir);
    const store = new JsonStore({ dir: dataDir, logger, debounceMs });

    const collections = {};
    for (const name of COLLECTION_NAMES) collections[name] = store.collection(name);
    const c = collections;

    const db = {
        store,
        collections: c,
        dataDir,
        backupDir,
        logger,
        botVersion,
        botStartedAt: new Date().toISOString(),

        getSetting(key, fallback = undefined) {
            const record = c.settings.get(key);
            return record === undefined ? fallback : record;
        },

        setSetting(key, value) {
            c.settings.set(key, value);
            return value;
        },

        deleteSetting(key) {
            return c.settings.delete(key);
        },

        bumpStat(key, by = 1) {
            const current = Number(c.stats.get(key)?.value ?? c.stats.get(key) ?? 0) || 0;
            c.stats.set(key, current + by);
            return current + by;
        },

        getStat(key, fallback = 0) {
            const record = c.stats.get(key);
            if (record === undefined) return fallback;
            return typeof record === 'object' ? Number(record.value) || fallback : Number(record) || fallback;
        },

        audit({ actor, action, target = '', details = '', group = '', level = 'info' }) {
            if (!action) return null;
            const entry = {
                id: crypto.randomUUID(),
                at: new Date().toISOString(),
                actor: String(actor || 'system'),
                action: String(action).slice(0, 120),
                target: String(target || '').slice(0, 120),
                group: String(group || '').slice(0, 120),
                details: redactValue(String(details || '')).slice(0, 2000),
                level
            };
            c.audit.set(entry.id, entry);
            // Cap the audit log. Oldest entries are removed first.
            const overflow = c.audit.size - auditKeep;
            if (overflow > 0) {
                const keys = c.audit.keys().slice(0, overflow);
                for (const key of keys) c.audit.delete(key);
            }
            return entry;
        },

        recentAudit(limit = 20) {
            return c.audit.all()
                .sort((a, b) => String(b.at).localeCompare(String(a.at)))
                .slice(0, limit);
        },

        backup(label = 'manual') {
            store.flushSync();
            ensureDir(backupDir);
            const safeLabel = String(label).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30) || 'manual';
            const dirName = `backup-${timestampSlug()}-${safeLabel}`;
            const dest = path.join(backupDir, dirName);
            ensureDir(dest);
            const manifest = {
                format: 'tread-db-backup',
                schemaVersion: SCHEMA_VERSION,
                createdAt: new Date().toISOString(),
                botVersion,
                collections: {}
            };
            for (const [name, collection] of Object.entries(c)) {
                const data = collection.exportSnapshot();
                atomicWriteJson(path.join(dest, `${name}.json`), data);
                manifest.collections[name] = Object.keys(data).length;
            }
            atomicWriteJson(path.join(dest, 'manifest.json'), manifest);

            const backups = listBackups(backupDir);
            for (const old of backups.slice(backupKeep)) {
                try { fs.rmSync(old.path, { recursive: true, force: true }); } catch (_) { /* ignore */ }
            }
            return { name: dirName, path: dest, manifest };
        },

        listBackups() {
            return listBackups(backupDir);
        },

        restore(nameOrPath) {
            const backups = listBackups(backupDir);
            const requested = path.basename(String(nameOrPath || ''));
            const target = backups.find(item => item.name === requested);
            if (!target) throw new Error('النسخة الاحتياطية غير موجودة');

            const manifest = readJsonFileStrict(path.join(target.path, 'manifest.json'));
            if (!manifest || manifest.format !== 'tread-db-backup') throw new Error('ملف النسخة الاحتياطية غير صالح');

            // Safety net: snapshot the current state before replacing anything.
            const safety = db.backup('pre-restore');
            const restored = {};
            for (const [name, collection] of Object.entries(c)) {
                const file = path.join(target.path, `${name}.json`);
                if (!fs.existsSync(file)) continue;
                const data = readJsonFileStrict(file);
                if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`بيانات ${name} غير صالحة`);
                collection.replaceAll(data);
                restored[name] = Object.keys(data).length;
            }
            store.flushSync();
            db.audit({ actor: 'owner', action: 'db.restore', details: `restored ${requested}; safety backup ${safety.name}` });
            return { restored, safetyBackup: safety.name };
        },

        stats() {
            const collections = {};
            for (const [name, collection] of Object.entries(c)) collections[name] = collection.size;
            return {
                collections,
                disk: store.stats(),
                backupDir,
                dataDir
            };
        },

        flush() {
            store.flushSync();
        },

        close() {
            store.close();
        }
    };

    runMigrations(db);

    instance = db;
    return db;
}

function listBackups(backupDir) {
    let entries;
    try {
        entries = fs.readdirSync(backupDir, { withFileTypes: true });
    } catch (_) {
        return [];
    }
    return entries
        .filter(entry => entry.isDirectory() && entry.name.startsWith('backup-'))
        .map(entry => {
            const full = path.join(backupDir, entry.name);
            let manifest = null;
            try { manifest = readJsonFileStrict(path.join(full, 'manifest.json')); } catch (_) { /* ignore */ }
            return { name: entry.name, path: full, manifest };
        })
        .sort((a, b) => b.name.localeCompare(a.name));
}

function runMigrations(db) {
    const meta = db.collections.meta;
    const current = Number(meta.get('schemaVersion')?.value ?? meta.get('schemaVersion') ?? 0) || 0;
    if (current >= SCHEMA_VERSION) {
        meta.set('schemaVersion', { value: current, updatedAt: new Date().toISOString() });
        return;
    }

    // v1: initial schema. Collections are created above; nothing to transform.
    if (current < 1) {
        meta.set('schemaVersion', { value: 1, updatedAt: new Date().toISOString() });
        meta.set('createdAt', { value: new Date().toISOString() });
    }

    if (current < SCHEMA_VERSION) {
        db.logger.warn(`[db] migrated schema ${current} -> ${SCHEMA_VERSION}`);
    }
    db.store.flushSync();
}

function initDatabase(config, logger) {
    if (instance) return instance;
    return createDatabase({
        dataDir: config.storage.dataDir,
        backupDir: config.storage.backupDir,
        logger,
        botVersion: config.version,
        backupKeep: config.storage.backupKeep,
        auditKeep: config.storage.auditKeep
    });
}

function getDatabase() {
    return instance;
}

function resetDatabaseForTests() {
    if (instance) {
        try { instance.close(); } catch (_) { /* ignore */ }
    }
    instance = null;
}

module.exports = {
    createDatabase,
    initDatabase,
    getDatabase,
    resetDatabaseForTests,
    listBackups,
    SCHEMA_VERSION,
    COLLECTION_NAMES
};
