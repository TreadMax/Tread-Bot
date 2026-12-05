'use strict';

module.exports = {
    name: 'vote',
    aliases: ['صوت', 'انتخب'],
    description: 'Vote in a poll: vote <pollId> <optionNumber>',
    usage: 'vote ABC123 2',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const match = String(argsText || '').trim().match(/^([A-Za-z0-9]{4,10})\s+(\d{1,2})$/);
        if (!match) {
            await message.reply('الاستخدام: `!vote <ID> <رقم الخيار>`، مثال: `!vote ABC123 2`');
            return;
        }
        const id = match[1].toUpperCase();
        const choice = Number(match[2]);
        const poll = ctx.db.polls.get(id);
        if (!poll || poll.chatId !== message.from) {
            await message.reply('ما لقيت تصويت بالـ ID دا في المحادثة دي.');
            return;
        }
        if (poll.closed) {
            await message.reply('التصويت دا مقفول.');
            return;
        }
        if (choice < 1 || choice > poll.options.length) {
            await message.reply(`اختار رقم من 1 إلى ${poll.options.length}.`);
            return;
        }

        const actor = ctx.permissions.getActorId(message);
        for (const option of poll.options) {
            option.votes = option.votes.filter(voter => voter !== actor);
        }
        poll.options[choice - 1].votes.push(actor);
        const previous = poll.votes?.[actor];
        poll.votes = poll.votes || {};
        poll.votes[actor] = choice - 1;
        ctx.db.polls.set(poll.id, poll);

        const total = poll.options.reduce((sum, option) => sum + option.votes.length, 0);
        await message.reply(
            `${previous === undefined ? '✅ تم تسجيل صوتك' : '🔁 بدّلت صوتك'} على *${poll.options[choice - 1].text}*.\n` +
            `إجمالي الأصوات: ${total}. للنتائج: \`!poll results ${poll.id}\``
        );
    }
};
