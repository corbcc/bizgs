import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ContentArchiveError, DestinationConflictError } from './errors.ts';
import { buildArticleMetadata, normalizeFileName, sha256Hex } from './parser.ts';
import type { ArticleMetadata, ContentManifest, MigrationOptions, MigrationResult } from './types.ts';

export const DEFAULT_ARCHIVE_ROOT = 'content/archive';
export const MANIFEST_PATH = 'content/manifest.json';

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

  const articles: ArticleMetadata[] = [];
  let skipped = 0;
  const mdFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));

  for (const name of mdFiles) {
    if (!(name.startsWith(prefix) || name.startsWith(`${year}：`))) {
      skipped += 1;
      continue;
    }
    const bytes = await readFile(join(root, name)).catch((cause) => {
      throw new ContentArchiveError('ARTICLE_READ_FAILED', `Cannot read "${name}"`, cause);
    });
    articles.push(buildArticleMetadata(name, bytes, year, archiveRoot));
  }
  return { articles, skipped };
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
 * and generate `content/manifest.json` with original name, title, source, date and hash.
 */
