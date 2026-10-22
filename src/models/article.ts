import { ContentArchiveError } from '../errors.ts';

/** Scalar values supported by YAML-style front matter fields. */
export type FrontmatterValue = string | number | boolean | null;

/** Normalized front matter map (keys lowercased, values coerced to strings). */
export interface ArticleFrontmatter {
  [key: string]: string;
}

/** Unified, normalized record for a single archived Markdown article. */
export interface Article {
  /** Stable, deterministic identifier derived from date, title and source. */
  slug: string;
  /** Original file name in the repository root, including extension. */
  originalName: string;
  /** Destination path relative to the repository root. */
  archivedPath: string;
  /** Column / section prefix extracted from the file name or front matter. */
  column: string;
  /** Article title extracted from the file name or front matter. */
  title: string;
  /** Publication source extracted from the file name or front matter. */
  source: string;
  /** Publication date (`YYYY-MM-DD`) extracted from front matter, body or file name. */
  date: string;
  /** Four-digit year segment used for the archive directory. */
  year: string;
  /** SHA-256 hex digest of the exact original bytes. */
  sha256: string;
  /** Size of the original file in bytes. */
  size: number;
  /** Parsed front matter fields (empty object when absent). */
  frontmatter: ArticleFrontmatter;
}
