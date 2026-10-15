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

test('migrateContent losslessly moves 2026 files and writes manifest', async (t) => {
  const { dir, files } = await makeFixture();
  t.after(() => rm(dir, { recursive: true, force: true }));

  const result = await migrateContent({ rootDir: dir, year: '2026' });
  assert.equal(result.migrated, 2);
  assert.equal(result.skipped, 1);
  assert.equal(result.manifest.total, 2);

  const archived = await readdir(join(dir, 'content', 'archive', '2026'));
  assert.deepEqual(archived.sort(), Object.keys(files).filter((n) => n.startsWith('2026')).sort());
  for (const name of result.removed) {
    const bytes = await readFile(join(dir, 'content', 'archive', '2026', name));
    assert.equal(bytes.toString('utf8'), files[name]);
    assert.equal(await readFile(join(dir, name)).catch(() => null), null);
  }
  assert.equal((await readFile(join(dir, '一分钟了解：非2026文章-来源C.md'), 'utf8')), files['一分钟了解：非2026文章-来源C.md']);

  const manifest = JSON.parse(await readFile(join(dir, MANIFEST_PATH), 'utf8'));
  assert.equal(manifest.total, 2);
  assert.equal(manifest.articles[0].sha256, sha256Hex(files[manifest.articles[0].originalName]));
  assert.ok(manifest.articles.every((a) => a.title && a.source && /^\d{4}-\d{2}-\d{2}$/.test(a.date)));
});

test('migrateContent is idempotent on re-run and dry-run does not mutate files', async (t) => {
  const { dir } = await makeFixture();
  t.after(() => rm(dir, { recursive: true, force: true }));

  const dry = await migrateContent({ rootDir: dir, year: '2026', dryRun: true });
  assert.equal(dry.manifest.total, 2);
  assert.equal(dry.migrated, 0);
  assert.ok((await readdir(dir)).some((n) => n.startsWith('2026')));
  assert.equal(await readFile(join(dir, MANIFEST_PATH)).catch(() => null), null);

  await migrateContent({ rootDir: dir, year: '2026' });
  const second = await migrateContent({ rootDir: dir, year: '2026' });
  assert.equal(second.migrated, 0);
  assert.equal(second.manifest.total, 2);
  assert.equal(second.skipped, 1);
});

test('migrateContent refuses to clobber differing archived content unless force is set', async (t) => {
  const { dir } = await makeFixture();
  t.after(() => rm(dir, { recursive: true, force: true }));

  const name = '2026栏目甲：标题一-来源A.md';
  await migrateContent({ rootDir: dir, year: '2026', force: true });
  // Restore a root article with new bytes to simulate a conflict.
  await writeFile(join(dir, name), '更新时间:2026-10-01 00:00\n修改后内容\n', 'utf8');
  await writeFile(join(dir, 'content', 'archive', '2026', '2026栏目乙：标题二-来源B.md'),
    await readFile(join(dir, 'content', 'archive', '2026', '2026栏目乙：标题二-来源B.md')));

  await assert.rejects(() => migrateContent({ rootDir: dir, year: '2026' }), DestinationConflictError);
  const conflictResult = await migrateContent({ rootDir: dir, year: '2026', force: true });
  assert.equal(conflictResult.migrated, 1);
});

test('inspectYearArticles validates year and reports skipped files', async (t) => {
  const { dir } = await makeFixture();
  t.after(() => rm(dir, { recursive: true, force: true }));
  await assert.rejects(() => inspectYearArticles(dir, '26'), ContentArchiveError);
  const info = await inspectYearArticles(dir, '2026');
  assert.equal(info.articles.length, 2);
  assert.equal(info.skipped, 1);
});

test('migrateContent handles an empty directory gracefully', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bizgs-empty-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const result = await migrateContent({ rootDir: dir, year: '2026' });
  assert.equal(result.migrated, 0);
  assert.equal(result.manifest.total, 0);
  assert.ok(Array.isArray(result.manifest.articles));
});
