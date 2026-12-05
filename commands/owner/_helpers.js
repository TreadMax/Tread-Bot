'use strict';

const { CommandError } = require('../../src/commands/helpers');
const { numberPart } = require('../../src/security/permissions');

function isConfirmed(argsText) {
    return /\bconfirm\b/i.test(String(argsText || '')) || /تأكيد/.test(String(argsText || ''));
}

function requireConfirm(argsText, usage) {
    if (!isConfirmed(argsText)) {
        throw new CommandError('confirmation required', `⚠️ العملية دي حساسة. للتأكيد اكتب: ${usage}`);
    }
    return true;
}

function targetFrom(message, argsText = '') {
    const mention = (message.mentionedJids || [])[0];
    if (mention) return numberPart(mention);
    if (message.quoted?.author) return numberPart(message.quoted.author);
    const match = String(argsText || '').match(/\+?\d{8,18}/);
    return match ? numberPart(match[0]) : '';
}

function targetJidFrom(message, argsText = '') {
    const mention = (message.mentionedJids || [])[0];
    if (mention) return mention;
    if (message.quoted?.author) return message.quoted.author;
    const number = targetFrom(message, argsText);
    return number ? `${number}@s.whatsapp.net` : '';
}

function formatUptime(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return [days ? `${days}ي` : '', hours ? `${hours}س` : '', minutes ? `${minutes}د` : '']
        .filter(Boolean).join(' ') || `${total}ث`;
}

module.exports = { isConfirmed, requireConfirm, targetFrom, targetJidFrom, formatUptime };
