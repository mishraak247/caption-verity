// Tokenization, normalization v1, and critical-token classification.
//
// Normalization v1 (named and versioned — changing it changes WER):
//   - Unicode NFC, case folded, surrounding punctuation stripped
//   - a small contraction table expanded (don't -> do not, can't -> cannot)
//   - digit grouping / number-word / currency-format differences are FORMAT
//     only when the values are provably equal AND the grouping is valid
//     (western 1,200 or Indian 1,20,000); malformed grouping ($12,00) is
//     critical, because a reader cannot tell what value was meant.
// No currency, timezone, or locale is hard-coded as "the" default: symbols
// and codes are recognised as data, values are compared as plain numbers.

export const NORMALIZATION_VERSION = 'v1';

const CONTRACTIONS = new Map(Object.entries({
  "don't": ['do', 'not'], "doesn't": ['does', 'not'], "didn't": ['did', 'not'],
  "isn't": ['is', 'not'], "aren't": ['are', 'not'], "wasn't": ['was', 'not'],
  "weren't": ['were', 'not'], "won't": ['will', 'not'], "can't": ['cannot'],
  "cannot": ['cannot'], "couldn't": ['could', 'not'], "shouldn't": ['should', 'not'],
  "wouldn't": ['would', 'not'], "haven't": ['have', 'not'], "hasn't": ['has', 'not'],
  "hadn't": ['had', 'not'], "ain't": ['is', 'not'], "never": ['never'],
}));

// Negations: English, Hindi and Marathi (Devanagari + common romanisation).
export const NEGATIONS = new Set([
  'not', 'no', 'never', 'none', 'nobody', 'nothing', 'neither', 'nor', 'cannot',
  'नहीं', 'नही', 'ना', 'मत', 'कभी नहीं', 'नाही', 'नको', 'नव्हे',
  'nahi', 'nahin', 'naa', 'mat', 'nahī', 'nako',
]);

const MONTHS = new Set([
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  'जनवरी', 'फ़रवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त',
  'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
  'जानेवारी', 'फेब्रुवारी', 'एप्रिल', 'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर',
]);

// Number words (single-token values; multi-token "twelve hundred" is compared
// token by token, which is documented as a v1 limit).
export const NUMBER_WORDS = new Map(Object.entries({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  million: 1e6, billion: 1e9, lakh: 1e5, crore: 1e7,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5,
  'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12,
  'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'सौ': 100, 'हज़ार': 1000,
  'हजार': 1000, 'लाख': 1e5, 'करोड़': 1e7,
  'दोन': 2, 'पाच': 5, 'सहा': 6, 'बारा': 12, 'वीस': 20, 'पन्नास': 50, 'शंभर': 100,
  ek: 1, do: 2, teen: 3, chaar: 4, paanch: 5, chhah: 6, saat: 7, aath: 8,
  nau: 9, das: 10, baarah: 12, bees: 20, sau: 100, hazaar: 1000,
}));

const CURRENCY_RE = /^[$€£₹¥₽₩]|^(usd|eur|gbp|inr|jpy|cny|aud|cad|aed|rs\.?|रु\.?)/i;
const DATE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$|^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/;
const NUMERIC_RE = /^[+-]?[$€£₹¥₽₩]?[\d०-९][\d०-९,]*(\.\d+)?%?$/;

const DEVANAGARI_DIGITS = '०१२३४५६७८९';
export function foldDigits(s) {
  return s.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
}

/**
 * Parse a numeric token. Returns { value, currency, percent, groupingValid }
 * or null. Grouping is valid when commas follow western (1,200 / 12,000,000)
 * or Indian (1,20,000 / 12,00,000) convention, or there are no commas.
 */
export function parseNumericToken(raw) {
  const t = foldDigits(String(raw).trim());
  if (!NUMERIC_RE.test(t)) return null;
  const currencyMatch = t.match(/^[$€£₹¥₽₩]/);
  const percent = t.endsWith('%');
  const body = t.replace(/^[+-]?[$€£₹¥₽₩]/, '').replace(/%$/, '');
  const [intPart, fracPart] = body.split('.');
  let groupingValid = true;
  if (intPart.includes(',')) {
    const western = /^\d{1,3}(,\d{3})+$/.test(intPart);
    const indian = /^\d{1,2}(,\d{2})*,\d{3}$/.test(intPart);
    groupingValid = western || indian;
  }
  const value = Number(body.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  return { value, currency: currencyMatch ? currencyMatch[0] : null, percent, groupingValid };
}

export function normalizeToken(raw) {
  return foldDigits(String(raw).normalize('NFC'))
    .toLowerCase()
    .replace(/^[^\p{L}\p{M}\p{N}$€£₹¥₽₩%]+/u, '')
    .replace(/[^\p{L}\p{M}\p{N}$€£₹¥₽₩%]+$/u, '');
}

function isCapitalized(raw) {
  // Latin / Cyrillic / Greek style capitalisation; Devanagari has no case,
  // which is exactly why the glossary exists.
  return /^\p{Lu}/u.test(raw) && /\p{Ll}/u.test(raw.slice(1) || 'a');
}

/**
 * Split text into tokens. Each token: { raw, norm, sentenceStart }.
 * Contractions expand to multiple tokens sharing the raw form.
 */
export function tokenize(text) {
  const tokens = [];
  const parts = String(text).normalize('NFC').split(/\s+/).filter(Boolean);
  let sentenceStart = true;
  for (const part of parts) {
    const norm = normalizeToken(part);
    if (!norm) { if (/[.!?…।]$/.test(part)) sentenceStart = true; continue; }
    const expansion = CONTRACTIONS.get(norm);
    if (expansion) {
      for (const word of expansion) {
        tokens.push({ raw: part, norm: word, sentenceStart });
        sentenceStart = false;
      }
    } else {
      tokens.push({ raw: part, norm, sentenceStart });
      sentenceStart = false;
    }
    if (/[.!?…।]["')\]]?$/.test(part)) sentenceStart = true;
  }
  return tokens;
}

/**
 * Classify a token. Returns one of:
 * 'number' | 'date' | 'negation' | 'name' | 'glossary' | null
 * `glossary` is a Set of normalized single words.
 */
export function classifyToken(token, glossary = new Set()) {
  const { raw, norm, sentenceStart } = token;
  if (glossary.has(norm)) return 'glossary';
  if (NEGATIONS.has(norm)) return 'negation';
  if (DATE_RE.test(norm) || MONTHS.has(norm)) return 'date';
  if (parseNumericToken(norm) || NUMBER_WORDS.has(norm) || CURRENCY_RE.test(norm)) return 'number';
  if (!sentenceStart && isCapitalized(raw.replace(/^[^\p{L}]+/u, ''))) return 'name';
  return null;
}

/** Numeric value of a token (digits or number word), or null. */
export function numericValue(token) {
  const parsed = parseNumericToken(token.norm);
  if (parsed) return parsed;
  if (NUMBER_WORDS.has(token.norm)) {
    return { value: NUMBER_WORDS.get(token.norm), currency: null, percent: false, groupingValid: true };
  }
  return null;
}

/**
 * Are two different-looking numeric tokens provably the same value?
 * Requires equal value, equal currency symbol (or one side bare number-word),
 * equal percent flag, and valid grouping on both sides.
 */
export function formatEqual(a, b) {
  const va = numericValue(a);
  const vb = numericValue(b);
  if (!va || !vb) return false;
  if (!va.groupingValid || !vb.groupingValid) return false;
  if (va.value !== vb.value || va.percent !== vb.percent) return false;
  if (va.currency && vb.currency && va.currency !== vb.currency) return false;
  return true;
}
