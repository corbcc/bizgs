import { createHash } from 'node:crypto';
import { InvalidArticleNameError, InvalidFrontmatterError, MissingDateError } from '../errors.ts';
import { createArticle, type Article, type ArticleFrontmatter } from '../models/article.ts';
import {
  buildStableSlug,
  normalizeDate,
  normalizeDigits,
  normalizeField,
  normalizeFileName,
  uniqueSlug,
} from './normalize.ts';

export const DEFAULT_ARCHIVE_ROOT = 'content/archive';

export interface ParsedArticleName {
  column: string;
  title: string;
  source: string;
}

export interface ParsedFrontmatter {
  /** Front matter fields without the leading `---` delimiters. */
  fields: ArticleFrontmatter;
  /** Markdown body with the front matter block and its trailing newline removed. */
  body: string;
}

/** Options for parsing an article file into the unified Article model. */
export interface ParseArticleOptions {
  /** Original file name including `.md`. */
  fileName: string;
  /** Exact raw bytes of the article file. */
  bytes: Buffer;
  /** Target year used to build the archive directory (default: inferred from date). */
  year?: string;
  /** Archive root relative to the repository root. */
  archiveRoot?: string;
  /** Slugs already assigned; duplicates get a deterministic `-2`, `-3` suffix. */
  usedSlugs?: ReadonlySet<string>;
}

/**
 * Parse `栏目：标题-来源.md` into its components.
 * The column precedes the first `：`/`:`; the source follows the last `-`;
 * the title spans everything between them.
 */
export function parseArticleName(fileName: string): ParsedArticleName {
  if (!fileName.endsWith('.md')) {
    throw new InvalidArticleNameError(fileName, 'expected a .md extension');
  }
  const stem = normalizeDigits(fileName.slice(0, -3)).trim();
  if (!stem) {
    throw new InvalidArticleNameError(fileName, 'empty file stem');
  }

  const colonIndex = stem.search(/[：:]/);
  if (colonIndex <= 0 || colonIndex === stem.length - 1) {
    throw new InvalidArticleNameError(fileName, 'missing or empty "：" column separator');
  }
  const column = normalizeField(stem.slice(0, colonIndex));
  const rest = stem.slice(colonIndex + 1).trim();

  const dashIndex = rest.lastIndexOf('-');
  if (dashIndex <= 0 || dashIndex === rest.length - 1) {
    throw new InvalidArticleNameError(fileName, 'missing or empty "-" source separator');
  }
  const title = normalizeField(rest.slice(0, dashIndex));
  const source = normalizeField(rest.slice(dashIndex + 1));

  if (!column || !title || !source) {
    throw new InvalidArticleNameError(fileName, 'empty column, title or source');
  }
  return { column, title, source };
}
