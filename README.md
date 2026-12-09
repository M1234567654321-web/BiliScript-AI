<div align="center">

<img src="icons/icon128.png" width="76" height="76" alt="BiliScript AI Logo" />

# BiliScript AI

**哔哩哔哩口播字幕自动提取 & 多格式 AI 总结问答浏览器插件**

![Manifest V3](https://img.shields.io/badge/Manifest-V3-fb7299?style=flat-square)
![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-00aeec?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)
![Browser](https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge%20%7C%20Arc%20%7C%20Brave-334155?style=flat-square)

打开任意 B 站视频自动获取口播字幕，支持时间轴双向同步、关键词搜索、一键导出 TXT / SRT，以及自带 API Key（BYOK）调用多种大模型进行流式总结与基于口播内容的多轮问答。

</div>

---

## 功能展示

### 1. 自动提取口播字幕 & 播放器双向同步

打开哔哩哔哩视频页（支持分 P 与推荐视频无缝切换）自动在右侧展示口播字幕面板。播放时自动高亮并滚动跟随当前口播句；点击任意时间戳即可跳转播放；支持关键词实时搜索、时间轴 / 纯文本段落双视图切换，以及一键复制口播稿或导出 `.txt` / `.srt` 字幕文件。

![口播字幕提取与时间轴同步](docs/screenshots/subtitle-panel.png)

### 2. AI 一键总结 & 基于口播内容的多轮问答

切换至「AI 总结与问答」标签页，支持**流式实时输出**与随时中止。内置「一键总结」「提炼干货」「章节大纲」快捷指令，也可在底部针对视频内容自由追问。AI 回复中附带的 `[MM:SS]` 时间戳会自动渲染为**可点击跳转胶囊**，一键定位到原视频对应片段。

![AI 一键总结与口播问答](docs/screenshots/ai-summary-qa.png)

### 3. 多格式 AI API 原生支持（BYOK）

无需依赖第三方中转服务，点击插件图标或面板内「API」按钮即可随时配置自己的大模型接口，并提供一键服务商预设与「测试连接」功能。不配置 AI API 同样可以完整使用所有口播字幕提取与导出功能。

![多格式 AI API 配置弹窗](docs/screenshots/api-config.png)

---

## 支持的 AI API 格式

| API 格式 | 适用服务商 / 模型 | 默认端点拼接规则 | 需要 API Key |
| :--- | :--- | :--- | :---: |
| **OpenAI 兼容** (`openai`) | OpenAI、DeepSeek、月之暗面 Kimi、硅基流动、通义千问、智谱 GLM、OpenRouter、OneAPI / NewAPI 中转站 | 自动补全 `/v1/chat/completions` | 是 |
| **Anthropic Claude** (`anthropic`) | Anthropic 官方 API 及兼容代理（Claude 3.5 / 4 系列） | 自动补全 `/v1/messages` | 是 |
| **Google Gemini** (`gemini`) | Google AI Studio（Gemini 2.0 / 2.5 系列） | 自动补全 `:streamGenerateContent` | 是 |
| **Ollama 原生** (`ollama`) | 本地部署的开源模型（Qwen、Llama、DeepSeek-R1 等） | 自动补全 `/api/chat` | 可选（本地免填） |

---

## 核心特性

- **零依赖、免构建**：纯原生 HTML / CSS / JavaScript（Manifest V3），无需 `npm install` 或打包，下载即可加载使用。
- **WBI 签名与跨域处理**：后台 Service Worker 内置纯 JS MD5 与 B 站 WBI 签名逻辑，自动复用浏览器登录态 Cookie 拉取 AI 字幕与 CC 字幕，绕过页面 CDN 跨域限制。
- **Shadow DOM 样式隔离**：注入页面使用 Shadow DOM 完全隔离样式，不破坏 B 站原网页排版；面板支持自由拖拽与一键折叠为右侧悬浮胶囊。
- **全线性 SVG 图标**：界面简洁克制，无廉价杂乱图标。

---

## 快速安装

支持所有 **Chromium 内核浏览器**（Google Chrome、Microsoft Edge、Arc、Brave、Opera、Vivaldi 等），全程无需安装任何依赖：

### 第一步：下载插件文件夹
- **方式 A（推荐，最简单）**：点击本页面右上角绿色的 **`<> Code`** 按钮 → 选择 **`Download ZIP`** 下载压缩包，然后把它**解压**到一个固定位置（例如桌面或文档目录），得到 `BiliScript-AI-main` 文件夹。
- **方式 B（开发者）**：直接克隆仓库到本地：
  ```bash
  git clone https://github.com/M1234567654321-web/BiliScript-AI.git
  ```

### 第二步：安装到浏览器
1. 在浏览器地址栏输入并打开扩展管理页面：
   - **Chrome**：`chrome://extensions/`
   - **Edge**：`edge://extensions/`
2. 打开页面右上角的 **「开发者模式」**（Developer mode）开关。
3. 点击左上角的 **「加载已解压的扩展程序」**（Load unpacked）。
4. 在弹出的窗口中，**直接选中刚刚解压出来的整个 `BiliScript-AI-main`（或 `BiliScript-AI`）文件夹**，点击「选择」即可。
   > **小提示**：要选的是**包含 `manifest.json` 文件的那一层文件夹**，不要点进里面的 `content` / `popup` 子文件夹，也不要直接选 `.zip` 压缩包；安装后请保留该文件夹不要删除。
5. 确保浏览器已登录 B 站账号（B 站 AI 口播字幕接口要求登录态），打开任意 B 站视频即可自动使用。

---

## 隐私与安全

- **无任何自建后端与数据收集**：本插件不包含任何统计埋点或第三方服务器。
- **API Key 仅存本地**：你填写的 AI API Key 仅存储在浏览器本地 `chrome.storage.local` 中，仅在你主动触发 AI 总结/问答或测试连接时直接发送至你所配置的接口地址。
- **仅使用现有登录态**：拉取 B 站字幕仅通过浏览器自身携带的登录态请求 B 站官方接口，不会读取或上传任何 Cookie。

---

## 项目结构

```text
BiliScript-AI/
├── manifest.json             # Manifest V3 扩展配置
├── background.js             # Service Worker：B站 WBI 签名、字幕拉取、多格式流式 AI 客户端
├── content/
│   └── content.js            # 页面注入脚本：Shadow DOM 悬浮面板、播放器同步、AI 总结与问答 UI
├── popup/
│   ├── popup.html            # 浏览器工具栏弹窗界面
│   └── popup.js              # 弹窗基础设置与 AI API 配置逻辑
├── icons/                    # 插件图标（16 / 48 / 128 px）
├── docs/
│   └── screenshots/          # README 功能展示截图
├── .gitignore
├── LICENSE                   # MIT License
└── README.md
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎提 Issue 和 Pull Request。
