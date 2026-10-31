/** Digit normalization, text cleanup and stable slug generation. */

/** Fullwidth ASCII digits (U+FF10..U+FF19). */
const FULLWIDTH_DIGIT_START = 0xff10;
/** Mathematical digit zero (U+1D7CE) through U+1D7FF (bold/double-struck/sans/mono). */
const MATH_DIGIT_START = 0x1d7ce;
const MATH_DIGIT_END = 0x1d7ff;

/**
 * Convert fullwidth and mathematical Unicode digits to ASCII digits.
 * Uses code-point arithmetic instead of character ranges to avoid surrogate
 * ordering errors in regular expressions.
 */
export function normalizeDigits(value: string): string {
  return Array.from(value, (ch) => {
    const cp = ch.codePointAt(0)!;
    if (cp >= FULLWIDTH_DIGIT_START && cp <= FULLWIDTH_DIGIT_START + 9) {
      return String.fromCharCode(48 + (cp - FULLWIDTH_DIGIT_START));
    }
    if (cp >= MATH_DIGIT_START && cp <= MATH_DIGIT_END) {
      return String.fromCharCode(48 + ((cp - MATH_DIGIT_START) % 10));
    }
    return ch;
  }).join('');
}

/** Trim and collapse whitespace runs into single ASCII spaces. */
export function normalizeWhitespace(value: string): string {
  return value.replace(/[\s\u00a0\u3000]+/g, ' ').trim();
}

/** Map Unicode punctuation variants (fullwidth, CJK, curly quotes) to ASCII equivalents. */
const PUNCTUATION_MAP: Record<string, string> = {
  '：': ':', '；': ';', '，': ',', '。': '.', '！': '!', '？': '?',
  '（': '(', '）': ')', '【': '[', '】': ']', '《': '<', '》': '>',
  '－': '-', '—': '-', '–': '-', 'ー': '-', '−': '-', '﹣': '-',
  '＿': '_', '／': '/', '＼': '\\', '＋': '+', '＝': '=',
  '“': '"', '”': '"', '‘': "'", '’': "'", '·': '.', '•': '-',
  '　': ' ',
};

/**
 * Canonicalize punctuation to ASCII for comparison keys (never for archive paths).
 * Keeps Unicode letters and digits intact so CJK titles remain readable.
 */
export function normalizePunctuation(value: string): string {
  let result = '';
  for (const ch of normalizeDigits(value.normalize('NFKC'))) {
    result += PUNCTUATION_MAP[ch] ?? ch;
  }
  return normalizeWhitespace(result);
}

/** Strip Unicode format/control characters (zero-width joiners, BOM, bidi marks). */
export function stripInvisibleCharacters(value: string): string {
  return Array.from(value, (ch) => {
    const cp = ch.codePointAt(0)!;
    if (cp === 0xfeff || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e)
      || (cp >= 0x2060 && cp <= 0x206f) || cp === 0x00ad || cp === 0x061c) {
      return '';
    }
    return ch;
  }).join('');
}

/** Normalize a file name for portable archive paths without altering other characters. */
export function normalizeFileName(fileName: string): string {
  return normalizeDigits(stripInvisibleCharacters(fileName));
}

/** Normalize a single metadata field: digits to ASCII, whitespace collapsed. */
export function normalizeField(value: string): string {
  return normalizeWhitespace(normalizeDigits(stripInvisibleCharacters(value)));
}

/** Case/punctuation-insensitive key used to detect duplicate titles and sources. */
export function canonicalComparisonKey(value: string): string {
  return normalizePunctuation(stripInvisibleCharacters(value)).toLowerCase();
}

/** Detect characters that are unsafe in a portable archive file name. */
export function findUnsafeFileNameChars(fileName: string): string[] {
  const unsafe = new Set<string>();
  for (const ch of fileName) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x20 || cp === 0x7f || ch === '/' || ch === '\\' || ch === ':' || ch === '*'
      || ch === '?' || ch === '"' || ch === '<' || ch === '>' || ch === '|'
      || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e)) {
      unsafe.add(ch);
    }
  }
  return [...unsafe];
}

/** Returns true when `value` contains both fullwidth and ASCII punctuation variants. */
export function hasMixedPunctuation(value: string): boolean {
  const fullwidth = /[：；，。！？（）【】《》－—－＿／＋＝“”‘’]/.test(value);
  const ascii = /[:;,!.?()\[\]<>_\/+="']/.test(value);
  return fullwidth && ascii;
}

/**
 * Normalize CRLF/CR line endings to LF and strip a leading UTF-8 BOM.
 * Returns metadata about the transformations for diagnostic warnings.
 */
export function normalizeTextEncoding(text: string): {
  text: string;
  hadBom: boolean;
  hadCrLf: boolean;
  hadLoneCr: boolean;
} {
  const hadBom = text.startsWith('\uFEFF');
  const hadCrLf = text.includes('\r\n');
  const hadLoneCr = hadCrLf ? /[^\r]\r(?!\n)/.test(text) : text.includes('\r');
  const stripped = hadBom ? text.slice(1) : text;
  return {
    text: stripped.replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
    hadBom,
    hadCrLf,
    hadLoneCr,
  };
}

/**
 * Validate and normalize a `YYYY-MM-DD` calendar date.
 * Returns `null` for out-of-range or impossible dates (e.g. 2026-02-30).
 */
export function normalizeDate(year: string, month: string, day: string): string | null {
  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(day)) {
    return null;
  }
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  return `${year}-${month}-${day}`;
}

/** Convert a text fragment into a lowercase, RFC-3986-friendly slug segment. */
export function slugify(value: string): string {
  const normalized = normalizeWhitespace(normalizeDigits(value.normalize('NFKC'))).toLowerCase();
  const segments: string[] = [];
  let buffer = '';

  for (const ch of normalized) {
    if (/[\p{L}\p{N}]/u.test(ch)) {
      buffer += ch;
    } else if (buffer) {
      segments.push(buffer);
      buffer = '';
    }
  }
  if (buffer) segments.push(buffer);
  return segments.join('-');
}

/** Build a deterministic slug from date, title and source. */
export function buildStableSlug(date: string, title: string, source: string): string {
  const parts = [date, slugify(title), slugify(source)].filter(Boolean);
  return parts.join('-');
}

/**
 * Disambiguate duplicate base slugs deterministically (`-2`, `-3`, ...)
 * in the order articles are processed.
 */
export function uniqueSlug(base: string, used: ReadonlySet<string>): string {
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}
