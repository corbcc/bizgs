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
