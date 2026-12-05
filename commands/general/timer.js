'use strict';

const { formatDateTime } = require('../../src/utils/time');

module.exports = {
    name: 'timer',
    aliases: ['مؤقت', 'وقت-محدد'],
    description: 'Start a timer. Usage: timer 5m [label]',
    usage: 'timer 5m [label]',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const actor = ctx.permissions.getActorId(message);
        const raw = String(argsText || '').trim();
        const first = raw.split(/\s+/)[0]?.toLowerCase();

        if (first === 'list' || first === 'قائمة') {
            const tasks = ctx.scheduler.list(message.from, actor).filter(task => task.type === 'timer');
            await message.reply(tasks.length
                ? `⏲️ *مؤقتاتك*\n${ctx.scheduler.formatList(tasks)}`
                : 'ما عندك مؤقتات شغالة هنا.');
            return;
        }
        if (first === 'cancel' || first === 'الغاء' || first === 'إلغاء') {
            const id = raw.split(/\s+/)[1] || '';
            if (!id) {
                await message.reply('الاستخدام: `!timer cancel <ID>`');
                return;
            }
            const tasks = ctx.scheduler.list(message.from, actor, 50).filter(task => task.type === 'timer');
            const task = tasks.find(item => String(item.id).toLowerCase().startsWith(id.toLowerCase()));
            if (!task) {
                await message.reply('ما لقيت مؤقت بالـ ID دا.');
                return;
            }
            const result = ctx.scheduler.cancel(task.id, actor);
            await message.reply(result.ok ? '🗑️ اتلغى المؤقت.' : 'ما قدرت ألغي المؤقت.');
            return;
        }

        const parts = raw.split(/\s+/);
        const when = parts.shift();
        if (!when) {
            await message.reply('الاستخدام: `!timer 5m` أو `!timer 10m اسم المهمة`');
            return;
        }
        const due = ctx.scheduler.resolveWhen(when);
        if (!due || Number.isNaN(due.getTime())) {
            await message.reply('الوقت غير صالح. جرّب `5m` أو `1h30m` أو `21:30`.');
            return;
        }
        try {
            const task = ctx.scheduler.add({
                type: 'timer',
                chatId: message.from,
                userId: actor,
                userJid: message.sender || message.from,
                text: parts.join(' ') || 'المؤقت',
                when: due,
                createdBy: actor
            });
            await message.reply(`⏲️ المؤقت بدأ. هينبهك في ${formatDateTime(due, ctx.config.timezone)}\nID: \`${task.id.slice(0, 8)}\``);
        } catch (error) {
            await message.reply(`❌ ${error.message}`);
        }
    }
};
