/**
 * Quarantine store for invalid article records.
 *
 * Files that fail validation are moved (not deleted or rewritten) into
 * `content/quarantine/<year>/` alongside a sidecar JSON report describing the
 * exact issues and the original path, so operators can diagnose and restore
 * them losslessly.
 */

import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { ERROR_CODES, ValidationError } from '../core/errors.ts';
import type { ValidationIssue } from '../core/errors.ts';

export const DEFAULT_QUARANTINE_ROOT = 'content/quarantine';
export const QUARANTINE_REPORT_NAME = 'quarantine-report.json';

/** A single quarantined file entry recorded in the sidecar report. */
export interface QuarantineEntry {
  /** Original repository-relative path before quarantine. */
  originalPath: string;
  /** Original file name (including extension). */
  originalName: string;
  /** Repository-relative path inside the quarantine store. */
  quarantinedPath: string;
  /** Structured diagnostics that caused isolation. */
  issues: ValidationIssue[];
  /** ISO-8601 timestamp of isolation. */
  quarantinedAt: string;
}

/** Top-level content of `content/quarantine/<year>/quarantine-report.json`. */
export interface QuarantineReport {
  schemaVersion: 1;
  year: string;
  generatedAt: string;
  entries: QuarantineEntry[];
}

/** Options for isolating a single invalid file. */
export interface QuarantineOptions {
  /** Absolute repository root. */
  rootDir: string;
  /** Year bucket (default: `unknown`). */
  year?: string;
  /** Quarantine root relative to `rootDir` (default: `content/quarantine`). */
  quarantineRoot?: string;
  /** ISO timestamp override for deterministic tests. */
  now?: Date;
}

/** Validate a repository-relative path stays inside `rootDir`. */
function safeResolve(rootDir: string, relativePath: string): string {
  const root = resolve(rootDir);
  const target = resolve(root, relativePath);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new ValidationError(
      ERROR_CODES.PATH_TRAVERSAL,
      `Quarantine path "${relativePath}" escapes repository root`,
      { field: 'quarantinedPath', details: { value: relativePath } },
    );
  }
  return target;
}

/** Return the POSIX-style relative path for a file under `rootDir`. */
function relativeTo(rootDir: string, absolutePath: string): string {
  return resolve(absolutePath).slice(resolve(rootDir).length + 1).split(sep).join('/');
}

/** Build a collision-free quarantine destination name for an original file. */
function quarantineFileName(originalName: string, used: ReadonlySet<string>): string {
  const base = basename(originalName);
  if (!used.has(base)) return base;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  let suffix = 2;
  while (used.has(`${stem}-${suffix}${ext}`)) suffix += 1;
  return `${stem}-${suffix}${ext}`;
}

/** Load an existing quarantine report, tolerating missing or malformed files. */
