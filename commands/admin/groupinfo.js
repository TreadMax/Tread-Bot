'use strict';

const { groupContext } = require('./_helpers');
const { GroupManager } = require('../../src/group/groupManager');

module.exports = {
    name: 'groupinfo',
    aliases: ['معلومات-القروب', 'القروب'],
    description: 'Show information about this group.',
    category: 'admin',
    groupOnly: true,

    async execute(client, message, argsText, ctx) {
        const group = await groupContext(ctx, client, message, { requireAdmin: false });
        const metadata = group.metadata;
        const participants = metadata.participants || [];
        const admins = participants.filter(participant => GroupManager.isAdmin(participant));
        const config = group.config;
        const created = metadata.creation ? new Date(Number(metadata.creation) * 1000).toLocaleDateString('ar-SD') : 'غير معروف';
        const flags = [
            config.antilink ? 'روابط ممنوعة' : '',
            config.antispam ? 'مكافحة تكرار' : '',
            config.antiflood ? 'مكافحة إغراق' : '',
            config.welcome?.enabled ? 'ترحيب' : '',
            config.goodbye?.enabled ? 'وداع' : '',
            config.muted ? 'مقفول' : 'مفتوح'
        ].filter(Boolean).join(' · ');

        await message.reply([
            `👥 *${metadata.subject || 'بدون اسم'}*`,
            metadata.desc ? `📝 ${String(metadata.desc).slice(0, 300)}` : '',
            '',
            `الأعضاء: ${participants.length}`,
            `المشرفون: ${admins.length}`,
            `تاريخ الإنشاء: ${created}`,
            `الحماية: ${flags || 'بدون إعدادات'}`,
            `البوت مشرف: ${group.botIsAdmin ? '✅' : '❌'}`,
            `أنت مشرف: ${group.requesterIsAdmin ? '✅' : '❌'}`,
            '',
            `القوانين: ${config.rules ? `\`!rules\`` : 'ما في قوانين مضافة'}`
        ].filter(Boolean).join('\n'));
    }
};
