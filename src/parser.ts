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
export function parseArticleName(fileName: string): ParsedArticleName {
  if (!fileName.endsWith('.md')) {
    throw new InvalidArticleNameError(fileName, 'expected a .md extension');
  }
  const stem = fileName.slice(0, -3).trim();
  if (!stem) {
    throw new InvalidArticleNameError(fileName, 'empty file stem');
  }

  const colonIndex = stem.search(/[：:]/);
  if (colonIndex <= 0 || colonIndex === stem.length - 1) {
    throw new InvalidArticleNameError(fileName, 'missing or empty "：" column separator');
  }
  const column = stem.slice(0, colonIndex).trim();
  const rest = stem.slice(colonIndex + 1).trim();

  const dashIndex = rest.lastIndexOf('-');
  if (dashIndex <= 0 || dashIndex === rest.length - 1) {
    throw new InvalidArticleNameError(fileName, 'missing or empty "-" source separator');
  }
  const title = rest.slice(0, dashIndex).trim();
  const source = rest.slice(dashIndex + 1).trim();

  if (!title || !source) {
    throw new InvalidArticleNameError(fileName, 'empty title or source');
  }
  return { column, title, source };
}

/** Extract `YYYY-MM-DD` from `更新时间:...`, front matter, or a leading year token. */
export function extractDate(content: string, fileName: string): string {
  const updateMatch = content.match(/更新时间\s*[:：]\s*(\d{4})-(\d{2})-(\d{2})/);
  const frontMatterMatch = content.match(/^---\r?\n[\s\S]*?^date\s*[:：]\s*['"]?(\d{4})-(\d{2})-(\d{2})/m);
  const nameMatch = fileName.match(/^(\d{4})/);
  const match = updateMatch ?? frontMatterMatch ?? (nameMatch
    ? [undefined, nameMatch[1], '01', '01']
    : undefined);

  if (!match) {
    throw new MissingDateError(fileName);
  }
  const [, year, month, day] = match;
  const date = `${year}-${month}-${day}`;
  if (!isValidCalendarDate(year, month, day)) {
    throw new MissingDateError(fileName);
  }
  return date;
}

function isValidCalendarDate(year: string, month: string, day: string): boolean {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Normalize digits so fullwidth filenames still produce portable archive names. */
const NORMALIZABLE_DIGITS = /[０-９𝟎-𝟗𝟏-𝟗]/g;

export function normalizeFileName(fileName: string): string {
  return fileName.replace(NORMALIZABLE_DIGITS, (ch) => DIGIT_MAP[ch] ?? ch);
}

/** Build the full metadata entry for an article without touching the filesystem. */
export function buildArticleMetadata(
  originalName: string,
  bytes: Buffer,
  year: string,
  archiveRoot = 'content/archive',
): ArticleMetadata {
  const parsed = parseArticleName(originalName);
  const content = bytes.toString('utf8');
  const date = extractDate(content, originalName);
  const archivedName = normalizeFileName(originalName);
  return {
    originalName,
    archivedPath: `${archiveRoot}/${year}/${archivedName}`,
    column: parsed.column,
    title: parsed.title,
    source: parsed.source,
    date,
    sha256: sha256Hex(bytes),
    size: bytes.length,
  };
}
