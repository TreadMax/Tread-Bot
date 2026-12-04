// cooldown.js — silent rate limiter to prevent spam and rapid repeated AI calls

const DEFAULT_COOLDOWN_MS = 2000; // 2 seconds silent gap per user in a chat
const lastActionMap = new Map();

function makeKey(chatId, senderId) {
    return `${chatId || 'unknown'}::${senderId || 'unknown'}`;
}

// Returns true if allowed (and updates timestamp), or false if still inside cooldown window
function isAllowedByCooldown(chatId, senderId, cooldownMs = DEFAULT_COOLDOWN_MS) {
    const now = Date.now();
    const key = makeKey(chatId, senderId);
    const lastTime = lastActionMap.get(key) || 0;

    if (now - lastTime < cooldownMs) {
        return false;
    }

    lastActionMap.set(key, now);
    return true;
}

module.exports = {
    isAllowedByCooldown,
    DEFAULT_COOLDOWN_MS
};
