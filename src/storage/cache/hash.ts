import { createHash } from 'node:crypto';
import { ARTICLE_FIELD_ORDER, type Article } from '../../models/article.ts';

/** Compute the SHA-256 hex digest of a buffer or string. */
export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Deterministic JSON serialization with recursively sorted object keys. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).sort((a, b) => a.localeCompare(b, 'en'));
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(',')}}`;
}

/** Canonical representation of a source inventory: sorted `relativePath:contentHash` lines. */
export function computeSourceDigest(entries: ReadonlyArray<{ relativePath: string; contentHash: string }>): string {
  const lines = entries
    .map((entry) => `${entry.relativePath}:${entry.contentHash}`)
    .sort((a, b) => a.localeCompare(b, 'en'));
  return sha256Hex(lines.join('\n'));
}

/** Hash of a canonical Article record (used to detect metadata/schema drift). */
export function computeRecordHash(article: Article): string {
  const ordered: Record<string, unknown> = {};
  for (const key of ARTICLE_FIELD_ORDER) {
    ordered[key] = article[key];
  }
  return sha256Hex(canonicalJson(ordered));
}

/** Hash of a canonical index articles array. */
export function computeIndexHash(articles: readonly Article[]): string {
  return sha256Hex(canonicalJson(articles));
}
