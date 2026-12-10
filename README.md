<div align="center">

<img src="icons/icon128.png" width="76" height="76" alt="BiliScript AI Logo" />

# BiliScript AI v2.0

**哔哩哔哩口播字幕自动提取 & 双模式 AI 总结问答浏览器插件**

![Version](https://img.shields.io/badge/Version-2.0.0-fb7299?style=flat-square)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-00aeec?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)
![Browser](https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge%20%7C%20Arc%20%7C%20Brave-334155?style=flat-square)

官网与个人控制台（国内免翻墙直连）：**[https://bilibiliscript.top](https://bilibiliscript.top)**

打开任意 B 站视频自动获取口播字幕，支持时间轴双向同步、关键词搜索、一键导出 TXT / SRT；内置 **「会员激活码（免配置，新人送 5 积分，填邀请码双方各得 5 积分）」** 与 **「自带 API Key（BYOK 永久免费）」** 双模式自由切换。

</div>

---

## 功能展示

### 1. 自动提取口播字幕 & 播放器双向同步

打开哔哩哔哩视频页（支持分 P 与推荐视频无缝切换）自动在右侧展示口播字幕面板。播放时自动高亮并滚动跟随当前口播句；点击任意时间戳即可跳转播放；支持关键词实时搜索、时间轴 / 纯文本段落双视图切换，以及一键复制口播稿或导出 `.txt` / `.srt` 字幕文件。

![口播字幕提取与时间轴同步](docs/screenshots/subtitle-panel.png)

### 2. AI 一键总结 & 基于口播内容的多轮问答

切换至「AI 总结与问答」标签页，支持**流式实时输出**与随时中止。内置「一键总结」「提炼干货」「章节大纲」快捷指令，也可在底部针对视频内容自由追问。AI 回复中附带的 `[MM:SS]` 时间戳会自动渲染为**可点击跳转胶囊**，一键定位到原视频对应片段。

![AI 一键总结与口播问答](docs/screenshots/ai-summary-qa.png)

### 3. V2.0 双模式自由切换：会员积分免配置 & 自带 API Key（永久免费）

点击插件图标或面板内设置按钮，可随时在两种模式之间一键切换：
- **模式一 · 会员激活码（免配置开箱即用）**：无需注册大模型平台、无需配置接口地址，邮箱免密登录即送 **5 积分**；填写好友邀请码完成首单总结后，**双方各额外获得 5 积分**（上限 50 积分）。
- **模式二 · 自带 API Key（BYOK 永久免费）**：支持 OpenAI 兼容（DeepSeek / Kimi / 硅基流动 / 千问等）、Anthropic Claude、Google Gemini 与本地 Ollama，密钥仅存储在本地浏览器中。

![V2 双模式配置：会员激活码与自带 API Key](docs/screenshots/api-config.png)

---

## 快速安装

支持所有 **电脑端 Chromium 内核浏览器**（Google Chrome、Microsoft Edge、Arc、Brave 等）：

- **方式 A（国内免翻墙最简单）**：访问官网 **[https://bilibiliscript.top](https://bilibiliscript.top)** 直接下载 `BiliScript-AI-v2.0.0.zip` 离线包。
- **方式 B（GitHub Releases）**：前往本仓库右侧 **[Releases](https://github.com/M1234567654321-web/BiliScript-AI/releases)** 下载最新 `BiliScript-AI-v2.0.0.zip`。
- **方式 C（源码克隆）**：
  ```bash
  git clone https://github.com/M1234567654321-web/BiliScript-AI.git
  ```

### 导入到浏览器（30 秒）
1. 将下载的 `BiliScript-AI-v2.0.0.zip` **解压**到一个固定文件夹（请勿删除该文件夹）。
2. 地址栏打开 `chrome://extensions/` 或 `edge://extensions/`，开启右上角 **「开发者模式」**。
3. 点击左上角 **「加载已解压的扩展程序」**，选中包含 `manifest.json` 的文件夹。
4. 登录 B 站并刷新任意视频页即可自动使用。

---

## 支持的 BYOK 接口格式

| API 格式 | 适用服务商 / 模型 | 默认端点拼接规则 | 需要 API Key |
| :--- | :--- | :--- | :---: |
| **OpenAI 兼容** (`openai`) | OpenAI、DeepSeek、Kimi、硅基流动、通义千问、智谱 GLM、OpenRouter、OneAPI 等 | 自动补全 `/v1/chat/completions` | 是 |
| **Anthropic Claude** (`anthropic`) | Anthropic 官方 API 及兼容代理 | 自动补全 `/v1/messages` | 是 |
| **Google Gemini** (`gemini`) | Google AI Studio（Gemini 2.0 / 2.5 系列） | 自动补全 `:streamGenerateContent` | 是 |
| **Ollama 原生** (`ollama`) | 本地部署开源模型（Qwen、Llama、DeepSeek-R1 等） | 自动补全 `/api/chat` | 可选 |

---

## 隐私与安全

- **BYOK 模式 API Key 仅存本地**：自带 Key 仅保存在 `chrome.storage.local`，直接发往你配置的接口。
- **仅复用浏览器 B 站登录态**：字幕拉取在本地浏览器完成，不读取或上传任何 B 站 Cookie。
- **开源防倒卖声明**：本插件在 GitHub 与官网完全免费开源，谨防第三方加价倒卖安装包。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎提 Issue、Star 和 Pull Request。
