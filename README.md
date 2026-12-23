<h1 align="center">VideoAIGuard</h1>

<p align="center">
  <img src="icons/icon128.png" alt="VideoAIGuard 图标" width="96" />
</p>

<p align="center">
  <strong>面向 B 站、抖音与小红书网页端的开源 AI 内容治理浏览器扩展。</strong>
</p>

<p align="center">
  <strong><a href="https://vag.xiaobaozi.cn/">项目官网 · vag.xiaobaozi.cn</a></strong> ·
  <strong><a href="https://vag-api.xiaobaozi.cn/reviews">实时审核看板</a></strong>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-v2.0.4-blue" />
  <img alt="license" src="https://img.shields.io/badge/license-GPL--2.0-green" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white" />
  <img alt="Bilibili" src="https://img.shields.io/badge/Bilibili-支持-fb7299" />
  <img alt="Douyin" src="https://img.shields.io/badge/抖音-评论与主页-18181b" />
  <img alt="Xiaohongshu" src="https://img.shields.io/badge/小红书-评论与主页-ff2442" />
</p>

<p align="center">
  <a href="#功能展示">功能展示</a> ·
  <a href="#安装">安装</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#反馈机制">反馈机制</a> ·
  <a href="https://vag.xiaobaozi.cn/guide/">使用教程</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/videoaiguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/">
    <img src="https://img.shields.io/badge/Microsoft%20Edge-0078D4?style=for-the-badge&logo=Microsoft-edge&logoColor=white" alt="安装 Edge 扩展">
  </a>
  <a href="https://chromewebstore.google.com/detail/videoaiguard/nmkkpflniidbbodhjhjaijadbccidbgi/">
    <img src="https://img.shields.io/badge/Google%20Chrome-EEDD82?style=for-the-badge&logo=GoogleChrome&logoColor=red" alt="安装 Chrome 扩展">
  </a>
  <a href="https://addons.mozilla.org/zh-CN/firefox/addon/videoaiguard/">
    <img src="https://img.shields.io/badge/Firefox-FF7139?style=for-the-badge&logo=Firefox-Browser&logoColor=white" alt="安装 Firefox 扩展">
  </a>
</p>

<p align="center">
  <strong>如果 VideoAIGuard 帮你高效辨别 AI 文案并净化了评论区，欢迎点一个 Star，让更多 B 站用户找到它。</strong>
</p>

> VideoAIGuard 是一款面向 B 站、抖音与小红书网页端的 AI 内容治理浏览器扩展。在 B 站提供视频 AI 文案评分与标注，在三平台统一提供**突破平台黑名单人数上限的本地十万级外部黑名单**与 **AI 复核社区共享屏蔽池**，帮你快速筛出好内容、长久保持评论区清爽。

## 功能展示

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-script-feedback.png" alt="点击修改打开文案标注菜单，选择标签后立即更新" width="89.17%" />
      <br/><strong>视频 AI 文案检测与标注</strong>
      <br/>分析视频标题、简介与字幕给出 AI 感评分，支持在视频信息区提交「疑似 AI 文案」或「非 AI 文案」标注。
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-comment-feedback.png" alt="点击评论右侧的 ⋯ 打开菜单，选择疑似 AI 评论后折叠该作者的评论" width="100%" />
      <br/><strong>AI 评论识别与屏蔽</strong>
      <br/>从 B 站原生评论菜单提交「疑似 AI 评论」，本机立即折叠该作者评论，并由服务端复核后同步至共享名单。
    </td>
  </tr>
</table>

## 三平台能力与治理流程

| 平台 | 视频 AI 文案评分 | 评论区三分类屏蔽 | 个人主页三分类屏蔽 | 十万级本机外部黑名单 | 社区共享屏蔽池 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **B 站**（`bilibili.com`） | ✅ | ✅ 评论右侧「⋯」 | ✅ 主页右上角「⋯」 | ✅ | ✅ |
| **抖音**（`douyin.com`） | — | ✅ 评论右侧「⋯」 | ✅ 主页右上角「⋯」 | ✅ | ✅ |
| **小红书**（`xiaohongshu.com`） | — | ✅ 评论右侧「⋯」 | ✅ 主页右上角「⋯」 | ✅ | ✅ |

```mermaid
flowchart LR
  A["点击标记<br/>AI / 广告号 / 诈骗引流"] --> B["零延迟写入本机<br/>十万级外部黑名单"]
  B --> C["当前页面立即隐藏<br/>不占平台原生拉黑上限"]
  B -. "开启共享屏蔽池时异步上报" .-> D["共享后端审核<br/>平台专属模型复核 / 双人仲裁"]
  D --> E["写入社区共享屏蔽池<br/>并同步至实时审核看板"]
```

## 为什么使用它

- **突破平台黑名单上限（十万级外部黑名单）**：不占用 B 站（1000 人上限）、抖音、小红书原生拉黑名额，本地可容纳 10 万+ 屏蔽账号，并在独立高级设置页支持按平台检索、一键解封与 JSON 导入/导出备份。
- **三平台评论与主页治理**：在 B 站、抖音、小红书评论区及个人主页原生菜单中一键标记 AI 账号、广告号或诈骗引流，本机零延迟隐藏，并由社区 AI 复核后同步至全网共享屏蔽池。
- **视频 AI 文案评分**：分析 B 站视频标题、简介与字幕内容，在首页卡片与播放页展示三档 AI 感评分和社区标注。
- **识别无字幕视频**：可选用 Groq Whisper 转录音频，再进行视频 AI 文案分析。
- **社区共享与众包**：检测评分、文案标注与三平台屏蔽名单均在后台静默同步，并开放[实时共享审核数据看板](https://vag-api.xiaobaozi.cn/reviews)与开源后端。
- **模型与后端自由**：支持 OpenAI 兼容、Anthropic 兼容、System One 与本地模型（Ollama / LM Studio / vLLM），并可在高级设置页自由配置多个主用/备用共享后端。
- **保留完全控制权**：高级设置页提供分平台屏蔽开关、封面角标开关、共享屏蔽池（上传+下载）总开关、B 站官方 AI 后台巡检开关及 UP 主白名单管理。

## 安装

### 浏览器扩展

| 浏览器         | 安装入口                                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| Microsoft Edge | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/videoaiguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/) |
| Google Chrome  | [Chrome Web Store](https://chromewebstore.google.com/detail/videoaiguard/nmkkpflniidbbodhjhjaijadbccidbgi/)      |
| Firefox        | [Firefox Add-ons](https://addons.mozilla.org/zh-CN/firefox/addon/videoaiguard/)                                  |

## 快速开始

1. 安装浏览器扩展，点击浏览器工具栏中的 VideoAIGuard 图标打开设置。
2. 选择模型接口，填写对应 API 密钥和模型名称。
3. 打开 B 站首页或视频播放页，扩展会根据当前开关执行视频 AI 文案检测与 AI 评论屏蔽。
4. 在视频信息栏可直接查看 AI 感评分或提交人工标注，在评论区「⋯」菜单可一键折叠疑似 AI 评论。

插件会自动注册当前安装的签名身份，用于查询社区缓存和提交共享反馈。

完整界面说明请查看[使用教程](https://vag.xiaobaozi.cn/guide/)。

## 反馈机制

### 视频 AI 文案

- 在视频信息区域点击「标注」。
- 选择「疑似 AI 文案」或「非 AI 文案」。标注会立即显示，云端同步在后台完成。
- 再次点击「修改」可以覆盖当前分 P 的标注。

### 评论与账号治理（B 站 / 抖音 / 小红书）

- 在三平台评论区「⋯」或个人主页右上角原生举报菜单中，按类别选择「标记 AI 评论/账号」「标记广告号」或「标记诈骗引流」，该账号会立即写入你的**本地外部黑名单**并实时隐藏（不占用平台原生拉黑上限）。
- 扩展随后异步将页面上的评论/主页画像与账号信息提交至共享后端：B 站自动执行白名单硬保护（当前视频 UP 主 / LV6 / 粉丝 > 100），再经对应平台专属大模型复核或 2 名独立用户仲裁后发布至对应平台的社区共享屏蔽池。
- 在独立扩展设置页中，可随时查看三平台本机外部黑名单、按 ID 搜索解封、导入/导出 JSON 备份以及管理主备共享后端。

所有反馈都会先更新当前页面，网络请求在后台完成。

## 最近更新

- **v2.0.4**
  - **三平台评论与个人主页治理**：完整支持 B 站、抖音与小红书网页端评论区及个人主页右上角原生菜单的三分类标记（AI 评论/账号、广告号、诈骗引流），点击后本机零延迟隐藏；支持客户端直报页面元信息，并修复抖音评论首屏索引竞态与推荐流作品 ID 提取问题。
  - **独立高级设置页与十万级外部黑名单**：新增扩展独立设置页，提供三平台十万级本机外部黑名单管理（搜索、添加、单条解封、JSON 导入导出备份）、UP 主白名单管理、多源主备共享节点配置与社区众包指南。
  - **精细化功能偏好与封面角标修复**：高级设置页新增封面角标独立开关、B 站/抖音/小红书分平台评论屏蔽开关、社区共享屏蔽池（上传与下载）总开关、B 站官方 AI 后台巡检开关与调试日志开关；修复 B 站默认动态页与 BewlyBewly 动态页封面角标定位（#53）。
  - **品牌与开源文档同步**：全面迁移至 `VideoAIGuard` GitHub 组织，更新官网、使用教程、隐私政策与多平台 README。
- **v2.0.3**
  - **B 站官方 AI 账号标识联动与低频自动巡检**：支持识别 B 站空间官方「疑为 AI 账号」标记（`sys_notice.id === 78`）；前端在开启 AI 评论屏蔽时采用极保守防风控策略（仅查 LV0～LV3、单并发 4 秒间隔、单页最多 6 个、7 天本地缓存、遇限流立即熔断 30 分钟）低频巡检评论区，命中后本机即时屏蔽并交由后端独立复核（沿用白名单硬保护）写入共享池；手动举报 AI 评论命中官方标识时走零成本直通通道。
  - **AI 文案评分三档配色优化**：将播放页与首页卡片 AI 感评分调整为 0～59 分灰色（低干扰）、60～79 分黄色（可能为 AI）、80～100 分粉色（高概率 AI）。
  - **全量功能开关严格绑定**：扩展后台与前端页面统一收紧各检测与屏蔽模块的开关校验，关闭对应开关即立即停止请求、巡检与处理，并在途结果自动丢弃。
- **v2.0.2**
  - **多源主备共享后端与 `/health` 探活**：支持在设置页添加、切换与测试多个主用/备用共享后端（官方默认主用 TXY + 备用 Cloudflare），读取按主备顺序回退，上传并行同步至全部节点，前后端统一使用标准 `GET /health` 探活。
  - **三分类评论标记与共享白名单保护**：B 站评论原生菜单拆分为「标记 AI 评论」「标记广告号」「标记诈骗引流」三项，点击后零延迟本机屏蔽，后台异步提交对应分类复核；后端自动豁免视频 UP 主、LV6 满级用户及粉丝数超过 100 的账号进入共享屏蔽池。
  - **AI 文案评分标准升级至 v4**：替换旧版低区分度规则，引入翻案腔、高度同构三连、高频对称短句、同义重命名、欧化翻译腔与衔接连环等实证特征，并提升缓存标准版本号触发重新评分。
  - **稳定性与界面优化**：修复原版 B 站视频页提前修改 DOM 导致的顶部导航栏/搜索框水合丢失问题；弹窗内全部 `i` 信息图标支持悬浮与点击双触发；全面更名为 **VideoAIGuard** 并将共享后端独立拆分至 [VideoAIGuard-server](https://github.com/VideoAIGuard/server)，新增商店审核用纯净源码打包脚本 `npm run pack:source`。
- **v2.0.1**
  - 共享缓存与反馈统一接入自建网关，采用本地 P-256 安装签名鉴权并支持社区自建与自由切换后端节点。
  - AI 评论共享举报升级为服务端独立向 B 站核对原文、昵称与账号 LV 等级，经模型复核通过后发布共享名单，并细化扩展内功能开关。
- **v2.0.0**
  - B 站视频卡片与播放页支持展示 AI 感评分与人工标注，支持手动提交和修改视频 AI 文案标签。
  - 从 B 站评论菜单标记「疑似 AI 评论」，立即折叠该作者的评论并同步社区复核。
  - 支持无字幕视频通过 Groq Whisper 音频转录完成 AI 文案检测，检测结果按分 P 缓存。
  - 文案和评论反馈即时生效、后台同步，API 密钥加密保存在本地，并新增图文使用教程。
- **v1.4.3**：新增 System One 模型支持，适配更多 B 站视频页面。
- **v1.4.0**：新增云端共享检测结果和用户反馈。
- **v1.3.0**：重构 LLM 模块，支持更多主流模型与 Coding Plan 接口。

## API 配置

插件需要配置大语言模型 API 才能执行视频 AI 文案检测。模型能力会影响检测准确度，建议使用支持长文本理解的模型。

| 接口类型       | 适用服务                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| OpenAI 兼容    | OpenAI、智谱 AI、MiniMax、Kimi、DeepSeek、硅基流动、阿里云百炼、火山方舟、阶跃星辰、百度千帆、302.AI 等 |
| Anthropic 兼容 | Claude、智谱 AI、MiniMax、腾讯云、阿里云、火山引擎、百度千帆等                                          |
| System One     | TypeSafe、Vercel AI Gateway、OpenCode Console、火山方舟、Modelink、Right Code                           |
| 自定义 Fetch   | Ollama、LM Studio、vLLM、llama.cpp、LocalAI、Xinference、FastChat、Jan、One API 等                      |

使用本地 Ollama 等模型时，如果遇到跨域问题，可以设置 `OLLAMA_ORIGINS=*`。

<details>
  <summary>查看 System One 服务商和音频识别配置</summary>

### System One

在 SDK 下拉菜单选择 **System One**，再选择基础地址并填写对应服务商的 API 密钥和模型名称。

| 服务商            | 基础地址                                       | 默认模型                        | 接口资料                                                                                   |
| ----------------- | ---------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------ |
| TypeSafe          | `https://api.typesafe.ai/v1`                 | `jev-latest`                  | [官方接口](https://docs.typesafe.ai/api/system-one)                                         |
| Vercel AI Gateway | `https://ai-gateway.vercel.sh/typesafe/v1`   | `typesafe-ai/jev`             | [兼容接口](https://vercel.com/docs/ai-gateway/sdks-and-apis/typesafe)                       |
| OpenCode Zen      | `https://opencode.ai/inference/systemone/v1` | `jev-1.13`                    | [模型与接口](https://opencode.ai/v2/docs/console/models/)                                   |
| 火山方舟          | `https://ark.cn-beijing.volces.com/api/v1`   | `doubao-seed-2-1-lite-260915` | [System One 接口](https://console.volcengine.com/ark/region:cn-beijing/docs/system-one-api) |
| Modelink          | `https://api.qnaigc.com/v1`                  | `jev-latest`                  | [Jev 接口](https://docs.modelink.ai/models-capabilities/model-jev)                          |
| Right Code        | `https://www.rightapi.ai/v1`                 | `jev-latest`                  | [Jev 接口](https://docs.right.codes/docs/rc_jev/)                                           |

### 音频识别 API

音频识别用于无字幕视频的文案分析，目前支持 Groq 的 Whisper 模型。API 密钥只保存在本地配置中，不会传输给 VideoAIGuard 服务端。

如果使用 Groq API，需要满足其网络访问条件，也可以在设置中启用官方接口失败后的代理选项。

</details>

## 隐私与数据

- API 密钥只保存在本地加密存储中，不会上传到 VideoAIGuard 服务端。
- 可在高级设置页随时关闭「参与社区共享屏蔽池（上传与下载）」，关闭后仅使用本机外部黑名单，既不拉取共享名单，也不向云端上传任何标记记录。
- 开启共享屏蔽池时，主动标记的评论原文或主页公开画像会提交至共享后端复核，通过复核或双人仲裁后发布对应平台账号标识。
- 使用本地 Ollama、LM Studio 或 vLLM 时，字幕和音频可以留在本机处理。
- 详细说明请查看[隐私政策](https://vag.xiaobaozi.cn/privacy/)。

## 自行构建与自建共享后端

### 自行构建扩展

```bash
git clone https://github.com/VideoAIGuard/plugin.git
cd plugin
npm install
npm run build
```

构建产物会生成在 `builds/` 目录中。执行 `npm run pack:source` 可生成用于插件商店审核的纯净源代码压缩包。

### 自建 / 众包共享后端

共享缓存网关与 AI 评论复核后端已拆分为独立仓库：[**VideoAIGuard/server**](https://github.com/VideoAIGuard/server)（内置 LMDB，无外部数据库依赖，1 核 512 MB 内存的 VPS 即可通过 Docker Compose 快速部署）。

部署并配置 HTTPS 反向代理后，打开浏览器扩展弹窗底部的 **「共享后端」**，可将自建节点添加为主用或备用（支持自定义域名与端口，例如 `https://vag-api.example.com`、`https://vag-api.example.com:8443` 或本机调试 `http://127.0.0.1:8787`）。读取优先访问主用节点并在未命中或失败时回退备用，上传默认并行同步至全部已配置节点。完整部署步骤请查看 [VideoAIGuard-server 仓库](https://github.com/VideoAIGuard/server)。

## 贡献与反馈

- [GitHub 仓库](https://github.com/VideoAIGuard/plugin)
- [提交 Issue](https://github.com/VideoAIGuard/plugin/issues)
- [VideoAIGuard 使用教程](https://vag.xiaobaozi.cn/guide/)

提交问题时，请附上浏览器版本、插件版本，以及浏览器开发者工具 Console 中的错误日志或截图。

<details>
  <summary>查看后端 API 请求位置</summary>

<p align="center">
    <img src="https://imgbed.xiaobaozi.cn/file/blog/插件管理界面.webp" alt="在浏览器开发者工具中查看后端 API 请求" width="760" />
  </p>
</details>

### 贡献者

<a href="https://github.com/VideoAIGuard/plugin/contributors">
  <img src="https://contrib.rocks/image?repo=VideoAIGuard/plugin" alt="VideoAIGuard 贡献者" />
</a>

### 致谢

感谢 [LINUX DO 社区](https://linux.do/) 对 VideoAIGuard 的支持。

## License

本项目采用 [GPL-2.0](./LICENSE) 许可证开源。

## Star History

<a href="https://www.star-history.com/?type=date&repos=VideoAIGuard%2Fplugin">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=VideoAIGuard/plugin&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=VideoAIGuard/plugin&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=VideoAIGuard/plugin&type=date&legend=top-left" />
 </picture>
</a>
