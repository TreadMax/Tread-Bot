'use strict';

const { getTargetOrFail, downloadOrFail, sendBuffer } = require('../../src/commands/mediaHelpers');

module.exports = {
    name: 'removebg',
    aliases: ['خلفية', 'ازالة-الخلفية'],
    description: 'Remove an image background (requires REMOVEBG_API_KEY).',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const key = ctx.config.integrations.removeBgKey;
        if (!key) {
            await message.reply('🔒 إزالة الخلفية تحتاج مفتاح remove.bg.\nالمالك يضيف `REMOVEBG_API_KEY` في .env ويعيد التشغيل.');
            return;
        }
        await message.react('⏳');
        try {
            const target = await getTargetOrFail(message, ['image'], 'اعمل رد على صورة.');
            const media = await downloadOrFail(target, 12 * 1024 * 1024);
            const form = new FormData();
            form.append('image_file', new Blob([media.buffer], { type: media.mimetype || 'image/png' }), 'image.png');
            form.append('size', 'auto');
            const response = await fetch('https://api.remove.bg/v1.0/removebg', {
                method: 'POST',
                headers: { 'X-Api-Key': key },
                body: form
            });
            if (!response.ok) {
                const detail = await response.text().catch(() => '');
                console.error('[removebg] API error:', response.status, detail.slice(0, 300));
                await message.reply('❌ خدمة إزالة الخلفية رفضت الطلب. تأكد من المفتاح والرصيد.');
                return;
            }
            const buffer = Buffer.from(await response.arrayBuffer());
            if (!buffer.length) {
                await message.reply('❌ الخدمة رجعت ملف فاضي.');
                return;
            }
            await sendBuffer(message, buffer, { mimetype: 'image/png', caption: '✅ اتشالت الخلفية' });
            await message.react('✅');
        } catch (error) {
            await message.react('❌');
            await message.reply(`❌ ${error.userMessage || 'ما قدرت أشيل الخلفية.'}`);
        }
    }
};
