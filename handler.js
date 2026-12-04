const fs = require('fs');
const path = require('path');

const PREFIX = '!'; // Command prefix
const commands = new Map();

// Load command files dynamically
function loadCommands() {
    const dir = path.join(__dirname, 'commands');
    const files = fs.readdirSync(dir).filter(file => file.endsWith('.js'));

    for (const file of files) {
        const command = require(path.join(dir, file));

        if (!command.name || typeof command.execute !== 'function') {
            console.warn(`Command file ${file} is missing a 'name' property or 'execute' function.`);
            continue;
        }

        const names = [command.name, ...(command.aliases || [])];
        for (const name of names) {
            commands.set(name.toLowerCase(), command);
        }

        console.log(`Loaded command: ${PREFIX}${command.name}`);
    }
}

// Split "!pick tea, coffee" into { command: 'pick', argsText: 'tea, coffee' }
function parseCommand(text) {
    if (!text.startsWith(PREFIX)) return null;

    const body = text.slice(PREFIX.length).trim();
    if (!body) return null;

    const rawName = body.split(/\s+/)[0];
    const argsText = body.slice(rawName.length).trim();

    return { command: rawName.toLowerCase(), argsText };
}

// Handle incoming commands. Returns true if the message was a command.
async function handleCommand(client, message, text) {
    const parsed = parseCommand(text);
    if (!parsed) return false;

    const command = commands.get(parsed.command);
    if (!command) return false;

    try {
        await command.execute(client, message, parsed.argsText);
    } catch (err) {
        console.error(`Error executing command ${command.name}:`, err);
        await message.reply('❌ An error occurred while executing the command.');
    }
    return true;
}

module.exports = { loadCommands, handleCommand };
