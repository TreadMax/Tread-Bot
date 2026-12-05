'use strict';

const { parseOnOff } = require('../../src/commands/helpers');

module.exports = {
    name: 'setmemory',
    aliases: ['الذاكرة-تشغيل', 'ضبط-الذاكرة'],
    description: 'Turn memory on/off globally, for this chat, or for you (owner).',
    usage: 'setmemory on|off|status [global|chat]',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const parts = String(argsText || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        const action = parts[0] || 'status';
        const scope = parts[1] || 'user';
        const actor = ctx.permissions.getActorId(message);

        if (action === 'status') {
            await message.reply([
                '🧠 *حالة الذاكرة*',
                `عام: ${ctx.db.getSetting('memory:global', true) !== false ? 'مفعّل' : 'مقفول'}`,
                `هذه المحادثة: ${ctx.db.getSetting(`memory:chat:${message.from}`, true) !== false ? 'مفعّلة' : 'مقفولة'}`,
                `إنت: ${ctx.db.getSetting(`memory:user:${actor}`, true) !== false ? 'مفعّلة' : 'مقفولة'}`,
                `مفعّلة افتراضيًا: ${ctx.config.memory.persist ? 'نعم' : 'لا'}`
            ].join('\n'));
            return;
        }

        const enabled = parseOnOff(action, null);
        if (enabled === null) {
            await message.reply('القيمة لازم تكون on أو off.');
            return;
        }

        if (scope === 'global') {
            ctx.db.setSetting('memory:global', enabled);
            ctx.db.audit({ actor, action: 'memory.global', details: String(enabled) });
            await message.reply(enabled ? '✅ الذاكرة مفعّلة globally.' : '⚠️ الذاكرة مقفولة globally. ما هيتحفظ أي سياق جديد.');
            return;
        }
        if (scope === 'chat') {
            ctx.memory.setMemoryEnabled({ chatId: message.from, enabled });
            ctx.db.audit({ actor, action: 'memory.chat', group: message.isGroup ? message.from : '', details: String(enabled) });
            await message.reply(enabled ? '✅ ذاكرة هذه المحادثة مفعّلة.' : '⚠️ ذاكرة هذه المحادثة مقفولة.');
            return;
        }
        ctx.memory.setMemoryEnabled({ userId: actor, enabled });
        await message.reply(enabled ? '✅ ذاكرتك مفعّلة.' : '⚠️ ذاكرتك مقفولة. ما هيتحفظ سياق جديد ليك.');
    }
};
