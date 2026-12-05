// memory.js — backwards-compatible facade over the new MemoryManager.
//
// Old code imported getHistory/appendMessage/clearHistory from this file.
// They still work; when index.js calls configureMemory() they delegate to the
// persistent, privacy-aware store. Without configuration they use the old
// in-process behaviour (useful for small scripts/tests).

let manager = null;

const fallback = new Map();
const FALLBACK_MAX = 12;

function configureMemory(memoryManager) {
    manager = memoryManager;
}

function getHistory(chatId) {
    if (manager) return manager.getHistory(chatId);
    if (!fallback.has(chatId)) fallback.set(chatId, []);
    return fallback.get(chatId);
}

function appendMessage(chatId, role, text, meta = {}) {
    if (manager) return manager.appendMessage(chatId, role, text, meta);
    if (!chatId || !text || !String(text).trim()) return null;
    const history = getHistory(chatId);
    history.push({ role, parts: [{ text: String(text).trim() }] });
    if (history.length > FALLBACK_MAX) history.splice(0, history.length - FALLBACK_MAX);
    return history;
}

function clearHistory(chatId) {
    if (manager) return manager.clearChat(chatId);
    fallback.delete(chatId);
}

function appendExchange(chatId, exchange) {
    if (manager) return manager.appendExchange(chatId, exchange);
    appendMessage(chatId, 'user', exchange.userText);
    appendMessage(chatId, 'model', exchange.assistantText);
}

module.exports = {
    configureMemory,
    getHistory,
    appendMessage,
    appendExchange,
    clearHistory
};
