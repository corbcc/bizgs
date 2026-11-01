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
