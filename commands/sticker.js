// Turns an image into a WhatsApp sticker.
// Uses the "sharp" library for the conversion (images and GIFs; videos are not supported yet).

module.exports = {
    name: 'sticker',
    aliases: ['ملصق', 'ستيكر'],
    description: 'Turn an image into a sticker (caption an image with the command, or reply to an image).',

    async execute(client, message) {
        // Prefer the message's own media, otherwise the message it replies to
        const target = message.hasMedia
            ? message
            : (message.quoted && message.quoted.hasMedia ? message.quoted : null);

        if (!target) {
            await message.reply('❌ أرسل صورة مع كلمة *!ملصق*، أو اعمل رد (Reply) على صورة موجودة.');
            return;
        }

        if (target.type !== 'image' && target.type !== 'sticker') {
            await message.reply('❌ هسي بقدر أحوّل الصور بس، الفيديو لسه ما مدعوم.');
            return;
        }

        await message.reply('⏳ شغال على الملصق يا زول...');

        const media = await target.download();
        if (!media) {
            await message.reply('❌ ما قدرت أحمل الصورة/الملصق دا هسي، جرب رسلو تاني.');
            return;
        }

        let webp = media.buffer;

        // Already a webp (e.g. an existing sticker): send as it is.
        // Anything else: convert to a 512x512 webp.
        if (media.mimetype !== 'image/webp') {
            let sharp;
            try {
                sharp = require('sharp');
            } catch (err) {
                console.error('[sticker] sharp is not installed:', err.message);
                await message.reply('❌ خاصية الملصقات ما شغالة على السيرفر (مكتبة sharp ما متثبتة).');
                return;
            }

            webp = await sharp(media.buffer, { animated: media.mimetype === 'image/gif' })
                .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
                .webp({ quality: 80 })
                .toBuffer();
        }

        await message.send({ sticker: webp });
    }
};
