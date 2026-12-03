/** 将旧版已发布的评论作者一次性导入新版共享名单。 */
import type { RootDatabase } from 'lmdb';
import { openCacheDb } from './db';

const LEGACY_PREFIX = 'comment-ai-shared:';
const SHARED_PREFIX = 'comment-ai-reviewed:';

/** 同一事务内导入旧名单，重复执行时保留已发布记录及其来源。 */
export function importLegacySharedAuthors(database: RootDatabase<string, string>): number {
  return database.transactionSync(() => {
    let imported = 0;
    for (const key of database.getKeys({ start: LEGACY_PREFIX, end: 'comment-ai-shared;' })) {
      const uid = key.slice(LEGACY_PREFIX.length);
      if (!/^[1-9]\d{0,19}$/.test(uid)) throw new Error(`旧共享名单包含无效 UID：${uid}`);
      const target = SHARED_PREFIX + uid;
      if (database.get(target) !== undefined) continue;
      database.putSync(target, 'legacy');
      imported += 1;
    }
    return imported;
  });
}

async function main(): Promise<void> {
  const [path] = process.argv.slice(2);
  if (!path) throw new Error('用法：node dist/migrate-comment-blocklist.js <LMDB 目录路径>');
  const database = openCacheDb(path);
  try {
    console.log(`已导入 ${importLegacySharedAuthors(database)} 名旧版共享作者`);
  } finally {
    await database.close();
  }
}

if (require.main === module) void main();
