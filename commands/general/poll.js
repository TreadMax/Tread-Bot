'use strict';

const crypto = require('node:crypto');

function newId(db) {
    for (let i = 0; i < 10; i++) {
        const id = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
        if (!db.polls.has(id)) return id;
    }
    return crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
}

function resultsText(poll) {
    const total = poll.options.reduce((sum, option) => sum + option.votes.length, 0);
    const lines = [`📊 *${poll.question}*`, `ID: \`${poll.id}\` · الأصوات: ${total}${poll.closed ? ' · مقفول' : ''}`, ''];
    poll.options.forEach((option, index) => {
        const percent = total ? Math.round((option.votes.length / total) * 100) : 0;
        const bar = '█'.repeat(Math.round(percent / 10)).padEnd(10, '░');
        lines.push(`${index + 1}. ${option.text}`);
        lines.push(`   ${bar} ${percent}% (${option.votes.length})`);
    });
    return lines.join('\n');
}

module.exports = {
    name: 'poll',
    aliases: ['تصويت', 'استفتاء'],
    description: 'Create or manage a poll. Usage: poll Question | option1 | option2',
    usage: 'poll Question | option1 | option2',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const raw = String(argsText || '').trim();
        const actor = ctx.permissions.getActorId(message);

        if (!raw || raw.toLowerCase() === 'help') {
            await message.reply([
                '🗳️ *التصويت*',
                '• `!poll السؤال | خيار1 | خيار2` — إنشاء تصويت',
                '• `!vote <ID> <رقم>` — صوّت',
                '• `!poll results <ID>` — النتائج',
                '• `!poll list` — التصويتات المفتوحة هنا',
                '• `!poll close <ID>` — إغلاق (للمنشئ/المشرف)',
                'الحد: 10 خيارات و5 تصويتات مفتوحة لكل محادثة.'
            ].join('\n'));
            return;
        }

        const [subRaw, ...restParts] = raw.split(/\s+/);
        const sub = subRaw.toLowerCase();

        if (sub === 'list') {
            const polls = ctx.db.polls.all()
                .filter(poll => poll.chatId === message.from && !poll.closed)
                .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
            if (!polls.length) {
                await message.reply('ما في تصويتات مفتوحة في المحادثة دي.');
                return;
            }
            await message.reply([
                '🗳️ *التصويتات المفتوحة*',
                ...polls.map(poll => `• \`${poll.id}\` ${poll.question} (${poll.options.length} خيارات)`)
            ].join('\n'));
            return;
        }

        if (sub === 'results' || sub === 'result') {
            const id = (restParts[0] || '').toUpperCase();
            const poll = ctx.db.polls.get(id);
            if (!poll || poll.chatId !== message.from) {
                await message.reply('ما لقيت تصويت بالـ ID دا في المحادثة دي.');
                return;
            }
            await message.reply(resultsText(poll));
            return;
        }

        if (sub === 'close') {
            const id = (restParts[0] || '').toUpperCase();
            const poll = ctx.db.polls.get(id);
            if (!poll || poll.chatId !== message.from) {
                await message.reply('ما لقيت تصويت بالـ ID دا في المحادثة دي.');
                return;
            }
            let allowed = actor === poll.createdBy || ctx.permissions.isOwner(message);
            if (!allowed && message.isGroup) {
                try {
                    allowed = ctx.groupManager.constructor.isGroupAdmin(
                        await ctx.groupManager.getMetadata(client, message.from),
                        message
                    );
                } catch (_) { /* ignore */ }
            }
            if (!allowed) {
                await message.reply('الإغلاق متاح لمنشئ التصويت أو مشرف القروب.');
                return;
            }
            poll.closed = true;
            poll.closedAt = new Date().toISOString();
            ctx.db.polls.set(poll.id, poll);
            await message.reply(`🔒 اتحول التصويت \`${poll.id}\` لحالة مقفولة.\n\n${resultsText(poll)}`);
            return;
        }

        if (sub === 'delete') {
            const id = (restParts[0] || '').toUpperCase();
            const confirm = (restParts[1] || '').toLowerCase();
            const poll = ctx.db.polls.get(id);
            if (!poll || poll.chatId !== message.from) {
                await message.reply('ما لقيت تصويت بالـ ID دا في المحادثة دي.');
                return;
            }
            if (actor !== poll.createdBy && !ctx.permissions.isOwner(message)) {
                await message.reply('الحذف متاح للمنشئ أو المالك بس.');
                return;
            }
            if (confirm !== 'confirm') {
                await message.reply(`للتأكيد: \`!poll delete ${id} confirm\``);
                return;
            }
            ctx.db.polls.delete(id);
            await message.reply('🗑️ اتحذف التصويت.');
            return;
        }

        const parts = raw.split(/\s*\|\s*/).map(part => part.trim()).filter(Boolean);
        const question = parts.shift() || '';
        const options = parts.slice(0, 10);
        if (!question || options.length < 2) {
            await message.reply('اكتب السؤال وخيارين على الأقل مفصولين بـ |\nمثال: `!poll الغدا شنو؟ | كسرة | عصيدة`');
            return;
        }
        if (question.length > 200) {
            await message.reply('السؤال طويل شديد (الحد 200 حرف).');
            return;
        }
        if (options.some(option => option.length > 80)) {
            await message.reply('خيار من الخيارات طويل شديد (الحد 80 حرف).');
            return;
        }
        const active = ctx.db.polls.all().filter(poll => poll.chatId === message.from && !poll.closed);
        if (active.length >= 5) {
            await message.reply('في 5 تصويتات مفتوحة هنا. اقفل واحد الأول.');
            return;
        }

        const poll = {
            id: newId(ctx.db),
            chatId: message.from,
            question,
            options: options.map(text => ({ text, votes: [] })),
            createdBy: actor,
            createdAt: new Date().toISOString(),
            closed: false
        };
        ctx.db.polls.set(poll.id, poll);
        const lines = [
            `🗳️ *${question}*`,
            `ID: \`${poll.id}\``,
            '',
            ...poll.options.map((option, index) => `${index + 1}. ${option.text}`),
            '',
            `للتصويت: \`!vote ${poll.id} <رقم>\``
        ];
        await message.reply(lines.join('\n'));
    }
};
