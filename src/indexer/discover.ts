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
export async function discoverSources(rootDir: string): Promise<SourceFile[]> {
  const root = resolve(rootDir);
  const results: SourceFile[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (cause) {
      throw new ContentArchiveError(ERROR_CODES.ROOT_READ_FAILED, `Cannot read directory "${dir}"`, {
        file: toRelativePath(root, dir),
        cause,
      });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const absolute = join(dir, entry.name);
      if (!isWithin(root, absolute)) continue;
      const rel = toRelativePath(root, absolute);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || rel === CACHE_DIR || rel.startsWith(`${CACHE_DIR}/`)) continue;
        await walk(absolute);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        const bytes = await readFile(absolute).catch((cause) => {
          throw new ContentArchiveError(ERROR_CODES.ARTICLE_READ_FAILED, `Cannot read "${rel}"`, {
            file: rel,
            cause,
          });
        });
        results.push({ relativePath: rel, contentHash: sha256Hex(bytes), bytes });
      }
    }
  }

  await walk(root);
  return results.sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'en'));
}
