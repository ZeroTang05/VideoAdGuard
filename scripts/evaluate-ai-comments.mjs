#!/usr/bin/env node
/** 使用真实 MiniMax 接口批量评估评论提示词，保存逐条判定结果、Token 用量及人工标签对照。 */
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_OUTPUT_TOKENS = 4096;
const REQUEST_TIMEOUT_MS = 60_000;
const LABELS = new Set(['', 'ai', 'human', 'uncertain']);
const EFFORTS = new Set(['low', 'medium', 'high']);
const COLUMNS = [
  ['id', '编号'], ['nickname', '昵称'], ['level', '账号等级'], ['comment', '评论正文'], ['label', '人工标签'],
  ['verdict', '模型判定'], ['shared', '通过共享条件'], ['matchesLabel', '符合人工标签'],
  ['durationMs', '耗时毫秒'], ['inputTokens', '输入 token 数'], ['outputTokens', '输出 token 数'],
  ['error', '错误'],
].map(([key, header]) => ({ key, header }));

/** 解析 B 站账号等级（0~6 的整数，支持 lv3 / LV3 写法），留空返回 null。 */
function parseLevel(raw, id) {
  const text = raw?.trim() || '';
  if (!text) return null;
  const match = text.match(/^(?:lv)?([0-6])$/i);
  if (!match) throw new Error(`编号 ${id} 的 level 只能为 0~6 的整数（或 LV0~LV6）或留空`);
  return Number(match[1]);
}

/** 读取完整 CSV 并提前检查字段、人工标签和重复编号。 */
export function readSamples(input, limit) {
  const records = parse(input, {
    bom: true,
    skip_empty_lines: true,
    columns(headers) {
      const columns = headers.map(header => header.trim());
      if (!columns.includes('nickname') || !columns.includes('comment')) {
        throw new Error('输入 CSV 需要 nickname 和 comment 两列');
      }
      return columns;
    },
  });
  if (!records.length) throw new Error('输入文件没有评论，请先填写 nickname 和 comment 列');
  const identifiers = new Set();
  const samples = records.map((record, index) => {
    const id = record.id?.trim() || String(index + 1);
    const label = record.label?.trim().toLowerCase() || '';
    const level = parseLevel(record.level, id);
    if (!record.comment.trim()) throw new Error(`编号 ${id} 的评论为空`);
    if (!LABELS.has(label)) throw new Error(`编号 ${id} 的 label 只能为 ai、human、uncertain 或留空`);
    if (identifiers.has(id)) throw new Error(`编号 ${id} 重复`);
    identifiers.add(id);
    return { id, nickname: record.nickname, level, comment: record.comment, label };
  });
  return limit === undefined ? samples : samples.slice(0, limit);
}

/** 校验模型返回的极简 JSON 判定值。 */
export function parseReview(raw) {
  const review = JSON.parse(raw);
  if (!review || !['strongly_suspected', 'uncertain'].includes(review.verdict)) {
    throw new Error('模型返回的 JSON 缺少有效的 verdict 判定值');
  }
  return {
    verdict: review.verdict,
    shared: review.verdict === 'strongly_suspected',
  };
}

/** 仅使用已完成人工标注的 ai 和 human 样本计算指标，并汇总 Token 与耗时。 */
export function summarize(results) {
  const successful = results.filter(result => result.status === 'ok');
  const labeled = successful.filter(result => result.label === 'ai' || result.label === 'human');
  const truePositive = labeled.filter(result => result.label === 'ai' && result.review.shared).length;
  const falseNegative = labeled.filter(result => result.label === 'ai' && !result.review.shared).length;
  const falsePositive = labeled.filter(result => result.label === 'human' && result.review.shared).length;
  const trueNegative = labeled.filter(result => result.label === 'human' && !result.review.shared).length;
  const ratio = (numerator, denominator) => denominator ? numerator / denominator : null;
  const totalInputTokens = successful.reduce((sum, r) => sum + (r.usage?.input_tokens ?? 0), 0);
  const totalOutputTokens = successful.reduce((sum, r) => sum + (r.usage?.output_tokens ?? 0), 0);
  const totalDurationMs = successful.reduce((sum, r) => sum + (r.durationMs ?? 0), 0);
  return {
    completed: successful.length,
    failed: results.length - successful.length,
    shared: successful.filter(result => result.review.shared).length,
    labeled: labeled.length,
    confusionMatrix: { truePositive, falsePositive, falseNegative, trueNegative },
    metrics: {
      accuracy: ratio(truePositive + trueNegative, labeled.length),
      precision: ratio(truePositive, truePositive + falsePositive),
      recall: ratio(truePositive, truePositive + falseNegative),
      falsePositiveRate: ratio(falsePositive, falsePositive + trueNegative),
      falseNegativeRate: ratio(falseNegative, falseNegative + truePositive),
    },
    usage: {
      totalInputTokens,
      totalOutputTokens,
      totalTokens: totalInputTokens + totalOutputTokens,
      avgOutputTokens: successful.length ? Math.round(totalOutputTokens / successful.length) : 0,
      avgDurationMs: successful.length ? Math.round(totalDurationMs / successful.length) : 0,
    },
  };
}

/** 将逐条结果转为便于表格查看的中文列。 */
function csvRow(result) {
  const review = result.review;
  const labeled = result.label === 'ai' || result.label === 'human';
  return {
    id: result.id, nickname: result.nickname, level: result.level === null || result.level === undefined ? '' : `LV${result.level}`,
    comment: result.comment, label: result.label,
    verdict: review?.verdict === 'strongly_suspected' ? '高度疑似 AI' : review ? '无法确认' : '',
    shared: review ? review.shared ? '是' : '否' : '',
    matchesLabel: review && labeled ? (review.shared === (result.label === 'ai') ? '是' : '否') : '',
    durationMs: result.durationMs,
    inputTokens: result.usage?.input_tokens ?? '', outputTokens: result.usage?.output_tokens ?? '',
    error: result.error || '',
  };
}

/** 每完成一条即落盘，失败时已完成的结果可以继续检查。 */
async function saveResult(output, result) {
  await appendFile(join(output, 'results.jsonl'), JSON.stringify(result) + '\n');
  await appendFile(join(output, 'results.csv'), stringify([csvRow(result)], {
    columns: COLUMNS, escape_formulas: true,
  }));
}

/** 按环境变量中的接口格式使用对应 SDK，并统一回复及用量字段。 */
function createReviewer(baseUrl, apiKey, model, prompt, effort) {
  const baseURL = baseUrl.toString().replace(/\/$/, '');
  if (baseUrl.pathname.replace(/\/$/, '').endsWith('/anthropic')) {
    const client = new Anthropic({ apiKey, baseURL, timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 });
    return {
      protocol: 'anthropic',
      async invoke(sample) {
        const params = {
          model, max_tokens: MAX_OUTPUT_TOKENS, system: prompt,
          messages: [{ role: 'user', content: JSON.stringify({ nickname: sample.nickname, level: sample.level, comment: sample.comment }) }],
          ...(effort ? { thinking: { type: 'adaptive' }, output_config: { effort } } : {}),
        };
        const response = await client.messages.create(params);
        return {
          raw: response.content.filter(block => block.type === 'text').map(block => block.text).join('').trim(),
          finished: response.stop_reason === 'end_turn', stopReason: response.stop_reason,
          usage: response.usage, id: response.id,
        };
      },
    };
  }
  if (baseUrl.pathname.replace(/\/$/, '').endsWith('/v1')) {
    const client = new OpenAI({ apiKey, baseURL, timeout: REQUEST_TIMEOUT_MS, maxRetries: 0 });
    return {
      protocol: 'openai',
      async invoke(sample) {
        const params = {
          model, max_tokens: MAX_OUTPUT_TOKENS,
          ...(effort ? { reasoning_effort: effort } : {}),
          messages: [
            { role: 'system', content: prompt },
            { role: 'user', content: JSON.stringify({ nickname: sample.nickname, level: sample.level, comment: sample.comment }) },
          ],
        };
        const response = await client.chat.completions.create(params);
        const choice = response.choices[0];
        return {
          raw: choice?.message.content?.trim() || '',
          finished: choice?.finish_reason === 'stop', stopReason: choice?.finish_reason,
          usage: { input_tokens: response.usage?.prompt_tokens, output_tokens: response.usage?.completion_tokens },
          id: response.id,
        };
      },
    };
  }
  throw new Error('MINIMAX_BASE_URL 路径需要以 /anthropic 或 /v1 结尾');
}

/** 批量评估入口，API 或结果解析失败时立即结束并保留本轮记录。 */
async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string' }, output: { type: 'string' }, prompt: { type: 'string' },
      'env-file': { type: 'string' }, limit: { type: 'string' }, effort: { type: 'string' },
      'check-input': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(`批量评估 AI 评论提示词\n\nnpm run eval:ai-comments -- --input <CSV 文件> --output <结果目录>\n\n--prompt       指定提示词文本文件\n--env-file     从指定文件加载环境变量\n--effort       可选思考强度（low / medium / high）\n--limit        仅评估前 N 条评论\n--check-input  只检查输入文件\n\n需要 MINIMAX_BASE_URL、MINIMAX_MODEL 和 MINIMAX_API_KEY 环境变量。`);
    return;
  }
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error('--limit 需要为正整数');
  const effort = values.effort?.trim().toLowerCase() || undefined;
  if (effort && !EFFORTS.has(effort)) throw new Error('--effort 只能为 low、medium 或 high');
  const inputPath = resolve(values.input || join(ROOT, 'scripts/ai-comment-eval/input.csv'));
  const promptPath = resolve(values.prompt || join(ROOT, 'scripts/ai-comment-eval/prompt.txt'));
  const input = await readFile(inputPath);
  const prompt = (await readFile(promptPath, 'utf8')).trim();
  if (!prompt) throw new Error('提示词文件为空');
  const samples = readSamples(input, limit);
  if (values['check-input']) {
    console.log(`输入检查通过，共 ${samples.length} 条评论，其中 ${samples.filter(sample => sample.label === 'ai' || sample.label === 'human').length} 条已标注 ai 或 human。`);
    return;
  }
  if (values['env-file']) loadEnvFile(resolve(values['env-file']));
  const { MINIMAX_BASE_URL, MINIMAX_API_KEY, MINIMAX_MODEL } = process.env;
  if (!MINIMAX_BASE_URL || !MINIMAX_API_KEY || !MINIMAX_MODEL) {
    throw new Error('请配置 MINIMAX_BASE_URL、MINIMAX_MODEL 和 MINIMAX_API_KEY 环境变量');
  }
  const baseUrl = new URL(MINIMAX_BASE_URL);
  if (baseUrl.protocol !== 'https:' || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw new Error('MINIMAX_BASE_URL 需要为不带账号、密码、查询参数或锚点的 HTTPS 基础地址');
  }
  const reviewer = createReviewer(baseUrl, MINIMAX_API_KEY, MINIMAX_MODEL, prompt, effort);
  const startedAt = new Date().toISOString();
  const output = resolve(values.output || join(ROOT, 'temp/ai-comment-eval', startedAt.replace(/[:.]/g, '-')));
  await mkdir(output, { recursive: true });
  await writeFile(join(output, 'results.jsonl'), '');
  await writeFile(join(output, 'results.csv'), stringify([], { header: true, columns: COLUMNS, bom: true }));
  await writeFile(join(output, 'prompt.txt'), prompt + '\n');
  const metadata = {
    status: 'running', startedAt, input: inputPath, prompt: promptPath, model: MINIMAX_MODEL,
    baseUrl: baseUrl.toString(), protocol: reviewer.protocol, effort: effort ?? 'default',
    maxOutputTokens: MAX_OUTPUT_TOKENS, samples: samples.length,
    inputSha256: createHash('sha256').update(input).digest('hex'),
    promptSha256: createHash('sha256').update(prompt).digest('hex'),
  };
  await writeFile(join(output, 'summary.json'), JSON.stringify(metadata, null, 2) + '\n');
  const results = [];
  console.log(`使用 ${MINIMAX_MODEL}（思考强度 ${effort ?? 'default'}）评估 ${samples.length} 条评论。\n输出目录 ${output}`);
  for (const sample of samples) {
    const started = performance.now();
    let response;
    let raw = '';
    let result;
    try {
      response = await reviewer.invoke(sample);
      raw = response.raw;
      if (!response.finished) throw new Error(`模型未完成判定，停止原因为 ${response.stopReason}`);
      const review = parseReview(raw);
      result = { ...sample, status: 'ok', review, raw, durationMs: Math.round(performance.now() - started),
        usage: response.usage, responseId: response.id };
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error).replaceAll(MINIMAX_API_KEY, '[已隐藏密钥]');
      const result = { ...sample, status: 'error', raw, error: message,
        durationMs: Math.round(performance.now() - started), usage: response?.usage };
      await saveResult(output, result);
      results.push(result);
      await writeFile(join(output, 'summary.json'), JSON.stringify({ ...metadata, status: 'failed',
        finishedAt: new Date().toISOString(), ...summarize(results) }, null, 2) + '\n');
      throw new Error(`编号 ${sample.id} 评估失败，已保存本轮记录。${message}`);
    }
    await saveResult(output, result);
    results.push(result);
    console.log(`[${results.length}/${samples.length}] ${sample.id} ${result.review.shared ? '通过共享条件' : '未通过共享条件'}`);
  }
  const summary = { ...metadata, status: 'completed', finishedAt: new Date().toISOString(), ...summarize(results) };
  await writeFile(join(output, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(`评估完成，通过共享条件 ${summary.shared} 条，已标注 ${summary.labeled} 条，平均输出 ${summary.usage.avgOutputTokens} token。\n逐条结果 ${join(output, 'results.csv')}\n指标汇总 ${join(output, 'summary.json')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
