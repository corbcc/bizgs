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
