'use strict';

const { maskId } = require('../../src/security/redact');
const { formatDuration } = require('../../src/utils/time');

module.exports = {
    name: 'info',
    aliases: ['معلومات', 'معلومة'],
    description: 'Show information about this chat and your profile.',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const actor = ctx.permissions.getActorId(message);
        const user = ctx.memory.getUser(actor);
        const owner = ctx.permissions.isOwner(message);
        const memoryOn = ctx.memory.isMemoryEnabled({ userId: actor, chatId: message.from });
        const aiStatus = ctx.ai.status();

        const lines = [
            'ℹ️ *معلومات المحادثة*',
            `النوع: ${message.isGroup ? 'قروب' : 'خاص'}`,
            message.isGroup && message.groupSubject ? `القروب: ${message.groupSubject}` : '',
            `ID: ${maskId(message.from)}`,
            `إنت: ${owner ? 'المالك ✅' : 'عضو'}`,
            user?.name ? `الاسم: ${user.name}` : '',
            `الذاكرة: ${memoryOn ? 'مفعّلة' : 'مقفولة'}`,
            `رسائلك: ${user?.messageCount || 0}`,
            `آخر ظهور: ${user?.lastSeen ? new Date(user.lastSeen).toLocaleString('ar-SD') : 'غير معروف'}`,
            '',
            aiStatus.enabled
                ? `AI: ${aiStatus.mode} · النموذج النشط: ${aiStatus.activeProvider || 'لسه ما استخدم'}`
                : 'AI: مقفول',
            `البوت شغال من: ${formatDuration(process.uptime() * 1000, 'ar')}`
        ].filter(Boolean);

        await message.reply(lines.join('\n'));
    }
};
