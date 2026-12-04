const { clearHistory } = require('../memory');

module.exports = {
    name: 'reset',
    aliases: ['نسيان'],
    description: 'Clear the bot memory for this chat.',

    async execute(client, message) {
        clearHistory(message.from);
        await message.reply('تمام يا زول، مسحت ذاكرة المحادثة هنا وبدينا من جديد.');
    }
};
