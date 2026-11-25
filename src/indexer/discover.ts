import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { ERROR_CODES, ContentArchiveError } from '../core/errors.ts';
import { sha256Hex } from '../storage/cache/hash.ts';
import { CACHE_DIR, type SourceFile } from '../storage/cache/types.ts';

/** Directories that must never be scanned as article sources. */
export const IGNORED_DIRS = new Set(['.git', 'node_modules', '.cache', 'dist', 'tests', 'scripts', 'config']);

/** True when a path is inside `root` (and not equal to it). */
