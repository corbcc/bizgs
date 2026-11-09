/** Shared article size limits and byte-level boundary checks. */

import { ERROR_CODES, ValidationError, type ErrorLocation } from '../errors.ts';

/** Maximum allowed article size in bytes (8 MiB). */
export const MAX_ARTICLE_BYTES = 8 * 1024 * 1024;

/**
 * Assert that a raw article buffer is non-empty and does not exceed `maxBytes`.
 * Returns the byte length on success so callers can reuse it in diagnostics.
 */
