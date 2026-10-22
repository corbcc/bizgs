import { ContentArchiveError } from '../errors.ts';

/** Scalar values supported by YAML-style front matter fields. */
export type FrontmatterValue = string | number | boolean | null;

/** Normalized front matter map (keys lowercased, values coerced to strings). */
export interface ArticleFrontmatter {
  [key: string]: string;
}

/** Unified, normalized record for a single archived Markdown article. */
