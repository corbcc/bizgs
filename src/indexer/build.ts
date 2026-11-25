import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ERROR_CODES, ContentArchiveError } from '../core/errors.ts';
import { parseArticle } from '../content/parser.ts';
import { articleToRecord, type Article } from '../models/article.ts';
import { atomicWrite, ensureCacheDir, verifyWrittenBytes } from '../storage/cache/atomic.ts';
import {
  buildCache,
  digestSources,
  loadCache,
  pruneCacheArtifacts,
  saveCache,
  validateCache,
} from '../storage/cache/cache.ts';
import { computeIndexHash, computeRecordHash, sha256Hex } from '../storage/cache/hash.ts';
import {
  CACHE_DIR,
  INDEX_PATH,
  INDEX_SCHEMA_VERSION,
  type BuildIndexOptions,
  type BuildIndexResult,
  type CacheEntry,
  type ContentIndex,
  type IndexCache,
  type SourceFile,
} from '../storage/cache/types.ts';
import { discoverSources } from './discover.ts';
import { buildFacets, sortArticles } from './query.ts';

/** Read and validate the previously built index document, if present. */
export async function loadIndex(rootDir: string): Promise<ContentIndex | null> {
  const indexPath = join(resolve(rootDir), INDEX_PATH);
  const raw = await readFile(indexPath, 'utf8').catch((cause: unknown) => {
    if ((cause as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    throw new ContentArchiveError(ERROR_CODES.INDEX_READ_FAILED, `Cannot read "${INDEX_PATH}"`, {
      file: INDEX_PATH,
      cause,
    });
  });
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new ContentArchiveError(ERROR_CODES.INDEX_CORRUPTED, `Corrupted JSON in "${INDEX_PATH}"`, {
      file: INDEX_PATH,
      cause,
    });
  }
  return validateIndex(parsed, INDEX_PATH);
}
