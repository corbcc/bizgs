import { readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ERROR_CODES, ContentArchiveError } from '../../core/errors.ts';
import { articleToRecord, type Article } from '../../models/article.ts';
import { atomicWrite, cacheBackupPath, ensureCacheDir, verifyWrittenBytes } from './atomic.ts';
import { computeRecordHash, computeSourceDigest, sha256Hex } from './hash.ts';
import {
  CACHE_DIR,
  INDEX_SCHEMA_VERSION,
  type CacheEntry,
  type CacheResolution,
  type IndexCache,
  type SourceFile,
} from './types.ts';

/** Compute the whole-cache integrity hash over canonical entries. */
export function computeCacheIntegrity(entries: Record<string, CacheEntry>): string {
  return sha256Hex(JSON.stringify(entries, Object.keys(entries).sort((a, b) => a.localeCompare(b, 'en'))));
}

/** Build a cache document from parsed entries and the current source digest. */
export function buildCache(entries: Record<string, CacheEntry>, sourceDigest: string): IndexCache {
  const ordered: Record<string, CacheEntry> = {};
  for (const key of Object.keys(entries).sort((a, b) => a.localeCompare(b, 'en'))) {
    const item = entries[key];
    ordered[key] = {
      contentHash: item.contentHash,
      recordHash: item.recordHash,
      article: articleToRecord(item.article),
    };
  }
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    sourceDigest,
    integrityHash: computeCacheIntegrity(ordered),
    entries: ordered,
  };
}

/** Validate the shape and integrity of a parsed cache document. */
