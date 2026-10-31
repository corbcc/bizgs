import { ERROR_CODES, ValidationError } from '../core/errors.ts';
import { validateDate, validateIdentifierPath } from '../core/validation/index.ts';

/** Scalar values supported by YAML-style front matter fields. */
export type FrontmatterValue = string | number | boolean | null;

/** Normalized front matter map (keys lowercased, values coerced to strings). */
export interface ArticleFrontmatter {
  [key: string]: string;
}

/** Unified, normalized record for a single archived Markdown article. */
export interface Article {
  /** Stable, deterministic identifier derived from date, title and source. */
  slug: string;
  /** Original file name in the repository root, including extension. */
  originalName: string;
  /** Destination path relative to the repository root. */
  archivedPath: string;
  /** Column / section prefix extracted from the file name or front matter. */
  column: string;
  /** Article title extracted from the file name or front matter. */
  title: string;
  /** Publication source extracted from the file name or front matter. */
  source: string;
  /** Publication date (`YYYY-MM-DD`) extracted from front matter, body or file name. */
  date: string;
  /** Four-digit year segment used for the archive directory. */
  year: string;
  /** SHA-256 hex digest of the exact original bytes. */
  sha256: string;
  /** Size of the original file in bytes. */
  size: number;
  /** Parsed front matter fields (empty object when absent). */
  frontmatter: ArticleFrontmatter;
}

/** Field order used when serializing an article into `content/manifest.json`. */
export const ARTICLE_FIELD_ORDER = [
  'slug',
  'originalName',
  'archivedPath',
  'column',
  'title',
  'source',
  'date',
  'year',
  'sha256',
  'size',
  'frontmatter',
] as const satisfies readonly (keyof Article)[];

/** Validate the invariants of an Article record and return a plain JSON-ready copy. */
export function createArticle(input: Article): Article {
  const location = { file: input.originalName };

  const required: readonly (keyof Article)[] = [
    'slug', 'originalName', 'archivedPath', 'column', 'title', 'source', 'date', 'year', 'sha256',
  ];
  for (const field of required) {
    const value = input[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new ValidationError(
        ERROR_CODES.MISSING_REQUIRED_FIELD,
        `Required field "${field}" is missing or empty for "${input.originalName}"`,
        { ...location, field, details: { field } },
      );
    }
  }

  if (!/^[\p{L}\p{N}](?:[\p{L}\p{N}]|-(?=[\p{L}\p{N}]))*$/u.test(input.slug)) {
    throw new ValidationError(ERROR_CODES.INVALID_ARTICLE, `Invalid slug "${input.slug}" for "${input.originalName}"`, {
      ...location,
      field: 'slug',
    });
  }
  validateIdentifierPath(input.slug, { ...location, field: 'slug' });
  validateIdentifierPath(input.archivedPath, { ...location, field: 'archivedPath' });
  validateDate(input.date, { ...location, field: 'date' });
  if (!/^\d{4}$/.test(input.year) || input.year !== input.date.slice(0, 4)) {
    throw new ValidationError(
      ERROR_CODES.INVALID_ARTICLE,
      `Invalid year "${input.year}" for "${input.originalName}"`,
      { ...location, field: 'year' },
    );
  }
  if (!/^[a-f0-9]{64}$/.test(input.sha256)) {
    throw new ValidationError(ERROR_CODES.INVALID_ARTICLE, `Invalid sha256 for "${input.originalName}"`, {
      ...location,
      field: 'sha256',
    });
  }
  if (!Number.isSafeInteger(input.size) || input.size < 0) {
    throw new ValidationError(ERROR_CODES.INVALID_ARTICLE, `Invalid size ${input.size} for "${input.originalName}"`, {
      ...location,
      field: 'size',
    });
  }

  const record = {} as Article;
  for (const key of ARTICLE_FIELD_ORDER) {
    // Assign field-by-field in canonical order for deterministic JSON output.
    (record as Record<string, unknown>)[key] = input[key];
  }
  return record;
}

/** Return a manifest-safe plain object with canonical field ordering. */
export function articleToRecord(article: Article): Article {
  return createArticle({
    ...article,
    frontmatter: { ...article.frontmatter },
  });
}
