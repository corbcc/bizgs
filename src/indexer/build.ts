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

/** Validate the structure and integrity hash of an index document. */
export function validateIndex(parsed: unknown, file = INDEX_PATH): ContentIndex {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ContentArchiveError(ERROR_CODES.INDEX_CORRUPTED, `Invalid index structure in "${file}"`, { file });
  }
  const candidate = parsed as Partial<ContentIndex>;
  if (candidate.schemaVersion !== INDEX_SCHEMA_VERSION) {
    throw new ContentArchiveError(
      ERROR_CODES.INDEX_SCHEMA_MISMATCH,
      `Unsupported index schema ${String(candidate.schemaVersion)} in "${file}"`,
      { file },
    );
  }
  if (!Array.isArray(candidate.articles)
    || typeof candidate.indexHash !== 'string' || !/^[a-f0-9]{64}$/.test(candidate.indexHash)
    || typeof candidate.sourceDigest !== 'string' || !/^[a-f0-9]{64}$/.test(candidate.sourceDigest)
    || !Number.isSafeInteger(candidate.total) || candidate.total !== candidate.articles.length) {
    throw new ContentArchiveError(ERROR_CODES.INDEX_CORRUPTED, `Malformed index fields in "${file}"`, { file });
  }
  let articles: Article[];
  try {
    articles = candidate.articles.map((item) => articleToRecord(item as Article));
  } catch (cause) {
    throw new ContentArchiveError(ERROR_CODES.INDEX_CORRUPTED, `Invalid article record in "${file}"`, {
      file,
      cause,
    });
  }
  if (computeIndexHash(articles) !== candidate.indexHash) {
    throw new ContentArchiveError(ERROR_CODES.INDEX_CORRUPTED, `Index hash mismatch in "${file}"`, { file });
  }
  if (!candidate.facets || typeof candidate.facets !== 'object') {
    throw new ContentArchiveError(ERROR_CODES.INDEX_CORRUPTED, `Missing facets in "${file}"`, { file });
  }
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    indexHash: candidate.indexHash,
    sourceDigest: candidate.sourceDigest,
    total: articles.length,
    articles,
    facets: candidate.facets,
  };
}

/** Build a deterministic index document from a sorted article list. */
