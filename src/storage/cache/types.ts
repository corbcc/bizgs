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
export interface IndexCache {
  schemaVersion: number;
  /** Hash of the sorted list of `relativePath:contentHash` pairs. */
  sourceDigest: string;
  /** SHA-256 of the canonical JSON of `entries` (excluding this field). */
  integrityHash: string;
  entries: Record<string, CacheEntry>;
}

/** Result of resolving a cache against the current source tree. */
export interface CacheResolution {
  /** Cache loaded from disk, or null when absent/corrupt/clean-rebuilt. */
  cache: IndexCache | null;
  /** True when the cached digest matches the current source digest. */
  hit: boolean;
  /** Structured reason when the cache could not be used. */
  reason?: 'missing' | 'corrupted' | 'schema-mismatch' | 'digest-mismatch' | 'clean';
  /** Diagnostic messages collected during cache loading. */
  warnings: string[];
}

/** Deterministic index document written for consumers. */
