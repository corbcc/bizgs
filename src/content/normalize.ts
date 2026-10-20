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
