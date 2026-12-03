module.exports = {
    name: 'ping',
    aliases: ['بنق', 'بنغ'],
    description: 'Ping the bot to check if it is online.',

    async execute(client, message) {
        const startTime = Date.now();
        const sentMessage = await message.reply('🏓 Pong!');
        const endTime = Date.now();
        const latency = endTime - startTime;
        const uptimeSeconds = Math.floor(process.uptime());
        await sentMessage.edit(
            `🏓 Pong!\n` + 
            `Response Time: ${latency} ms\n` +
            `Uptime: ${uptimeSeconds} seconds`
        );
    }
};
