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
export function createIndex(articles: readonly Article[], sourceDigest: string): ContentIndex {
  const ordered = sortArticles(articles, 'slug', 'asc').map(articleToRecord);
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    indexHash: computeIndexHash(ordered),
    sourceDigest,
    total: ordered.length,
    articles: ordered,
    facets: buildFacets(ordered),
  };
}

/** Serialize an index with a stable key order and trailing newline. */
export function serializeIndex(index: ContentIndex): Buffer {
  const ordered = {
    schemaVersion: index.schemaVersion,
    indexHash: index.indexHash,
    sourceDigest: index.sourceDigest,
    total: index.total,
    facets: index.facets,
    articles: index.articles,
  };
  return Buffer.from(`${JSON.stringify(ordered, null, 2)}\n`, 'utf8');
}

/** Parse a source Markdown file into a canonical Article using its relative path. */
function parseSource(source: SourceFile, year?: string): Article {
  const fileName = source.relativePath.split('/').pop() ?? source.relativePath;
  return articleToRecord(parseArticle({
    fileName,
    bytes: source.bytes,
    year,
    archiveRoot: '',
  }));
}

/** Resolve cache entries incrementally, reusing unchanged records and evicting stale ones. */
export function resolveEntries(
  sources: readonly SourceFile[],
  cache: IndexCache | null,
): { entries: Record<string, CacheEntry>; rebuilt: number; cached: number; evicted: number } {
  const entries: Record<string, CacheEntry> = {};
  let rebuilt = 0;
  let cached = 0;
  let evicted = 0;
  const currentPaths = new Set(sources.map((source) => source.relativePath));

  if (cache) {
    for (const key of Object.keys(cache.entries)) {
      if (!currentPaths.has(key)) evicted += 1;
    }
  }

  for (const source of sources) {
    const prior = cache?.entries[source.relativePath];
    if (prior && prior.contentHash === source.contentHash) {
      entries[source.relativePath] = prior;
      cached += 1;
      continue;
    }
    const article = parseSource(source);
    entries[source.relativePath] = {
      contentHash: source.contentHash,
      recordHash: computeRecordHash(article),
      article,
    };
    rebuilt += 1;
  }
  return { entries, rebuilt, cached, evicted };
}

/** Determine which cached articles actually differ from the current source tree. */
function countChangedArticles(index: ContentIndex | null, articles: readonly Article[]): number {
  if (!index) return articles.length;
  const bySlug = new Map(index.articles.map((article) => [article.slug, article]));
  let changed = 0;
  for (const article of articles) {
    const prior = bySlug.get(article.slug);
    if (!prior || prior.sha256 !== article.sha256 || prior.archivedPath !== article.archivedPath
      || prior.date !== article.date || prior.title !== article.title || prior.source !== article.source) {
      changed += 1;
    }
  }
  return changed;
}

/**
 * Build or incrementally update the deterministic index and content hash cache.
 * Corrupted caches are recovered automatically; `--clean` ignores prior state.
 */
export async function buildIndex(options: BuildIndexOptions): Promise<BuildIndexResult> {
  const { rootDir, clean = false, dryRun = false, log } = options;
  const root = resolve(rootDir);
  const cacheDir = join(root, CACHE_DIR);
  const indexPath = join(root, INDEX_PATH);

  const sources = await discoverSources(root);
  const sourceDigest = digestSources(sources);

  let cache: IndexCache | null = null;
  let cacheRecovered = false;
  const warnings: string[] = [];

  if (!clean && !dryRun) {
    const resolution = await loadCache(cacheDir, sourceDigest);
    warnings.push(...resolution.warnings);
    if (resolution.reason === 'corrupted' || resolution.reason === 'digest-mismatch') {
      cacheRecovered = true;
    }
    cache = resolution.cache;
  } else if (clean) {
    cache = null;
    warnings.push('Clean rebuild requested; ignoring existing cache');
  }

  const { entries, rebuilt, cached, evicted } = clean
    ? resolveEntries(sources, null)
    : resolveEntries(sources, cache);

  const articles = sortArticles(Object.values(entries).map((entry) => entry.article), 'slug', 'asc');
  const index = createIndex(articles, sourceDigest);
  const indexBytes = serializeIndex(index);

  let existingBytes: Buffer | null = null;
  if (!dryRun) {
    existingBytes = await readFile(indexPath).catch(() => null);
  }
  const indexChanged = !existingBytes || sha256Hex(existingBytes) !== sha256Hex(indexBytes);

  if (!dryRun) {
    await ensureCacheDir(cacheDir);
    await pruneCacheArtifacts(cacheDir);
    if (clean || cacheRecovered || rebuilt > 0 || evicted > 0 || !cache) {
      await saveCache(cacheDir, buildCache(entries, sourceDigest));
    }
    if (indexChanged) {
      await atomicWrite(indexPath, indexBytes);
      await verifyWrittenBytes(indexPath, indexBytes);
    }
  }

  const summary = `${dryRun ? '[dry-run] ' : ''}Index: ${index.total} article(s), ${rebuilt} rebuilt, ${cached} cached, ${evicted} evicted, hash ${index.indexHash.slice(0, 12)}`;
  log?.(summary);

  return {
    index,
    rebuilt,
    cached,
    evicted,
    cacheRecovered,
    indexChanged,
    sourceDigest,
    indexHash: index.indexHash,
    warnings,
  };
}
