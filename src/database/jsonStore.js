'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureDir, atomicWriteJson, fileSize } = require('../utils/files');

const FORMAT = 'tread-collection';
const VERSION = 1;

class Collection {
    constructor(store, name, options = {}) {
        this.store = store;
        this.name = name;
        this.filePath = path.join(store.dir, `${name}.json`);
        this.data = new Map();
        this.dirty = false;
        this.defaultFactory = options.defaultFactory || (() => ({}));
        this.load();
    }

    load() {
        let raw;
        try {
            raw = fs.readFileSync(this.filePath, 'utf8');
        } catch (error) {
            if (error.code !== 'ENOENT') this.store.logger.warn(`[db] could not read ${this.name}: ${error.message}`);
            return;
        }

        try {
            const parsed = JSON.parse(raw);
            const data = parsed && parsed.format === FORMAT && parsed.data && typeof parsed.data === 'object'
                ? parsed.data
                : (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
            for (const [key, value] of Object.entries(data)) this.data.set(key, value);
            this.store.logger.debug(`[db] loaded ${this.data.size} records from ${this.name}.json`);
        } catch (error) {
            const corrupt = `${this.filePath}.corrupt-${Date.now()}`;
            try { fs.renameSync(this.filePath, corrupt); } catch (_) { /* ignore */ }
            this.store.logger.error(`[db] ${this.name}.json is corrupt (${error.message}); moved to ${path.basename(corrupt)} and started empty`);
        }
    }

    _touch() {
        this.dirty = true;
        this.store.schedulePersist(this.name);
    }

    get(key) {
        return this.data.get(String(key));
    }

    has(key) {
        return this.data.has(String(key));
    }

    set(key, value) {
        this.data.set(String(key), value);
        this._touch();
        return value;
    }

    update(key, updater) {
        const mapKey = String(key);
        const current = this.data.get(mapKey);
        const next = updater(current);
        if (next === undefined) {
            this.data.delete(mapKey);
        } else {
            this.data.set(mapKey, next);
        }
        this._touch();
        return next;
    }

    delete(key) {
        const existed = this.data.delete(String(key));
        if (existed) this._touch();
        return existed;
    }

    clear() {
        this.data.clear();
        this._touch();
    }

    replaceAll(data) {
        this.data = new Map(Object.entries(data || {}));
        this._touch();
    }

    all() {
        return [...this.data.values()];
    }

    entries() {
        return [...this.data.entries()];
    }

    keys() {
        return [...this.data.keys()];
    }

    values() {
        return [...this.data.values()];
    }

    [Symbol.iterator]() {
        return this.data.entries();
    }

    get size() {
        return this.data.size;
    }

    find(predicate) {
        for (const value of this.data.values()) {
            if (predicate(value)) return value;
        }
        return undefined;
    }

    filter(predicate) {
        return this.all().filter(predicate);
    }

    exportSnapshot() {
        return Object.fromEntries(this.data.entries());
    }
}

class JsonStore {
    constructor({ dir, logger, debounceMs = 250, backupCount = 2 }) {
        this.dir = dir;
        this.logger = logger || console;
        this.debounceMs = debounceMs;
        this.backupCount = backupCount;
        this.collections = new Map();
        this.timers = new Map();
        this.closed = false;
        ensureDir(dir);
    }

    collection(name, options = {}) {
        if (this.collections.has(name)) return this.collections.get(name);
        const collection = new Collection(this, name, options);
        this.collections.set(name, collection);
        return collection;
    }

    schedulePersist(name) {
        if (this.closed) return;
        if (this.debounceMs <= 0) {
            this.persist(name);
            return;
        }
        if (this.timers.has(name)) return;
        const timer = setTimeout(() => {
            this.timers.delete(name);
            this.persist(name);
        }, this.debounceMs);
        if (typeof timer.unref === 'function') timer.unref();
        this.timers.set(name, timer);
    }

    persist(name) {
        const collection = this.collections.get(name);
        if (!collection || !collection.dirty) return;
        const payload = {
            format: FORMAT,
            version: VERSION,
            collection: name,
            updatedAt: new Date().toISOString(),
            data: collection.exportSnapshot()
        };
        try {
            if (fileSize(collection.filePath) > 0) {
                try {
                    fs.copyFileSync(collection.filePath, `${collection.filePath}.bak`);
                } catch (_) { /* backup is best effort */ }
            }
            atomicWriteJson(collection.filePath, payload);
            collection.dirty = false;
        } catch (error) {
            this.logger.error(`[db] could not save ${name}.json: ${error.message}`);
        }
    }

    flushSync() {
        for (const [name, timer] of this.timers.entries()) {
            clearTimeout(timer);
            this.timers.delete(name);
            this.persist(name);
        }
        for (const name of this.collections.keys()) this.persist(name);
    }

    close() {
        this.flushSync();
        this.closed = true;
    }

    stats() {
        const collections = {};
        for (const [name, collection] of this.collections.entries()) {
            collections[name] = {
                records: collection.size,
                bytes: fileSize(collection.filePath)
            };
        }
        return collections;
    }
}

module.exports = { JsonStore, Collection, FORMAT, VERSION };
