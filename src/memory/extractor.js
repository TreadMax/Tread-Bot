'use strict';

// Rule-based memory extraction. This runs synchronously on every message and
// catches explicit, high-confidence statements. A slower AI extractor runs in
// the background for everything else (see src/ai/memoryExtraction.js).

const MIN_TEXT = 2;
const MAX_TEXT = 80;

const BAD_NAMES = new Set([
    'شنو', 'منو', 'وين', 'كيف', 'ليه', 'ليش', 'متى', 'متين', 'ايش', 'إيش',
    'بخير', 'تمام', 'زول', 'انسان', 'إنسان', 'what', 'who', 'where', 'why',
    'how', 'when', 'fine', 'good', 'here', 'there', 'tired', 'happy', 'sad'
]);

function cleanCapture(value) {
    let text = String(value || '')
        .replace(/[\u0000-\u001F]/g, ' ')
        .replace(/[.!?؟،؛;:]+$/u, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (text.length < MIN_TEXT) return '';
    if (text.split(/\s+/).length > 8) return '';
    return text.slice(0, MAX_TEXT);
}

function isBadName(name) {
    return BAD_NAMES.has(String(name).toLowerCase().trim());
}

/**
 * Extract memory candidates from a user message.
 * @returns {Array<{type: string, text: string, importance: number}>}
 */
function extractFacts(input) {
    const text = String(input || '').trim();
    if (!text || text.length > 2000) return [];
    const facts = [];
    const seen = new Set();

    const add = (type, value, importance = 2) => {
        const cleaned = cleanCapture(value);
        if (!cleaned) return;
        if (type === 'name' && isBadName(cleaned)) return;
        const key = cleaned.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        facts.push({ type, text: cleaned, importance });
    };

    // Names: "اسمي محمد", "نادني أبو", "my name is John", "call me Sam"
    const arabicName = text.match(/(?:^|\s)(?:اسمي|أنا\s+اسمي|انا\s+اسمي|نادني|نادوني|سموني|قول\s+لي)\s+([؀-ۿ][؀-ۿ\s'-]{1,40})/u);
    if (arabicName) add('name', arabicName[1], 3);
    const englishName = text.match(/\b(?:my name is|call me)\s+([A-Za-z][A-Za-z'-]{1,30}(?:\s+[A-Za-z][A-Za-z'-]{1,30})?)/i);
    if (englishName) add('name', englishName[1], 3);

    // Preferences: "أحب القهوة", "ما بحب الزحمة", "I like tea"
    const arabicPreference = text.match(/(?:أنا\s+)?(?:أحب|بحب|أكره|بكره|ما\s+بحب|ما\s+أحب|ما\s+احب|بفضل|أفضل)\s+([^.!?؟\n]{2,70})/u);
    if (arabicPreference) add('preference', `يحب/يكره: ${cleanCapture(arabicPreference[1])}`, 2);
    const englishPreference = text.match(/\b(?:i like|i love|i hate|i prefer)\s+([^.!?\n]{2,70})/i);
    if (englishPreference) add('preference', `likes/hates: ${cleanCapture(englishPreference[1])}`, 2);

    // Location: "أنا من بورتسودان", "I'm from Khartoum"
    const arabicFrom = text.match(/(?:أنا\s+من|انا\s+من)\s+([؀-ۿA-Za-z\s'-]{2,40})/u);
    if (arabicFrom) add('location', `من ${cleanCapture(arabicFrom[1])}`, 2);
    const englishFrom = text.match(/\b(?:i am from|i'm from)\s+([A-Za-z\s'-]{2,40})/i);
    if (englishFrom) add('location', `from ${cleanCapture(englishFrom[1])}`, 2);

    // Work / study
    const work = text.match(/(?:^|\s)((?:أنا|انا)\s+(?:طالب|طالبة|مهندس|مهندسة|مطور|مطورة|دكتور|دكتورة|معلم|معلمة|محاسب|محاسبة|صحفي|صحفية)(?:\s+(?:في|بـ|ب)\s+[^.!?؟\n]{2,40})?)/u);
    if (work) add('work', work[1], 2);
    const workEn = text.match(/\b(i (?:work|study) (?:as|at|in)\s+[^.!?\n]{2,50})/i);
    if (workEn) add('work', workEn[1], 2);

    // Explicit "remember ..." in Arabic or English
    const remember = text.match(/(?:^|\s)(?:اتذكر|تذكر|خليك\s+فاكر|remember)\s*(?:إن|ان|that)?\s+(.{3,100})/iu);
    if (remember) add('explicit', cleanCapture(remember[1]), 3);

    return facts;
}

module.exports = { extractFacts, cleanCapture, BAD_NAMES };
