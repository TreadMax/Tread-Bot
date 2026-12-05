'use strict';

const { splitMessage } = require('../../src/utils/text');

function shortId(id) {
    return String(id || '').slice(0, 8);
}

function formatFact(fact) {
    return `• \`${shortId(fact.id)}\` ${fact.text}`;
}

module.exports = {
    name: 'memory',
    aliases: ['ذاكرة', 'ذكريات'],
    description: 'View, add, search or clear your private memory.',
    usage: 'memory [show|search|add|delete|clear|export]',
    category: 'general',
    dmOnly: false,

    async execute(client, message, argsText, ctx) {
        const parts = String(argsText || '').trim().split(/\s+/);
        const sub = (parts.shift() || '').toLowerCase();
        const rest = parts.join(' ').trim();
        const actor = ctx.permissions.getActorId(message);
        const owner = ctx.permissions.isOwner(message);

        if (message.isGroup && !['add', 'help', 'عرض'].includes(sub)) {
            await message.reply('🔒 ذاكرتك خاصة. استخدم أوامر الذاكرة في الخاص عشان ما تنكشف معلوماتك للقروب.');
            return;
        }

        if (!sub || sub === 'help' || sub === 'مساعدة') {
            const stats = ctx.memory.listFacts(actor, { limit: 100 }).length;
            await message.reply([
                '🧠 *الذاكرة*',
                `عندك ${stats} حقيقة محفوظة.`,
                '',
                '• `!memory show` — اعرض ذاكرتك',
                '• `!memory search <كلمة>` — دوّر في ذاكرتك',
                '• `!memory add <معلومة>` — احفظ معلومة بنفسك',
                '• `!memory delete <ID>` — امسح حقيقة',
                '• `!memory clear confirm` — امسح كل حقائقك',
                '• `!memory export` — صدّر ذاكرتك كملف JSON',
                '',
                'ذاكرتك ما بتتشارك مع أي عضو تاني.'
            ].join('\n'));
            return;
        }

        if (sub === 'show' || sub === 'عرض') {
            const facts = ctx.memory.listFacts(actor, { limit: 50 });
            if (!facts.length) {
                await message.reply('ذاكرتك فاضية هسي. لو عاوز تحفظ حاجة استخدم `!memory add`.');
                return;
            }
            const chunks = splitMessage([
                '🧠 *ذاكرتك الخاصة*',
                ...facts.map(formatFact),
                '',
                `الإجمالي: ${facts.length}`
            ].join('\n'), 3500);
            for (const chunk of chunks) await message.reply(chunk);
            return;
        }

        if (sub === 'search' || sub === 'بحث' || sub === 'دوّر') {
            if (!rest) {
                await message.reply('اكتب كلمة للبحث: `!memory search قهوة`');
                return;
            }
            const facts = ctx.memory.searchFacts(actor, rest, { limit: 20 });
            if (!facts.length) {
                await message.reply(`ما لقيت حاجة عن "${rest}" في ذاكرتك.`);
                return;
            }
            const chunks = splitMessage([
                `🔎 *نتائج البحث عن "${rest}"*`,
                ...facts.map(formatFact)
            ].join('\n'), 3500);
            for (const chunk of chunks) await message.reply(chunk);
            return;
        }

        if (sub === 'add' || sub === 'اضف' || sub === 'أضف') {
            if (!rest) {
                await message.reply('اكتب المعلومة بعد الأمر: `!memory add بحب القهوة السادة`');
                return;
            }
            if (rest.length > 300) {
                await message.reply('المعلومة طويلة شديد (الحد 300 حرف).');
                return;
            }
            const result = ctx.memory.addFact({
                ownerId: actor,
                chatId: message.from,
                scope: 'user',
                type: 'fact',
                text: rest,
                visibility: 'private',
                importance: 3,
                source: 'user'
            });
            await message.reply(result
                ? '✅ حفظت المعلومة دي في ذاكرتك الخاصة.'
                : 'ما قدرت أحفظ المعلومة دي.');
            return;
        }

        if (sub === 'delete' || sub === 'امسح' || sub === 'احذف') {
            if (!rest) {
                await message.reply('اكتب ID الحقيقة: `!memory delete 1a2b3c4d`');
                return;
            }
            const facts = ctx.memory.listFacts(actor, { limit: 500 });
            const fact = facts.find(item => String(item.id).toLowerCase().startsWith(rest.toLowerCase()));
            if (!fact) {
                await message.reply('ما لقيت حقيقة بالـ ID دا.');
                return;
            }
            const removed = ctx.memory.deleteFact(fact.id, actor);
            await message.reply(removed ? '🗑️ اتمسحت.' : 'ما قدرت أمسح الحقيقة دي.');
            return;
        }

        if (sub === 'clear' || sub === 'امسح-الكل') {
            if (rest.toLowerCase() !== 'confirm') {
                await message.reply('⚠️ دا هيمسح كل حقائقك. للتأكيد: `!memory clear confirm`');
                return;
            }
            const removed = ctx.memory.clearUser(actor);
            await message.reply(`🗑️ اتمسحت ${removed} حقيقة من ذاكرتك.`);
            return;
        }

        if (sub === 'export' || sub === 'تصدير') {
            const data = ctx.memory.exportUser(actor);
            await message.send({
                document: Buffer.from(JSON.stringify(data, null, 2)),
                mimetype: 'application/json',
                fileName: `tread-memory-${actor}.json`,
                caption: '📦 دي نسخة من ذاكرتك الخاصة. خليها في مكان آمن.'
            });
            return;
        }

        if (sub === 'inspect' || sub === 'فحص') {
            if (!owner) {
                await message.reply('🔒 الأمر دا للمالك بس.');
                return;
            }
            if (!rest) {
                await message.reply('اكتب رقم المستخدم: `!memory inspect 249...`');
                return;
            }
            const target = rest.replace(/\D/g, '');
            const facts = ctx.memory.listFacts(target, { limit: 50 });
            ctx.db.audit({ actor, action: 'memory.owner_inspect', target, details: `facts=${facts.length}` });
            await message.reply(facts.length
                ? [`🧠 *ذاكرة ${target}*`, ...facts.map(formatFact)].join('\n')
                : `ما في ذاكرة محفوظة للرقم ${target}.`);
            return;
        }

        if (sub === 'purge' || sub === 'مسح') {
            if (!owner) {
                await message.reply('🔒 الأمر دا للمالك بس.');
                return;
            }
            const target = (parts[0] || '').replace(/\D/g, '');
            const confirm = (parts[1] || '').toLowerCase();
            if (!target || confirm !== 'confirm') {
                await message.reply('الاستخدام: `!memory purge <رقم> confirm`');
                return;
            }
            const removed = ctx.memory.clearUser(target);
            ctx.db.audit({ actor, action: 'memory.owner_purge', target, details: `removed=${removed}` });
            await message.reply(`🗑️ اتمسحت ${removed} حقيقة للمستخدم ${target}.`);
            return;
        }

        await message.reply('استخدم `!memory help` عشان تشوف الخيارات المتاحة.');
    }
};
