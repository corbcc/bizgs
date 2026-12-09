/**
 * Edge-case validation for raw article files before parsing.
 *
 * Checks are intentionally non-throwing: callers receive a list of structured
 * issues with precise file/field/line locations and decide whether to warn or
 * quarantine the offending record.
 */

import { decodeUtf8, detectUnsupportedBom } from '../core/validation/encoding.ts';
import {
  ERROR_CODES,
  makeWarning,
  ValidationError,
  type ErrorLocation,
  type ValidationIssue,
} from '../core/errors.ts';
import {
  canonicalComparisonKey,
  findUnsafeFileNameChars,
  hasMixedPunctuation,
  normalizeTextEncoding,
} from './normalize.ts';

/** Severity classification hint for a single validation issue. */
export type QuarantineDecision = 'accept' | 'accept-with-warnings' | 'quarantine';

/** Placeholder sources that carry no real attribution. */
const PLACEHOLDER_SOURCES = new Set(['-', '—', '未知', '不详', 'null', 'none', 'n/a', 'na']);

/** Options for `validateRawArticle`. */
export interface RawArticleValidationOptions extends ErrorLocation {
  /** Parsed source field, when available from file name or front matter. */
  source?: string;
  /** Maximum allowed file size in bytes (default: 8 MiB). */
  maxBytes?: number;
}

/** Result of validating a raw article file. */
export interface RawArticleValidationResult {
  issues: ValidationIssue[];
  /** True when the record must be isolated instead of archived. */
  quarantine: boolean;
  /** Normalized text with BOM removed and CRLF converted to LF. */
  text: string;
  /** True when the file had a UTF-8 BOM. */
  hadBom: boolean;
  /** True when the file contained CRLF or lone CR line endings. */
  hadCrLf: boolean;
}

/** Decide whether an issue list requires quarantine. */
export function shouldQuarantine(issues: readonly ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

/** Classify a validation result for callers and reporters. */
export function quarantineDecision(issues: readonly ValidationIssue[]): QuarantineDecision {
  if (shouldQuarantine(issues)) return 'quarantine';
  return issues.length > 0 ? 'accept-with-warnings' : 'accept';
}

/**
 * Inspect raw bytes and file name for known boundary cases.
 * Always returns a result instead of throwing so a single bad file cannot abort a batch.
 */
export function validateRawArticle(
  fileName: string,
  bytes: Buffer,
  options: RawArticleValidationOptions = {},
): RawArticleValidationResult {
  const location: ErrorLocation = { file: fileName, ...options };
  const issues: ValidationIssue[] = [];
  const maxBytes = options.maxBytes ?? 8 * 1024 * 1024;
  const pushError = (error: ValidationError): void => {
    issues.push(error.toIssue({ file: fileName, ...options }));
  };

  // 1. File name safety and structure.
  if (!fileName || fileName.trim().length === 0) {
    pushError(new ValidationError(ERROR_CODES.MALFORMED_FILE_NAME, 'Article file name is empty', {
      ...location, field: 'originalName',
    }));
  } else {
    const unsafe = findUnsafeFileNameChars(fileName);
    if (unsafe.length > 0) {
      pushError(new ValidationError(
        ERROR_CODES.UNSAFE_FILE_NAME,
        `Unsafe characters in file name: ${unsafe.map((ch) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(', ')}`,
        { ...location, field: 'originalName', details: { unsafeChars: unsafe.join('') } },
      ));
    }
    const stem = fileName.replace(/\.md$/i, '');
    if (!/[：:]/.test(stem) || !/-/.test(stem.split(/[：:]/).slice(1).join(':')) || stem.endsWith('-')
      || /^[：:]|-[：:]/.test(stem)) {
      pushError(new ValidationError(
        ERROR_CODES.MALFORMED_FILE_NAME,
        `Malformed article file name "${fileName}"; expected 栏目：标题-来源.md`,
        { ...location, field: 'originalName' },
      ));
    }
  }

  // 2. Empty / oversized files.
  if (bytes.length === 0) {
    pushError(new ValidationError(ERROR_CODES.EMPTY_FILE, 'Article file is empty (0 bytes)', {
      ...location, field: 'content', line: 1, details: { size: 0 },
    }));
  } else if (bytes.length > maxBytes) {
    pushError(new ValidationError(
      ERROR_CODES.INVALID_ARTICLE,
      `Article file size ${bytes.length} exceeds limit ${maxBytes}`,
      { ...location, field: 'size', details: { size: bytes.length, maxBytes } },
    ));
  }

  // 3. Encoding / BOM checks.
  const unsupportedBom = detectUnsupportedBom(bytes);
  let text = '';
  let hadBom = false;
  let hadCrLf = false;
  if (unsupportedBom) {
    pushError(new ValidationError(
      ERROR_CODES.UNSUPPORTED_ENCODING,
      `Unsupported encoding "${unsupportedBom}"; expected UTF-8`,
      { ...location, field: 'content', line: 1, details: { expected: 'utf-8', actual: unsupportedBom } },
    ));
  } else if (bytes.length > 0) {
    try {
      const decoded = decodeUtf8(bytes, { ...location, field: 'content' });
      hadBom = decoded.hasBom;
      const normalized = normalizeTextEncoding(decoded.text);
      text = normalized.text;
      hadCrLf = normalized.hadCrLf || normalized.hadLoneCr;
      if (decoded.hasBom) {
        issues.push(makeWarning(
          ERROR_CODES.BOM_PRESENT,
          'UTF-8 BOM detected and stripped for parsing; original bytes preserved',
          { ...location, field: 'content', line: 1, details: { bytes: 3 } },
        ));
      }
      if (hadCrLf) {
        issues.push(makeWarning(
          ERROR_CODES.CRLF_NORMALIZED,
          'CRLF/CR line endings normalized to LF for parsing; original bytes preserved',
          { ...location, field: 'content', details: { crlf: normalized.hadCrLf, loneCr: normalized.hadLoneCr } },
        ));
      }
      if (text.trim().length === 0) {
        pushError(new ValidationError(
          ERROR_CODES.EMPTY_FILE,
          'Article contains only whitespace or a BOM',
          { ...location, field: 'content', line: 1, details: { size: bytes.length } },
        ));
      }
    } catch (error) {
      if (error instanceof ValidationError) pushError(error);
      else throw error;
    }
  }

  // 4. Source attribution and punctuation hygiene.
  const source = options.source?.trim();
  if (source !== undefined && (!source || PLACEHOLDER_SOURCES.has(source.toLowerCase()))) {
    pushError(new ValidationError(
      ERROR_CODES.MISSING_SOURCE,
      `Missing or placeholder publication source "${source || ''}"`,
      { ...location, field: 'source' },
    ));
  }
  if (hasMixedPunctuation(fileName) || hasMixedPunctuation(text.slice(0, 512))) {
    issues.push(makeWarning(
      ERROR_CODES.MIXED_PUNCTUATION,
      'Mixed fullwidth and ASCII punctuation detected; canonical key used for duplicate checks',
      { ...location, field: 'title' },
    ));
  }

  return { issues, quarantine: shouldQuarantine(issues), text, hadBom, hadCrLf };
}

/** Track canonical title+source pairs and emit `DUPLICATE_TITLE` diagnostics. */
export class DuplicateTitleTracker {
  private readonly seen = new Map<string, string>();
  private readonly options: { severity?: 'error' | 'warning' };

  constructor(options: { severity?: 'error' | 'warning' } = { severity: 'warning' }) {
    this.options = options;
  }

  /** Register a title/source pair; returns an issue when the canonical key repeats. */
  check(title: string, source: string, location: ErrorLocation = {}): ValidationIssue | null {
    const key = `${canonicalComparisonKey(title)}::${canonicalComparisonKey(source)}`;
    const previous = this.seen.get(key);
    if (previous === undefined) {
      this.seen.set(key, location.file ?? title);
      return null;
    }
    const severity = this.options.severity ?? 'warning';
    return {
      code: ERROR_CODES.DUPLICATE_TITLE,
      message: `Duplicate title "${title}" (source "${source}"; first seen in "${previous}")`,
      severity,
      ...(location.file !== undefined ? { file: location.file } : {}),
      field: 'title',
      details: { previous, title, source },
    };
  }

  get size(): number {
    return this.seen.size;
  }
}
