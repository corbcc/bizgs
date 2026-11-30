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
export function validateCache(parsed: unknown, cachePath: string): IndexCache {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ContentArchiveError(ERROR_CODES.CACHE_CORRUPTED, `Invalid cache structure in "${cachePath}"`, {
      file: cachePath,
    });
  }
  const candidate = parsed as Partial<IndexCache>;
  if (candidate.schemaVersion !== INDEX_SCHEMA_VERSION) {
    throw new ContentArchiveError(
      ERROR_CODES.CACHE_CORRUPTED,
      `Unsupported cache schema ${String(candidate.schemaVersion)} in "${cachePath}"`,
      { file: cachePath },
    );
  }
  if (typeof candidate.sourceDigest !== 'string' || !/^[a-f0-9]{64}$/.test(candidate.sourceDigest)
    || typeof candidate.integrityHash !== 'string' || !/^[a-f0-9]{64}$/.test(candidate.integrityHash)
    || !candidate.entries || typeof candidate.entries !== 'object' || Array.isArray(candidate.entries)) {
    throw new ContentArchiveError(ERROR_CODES.CACHE_CORRUPTED, `Malformed cache fields in "${cachePath}"`, {
      file: cachePath,
    });
  }
  const entries = candidate.entries as Record<string, unknown>;
  const validated: Record<string, CacheEntry> = {};
  for (const [relativePath, raw] of Object.entries(entries)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ContentArchiveError(ERROR_CODES.CACHE_CORRUPTED, `Malformed cache entry "${relativePath}"`, {
        file: cachePath,
      });
    }
    const entry = raw as Partial<CacheEntry>;
    if (typeof entry.contentHash !== 'string' || !/^[a-f0-9]{64}$/.test(entry.contentHash)
      || typeof entry.recordHash !== 'string' || !/^[a-f0-9]{64}$/.test(entry.recordHash)
      || !entry.article || typeof entry.article !== 'object') {
      throw new ContentArchiveError(ERROR_CODES.CACHE_CORRUPTED, `Malformed cache entry "${relativePath}"`, {
        file: cachePath,
      });
    }
    let article: Article;
    try {
      article = articleToRecord(entry.article as Article);
    } catch (cause) {
      throw new ContentArchiveError(
        ERROR_CODES.CACHE_CORRUPTED,
        `Invalid cached article "${relativePath}"`,
        { file: cachePath, cause },
      );
    }
    if (computeRecordHash(article) !== entry.recordHash) {
      throw new ContentArchiveError(
        ERROR_CODES.CACHE_CORRUPTED,
        `Cached record hash mismatch for "${relativePath}"`,
        { file: cachePath },
      );
    }
    validated[relativePath] = {
      contentHash: entry.contentHash,
      recordHash: entry.recordHash,
      article,
    };
  }
  const cache: IndexCache = {
    schemaVersion: INDEX_SCHEMA_VERSION,
    sourceDigest: candidate.sourceDigest,
    integrityHash: candidate.integrityHash,
    entries: validated,
  };
  if (computeCacheIntegrity(validated) !== candidate.integrityHash) {
    throw new ContentArchiveError(ERROR_CODES.CACHE_CORRUPTED, `Cache integrity hash mismatch in "${cachePath}"`, {
      file: cachePath,
    });
  }
  return cache;
}

/** Read and validate the on-disk cache, recovering from a backup when needed. */
export async function loadCache(cacheDir: string, sourceDigest: string): Promise<CacheResolution> {
  const cachePath = join(cacheDir, 'index-cache.json');
  const warnings: string[] = [];
  const candidates = [cachePath, cacheBackupPath(cacheDir, 'index-cache.json')];

  for (let i = 0; i < candidates.length; i += 1) {
    const path = candidates[i];
    const raw = await readFile(path, 'utf8').catch((cause: unknown) => {
      if ((cause as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
      warnings.push(`Cannot read cache "${path}": ${cause instanceof Error ? cause.message : String(cause)}`);
      return null;
    });
    if (raw === null) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      warnings.push(`Corrupted JSON in cache "${path}"`);
      continue;
    }
    try {
      const cache = validateCache(parsed, path);
      if (i > 0) warnings.push(`Recovered index cache from backup "${path}"`);
      if (cache.sourceDigest !== sourceDigest) {
        return {
          cache,
          hit: false,
          reason: 'digest-mismatch',
          warnings,
        };
      }
      return { cache, hit: true, warnings };
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
    }
  }
  return {
    cache: null,
    hit: false,
    reason: warnings.length > 0 ? 'corrupted' : 'missing',
    warnings,
  };
}

/** Atomically persist a cache document with integrity verification and a backup. */
export async function saveCache(cacheDir: string, cache: IndexCache): Promise<void> {
  await ensureCacheDir(cacheDir);
  const cachePath = join(cacheDir, 'index-cache.json');
  const backup = cacheBackupPath(cacheDir, 'index-cache.json');
  const bytes = Buffer.from(`${JSON.stringify(cache, null, 2)}\n`, 'utf8');

  if (await readFile(cachePath).catch(() => null)) {
    await rename(cachePath, backup).catch(async (cause) => {
      throw new ContentArchiveError(
        ERROR_CODES.ATOMIC_WRITE_FAILED,
        `Cannot back up cache "${cachePath}"`,
        { file: cachePath, cause },
      );
    });
  }
  try {
    await atomicWrite(cachePath, bytes);
    await verifyWrittenBytes(cachePath, bytes);
    await rm(backup, { force: true }).catch(() => undefined);
  } catch (error) {
    // Restore the previous cache when the new write failed.
    await rename(backup, cachePath).catch(() => undefined);
    throw error;
  }
}

/** Remove stale temp and backup artifacts from the cache directory. */
export async function pruneCacheArtifacts(cacheDir: string): Promise<string[]> {
  const removed: string[] = [];
  const entries = await readdir(cacheDir).catch(() => [] as string[]);
  for (const name of entries) {
    if (name.endsWith('.tmp') || name.endsWith('.bak')) {
      const path = join(cacheDir, name);
      await rm(path, { force: true }).catch(() => undefined);
      removed.push(name);
    }
  }
  return removed;
}

/** Compute the deterministic digest of a source inventory. */
export function digestSources(sources: readonly SourceFile[]): string {
  return computeSourceDigest(sources.map(({ relativePath, contentHash }) => ({ relativePath, contentHash })));
}

export { CACHE_DIR };
