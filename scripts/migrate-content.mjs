#!/usr/bin/env node
/**
 * CLI entry point for the lossless 2026 article archive migration.
 *
 * Usage:
 *   node scripts/migrate-content.mjs [--root <dir>] [--year 2026] [--dry-run] [--force]
 */
import { resolve } from 'node:path';
import { migrateContent } from '../src/migrate.ts';

function parseArgs(argv) {
  const options = { rootDir: process.cwd(), year: '2026', dryRun: false, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--root' || arg === '--year') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) {
        throw new Error(`Missing value for ${arg}`);
      }
      if (arg === '--root') options.rootDir = resolve(value);
      else options.year = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

try {
  const options = parseArgs(process.argv.slice(2));
  const result = await migrateContent({ ...options, log: console.log });
  console.log(`Manifest records: ${result.manifest.total}`);
  if (options.dryRun) process.exitCode = 0;
} catch (error) {
  console.error(`Migration failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
