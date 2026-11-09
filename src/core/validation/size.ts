/** Shared article size limits and byte-level boundary checks. */

import { ERROR_CODES, ValidationError, type ErrorLocation } from '../errors.ts';

/** Maximum allowed article size in bytes (8 MiB). */
export const MAX_ARTICLE_BYTES = 8 * 1024 * 1024;

/**
 * Assert that a raw article buffer is non-empty and does not exceed `maxBytes`.
 * Returns the byte length on success so callers can reuse it in diagnostics.
 */
export function assertArticleSize(
  bytes: Buffer | Uint8Array,
  location: ErrorLocation = {},
  maxBytes: number = MAX_ARTICLE_BYTES,
): number {
  const size = bytes.byteLength;
  if (size === 0) {
    throw new ValidationError(
      ERROR_CODES.EMPTY_FILE,
      'Article file is empty (0 bytes)',
      { ...location, field: 'content', line: 1, details: { size: 0 } },
    );
  }
  if (size > maxBytes) {
    throw new ValidationError(
      ERROR_CODES.FILE_TOO_LARGE,
      `Article file size ${size} exceeds limit ${maxBytes}`,
      { ...location, field: 'size', details: { size, maxBytes } },
    );
  }
  return size;
}
