// quoteContext.js — extracts context from a replied-to (quoted) WhatsApp message

function describeMediaType(quoted) {
    const type = quoted.type || 'media';
    if (type === 'sticker') {
        return '[A WhatsApp sticker with no text]';
    }
    if (type === 'image') {
        return '[An image with no caption/text]';
    }
    if (type === 'video') {
        return '[A video with no caption/text]';
    }
    return `[Media message of type: ${type}]`;
}

async function getQuotedContext(message) {
    if (!message || !message.hasQuotedMsg) {
        return null;
    }

    try {
        const quoted = await message.getQuotedMessage();
        if (!quoted) return null;

        const body = (quoted.body || '').trim();
        const senderLabel = quoted.fromMe ? 'Bot' : (quoted.author || quoted.from || 'User');

        if (body) {
            return {
                sender: senderLabel,
                text: body,
                type: quoted.type || 'chat'
            };
        }

        if (quoted.hasMedia || quoted.type === 'sticker' || quoted.type === 'image' || quoted.type === 'video') {
            return {
                sender: senderLabel,
                text: describeMediaType(quoted),
                type: quoted.type || 'media'
            };
        }

        return null;
    } catch (err) {
        console.error('[quoteContext] Failed to read quoted message:', err.message);
        return null;
    }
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