/** Deterministic index builder, discovery, cache and query public surface. */
export { buildIndex, createIndex, loadIndex, serializeIndex, validateIndex, resolveEntries } from './build.ts';
export { discoverSources, toRelativePath, IGNORED_DIRS } from './discover.ts';
export {
  assertValidQuery,
  buildFacets,
  queryIndex,
  sortArticles,
  INDEX_FILTER_FIELDS,
} from './query.ts';
export { saveCache, loadCache, buildCache, validateCache, computeCacheIntegrity, digestSources, pruneCacheArtifacts } from '../storage/cache/cache.ts';
export { atomicWrite, verifyWrittenBytes, ensureCacheDir, cacheBackupPath } from '../storage/cache/atomic.ts';
export { canonicalJson, computeIndexHash, computeRecordHash, computeSourceDigest, sha256Hex } from '../storage/cache/hash.ts';
export {
  CACHE_DIR,
  INDEX_PATH,
  INDEX_SCHEMA_VERSION,
  type BuildIndexOptions,
  type BuildIndexResult,
  type CacheEntry,
  type CacheResolution,
  type ContentIndex,
  type IndexCache,
  type IndexQuery,
  type IndexFilterField,
  type SourceFile,
} from '../storage/cache/types.ts';
