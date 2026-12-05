'use strict';

const { requireConfirm } = require('./_helpers');

module.exports = {
    name: 'restore',
    aliases: ['استعادة', 'رجوع-نسخة'],
    description: 'Restore a database backup (owner).',
    usage: 'restore <backup-name> confirm',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const args = String(argsText || '').trim();
        if (!args) {
            const backups = ctx.db.listBackups();
            await message.reply(backups.length
                ? ['🗂️ *النسخ المتاحة*', ...backups.slice(0, 10).map(backup => `• \`${backup.name}\``), '', 'للاستعادة: `!restore <الاسم> confirm`'].join('\n')
                : 'ما في نسخ احتياطية للاستعادة.');
            return;
        }
        const name = args.split(/\s+/)[0];
        requireConfirm(args, `!restore ${name} confirm`);
        try {
            const result = ctx.db.restore(name);
            ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'db.restore', details: name });
            await message.reply([
                '✅ *تمت الاستعادة*',
                `المجموعات: ${Object.entries(result.restored).map(([key, count]) => `${key}=${count}`).join(', ')}`,
                `نسخة أمان قبل الاستعادة: \`${result.safetyBackup}\``,
                '',
                'يُفضّل `!restart confirm` عشان كل المكونات تعيد تحميل البيانات.'
            ].join('\n'));
        } catch (error) {
            await message.reply(`❌ فشلت الاستعادة: ${error.message}`);
        }
    }
};
