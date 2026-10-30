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

/** Assert a required string field is present and non-blank. */
export function requireField(
  value: unknown,
  field: string,
  location: ErrorLocation = {},
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(
      'MISSING_REQUIRED_FIELD',
      `Required field "${field}" is missing or empty`,
      { ...location, field, details: { field } },
    );
  }
  return value;
}

/** Validate a `YYYY-MM-DD` calendar date and the allowed inclusive range. */
export function validateDate(
  date: unknown,
  location: ErrorLocation = {},
  dateRange: DateRange = defaultDateRange(),
): string {
  const value = requireField(date, 'date', location);
  const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const normalized = parts ? normalizeDate(parts[1], parts[2], parts[3]) : null;
  if (!normalized || normalized !== value) {
    throw new ValidationError('INVALID_DATE', `Invalid date "${value}"; expected YYYY-MM-DD`, {
      ...location,
      field: 'date',
      details: { actual: value, expected: 'YYYY-MM-DD' },
    });
  }
  if (normalized < dateRange.min || normalized > dateRange.max) {
    throw new ValidationError(
      'DATE_OUT_OF_RANGE',
      `Date "${normalized}" is outside allowed range ${dateRange.min}..${dateRange.max}`,
      {
        ...location,
        field: 'date',
        details: { actual: normalized, min: dateRange.min, max: dateRange.max },
      },
    );
  }
  return normalized;
}
