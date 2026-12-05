'use strict';

const { splitMessage } = require('../../src/utils/text');
const { formatDuration } = require('../../src/utils/time');

function providerLabel(provider) {
    return provider.label || provider.id;
}

function capabilities(provider) {
    const caps = provider.capabilities || {};
    return [
        caps.vision ? 'صور' : '',
        caps.audio ? 'صوت' : '',
        caps.pdf ? 'PDF' : ''
    ].filter(Boolean).join(', ') || 'نص فقط';
}

function statusText(ctx) {
    const status = ctx.ai.status();
    if (!status.enabled) {
        return '🤖 الذكاء الاصطناعي مقفول: ما في مزود متظبط. أضف `GEMINI_API_KEY` أو `AGENTROUTER_API_KEY` في .env.';
    }
    const lines = [
        '🤖 *حالة الذكاء الاصطناعي*',
        `الوضع: ${status.mode === 'auto' ? 'تلقائي (auto)' : `يدوي: ${status.mode}`}`,
        `المزود الأساسي: ${status.primaryProvider}`,
        `التبديل التلقائي: ${status.autoSwitch ? 'مفعّل' : 'مقفول (sticky)'}`,
        `Fallback: ${status.fallbackEnabled ? 'مفعّل' : 'مقفول'}`,
        `آخر مزود استخدم: ${status.activeProvider || 'لسه ما استخدم'}`,
        status.activeModel ? `آخر موديل: ${status.activeModel}` : '',
        '',
        '*سلسلة المزودين:*',
        ...status.chain.map((provider, index) =>
            `${index + 1}. ${provider.label} — ${provider.model} — ${provider.available ? '✅ متاح' : '⛔ كولداون'}`
        ),
        '',
        `إجمالي الطلبات: ${status.totals.requests} · نجاح: ${status.totals.successes} · فشل: ${status.totals.failures}`
    ].filter(Boolean);
    return lines.join('\n');
}

function providersText(ctx) {
    const status = ctx.ai.status();
    const lines = ['🔌 *مزودو الذكاء الاصطناعي*', ''];
    for (const provider of status.providers) {
        const health = provider.health || {};
        const cooldown = health.cooldownRemainingMs > 0
            ? ` · كولداون ${formatDuration(health.cooldownRemainingMs, 'ar')}`
            : '';
        lines.push(`*${providerLabel(provider)}*`);
        lines.push(`• ID: ${provider.id}`);
        lines.push(`• الموديل: ${provider.model}`);
        lines.push(`• النقل: ${provider.transport}`);
        lines.push(`• المفتاح: ${provider.key}`);
        lines.push(`• القدرات: ${capabilities(provider)}`);
        lines.push(`• الحالة: ${provider.enabled ? (health.available ? 'متاح' : 'غير متاح') : 'غير متظبط'}${cooldown}`);
        if (health.lastErrorCategory) {
            lines.push(`• آخر خطأ: ${health.lastErrorCategory}${health.lastErrorStatus ? ` (${health.lastErrorStatus})` : ''}`);
        }
        lines.push('');
    }
    return lines.join('\n');
}

function usageText(ctx) {
    const usage = ctx.ai.usage();
    const lines = ['📈 *استخدام الذكاء الاصطناعي*', ''];
    if (!Object.keys(usage.providers).length) {
        lines.push('ما في استخدام مسجل بعد.');
    } else {
        for (const [id, record] of Object.entries(usage.providers)) {
            lines.push(`*${id}*`);
            lines.push(`• طلبات: ${record.requests} · نجاح: ${record.successes} · فشل: ${record.failures}`);
            lines.push(`• Tokens: ${record.totalTokens} (داخل ${record.inputTokens} / خارج ${record.outputTokens})`);
            lines.push('');
        }
        lines.push(`*الإجمالي:* ${usage.totals.totalTokens} tokens`);
    }
    lines.push('');
    lines.push('ملاحظة: الأرقام من البوت المحلي. المزود نفسه قد يعرض تفاصيل أكثر في لوحة الحساب.');
    return lines.join('\n');
}

async function healthText(ctx) {
    const results = await ctx.ai.healthCheck();
    const lines = ['🩺 *فحص المزودين (طلب حقيقي)*', ''];
    for (const result of results) {
        if (result.ok) {
            lines.push(`✅ ${result.provider}: ${result.model} — ${result.latencyMs}ms`);
        } else {
            lines.push(`❌ ${result.provider}: ${result.category || 'error'}${result.status ? ` (${result.status})` : ''} — ${result.error || ''}`);
        }
    }
    lines.push('');
    lines.push('الفحص بيستهلك tokens بسيطة من حسابك.');
    return lines.join('\n');
}

module.exports = {
    name: 'ai',
    aliases: ['الذكاء', 'موديل', 'model'],
    description: 'Manage AI providers, mode and health (owner only).',
    usage: 'ai [status|providers|gpt|deepseek|gemini|auto|fallback on/off|usage|health|reset|model]',
    category: 'ai',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const parts = String(argsText || '').trim().split(/\s+/).filter(Boolean);
        const sub = (parts.shift() || 'status').toLowerCase();
        const rest = parts.join(' ').trim();

        try {
            if (sub === 'status' || sub === 'حالة') {
                await message.reply(statusText(ctx));
                return;
            }
            if (sub === 'providers' || sub === 'مزودين') {
                await message.reply(providersText(ctx));
                return;
            }
            if (['gpt', 'deepseek', 'gemini', 'auto'].includes(sub)) {
                const mode = sub === 'auto' ? 'auto' : sub;
                ctx.ai.setMode(mode);
                ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'ai.set_mode', details: mode });
                await message.reply(
                    mode === 'auto'
                        ? '✅ رجعت للوضع التلقائي: GPT → DeepSeek → Gemini.'
                        : `✅ تم اختيار ${mode}. ${ctx.ai.getFallbackEnabled() ? 'Fallback لسه شغال.' : 'Fallback مقفول.'}`
                );
                return;
            }
            if (sub === 'fallback') {
                const value = (parts[0] || '').toLowerCase();
                if (!['on', 'off'].includes(value)) {
                    await message.reply('الاستخدام: `!ai fallback on` أو `!ai fallback off`');
                    return;
                }
                const enabled = ctx.ai.setFallbackEnabled(value === 'on');
                await message.reply(enabled ? '✅ Fallback مفعّل.' : '⚠️ Fallback مقفول. لو المزود المختار فشل، البوت ما هيسأل مزود تاني.');
                return;
            }
            if (sub === 'usage' || sub === 'استخدام') {
                const chunks = splitMessage(usageText(ctx), 3500);
                for (const chunk of chunks) await message.reply(chunk);
                return;
            }
            if (sub === 'health' || sub === 'فحص') {
                await message.reply('🩺 بفحص المزودين... دا ممكن ياخد شوية.');
                const chunks = splitMessage(await healthText(ctx), 3500);
                for (const chunk of chunks) await message.reply(chunk);
                return;
            }
            if (sub === 'reset' || sub === 'اعادة' || sub === 'إعادة') {
                ctx.ai.reset();
                ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'ai.reset' });
                await message.reply('♻️ تم تصفير الكولداون والرجوع للوضع التلقائي.');
                return;
            }
            if (sub === 'model' || sub === 'موديل' || sub === 'models') {
                if (!parts.length) {
                    const status = ctx.ai.status();
                    await message.reply([
                        '🧩 *الموديلات الحالية*',
                        ...status.providers.filter(provider => provider.enabled).map(provider => `• ${provider.id}: ${provider.model}`),
                        '',
                        'للتغيير: `!ai model gpt <model-id>`'
                    ].join('\n'));
                    return;
                }
                const provider = (parts[0] || '').toLowerCase();
                const model = parts.slice(1).join(' ');
                if (!model) {
                    await message.reply('الاستخدام: `!ai model gpt gpt-6.2-sol`');
                    return;
                }
                const saved = ctx.ai.setModel(provider, model);
                ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'ai.set_model', details: `${provider}=${saved}` });
                await message.reply(`✅ ${provider} بقى ${saved}.\nالموديل لازم يكون موجود فعلاً في حساب المزود.`);
                return;
            }

            await message.reply([
                '🤖 *أوامر AI*',
                '• `!ai status` — الحالة',
                '• `!ai providers` — المزودين',
                '• `!ai gpt|deepseek|gemini` — اختيار يدوي',
                '• `!ai auto` — رجوع للترتيب التلقائي',
                '• `!ai fallback on|off`',
                '• `!ai usage` — الاستخدام المحلي',
                '• `!ai health` — فحص حقيقي للمزودين',
                '• `!ai model <provider> <id>` — تغيير الموديل',
                '• `!ai reset` — تصفير الكولداون + auto'
            ].join('\n'));
        } catch (error) {
            await message.reply(`❌ ${error.userMessage || error.message}`);
        }
    }
};
