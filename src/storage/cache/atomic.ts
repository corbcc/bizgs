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
export async function atomicWrite(target: string, bytes: Buffer): Promise<void> {
  const dir = dirname(target);
  await ensureCacheDir(dir);
  let tempPath: string | undefined;
  try {
    tempPath = await writeTempFile(target, bytes);
    await rename(tempPath, target);
    tempPath = undefined;
  } catch (cause) {
    if (cause instanceof ContentArchiveError) throw cause;
    throw new ContentArchiveError(
      ERROR_CODES.ATOMIC_WRITE_FAILED,
      `Cannot atomically replace "${target}"`,
      { file: target, cause },
    );
  } finally {
    if (tempPath) await rm(tempPath, { force: true }).catch(() => undefined);
  }
}

/** Verify that a written file is byte-identical to `bytes`. */
export async function verifyWrittenBytes(target: string, bytes: Buffer): Promise<void> {
  const { readFile } = await import('node:fs/promises');
  const actual = await readFile(target).catch((cause) => {
    throw new ContentArchiveError(
      ERROR_CODES.ATOMIC_WRITE_FAILED,
      `Cannot verify written file "${target}"`,
      { file: target, cause },
    );
  });
  if (createHash('sha256').update(actual).digest('hex') !== sha256Hex(bytes)) {
    throw new ContentArchiveError(
      ERROR_CODES.ATOMIC_WRITE_FAILED,
      `Written file "${target}" failed integrity verification`,
      { file: target },
    );
  }
}

/** Location of a cache sibling temp/backup file. */
export function cacheBackupPath(cacheDir: string, name: string): string {
  return join(cacheDir, `${name}.bak`);
}
