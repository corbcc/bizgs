import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateContent, inspectYearArticles, MANIFEST_PATH } from '../src/migrate.ts';
import { sha256Hex } from '../src/parser.ts';
import { ContentArchiveError, DestinationConflictError } from '../src/errors.ts';

async function makeFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'bizgs-migrate-'));
  const files = {
    '2026栏目甲：标题一-来源A.md': '更新时间:2026-09-24 19:09\n内容甲\n',
    '2026栏目乙：标题二-来源B.md': '更新时间:2026-08-01 10:00\n内容乙\n',
    '一分钟了解：非2026文章-来源C.md': '更新时间:2025-01-01 00:00\n内容丙\n',
  };
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(dir, name), content, 'utf8');
  }
  return { dir, files };
}
