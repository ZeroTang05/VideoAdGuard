<h1 align="center">VideoAdGuard</h1>

<p align="center">
  <img src="icons/icon128.png" alt="VideoAdGuard 图标" width="96" />
</p>

<p align="center">
  <strong>让 B 站视频里的植入广告、疑似 AI 文案和疑似 AI 评论更容易处理。</strong>
</p>

<p align="center">
  <strong><a href="https://vag.xiaobaozi.cn/">项目官网 · vag.xiaobaozi.cn</a></strong>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-v2.0.1-blue" />
  <img alt="license" src="https://img.shields.io/badge/license-GPL--2.0-green" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white" />
  <img alt="Bilibili" src="https://img.shields.io/badge/platform-Bilibili-fb7299" />
</p>

<p align="center">
  <a href="#功能展示">功能展示</a> ·
  <a href="#安装">安装</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#三类反馈">三类反馈</a> ·
  <a href="https://videoadguard.xiaobaozi.cn/guide/">使用教程</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/videoadguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/">
    <img src="https://img.shields.io/badge/Microsoft%20Edge-0078D4?style=for-the-badge&logo=Microsoft-edge&logoColor=white" alt="安装 Edge 扩展">
  </a>
  <a href="https://chromewebstore.google.com/detail/videoadguard/nmkkpflniidbbodhjhjaijadbccidbgi/">
    <img src="https://img.shields.io/badge/Google%20Chrome-EEDD82?style=for-the-badge&logo=GoogleChrome&logoColor=red" alt="安装 Chrome 扩展">
  </a>
  <a href="https://addons.mozilla.org/zh-CN/firefox/addon/videoadguard/">
    <img src="https://img.shields.io/badge/Firefox-FF7139?style=for-the-badge&logo=Firefox-Browser&logoColor=white" alt="安装 Firefox 扩展">
  </a>
</p>

https://github.com/user-attachments/assets/e0c67cae-95e4-49bf-9cf4-72d201c9a7f4

<details>
  <summary>查看 GIF 兼容预览</summary>

<p align="center">
    <img src="docs/assets/demo.gif" alt="VideoAdGuard 演示动画" width="480" />
  </p>
</details>

<p align="center">
  <strong>如果 VideoAdGuard 帮你减少了重复跳广告和内容筛选的操作，欢迎点一个 Star，让更多 B 站用户找到它。</strong>
</p>

> VideoAdGuard 是一款面向 B 站的浏览器扩展。它会识别视频中的植入广告，在进度条上标记广告区间并提供跳过操作，同时提供视频 AI 文案标注和 AI 评论屏蔽功能。

## 功能展示

### 实际效果

| 视频卡片 | 视频播放页 |
| :---: | :---: |
| <img src="docs/assets/case1.png" alt="B 站视频卡片左上角显示植入广告标签" width="393" /><br/>浏览视频时，卡片上会标出已检测到的植入广告。 | <img src="docs/assets/case2.png" alt="B 站播放页显示 AI 感评分、广告区间和跳过广告按钮" width="393" /><br/>打开视频后，可在进度条上查看广告区间，也可在视频信息栏查看 AI 感评分。 |

### 反馈示意

<table>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/assets/readme-ad-feedback.png" alt="广告反馈教程。操作步骤与播放器并排，下方说明直接反馈和调整区间后提交的区别" width="100%" />
      <br/><strong>广告检测与跳过</strong>
      <br/>识别植入广告，在播放器和进度条上标记区间，支持跳过、调整和反馈。
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-script-feedback.png" alt="点击修改打开文案标注菜单，选择标签后立即更新" width="89.17%" />
      <br/><strong>视频 AI 文案</strong>
      <br/>在视频信息区域提交「疑似 AI 文案」或「非 AI 文案」标注。
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-comment-feedback.png" alt="点击评论右侧的 ⋯ 打开菜单，选择疑似 AI 评论后折叠该作者的评论" width="100%" />
      <br/><strong>AI 评论屏蔽</strong>
      <br/>从 B 站原生评论菜单提交「疑似 AI 评论」，评论会立即折叠。
    </td>
  </tr>
</table>

## 为什么使用它

- **跳过植入广告**：分析视频字幕，定位广告区间，支持手动跳过和自动跳过。
- **识别无字幕视频**：可选用 Groq Whisper 识别音频，再进行广告检测。
- **本地即时反馈**：广告区间、AI 文案标注和 AI 评论屏蔽都会先在页面上立即生效。
- **社区共享结果**：检测结果和用户反馈会在后台同步，减少重复识别和重复提交。
- **模型选择自由**：支持 OpenAI 兼容、Anthropic 兼容、System One 和自定义 Fetch 接口，也支持本地 Ollama、LM Studio、vLLM 等模型。
- **保留控制权**：广告检测、AI 文案检测和 AI 评论屏蔽分别提供独立开关。
- **UP 主白名单**：可以将信任的 UP 主加入白名单，跳过对其视频的检测。

## 安装

### 浏览器扩展

| 浏览器         | 安装入口                                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| Microsoft Edge | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/videoadguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/) |
| Google Chrome  | [Chrome Web Store](https://chromewebstore.google.com/detail/videoadguard/nmkkpflniidbbodhjhjaijadbccidbgi/)      |
| Firefox        | [Firefox Add-ons](https://addons.mozilla.org/zh-CN/firefox/addon/videoadguard/)                                  |

### 设置界面

<p align="center">
  <img src="docs/assets/setting.png" alt="VideoAdGuard 扩展设置，包括检测开关、模型配置和语音识别" width="320" />
</p>

## 快速开始

1. 安装浏览器扩展，点击浏览器工具栏中的 VideoAdGuard 图标。
2. 选择模型接口，填写对应 API 密钥和模型名称。
3. 打开 B 站视频。插件会根据当前开关执行广告检测、视频 AI 文案检测和 AI 评论屏蔽。
4. 检测到广告后，播放器右下角会出现「跳过广告」，进度条上会显示广告区间。

插件会自动注册当前安装的签名身份，用于查询社区缓存和提交共享反馈。

完整界面说明请查看[使用教程](https://videoadguard.xiaobaozi.cn/guide/)。

## 三类反馈

### 广告检测

- 检测完成后，播放器右下角会出现「跳过广告」按钮。
- 进度条上的红色区间可以点击启用或停用，也可以拖动边缘调整起止时间，拖动中间移动整段区间。
- 直接点击右下角的「✗」会提交不准确反馈。
- 调整广告区间后再点击「✗」，会提交修正后的时间段，供社区复用。

### 视频 AI 文案

- 在视频信息区域点击「标注」。
- 选择「疑似 AI 文案」或「非 AI 文案」。标注会立即显示，云端同步在后台完成。
- 再次点击「修改」可以覆盖当前分 P 的标注。

### AI 评论

- 在 B 站视频评论区打开目标评论右侧的「⋯」菜单。
- 点击「疑似 AI 评论」，该作者的评论会立即在本机折叠。
- 扩展会提交所选评论的编号、作者 UID 和原文。TXY 后端核对 B 站原文并通过模型复核后，立即将作者加入共享名单。

三类反馈都会先更新页面，网络请求在后台完成。

## 最近更新

- **v2.0.1**
  - 共享缓存与反馈统一接入自建 TXY 网关，采用本地 P-256 安装签名鉴权并兼容 Cloudflare Worker 历史归档。
  - AI 评论共享举报改为服务端独立向 B 站核对原文、昵称与账号 LV 等级，经模型复核通过后发布共享名单，并拆分细化扩展内的功能开关。
- **v2.0.0**
  - B 站视频卡片支持展示广告标签和 AI 感评分，播放页支持手动标注视频文案。
  - 从 B 站评论菜单标记「疑似 AI 评论」，立即折叠该作者的评论。
  - 广告检测和 AI 检测可分别开关。无字幕视频可让广告检测和 AI 文案检测共用一次 Groq Whisper 转录。
  - 广告检测与 AI 文案结果按分 P 缓存。播放器重新加载后会恢复广告区间和跳过控件。
  - 广告、文案和评论反馈即时生效，后台同步。API 密钥加密保存在本地，并新增图文使用教程。
- **v1.4.3**：新增 System One 模型支持，适配更多 B 站视频页面。
- **v1.4.0**：新增云端共享检测结果和用户反馈。
- **v1.3.0**：重构 LLM 模块，支持更多模型和 Coding Plan。
- **v1.2.9 - v1.2.11**：支持手动控制广告区间，修复已知问题。

## API 配置

插件需要配置大语言模型 API 才能执行视频 AI 文案检测和广告检测。模型能力会影响检测结果，建议使用支持长文本理解的模型。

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

音频识别用于无字幕视频检测，目前支持 Groq 的 Whisper 模型。API 密钥只保存在本地配置中，不会传输给 VideoAdGuard 服务端。

如果使用 Groq API，需要满足其网络访问条件，也可以在设置中启用官方接口失败后的代理选项。

</details>

## 隐私与数据

- API 密钥只保存在本地，不会上传到 VideoAdGuard 服务端。
- 云端共享服务只接收检测结果和用户主动提交的反馈所需数据。
- 共享评论举报会把所选评论原文交给服务端配置的模型复核，新增举报通过复核后发布相应作者 UID。旧版已发布的作者名单沿用。
- 使用本地 Ollama、LM Studio 或 vLLM 时，字幕和音频可以留在本机处理。
- 详细说明请查看[隐私政策](https://videoadguard.xiaobaozi.cn/privacy/)。

## 自行构建与自建共享后端

### 自行构建扩展

```bash
git clone https://github.com/ZeroTang05/VideoAdGuard.git
cd VideoAdGuard
npm install
npm run build
```

构建产物会生成在 `builds/` 目录中。执行 `npm run pack:source` 可生成用于插件商店审核的纯净源代码压缩包。

### 自建 / 众包共享后端

共享缓存网关与 AI 评论复核后端已拆分为独立仓库：[**ZeroTang05/VideoAIGuard-backend**](https://github.com/ZeroTang05/VideoAIGuard-backend)（内置 LMDB，无外部数据库依赖，1 核 512 MB 内存的 VPS 即可通过 Docker Compose 快速部署）。

部署并配置 HTTPS 反向代理后，打开浏览器扩展弹窗底部的 **「共享后端」**，填入你的节点地址（支持自定义域名与端口，例如 `https://vag-api.example.com`、`https://vag-api.example.com:8443` 或本机调试 `http://127.0.0.1:8787`），点击 **「测试连接」** 即可切换使用。完整部署步骤、环境变量和反向代理配置请查看 [VideoAIGuard-backend 仓库](https://github.com/ZeroTang05/VideoAIGuard-backend)。

## 贡献与反馈

- [GitHub 仓库](https://github.com/ZeroTang05/VideoAdGuard)
- [提交 Issue](https://github.com/ZeroTang05/VideoAdGuard/issues)
- [VideoAdGuard 使用教程](https://videoadguard.xiaobaozi.cn/guide/)

提交问题时，请附上浏览器版本、插件版本，以及浏览器开发者工具 Console 中的错误日志或截图。

<details>
  <summary>查看后端 API 请求位置</summary>

<p align="center">
    <img src="https://imgbed.xiaobaozi.cn/file/blog/插件管理界面.webp" alt="在浏览器开发者工具中查看后端 API 请求" width="760" />
  </p>
</details>

### 贡献者

<a href="https://github.com/ZeroTang05/VideoAdGuard/contributors">
  <img src="https://contrib.rocks/image?repo=ZeroTang05/VideoAdGuard" alt="VideoAdGuard 贡献者" />
</a>

### 致谢

感谢 [LINUX DO 社区](https://linux.do/) 对 VideoAdGuard 的支持。

## License

本项目采用 [GPL-2.0](./LICENSE) 许可证开源。

## Star History

<a href="https://www.star-history.com/?type=date&repos=ZeroTang05%2Fvideoadguard">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=ZeroTang05/videoadguard&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=ZeroTang05/videoadguard&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=ZeroTang05/videoadguard&type=date&legend=top-left" />
 </picture>
</a>
