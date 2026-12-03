module.exports = {
    name: 'sticker',
    aliases: ['ملصق', 'ستيكر'],
    async execute(client, message) {
        const targetMessage = message.hasQuotedMsg ? await message.getQuotedMessage() : message;

        if (targetMessage.hasMedia) {
            await message.reply('⏳ شغال على الملصق يا زول...');
            const media = await targetMessage.downloadMedia();

            if (!media) {
                await message.reply('❌ ما قدرت أحمل الصورة/الملصق دا هسي، جرب رسلو تاني.');
                return;
            }

            await client.sendMessage(message.from, media, {
                sendMediaAsSticker: true,
                stickerAuthor: 'Tread Bot',
                stickerName: 'Custom Pack'
            });
        } else {
            await message.reply('❌ أرسل صورة أو فيديو قصير مع كلمة *!ملصق*، أو اعمل رد (Reply) على صورة موجودة.');
        }
    }
};