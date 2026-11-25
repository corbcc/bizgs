/**
 * Structured error contract shared by validation, parsing, migration and linting.
 *
 * Every diagnostic carries a stable machine-readable `code` plus optional
 * `file`, `field` and 1-based `line` location metadata so callers can render
 * editor-friendly messages or consume issues programmatically.
 */

export const ERROR_CODES = {
  MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',
  DUPLICATE_ID: 'DUPLICATE_ID',
  DATE_OUT_OF_RANGE: 'DATE_OUT_OF_RANGE',
  INVALID_DATE: 'INVALID_DATE',
  MISSING_DATE: 'MISSING_DATE',
  UNSUPPORTED_ENCODING: 'UNSUPPORTED_ENCODING',
  PATH_TRAVERSAL: 'PATH_TRAVERSAL',
  INVALID_ARTICLE: 'INVALID_ARTICLE',
  INVALID_ARTICLE_NAME: 'INVALID_ARTICLE_NAME',
  INVALID_FRONTMATTER: 'INVALID_FRONTMATTER',
  INVALID_YEAR: 'INVALID_YEAR',
  DESTINATION_CONFLICT: 'DESTINATION_CONFLICT',
  ROOT_READ_FAILED: 'ROOT_READ_FAILED',
  ARTICLE_READ_FAILED: 'ARTICLE_READ_FAILED',
  MANIFEST_READ_FAILED: 'MANIFEST_READ_FAILED',
  MANIFEST_SCHEMA_MISMATCH: 'MANIFEST_SCHEMA_MISMATCH',
  CACHE_READ_FAILED: 'CACHE_READ_FAILED',
  CACHE_CORRUPTED: 'CACHE_CORRUPTED',
  ATOMIC_WRITE_FAILED: 'ATOMIC_WRITE_FAILED',
  INDEX_READ_FAILED: 'INDEX_READ_FAILED',
  INDEX_CORRUPTED: 'INDEX_CORRUPTED',
  INDEX_SCHEMA_MISMATCH: 'INDEX_SCHEMA_MISMATCH',
  INDEX_INVALID_QUERY: 'INDEX_INVALID_QUERY',
  MALFORMED_FILE_NAME: 'MALFORMED_FILE_NAME',
  UNSAFE_FILE_NAME: 'UNSAFE_FILE_NAME',
  EMPTY_FILE: 'EMPTY_FILE',
  MISSING_SOURCE: 'MISSING_SOURCE',
  MIXED_PUNCTUATION: 'MIXED_PUNCTUATION',
  UNICODE_NORMALIZATION: 'UNICODE_NORMALIZATION',
  DUPLICATE_TITLE: 'DUPLICATE_TITLE',
  BOM_PRESENT: 'BOM_PRESENT',
  CRLF_NORMALIZED: 'CRLF_NORMALIZED',
  QUARANTINE_WRITE_FAILED: 'QUARANTINE_WRITE_FAILED',
  QUARANTINE_RESTORE_FAILED: 'QUARANTINE_RESTORE_FAILED',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  POLICY_CONFIG_INVALID: 'POLICY_CONFIG_INVALID',
  POLICY_RULE_INVALID: 'POLICY_RULE_INVALID',
  POLICY_VIOLATION: 'POLICY_VIOLATION',
  PUBLISH_BLOCKED: 'PUBLISH_BLOCKED',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
export type IssueSeverity = 'error' | 'warning';

/** Location metadata attached to a structured error or lint issue. */
export interface ErrorLocation {
  /** File path relevant to the issue (repository-relative when available). */
  file?: string;
  /** Field name, using dot notation for nested fields (e.g. `frontmatter.date`). */
  field?: string;
  /** 1-based line number in `file`, when the issue can be pinned to a line. */
  line?: number;
}

/** Structured, JSON-serializable diagnostic emitted by validation and linting. */
export interface ValidationIssue extends ErrorLocation {
  code: ErrorCode;
  message: string;
  severity: IssueSeverity;
  /** Additional machine-readable context (expected/actual values, etc.). */
  details?: Record<string, string | number | boolean | null>;
}

export interface StructuredErrorOptions extends ErrorLocation {
  severity?: IssueSeverity;
  details?: Record<string, string | number | boolean | null>;
  cause?: unknown;
}

/** Base error for all content-archiving failures, carrying structured location data. */
export class ContentArchiveError extends Error {
  readonly code: ErrorCode;
  readonly file?: string;
  readonly field?: string;
  readonly line?: number;
  readonly severity: IssueSeverity;
  readonly details?: Record<string, string | number | boolean | null>;
  readonly cause?: unknown;

  constructor(code: ErrorCode | string, message: string, options: StructuredErrorOptions = {}) {
    super(message);
    this.name = new.target.name;
    this.code = (code in ERROR_CODES ? code : ERROR_CODES.UNKNOWN_ERROR) as ErrorCode;
    this.file = options.file;
    this.field = options.field;
    this.line = options.line;
    this.severity = options.severity ?? 'error';
    this.details = options.details;
    this.cause = options.cause;
  }

  /** Convert this error into a serializable lint/validation issue. */
  toIssue(overrides: Partial<ValidationIssue> = {}): ValidationIssue {
    const issue: ValidationIssue = {
      code: this.code,
      message: this.message,
      severity: this.severity,
      ...(this.file !== undefined ? { file: this.file } : {}),
      ...(this.field !== undefined ? { field: this.field } : {}),
      ...(this.line !== undefined ? { line: this.line } : {}),
      ...(this.details !== undefined ? { details: { ...this.details } } : {}),
      ...overrides,
    };
    return issue;
  }

  /** Return a copy of this error with additional location information. */
  withLocation(location: ErrorLocation): this {
    const Ctor = this.constructor as new (
      code: ErrorCode | string,
      message: string,
      options: StructuredErrorOptions,
    ) => this;
    return new Ctor(this.code, this.message, {
      file: location.file ?? this.file,
      field: location.field ?? this.field,
      line: location.line ?? this.line,
      severity: this.severity,
      details: this.details,
      cause: this.cause,
    });
  }
}

/** Error raised by any of the core validation rules. */
export class ValidationError extends ContentArchiveError {
  constructor(code: ErrorCode, message: string, options: StructuredErrorOptions = {}) {
    super(code, message, { severity: 'error', ...options });
  }
}

/** Normalize any thrown value into a structured issue. */
export function errorToIssue(
  error: unknown,
  defaults: ErrorLocation & { code?: ErrorCode; severity?: IssueSeverity } = {},
): ValidationIssue {
  if (error instanceof ContentArchiveError) {
    return error.toIssue({
      ...(defaults.file !== undefined && error.file === undefined ? { file: defaults.file } : {}),
      ...(defaults.field !== undefined && error.field === undefined ? { field: defaults.field } : {}),
      ...(defaults.line !== undefined && error.line === undefined ? { line: defaults.line } : {}),
    });
  }
  const message = error instanceof Error ? error.message : String(error);
  const nodeCode = (error as { code?: unknown } | null)?.code;
  const code = defaults.code ?? (
    typeof nodeCode === 'string' && nodeCode in ERROR_CODES
      ? (nodeCode as ErrorCode)
      : ERROR_CODES.UNKNOWN_ERROR
  );
  return {
    code,
    message,
    severity: defaults.severity ?? 'error',
    ...(defaults.file !== undefined ? { file: defaults.file } : {}),
    ...(defaults.field !== undefined ? { field: defaults.field } : {}),
    ...(defaults.line !== undefined ? { line: defaults.line } : {}),
  };
}

/** Render a single issue as `file:line: field [CODE] message`. */
export function formatIssue(issue: ValidationIssue): string {
  const prefix: string[] = [];
  if (issue.file) prefix.push(issue.line ? `${issue.file}:${issue.line}` : issue.file);
  if (issue.field) prefix.push(issue.field);
  const location = prefix.length > 0 ? `${prefix.join(': ')}: ` : '';
  return `${location}[${issue.code}] ${issue.message}`;
}

/** Render multiple issues as newline-separated lines, optionally truncating. */
export function formatIssues(issues: readonly ValidationIssue[], max?: number): string {
  const shown = max !== undefined && max >= 0 ? issues.slice(0, max) : issues;
  const lines = shown.map(formatIssue);
  if (max !== undefined && issues.length > shown.length) {
    lines.push(`... and ${issues.length - shown.length} more issue(s)`);
  }
  return lines.join('\n');
}

/** Type guard for structured archive errors. */
export function isContentArchiveError(error: unknown): error is ContentArchiveError {
  return error instanceof ContentArchiveError;
}

/**
 * Create a structured, non-fatal warning issue with a stable code and location.
 * Warnings are suitable for diagnostics that do not quarantine a record.
 */
export function makeWarning(
  code: ErrorCode,
  message: string,
  location: ErrorLocation & { details?: ValidationIssue['details'] } = {},
): ValidationIssue {
  return {
    code,
    message,
    severity: 'warning',
    ...(location.file !== undefined ? { file: location.file } : {}),
    ...(location.field !== undefined ? { field: location.field } : {}),
    ...(location.line !== undefined ? { line: location.line } : {}),
    ...(location.details !== undefined ? { details: location.details } : {}),
  };
}

/** True when at least one issue has fatal (`error`) severity. */
export function hasErrors(issues: readonly ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

/** Partition issues into fatal errors and recoverable warnings. */
export function partitionIssues(issues: readonly ValidationIssue[]): {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
} {
  return {
    errors: issues.filter((issue) => issue.severity === 'error'),
    warnings: issues.filter((issue) => issue.severity === 'warning'),
  };
}
