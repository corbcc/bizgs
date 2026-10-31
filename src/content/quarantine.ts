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
