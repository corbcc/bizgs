/**
 * Compatibility facade for the content parser.
 * Implementation lives in `src/content/parser.ts` and `src/content/normalize.ts`.
 */
export {
  DEFAULT_ARCHIVE_ROOT,
  parseArticleName,
  parseFrontmatter,
  parseArticle,
  extractDate,
  buildArticleMetadata,
  normalizeFileName,
  sha256Hex,
} from './content/parser.ts';
export type { ParsedArticleName, ParsedFrontmatter, ParseArticleOptions } from './content/parser.ts';
export {
  normalizeDigits,
  normalizeWhitespace,
  normalizeField,
  normalizeDate,
  slugify,
  buildStableSlug,
  uniqueSlug,
} from './content/normalize.ts';
