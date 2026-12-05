'use strict';

const { maskId } = require('../../src/security/redact');

module.exports = {
    name: 'id',
    aliases: ['myid', 'معرفي', 'رقمي'],
    description: 'Show your WhatsApp IDs (full in DM, masked in groups).',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const numbers = message.senderNumbers || [];
        const actor = ctx.permissions.getActorId(message);
        const own = ctx.permissions.isOwner(message);
        const full = !message.isGroup || own;
        const lines = [
            '🪪 *معرفاتك*',
            `الرقم/الـ ID: ${full ? numbers.join(', ') || actor : numbers.map(maskId).join(', ') || maskId(actor)}`,
            `الدور: ${own ? 'المالك ✅' : 'عضو'}`,
            `نوع المحادثة: ${message.isGroup ? 'قروب' : 'خاص'}`,
            `Chat ID: ${full ? message.from : maskId(message.from)}`,
            '',
            'لو محتاج تحط رقمك في OWNER_ID، استخدم الخاص وانسخ الرقم كامل من هنا.'
        ];
        await message.reply(lines.join('\n'));
    }
};
