'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PermissionError } = require('./src/security/permissions');
const { CommandError } = require('./src/commands/helpers');
const { GroupManager } = require('./src/group/groupManager');

const commands = new Map();
const commandList = new Map();
let loaded = false;
let rootDir = path.join(__dirname, 'commands');

function walk(dir) {
    const files = [];
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
        return files;
    }
    for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walk(full));
        else if (entry.isFile() && entry.name.endsWith('.js')) files.push(full);
    }
    return files;
}

function categoryFor(file) {
    const rel = path.relative(rootDir, file).split(path.sep);
    if (rel.length > 1) return rel[0];
    return 'general';
}

/**
 * Load every command file under ./commands (recursively). Files starting
 * with "_" are helpers, not commands.
 */
function loadCommands({ logger = console, dir = null } = {}) {
    if (dir) rootDir = dir;
    commands.clear();
    commandList.clear();
    const files = walk(rootDir).sort();

    for (const file of files) {
        let command;
        try {
            command = require(file);
        } catch (error) {
            logger.error(`Command file ${path.relative(rootDir, file)} failed to load: ${error.message}`);
            continue;
        }
        if (!command || !command.name || typeof command.execute !== 'function') {
            logger.warn(`Command file ${path.relative(rootDir, file)} is missing a name or execute().`);
            continue;
        }

        command.category = command.category || categoryFor(file);
        command.description = command.description || '';
        command.file = path.relative(rootDir, file);
        const names = [command.name, ...(command.aliases || [])];
        for (const name of names) {
            const key = String(name).toLowerCase();
            const existing = commands.get(key);
            if (existing && existing !== command) {
                logger.warn(`Command alias "${key}" is already used by ${existing.name}; ignoring duplicate.`);
                continue;
            }
            commands.set(key, command);
        }
        commandList.set(String(command.name).toLowerCase(), command);
        logger.debug(`Loaded command ${command.name} (${command.category})`);
    }

    loaded = true;
    logger.info(`Loaded ${commandList.size} commands.`);
    return commands;
}

function parseCommand(text, prefix) {
    const value = String(text || '');
    if (!prefix || !value.startsWith(prefix)) return null;
    const body = value.slice(prefix.length).trim();
    if (!body) return null;
    const rawName = body.split(/\s+/)[0];
    const argsText = body.slice(rawName.length).trim();
    return { command: rawName.toLowerCase(), argsText };
}

function isMaintenance(ctx, command, message) {
    const maintenance = ctx.db ? ctx.db.getSetting('maintenance', ctx.config.maintenance) : ctx.config.maintenance;
    if (!maintenance) return false;
    if (ctx.permissions?.isOwner(message)) return false;
    return !command.maintenanceAllowed;
}

async function groupAdminCheck(ctx, sock, message) {
    const metadata = await ctx.groupManager.getMetadata(sock, message.from);
    return GroupManager.isGroupAdmin(metadata, message) || ctx.permissions.isOwner(message);
}

/**
 * Handle an incoming command. Returns true if the message was a known
 * command (including denied commands), false otherwise.
 */
async function handleCommand(client, message, text, ctx = {}) {
    if (!loaded) return false;
    const config = ctx.config || {};
    const prefix = ctx.db?.getSetting('command:prefix', config.commandPrefix || '!') || config.commandPrefix || '!';
    const parsed = parseCommand(text, prefix);
    if (!parsed) return false;

    const command = commands.get(parsed.command);
    if (!command) return false;

    const deny = async (userMessage, reason) => {
        ctx.db?.audit({
            actor: ctx.permissions?.getActorId(message) || message.sender || '',
            action: 'command.denied',
            group: message.isGroup ? message.from : '',
            target: message.sender || '',
            details: `${command.name}: ${reason}`
        });
        try { await message.reply(userMessage); } catch (_) { /* ignore */ }
        return true;
    };

    if (isMaintenance(ctx, command, message)) {
        return deny('🛠️ البوت في وضع الصيانة هسي. جرب تاني بعد شوية.', 'maintenance');
    }

    if (ctx.permissions?.assertNotBlocked) {
        try {
            ctx.permissions.assertNotBlocked(message);
        } catch (_) {
            return true; // blocked users are ignored silently
        }
    }

    if (command.ownerOnly && !ctx.permissions?.isOwner(message)) {
        return deny('🔒 الأمر دا للمالك بس.', 'owner-only');
    }
    if (command.botAdminOnly && !ctx.permissions?.isBotAdmin(message)) {
        return deny('🔒 الأمر دا لإدارة البوت بس.', 'bot-admin-only');
    }
    if (command.groupOnly && !message.isGroup) {
        return deny('الأمر دا للقروبات بس.', 'group-only');
    }
    if (command.dmOnly && message.isGroup) {
        return deny('الأمر دا في الخاص بس، عشان الخصوصية.', 'dm-only');
    }
    if ((command.groupAdminOnly || command.adminOnly) && !ctx.permissions?.isOwner(message)) {
        if (!message.isGroup) return deny('الأمر دا للقروبات بس.', 'group-only');
        try {
            const allowed = await groupAdminCheck(ctx, client, message);
            if (!allowed) return deny('الأمر دا لمشرفي القروب بس.', 'group-admin-only');
        } catch (_) {
            return deny('ما قدرت أتحقق من صلاحيات القروب هسي.', 'group-check-failed');
        }
    }

    const actor = ctx.permissions?.getActorId(message) || message.sender || message.from;
    if (!ctx.permissions?.isOwner(message) && ctx.commandLimiter) {
        const limit = ctx.config.security?.commandRateLimit || 10;
        const windowMs = ctx.config.security?.commandRateWindowMs || 60000;
        const rate = ctx.commandLimiter.consume(`cmd:${actor}`, limit, windowMs);
        if (!rate.allowed) {
            const seconds = Math.max(1, Math.ceil(rate.retryAfterMs / 1000));
            return deny(`⏳ استنى ${seconds} ثانية قبل ما تستخدم أوامر تانية.`, 'rate-limit');
        }
    }

    ctx.stats?.inc('commands');
    if (ctx.db) {
        const key = command.name;
        const record = ctx.db.commandStats.get(key) || { uses: 0 };
        record.uses = (Number(record.uses) || 0) + 1;
        record.lastUsedAt = new Date().toISOString();
        ctx.db.commandStats.set(key, record);
        if (command.ownerOnly || command.botAdminOnly) {
            ctx.db.audit({
                actor,
                action: `cmd.${command.name}`,
                group: message.isGroup ? message.from : '',
                target: message.sender || '',
                details: parsed.argsText.slice(0, 300)
            });
        }
    }

    try {
        await command.execute(client, message, parsed.argsText, {
            ...ctx,
            commands: getCommandList(),
            command
        });
    } catch (error) {
        if (error instanceof CommandError || error instanceof PermissionError) {
            try { await message.reply(error.userMessage || error.message); } catch (_) { /* ignore */ }
        } else {
            ctx.logger?.error(`Command ${command.name} failed:`, error);
            ctx.stats?.inc('errors');
            try { await message.reply('❌ حصلت مشكلة في تنفيذ الأمر. جرب تاني بعد شوية.'); } catch (_) { /* ignore */ }
        }
    }
    return true;
}

function getCommandList() {
    return [...commandList.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function getCommands() {
    return commands;
}

function resetCommandsForTests() {
    commands.clear();
    commandList.clear();
    loaded = false;
}

module.exports = {
    loadCommands,
    handleCommand,
    parseCommand,
    getCommands,
    getCommandList,
    resetCommandsForTests
};
