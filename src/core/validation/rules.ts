/**
 * Core validation rules for article metadata and manifest records.
 *
 * Rules produce structured ValidationError instances (with code, file, field,
 * line) and are shared by both the parser and the lint command.
 */

import { ERROR_CODES, ValidationError, type ErrorLocation, type ValidationIssue } from '../errors.ts';
import { normalizeDate } from '../content/normalize.ts';
import { validateIdentifierPath } from './path.ts';

/** Required fields for an article record. */
export const REQUIRED_ARTICLE_FIELDS = [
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
] as const;

export type RequiredArticleField = (typeof REQUIRED_ARTICLE_FIELDS)[number];

/** Bounds for publication dates accepted by the archive. */
export interface DateRange {
  min: string;
  max: string;
}

/** Default range: 2000-01-01 through the current calendar year-end. */
export function defaultDateRange(now: Date = new Date()): DateRange {
  return { min: '2000-01-01', max: `${now.getUTCFullYear()}-12-31` };
}

export interface ValidateArticleOptions extends ErrorLocation {
  /** Accepted inclusive publication date range. */
  dateRange?: DateRange;
  /** Optional column used to derive the file name when `file` is absent. */
  strictIdentifierPath?: boolean;
}
