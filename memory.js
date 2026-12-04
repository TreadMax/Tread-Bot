// memory.js — stores recent conversation history per chat ID

const MAX_HISTORY_MESSAGES = 12; // Keep last 12 messages (user + model) per chat
const chatHistories = new Map();

function getHistory(chatId) {
    if (!chatHistories.has(chatId)) {
        chatHistories.set(chatId, []);
    }
    return chatHistories.get(chatId);
}

function appendMessage(chatId, role, text) {
    if (!chatId || !text || !text.trim()) return;

    const history = getHistory(chatId);
    history.push({
        role, // 'user' or 'model'
        parts: [{ text: text.trim() }]
    });

    // Trim oldest messages if exceeding MAX_HISTORY_MESSAGES
    if (history.length > MAX_HISTORY_MESSAGES) {
        const overflow = history.length - MAX_HISTORY_MESSAGES;
        history.splice(0, overflow);
    }
}

function clearHistory(chatId) {
    chatHistories.delete(chatId);
}

module.exports = {
    getHistory,
    appendMessage,
    clearHistory
};
