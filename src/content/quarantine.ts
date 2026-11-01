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
export async function loadQuarantineReport(reportPath: string): Promise<QuarantineReport> {
  const raw = await readFile(reportPath, 'utf8').catch(() => null);
  if (!raw) return { schemaVersion: 1, year: 'unknown', generatedAt: new Date().toISOString(), entries: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError(
      ERROR_CODES.QUARANTINE_RESTORE_FAILED,
      `Cannot parse quarantine report "${reportPath}"`,
      { file: reportPath, field: 'quarantineReport' },
    );
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as QuarantineReport).entries)) {
    throw new ValidationError(
      ERROR_CODES.QUARANTINE_RESTORE_FAILED,
      `Invalid quarantine report structure in "${reportPath}"`,
      { file: reportPath, field: 'quarantineReport' },
    );
  }
  return parsed as QuarantineReport;
}

/** Move an invalid file into the quarantine directory and record its diagnostics. */
export async function quarantineArticle(
  originalPath: string,
  issues: readonly ValidationIssue[],
  options: QuarantineOptions,
): Promise<QuarantineEntry> {
  const { rootDir, year = 'unknown', quarantineRoot = DEFAULT_QUARANTINE_ROOT, now = new Date() } = options;
  const root = resolve(rootDir);
  const sourceAbs = safeResolve(root, originalPath);
  const bucketRel = `${quarantineRoot}/${year}`;
  const bucketAbs = safeResolve(root, bucketRel);
  const reportPath = join(bucketAbs, QUARANTINE_REPORT_NAME);

  const existing = await loadQuarantineReport(reportPath);
  const used = new Set(existing.entries.map((entry) => basename(entry.quarantinedPath)));
  const destName = quarantineFileName(basename(sourceAbs), used);
  const destRel = `${bucketRel}/${destName}`;
  const destAbs = join(bucketAbs, destName);

  try {
    await mkdir(bucketAbs, { recursive: true });
    await rename(sourceAbs, destAbs);
  } catch (cause) {
    throw new ValidationError(
      ERROR_CODES.QUARANTINE_WRITE_FAILED,
      `Cannot quarantine "${originalPath}" into "${destRel}"`,
      { file: originalPath, field: 'quarantinedPath', cause },
    );
  }

  const entry: QuarantineEntry = {
    originalPath: relativeTo(root, sourceAbs),
    originalName: basename(sourceAbs),
    quarantinedPath: destRel,
    issues: issues.map((issue) => ({ ...issue })),
    quarantinedAt: now.toISOString(),
  };
  existing.year = year;
  existing.generatedAt = entry.quarantinedAt;
  existing.entries.push(entry);

  try {
    await writeFile(reportPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf8');
  } catch (cause) {
    throw new ValidationError(
      ERROR_CODES.QUARANTINE_WRITE_FAILED,
      `Cannot update quarantine report "${QUARANTINE_REPORT_NAME}"`,
      { file: reportPath, field: 'quarantineReport', cause },
    );
  }
  return entry;
}

/** List all quarantine entries for a given year bucket. */
export async function listQuarantinedArticles(
  options: Omit<QuarantineOptions, 'now'>,
): Promise<QuarantineEntry[]> {
  const { rootDir, year = 'unknown', quarantineRoot = DEFAULT_QUARANTINE_ROOT } = options;
  const reportPath = safeResolve(resolve(rootDir), `${quarantineRoot}/${year}/${QUARANTINE_REPORT_NAME}`);
  const report = await loadQuarantineReport(reportPath);
  return report.entries;
}

/**
 * Restore a quarantined file to its original location (lossless byte copy)
 * and remove its entry from the sidecar report.
 */
export async function restoreQuarantinedArticle(
  originalName: string,
  options: Omit<QuarantineOptions, 'now'>,
): Promise<string> {
  const { rootDir, year = 'unknown', quarantineRoot = DEFAULT_QUARANTINE_ROOT } = options;
  const root = resolve(rootDir);
  const reportPath = safeResolve(root, `${quarantineRoot}/${year}/${QUARANTINE_REPORT_NAME}`);
  const report = await loadQuarantineReport(reportPath);
  const index = report.entries.findIndex((entry) => entry.originalName === originalName
    || entry.quarantinedPath.endsWith(`/${originalName}`));
  if (index < 0) {
    throw new ValidationError(
      ERROR_CODES.QUARANTINE_RESTORE_FAILED,
      `No quarantined entry found for "${originalName}"`,
      { file: originalName, field: 'originalName' },
    );
  }
  const entry = report.entries[index];
  const sourceAbs = safeResolve(root, entry.quarantinedPath);
  const destAbs = safeResolve(root, entry.originalPath);
  try {
    const bytes = await readFile(sourceAbs);
    await mkdir(resolve(destAbs, '..'), { recursive: true });
    await writeFile(destAbs, bytes);
    await rm(sourceAbs, { force: true });
  } catch (cause) {
    throw new ValidationError(
      ERROR_CODES.QUARANTINE_RESTORE_FAILED,
      `Cannot restore "${originalName}" to "${entry.originalPath}"`,
      { file: entry.quarantinedPath, field: 'originalPath', cause },
    );
  }
  report.entries.splice(index, 1);
  report.generatedAt = new Date().toISOString();
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return entry.originalPath;
}

/** List year buckets that contain a valid quarantine report. */
export async function listQuarantineYears(rootDir: string, quarantineRoot = DEFAULT_QUARANTINE_ROOT): Promise<string[]> {
  const bucketRoot = safeResolve(resolve(rootDir), quarantineRoot);
  const entries = await readdir(bucketRoot, { withFileTypes: true }).catch(() => []);
  const years: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const reportPath = join(bucketRoot, entry.name, QUARANTINE_REPORT_NAME);
    if (await readFile(reportPath, 'utf8').then(() => true, () => false)) years.push(entry.name);
  }
  return years.sort();
}
