/** Public entry point for core validation utilities. */
export { decodeUtf8, detectUnsupportedBom, isUtf8, lineNumberForByteOffset, lineNumberForTextIndex, SUPPORTED_ENCODINGS } from './encoding.ts';
export type { DecodedContent, SupportedEncoding } from './encoding.ts';
export { validateIdentifierPath, assertArchivePathWithinRoot, isPathWithinRoot } from './path.ts';
export { MAX_ARTICLE_BYTES, assertArticleSize } from './size.ts';
export {
  REQUIRED_ARTICLE_FIELDS,
  defaultDateRange,
  requireField,
  validateDate,
  validateArticleRecord,
  DuplicateIdTracker,
  makeIssue,
} from './rules.ts';
export type { DateRange, RequiredArticleField, ValidateArticleOptions } from './rules.ts';
