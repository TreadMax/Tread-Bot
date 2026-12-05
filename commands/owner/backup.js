'use strict';

module.exports = {
    name: 'backup',
    aliases: ['نسخة-احتياطية', 'احتياطي'],
    description: 'Create or list database backups (owner).',
    usage: 'backup [label] | backup list',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const args = String(argsText || '').trim();
        if (args.toLowerCase() === 'list' || args === 'قائمة') {
            const backups = ctx.db.listBackups();
            await message.reply(backups.length
                ? ['🗂️ *النسخ الاحتياطية*', ...backups.slice(0, 10).map((backup, index) =>
                    `${index + 1}. \`${backup.name}\` — ${backup.manifest?.createdAt ? new Date(backup.manifest.createdAt).toLocaleString('ar-SD') : 'بدون تاريخ'}`
                )].join('\n')
                : 'ما في نسخ احتياطية بعد.');
            return;
        }

        const label = args || 'manual';
        try {
            const backup = ctx.db.backup(label);
            ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'db.backup', details: backup.name });
            await message.reply([
                '✅ *تم إنشاء نسخة احتياطية*',
                `الاسم: \`${backup.name}\``,
                `المجموعات: ${Object.keys(backup.manifest.collections).length}`,
                backup.manifest.collections.histories !== undefined ? `المحادثات: ${backup.manifest.collections.histories}` : '',
                backup.manifest.collections.memories !== undefined ? `الحقائق: ${backup.manifest.collections.memories}` : '',
                '',
                'النسخة محفوظة في مجلد backups على السيرفر.'
            ].filter(Boolean).join('\n'));
        } catch (error) {
            await message.reply(`❌ فشل النسخ الاحتياطي: ${error.message}`);
        }
    }
};
