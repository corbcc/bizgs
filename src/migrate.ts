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
