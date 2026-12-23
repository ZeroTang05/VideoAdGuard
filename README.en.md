<h1 align="center">VideoAIGuard</h1>

<p align="center">
  <img src="icons/icon128.png" alt="VideoAIGuard icon" width="96" />
</p>

<p align="center">
  <strong>Open-source AI content governance browser extension for Bilibili, Douyin, and Xiaohongshu.</strong>
</p>

<p align="center">
  <strong><a href="https://vag.xiaobaozi.cn/">Project website · vag.xiaobaozi.cn</a></strong> ·
  <strong><a href="https://vag-api.xiaobaozi.cn/reviews">Live review dashboard</a></strong>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-v2.0.4-blue" />
  <img alt="license" src="https://img.shields.io/badge/license-GPL--2.0-green" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white" />
  <img alt="Bilibili" src="https://img.shields.io/badge/Bilibili-Full-fb7299" />
  <img alt="Douyin" src="https://img.shields.io/badge/Douyin-Comments%20%26%20Profiles-18181b" />
  <img alt="Xiaohongshu" src="https://img.shields.io/badge/Xiaohongshu-Comments%20%26%20Profiles-ff2442" />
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

> VideoAIGuard is an AI content governance browser extension for Bilibili, Douyin, and Xiaohongshu web clients. It scores AI-written video scripts on Bilibili, provides a local 100K+ external blocklist beyond platform block limits, and syncs a community-verified comment shield across all three platforms.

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

## Platform coverage & workflow

| Platform | AI script scoring | Comment 3-category blocking | Profile 3-category blocking | 100K+ local blocklist | Shared blocklist pool |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Bilibili** (`bilibili.com`) | ✅ | ✅ Comment `⋯` menu | ✅ Profile `⋯` menu | ✅ | ✅ |
| **Douyin** (`douyin.com`) | — | ✅ Comment `⋯` menu | ✅ Profile `⋯` menu | ✅ | ✅ |
| **Xiaohongshu** (`xiaohongshu.com`) | — | ✅ Comment `⋯` menu | ✅ Profile `⋯` menu | ✅ | ✅ |

```mermaid
flowchart LR
  A["Mark account<br/>AI / Ad-spam / Scam"] --> B["Instant local save<br/>100K+ external blocklist"]
  B --> C["Immediate hiding on page<br/>Bypasses platform limits"]
  B -. "Optional async upload" .-> D["Shared backend review<br/>Platform LLM / 2-user quorum"]
  D --> E["Published to shared pool<br/>Visible on live dashboard"]
```

## Why use VideoAIGuard?

- **100K+ local external blocklist.** Bypass platform block limits (e.g. Bilibili's 1,000-user cap) with search, one-click unblock, and JSON import/export in the dedicated Options page.
- **Cross-platform comment & profile governance.** Mark AI, ad-spam, or scam accounts from native comment and profile menus on Bilibili, Douyin, and Xiaohongshu with zero-latency local hiding.
- **Score AI-written video scripts.** Analyze Bilibili video titles, descriptions, and subtitles to show three-tier AI writing scores and community badges on video cards and watch pages.
- **Handle videos without subtitles.** Enable Groq Whisper to transcribe audio before running AI script analysis.
- **Transparent community sharing.** Shared results and verified accounts sync silently in the background, backed by an open [live review dashboard](https://vag-api.xiaobaozi.cn/reviews) and self-hostable server.
- **Choose your model & backend.** Supports OpenAI-compatible, Anthropic-compatible, System One, and local models (Ollama / LM Studio / vLLM), plus multi-origin primary/backup shared backends.
- **Granular control.** Dedicated Options page for per-platform toggles, card badge toggles, shared pool upload/download toggle, Bilibili official AI scanner toggle, and creator allowlist management.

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

### Comment & profile governance (Bilibili / Douyin / Xiaohongshu)

- Open the native **⋯** menu next to a comment or at the top-right of a user profile page on Bilibili, Douyin, or Xiaohongshu.
- Choose **Mark AI comment/account**, **Mark ad account**, or **Mark scam/lure** to hide that author immediately in your local external blocklist.
- When the community shared pool is enabled, the extension asynchronously submits the reported text or profile summary for platform-specific model review or two-user quorum (Bilibili enforces whitelist protection for video uploaders, LV6 users, and accounts with >100 followers).
- Manage your local external blocklist, JSON backups, per-platform toggles, and shared pool sync anytime in the dedicated Options page.

All feedback updates the page immediately and syncs in the background.

## Recent updates

- **v2.0.4**
  - **Cross-platform comment & profile governance**: Extended three-category marking (AI, ad-spam, scam/lure) to native comment and profile menus across Bilibili, Douyin, and Xiaohongshu with zero-latency local hiding, client-side metadata reporting, and fixes for Douyin comment reporting race conditions and feed content ID extraction.
  - **Dedicated Options page & 100K+ external blocklist**: Added a standalone Options page for managing the 100K+ local external blocklist (search, manual add, unblock, JSON backup/restore), creator allowlist, multi-origin shared backends, and crowdsourcing guide.
  - **Granular preferences & dynamic feed badge fixes**: Added independent toggles for feed card badges, per-platform comment blocking, community shared pool (upload & download), Bilibili official AI scanner, and debug logging; fixed dynamic feed card badge placement for default Bilibili and BewlyBewly layouts (#53).
  - **Organization & docs refresh**: Migrated repositories to the `VideoAIGuard` GitHub organization and updated the website, user guide, privacy policy, and READMEs.
- **v2.0.3**
  - **Bilibili official AI account tag integration & low-rate background scanner**: Detects Bilibili's official suspected-AI account notice (`sys_notice.id === 78`). When AI comment filtering is enabled, the extension runs a conservative rate-limited scanner (LV0–LV3 only, serial 4s interval, max 6 new UIDs per video, 7-day local cache, automatic 30-minute circuit breaker on rate limits) that hides matched accounts locally and submits them for independent server-side verification (with whitelist protection) into the shared blocklist; manual AI comment reports carrying the official tag also fast-pass with zero LLM cost.
  - **Three-tier AI script score colors**: Updated watch-page and feed-card AI script score badges to gray (0–59), yellow (60–79), and pink (80–100) for clearer visual hierarchy.
  - **Strict per-feature toggle enforcement**: Tightened toggle guards across both content scripts and background request handlers so disabling any module immediately halts its network requests, scanning, and processing.
- **v2.0.2**
  - **Multi-source primary/backup backends & `/health` checks**: Configure, reorder, and test multiple primary and backup shared backends in settings (official default: primary TXY + backup Cloudflare). Reads fall back in order, uploads fan out to all configured nodes in parallel, and connectivity checks use standard `GET /health`.
  - **Three-category comment marking & shared whitelist protection**: Split Bilibili's native comment menu into AI comment, ad-spam account, and scam/lure account actions with instant local hiding and asynchronous server-side review; whitelisted accounts (video uploader, LV6, or >100 followers) are protected from entering the shared blocklist.
  - **AI script scoring criteria v4**: Replaced weak heuristics with empirically validated writing features (false-contrast patterns, isomorphic triplets, symmetric short sentences, synonym rotation, translation-ese, and over-smooth transitions) and bumped `AI_SCRIPT_CRITERIA_VERSION` to `4`.
  - **Fixes & branding**: Fixed Bilibili watch-page top navigation bar disappearing during Vue 2 SSR hydration; added hover + click popovers to all popup info icons; unified branding and store links under **VideoAIGuard**, extracted the backend into [VideoAIGuard-server](https://github.com/VideoAIGuard/server), and added `npm run pack:source` for store source reviews.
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
- You can disable **Community shared blocklist (upload & download)** in Options at any time to stay 100% local with zero cloud uploads or downloads.
- When shared sync is enabled, only the reported comment text or public profile summary is submitted for review before publishing verified account IDs.
- Subtitles and audio can be processed on your own device when you use a local model such as Ollama, LM Studio, or vLLM.
- See the [privacy policy](https://vag.xiaobaozi.cn/privacy/) for details.

## Build from source & self-host backend

### Build the extension

```bash
git clone https://github.com/VideoAIGuard/plugin.git
cd plugin
npm install
npm run build
```

Build output is written to `builds/`. Run `npm run pack:source` to create a clean source archive for extension store reviews.

### Self-host / community-host a shared backend

The shared cache gateway and AI comment review backend live in a separate repository: [**VideoAIGuard/server**](https://github.com/VideoAIGuard/server) (embedded LMDB, no external database required, deployable via Docker Compose on a 1 vCPU / 512 MB VPS).

After placing your node behind an HTTPS reverse proxy, open the extension popup, scroll to **Shared Backends**, and add your node as primary or backup (supports custom HTTPS ports such as `https://vag-api.example.com:8443` or local `http://127.0.0.1:8787`). Reads query the primary backend first and fall back to backups on miss or failure, while uploads fan out to all configured nodes in parallel. See the [VideoAIGuard-server repository](https://github.com/VideoAIGuard/server) for full deployment instructions.

## Contributing and feedback

- [GitHub repository](https://github.com/VideoAIGuard/plugin)
- [Report an issue](https://github.com/VideoAIGuard/plugin/issues)
- [VideoAIGuard user guide](https://vag.xiaobaozi.cn/guide/)

When reporting a problem, include your browser version, extension version, and any relevant console errors or screenshots from the browser developer tools.

<details>
  <summary>Find backend API requests</summary>

  <p align="center">
    <img src="https://imgbed.xiaobaozi.cn/file/blog/插件管理界面.webp" alt="Where to inspect backend API requests in browser developer tools" width="760" />
  </p>
</details>

### Contributors

<a href="https://github.com/VideoAIGuard/plugin/contributors">
  <img src="https://contrib.rocks/image?repo=VideoAIGuard/plugin" alt="VideoAIGuard contributors" />
</a>

## License

VideoAIGuard is open source under the [GPL-2.0 license](./LICENSE).

## Star History

<a href="https://www.star-history.com/#VideoAIGuard/plugin&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=VideoAIGuard/plugin&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=VideoAIGuard/plugin&type=Date" />
    <img alt="VideoAIGuard Star History" src="https://api.star-history.com/svg?repos=VideoAIGuard/plugin&type=Date" />
  </picture>
</a>
