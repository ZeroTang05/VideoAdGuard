<h1 align="center">VideoAdGuard</h1>

<p align="center">
  <img src="icons/icon128.png" alt="VideoAdGuard icon" width="96" />
</p>

<p align="center">
  <strong>Skip embedded ads and manage suspected AI-written scripts and comments on Bilibili.</strong>
</p>

<p align="center">
  <strong><a href="https://vag.xiaobaozi.cn/">Project website · vag.xiaobaozi.cn</a></strong>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-v2.0.1-blue" />
  <img alt="license" src="https://img.shields.io/badge/license-GPL--2.0-green" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white" />
  <img alt="Bilibili" src="https://img.shields.io/badge/platform-Bilibili-fb7299" />
</p>

<p align="center">
  <a href="#feature-overview">Feature overview</a> ·
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#sending-feedback">Sending feedback</a> ·
  <a href="https://videoadguard.xiaobaozi.cn/guide/">User guide</a> ·
  <a href="README.md">中文</a>
</p>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/videoadguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/">
    <img src="https://img.shields.io/badge/Microsoft%20Edge-0078D4?style=for-the-badge&logo=Microsoft-edge&logoColor=white" alt="Install the Edge extension">
  </a>
  <a href="https://chromewebstore.google.com/detail/videoadguard/nmkkpflniidbbodhjhjaijadbccidbgi/">
    <img src="https://img.shields.io/badge/Google%20Chrome-EEDD82?style=for-the-badge&logo=GoogleChrome&logoColor=red" alt="Install the Chrome extension">
  </a>
  <a href="https://addons.mozilla.org/firefox/addon/videoadguard/">
    <img src="https://img.shields.io/badge/Firefox-FF7139?style=for-the-badge&logo=Firefox-Browser&logoColor=white" alt="Install the Firefox extension">
  </a>
</p>

https://github.com/user-attachments/assets/e0c67cae-95e4-49bf-9cf4-72d201c9a7f4

<details>
  <summary>View the GIF preview</summary>

  <p align="center">
    <img src="docs/assets/demo.gif" alt="Animated VideoAdGuard demo" width="480" />
  </p>
</details>

<p align="center">
  <strong>If VideoAdGuard saves you time skipping ads and filtering content, star the project to help other Bilibili viewers find it.</strong>
</p>

> VideoAdGuard is a browser extension for Bilibili. It detects embedded ads, marks them on the progress bar, and lets you skip them. It also lets you label video scripts and filter suspected AI-written comments.

## Feature overview

### Screenshots

| Video card | Watch page |
| :---: | :---: |
| <img src="docs/assets/case1.png" alt="Bilibili video card with a detected ad badge in the top-left corner" width="393" /><br/>A badge on the video card shows that an embedded ad was detected. | <img src="docs/assets/case2.png" alt="Bilibili watch page with an AI writing score, a marked ad segment, and a skip button" width="393" /><br/>On the watch page, the progress bar marks the ad segment and the video information shows the AI writing score. |

### Feedback examples

<table>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/assets/readme-ad-feedback.png" alt="The ad feedback guide shows the player, how to report an inaccurate result, and how to adjust an ad segment before submitting it" width="100%" />
      <br/><strong>Ad detection and skipping</strong>
      <br/>Find embedded ads on the progress bar. Skip a segment, adjust its timing, or report an inaccurate result.
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-script-feedback.png" alt="Open the script label menu and select a label to update it immediately" width="89.17%" />
      <br/><strong>AI-written video scripts</strong>
      <br/>Label a video script as suspected AI-written or non-AI-written from the video information area.
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/readme-ai-comment-feedback.png" alt="Open the comment menu and mark a suspected AI comment to collapse the author's comments" width="100%" />
      <br/><strong>AI comment filtering</strong>
      <br/>Mark a suspected AI comment from Bilibili's comment menu to collapse it immediately.
    </td>
  </tr>
</table>

## Why use VideoAdGuard?

- **Skip embedded ads.** Find ad segments from subtitles and skip them manually or automatically.
- **Detect ads in videos without subtitles.** Enable Groq Whisper to transcribe the audio for detection.
- **See feedback take effect immediately.** Changes to ad segments, script labels, and comment filtering appear on the page when you submit them.
- **Reuse community results.** Detection results and feedback sync in the background to reduce repeat detections and reports.
- **Choose your model.** The extension supports OpenAI-compatible, Anthropic-compatible, System One, and custom Fetch endpoints, including local models through Ollama, LM Studio, and vLLM.
- **Choose what to filter.** Ad detection, AI script detection, and AI comment filtering each have their own switch.
- **Allowlist trusted creators.** Add creators to the allowlist to skip detection on their videos.

## Install

### Browser extension

| Browser | Install from |
| --- | --- |
| Microsoft Edge | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/videoadguard/mpfelbgplaolpbjmdbjjajonkmmgekgo/) |
| Google Chrome | [Chrome Web Store](https://chromewebstore.google.com/detail/videoadguard/nmkkpflniidbbodhjhjaijadbccidbgi/) |
| Firefox | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/videoadguard/) |

### Extension settings

<p align="center">
  <img src="docs/assets/setting.png" alt="VideoAdGuard extension settings for detection, model configuration, and speech recognition" width="320" />
</p>

## Quick start

1. Install the extension and click the VideoAdGuard icon in the browser toolbar.
2. Select a model API and enter its API key and model name.
3. Open a Bilibili video. Ad detection, AI script detection, and comment filtering follow your settings.
4. When an ad is detected, the player shows **Skip ad** (跳过广告) in the lower-right corner and marks the ad segment on the progress bar.

The extension automatically registers its installation signing identity to access shared results and submit community feedback.

For a walkthrough of the interface, see the [user guide](https://videoadguard.xiaobaozi.cn/guide/).

## Sending feedback

### Ad detection

- When detection finishes and an ad is found, **Skip ad** (跳过广告) appears in the lower-right corner of the player.
- Click a red segment on the progress bar to enable or disable it. Drag either edge to change its start or end time, or drag the middle to move the entire segment.
- Click **✗** without adjusting the segment to report an inaccurate result.
- Adjust the segment first, then click **✗** to share the corrected timing with the community.

### AI-written video scripts

- Click **Label** (标注) in the video information area.
- Select **Suspected AI-written** (疑似 AI 文案) or **Non-AI-written** (非 AI 文案). The label appears immediately, and the submission syncs in the background.
- Click **Edit** (修改) to change the label for the current part of the video.

### AI comments

- Open the **⋯** menu next to the comment you want to mark.
- Choose **Suspected AI comment** (疑似 AI 评论) to hide that author's comments on your device.
- The extension submits the selected comment's ID, author UID, and text. The TXY server verifies the original on Bilibili and adds the author to the shared list immediately after model review approves it.

All three forms of feedback update the page immediately and submit in the background.

## Recent updates

- **v2.0.1**
  - Unified shared cache and feedback through the self-hosted TXY gateway with local P-256 installation signing and Cloudflare Worker archive fallback.
  - Upgraded shared AI comment reports to verify original text, nickname, and Bilibili account level server-side before model review and publication, with finer feature toggles in the extension.
- **v2.0.0**
  - Bilibili video cards can show ad badges and AI writing scores. You can also label video scripts from the watch page.
  - Mark a suspected AI comment from Bilibili's comment menu to collapse the author's comments immediately.
  - Ad detection and AI detection have separate switches. For videos without subtitles, both ad detection and AI script detection can use the same Groq Whisper transcript.
  - Ad detection and AI script results are cached for each video part. Ad markers and skip controls are restored when the player reloads.
  - Ad, script, and comment feedback take effect immediately and sync in the background. API keys are encrypted locally, and the new user guide illustrates each feedback flow.
- **v1.4.3** adds System One model support and compatibility with more Bilibili video pages.
- **v1.4.0** adds shared detection results and user feedback.
- **v1.3.0** restructures the model integration to support more models and Coding Plans.
- **v1.2.9–v1.2.11** add manual controls for ad segments and fix known issues.

## API configuration

Ad detection and AI script detection require a language model API. Choose a model that can handle long text for more reliable results.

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

Enable Groq Whisper to transcribe videos without subtitles. Your API key stays in the extension's local settings and is never sent to the VideoAdGuard server.

If your network cannot reach Groq directly, the extension settings let you use a proxy when the official endpoint fails.

</details>

## Privacy and data

- The extension stores API keys locally and never sends them to the VideoAdGuard server.
- The shared service receives detection results and the data needed to process feedback you submit.
- The configured review model receives the reported comment text. Newly reported authors are published after model review approves them. Authors already published by the previous version are carried over.
- Subtitles and audio can be processed on your own device when you use a local model such as Ollama, LM Studio, or vLLM.
- See the [privacy policy](https://videoadguard.xiaobaozi.cn/privacy/) for details.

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

The shared cache gateway and AI comment review backend live in a separate repository: [**ZeroTang05/VideoAIGuard-backend**](https://github.com/ZeroTang05/VideoAIGuard-backend) (embedded LMDB, no external database required, deployable via Docker Compose on a 1 vCPU / 512 MB VPS).

After placing your node behind an HTTPS reverse proxy, open the extension popup, scroll to **Shared Backend**, enter your server origin and optional port (for example `https://vag-api.example.com`, `https://vag-api.example.com:8443`, or local `http://127.0.0.1:8787`), and click **Test** to switch immediately. See the [VideoAIGuard-backend repository](https://github.com/ZeroTang05/VideoAIGuard-backend) for full deployment instructions.

## Contributing and feedback

- [GitHub repository](https://github.com/ZeroTang05/VideoAdGuard)
- [Report an issue](https://github.com/ZeroTang05/VideoAdGuard/issues)
- [VideoAdGuard user guide](https://videoadguard.xiaobaozi.cn/guide/)

When reporting a problem, include your browser version, extension version, and any relevant console errors or screenshots from the browser developer tools.

<details>
  <summary>Find backend API requests</summary>

  <p align="center">
    <img src="https://imgbed.xiaobaozi.cn/file/blog/插件管理界面.webp" alt="Where to inspect backend API requests in browser developer tools" width="760" />
  </p>
</details>

### Contributors

<a href="https://github.com/ZeroTang05/VideoAdGuard/contributors">
  <img src="https://contrib.rocks/image?repo=ZeroTang05/VideoAdGuard" alt="VideoAdGuard contributors" />
</a>

## License

VideoAdGuard is open source under the [GPL-2.0 license](./LICENSE).

## Star History

<a href="https://www.star-history.com/#ZeroTang05/videoadguard&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=ZeroTang05/videoadguard&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=ZeroTang05/videoadguard&type=Date" />
    <img alt="VideoAdGuard Star History" src="https://api.star-history.com/svg?repos=ZeroTang05/videoadguard&type=Date" />
  </picture>
</a>
