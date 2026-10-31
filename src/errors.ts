/**
 * Compatibility facade for structured errors.
 * Implementation lives in `src/core/errors.ts`.
 */
export {
  ERROR_CODES,
  ContentArchiveError,
  ValidationError,
  errorToIssue,
  formatIssue,
  formatIssues,
  isContentArchiveError,
} from './core/errors.ts';
export type {
  ErrorCode,
  ErrorLocation,
  IssueSeverity,
  StructuredErrorOptions,
  ValidationIssue,
} from './core/errors.ts';

import { ERROR_CODES, ContentArchiveError, type ErrorLocation, type StructuredErrorOptions } from './core/errors.ts';

/** Raised when an article file name cannot be parsed into column/title/source. */
export class InvalidArticleNameError extends ContentArchiveError {
  constructor(fileName: string, reason: string, line?: number) {
    super(
      ERROR_CODES.INVALID_ARTICLE_NAME,
      `Cannot parse article metadata from "${fileName}": ${reason}`,
      { file: fileName, field: 'originalName', line },
    );
  }
}

/** Raised when a publication date cannot be extracted from an article. */
export class MissingDateError extends ContentArchiveError {
  constructor(fileName: string, line?: number) {
    super(
      ERROR_CODES.MISSING_DATE,
      `No publication date found in "${fileName}"`,
      { file: fileName, field: 'date', line },
    );
  }
}

/** Raised when YAML-style front matter is malformed. */
export class InvalidFrontmatterError extends ContentArchiveError {
  constructor(reason: string, location: ErrorLocation = {}) {
    super(ERROR_CODES.INVALID_FRONTMATTER, `Invalid front matter: ${reason}`, {
      field: 'frontmatter',
      ...location,
    });
  }
}

/** Raised when a destination file already exists with different bytes. */
export class DestinationConflictError extends ContentArchiveError {
  constructor(destination: string, reason: string, cause?: unknown) {
    super(
      ERROR_CODES.DESTINATION_CONFLICT,
      `Archive destination "${destination}" conflicts: ${reason}`,
      { file: destination, field: 'archivedPath', cause },
    );
  }
}

/** Backward-compatible options adapter for legacy callers. */
export function legacyErrorOptions(options: StructuredErrorOptions = {}): StructuredErrorOptions {
  return { ...options };
}
