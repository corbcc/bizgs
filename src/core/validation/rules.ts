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

/** Validate all required fields and invariants of an Article-like record. */
export function validateArticleRecord(
  record: Record<string, unknown>,
  options: ValidateArticleOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const file = options.file ?? (typeof record.originalName === 'string' ? record.originalName : undefined);
  const location: ErrorLocation = { file, line: options.line };

  for (const field of REQUIRED_ARTICLE_FIELDS) {
    const value = record[field];
    if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
      issues.push(new ValidationError(
        'MISSING_REQUIRED_FIELD',
        `Required field "${field}" is missing or empty`,
        { ...location, field, details: { field } },
      ).toIssue());
    }
  }
  if (issues.length > 0) return issues;

  const slug = record.slug as string;
  try {
    if (!/^[\p{L}\p{N}](?:[\p{L}\p{N}]|-(?=[\p{L}\p{N}]))*$/u.test(slug)) {
      throw new ValidationError('INVALID_ARTICLE', `Invalid slug "${slug}"`, {
        ...location,
        field: 'slug',
      });
    }
  } catch (error) {
    if (error instanceof ValidationError) issues.push(error.toIssue());
  }

  try {
    validateIdentifierPath(slug, { ...location, field: 'slug' });
  } catch (error) {
    if (error instanceof ValidationError) issues.push(error.toIssue());
  }

  try {
    validateDate(record.date, { ...location, field: 'date' }, options.dateRange);
  } catch (error) {
    if (error instanceof ValidationError) issues.push(error.toIssue());
  }

  const year = record.year as string;
  if (!/^\d{4}$/.test(year) || (typeof record.date === 'string' && year !== record.date.slice(0, 4))) {
    issues.push(new ValidationError(
      'INVALID_ARTICLE',
      `Year "${year}" does not match date "${String(record.date)}"`,
      { ...location, field: 'year' },
    ).toIssue());
  }

  if (options.strictIdentifierPath !== false) {
    try {
      validateIdentifierPath(record.archivedPath as string, { ...location, field: 'archivedPath' });
    } catch (error) {
      if (error instanceof ValidationError) issues.push(error.toIssue());
    }
  }

  if (!/^[a-f0-9]{64}$/.test(String(record.sha256))) {
    issues.push(new ValidationError('INVALID_ARTICLE', 'Invalid sha256 digest', {
      ...location,
      field: 'sha256',
    }).toIssue());
  }
  if (!Number.isSafeInteger(record.size) || (record.size as number) < 0) {
    issues.push(new ValidationError('INVALID_ARTICLE', `Invalid size ${String(record.size)}`, {
      ...location,
      field: 'size',
    }).toIssue());
  }
  return issues;
}

/** Track unique identifiers and report deterministic duplicate-ID errors. */
export class DuplicateIdTracker {
  private readonly seen = new Set<string>();
  private readonly location: ErrorLocation;

  constructor(location: ErrorLocation = {}) {
    this.location = location;
  }

  /** Register `id`; returns a structured `DUPLICATE_ID` issue when duplicated. */
  check(id: string, location: ErrorLocation = {}): ValidationIssue | null {
    if (!this.seen.has(id)) {
      this.seen.add(id);
      return null;
    }
    return new ValidationError(
      'DUPLICATE_ID',
      `Duplicate identifier "${id}"`,
      {
        ...this.location,
        ...location,
        field: location.field ?? 'slug',
        details: { id },
      },
    ).toIssue();
  }

  has(id: string): boolean {
    return this.seen.has(id);
  }

  get size(): number {
    return this.seen.size;
  }
}

/** Convenience factory for structured issues outside the core rules. */
export function makeIssue(
  code: keyof typeof ERROR_CODES,
  message: string,
  location: ErrorLocation & { severity?: 'error' | 'warning' } = {},
): ValidationIssue {
  return new ValidationError(code, message, location).toIssue({
    ...(location.severity ? { severity: location.severity } : {}),
  });
}
