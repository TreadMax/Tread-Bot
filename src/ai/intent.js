'use strict';

const { normalizeForMatch } = require('../utils/text');

const GREETING = /^(?:السلام\s*عليكم|سلام|هلا|أهلا|اهلا|هاي|هي|مرحبا|صباح\s*الخير|مساء\s*الخير|كيفك|كيف\s*حالك|عامل\s*شنو|أخبارك|اخبارك|hi|hello|hey|good\s*morning|good\s*evening)\b/i;
const GRATITUDE = /^(?:شكرا|شكرًا|تسلم|مشكور|جزاك|thanks|thank you|appreciate)\b/i;
const JOKE = /(ههه+|😂|🤣|نكتة|نكته|ضحك|joke|funny|lol|😂)/i;
const SAD = /(حزين|حزينة|زعلان|زعلانة|تعبان|تعبانة|مضغوط|مضغوطة|مكتئب|مكتئبة|فقدت|وفاة|مات|ماتت|مشكلة كبيرة|sad|depressed|stressed|grieving|lost someone|anxious)/i;
const SERIOUS = /(مهم|ضروري|عاجل|مساعدة|ساعدني|مشكلة|ورطة|محتاج|serious|urgent|important|help me|emergency|problem)/i;
const TECHNICAL = /(كود|برمجة|برمجه|بايثون|جافاسكربت|جافا|خطأ|ايرور|error|bug|code|javascript|typescript|node\.?js|python|api|database|sql|server|linux|docker|react|html|css|git|php)/i;
const QUESTION_START = /^(?:شنو|منو|وين|كيف|ليه|ليش|لماذا|متى|متين|هل|ممكن|ينفع|أقدر|اقدر|عاوز|عايز|ما\s*هو|ما\s*هي|what|who|where|how|why|when|can you|could you|do you|is it|are you)\b/i;
const CASUAL = /^(?:تمام|طيب|أيوة|ايوه|أها|اها|خلاص|ماشي|ok|okay|cool|nice|حلو|والله|بصراحة|بصراحه)\b/i;

const ARABIC_RE = /[؀-ۿ]/g;
const LATIN_RE = /[A-Za-z]/g;

function detectLanguage(text) {
    const value = String(text || '');
    const arabic = (value.match(ARABIC_RE) || []).length;
    const latin = (value.match(LATIN_RE) || []).length;
    if (arabic === 0 && latin === 0) return 'unknown';
    if (arabic >= latin) return 'ar';
    if (latin >= arabic * 2) return 'en';
    return 'mixed';
}

/**
 * Cheap, deterministic intent classification. This is a hint for tone and
 * length; the model still does the real understanding.
 */
function classifyIntent(input) {
    const text = String(input || '').trim();
    const normalized = normalizeForMatch(text);
    const language = detectLanguage(text);
    if (!text) {
        return { type: 'media', tone: 'casual', expectedLength: 'short', language, isQuestion: false };
    }

    const words = text.split(/\s+/).length;
    let type = 'casual';

    if (GREETING.test(text) || GREETING.test(normalized)) type = 'greeting';
    else if (GRATITUDE.test(text)) type = 'gratitude';
    else if (JOKE.test(text)) type = 'joke';
    else if (SAD.test(text)) type = 'sad';
    else if (TECHNICAL.test(text)) type = 'technical';
    else if (SERIOUS.test(text)) type = 'serious';
    else if (text.includes('?') || text.includes('؟') || QUESTION_START.test(text) || QUESTION_START.test(normalized)) type = 'question';
    else if (CASUAL.test(text) && words <= 6) type = 'casual';

    let tone = 'casual';
    if (type === 'sad') tone = 'empathetic';
    else if (type === 'serious' || type === 'technical') tone = 'serious';
    else if (type === 'joke') tone = 'playful';
    else if (type === 'greeting' || type === 'gratitude') tone = 'warm';
    else if (type === 'question') tone = 'helpful';

    let expectedLength = 'medium';
    if (['greeting', 'gratitude', 'joke', 'casual'].includes(type)) expectedLength = 'short';
    if (type === 'sad' && words <= 12) expectedLength = 'short';
    if (type === 'technical' || type === 'serious' || words > 30) expectedLength = 'long';
    if (type === 'question' && words > 20) expectedLength = 'long';

    return {
        type,
        tone,
        expectedLength,
        language,
        isQuestion: type === 'question',
        isSerious: type === 'serious' || type === 'technical' || type === 'sad',
        isPlayful: type === 'joke'
    };
}

module.exports = { classifyIntent, detectLanguage };
