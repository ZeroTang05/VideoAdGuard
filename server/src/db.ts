/** LMDB 缓存：直接用视频键查找 JSON 字符串，与 Worker 共用记录格式。 */

import { open, type RootDatabase } from 'lmdb';
import { join } from 'node:path';

const DB_PATH = process.env.DB_PATH || join(process.cwd(), 'data', 'cache.lmdb');

// AI 文案评分的键前缀，与 Worker 保持一致
export const AI_SCRIPT_KV_PREFIX = 'ai:';
const AI_COMMENT_SHARED_PREFIX = 'comment-ai-reviewed:';
const AI_COMMENT_VERDICT_PREFIX = 'comment-ai-verdict:';
const API_NONCE_PREFIX = 'api-nonce:';

let db: RootDatabase<string, string> | undefined;

/** 运行时和迁移脚本按相同的目录结构和编码打开 LMDB。 */
export function openCacheDb(path: string): RootDatabase<string, string> {
  return open<string, string>({ path, noSubdir: false, encoding: 'string' });
}

/** 启动时打开数据库，同一进程复用一个连接。 */
export function initDb(dbPath = DB_PATH): RootDatabase<string, string> {
  return db ??= openCacheDb(dbPath);
}

function getDb(): RootDatabase<string, string> {
  if (!db) throw new Error('缓存数据库尚未初始化');
  return db;
}

export function kvGet(key: string): string | null {
  return getDb().get(key) ?? null;
}

export function kvPut(key: string, value: string): void {
  getDb().putSync(key, value);
}

/** 授权一个安装。并行验证同一安装时，只接受首次通过的公钥。 */
export function approveApiInstallation(id: string, publicKey: string): boolean {
  const store = getDb();
  return store.transactionSync(() => {
    const key = 'api-install:' + id;
    if (store.get(key) !== undefined) return false;
    store.putSync(key, publicKey);
    return true;
  });
}

/** 签名验过后原子消费随机数，重启或并行请求也只能使用一次。 */
export function consumeApiNonce(id: string, timestamp: number, nonce: string, now: number): boolean {
  const store = getDb();
  return store.transactionSync(() => {
    const prefix = API_NONCE_PREFIX + String(timestamp).padStart(13, '0');
    const key = `${prefix}:${id}:${nonce}`;
    if (store.get(key) !== undefined) return false;
    // 每次只清理一批已经永远无法通过时间窗检查的签名。
    const cutoff = API_NONCE_PREFIX + String(now - 60_000).padStart(13, '0');
    const expired = Array.from(store.getKeys({ start: API_NONCE_PREFIX, end: cutoff, limit: 64 }));
    for (const old of expired) {
      store.removeSync(old);
    }
    store.putSync(key, '1');
    return true;
  });
}

/** 保存新增举报的复核判定，通过时在同一事务内发布作者。 */
export function saveCommentVerdict(key: string, uid: string, approved: boolean): void {
  const store = getDb();
  store.transactionSync(() => {
    store.putSync(AI_COMMENT_VERDICT_PREFIX + key, approved ? '1' : '0');
    if (approved) store.putSync(AI_COMMENT_SHARED_PREFIX + uid, '1');
  });
}

export function readCommentVerdict(key: string): boolean | undefined {
  const value = kvGet(AI_COMMENT_VERDICT_PREFIX + key);
  return value === null ? undefined : value === '1';
}

/** 读取已发布的共享作者，包括导入的旧名单和新复核通过的记录。 */
export function listSharedAiCommentUids(): string[] {
  const keys = getDb().getKeys({ start: AI_COMMENT_SHARED_PREFIX, end: 'comment-ai-reviewed;' });
  return Array.from(keys, key => key.slice(AI_COMMENT_SHARED_PREFIX.length));
}

/** 测试用：关闭连接。 */
export async function closeDb(): Promise<void> {
  await db?.close();
  db = undefined;
}
