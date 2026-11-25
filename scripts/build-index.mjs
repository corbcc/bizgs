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

function parseArgs(argv) {
  const options = {
    rootDir: process.cwd(),
    clean: false,
    dryRun: false,
    audit: false,
    query: false,
    filters: {},
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--clean') options.clean = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--audit') options.audit = true;
    else if (arg === '--query') options.query = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--')) {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      const key = arg.slice(2);
      if (key === 'root') options.rootDir = resolve(value);
      else if (key === 'q') options.filters.q = value;
      else if (INDEX_FILTER_FIELDS.includes(key)) options.filters[key] = value;
      else if (key === 'limit' || key === 'offset') {
        const n = Number(value);
        if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Invalid ${arg} value: ${value}`);
        options.filters[key] = n;
      } else if (key === 'sort-by') {
        if (!SORT_FIELDS.has(value)) throw new Error(`Invalid --sort-by value: ${value}`);
        options.filters.sortBy = value;
      } else if (key === 'sort-order') {
        if (value !== 'asc' && value !== 'desc') throw new Error(`Invalid --sort-order value: ${value}`);
        options.filters.sortOrder = value;
      } else throw new Error(`Unknown option: ${arg}`);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function printHelp() {
  console.log(`Deterministic index builder

Usage:
  node scripts/build-index.mjs [--root <dir>] [--clean] [--dry-run] [--audit]
  node scripts/build-index.mjs [--root <dir>] --query [--q <text>] [--year <YYYY>]
    [--source <name>] [--column <name>] [--date <YYYY-MM-DD>] [--slug <slug>]
    [--sha256 <hash>] [--limit <n>] [--offset <n>] [--sort-by <field>] [--sort-order <asc|desc>]

Options:
  --root <dir>       Repository root (default: current working directory)
  --clean            Ignore existing cache and rebuild every entry
  --dry-run          Compute the index without writing cache or index files
  --audit            Verify on-disk index integrity against source hashes
  --query            Query the on-disk index instead of rebuilding it
  --help, -h         Show this help text
`);
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
  } else if (options.query) {
    const index = await loadIndex(options.rootDir);
    if (!index) throw new Error(`Index not found; run "node scripts/build-index.mjs" first`);
    const result = queryIndex(index, options.filters);
    console.log(JSON.stringify({ total: result.total, articles: result.articles }, null, 2));
  } else if (options.audit) {
    const result = await buildIndex({ ...options, dryRun: true });
    const onDisk = await loadIndex(options.rootDir);
    const ok = Boolean(onDisk)
      && onDisk.sourceDigest === result.sourceDigest
      && onDisk.indexHash === result.indexHash;
    console.log(JSON.stringify({
      ok,
      sourceDigest: result.sourceDigest,
      indexHash: result.indexHash,
      expectedRebuilt: result.rebuilt,
      expectedEvicted: result.evicted,
      onDiskHash: onDisk?.indexHash ?? null,
    }, null, 2));
    if (!ok) process.exitCode = 1;
  } else {
    const result = await buildIndex({ ...options, log: console.log });
    if (result.warnings.length > 0) {
      for (const warning of result.warnings) console.warn(`[cache] ${warning}`);
    }
    console.log(`Index hash: ${result.indexHash}`);
    console.log(`Source digest: ${result.sourceDigest}`);
  }
} catch (error) {
  console.error(`Index build failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
