import { createHash } from 'node:crypto';
import { InvalidArticleNameError, MissingDateError } from './errors.ts';
import type { ArticleMetadata } from './types.ts';

/** Fullwidth and mathematical unicode digits normalized to ASCII. */
const DIGIT_MAP: Record<string, string> = {
  '０': '0', '１': '1', '２': '2', '３': '3', '４': '4',
  '５': '5', '６': '6', '７': '7', '８': '8', '９': '9',
  '𝟎': '0', '𝟏': '1', '𝟐': '2', '𝟑': '3', '𝟒': '4',
  '𝟓': '5', '𝟔': '6', '𝟕': '7', '𝟖': '8', '𝟗': '9',
  '𝟏': '1', '𝟐': '2', '𝟑': '3', '𝟒': '4',
  '𝟓': '5', '𝟔': '6', '𝟕': '7', '𝟖': '8', '𝟗': '9',
};

export interface ParsedArticleName {
  column: string;
  title: string;
  source: string;
}

/**
 * Parse `栏目：标题-来源.md` into its components.
 * The source is the text after the last `-` in the stem; the column is the text
 * before the first `：` (or `:`); everything between is the title.
 */
