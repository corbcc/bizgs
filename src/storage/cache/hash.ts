import { createHash } from 'node:crypto';
import { ARTICLE_FIELD_ORDER, type Article } from '../../models/article.ts';

/** Compute the SHA-256 hex digest of a buffer or string. */
export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Deterministic JSON serialization with recursively sorted object keys. */
