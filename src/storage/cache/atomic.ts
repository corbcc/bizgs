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
