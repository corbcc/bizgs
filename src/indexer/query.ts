import { ERROR_CODES, ContentArchiveError } from '../core/errors.ts';
import type { Article } from '../models/article.ts';
import type { ContentIndex, IndexFilterField, IndexQuery } from '../storage/cache/types.ts';

/** Supported sort keys for index queries. */
const SORT_KEYS = new Set(['slug', 'date', 'title', 'source', 'column', 'size']);
/** Filter keys usable in structured `where` queries. */
export const INDEX_FILTER_FIELDS: readonly IndexFilterField[] = [
  'column', 'title', 'source', 'year', 'date', 'slug', 'sha256',
];

/** Validate query options and throw a structured error on invalid input. */
export function assertValidQuery(query: IndexQuery): void {
  for (const key of ['limit', 'offset'] as const) {
    const value = query[key];
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new ContentArchiveError(
        ERROR_CODES.INDEX_INVALID_QUERY,
        `Query "${key}" must be a non-negative integer`,
        { field: key, details: { value: String(value) } },
      );
    }
  }
  if (query.sortBy !== undefined && !SORT_KEYS.has(query.sortBy)) {
    throw new ContentArchiveError(
      ERROR_CODES.INDEX_INVALID_QUERY,
      `Unsupported sortBy "${query.sortBy}"`,
      { field: 'sortBy' },
    );
  }
  if (query.sortOrder !== undefined && query.sortOrder !== 'asc' && query.sortOrder !== 'desc') {
    throw new ContentArchiveError(
      ERROR_CODES.INDEX_INVALID_QUERY,
      `Unsupported sortOrder "${query.sortOrder}"`,
      { field: 'sortOrder' },
    );
  }
  for (const key of INDEX_FILTER_FIELDS) {
    const value = query[key];
    if (value !== undefined && typeof value !== 'string') {
      throw new ContentArchiveError(
        ERROR_CODES.INDEX_INVALID_QUERY,
        `Query "${key}" must be a string`,
        { field: key },
      );
    }
  }
  if (query.q !== undefined && typeof query.q !== 'string') {
    throw new ContentArchiveError(ERROR_CODES.INDEX_INVALID_QUERY, 'Query "q" must be a string', { field: 'q' });
  }
}

/** Deterministically sort articles by the requested field and tie-break on slug. */
export function sortArticles(articles: readonly Article[], sortBy: NonNullable<IndexQuery['sortBy']> = 'slug', sortOrder: NonNullable<IndexQuery['sortOrder']> = 'asc'): Article[] {
  const direction = sortOrder === 'desc' ? -1 : 1;
  return [...articles].sort((a, b) => {
    const left = a[sortBy];
    const right = b[sortBy];
    const cmp = typeof left === 'number' && typeof right === 'number'
      ? left - right
      : String(left).localeCompare(String(right), 'en');
    if (cmp !== 0) return cmp * direction;
    return a.slug.localeCompare(b.slug, 'en');
  });
}

/** Apply text search, exact facet filters, sorting and pagination to an index. */
