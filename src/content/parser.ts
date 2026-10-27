import { createHash } from 'node:crypto';
import { InvalidArticleNameError, InvalidFrontmatterError, MissingDateError } from '../errors.ts';
import { ERROR_CODES, ValidationError } from '../core/errors.ts';
import { decodeUtf8, lineNumberForTextIndex } from '../core/validation/encoding.ts';
import { validateDate, validateIdentifierPath, type DateRange } from '../core/validation/index.ts';
import { createArticle, type Article, type ArticleFrontmatter } from '../models/article.ts';
import {
  buildStableSlug,
  normalizeDate,
  normalizeDigits,
  normalizeField,
  normalizeFileName,
  uniqueSlug,
} from './normalize.ts';

export const DEFAULT_ARCHIVE_ROOT = 'content/archive';

export interface ParsedArticleName {
  column: string;
  title: string;
  source: string;
}

export interface ParsedFrontmatter {
  /** Front matter fields without the leading `---` delimiters. */
  fields: ArticleFrontmatter;
  /** Markdown body with the front matter block and its trailing newline removed. */
  body: string;
}

/** Options for parsing an article file into the unified Article model. */
export interface ParseArticleOptions {
  /** Original file name including `.md`. */
  fileName: string;
  /** Exact raw bytes of the article file. */
  bytes: Buffer;
  /** Target year used to build the archive directory (default: inferred from date). */
  year?: string;
  /** Archive root relative to the repository root. */
  archiveRoot?: string;
  /** Slugs already assigned; duplicates get a deterministic `-2`, `-3` suffix. */
  usedSlugs?: ReadonlySet<string>;
  /** Inclusive publication date range; defaults to `2000-01-01..<current year>-12-31`. */
  dateRange?: DateRange;
  /** When true, reject duplicate base slugs instead of assigning `-2`, `-3` suffixes. */
  strictDuplicates?: boolean;
}

/**
 * Parse `栏目：标题-来源.md` into its components.
 * The column precedes the first `：`/`:`; the source follows the last `-`;
 * the title spans everything between them.
 */
export function parseArticleName(fileName: string): ParsedArticleName {
  if (!fileName.endsWith('.md')) {
    throw new InvalidArticleNameError(fileName, 'expected a .md extension');
  }
  const stem = normalizeDigits(fileName.slice(0, -3)).trim();
  if (!stem) {
    throw new InvalidArticleNameError(fileName, 'empty file stem');
  }

  const colonIndex = stem.search(/[：:]/);
  if (colonIndex <= 0 || colonIndex === stem.length - 1) {
    throw new InvalidArticleNameError(fileName, 'missing or empty "：" column separator');
  }
  const column = normalizeField(stem.slice(0, colonIndex));
  const rest = stem.slice(colonIndex + 1).trim();

  const dashIndex = rest.lastIndexOf('-');
  if (dashIndex <= 0 || dashIndex === rest.length - 1) {
    throw new InvalidArticleNameError(fileName, 'missing or empty "-" source separator');
  }
  const title = normalizeField(rest.slice(0, dashIndex));
  const source = normalizeField(rest.slice(dashIndex + 1));

  if (!column || !title || !source) {
    throw new InvalidArticleNameError(fileName, 'empty column, title or source');
  }
  return { column, title, source };
}

/**
 * Extract a YAML-style front matter block delimited by `---` lines and return
 * the remaining body. Absent front matter yields an empty field map.
 */
export function parseFrontmatter(content: string, fileName?: string): ParsedFrontmatter {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const match = normalized.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!match) return { fields: {}, body: normalized };
  const blockStart = lineNumberForTextIndex(normalized, match.index);

  const fields: ArticleFrontmatter = {};
  for (const [index, rawLine] of match[1].split('\n').entries()) {
    const line = rawLine.trim();
    const lineNumber = blockStart + 1 + index;
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf(':');
    if (separator <= 0) {
      throw new InvalidFrontmatterError(`Malformed front matter line "${line}"`, {
        ...(fileName ? { file: fileName } : {}),
        field: 'frontmatter',
        line: lineNumber,
      });
    }
    const key = line.slice(0, separator).trim().toLowerCase();
    if (!key) {
      throw new InvalidFrontmatterError(`Empty front matter key in "${line}"`, {
        ...(fileName ? { file: fileName } : {}),
        field: 'frontmatter',
        line: lineNumber,
      });
    }
    const value = stripQuotes(line.slice(separator + 1).trim());
    fields[key] = normalizeField(value);
  }
  return { fields, body: normalized.slice(match[0].length) };
}

function stripQuotes(value: string): string {
  if (value.length >= 2 && ((value[0] === '"' && value.at(-1) === '"') || (value[0] === "'" && value.at(-1) === "'"))) {
    return value.slice(1, -1);
  }
  return value;
}

/** Extract `YYYY-MM-DD` from front matter, `更新时间:`, or a leading year token. */
export function extractDate(content: string, fileName: string): string {
  const { fields, body } = parseFrontmatter(content);
  const updateMatch = body.match(/更新时间\s*[:：]\s*(\d{4})-(\d{1,2})-(\d{1,2})/);
  const frontMatterDate = fields.date;
  const nameMatch = normalizeDigits(fileName).match(/^(\d{4})/);

  let year: string;
  let month: string;
  let day: string;
  if (frontMatterDate) {
    const parts = frontMatterDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!parts) throw new MissingDateError(fileName, 1);
    [, year, month, day] = parts;
  } else if (updateMatch) {
    [, year, month, day] = updateMatch;
  } else if (nameMatch) {
    [year] = nameMatch;
    month = '01';
    day = '01';
  } else {
    throw new MissingDateError(fileName);
  }

  const padded = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const valid = normalizeDate(year, month.padStart(2, '0'), day.padStart(2, '0'));
  if (!valid) throw new MissingDateError(fileName);
  return padded === valid ? valid : valid;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Build a complete, validated Article record from raw file bytes. */
export function parseArticle(options: ParseArticleOptions): Article {
  const { fileName, bytes, usedSlugs } = options;
  const archiveRoot = options.archiveRoot ?? DEFAULT_ARCHIVE_ROOT;
  const parsed = parseArticleName(fileName);
  const content = bytes.toString('utf8');
  const { fields } = parseFrontmatter(content);
  const date = extractDate(content, fileName);
  const year = options.year ?? date.slice(0, 4);
  const archivedName = normalizeFileName(fileName);
  const baseSlug = buildStableSlug(
    date,
    fields.title || parsed.title,
    fields.source || parsed.source,
  );
  const slug = usedSlugs ? uniqueSlug(baseSlug, usedSlugs) : baseSlug;

  return createArticle({
    slug,
    originalName: fileName,
    archivedPath: `${archiveRoot.replace(/\/+$/, '')}/${year}/${archivedName}`,
    column: fields.column || parsed.column,
    title: fields.title || parsed.title,
    source: fields.source || parsed.source,
    date,
    year,
    sha256: sha256Hex(bytes),
    size: bytes.length,
    frontmatter: fields,
  });
}

/**
 * Backward-compatible bridge: build an Article from original bytes and pick
 * only the legacy metadata fields when needed by migration consumers.
 */
export function buildArticleMetadata(
  originalName: string,
  bytes: Buffer,
  year: string,
  archiveRoot = DEFAULT_ARCHIVE_ROOT,
): Article {
  return parseArticle({ fileName: originalName, bytes, year, archiveRoot });
}

export { normalizeFileName };
