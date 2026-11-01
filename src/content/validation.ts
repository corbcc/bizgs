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
