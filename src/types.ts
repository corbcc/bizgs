/** Metadata recorded for each archived Markdown article. */
export interface ArticleMetadata {
  /** Original file name, including the `.md` extension, as found in the repository root. */
  originalName: string;
  /** Destination path relative to the repository root. */
  archivedPath: string;
  /** Column / section prefix extracted from the original file name. */
  column: string;
  /** Article title extracted from the original file name. */
  title: string;
  /** Publication source (the suffix after the final `-` in the stem). */
  source: string;
  /** Publication date (`YYYY-MM-DD`) extracted from the content or file name. */
  date: string;
  /** SHA-256 hex digest of the exact original bytes. */
  sha256: string;
  /** Size of the original file in bytes. */
  size: number;
}

/** Top-level structure of `content/manifest.json`. */
export interface ContentManifest {
  schemaVersion: number;
  generatedAt: string;
  archiveRoot: string;
  total: number;
  articles: ArticleMetadata[];
}

/** Options accepted by the migration routine. */
export interface MigrationOptions {
  /** Absolute path to the repository root. */
  rootDir: string;
  /** Year directory to migrate (default: `2026`). */
  year?: string;
  /** When true, compute hashes but do not move files or write the manifest. */
  dryRun?: boolean;
  /** Overwrite an existing archived file whose contents differ. Default: false. */
  force?: boolean;
  /** Optional logger; defaults to silent. */
  log?: (message: string) => void;
}
