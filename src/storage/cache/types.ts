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
export interface ContentIndex {
  schemaVersion: number;
  /** SHA-256 of the canonical serialized `articles` array. */
  indexHash: string;
  /** SHA-256 of the sorted `relativePath:contentHash` source inventory. */
  sourceDigest: string;
  total: number;
  articles: Article[];
  /** Deterministic facet counts derived from `articles`. */
  facets: {
    years: Record<string, number>;
    sources: Record<string, number>;
    columns: Record<string, number>;
  };
}

/** Source inventory item discovered on disk. */
export interface SourceFile {
  /** Path relative to the repository root, using forward slashes. */
  relativePath: string;
  /** SHA-256 hex digest of the exact bytes. */
  contentHash: string;
  /** Raw file bytes. */
  bytes: Buffer;
}

/** Options for building or updating the deterministic index. */
export interface BuildIndexOptions {
  /** Absolute path to the repository root. */
  rootDir: string;
  /** Ignore an existing cache and rebuild every entry. Default: false. */
  clean?: boolean;
  /** Do not read or write any cache or index files. Default: false. */
  dryRun?: boolean;
  /** Optional logger; defaults to silent. */
  log?: (message: string) => void;
}

/** Summary returned by an index build. */
export interface BuildIndexResult {
  index: ContentIndex;
  /** Number of articles whose content or metadata changed or were added. */
  rebuilt: number;
  /** Number of entries reused from the cache without re-parsing. */
  cached: number;
  /** Number of stale cache entries removed. */
  evicted: number;
  /** True if the on-disk cache was discarded and regenerated. */
  cacheRecovered: boolean;
  /** True if the on-disk index bytes changed. */
  indexChanged: boolean;
  /** Deterministic source digest. */
  sourceDigest: string;
  /** SHA-256 of the canonical index payload. */
  indexHash: string;
  /** Warnings emitted during cache recovery. */
  warnings: string[];
}

/** Supported filter keys for index queries. */
export type IndexFilterField = 'column' | 'title' | 'source' | 'year' | 'date' | 'slug' | 'sha256';

/** Filters applied to an index query. */
export interface IndexQuery {
  /** Case-insensitive substring match on title. */
  q?: string;
  column?: string;
  source?: string;
  year?: string;
  date?: string;
  slug?: string;
  /** Exact content hash filter. */
  sha256?: string;
  /** Maximum number of returned records. Must be a non-negative integer. */
  limit?: number;
  /** Number of records to skip. Must be a non-negative integer. */
  offset?: number;
  /** Facet key to sort by (default: `slug`). */
  sortBy?: 'slug' | 'date' | 'title' | 'source' | 'column' | 'size';
  /** Sort direction (default: `asc`). */
  sortOrder?: 'asc' | 'desc';
}
