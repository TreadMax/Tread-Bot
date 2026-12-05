'use strict';

// Lightweight project check: syntax-check every first-party JS file and load
// the command registry. No network, no WhatsApp connection.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', 'data', 'backups', 'logs', 'downloads', 'bin', 'test']);

function walk(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
        if (SKIP.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
    }
    return out;
}

const files = walk(ROOT);
let failed = 0;
for (const file of files) {
    try {
        new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
    } catch (error) {
        failed += 1;
        console.error(`❌ ${path.relative(ROOT, file)}: ${error.message}`);
    }
}
if (failed) {
    console.error(`\n${failed} file(s) failed syntax check.`);
    process.exit(1);
}
console.log(`✅ syntax: ${files.length} files`);

try {
    const { loadCommands, getCommandList } = require(path.join(ROOT, 'handler'));
    loadCommands({
        logger: {
            debug() {},
            info() {},
            warn(message) { console.warn('WARN', message); },
            error(message) { console.error('ERROR', message); }
        }
    });
    const commands = getCommandList();
    console.log(`✅ commands: ${commands.length} loaded`);
    const names = commands.map(command => command.name);
    const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
    if (duplicates.length) {
        console.error(`❌ duplicate command names: ${duplicates.join(', ')}`);
        process.exit(1);
    }
} catch (error) {
    console.error(`❌ command registry failed: ${error.stack || error.message}`);
    process.exit(1);
}
