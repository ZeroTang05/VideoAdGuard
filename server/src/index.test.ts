/** 使用真实 LMDB、HTTP 路由和 P-256 签名检查共享 API。 */
import { createHash, generateKeyPairSync, randomUUID, sign, webcrypto, type KeyObject } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import http from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app, initDb } from './index';
import { RATE_LIMITS } from './rateLimit';
import { closeDb, kvPut, saveCommentVerdict } from './db';
import { importLegacySharedAuthors } from './migrate-comment-blocklist';

// 测试执行远快于真实用户，放开限流避免测试互相撞 429
for (const limit of Object.values(RATE_LIMITS)) {
  limit.windowMs = 10;
  limit.max = 10_000;
}

let appWithDb: express.Express;
const testDir = mkdtempSync(join(tmpdir(), 'vag-server-test-'));
let install: string;
let keys: { publicKey: KeyObject; privateKey: KeyObject };

beforeAll(() => {
  initDb(join(testDir, 'cache.lmdb'));
  appWithDb = app;
});

beforeEach(() => {
  install = randomUUID();
  keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  kvPut(`api-install:${install}`, keys.publicKey.export({ type: 'spki', format: 'pem' }).toString());
});

afterAll(async () => {
  await closeDb();
  rmSync(testDir, { recursive: true, force: true });
});

function signedHeaders(method: string, path: string, body = '', time = Date.now()) {
  const timestamp = String(time);
  const nonce = randomUUID();
  const digest = createHash('sha256').update(body).digest('hex');
  const payload = JSON.stringify(['vag-v1', install, timestamp, nonce, method, path, digest]);
  const signature = sign('sha256', Buffer.from(payload), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
  return {
    'Content-Type': 'application/json', 'X-VAG-Install': install, 'X-VAG-Nonce': nonce,
    'X-VAG-Time': timestamp, 'X-VAG-Signature': signature.toString('base64url'),
  };
}

function request(server: express.Express) {
  const client = http(server);
  return {
    get: (path: string) => client.get(path).set(signedHeaders('GET', path)),
    post: (path: string) => ({
      send: (data: object) => {
        const body = JSON.stringify(data);
        return client.post(path).set(signedHeaders('POST', path, body)).send(body);
      },
    }),
  };
}

const adBody = {
  bvid: 'BV1xx411c7mD',
  exist: true,
  goodName: ['商品甲'],
  adTimeRanges: [[10, 30]],
  model: 'deepseek-chat',
  provider: 'openai',
  detectedAt: Date.now(),
  isDetectionConfident: true,
  accuracy: 'accurate',
  source: 'ai',
  clientVersion: '1.4.3',
};

describe('自建缓存服务 API', () => {
  it('健康检查返回服务信息', async () => {
    const res = await request(appWithDb).get('/');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('使用 Web Crypto 安装身份自动注册，并通过网关签名校验', async () => {
    const id = randomUUID();
    const generated = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const { x, y } = await webcrypto.subtle.exportKey('jwk', generated.publicKey);
    const timestamp = String(Date.now());
    const nonce = randomUUID();
    const encoder = new TextEncoder();
    const proof = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, generated.privateKey,
      encoder.encode(JSON.stringify(['vag-register-v1', id, x, y, timestamp, nonce])));
    const registration = { id, x, y, timestamp, nonce, signature: Buffer.from(proof).toString('base64url') };
    const registered = await http(appWithDb).post('/auth/register').set('X-VAG-Client', '1').send(registration);
    expect(registered.status).toBe(200);
    expect(registered.body.success).toBe(true);
    expect((await http(appWithDb).post('/auth/register').set('X-VAG-Client', '1').send(registration)).status).toBe(409);

    const requestTime = String(Date.now());
    const requestNonce = randomUUID();
    const path = '/api/session';
    const digest = createHash('sha256').update('').digest('hex');
    const signature = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, generated.privateKey,
      encoder.encode(JSON.stringify(['vag-v1', id, requestTime, requestNonce, 'GET', path, digest])));
    const response = await http(appWithDb).get(path).set({
      'X-VAG-Install': id, 'X-VAG-Time': requestTime, 'X-VAG-Nonce': requestNonce,
      'X-VAG-Signature': Buffer.from(signature).toString('base64url'),
    });
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
  });

  it('注册拒绝网页来源和无效的密钥持有证明', async () => {
    expect((await http(appWithDb).post('/auth/register').set('X-VAG-Client', '1')
      .set('Origin', 'https://www.bilibili.com').send({})).status).toBe(403);
    const { x, y } = keys.publicKey.export({ format: 'jwk' });
    const registration = {
      id: randomUUID(), x, y, timestamp: String(Date.now()), nonce: randomUUID(),
      signature: Buffer.alloc(64).toString('base64url'),
    };
    expect((await http(appWithDb).post('/auth/register').set('X-VAG-Client', '1').send(registration)).status).toBe(401);
  });

  it('未配置内部令牌时仍可读取真实 Worker 历史缓存', async () => {
    const response = await request(appWithDb).get(`/api/archive/cache/${adBody.bvid}?parts=1`);
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    if (response.body.exists) expect(response.body.data.bvid).toBe(adBody.bvid);
  }, 15_000);

  it('归档批量查询读取真实 Worker，并拒绝评论和写入代理', async () => {
    const response = await request(appWithDb).post('/api/archive/batch').send({ bvids: [adBody.bvid] });
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toHaveProperty(adBody.bvid);
    expect((await request(appWithDb).get('/api/archive/ai-comment-blocklist')).status).toBe(404);
    expect((await request(appWithDb).post('/api/archive/cache').send(adBody)).status).toBe(404);
  }, 15_000);

  it('共享名单包含导入的旧作者和新复核作者，新增举报须提交完整评论', async () => {
    const path = '/api/ai-comment-blocklist';
    const uid = '3546999999999999';
    kvPut('comment-ai-shared:456', '1');
    kvPut('comment-ai-report:789', '2');
    saveCommentVerdict('approved', uid, true);
    saveCommentVerdict('uncertain', '100', false);
    expect(importLegacySharedAuthors(initDb())).toBe(1);
    expect((await request(appWithDb).post(path).send({ uid })).status).toBe(400);
    expect((await request(appWithDb).get(path)).body.data.uids).toEqual([uid, '456']);
  });

  it('拒绝无签名、网页跨域、过期签名和已篡改的请求', async () => {
    const path = '/api/cache';
    const body = JSON.stringify(adBody);
    expect((await http(appWithDb).get(`${path}/${adBody.bvid}`)).status).toBe(401);
    expect((await http(appWithDb).post(path).send(adBody)).status).toBe(401);
    const foreign = await http(appWithDb).post(path).set(signedHeaders('POST', path, body))
      .set('Origin', 'https://other.example').send(body);
    expect(foreign.status).toBe(403);
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    expect((await http(appWithDb).post(path).set(signedHeaders('POST', path, body, Date.now() - 61_000)).send(body)).status).toBe(401);
    expect((await http(appWithDb).post(path).set(signedHeaders('POST', path, body)).send('{"exist":false}')).status).toBe(401);
    expect((await http(appWithDb).get('/api/session').set(signedHeaders('GET', '/api/session?x=1'))).status).toBe(401);
  });

  it('允许扩展来源，且同一个签名并发抵达时只处理一次', async () => {
    const path = '/api/cache';
    const body = JSON.stringify({ ...adBody, bvid: 'BV1rs411c7mD' });
    const headers = { ...signedHeaders('POST', path, body), Origin: 'chrome-extension://nmkkpflniidbbodhjhjaijadbccidbgi' };
    const results = await Promise.all([1, 2].map(() => http(appWithDb).post(path).set(headers).send(body)));
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
  });

  it('有效签名仍受每个安装的写入限额约束', async () => {
    for (let index = 0; index < 16; index += 1) {
      expect((await request(appWithDb).post('/api/cache').send({})).status).toBe(400);
    }
    expect((await request(appWithDb).post('/api/cache').send({})).status).toBe(429);
    expect((await request(appWithDb).get('/api/session')).status).toBe(200);
  });

  it('读取签名在数据库重开后仍然只能使用一次', async () => {
    const path = '/api/session';
    const headers = signedHeaders('GET', path);
    expect((await http(appWithDb).get(path).set(headers)).status).toBe(200);
    await closeDb();
    initDb(join(testDir, 'cache.lmdb'));
    expect((await http(appWithDb).get(path).set(headers)).status).toBe(409);
  });

  it('POST /api/cache 保存后 GET 可查回', async () => {
    const save = await request(appWithDb).post('/api/cache').send(adBody);
    expect(save.body.success).toBe(true);

    const query = await request(appWithDb).get(`/api/cache/${adBody.bvid}`);
    expect(query.body.exists).toBe(true);
    expect(query.body.data.goodName).toEqual(['商品甲']);
  });

  it('GET /api/cache 不返回 inaccurate 记录', async () => {
    await request(appWithDb).post('/api/cache').send({ ...adBody, bvid: 'BV1yy411c7mD', accuracy: 'inaccurate' });
    const query = await request(appWithDb).get('/api/cache/BV1yy411c7mD');
    expect(query.body.exists).toBe(false);
    expect(query.body.data).toBeNull();
  });

  it('POST /api/cache 无记录时创建，有记录时按验证结果覆盖', async () => {
    await request(appWithDb).post('/api/cache').send({
      ...adBody, bvid: 'BV1zz411c7mD', detectedAt: 111,
    });
    // 第二次保存缺 model 等字段：验证默认值覆盖旧值，服务端管理的 version 保留
    await request(appWithDb).post('/api/cache').send({
      bvid: 'BV1zz411c7mD', exist: false, goodName: [], adTimeRanges: [[5, 8]], detectedAt: 222,
    });
    const query = await request(appWithDb).get('/api/cache/BV1zz411c7mD');
    expect(query.body.data.detectedAt).toBe(222);
    expect(query.body.data.model).toBe('unknown'); // 缺失字段按验证默认值覆盖
    expect(query.body.data.version).toBe(1); // 服务端写入的字段不被客户端数据冲掉
  });

  it('同一个 BV 保存多个分 P，重测与旧版写入都保留其他分 P', async () => {
    const bvid = 'BV17F411T7Ao';
    const p1 = '25761288170';
    const p2 = '25761349680';
    const write = (body: object) => request(appWithDb).post('/api/cache/part').send({ ...adBody, bvid, ...body });
    expect((await request(appWithDb).post('/api/cache').send({ ...adBody, bvid })).status).toBe(200);
    expect((await write({ cid: p1, page: 1, adTimeRanges: [[20, 30]] })).status).toBe(200);
    expect((await write({ cid: p2, page: 2, exist: false, adTimeRanges: [] })).status).toBe(200);
    expect((await write({ cid: p1, page: 1, adTimeRanges: [[20, 40]] })).status).toBe(200);
    expect((await write({ cid: '0', page: 1 })).status).toBe(400);

    const query = await request(appWithDb).get(`/api/cache/${bvid}?parts=1`);
    expect(query.body).toMatchObject({
      data: { adTimeRanges: [[10, 30]] },
      parts: { [p1]: { adTimeRanges: [[20, 40]] }, [p2]: { exist: false, adTimeRanges: [] } },
    });
    expect((await request(appWithDb).post('/api/cache').send({ ...adBody, bvid, adTimeRanges: [[60, 80]] })).status).toBe(200);
    const legacy = await request(appWithDb).get(`/api/cache/${bvid}`);
    expect(legacy.body.data.adTimeRanges).toEqual([[60, 80]]);
    expect(legacy.body).not.toHaveProperty('parts');
    const batch = await request(appWithDb).post('/api/batch').send({ bvids: [bvid] });
    expect(batch.body.data[bvid].ad.adTimeRanges).toEqual([[20, 40]]);
  });

  it('拒绝非法 BV 号与非法广告区间', async () => {
    const badBvid = await request(appWithDb).post('/api/cache').send({ ...adBody, bvid: 'av170001' });
    expect(badBvid.body.success).toBe(false);
    const badRange = await request(appWithDb).post('/api/cache').send({ ...adBody, adTimeRanges: [[30, 10]] });
    expect(badRange.body.success).toBe(false);
  });

  it('POST /api/ai-script 保存并 GET 查回，非法分数拒绝', async () => {
    const save = await request(appWithDb).post('/api/ai-script').send({
      bvid: 'BV1aa411c7mD', aiScore: 87, criteriaVersion: 3, detectedAt: Date.now(),
    });
    expect(save.body.success).toBe(true);

    const query = await request(appWithDb).get('/api/ai-script/BV1aa411c7mD');
    expect(query.body.data.aiScore).toBe(87);
    expect(query.body.data.criteriaVersion).toBe(3);
    expect(query.body.data.version).toBe(1);

    for (const invalid of [-1, 101, 87.5, 'high']) {
      const bad = await request(appWithDb).post('/api/ai-script').send({ bvid: 'BV1aa411c7mD', aiScore: invalid });
      expect(bad.body.success).toBe(false);
    }
  });

  it('后提交的人工标注覆盖旧标注，模型写入不影响人工结果', async () => {
    const bvid = 'BV1bb411c7mD';
    const mark = (isAiScript: boolean) => request(appWithDb).post('/api/ai-script-label').send({ bvid, isAiScript });
    const read = () => request(appWithDb).get(`/api/ai-script/${bvid}`);

    expect((await mark(true)).body.success).toBe(true);
    expect((await read()).body).toMatchObject({ aiScriptLabel: true, data: null });
    expect((await mark(false)).body.success).toBe(true);
    expect((await request(appWithDb).post('/api/ai-script').send({ bvid, aiScore: 95 })).body.success).toBe(true);
    expect((await read()).body).toMatchObject({ aiScriptLabel: false, data: { aiScore: 95 } });

    const batch = await request(appWithDb).post('/api/batch').send({ bvids: [bvid] });
    expect(batch.body.data[bvid]).toMatchObject({ aiScriptLabel: false });
    const invalid = await request(appWithDb).post('/api/ai-script-label').send({ bvid, isAiScript: 'true' });
    expect(invalid.status).toBe(400);
    expect((await read()).body.aiScriptLabel).toBe(false);
  });

  it('模型评分和人工标注分别保存在各自的分 P', async () => {
    const bvid = 'BV1B7411L7tE';
    const p1 = '153700107';
    const p2 = '153700561';
    const score = (cid: string, page: number, aiScore: number) =>
      request(appWithDb).post('/api/ai-script/part').send({ bvid, cid, page, aiScore });
    const label = (cid: string, page: number, isAiScript: boolean) =>
      request(appWithDb).post('/api/ai-script-label/part').send({ bvid, cid, page, isAiScript });
    expect((await request(appWithDb).post('/api/ai-script-label').send({ bvid, isAiScript: true })).status).toBe(200);
    expect((await score(p1, 1, 80)).status).toBe(200);
    expect((await score(p2, 2, 20)).status).toBe(200);
    expect((await label(p2, 2, true)).status).toBe(200);
    expect((await label(p1, 1, true)).status).toBe(200);
    expect((await label(p1, 1, false)).status).toBe(200);

    const read = await request(appWithDb).get(`/api/ai-script/${bvid}?parts=1`);
    expect(read.body).toMatchObject({
      aiScriptLabel: true,
      parts: { [p1]: { aiScore: 80 }, [p2]: { aiScore: 20 } },
      aiScriptLabelParts: { [p1]: { isAiScript: false }, [p2]: { isAiScript: true } },
    });
    const batch = await request(appWithDb).post('/api/batch').send({ bvids: [bvid] });
    expect(batch.body.data[bvid]).toMatchObject({ aiScriptLabel: false, aiScript: { aiScore: 80 } });
  });

  it('POST /api/batch 一次返回两类数据并过滤 inaccurate 广告', async () => {
    const res = await request(appWithDb).post('/api/batch').send({
      bvids: [adBody.bvid, 'BV1aa411c7mD', 'BV1yy411c7mD'],
    });
    expect(res.body.success).toBe(true);
    expect(res.body.data[adBody.bvid].ad.goodName).toEqual(['商品甲']);
    expect(res.body.data['BV1aa411c7mD'].aiScript.aiScore).toBe(87);
    expect(res.body.data['BV1yy411c7mD'].ad).toBeNull(); // inaccurate 过滤
  });

  it('POST /api/batch 拒绝空数组、超量与非法条目', async () => {
    expect((await request(appWithDb).post('/api/batch').send({ bvids: [] })).body.success).toBe(false);
    expect((await request(appWithDb).post('/api/batch').send({ bvids: ['BV1xx411c7mD'.repeat(1), 'bad'] })).body.success).toBe(false);
    expect((await request(appWithDb).post('/api/batch').send({ bvids: Array(31).fill('BV1xx411c7mD') })).body.success).toBe(false);
  });

  it('未找到接口返回 404', async () => {
    const res = await request(appWithDb).get('/api/unknown');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});
