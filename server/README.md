# VideoAdGuard 自建缓存服务

扩展的共享请求统一发往自建网关。网关使用 LMDB 保存广告结果、文案评分、人工标注和共享评论作者名单。查不到历史检测结果时，网关可以读取 Cloudflare Worker 的旧缓存。新记录写入 LMDB。

## 安装身份与限流

- 扩展自动注册当前安装的 P-256 公钥，并通过私钥签名证明密钥持有权。签名私钥保存在浏览器本地，无法导出。
- 所有 `/api/*` 请求都通过 HTTPS 和安装签名。签名绑定 HTTP 方法、路径、查询参数、原始请求体摘要、毫秒时间戳和一次性随机数。网关拒绝超出 60 秒时间差的签名，并通过 LMDB 原子消费随机数。
- 网关拒绝普通网页来源，不返回允许跨域的响应头。扩展后台使用清单中已有的主机访问权限。网关按 IP、安装、端点和全局总量限流。默认每个安装 10 秒最多 35 次读、每分钟最多 16 次写，其中共享举报每分钟最多 3 次。批量查询虽用 POST，消耗读取额度。
- 评论共享还限制同时进行的复核数量。代理应在边缘拒绝异常流量。进程内的 IP 和安装限流在进程重启后重新计数，已消费的签名保存在 LMDB 中。
- 安装注册按 IP 每小时最多 10 次、全局每小时最多 100 次限流。已注册客户端可以在额度内访问共享数据。自动注册允许其他客户端实现同样的注册协议，防滥用同时依靠 IP 限流、全局限流和评论原文复核。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/` | 公开健康检查，无数据库数据 |
| POST | `/auth/register` | 自动登记安装公钥，需要有效的密钥持有证明 |
| GET | `/api/session` | 检查当前安装身份 |
| GET / POST | `/api/cache/:bvid` / `/api/cache/part` | 查询、保存广告检测缓存 |
| GET / POST | `/api/ai-script/:bvid` / `/api/ai-script/part` | 查询、保存 AI 文案评分 |
| POST | `/api/ai-script-label/part` | 保存当前分 P 的人工文案标注 |
| GET / POST | `/api/ai-comment-blocklist` | 下载共享 UID 名单；提交 `{ aid, replyId, uid, text, rootId? }` 申请复核 |
| POST | `/api/batch` | 批量查询视频标签，最多 30 个 BV 号 |
| GET / POST | `/api/archive/…` | 通过网关读取旧 Worker 缓存 |

评论复核从 B 站独立读取作者身份、昵称、账号 LV 等级和原文，与提交数据核对后，把原文、昵称和账号 LV 等级一起交给复核模型。模型判定为 `strongly_suspected` 时，作者立即进入共享名单。数据库保存文本摘要、评论编号、作者 UID 和判定。旧版已发布的作者通过一次性导入加入新版共享名单，后续新增举报经过原文核对和模型复核后发布。

评论原文核对、MiniMax 复核、判定缓存和共享名单均在 TXY 自建服务处理。插件的评论请求直接访问 TXY，Worker 归档入口只接收广告和文案的历史查询。

## 部署

1. 为后台评论复核配置 MiniMax 的 Anthropic 兼容接口。
2. 在 TXY 部署自建后端。AI 评论的模型识别、缓存和名单均由该服务处理。
3. 历史缓存默认读取公开的 Cloudflare Worker，可通过 `CACHE_WORKER_ORIGIN` 调整其地址。
4. 新版后端与新版扩展配套使用。旧扩展的共享请求会被新版后端拒绝。
5. 网关域名变更时，同步更新 [扩展的共享入口](../src/services/cloud-config.ts)，再重新构建扩展。

### 直接运行

使用 Node.js 22 或 24 执行 `npm ci` 和 `npm run build`。生产环境使用 [systemd 单元](videoadguard-cache.service) 启动服务，密钥放在服务主机的 `/etc/videoadguard-cache.env`，文件只允许管理员读取。服务监听 `127.0.0.1:8787`，反向代理负责对外提供 HTTPS。

```
vag-api.xiaobaozi.cn {
    reverse_proxy 127.0.0.1:8787
}
```

保持后端端口只对可信反向代理开放。确保反向代理覆盖客户端提供的转发头。多层代理通过部署配置列出可信代理的地址或网段，限流按第一个非可信节点的地址计数。

### Docker

在 `server/` 执行 `docker build -t videoadguard-cache .`。通过私有网络连接容器和 HTTPS 反向代理，挂载 `/data` 持久卷。用部署环境的密钥管理注入下表变量，`CACHE_TRUST_PROXY` 指向容器看到的可信反向代理地址。

## 环境变量

| 变量 | 默认值 | 用途 |
|---|---|---|
| `MINIMAX_BASE_URL` | — | MiniMax Anthropic 兼容接口，`https://api.minimaxi.com/anthropic` |
| `MINIMAX_API_KEY` | — | MiniMax 密钥，仅保存在服务端 |
| `MINIMAX_MODEL` | — | 复核模型名，`MiniMax-M3.1-Flash` |
| `COMMENT_REVIEW_EFFORT` | 默认 | 可选思考强度：`low`、`medium`、`high` |
| `BILIBILI_REVIEW_COOKIE` | — | B 站接口需要登录时，可配置部署端复核账号的 Cookie |
| `CACHE_WORKER_ORIGIN` | `https://videoadguard-api.0100320.xyz` | Worker 归档 HTTPS 地址 |
| `CACHE_TRUST_PROXY` | — | 可信反代地址，systemd 单元使用 `loopback` |
| `PORT` | `8787` | 监听端口 |
| `CACHE_BIND_ADDRESS` | 系统默认 | 监听地址，systemd 单元使用 `127.0.0.1` |
| `DB_PATH` | `./data/cache.lmdb` | LMDB 数据目录 |

### 导入旧版共享评论作者

旧版已发布的作者可直接导入新版共享名单。导入在同一事务内完成，重复执行会跳过已导入的 UID，并保留原始记录。导入记录以 `legacy` 标注来源。

```bash
node dist/migrate-comment-blocklist.js /var/lib/videoadguard-cache/cache.lmdb
```

### 从 SQLite 升级

新部署可直接启动。已有 SQLite 数据时，先用 Node.js 22.13+ 或 24 安装新版本依赖并编译，再停掉旧服务，确保导入期间旧库没有新写入。按 systemd 默认路径执行导入。

```bash
node dist/migrate-sqlite.js /var/lib/videoadguard-cache/cache.sqlite3 /var/lib/videoadguard-cache/cache.lmdb
```

导入命令会输出记录数。旧 SQLite 库以只读方式打开，目标 LMDB 库需要为空。若以 root 导入，把新目录及其文件的所有者设为服务状态目录的所有者。

```bash
chown -R --reference=/var/lib/videoadguard-cache/ /var/lib/videoadguard-cache/cache.lmdb
```

然后部署新版的 `dist/` 和 `node_modules/`、安装新版 systemd 服务配置并重启。Docker 部署可在同一个数据卷里指定旧文件和新目录。
