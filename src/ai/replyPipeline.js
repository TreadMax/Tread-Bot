'use strict';

const { getQuotedContext } = require('../../quoteContext');
const { getAttachmentInputs, getPlaceholder } = require('../../mediaContext');

/**
 * Shared AI reply pipeline used by the message handler and by !ask.
 *
 * Ordering matters:
 *  1. build attachments + quoted context
 *  2. ask the AI
 *  3. send the reply
 *  4. only after a successful send, commit the exchange to memory
 */
function createReplyPipeline({ config, ai, memory, db, logger, stats, utility }) {
    async function replyWithAI({ message, text = '', ownerVerified = false, reason = 'ai' }) {
        if (!ai?.enabled) {
            await message.reply('الذكاء الاصطناعي ما متظبط على السيرفر هسي. المالك لازم يضيف مفتاح المزود.');
            return { ok: false, error: 'ai-disabled' };
        }

        const started = Date.now();
        let typing = false;
        try {
            await message.startTyping();
            typing = true;

            const attachments = await getAttachmentInputs(message, config) || { images: [], audio: null, pdf: null, kinds: [] };
            const placeholder = getPlaceholder(message);
            if (!text?.trim() && !attachments.images.length && !attachments.audio && !attachments.pdf) {
                return { ok: false, error: 'empty-message' };
            }

            const quoted = getQuotedContext(message);
            const userId = message.senderNumbers?.[0] || message.sender || message.from;
            const result = await ai.generate({
                chatId: message.from,
                userId,
                isGroup: Boolean(message.isGroup),
                groupId: message.isGroup ? message.from : '',
                groupName: message.groupSubject || '',
                senderName: message.pushName || '',
                text: text || '',
                images: attachments.images,
                audio: attachments.audio,
                pdf: attachments.pdf,
                quoted,
                ownerVerified,
                placeholder
            });

            const chunks = ai.splitReply(result.text);
            if (!chunks.length) throw new Error('empty formatted reply');
            for (const chunk of chunks) {
                await message.reply(chunk);
            }

            const attachmentNote = attachments.kinds.length
                ? `\n[Attached: ${attachments.kinds.join(', ')}]`
                : '';
            memory.appendExchange(message.from, {
                userText: `${text || placeholder || ''}${attachmentNote}`.trim(),
                assistantText: result.text,
                userMeta: {
                    userId,
                    senderId: message.sender || '',
                    senderName: message.pushName || '',
                    kind: reason
                },
                assistantMeta: { kind: 'ai' }
            });

            memory.extractAndStore({
                userId,
                chatId: message.from,
                text: text || placeholder || '',
                isGroup: Boolean(message.isGroup)
            });

            utility?.afterExchange({
                chatId: message.from,
                userId,
                text,
                assistantText: result.text,
                isGroup: Boolean(message.isGroup)
            });

            stats?.inc('aiReplies');
            if (result.usage) {
                stats?.inc('aiInputTokens', result.usage.inputTokens || 0);
                stats?.inc('aiOutputTokens', result.usage.outputTokens || 0);
            }
            db?.audit({
                actor: 'ai',
                action: 'ai.reply',
                group: message.isGroup ? message.from : '',
                target: userId,
                details: `${result.provider}/${result.model} ${Date.now() - started}ms via ${reason}`
            });

            return { ok: true, ...result };
        } catch (error) {
            const friendly = ai.friendlyError(error);
            logger?.warn(`[ai] reply failed (${error.category || error.name || 'error'}): ${error.message}`);
            stats?.inc('aiFailures');
            db?.audit({
                actor: 'ai',
                action: 'ai.failure',
                group: message.isGroup ? message.from : '',
                details: `${error.category || 'unknown'}: ${String(error.message || error).slice(0, 300)}`
            });
            try {
                await message.reply(friendly);
            } catch (_) { /* chat may be unavailable */ }
            return { ok: false, error };
        } finally {
            if (typing) {
                try { await message.stopTyping(); } catch (_) { /* ignore */ }
            }
        }
    }

    return { replyWithAI };
}

module.exports = { createReplyPipeline };
