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
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
export type IssueSeverity = 'error' | 'warning';

/** Location metadata attached to a structured error or lint issue. */
