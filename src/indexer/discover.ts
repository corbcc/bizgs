import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { ERROR_CODES, ContentArchiveError } from '../core/errors.ts';
import { sha256Hex } from '../storage/cache/hash.ts';
import { CACHE_DIR, type SourceFile } from '../storage/cache/types.ts';

/** Directories that must never be scanned as article sources. */
export const IGNORED_DIRS = new Set(['.git', 'node_modules', '.cache', 'dist', 'tests', 'scripts', 'config']);

/** True when a path is inside `root` (and not equal to it). */
function isWithin(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel.length > 0 && !rel.startsWith(`..${sep}`) && rel !== '..' && !rel.startsWith(sep);
}

/** Convert a filesystem path to a forward-slash repository-relative path. */
export function toRelativePath(root: string, absolutePath: string): string {
  return relative(root, absolutePath).split(sep).join('/');
}

/**
 * Recursively discover all Markdown sources under the repository root in
 * deterministic lexical order, skipping generated cache and metadata folders.
 */
