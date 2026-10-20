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

/** Normalize a file name for portable archive paths without altering other characters. */
export function normalizeFileName(fileName: string): string {
  return normalizeDigits(fileName);
}

/** Normalize a single metadata field: digits to ASCII, whitespace collapsed. */
