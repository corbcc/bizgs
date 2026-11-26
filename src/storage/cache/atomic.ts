import { rename, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ERROR_CODES, ContentArchiveError } from '../../core/errors.ts';
import { createHash } from 'node:crypto';
import { sha256Hex } from './hash.ts';

/** Ensure a directory exists, translating failures into structured errors. */
export async function ensureCacheDir(dir: string): Promise<void> {
  const { mkdir } = await import('node:fs/promises');
  try {
    await mkdir(dir, { recursive: true });
  } catch (cause) {
    throw new ContentArchiveError(
      ERROR_CODES.ATOMIC_WRITE_FAILED,
      `Cannot create directory "${dir}"`,
      { file: dir, cause },
    );
  }
}

/** Write bytes to a temporary file in the target directory with fsync. */
async function writeTempFile(target: string, bytes: Buffer): Promise<string> {
  const { open } = await import('node:fs/promises');
  const tempPath = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 10)}.tmp`;
  let handle: FileHandle | undefined;
  try {
    handle = await open(tempPath, 'wx', 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
  } catch (cause) {
    throw new ContentArchiveError(
      ERROR_CODES.ATOMIC_WRITE_FAILED,
      `Cannot write temporary file "${tempPath}"`,
      { file: target, cause },
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
  return tempPath;
}

/**
 * Atomically write `bytes` to `target` via a same-directory temp file + rename.
 * Temporary files are always cleaned up on failure, and existing target bytes
 * are preserved when the rename fails.
 */
