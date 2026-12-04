// quoteContext.js — extracts context from a replied-to (quoted) WhatsApp message

function describeMediaType(quoted) {
    if (quoted.type === 'sticker') return '[A WhatsApp sticker with no text]';
    if (quoted.type === 'image') return '[An image with no caption/text]';
    if (quoted.type === 'video') return '[A video with no caption/text]';
    return `[Media message of type: ${quoted.type}]`;
}

// message.quoted is prepared by adapter.js, so nothing async happens here
function getQuotedContext(message) {
    const quoted = message && message.quoted;
    if (!quoted) return null;

    // Raw ids are meaningless numbers (phone / LID), so we use a readable label
    const sender = quoted.fromMe ? 'Bot (you)' : 'another member';

    if (quoted.body) {
        return { sender, text: quoted.body, type: quoted.type };
    }
    if (quoted.hasMedia) {
        return { sender, text: describeMediaType(quoted), type: quoted.type };
    }
    return null;
}

function formatPromptWithQuote(userPrompt, quotedContext) {
    if (!quotedContext || !quotedContext.text) {
        return userPrompt;
    }

    return [
        `Quoted message (from ${quotedContext.sender}, type: ${quotedContext.type}):`,
        `"${quotedContext.text}"`,
        ``,
        `User reply/question:`,
        userPrompt || 'What do you think about this?'
    ].join('\n');
}

module.exports = {
    getQuotedContext,
    formatPromptWithQuote
};
