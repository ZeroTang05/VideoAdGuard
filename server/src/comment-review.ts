/** 核对用户举报的 B 站评论，并用服务端模型复核后发布作者。 */
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import type { Request, Response } from 'express';
import { apiError } from './api-access';
import { readCommentVerdict, saveCommentVerdict } from './db';
import { checkRateLimit } from './rateLimit';
import { reviewComment, type VerifiedComment } from './comment-review-model';

const ID = /^[1-9]\d{0,19}$/;
const MAX_TEXT = 2000;
const MAX_CONCURRENT = 2;
const reviewInFlight = new Map<string, Promise<boolean | null>>();

interface CommentReport {
  aid: string;
  replyId: string;
  uid: string;
  text: string;
  rootId?: string;
}

export interface BilibiliReply {
  rpid_str?: string;
  rpid?: number;
  oid_str?: string;
  oid?: number;
  mid_str?: string;
  mid?: number;
  member?: {
    mid?: string;
    uname?: string;
    level_info?: { current_level?: number };
  };
  content?: { message?: string };
  replies?: BilibiliReply[];
}

export function parseBilibiliLevel(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 6 ? value : null;
}

/** 核对 B 站评论归属与原文，同时提取账号昵称和 LV 等级。 */
export function extractVerifiedComment(reply: BilibiliReply | undefined, report: CommentReport): VerifiedComment | null {
  const aid = reply?.oid_str ?? (Number.isSafeInteger(reply?.oid) ? String(reply?.oid) : undefined);
  const uid = reply?.mid_str ?? reply?.member?.mid ?? (Number.isSafeInteger(reply?.mid) ? String(reply?.mid) : undefined);
  const text = reply?.content?.message;
  if (aid !== report.aid || String(uid) !== report.uid || typeof text !== 'string' || normalizeText(text) !== report.text) {
    return null;
  }
  const nickname = typeof reply?.member?.uname === 'string' ? reply.member.uname.trim() : '';
  const level = parseBilibiliLevel(reply?.member?.level_info?.current_level);
  return { text: report.text, nickname, level };
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value);
}

function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim();
}

function parseReport(body: Partial<CommentReport> | null | undefined): CommentReport | null {
  if (!body || !validId(body.aid) || !validId(body.replyId) || !validId(body.uid)
    || (body.rootId !== undefined && !validId(body.rootId))
    || typeof body.text !== 'string' || body.text.length > MAX_TEXT) return null;
  const text = normalizeText(body.text);
  if (!text) return null;
  return { aid: body.aid, replyId: body.replyId, uid: body.uid, text, rootId: body.rootId };
}

function replyId(reply: BilibiliReply): string | undefined {
  return reply.rpid_str ?? (Number.isSafeInteger(reply.rpid) ? String(reply.rpid) : undefined);
}

async function fetchReplies(path: string, params: URLSearchParams, signal: AbortSignal) {
  const headers = new Headers({ Referer: 'https://www.bilibili.com/', 'User-Agent': 'Mozilla/5.0' });
  if (process.env.BILIBILI_REVIEW_COOKIE) headers.set('Cookie', process.env.BILIBILI_REVIEW_COOKIE);
  const response = await fetch(`https://api.bilibili.com/x/v2/reply/${path}?${params}`, {
    headers, signal, redirect: 'error',
  });
  if (!response.ok) throw new Error(`B 站评论接口 HTTP ${response.status}`);
  const result = await response.json().catch(() => { throw new Error('B 站评论响应格式无效'); }) as {
    code?: number; data?: { root?: BilibiliReply; replies?: BilibiliReply[] };
  };
  return result.code === 0 ? result.data : undefined;
}

/** 只接受 B 站同一视频评论区返回的原文和作者；二级回复按根评论查询，并一并提取昵称和 LV 等级。 */
async function getVerifiedComment(report: CommentReport): Promise<VerifiedComment | null> {
  const rootId = report.rootId ?? report.replyId;
  const signal = AbortSignal.timeout(7_000);
  const params = new URLSearchParams({ type: '1', oid: report.aid, root: rootId });
  const detail = await fetchReplies('detail', params, signal);
  const root = detail?.root;
  const candidates = [...(root?.replies ?? []), ...(detail?.replies ?? [])];
  let reply = root && replyId(root) === report.replyId ? root
    : candidates.find(item => replyId(item) === report.replyId);
  if (!reply && rootId !== report.replyId) {
    // 从详情预览未找到时，最多查询前三页，控制单次举报的请求成本。
    params.set('ps', '20');
    for (let page = 1; page <= 3 && !reply; page += 1) {
      params.set('pn', String(page));
      const replies = (await fetchReplies('reply', params, signal))?.replies;
      if (!replies?.length) break;
      reply = replies.find(item => replyId(item) === report.replyId);
    }
  }
  return extractVerifiedComment(reply, report);
}


export async function postCommentReview(req: Request, res: Response): Promise<void> {
  const report = parseReport(req.body);
  if (!report) return apiError(res, 400, '需要有效的视频编号、评论编号、作者 UID 和评论原文');
  if (!checkRateLimit(`comment:install:${res.locals.installId}`, { max: 3, windowMs: 60_000 })) {
    return apiError(res, 429, '举报过于频繁');
  }
  // 缓存只保存文本指纹和判定。编辑过的评论可以用新原文复核。
  const digest = createHash('sha256').update(report.text).digest('hex');
  const key = `${report.aid}:${report.replyId}:${report.uid}:${digest}`;
  const previous = readCommentVerdict(key);
  if (previous !== undefined) {
    res.json({ success: true, data: { shared: previous } });
    return;
  }
  let job = reviewInFlight.get(key);
  if (!job) {
    if (reviewInFlight.size >= MAX_CONCURRENT) return apiError(res, 429, '复核繁忙，请稍后重试');
    job = (async () => {
      const verified = await getVerifiedComment(report);
      if (verified === null) return null;
      const approved = await reviewComment(verified);
      saveCommentVerdict(key, report.uid, approved);
      return approved;
    })().finally(() => reviewInFlight.delete(key));
    reviewInFlight.set(key, job);
  }
  try {
    const result = await job;
    if (result === null) return apiError(res, 422, 'B 站未返回匹配的作者和评论原文');
    res.json({ success: true, data: { shared: result } });
  } catch (error) {
    const detail = error instanceof Anthropic.APIError
      ? { type: error.name, status: error.status, requestId: error.requestID }
      : { type: error instanceof Error ? error.name : 'UnknownError', message: error instanceof Error ? error.message : '' };
    console.warn('评论复核失败', detail);
    apiError(res, 502, '评论复核暂不可用');
  }
}

