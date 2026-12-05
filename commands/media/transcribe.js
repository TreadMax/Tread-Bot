'use strict';

const { getAudioInput } = require('../../mediaContext');
const { splitMessage } = require('../../src/utils/text');

module.exports = {
    name: 'transcribe',
    aliases: ['فرغ', 'تفريغ', 'نص-الصوت'],
    description: 'Transcribe a voice note or audio file (Gemini required).',
    category: 'media',

    async execute(client, message, argsText, ctx) {
        const gemini = ctx.config.ai.providers.gemini;
        if (!gemini?.enabled) {
            await message.reply('تفريغ الصوت يحتاج `GEMINI_API_KEY` لأن Gemini هو المزود اللي بيدعم الصوت في البوت.');
            return;
        }
        await message.startTyping().catch(() => {});
        try {
            const audio = await getAudioInput(message, ctx.config);
            if (!audio) {
                await message.reply('اعمل رد على رسالة صوتية أو ملف صوتي مع `!transcribe`.');
                return;
            }
            if (audio.inlineData.data.length * 0.75 > ctx.config.media.maxAudioMb * 1024 * 1024) {
                await message.reply(`التسجيل كبير (الحد ${ctx.config.media.maxAudioMb}MB).`);
                return;
            }
            const result = await ctx.ai.generateUtility({
                system: 'أنت أداة تفريغ صوتي دقيقة. اكتب النص المسموع فقط، بنفس اللغة، وبدون تعليق.',
                prompt: 'فرّغ التسجيل الصوتي دا لنص. لو في كلام غير واضح علم عليه بـ [غير واضح].',
                audio: { mimeType: audio.mimeType, data: audio.inlineData.data },
                maxOutputTokens: 1500,
                temperature: 0
            });
            const chunks = splitMessage(`🎙️ *التفريغ*\n\n${result.text}`, 3500);
            for (const chunk of chunks) await message.reply(chunk);
        } catch (error) {
            await message.reply(ctx.ai.friendlyError(error));
        } finally {
            await message.stopTyping().catch(() => {});
        }
    }
};
