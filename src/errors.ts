/** Base error for all content-archiving failures. */
export class ContentArchiveError extends Error {
  readonly code: string;
  readonly cause?: unknown;

  constructor(code: string, message: string, cause?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.cause = cause;
  }
}

/** Raised when an article file name cannot be parsed into column/title/source. */
export class InvalidArticleNameError extends ContentArchiveError {
  constructor(fileName: string, reason: string) {
    super(
      'INVALID_ARTICLE_NAME',
      `Cannot parse article metadata from "${fileName}": ${reason}`,
    );
  }
}

/** Raised when a publication date cannot be extracted from an article. */
