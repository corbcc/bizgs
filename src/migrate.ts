import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  DEFAULT_ARCHIVE_ROOT,
  parseArticle,
  sha256Hex,
} from './content/parser.ts';
import { normalizeFileName } from './content/normalize.ts';
import { ContentArchiveError, DestinationConflictError } from './errors.ts';
import { articleToRecord, type Article } from './models/article.ts';
import type { ArticleMetadata, ContentManifest, MigrationOptions, MigrationResult } from './types.ts';

export { DEFAULT_ARCHIVE_ROOT };
export const MANIFEST_PATH = 'content/manifest.json';
export const MANIFEST_SCHEMA_VERSION = 2;

function assertYear(year: string): void {
  if (!/^\d{4}$/.test(year)) {
    throw new ContentArchiveError('INVALID_YEAR', `Invalid target year "${year}"; expected YYYY`);
  }
}

/** Build the manifest object for articles without modifying any files. */
export async function inspectYearArticles(
  rootDir: string,
  year: string,
  archiveRoot = DEFAULT_ARCHIVE_ROOT,
): Promise<{ articles: ArticleMetadata[]; skipped: number }> {
  assertYear(year);
  const root = resolve(rootDir);
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (cause) {
    throw new ContentArchiveError('ROOT_READ_FAILED', `Cannot read directory "${root}"`, cause);
  }

  const articles: Article[] = [];
  const usedSlugs = new Set<string>();
  let skipped = 0;
  const mdFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));

  for (const name of mdFiles) {
    if (!(name.startsWith(year) || name.startsWith(`${year}：`))) {
      skipped += 1;
      continue;
    }
    const bytes = await readFile(join(root, name)).catch((cause) => {
      throw new ContentArchiveError('ARTICLE_READ_FAILED', `Cannot read "${name}"`, cause);
    });
    const article = parseArticle({ fileName: name, bytes, year, archiveRoot, usedSlugs });
    usedSlugs.add(article.slug);
    articles.push(article);
  }
  return { articles, skipped };
}

/** Load previously recorded articles so re-runs keep a cumulative manifest. */
async function loadExistingArticles(manifestPath: string): Promise<Article[]> {
  const raw = await readFile(manifestPath, 'utf8').catch(() => null);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ContentArchiveError('MANIFEST_READ_FAILED', `Cannot parse "${MANIFEST_PATH}"`);
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as ContentManifest).articles)) {
    throw new ContentArchiveError('MANIFEST_READ_FAILED', `Invalid manifest structure in "${MANIFEST_PATH}"`);
  }
  const manifest = parsed as ContentManifest;
  if (manifest.schemaVersion > MANIFEST_SCHEMA_VERSION) {
    throw new ContentArchiveError(
      'MANIFEST_SCHEMA_MISMATCH',
      `Manifest schema ${manifest.schemaVersion} is newer than supported ${MANIFEST_SCHEMA_VERSION}`,
    );
  }
  return manifest.articles.filter(
    (item): item is Article =>
      Boolean(item) && typeof item === 'object' && typeof item.slug === 'string'
      && typeof item.originalName === 'string' && articleToRecord(item) !== undefined,
  );
}

/** Merge newly parsed articles with previously recorded ones deterministically. */
function mergeArticles(existing: Article[], current: Article[]): Article[] {
  const bySlug = new Map<string, Article>();
  for (const item of existing) bySlug.set(item.slug, articleToRecord(item));
  for (const item of current) bySlug.set(item.slug, articleToRecord(item));
  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug, 'en'));
}

/** Verify that a destination exists and is byte-identical to `bytes`. */
async function assertIdentical(destination: string, bytes: Buffer): Promise<void> {
  let existing: Buffer;
  try {
    existing = await readFile(destination);
  } catch (cause) {
    throw new DestinationConflictError(destination, 'cannot be read', cause);
  }
  if (sha256Hex(existing) !== sha256Hex(bytes)) {
    throw new DestinationConflictError(destination, 'content differs from source');
  }
}

/**
 * Losslessly move all `<year>*.md` root articles into `content/archive/<year>/`
 * and generate `content/manifest.json` with unified Article records.
 */
export async function migrateContent(options: MigrationOptions): Promise<MigrationResult> {
  const { rootDir, dryRun = false, force = false, log } = options;
  const year = options.year ?? '2026';
  assertYear(year);

  const root = resolve(rootDir);
  const { articles, skipped } = await inspectYearArticles(root, year);
  const archiveDir = join(root, DEFAULT_ARCHIVE_ROOT, year);

  const manifest: ContentManifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    archiveRoot: DEFAULT_ARCHIVE_ROOT,
    total: articles.length,
    articles: articles.map(articleToRecord),
  };

  if (dryRun) {
    log?.(`[dry-run] ${articles.length} article(s) for ${year}, ${skipped} skipped`);
    return { manifest, migrated: 0, unchanged: 0, skipped, removed: [] };
  }

  await mkdir(archiveDir, { recursive: true });

  let migrated = 0;
  let unchanged = 0;
  const removed: string[] = [];

  for (const article of articles) {
    const sourcePath = join(root, article.originalName);
    const destination = join(archiveDir, normalizeFileName(article.originalName));
    const bytes = await readFile(sourcePath);

    try {
      const existing = await readFile(destination);
      if (sha256Hex(existing) === article.sha256) {
        unchanged += 1;
      } else if (force) {
        await writeFile(destination, bytes);
        migrated += 1;
      } else {
        throw new DestinationConflictError(destination, 'content differs from source; use force to overwrite');
      }
    } catch (error) {
      if (error instanceof DestinationConflictError) throw error;
      await writeFile(destination, bytes);
      await assertIdentical(destination, bytes);
      migrated += 1;
    }

    // Only remove the root original after the archived copy is verified byte-identical.
    await unlink(sourcePath);
    removed.push(article.originalName);
  }

  const manifestPath = join(root, MANIFEST_PATH);
  await mkdir(join(root, 'content'), { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  log?.(`Archived ${migrated} new, ${unchanged} unchanged, ${skipped} skipped; wrote ${MANIFEST_PATH}`);

  return { manifest, migrated, unchanged, skipped, removed };
}
