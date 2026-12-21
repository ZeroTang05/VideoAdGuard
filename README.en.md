<h1 align="center">VideoAIGuard</h1>

<p align="center">
  <img src="icons/icon128.png" alt="VideoAIGuard icon" width="96" />
</p>

<p align="center">
  <strong>Detect and manage suspected AI-written video scripts and AI-generated comments on Bilibili.</strong>
</p>

<p align="center">
  <strong><a href="https://vag.xiaobaozi.cn/">Project website · vag.xiaobaozi.cn</a></strong>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-v2.0.3-blue" />
  <img alt="license" src="https://img.shields.io/badge/license-GPL--2.0-green" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white" />
  <img alt="Bilibili" src="https://img.shields.io/badge/platform-Bilibili-fb7299" />
</p>

<p align="center">
  <a href="#feature-overview">Feature overview</a> ·
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#sending-feedback">Sending feedback</a> ·
  <a href="https://vag.xiaobaozi.cn/guide/">User guide</a> ·
  <a href="README.md">中文</a>
</p>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/videoaiguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/">
    <img src="https://img.shields.io/badge/Microsoft%20Edge-0078D4?style=for-the-badge&logo=Microsoft-edge&logoColor=white" alt="Install the Edge extension">
  </a>
  <a href="https://chromewebstore.google.com/detail/videoaiguard/nmkkpflniidbbodhjhjaijadbccidbgi/">
    <img src="https://img.shields.io/badge/Google%20Chrome-EEDD82?style=for-the-badge&logo=GoogleChrome&logoColor=red" alt="Install the Chrome extension">
  </a>
  <a href="https://addons.mozilla.org/firefox/addon/videoaiguard/">
    <img src="https://img.shields.io/badge/Firefox-FF7139?style=for-the-badge&logo=Firefox-Browser&logoColor=white" alt="Install the Firefox extension">
  </a>
</p>

<p align="center">
  <strong>If VideoAIGuard helps you identify AI-generated scripts and keep Bilibili comment sections clean, star the project to help other viewers find it.</strong>
</p>

> VideoAIGuard is an AI content detection browser extension for Bilibili. It analyzes video titles, descriptions, subtitles, and transcripts to score AI-written scripts, displays community labels on video cards and watch pages, and filters suspected AI-generated comments.

## Feature overview

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-script-feedback.png" alt="Open the script label menu and select a label to update it immediately" width="89.17%" />
      <br/><strong>AI-written video scripts</strong>
      <br/>Score video scripts with your chosen model and label a video as suspected AI-written or non-AI-written from the video information area.
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-comment-feedback.png" alt="Open the comment menu and mark a suspected AI comment to collapse the author's comments" width="100%" />
      <br/><strong>AI comment filtering</strong>
      <br/>Mark a suspected AI comment from Bilibili's comment menu to collapse it immediately and submit it for community review.
    </td>
  </tr>
</table>

## Why use VideoAIGuard?

- **Score AI-written video scripts.** Analyze video titles, descriptions, and subtitles to show AI writing scores and community badges on video cards and watch pages.
- **Handle videos without subtitles.** Enable Groq Whisper to transcribe audio before running AI script analysis.
- **Filter AI comments immediately.** Mark suspected AI comments directly from Bilibili's native menu to collapse them locally and share verified accounts with the community.
- **See feedback take effect immediately.** Script labels and comment filtering update the page right away while syncing in the background.
- **Reuse community results.** Shared cache and verified feedback sync automatically to reduce repeat analysis and duplicate reports.
- **Choose your model.** Supports OpenAI-compatible, Anthropic-compatible, System One, and custom Fetch endpoints, including local models through Ollama, LM Studio, and vLLM.
- **Stay in control.** Toggle each detection module independently and allowlist trusted creators to skip analysis on their videos.

## Install

### Browser extension

| Browser | Install from |
| --- | --- |
| Microsoft Edge | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/videoaiguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/) |
| Google Chrome | [Chrome Web Store](https://chromewebstore.google.com/detail/videoaiguard/nmkkpflniidbbodhjhjaijadbccidbgi/) |
| Firefox | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/videoaiguard/) |

## Quick start

1. Install the extension and click the VideoAIGuard icon in the browser toolbar.
2. Select a model API and enter its API key and model name.
3. Open a Bilibili feed or video watch page. AI script detection and AI comment filtering run according to your settings.
4. Check AI script scores or submit manual labels in the video information area, and collapse suspected AI comments from the comment **⋯** menu.

The extension automatically registers its installation signing identity to access shared results and submit community feedback.

For a walkthrough of the interface, see the [user guide](https://vag.xiaobaozi.cn/guide/).

## Sending feedback

### AI-written video scripts

- Click **Label** (标注) in the video information area.
- Select **Suspected AI-written** (疑似 AI 文案) or **Non-AI-written** (非 AI 文案). The label appears immediately, and the submission syncs in the background.
- Click **Edit** (修改) to change the label for the current part of the video.

### Comment filtering (AI / Ad-spam / Scam)

- Open the **⋯** menu next to the comment you want to mark.
- Choose **Mark AI comment** (标记 AI 评论), **Mark ad account** (标记广告号), or **Mark scam/lure** (标记诈骗引流) to hide that author's comments immediately on your device.
- The extension submits the comment ID, author UID, category, and text asynchronously in the background. The shared backend independently verifies the original text, account level, follower count, bio, and jump links on Bilibili, protects whitelisted accounts (video uploader / LV6 / >100 followers) from entering the shared pool, and evaluates publication via category-specific review or two-user quorum.

All feedback updates the page immediately and syncs in the background.

## Recent updates

- **v2.0.3**
  - **Bilibili official AI account tag integration & low-rate background scanner**: Detects Bilibili's official suspected-AI account notice (`sys_notice.id === 78`). When AI comment filtering is enabled, the extension runs a conservative rate-limited scanner (LV0–LV3 only, serial 4s interval, max 6 new UIDs per video, 7-day local cache, automatic 30-minute circuit breaker on rate limits) that hides matched accounts locally and submits them for independent server-side verification (with whitelist protection) into the shared blocklist; manual AI comment reports carrying the official tag also fast-pass with zero LLM cost.
  - **Three-tier AI script score colors**: Updated watch-page and feed-card AI script score badges to gray (0–59), yellow (60–79), and pink (80–100) for clearer visual hierarchy.
  - **Strict per-feature toggle enforcement**: Tightened toggle guards across both content scripts and background request handlers so disabling any module immediately halts its network requests, scanning, and processing.
- **v2.0.2**
  - **Multi-source primary/backup backends & `/health` checks**: Configure, reorder, and test multiple primary and backup shared backends in settings (official default: primary TXY + backup Cloudflare). Reads fall back in order, uploads fan out to all configured nodes in parallel, and connectivity checks use standard `GET /health`.
  - **Three-category comment marking & shared whitelist protection**: Split Bilibili's native comment menu into AI comment, ad-spam account, and scam/lure account actions with instant local hiding and asynchronous server-side review; whitelisted accounts (video uploader, LV6, or >100 followers) are protected from entering the shared blocklist.
  - **AI script scoring criteria v4**: Replaced weak heuristics with empirically validated writing features (false-contrast patterns, isomorphic triplets, symmetric short sentences, synonym rotation, translation-ese, and over-smooth transitions) and bumped `AI_SCRIPT_CRITERIA_VERSION` to `4`.
  - **Fixes & branding**: Fixed Bilibili watch-page top navigation bar disappearing during Vue 2 SSR hydration; added hover + click popovers to all popup info icons; unified branding and store links under **VideoAIGuard**, extracted the backend into [VideoAIGuard-server](https://github.com/ZeroTang05/VideoAIGuard-server), and added `npm run pack:source` for store source reviews.
- **v2.0.1**
  - Unified shared cache and feedback through a self-hosted gateway with local P-256 installation signing and custom backend switching in extension settings.
  - Upgraded shared AI comment reports to verify original text, nickname, and Bilibili account level server-side before model review and publication, with finer feature toggles in the extension.
- **v2.0.0**
  - Bilibili video cards and watch pages show AI writing scores and community script labels, with one-click manual labeling on the watch page.
  - Mark a suspected AI comment from Bilibili's comment menu to collapse the author's comments immediately.
  - Added Groq Whisper audio transcription for videos without subtitles, with per-part result caching.
  - Script and comment feedback take effect immediately and sync in the background. API keys are encrypted locally, and the new user guide illustrates each feedback flow.
- **v1.4.3** adds System One model support and compatibility with more Bilibili video pages.
- **v1.4.0** adds shared detection results and user feedback.
- **v1.3.0** restructures the model integration to support more models and Coding Plans.

## API configuration

AI script detection requires a language model API. Choose a model that handles long text well for more reliable results.

| API type | Example providers |
| --- | --- |
| OpenAI-compatible | OpenAI, Zhipu AI, MiniMax, Kimi, DeepSeek, SiliconFlow, Alibaba Cloud Model Studio, Volcengine Ark, StepFun, Baidu AI Cloud Qianfan, 302.AI |
| Anthropic-compatible | Claude, Zhipu AI, MiniMax, Tencent Cloud, Alibaba Cloud, Volcengine, Baidu AI Cloud Qianfan |
| System One | TypeSafe, Vercel AI Gateway, OpenCode Console, Volcengine Ark, Modelink, Right Code |
| Custom Fetch | Ollama, LM Studio, vLLM, llama.cpp, LocalAI, Xinference, FastChat, Jan, One API |

For local models served by Ollama, you can set `OLLAMA_ORIGINS=*` if you run into cross-origin access errors.

<details>
  <summary>View System One providers and speech recognition settings</summary>

### System One

Select **System One** from the SDK menu. Choose the provider's base URL, then enter its API key and model name.

| Provider | Base URL | Default model | API documentation |
| --- | --- | --- | --- |
| TypeSafe | `https://api.typesafe.ai/v1` | `jev-latest` | [System One API](https://docs.typesafe.ai/api/system-one) |
| Vercel AI Gateway | `https://ai-gateway.vercel.sh/typesafe/v1` | `typesafe-ai/jev` | [Compatible API](https://vercel.com/docs/ai-gateway/sdks-and-apis/typesafe) |
| OpenCode Zen | `https://opencode.ai/inference/systemone/v1` | `jev-1.13` | [Models and APIs](https://opencode.ai/v2/docs/console/models/) |
| Volcengine Ark | `https://ark.cn-beijing.volces.com/api/v1` | `doubao-seed-2-1-lite-260915` | [System One API](https://console.volcengine.com/ark/region:cn-beijing/docs/system-one-api) |
| Modelink | `https://api.qnaigc.com/v1` | `jev-latest` | [Jev API](https://docs.modelink.ai/models-capabilities/model-jev) |
| Right Code | `https://www.rightapi.ai/v1` | `jev-latest` | [Jev API](https://docs.right.codes/docs/rc_jev/) |

### Speech recognition API

Enable Groq Whisper to transcribe videos without subtitles for AI script analysis. Your API key stays in the extension's local settings and is never sent to the VideoAIGuard server.

If your network cannot reach Groq directly, the extension settings let you use a proxy when the official endpoint fails.

</details>

## Privacy and data

- The extension stores API keys locally in encrypted storage and never sends them to the VideoAIGuard server.
- The shared service receives detection results and the data needed to process feedback you submit.
- The configured review model receives the reported comment text. Newly reported authors are published after model review approves them. Authors already published by the previous version are carried over.
- Subtitles and audio can be processed on your own device when you use a local model such as Ollama, LM Studio, or vLLM.
- See the [privacy policy](https://vag.xiaobaozi.cn/privacy/) for details.

## Build from source & self-host backend

### Build the extension

```bash
git clone https://github.com/ZeroTang05/VideoAdGuard.git
cd VideoAdGuard
npm install
npm run build
```

Build output is written to `builds/`. Run `npm run pack:source` to create a clean source archive for extension store reviews.

### Self-host / community-host a shared backend

The shared cache gateway and AI comment review backend live in a separate repository: [**ZeroTang05/VideoAIGuard-server**](https://github.com/ZeroTang05/VideoAIGuard-server) (embedded LMDB, no external database required, deployable via Docker Compose on a 1 vCPU / 512 MB VPS).

After placing your node behind an HTTPS reverse proxy, open the extension popup, scroll to **Shared Backends**, and add your node as primary or backup (supports custom HTTPS ports such as `https://vag-api.example.com:8443` or local `http://127.0.0.1:8787`). Reads query the primary backend first and fall back to backups on miss or failure, while uploads fan out to all configured nodes in parallel. See the [VideoAIGuard-server repository](https://github.com/ZeroTang05/VideoAIGuard-server) for full deployment instructions.

## Contributing and feedback

- [GitHub repository](https://github.com/ZeroTang05/VideoAdGuard)
- [Report an issue](https://github.com/ZeroTang05/VideoAdGuard/issues)
- [VideoAIGuard user guide](https://vag.xiaobaozi.cn/guide/)

When reporting a problem, include your browser version, extension version, and any relevant console errors or screenshots from the browser developer tools.

<details>
  <summary>Find backend API requests</summary>

  <p align="center">
    <img src="https://imgbed.xiaobaozi.cn/file/blog/插件管理界面.webp" alt="Where to inspect backend API requests in browser developer tools" width="760" />
  </p>
</details>

### Contributors

<a href="https://github.com/ZeroTang05/VideoAdGuard/contributors">
  <img src="https://contrib.rocks/image?repo=ZeroTang05/VideoAdGuard" alt="VideoAIGuard contributors" />
</a>

## License

VideoAIGuard is open source under the [GPL-2.0 license](./LICENSE).

## Star History

<a href="https://www.star-history.com/#ZeroTang05/videoadguard&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=ZeroTang05/videoadguard&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=ZeroTang05/videoadguard&type=Date" />
    <img alt="VideoAIGuard Star History" src="https://api.star-history.com/svg?repos=ZeroTang05/videoadguard&type=Date" />
  </picture>
</a>
