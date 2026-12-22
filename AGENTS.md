# AGENTS.md

本文件为 VideoAIGuard 代码库提供代理开发工作指南与多平台功能约定。

## 多平台功能范围

- **B 站（`bilibili.com`）**：完整提供三大功能——植入广告检测与跳过、视频 AI 文案检测与标注、评论区治理（AI 评论 / 广告号 / 诈骗引流屏蔽与官方 AI 账号巡检）。
- **小红书（`xiaohongshu.com`）与抖音（`douyin.com`）网页端**：**仅提供 AI 评论检测与屏蔽功能**。这两个平台**不提供** AI 文案检测功能，也**不提供**广告跳过功能。

## 构建和测试命令

```bash
npm install          # 安装依赖
npm run build        # 构建 Chrome 和 Firefox 扩展
npm run build:chrome # 仅构建 Chrome 扩展
npm run build:firefox # 仅构建 Firefox 扩展
npm run clean        # 清理构建产物

# 测试命令
npm test             # 运行所有测试（Vitest）
```

> 共享缓存网关与 Worker 归档后端已拆分至独立仓库：`https://github.com/ZeroTang05/VideoAIGuard-server`。

当你完成一项完整的修改后，运行构建命令，确认构建正确后便于我测试。

## Git 提交规则

**所有 commit 必须经过用户确认方可提交。** 完成修改后主动询问用户："是否需要提交 commit？"，用户同意后我才执行 `git commit`。如果用户有其他需求，一并提出后再提交。

## 项目架构

### 浏览器扩展结构
扩展采用多脚本架构：
- **content.ts**：主广告检测逻辑，运行在 B站视频页面
- **background.ts**：处理跨域请求（LLM API 调用、音频转录）
- **popup.ts/popup.html**：API 配置设置界面

### 广告检测流程
1. Content script 从 URL 提取视频 BV 号
2. 通过 BilibiliService 获取视频元数据、字幕和热门评论
3. **并行查询**：本地缓存 → 云端缓存（与 getVideoInfo 并行）+ 视频信息
4. 三条路径统一通过 `applyDetectionResult()` 初始化 UI（跳过按钮、标记层、自动跳过）
5. AI 检测完成后异步上传结果到云端（不阻塞主流程）
6. 用户手动拖拽调整广告区间后，可通过反馈按钮提交修正到云端

### 多 Provider LLM 支持
`src/services/llm/providers.ts` 中的 LLMGateway 将请求路由到不同 Provider：
- **openai**：OpenAI 兼容 API（302.AI、硅基流动等）
- **anthropic**：Claude API
- **custom_fetch**：本地 Ollama 及自定义端点

Provider 通过 API URL 自动识别。

### 浏览器特定音频实现
Webpack 通过别名替换 `./services/audio`：
- `audio.chrome.ts`：Chrome/Edge 音频处理
- `audio.firefox.ts`：Firefox 音频处理

### 云端缓存架构

- 扩展后台在 `src/services/cloud-access.ts` 生成并保存当前安装的私钥，按当前配置的共享后端 origin（默认 `https://vag-api.xiaobaozi.cn`，可在设置页切换自定义 HTTPS 地址/端口或本机调试端口）自动登记公钥，并为读取和写入请求签名。
- 后端共享网关和历史 Worker 归档位于独立仓库 [VideoAIGuard-server](https://github.com/ZeroTang05/VideoAIGuard-server)，负责验签、限流、LMDB 缓存存储和 AI 评论原文核验复核。

### 关键技术细节
- **AV to BV 转换**：`BilibiliService.convertAvToBv()` 本地算法
- **WBI 签名**：Bilibili API 需要通过 `utils/wbi.ts` 签名参数
- **本地缓存**：24小时过期，`accuracy: 'inaccurate'` 时读取跳过，保留数据
- **云端缓存**：自建网关和 LMDB，Cloudflare KV 保存历史记录
- **交互式广告标记**：点击切换激活状态，拖拽调整大小/位置
- **用户反馈**：标记不准确或提交修正，反馈按钮在检测完成后始终显示

## 项目结构

```
src/
├── background.ts          # Background script（跨域代理）
├── content.ts             # Content script（广告检测逻辑）
├── popup.ts/.html         # 设置界面
├── services/
│   ├── ai.ts             # AI 检测提示词和解析
│   ├── bilibili.ts       # Bilibili API 客户端
│   ├── cache.ts          # 本地检测结果缓存（24h TTL）
│   ├── cloud-cache.ts    # 扩展后台代理的共享缓存服务
│   ├── whitelist.ts      # UP主白名单
│   ├── audio.ts          # 音频转录（浏览器特定实现）
│   └── llm/              # LLM Provider 抽象层
│       ├── config.ts     # Provider 自动识别
│       ├── providers.ts  # OpenAI/Anthropic/custom_fetch
│       └── types.ts      # LLM 类型定义
├── types/
│   └── cloud-cache.ts    # 云端缓存和反馈类型定义
└── utils/
    ├── wbi.ts            # Bilibili WBI 签名
    ├── errors.ts         # 错误规范化
    └── logger.ts         # 日志工具
```
