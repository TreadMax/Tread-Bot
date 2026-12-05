'use strict';

const { calculate } = require('../../src/utils/math');

function normalizeDigits(text) {
    return String(text || '')
        .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
}

module.exports = {
    name: 'calculate',
    aliases: ['calc', 'احسب', 'حساب'],
    description: 'Calculate a math expression safely (no eval).',
    usage: 'calculate 2+2*3',
    category: 'general',

    async execute(client, message, argsText, ctx) {
        const expression = normalizeDigits(argsText);
        if (!expression) {
            await message.reply('اكتب العملية الحسابية: `!calculate 12 * (3 + 4)`');
            return;
        }
        try {
            const result = calculate(expression);
            const formatted = Number.isInteger(result) ? String(result) : String(Number(result.toFixed(10)));
            await message.reply(`🧮 ${expression} = *${formatted}*`);
        } catch (error) {
            await message.reply(`❌ ${error.message}`);
        }
    }
};
