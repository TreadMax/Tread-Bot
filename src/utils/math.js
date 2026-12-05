'use strict';

// Tiny recursive-descent calculator. No eval(), no Function(), no variables.
// Supports + - * / % ^, parentheses, unary signs, constants and a few math
// functions. Input length is capped by callers as well as here.

const FUNCTIONS = {
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    abs: Math.abs,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    log: Math.log10,
    ln: Math.log,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    sign: Math.sign
};

const CONSTANTS = {
    pi: Math.PI,
    π: Math.PI,
    e: Math.E
};

function tokenize(input) {
    const tokens = [];
    const text = String(input).replace(/\s+/g, '');
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (/[0-9.]/.test(ch)) {
            let j = i;
            while (j < text.length && /[0-9.]/.test(text[j])) j++;
            const raw = text.slice(i, j);
            if ((raw.match(/\./g) || []).length > 1) throw new Error('رقم غير صحيح');
            const value = Number(raw);
            if (!Number.isFinite(value)) throw new Error('رقم غير صحيح');
            tokens.push({ type: 'number', value });
            i = j;
            continue;
        }
        if (/[A-Za-zπ]/.test(ch)) {
            let j = i;
            while (j < text.length && /[A-Za-zπ]/.test(text[j])) j++;
            tokens.push({ type: 'name', value: text.slice(i, j).toLowerCase() });
            i = j;
            continue;
        }
        if ('+-*/%^()'.includes(ch)) {
            tokens.push({ type: ch });
            i++;
            continue;
        }
        throw new Error(`رمز غير مسموح: ${ch}`);
    }
    tokens.push({ type: 'eof' });
    return tokens;
}

function calculate(input) {
    const source = String(input || '').trim();
    if (!source) throw new Error('اكتب العملية الحسابية');
    if (source.length > 200) throw new Error('العملية طويلة شديد');
    if (!/^[0-9+\-*/%^().,\sA-Za-zπ]+$/.test(source)) throw new Error('العملية فيها رموز غير مسموحة');

    const tokens = tokenize(source);
    let pos = 0;
    const peek = () => tokens[pos];
    const take = () => tokens[pos++];

    function parseExpr() {
        let value = parseTerm();
        while (peek().type === '+' || peek().type === '-') {
            const op = take().type;
            const right = parseTerm();
            value = op === '+' ? value + right : value - right;
        }
        return value;
    }

    function parseTerm() {
        let value = parseUnary();
        while (['*', '/', '%'].includes(peek().type)) {
            const op = take().type;
            const right = parseUnary();
            if ((op === '/' || op === '%') && right === 0) throw new Error('ما يمكن القسمة على صفر');
            if (op === '*') value *= right;
            else if (op === '/') value /= right;
            else value %= right;
        }
        return value;
    }

    function parseUnary() {
        if (peek().type === '+') {
            take();
            return parseUnary();
        }
        if (peek().type === '-') {
            take();
            return -parseUnary();
        }
        return parsePower();
    }

    function parsePower() {
        const base = parsePrimary();
        if (peek().type === '^') {
            take();
            const exponent = parseUnary();
            const result = Math.pow(base, exponent);
            if (!Number.isFinite(result)) throw new Error('النتيجة كبيرة شديد');
            return result;
        }
        return base;
    }

    function parsePrimary() {
        const token = take();
        if (token.type === 'number') return token.value;
        if (token.type === '(') {
            const value = parseExpr();
            if (take().type !== ')') throw new Error('قوس ناقص');
            return value;
        }
        if (token.type === 'name') {
            const name = token.value;
            if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) return CONSTANTS[name];
            if (Object.prototype.hasOwnProperty.call(FUNCTIONS, name)) {
                if (take().type !== '(') throw new Error(`الدالة ${name} تحتاج أقواس`);
                const arg = parseExpr();
                if (take().type !== ')') throw new Error('قوس ناقص');
                return FUNCTIONS[name](arg);
            }
            throw new Error(`اسم غير معروف: ${name}`);
        }
        throw new Error('العملية غير مكتملة');
    }

    const result = parseExpr();
    if (peek().type !== 'eof') throw new Error('فيه حاجة زيادة في العملية');
    if (!Number.isFinite(result)) throw new Error('النتيجة غير صحيحة');
    return result;
}

module.exports = { calculate };
