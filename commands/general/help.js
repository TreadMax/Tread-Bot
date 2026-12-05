'use strict';

const { splitMessage } = require('../../src/utils/text');

const CATEGORY_LABELS = {
    general: 'عامة',
    ai: 'الذكاء الاصطناعي',
    owner: 'المالك',
    admin: 'إدارة القروبات',
    media: 'الميديا'
};

function commandLine(prefix, command) {
    const usage = command.usage ? `${prefix}${command.usage}` : `${prefix}${command.name}`;
    return `• *${usage}* — ${command.description || 'بدون وصف'}`;
}

module.exports = {
    name: 'help',
    aliases: ['مساعدة', 'اوامر', 'أوامر'],
    description: 'Show available commands or details about one command.',
    usage: 'help [command]',
    category: 'general',
    maintenanceAllowed: true,

    async execute(client, message, argsText, ctx) {
        const prefix = ctx.db.getSetting('command:prefix', ctx.config.commandPrefix);
        const isOwner = ctx.permissions.isOwner(message);
        const all = (ctx.commands || []).filter(command => !command.hidden);
        const visible = all.filter(command => isOwner || !command.ownerOnly);

        if (argsText) {
            const needle = argsText.trim().toLowerCase();
            const command = visible.find(item =>
                item.name.toLowerCase() === needle ||
                (item.aliases || []).some(alias => String(alias).toLowerCase() === needle)
            );
            if (!command) {
                await message.reply(`ما لقيت الأمر دا. جرب *${prefix}help* عشان تشوف الأوامر.`);
                return;
            }
            const lines = [
                `📖 *${prefix}${command.name}*`,
                command.description || 'بدون وصف',
                command.usage ? `الاستخدام: ${prefix}${command.usage}` : '',
                command.aliases?.length ? `الأسماء البديلة: ${command.aliases.map(alias => `${prefix}${alias}`).join(', ')}` : '',
                `الفئة: ${CATEGORY_LABELS[command.category] || command.category}`,
                command.ownerOnly ? '🔒 للمالك فقط' : '',
                command.groupAdminOnly || command.adminOnly ? '👑 لمشرفي القروب' : '',
                command.groupOnly ? '👥 للقروبات فقط' : '',
                command.dmOnly ? '💬 للخاص فقط' : ''
            ].filter(Boolean);
            await message.reply(lines.join('\n'));
            return;
        }

        const byCategory = new Map();
        for (const command of visible) {
            const category = command.category || 'general';
            if (!byCategory.has(category)) byCategory.set(category, []);
            byCategory.get(category).push(command);
        }

        const sections = [
            `🤖 *${ctx.config.botName} — الأوامر*`,
            `البادئة: *${prefix}*`,
            ''
        ];
        const order = ['general', 'media', 'admin', 'ai', 'owner'];
        for (const category of order) {
            const commands = byCategory.get(category);
            if (!commands?.length) continue;
            sections.push(`*${CATEGORY_LABELS[category] || category}*`);
            for (const command of commands.sort((a, b) => a.name.localeCompare(b.name))) {
                sections.push(commandLine(prefix, command));
            }
            sections.push('');
        }
        for (const [category, commands] of byCategory.entries()) {
            if (order.includes(category)) continue;
            sections.push(`*${CATEGORY_LABELS[category] || category}*`);
            for (const command of commands) sections.push(commandLine(prefix, command));
            sections.push('');
        }
        sections.push(`للتفاصيل: ${prefix}help <الأمر>`);

        const chunks = splitMessage(sections.join('\n'), 3500).slice(0, 4);
        for (const chunk of chunks) await message.reply(chunk);
    }
};
