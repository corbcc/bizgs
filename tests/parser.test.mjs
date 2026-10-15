import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArticleName,
  extractDate,
  buildArticleMetadata,
  normalizeFileName,
  sha256Hex,
} from '../src/parser.ts';
import { InvalidArticleNameError, MissingDateError } from '../src/errors.ts';

test('parseArticleName handles the standard 栏目：标题-来源.md layout', () => {
  assert.deepEqual(
    parseArticleName('2026百度加速：极速赛车官方开奖现场-搜狐漫评.md'),
    { column: '2026百度加速', title: '极速赛车官方开奖现场', source: '搜狐漫评' },
  );
});

test('parseArticleName uses the last dash when the title contains dashes', () => {
  assert.deepEqual(parseArticleName('2026第一发布：A-B-C-得物问答.md'), {
    column: '2026第一发布',
    title: 'A-B-C',
    source: '得物问答',
  });
});

test('parseArticleName rejects malformed names', () => {
  for (const name of ['notes.txt', '无分隔符.md', '：标题-来源.md', '栏目：-来源.md', '栏目：标题-.md']) {
    assert.throws(() => parseArticleName(name), InvalidArticleNameError, name);
  }
});

test('extractDate prefers 更新时间 over fallback sources', () => {
  assert.equal(extractDate('正文\n更新时间:2026-09-24 19:09\n', '2026栏目：标题-来源.md'), '2026-09-24');
  assert.equal(extractDate('---\ndate: 2025-11-02\n---\n', '2026栏目：标题-来源.md'), '2025-11-02');
  assert.equal(extractDate('无日期', '2026栏目：标题-来源.md'), '2026-01-01');
});

test('extractDate rejects invalid calendar dates and missing dates', () => {
  assert.throws(() => extractDate('更新时间:2026-02-30 10:00', '2026栏目：标题-来源.md'), MissingDateError);
  assert.throws(() => extractDate('内容无日期', '栏目：标题-来源.md'), MissingDateError);
});

test('buildArticleMetadata records exact sha256 and lossless archive path', () => {
  const bytes = Buffer.from('更新时间:2026-09-24 19:09\n内容', 'utf8');
  const meta = buildArticleMetadata('2026百科：标题-来源.md', bytes, '2026');
  assert.equal(meta.originalName, '2026百科：标题-来源.md');
  assert.equal(meta.archivedPath, 'content/archive/2026/2026百科：标题-来源.md');
  assert.equal(meta.title, '标题');
  assert.equal(meta.source, '来源');
  assert.equal(meta.date, '2026-09-24');
  assert.equal(meta.sha256, sha256Hex(bytes));
  assert.equal(meta.size, bytes.length);
});

test('normalizeFileName maps fullwidth digits to ASCII', () => {
  assert.equal(normalizeFileName('2026ＦＵＬＬ.md'), '2026ＦＵＬＬ.md');
  assert.equal(normalizeFileName('２０２６文章.md'), '2026文章.md');
  assert.equal(normalizeFileName('𝟽𝟽𝗛𝙵.md'), '77𝗛𝙵.md');
});
