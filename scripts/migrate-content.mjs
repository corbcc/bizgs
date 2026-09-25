#!/usr/bin/env node
/**
 * CLI entry point for the lossless 2026 article archive migration.
 *
 * Usage:
 *   node scripts/migrate-content.mjs [--root <dir>] [--year 2026] [--dry-run] [--force]
 */
import { resolve } from 'node:path';
import { migrateContent } from '../src/migrate.ts';

