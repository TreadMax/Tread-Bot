'use strict';

const { targetFrom, requireConfirm } = require('./_helpers');
const { CommandError } = require('../../src/commands/helpers');

module.exports = {
    name: 'removeowner',
    aliases: ['احذف-مالك', 'امسح-مالك'],
    description: 'Remove a DB-added owner (env owner is protected).',
    usage: 'removeowner <number|@mention> confirm',
    category: 'owner',
    ownerOnly: true,

    async execute(client, message, argsText, ctx) {
        const number = targetFrom(message, argsText);
        if (!number) throw new CommandError('missing target', 'حدد رقم المالك.');
        requireConfirm(argsText, `!removeowner ${number} confirm`);
        const result = ctx.permissions.removeOwner(number);
        ctx.db.audit({ actor: ctx.permissions.getActorId(message), action: 'owner.remove', target: number, details: result.reason || '' });
        if (result.removed) {
            await message.reply(`✅ اتشال ${number} من قائمة المالكين.`);
        } else if (result.reason === 'env-owner-protected') {
            await message.reply('🔒 المالك دا متعرّف عليه من `OWNER_ID` في .env، ما ينشال من الأوامر. عدّل .env وأعد التشغيل.');
        } else {
            await message.reply(`ما لقيت ${number} في قائمة مالكي قاعدة البيانات.`);
        }
    }
};
