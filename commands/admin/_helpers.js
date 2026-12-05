'use strict';

const { CommandError } = require('../../src/commands/helpers');
const { numberPart } = require('../../src/security/permissions');
const { GroupManager } = require('../../src/group/groupManager');

async function groupContext(ctx, sock, message, { requireAdmin = true, requireBotAdmin = false } = {}) {
    if (!message.isGroup) throw new CommandError('group only', 'الأمر دا للقروبات بس.');
    const metadata = await ctx.groupManager.getMetadata(sock, message.from);
    const config = ctx.groupManager.getConfig(message.from);
    const requesterIsAdmin = GroupManager.isGroupAdmin(metadata, message) || ctx.permissions.isOwner(message);
    const botIsAdmin = GroupManager.botIsAdmin(sock, metadata);
    if (requireAdmin && !requesterIsAdmin) {
        throw new CommandError('not group admin', 'الأمر دا لمشرفي القروب بس.');
    }
    if (requireBotAdmin && !botIsAdmin) {
        throw new CommandError('bot not admin', 'البوت نفسه لازم يكون مشرف في القروب عشان ينفذ الحركة دي.');
    }
    return { metadata, config, requesterIsAdmin, botIsAdmin };
}

function resolveTargets(metadata, message, argsText) {
    const raw = [];
    for (const jid of message.mentionedJids || []) raw.push(jid);
    if (message.quoted?.author) raw.push(message.quoted.author);
    for (const number of String(argsText || '').match(/\+?\d{8,18}/g) || []) {
        raw.push(`${number.replace(/\D/g, '')}@s.whatsapp.net`);
    }

    const targets = [];
    const seen = new Set();
    const unmatched = [];
    for (const jid of raw) {
        if (!jid) continue;
        const numbers = new Set([numberPart(jid)].filter(Boolean));
        if (!numbers.size) continue;
        const participant = GroupManager.findParticipant(metadata, numbers);
        if (!participant) {
            const key = [...numbers][0];
            if (!unmatched.includes(key)) unmatched.push(key);
            continue;
        }
        const key = participant.id || [...numbers][0];
        if (seen.has(key)) continue;
        seen.add(key);
        targets.push({
            participant,
            jid: participant.id || jid,
            numbers,
            name: participant.name || participant.notify || [...numbers][0],
            isAdmin: GroupManager.isAdmin(participant)
        });
    }
    return { targets, unmatched };
}

function cleanReason(argsText) {
    return String(argsText || '')
        .replace(/@\d+/g, ' ')
        .replace(/\+?\d{8,18}/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 300);
}

function protectedTarget(ctx, sock, target) {
    const botNumbers = new Set([sock?.user?.id, sock?.user?.lid].map(numberPart).filter(Boolean));
    if ([...target.numbers].some(number => botNumbers.has(number))) return 'البوت';
    if ([...target.numbers].some(number => ctx.permissions.getOwnerIds().has(number))) return 'المالك';
    if ([...target.numbers].some(number => ctx.permissions.getBotAdminIds().has(number))) return 'أدمن البوت';
    return null;
}

function mentionOf(target) {
    const number = [...target.numbers][0];
    return number ? `@${number}` : target.name;
}

function descriptionOf(status) {
    if (status.ok) return '✅ تم';
    if (status.status === '403') return '❌ واتساب رفض (صلاحيات ناقصة)';
    if (status.status === '404') return '❌ العضو ما موجود';
    return `⚠️ الحالة ${status.status}`;
}

module.exports = {
    groupContext,
    resolveTargets,
    cleanReason,
    protectedTarget,
    mentionOf,
    descriptionOf
};
