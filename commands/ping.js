module.exports = {
    name: 'ping',
    aliases: ['بنق', 'بنغ'],
    description: 'Ping the bot to check if it is online.',

    async execute(client, message) {
        const startTime = Date.now();
        const sent = await message.reply('🏓 Pong!');
        const latency = Date.now() - startTime;
        const uptimeSeconds = Math.floor(process.uptime());

        const finalText =
            `🏓 Pong!\n` +
            `Response Time: ${latency} ms\n` +
            `Uptime: ${uptimeSeconds} seconds`;

        try {
            await message.edit(sent.key, finalText);
        } catch (err) {
            // If editing is not possible, just send the details as a new message
            await message.reply(finalText);
        }
    }
};
