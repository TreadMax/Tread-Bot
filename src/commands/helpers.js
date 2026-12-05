'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { tempDir } = require('../utils/files');

class CommandError extends Error {
    constructor(message, userMessage = message) {
        super(message);
        this.name = 'CommandError';
        this.userMessage = userMessage;
        this.code = 'COMMAND_ERROR';
    }
}

function requireArgs(argsText, usage) {
    const value = String(argsText || '').trim();
    if (!value) throw new CommandError('missing arguments', `الاستخدام: ${usage}`);
    return value;
}

function parseOnOff(value, defaultValue = null) {
    const text = String(value || '').trim().toLowerCase();
    if (['on', '1', 'true', 'yes', 'شغل', 'فعل', 'فعّل', 'اتشغل'].includes(text)) return true;
    if (['off', '0', 'false', 'no', 'قفل', 'اطفي', 'أطفي', 'اوقف', 'أوقف'].includes(text)) return false;
    return defaultValue;
}

function getMediaTarget(message, allowedTypes = null) {
    const types = allowedTypes ? new Set(allowedTypes) : null;
    const matches = target => target && target.hasMedia && (!types || types.has(target.type));
    if (matches(message)) return message;
    if (matches(message.quoted)) return message.quoted;
    return null;
}

async function downloadTarget(target) {
    if (!target?.download) return null;
    const media = await target.download();
    if (!media?.buffer?.length) return null;
    return {
        buffer: media.buffer,
        mimetype: String(media.mimetype || '').split(';')[0].toLowerCase(),
        type: target.type
    };
}

function writeTemp(buffer, extension, prefix = 'tread-') {
    const dir = tempDir(prefix);
    const ext = String(extension || 'bin').replace(/^\./, '');
    const file = path.join(dir, `input.${ext}`);
    fs.writeFileSync(file, buffer);
    return { dir, file };
}

function removeDir(dir) {
    if (!dir) return;
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}

async function getGroupContext(ctx, sock, message) {
    if (!message.isGroup) throw new CommandError('group only', 'الأمر دا للقروبات بس.');
    const groupManager = ctx.groupManager;
    const metadata = await groupManager.getMetadata(sock, message.from);
    const config = groupManager.getConfig(message.from);
    const requesterIsAdmin = ctx.groupManager.constructor.isGroupAdmin(metadata, message) || ctx.permissions.isOwner(message);
    const botIsAdmin = ctx.groupManager.constructor.botIsAdmin(sock, metadata);
    return { metadata, config, requesterIsAdmin, botIsAdmin };
}

async function requireGroupAdmin(ctx, sock, message) {
    const group = await getGroupContext(ctx, sock, message);
    if (!group.requesterIsAdmin) throw new CommandError('not group admin', 'الأمر دا لمشرفي القروب بس.');
    return group;
}

async function requireBotAdmin(group) {
    if (!group.botIsAdmin) {
        throw new CommandError('bot not admin', 'البوت نفسه لازم يكون مشرف في القروب عشان ينفذ الحركة دي.');
    }
    return true;
}

function mentionFor(jidOrNumber) {
    const raw = String(jidOrNumber || '');
    if (!raw) return '';
    if (raw.includes('@')) return `@${raw.split('@')[0].split(':')[0]}`;
    return `@${raw.replace(/\D/g, '')}`;
}

function formatList(items, empty = 'ما في حاجة.') {
    if (!Array.isArray(items) || items.length === 0) return empty;
    return items.map((item, index) => `${index + 1}. ${item}`).join('\n');
}

module.exports = {
    CommandError,
    requireArgs,
    parseOnOff,
    getMediaTarget,
    downloadTarget,
    writeTemp,
    removeDir,
    getGroupContext,
    requireGroupAdmin,
    requireBotAdmin,
    mentionFor,
    formatList
};
