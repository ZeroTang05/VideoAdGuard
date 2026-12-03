# VideoAdGuard Cloudflare 公共缓存接口

Worker 为旧版插件提供广告与 AI 文案缓存读写，接口允许跨域访问，当前开放模式不要求请求签名，也不执行应用层限流。数据格式校验、分 P 存储和批量查询数量限制继续执行。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/cache/:bvid` | 查询广告缓存 |
| POST | `/api/cache`、`/api/cache/part` | 保存广告缓存 |
| GET | `/api/ai-script/:bvid` | 查询文案评分和人工标注 |
| POST | `/api/ai-script`、`/api/ai-script/part` | 保存文案评分 |
| POST | `/api/ai-script-label`、`/api/ai-script-label/part` | 保存人工文案标注 |
| POST | `/api/batch` | 批量查询广告和文案数据 |
| OPTIONS | 各路径 | 浏览器跨域预检 |

AI 评论识别、评论缓存和共享名单由 TXY 自建服务处理。

## 部署

在 `worker/` 执行 `npm ci` 安装依赖，确认 `wrangler.toml` 的 Worker 名称和 KV 命名空间属于当前 Cloudflare 账号，再执行 `npm run deploy`。

部署会继续绑定现有 `VIDEO_AD_GUARD_KV`，历史缓存保存在该命名空间中。
