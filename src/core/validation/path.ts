/**
 * Path-safety checks for content identifiers, slugs and archive destinations.
 *
 * A content identifier (slug, front-matter `id`, or `archivedPath`) must never
 * escape the archive root via `..`, absolute paths, drive letters, backslashes,
 * URL-encoded separators or NUL bytes.
 */

import { ValidationError, type ErrorLocation } from '../errors.ts';

/** Characters or sequences that can redirect a relative path outside its root. */
const UNSAFE_SEGMENT_PATTERNS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /\0/, label: 'NUL byte' },
  { pattern: /\\/, label: 'backslash separator' },
  { pattern: /\.\./, label: 'parent directory traversal ("..")' },
  { pattern: /%2e/i, label: 'percent-encoded dot' },
  { pattern: /%2f|%5c/i, label: 'percent-encoded separator' },
  { pattern: /^[a-zA-Z]:/, label: 'drive-qualified path' },
  { pattern: /^\//, label: 'absolute path' },
];

/**
 * Validate a content identifier / relative archive path.
 * Returns normalized POSIX-style segments on success; throws `PATH_TRAVERSAL` otherwise.
 */
export function validateIdentifierPath(
  identifier: string,
  location: ErrorLocation = {},
): string[] {
  if (typeof identifier !== 'string' || identifier.trim().length === 0) {
    throw new ValidationError('MISSING_REQUIRED_FIELD', 'Content identifier path is empty', {
      ...location,
      field: location.field ?? 'archivedPath',
    });
  }

  for (const { pattern, label } of UNSAFE_SEGMENT_PATTERNS) {
    if (pattern.test(identifier)) {
      throw new ValidationError('PATH_TRAVERSAL', `Unsafe content identifier path (${label}): "${identifier}"`, {
        ...location,
        field: location.field ?? 'archivedPath',
        details: { reason: label, value: identifier },
      });
    }
  }

  const segments = identifier.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    throw new ValidationError('PATH_TRAVERSAL', `Unsafe content identifier path: "${identifier}"`, {
      ...location,
      field: location.field ?? 'archivedPath',
      details: { reason: 'dot or empty path segment', value: identifier },
    });
  }
  return segments;
}

/** Check that `candidate` stays within `root` when resolved as a filesystem path. */
export function isPathWithinRoot(root: string, candidate: string): boolean {
  const normalizedRoot = root.replace(/\\/g, '/').replace(/\/+$/, '');
  const normalizedCandidate = candidate.replace(/\\/g, '/');
  return (
    normalizedCandidate === normalizedRoot
    || normalizedCandidate.startsWith(`${normalizedRoot}/`)
  );
}

/** Assert that a relative archive path resolves inside `archiveRoot`. */
export function assertArchivePathWithinRoot(
  archiveRoot: string,
  archivedPath: string,
  location: ErrorLocation = {},
): string[] {
  const segments = validateIdentifierPath(archivedPath, location);
  const rootSegments = validateIdentifierPath(archiveRoot, { ...location, field: 'archiveRoot' });
  if (!isPathWithinRoot(rootSegments.join('/'), segments.join('/'))) {
    throw new ValidationError('PATH_TRAVERSAL', `Archive path "${archivedPath}" escapes root "${archiveRoot}"`, {
      ...location,
      field: location.field ?? 'archivedPath',
    });
  }
  return segments;
}
