// commands/pick.js

module.exports = {
    name: 'pick',
    aliases: ['اختار', 'اختر'],
    description: 'Pick a random option from a given list',

    async execute(client, message, argsText) {
        let options = argsText.includes(',') || argsText.includes('،')
            ? argsText.split(/[,،]/).map(item => item.trim()).filter(Boolean)
            : argsText.split(/\s+/).map(item => item.trim()).filter(Boolean);

        if (options.length < 2) {
            await message.reply('Give me at least two options! Example: !pick tea, coffee, juice');
            return;
        }

        const randomIndex = Math.floor(Math.random() * options.length);
        const chosen = options[randomIndex];

        await message.reply(`I pick: *${chosen}*`);
    }
};
