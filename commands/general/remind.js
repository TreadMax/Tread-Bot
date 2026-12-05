'use strict';

const { formatDateTime } = require('../../src/utils/time');

function parseReminderInput(ctx, argsText) {
    let text = String(argsText || '').trim().replace(/^بعد\s+/u, '');
    if (!text) return null;
    const parts = text.split(/\s+/);
    const candidates = [];
    candidates.push({ when: parts[0], rest: parts.slice(1).join(' ') });
    if (parts.length >= 2) candidates.push({ when: `${parts[0]} ${parts[1]}`, rest: parts.slice(2).join(' ') });
    if (parts.length >= 3) candidates.push({ when: `${parts[0]} ${parts[1]} ${parts[2]}`, rest: parts.slice(3).join(' ') });
    for (const candidate of candidates) {
        const due = ctx.scheduler.resolveWhen(candidate.when);
        if (due && !Number.isNaN(due.getTime())) {
            return { due, text: candidate.rest.trim(), when: candidate.when };
        }
    }
    return null;
}

module.exports = {
    name: 'remind',
    aliases: ['ذكرني', 'تذكير'],
    description: 'Set a reminder. Usage: remind 10m نص التذكير',
    usage: 'remind 10m نص التذكير',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const actor = ctx.permissions.getActorId(message);
        const raw = String(argsText || '').trim();
        const first = raw.split(/\s+/)[0]?.toLowerCase();

        if (first === 'list' || first === 'قائمة') {
            const tasks = ctx.scheduler.list(message.from, actor);
            await message.reply(tasks.length
                ? `⏰ *تذكيراتك*\n${ctx.scheduler.formatList(tasks)}`
                : 'ما عندك تذكيرات معلقة هنا.');
            return;
        }

        if (first === 'cancel' || first === 'الغاء' || first === 'إلغاء') {
            const id = raw.split(/\s+/)[1] || '';
            if (!id) {
                await message.reply('الاستخدام: `!remind cancel <ID>`');
                return;
            }
            const tasks = ctx.scheduler.list(message.from, actor, 50);
            const task = tasks.find(item => String(item.id).toLowerCase().startsWith(id.toLowerCase()));
            if (!task) {
                await message.reply('ما لقيت تذكير بالـ ID دا.');
                return;
            }
            const result = ctx.scheduler.cancel(task.id, actor);
            await message.reply(result.ok ? '🗑️ اتلغى التذكير.' : 'ما قدرت ألغي التذكير.');
            return;
        }

        const parsed = parseReminderInput(ctx, raw);
        if (!parsed) {
            await message.reply('ما فهمت الوقت. جرّب: `!remind 10m اشرب ماء` أو `!remind 21:30 اتصل بأمي`');
            return;
        }
        if (!parsed.text) {
            await message.reply('اكتب نص التذكير بعد الوقت: `!remind 10m اشرب ماء`');
            return;
        }
        try {
            const task = ctx.scheduler.add({
                type: 'remind',
                chatId: message.from,
                userId: actor,
                userJid: message.sender || message.from,
                text: parsed.text,
                when: parsed.due,
                createdBy: actor
            });
            await message.reply(`⏰ تمام، هنذكرك بعد ${parsed.when} — ${formatDateTime(parsed.due, ctx.config.timezone)}\nID: \`${task.id.slice(0, 8)}\``);
        } catch (error) {
            await message.reply(`❌ ${error.message}`);
        }
    }
};
