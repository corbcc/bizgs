import type { Article } from '../../models/article.ts';

/** Schema version of the on-disk index cache. */
export const INDEX_SCHEMA_VERSION = 1;

/** Default repository-relative path of the deterministic index. */
export const INDEX_PATH = 'content/index.json';

/** Default repository-relative directory holding cache state and temp files. */
export const CACHE_DIR = 'content/.cache';

/** Cache entry for one source file, keyed by its repository-relative path. */
export interface CacheEntry {
  /** SHA-256 hex digest of the exact source bytes. */
  contentHash: string;
  /** SHA-256 hex digest of the canonical serialized Article record. */
  recordHash: string;
  /** Cached article metadata. */
  article: Article;
}

/** On-disk cache format with a whole-file integrity digest. */
