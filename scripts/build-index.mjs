#!/usr/bin/env node
/**
 * CLI entry point for deterministic, hash-cached index generation and queries.
 *
 * Usage:
 *   node scripts/build-index.mjs [--root <dir>] [--clean] [--dry-run] [--audit]
 *   node scripts/build-index.mjs [--root <dir>] --query [--q <text>] [--source <name>]
 *     [--column <name>] [--year <YYYY>] [--date <YYYY-MM-DD>] [--slug <slug>]
 *     [--sha256 <hash>] [--limit <n>] [--offset <n>] [--sort-by <field>] [--sort-order <asc|desc>]
 */
import { resolve } from 'node:path';
import { buildIndex, loadIndex, queryIndex, INDEX_FILTER_FIELDS } from '../src/indexer/index.ts';

const SORT_FIELDS = new Set(['slug', 'date', 'title', 'source', 'column', 'size']);

