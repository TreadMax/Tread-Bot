// baileys.js — loads Baileys.
// Baileys 6.8+ / 7.x is an ES Module, but this project is CommonJS (require).
// A normal require('@whiskeysockets/baileys') can crash with ERR_REQUIRE_ESM,
// so we load it with dynamic import(), which works in CommonJS on every Node version.

let cached = null;

function loadBaileys() {
    if (!cached) {
        cached = import('@whiskeysockets/baileys');
    }
    return cached;
}

// The default export is makeWASocket (also exposed as a named export in most versions)
function getMakeWASocket(mod) {
    if (typeof mod.default === 'function') return mod.default;
    if (typeof mod.makeWASocket === 'function') return mod.makeWASocket;
    if (mod.default && typeof mod.default.default === 'function') return mod.default.default;
    throw new Error('Could not find makeWASocket in @whiskeysockets/baileys');
}

module.exports = { loadBaileys, getMakeWASocket };
