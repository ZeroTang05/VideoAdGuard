/** 使用真实 LMDB 验证旧共享名单导入、重复执行和事务回滚。 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RootDatabase } from 'lmdb';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openCacheDb } from './db';
import { importLegacySharedAuthors } from './migrate-comment-blocklist';

let directory: string;
let database: RootDatabase<string, string>;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'vag-comment-migration-'));
  database = openCacheDb(join(directory, 'cache.lmdb'));
});

afterEach(async () => {
  await database.close();
  rmSync(directory, { recursive: true, force: true });
});

it('导入旧版已发布作者，并保留原始记录和其他数据', () => {
  database.putSync('comment-ai-shared:123', '1');
  database.putSync('comment-ai-shared:456', '1');
  database.putSync('comment-ai-report:789', '2');
  database.putSync('BV1xx411c7mD', '{"exist":true}');

  expect(importLegacySharedAuthors(database)).toBe(2);
  expect(database.get('comment-ai-reviewed:123')).toBe('legacy');
  expect(database.get('comment-ai-reviewed:456')).toBe('legacy');
  expect(database.get('comment-ai-reviewed:789')).toBeUndefined();
  expect(database.get('comment-ai-shared:123')).toBe('1');
  expect(database.get('comment-ai-report:789')).toBe('2');
  expect(database.get('BV1xx411c7mD')).toBe('{"exist":true}');
});

it('重复执行不会重复导入，也不会覆盖已有复核记录', () => {
  database.putSync('comment-ai-shared:123', '1');
  database.putSync('comment-ai-shared:456', '1');
  database.putSync('comment-ai-reviewed:123', '1');

  expect(importLegacySharedAuthors(database)).toBe(1);
  expect(importLegacySharedAuthors(database)).toBe(0);
  expect(database.get('comment-ai-reviewed:123')).toBe('1');
  expect(database.get('comment-ai-reviewed:456')).toBe('legacy');
});

it('旧名单包含非法 UID 时回滚整批导入', () => {
  database.putSync('comment-ai-shared:123', '1');
  database.putSync('comment-ai-shared:broken', '1');

  expect(() => importLegacySharedAuthors(database)).toThrow('旧共享名单包含无效 UID');
  expect(database.get('comment-ai-reviewed:123')).toBeUndefined();
  expect(database.get('comment-ai-shared:123')).toBe('1');
});
