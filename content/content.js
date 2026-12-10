// B站口播字幕提取器 + AI 总结与问答 - Content Script
(() => {
  if (window.__BILI_SUBTITLE_EXT_LOADED__) return;
  window.__BILI_SUBTITLE_EXT_LOADED__ = true;

  const DEFAULT_SETTINGS = {
    autoFetch: true,
    autoScroll: true,
    defaultExpanded: true
  };

  const AI_PRESETS = {
    deepseek: {
      label: 'DeepSeek',
      format: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat'
    },
    openai: {
      label: 'OpenAI',
      format: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini'
    },
    gemini: {
      label: 'Google Gemini',
      format: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash'
    },
    anthropic: {
      label: 'Anthropic Claude',
      format: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-sonnet-4-20250514'
    },
    kimi: {
      label: '月之暗面 Kimi',
      format: 'openai',
      baseUrl: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k'
    },
    siliconflow: {
      label: '硅基流动 SiliconFlow',
      format: 'openai',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct'
    },
    ollama: {
      label: '本地 Ollama',
      format: 'ollama',
      baseUrl: 'http://localhost:11434',
      model: 'qwen2.5:7b'
    },
    custom: {
      label: '自定义兼容接口',
      format: 'openai',
      baseUrl: '',
      model: ''
    }
  };

  const DEFAULT_AI_CONFIG = {
    mode: 'cloud', // 'cloud' | 'byok'
    cloudServerUrl: 'https://bilibiliscript.top',
    cloudToken: '',
    cloudEmail: '',
    cloudCredits: 0,
    cloudInviteCode: '',
    preset: 'deepseek',
    format: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: ''
  };

  let settings = { ...DEFAULT_SETTINGS };
  let aiConfig = { ...DEFAULT_AI_CONFIG };

  let state = {
    videoKey: '',
    videoInfo: null,
    tracks: [],
    activeTrackIndex: -1,
    subtitles: [],
    isLogin: true,
    loading: false,
    error: '',
    expanded: true,
    activeTab: 'subtitle', // 'subtitle' | 'ai'
    viewMode: 'timeline', // 'timeline' | 'article' (默认优先时间轴模式)
    searchQuery: '',
    activeIndex: -1,
    activeParaIndex: -1,
    userScrollingUntil: 0,
    // 翻译状态
    translateLang: 'off', // 'off' | 'zh-Hans' | 'en' | 'ja' | 'ko' | 'zh-Hant'
    translating: false,
    translatedTexts: null, // string[] | null
    // AI 状态
    aiMessages: [], // [{ role: 'user'|'assistant', content: string, error?: boolean }]
    aiGenerating: false,
    aiShowConfig: false
  };

  const translationCache = new Map();
  let activeAiPort = null;

  // ==================== 工具函数 ====================
  function parseVideoFromUrl(urlStr = location.href) {
    try {
      const url = new URL(urlStr);
      const path = url.pathname;
      const page = Math.max(1, parseInt(url.searchParams.get('p') || '1', 10) || 1);

      const bvMatch = path.match(/\/video\/(BV[0-9A-Za-z]+)/i);
      if (bvMatch) {
        return { bvid: bvMatch[1], aid: '', page, key: `${bvMatch[1]}_p${page}` };
      }

      const avMatch = path.match(/\/video\/av(\d+)/i);
      if (avMatch) {
        return { bvid: '', aid: avMatch[1], page, key: `av${avMatch[1]}_p${page}` };
      }

      if (path.startsWith('/list/')) {
        const bvid = url.searchParams.get('bvid') || '';
        const oid = url.searchParams.get('oid') || '';
        if (bvid) return { bvid, aid: '', page, key: `${bvid}_p${page}` };
        if (oid) return { bvid: '', aid: oid, page, key: `av${oid}_p${page}` };
      }
    } catch (_) {}
    return null;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
  }

  function parseTimeToSeconds(timeStr) {
    const parts = String(timeStr || '').split(':').map((n) => parseInt(n, 10));
    if (parts.some((n) => Number.isNaN(n))) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] || 0;
  }

  function formatSrtTime(sec) {
    const msTotal = Math.max(0, Math.round((sec || 0) * 1000));
    const h = Math.floor(msTotal / 3600000);
    const m = Math.floor((msTotal % 3600000) / 60000);
    const s = Math.floor((msTotal % 60000) / 1000);
    const ms = msTotal % 1000;
    const pad = (n, len = 2) => String(n).padStart(len, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const LATEX_SYMBOLS = {
    '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\epsilon': 'ε', '\\varepsilon': 'ε',
    '\\zeta': 'ζ', '\\eta': 'η', '\\theta': 'θ', '\\iota': 'ι', '\\kappa': 'κ', '\\lambda': 'λ',
    '\\mu': 'μ', '\\nu': 'ν', '\\xi': 'ξ', '\\pi': 'π', '\\rho': 'ρ', '\\sigma': 'σ',
    '\\tau': 'τ', '\\upsilon': 'υ', '\\phi': 'φ', '\\varphi': 'φ', '\\chi': 'χ', '\\psi': 'ψ', '\\omega': 'ω',
    '\\Gamma': 'Γ', '\\Delta': 'Δ', '\\Theta': 'Θ', '\\Lambda': 'Λ', '\\Xi': 'Ξ', '\\Pi': 'Π',
    '\\Sigma': 'Σ', '\\Phi': 'Φ', '\\Psi': 'Ψ', '\\Omega': 'Ω',
    '\\times': '×', '\\cdot': '·', '\\div': '÷', '\\pm': '±', '\\mp': '∓',
    '\\neq': '≠', '\\ne': '≠', '\\leq': '≤', '\\le': '≤', '\\geq': '≥', '\\ge': '≥',
    '\\approx': '≈', '\\equiv': '≡', '\\sim': '∼', '\\propto': '∝',
    '\\infty': '∞', '\\partial': '∂', '\\nabla': '∇', '\\sum': '∑', '\\prod': '∏', '\\int': '∫',
    '\\in': '∈', '\\notin': '∉', '\\subset': '⊂', '\\subseteq': '⊆', '\\supset': '⊃', '\\supseteq': '⊇',
    '\\cup': '∪', '\\cap': '∩', '\\emptyset': '∅', '\\forall': '∀', '\\exists': '∃',
    '\\rightarrow': '→', '\\to': '→', '\\leftarrow': '←', '\\leftrightarrow': '↔',
    '\\Rightarrow': '⇒', '\\Leftarrow': '⇐', '\\Leftrightarrow': '⇔', '\\iff': '⇔',
    '\\ldots': '…', '\\cdots': '⋯', '\\dots': '…', '\\quad': ' ', '\\qquad': '  ',
    '\\left': '', '\\right': '', '\\big': '', '\\Big': '', '\\,': ' ', '\\;': ' ', '\\!': ''
  };

  function replaceLatexSymbols(str) {
    return str.replace(/\\[a-zA-Z]+|\\[,;!]/g, (tok) =>
      Object.prototype.hasOwnProperty.call(LATEX_SYMBOLS, tok) ? LATEX_SYMBOLS[tok] : tok
    );
  }

  function renderLatexToHtml(rawLatex) {
    let s = escapeHtml(String(rawLatex || '').trim());
    // \text{...}, \mathrm{...}, \mathbf{...}, \operatorname{...}
    s = s.replace(/\\(?:text|mathrm|operatorname)\{([^{}]+)\}/g, '<span class="bs-math-rm">$1</span>');
    s = s.replace(/\\(?:mathbf|boldsymbol|bm)\{([^{}]+)\}/g, '<strong>$1</strong>');
    // \frac{a}{b} (支持两层嵌套)
    for (let i = 0; i < 3; i++) {
      s = s.replace(
        /\\frac\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g,
        '<span class="bs-frac"><span class="bs-frac-num">$1</span><span class="bs-frac-den">$2</span></span>'
      );
    }
    // \sqrt{x}
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, '√<span class="bs-sqrt">$1</span>');
    // 希腊字母与运算符
    s = replaceLatexSymbols(s);
    // 上标与下标
    s = s.replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>');
    s = s.replace(/\^([0-9a-zA-Z+\-])/g, '<sup>$1</sup>');
    s = s.replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>');
    s = s.replace(/_([0-9a-zA-Z])/g, '<sub>$1</sub>');
    // 清理残余花括号
    s = s.replace(/[{}]/g, '');
    return s;
  }

  function stripLatexToText(rawLatex) {
    let s = String(rawLatex || '').trim();
    s = s.replace(/\\(?:text|mathrm|mathbf|boldsymbol|bm|operatorname)\{([^{}]+)\}/g, '$1');
    for (let i = 0; i < 3; i++) {
      s = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
    }
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
    s = replaceLatexSymbols(s);
    const supMap = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻' };
    s = s.replace(/\^\{([0-9+\-]+)\}/g, (_, g) => g.split('').map((c) => supMap[c] || c).join(''));
    s = s.replace(/\^([0-9])/g, (_, c) => supMap[c] || `^${c}`);
    s = s.replace(/\^\{([^{}]+)\}/g, '^($1)');
    s = s.replace(/_\{([^{}]+)\}/g, '_$1');
    s = s.replace(/[{}]/g, '');
    return s.replace(/\s+/g, ' ').trim();
  }

  function stripMarkdownToCleanText(md) {
    return String(md || '')
      .replace(/\r\n/g, '\n')
      // 先转换数学公式为干净可读文本
      .replace(/\$\$([\s\S]+?)\$\$/g, (_m, f) => `\n${stripLatexToText(f)}\n`)
      .replace(/\\\[([\s\S]+?)\\\]/g, (_m, f) => `\n${stripLatexToText(f)}\n`)
      .replace(/\\\((.+?)\\\)/g, (_m, f) => stripLatexToText(f))
      .replace(/\$([^$\n]+?)\$/g, (_m, f) => stripLatexToText(f))
      // 去掉代码块围栏，保留内部内容
      .replace(/```[\w-]*\n?([\s\S]*?)```/g, '$1')
      // 去掉标题符号 ### / ## / #
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      // 去掉引用前缀 >
      .replace(/^\s*>\s?/gm, '')
      // 去掉分割线
      .replace(/^\s*([-*_]){3,}\s*$/gm, '')
      // 链接 [text](url) -> text
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
      // 去掉粗体/斜体/删除线/行内代码
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/__([^_\n]+)__/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/~~([^~\n]+)~~/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1')
      // 无序列表统一为干净圆点
      .replace(/^\s*[-*]\s+/gm, '• ')
      // 合并多余空行
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function highlightText(text, query) {
    const safeText = escapeHtml(text);
    if (!query) return safeText;
    const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escapedQuery})`, 'gi');
    return safeText.replace(regex, '<mark class="bs-mark">$1</mark>');
  }

  // 轻量 Markdown + 数学公式渲染 + 自动把 [MM:SS] 渲染成可点击跳转的时间胶囊
  function renderMarkdown(md) {
    const placeholders = [];
    const stash = (htmlSnippet) => {
      const id = `@@BSMATH_${placeholders.length}@@`;
      placeholders.push(htmlSnippet);
      return id;
    };

    let raw = String(md || '').replace(/\r\n/g, '\n');

    // 先保护代码块
    raw = raw.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_m, code) =>
      stash(`<pre class="bs-pre"><code>${escapeHtml(code)}</code></pre>`)
    );
    // 保护并渲染块级数学公式 $$...$$ 和 \[...\]
    raw = raw.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) =>
      stash(`<div class="bs-math-block">${renderLatexToHtml(expr)}</div>`)
    );
    raw = raw.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr) =>
      stash(`<div class="bs-math-block">${renderLatexToHtml(expr)}</div>`)
    );
    // 保护并渲染行内数学公式 \(...\) 和 $...$
    raw = raw.replace(/\\\((.+?)\\\)/g, (_m, expr) =>
      stash(`<span class="bs-math-inline">${renderLatexToHtml(expr)}</span>`)
    );
    raw = raw.replace(/\$([^$\n]+?)\$/g, (_m, expr) =>
      stash(`<span class="bs-math-inline">${renderLatexToHtml(expr)}</span>`)
    );

    let html = escapeHtml(raw);

    // 行内代码
    html = html.replace(/`([^`\n]+)`/g, '<code class="bs-code">$1</code>');
    // 标题
    html = html.replace(/^###\s+(.+)$/gm, '<h4 class="bs-md-h">$1</h4>');
    html = html.replace(/^##\s+(.+)$/gm, '<h3 class="bs-md-h">$1</h3>');
    html = html.replace(/^#\s+(.+)$/gm, '<h3 class="bs-md-h">$1</h3>');
    // 粗体与斜体
    html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    // 无序列表
    html = html.replace(/^\s*[-*•]\s+(.+)$/gm, '<div class="bs-md-li">• $1</div>');
    // 有序列表
    html = html.replace(/^\s*(\d+)\.\s+(.+)$/gm, '<div class="bs-md-li"><strong>$1.</strong> $2</div>');
    // 时间戳链接：[01:23] / [1:02:30] / (01:23) / （01:23）
    html = html.replace(/[\[（(](\d{1,2}:\d{2}(?::\d{2})?)[\]）)]/g, (_m, ts) => {
      const sec = parseTimeToSeconds(ts);
      return `<span class="bs-ts-link" data-sec="${sec}" title="点击跳转到 ${ts}">${ts}</span>`;
    });
    // 换行
    html = html.replace(/\n{2,}/g, '<div class="bs-md-gap"></div>');
    html = html.replace(/\n/g, '<br/>');
    // 还原占位符
    html = html.replace(/@@BSMATH_(\d+)@@/g, (_m, idx) => placeholders[Number(idx)] || '');
    // 清理块级元素后的多余 br
    html = html.replace(/(<\/h[34]>|<\/div>|<\/pre>)<br\/>/g, '$1');
    return html;
  }

  function getVideoElement() {
    return document.querySelector('video') || document.querySelector('bwp-video');
  }

  function seekTo(seconds) {
    const video = getVideoElement();
    if (!video) return;
    try {
      video.currentTime = Math.max(0, seconds);
      if (video.paused && typeof video.play === 'function') {
        video.play().catch(() => {});
      }
    } catch (_) {}
  }

  function getTranslatedLine(index) {
    if (state.translateLang === 'off' || !Array.isArray(state.translatedTexts)) return '';
    return state.translatedTexts[index] || '';
  }

  function buildPlainText(subtitles) {
    if (state.translateLang !== 'off' && Array.isArray(state.translatedTexts)) {
      return subtitles
        .map((s) => {
          const tr = getTranslatedLine(s.index);
          return tr ? `${s.content}\n${tr}` : s.content;
        })
        .join('\n\n');
    }
    return subtitles.map((s) => s.content).join('\n');
  }

  function joinParagraphSentences(items, useTranslated = false) {
    let result = '';
    for (let i = 0; i < items.length; i++) {
      const text = useTranslated ? getTranslatedLine(items[i].index) : items[i].content;
      if (!text) continue;
      if (result) {
        const lastChar = result[result.length - 1];
        if (useTranslated && /^[a-zA-Z0-9]/.test(text)) {
          result += ` ${text}`;
        } else {
          result += /[，。！？；：、,.!?;:]/.test(lastChar) ? text : `，${text}`;
        }
      } else {
        result = text;
      }
    }
    return result;
  }

  function buildArticleParagraphs(subtitles) {
    if (!subtitles.length) return [];
    const paragraphs = [];
    let current = [];
    let charCount = 0;
    const hasTrans = state.translateLang !== 'off' && Array.isArray(state.translatedTexts);

    for (let i = 0; i < subtitles.length; i++) {
      const item = subtitles[i];
      const prev = subtitles[i - 1];
      const gap = prev ? item.from - prev.to : 0;

      if (current.length > 0 && (gap > 2.5 || charCount >= 180)) {
        paragraphs.push({
          index: paragraphs.length,
          from: current[0].from,
          to: current[current.length - 1].to || current[current.length - 1].from + 2,
          text: joinParagraphSentences(current, false),
          transText: hasTrans ? joinParagraphSentences(current, true) : ''
        });
        current = [];
        charCount = 0;
      }
      current.push(item);
      charCount += item.content.length;
    }
    if (current.length > 0) {
      paragraphs.push({
        index: paragraphs.length,
        from: current[0].from,
        to: current[current.length - 1].to || current[current.length - 1].from + 2,
        text: joinParagraphSentences(current, false),
        transText: hasTrans ? joinParagraphSentences(current, true) : ''
      });
    }
    return paragraphs;
  }

  function buildTimestampedText(subtitles) {
    return subtitles
      .map((s) => {
        const tr = getTranslatedLine(s.index);
        return tr ? `[${formatTime(s.from)}] ${s.content}\n${tr}` : `[${formatTime(s.from)}] ${s.content}`;
      })
      .join('\n');
  }

  function buildSrtText(subtitles) {
    return subtitles
      .map((s, idx) => {
        const end = s.to > s.from ? s.to : s.from + 2;
        const tr = getTranslatedLine(s.index);
        const textBlock = tr ? `${s.content}\n${tr}` : s.content;
        return `${idx + 1}\n${formatSrtTime(s.from)} --> ${formatSrtTime(end)}\n${textBlock}\n`;
      })
      .join('\n');
  }

  function buildAiSystemPrompt() {
    const title = state.videoInfo?.title || document.title || '未知视频';
    const part = state.videoInfo?.partTitle ? `（分P：${state.videoInfo.partTitle}）` : '';
    const author = state.videoInfo?.author || '未知UP主';

    const MAX_CHARS = 28000;
    let transcript = buildTimestampedText(state.subtitles);
    if (transcript.length > MAX_CHARS) {
      transcript = transcript.slice(0, MAX_CHARS) + '\n...（字幕过长，已截断后续部分）';
    }

    return [
      '你是一个专业的 B 站视频内容分析与问答助手。请严格基于下面提供的视频口播字幕内容，使用简洁清晰的中文回答用户。',
      '要求：',
      '1. 忠实于视频口播内容，不要编造字幕中未提及的事实；如果字幕里没有相关信息，请明确说明。',
      '2. 在总结要点或定位内容时，尽量在对应要点旁附上 `[MM:SS]` 格式的时间戳，方便用户一键点击跳转。',
      '3. 结构清晰，适当使用标题和项目符号列表。',
      '',
      `视频标题：${title}${part}`,
      `UP主：${author}`,
      '',
      '=== 以下是带时间戳的视频口播字幕 ===',
      transcript
    ].join('\n');
  }

  function isAiConfigured() {
    if ((aiConfig.mode || 'cloud') === 'cloud') {
      return Boolean(aiConfig.cloudToken && aiConfig.cloudToken.trim());
    }
    if (!aiConfig.model || !aiConfig.model.trim()) return false;
    if (aiConfig.format === 'ollama') return true;
    return Boolean(aiConfig.apiKey && aiConfig.apiKey.trim());
  }

  function sanitizeFilename(name) {
    return String(name || 'bilibili_subtitle')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim()
      .slice(0, 80);
  }

  function downloadFile(content, filename, mime = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  // ==================== Shadow DOM UI 构建 ====================
  const LOGO_URL = chrome.runtime.getURL('icons/icon128.png');
  const host = document.createElement('div');
  host.id = 'bili-sub-ext-host';
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483640;';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      }
      * {
        box-sizing: border-box;
      }

      /* SVG 图标统一规范 */
      .bs-svg {
        display: inline-block;
        vertical-align: middle;
        flex-shrink: 0;
      }

      /* 折叠态悬浮胶囊 */
      .bs-fab {
        position: fixed;
        top: 120px;
        right: 18px;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 13px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.96);
        color: #18191c;
        border: 1px solid rgba(251, 114, 153, 0.35);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
        cursor: pointer;
        font-size: 13px;
        font-weight: 600;
        user-select: none;
        transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
        backdrop-filter: blur(10px);
      }
      .bs-fab:hover {
        transform: translateY(-1px);
        border-color: #fb7299;
        box-shadow: 0 8px 24px rgba(251, 114, 153, 0.22);
      }
      .bs-fab-icon {
        color: #fb7299;
        display: flex;
        align-items: center;
      }
      .bs-fab-badge {
        background: #fb7299;
        color: #fff;
        font-size: 11px;
        font-weight: 600;
        padding: 1px 6px;
        border-radius: 999px;
        line-height: 16px;
      }
      .bs-hidden {
        display: none !important;
      }

      /* 展开态主面板 */
      .bs-panel {
        position: fixed;
        top: 84px;
        right: 20px;
        width: 392px;
        height: 600px;
        max-height: calc(100vh - 104px);
        max-width: calc(100vw - 24px);
        background: rgba(255, 255, 255, 0.97);
        backdrop-filter: blur(14px);
        border: 1px solid rgba(0, 0, 0, 0.08);
        border-radius: 14px;
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.14);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        color: #18191c;
        font-size: 13px;
      }

      /* 顶部栏 */
      .bs-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: linear-gradient(135deg, #fff5f8 0%, #f4fbff 100%);
        border-bottom: 1px solid rgba(0, 0, 0, 0.06);
        cursor: move;
        user-select: none;
        gap: 8px;
      }
      .bs-title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .bs-logo {
        width: 22px;
        height: 22px;
        border-radius: 6px;
        background: linear-gradient(135deg, #fb7299, #ff92ae);
        color: #fff;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: 700;
        flex-shrink: 0;
      }
      .bs-title {
        font-weight: 700;
        font-size: 14px;
        color: #18191c;
        white-space: nowrap;
      }
      .bs-header-actions {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .bs-select {
        max-width: 118px;
        height: 26px;
        border-radius: 6px;
        border: 1px solid rgba(0, 0, 0, 0.12);
        background: #fff;
        color: #18191c;
        font-size: 12px;
        padding: 0 6px;
        outline: none;
        cursor: pointer;
      }
      .bs-icon-btn {
        width: 26px;
        height: 26px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: #61666d;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 14px;
        transition: background 0.15s, color 0.15s;
      }
      .bs-icon-btn:hover {
        background: rgba(0, 0, 0, 0.06);
        color: #18191c;
      }

      /* Tab 切换栏 */
      .bs-tabs {
        display: flex;
        background: #fff;
        border-bottom: 1px solid rgba(0, 0, 0, 0.06);
        padding: 0 12px;
        gap: 6px;
      }
      .bs-tab {
        flex: 1;
        height: 36px;
        border: none;
        background: transparent;
        color: #61666d;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        transition: color 0.15s;
      }
      .bs-tab:hover {
        color: #18191c;
      }
      .bs-tab.active {
        color: #fb7299;
        font-weight: 700;
      }
      .bs-tab.active::after {
        content: "";
        position: absolute;
        left: 18%;
        right: 18%;
        bottom: 0;
        height: 2.5px;
        border-radius: 999px;
        background: #fb7299;
      }
      .bs-tab-pill {
        font-size: 11px;
        font-weight: 600;
        background: rgba(0, 0, 0, 0.05);
        color: #61666d;
        padding: 0 6px;
        border-radius: 999px;
        line-height: 17px;
      }
      .bs-tab.active .bs-tab-pill {
        background: #fff0f5;
        color: #fb7299;
      }

      /* 视图容器 */
      .bs-pane {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-height: 0;
      }

      /* 工具栏 */
      .bs-toolbar {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 12px;
        border-bottom: 1px solid rgba(0, 0, 0, 0.06);
        background: #fafafa;
      }
      .bs-search {
        flex: 1;
        height: 28px;
        border: 1px solid rgba(0, 0, 0, 0.1);
        border-radius: 7px;
        padding: 0 10px;
        font-size: 12px;
        background: #fff;
        color: #18191c;
        outline: none;
        min-width: 0;
      }
      .bs-search:focus {
        border-color: #00aeec;
      }
      .bs-chip {
        height: 28px;
        padding: 0 9px;
        border-radius: 7px;
        border: 1px solid rgba(0, 0, 0, 0.1);
        background: #fff;
        color: #61666d;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
        transition: all 0.15s;
      }
      .bs-chip:hover {
        border-color: #00aeec;
        color: #00aeec;
      }
      .bs-chip.active {
        background: #e6f7ff;
        border-color: #00aeec;
        color: #008ac5;
        font-weight: 600;
      }

      /* 字幕内容区 */
      .bs-body {
        flex: 1;
        overflow-y: auto;
        padding: 8px 10px;
        scroll-behavior: smooth;
      }
      .bs-body::-webkit-scrollbar,
      .bs-ai-chat::-webkit-scrollbar {
        width: 6px;
      }
      .bs-body::-webkit-scrollbar-thumb,
      .bs-ai-chat::-webkit-scrollbar-thumb {
        background: rgba(0, 0, 0, 0.15);
        border-radius: 999px;
      }

      /* 时间轴模式行 */
      .bs-item {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 7px 9px;
        border-radius: 8px;
        cursor: pointer;
        transition: background 0.12s;
        line-height: 1.55;
      }
      .bs-item:hover {
        background: #f5f7fa;
      }
      .bs-item.active {
        background: #fff0f5;
      }
      .bs-item.active .bs-time {
        background: #fb7299;
        color: #fff;
      }
      .bs-item.active .bs-text {
        color: #18191c;
        font-weight: 600;
      }
      .bs-time {
        flex-shrink: 0;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: #008ac5;
        background: #ebf8ff;
        padding: 2px 6px;
        border-radius: 5px;
        margin-top: 1px;
        font-weight: 500;
      }
      .bs-text {
        color: #2f3238;
        word-break: break-word;
        flex: 1;
      }

      /* 纯文本段落模式 */
      .bs-para {
        padding: 10px 12px;
        margin-bottom: 8px;
        border-radius: 9px;
        background: #f8f9fb;
        line-height: 1.75;
        color: #222529;
        cursor: pointer;
        border: 1px solid transparent;
        transition: border-color 0.15s, background 0.15s;
      }
      .bs-para:hover {
        border-color: rgba(0, 174, 236, 0.35);
        background: #f3faff;
      }
      .bs-para.active {
        background: #fff0f5;
        border-color: rgba(251, 114, 153, 0.45);
      }
      .bs-para.active .bs-para-time {
        color: #fb7299;
      }
      .bs-para-time {
        display: inline-block;
        font-size: 11px;
        color: #008ac5;
        font-weight: 600;
        margin-right: 6px;
      }

      .bs-mark {
        background: #ffe58f;
        color: #18191c;
        border-radius: 2px;
        padding: 0 2px;
      }

      /* 状态提示 */
      .bs-state {
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 24px 18px;
        color: #61666d;
        gap: 10px;
      }
      .bs-spinner {
        width: 26px;
        height: 26px;
        border: 3px solid #f0f0f0;
        border-top-color: #fb7299;
        border-radius: 50%;
        animation: bs-spin 0.8s linear infinite;
      }
      @keyframes bs-spin {
        to { transform: rotate(360deg); }
      }
      .bs-state-title {
        font-size: 14px;
        font-weight: 600;
        color: #18191c;
      }
      .bs-state-desc {
        font-size: 12px;
        line-height: 1.6;
        color: #757a82;
      }
      .bs-retry-btn {
        margin-top: 4px;
        padding: 6px 14px;
        border-radius: 8px;
        border: none;
        background: #fb7299;
        color: #fff;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .bs-retry-btn:hover {
        background: #e85d86;
      }

      /* 底部导出操作栏 */
      .bs-footer {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 9px 12px;
        border-top: 1px solid rgba(0, 0, 0, 0.06);
        background: #fafafa;
      }
      .bs-btn {
        flex: 1;
        height: 30px;
        border-radius: 7px;
        border: 1px solid rgba(0, 0, 0, 0.1);
        background: #fff;
        color: #18191c;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.15s;
        white-space: nowrap;
        padding: 0 8px;
      }
      .bs-btn:hover:not(:disabled) {
        border-color: #fb7299;
        color: #fb7299;
      }
      .bs-btn.primary {
        background: #fb7299;
        border-color: #fb7299;
        color: #fff;
        font-weight: 600;
      }
      .bs-btn.primary:hover:not(:disabled) {
        background: #ea5e87;
        color: #fff;
      }
      .bs-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .bs-btn-sm {
        flex: 0 0 auto;
      }

      /* ==================== AI 总结与问答样式 ==================== */
      .bs-ai-bar {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 12px;
        background: #fafafa;
        border-bottom: 1px solid rgba(0, 0, 0, 0.06);
        flex-wrap: wrap;
      }
      .bs-ai-quick {
        height: 26px;
        padding: 0 9px;
        border-radius: 999px;
        border: 1px solid rgba(251, 114, 153, 0.35);
        background: #fff;
        color: #d94c76;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        transition: all 0.15s;
      }
      .bs-ai-quick:hover:not(:disabled) {
        background: #fb7299;
        border-color: #fb7299;
        color: #fff;
      }
      .bs-ai-quick.neutral {
        border-color: rgba(0, 0, 0, 0.12);
        color: #61666d;
        font-weight: 500;
      }
      .bs-ai-quick.neutral:hover:not(:disabled) {
        border-color: #00aeec;
        background: #e6f7ff;
        color: #008ac5;
      }
      .bs-ai-quick:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .bs-ai-spacer {
        flex: 1;
      }

      /* 内嵌 API 快速配置表单 */
      .bs-ai-config {
        padding: 12px 14px;
        background: #f8fafc;
        border-bottom: 1px solid rgba(0, 0, 0, 0.08);
        display: flex;
        flex-direction: column;
        gap: 8px;
        overflow-y: auto;
      }
      .bs-ai-config-title {
        font-size: 12.5px;
        font-weight: 700;
        color: #18191c;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .bs-mode-tabs {
        display: flex;
        background: #e9ecf0;
        border-radius: 7px;
        padding: 2px;
        gap: 2px;
      }
      .bs-mode-tab {
        flex: 1;
        height: 26px;
        border: none;
        border-radius: 5px;
        background: transparent;
        color: #61666d;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s;
      }
      .bs-mode-tab.active {
        background: #fff;
        color: #fb7299;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
      }
      .bs-cloud-card {
        background: #fff;
        border: 1px solid rgba(251, 114, 153, 0.25);
        border-radius: 7px;
        padding: 8px 10px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .bs-cloud-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 12px;
      }
      .bs-cloud-credits {
        color: #fb7299;
        font-weight: 700;
      }
      .bs-inline-row {
        display: flex;
        gap: 6px;
      }
      .bs-inline-row .bs-input {
        flex: 1;
      }
      .bs-inline-row .bs-btn {
        flex: 0 0 auto;
        padding: 0 10px;
      }
      .bs-hint-note {
        font-size: 10.5px;
        color: #8c9199;
        line-height: 1.4;
      }
      .bs-field {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .bs-field label {
        font-size: 11px;
        color: #61666d;
        font-weight: 500;
      }
      .bs-input {
        height: 29px;
        border: 1px solid rgba(0, 0, 0, 0.14);
        border-radius: 6px;
        padding: 0 8px;
        font-size: 12px;
        background: #fff;
        color: #18191c;
        outline: none;
        width: 100%;
      }
      .bs-input:focus {
        border-color: #00aeec;
      }
      .bs-field-row {
        display: flex;
        gap: 8px;
      }
      .bs-field-row .bs-field {
        flex: 1;
      }
      .bs-config-actions {
        display: flex;
        gap: 6px;
        margin-top: 2px;
      }
      .bs-config-status {
        font-size: 11px;
        min-height: 15px;
        color: #61666d;
      }
      .bs-config-status.ok { color: #16a34a; }
      .bs-config-status.err { color: #dc2626; }

      /* 对话区 */
      .bs-ai-chat {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .bs-msg {
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-width: 100%;
      }
      .bs-msg.user {
        align-items: flex-end;
      }
      .bs-msg.assistant {
        align-items: flex-start;
      }
      .bs-bubble {
        padding: 9px 12px;
        border-radius: 11px;
        line-height: 1.65;
        font-size: 12.5px;
        word-break: break-word;
        max-width: 96%;
      }
      .bs-msg.user .bs-bubble {
        background: #fb7299;
        color: #fff;
        border-bottom-right-radius: 4px;
      }
      .bs-msg.assistant .bs-bubble {
        background: #f5f7fa;
        color: #222529;
        border: 1px solid rgba(0, 0, 0, 0.05);
        border-bottom-left-radius: 4px;
        width: 100%;
      }
      .bs-msg.assistant.error .bs-bubble {
        background: #fff1f2;
        border-color: #fecdd3;
        color: #be123c;
      }
      .bs-msg-meta {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 11px;
        color: #8c9199;
        padding: 0 2px;
      }
      .bs-mini-link {
        border: none;
        background: none;
        color: #008ac5;
        font-size: 11px;
        cursor: pointer;
        padding: 0;
      }
      .bs-mini-link:hover {
        text-decoration: underline;
      }

      /* Markdown 元素 */
      .bs-md-h {
        margin: 8px 0 4px;
        font-size: 13px;
        font-weight: 700;
        color: #18191c;
      }
      .bs-md-h:first-child { margin-top: 0; }
      .bs-md-li {
        margin: 3px 0;
        padding-left: 2px;
      }
      .bs-md-gap {
        height: 7px;
      }
      .bs-code {
        background: rgba(0, 0, 0, 0.06);
        padding: 1px 4px;
        border-radius: 4px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11.5px;
      }
      .bs-pre {
        background: #1e293b;
        color: #f8fafc;
        padding: 8px 10px;
        border-radius: 7px;
        overflow-x: auto;
        font-size: 11.5px;
        margin: 6px 0;
      }
      .bs-math-block {
        margin: 8px 0;
        padding: 8px 10px;
        background: #ffffff;
        border: 1px solid rgba(0, 0, 0, 0.06);
        border-radius: 8px;
        text-align: center;
        font-family: "Times New Roman", "STIX Two Math", Georgia, serif;
        font-size: 13.5px;
        overflow-x: auto;
      }
      .bs-math-inline {
        font-family: "Times New Roman", "STIX Two Math", Georgia, serif;
        font-size: 13px;
        padding: 0 2px;
      }
      .bs-math-rm {
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
        font-style: normal;
      }
      .bs-frac {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        vertical-align: middle;
        margin: 0 2px;
        line-height: 1.15;
        font-size: 0.92em;
      }
      .bs-frac-num {
        border-bottom: 1px solid currentColor;
        padding: 0 3px 1px;
      }
      .bs-frac-den {
        padding: 1px 3px 0;
      }
      .bs-sqrt {
        border-top: 1px solid currentColor;
        padding: 0 2px;
      }
      .bs-ts-link {
        display: inline-block;
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: #008ac5;
        background: #e6f7ff;
        border: 1px solid rgba(0, 174, 236, 0.28);
        padding: 0 5px;
        border-radius: 4px;
        cursor: pointer;
        margin: 0 2px;
        font-weight: 600;
        line-height: 17px;
      }
      .bs-ts-link:hover {
        background: #00aeec;
        color: #fff;
      }

      /* 翻译下拉与双语译文 */
      .bs-lang-select {
        height: 28px;
        max-width: 88px;
        border-radius: 7px;
        border: 1px solid rgba(0, 0, 0, 0.1);
        background: #fff;
        color: #61666d;
        font-size: 12px;
        padding: 0 5px;
        outline: none;
        cursor: pointer;
        flex-shrink: 0;
      }
      .bs-lang-select.active {
        background: #e6f7ff;
        border-color: #00aeec;
        color: #008ac5;
        font-weight: 600;
      }
      .bs-trans-banner {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 6px 10px;
        margin-bottom: 6px;
        border-radius: 8px;
        background: #f0f9ff;
        color: #0369a1;
        font-size: 12px;
      }
      .bs-trans {
        display: block;
        margin-top: 3px;
        font-size: 12px;
        color: #64748b;
        line-height: 1.5;
        font-weight: 400;
      }
      .bs-para-trans {
        display: block;
        margin-top: 6px;
        padding-top: 6px;
        border-top: 1px dashed rgba(0, 0, 0, 0.08);
        font-size: 12px;
        color: #64748b;
        line-height: 1.65;
      }

      /* AI 问答欢迎空状态（参考居中大胶囊风格） */
      .bs-ai-welcome {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 20px 16px;
        text-align: center;
        background: radial-gradient(circle at 50% 28%, rgba(236, 246, 255, 0.65) 0%, rgba(255, 255, 255, 0) 70%);
      }
      .bs-ai-welcome-logo {
        width: 58px;
        height: 58px;
        border-radius: 14px;
        margin-bottom: 20px;
        box-shadow: 0 8px 22px rgba(251, 114, 153, 0.22);
        user-select: none;
      }
      .bs-logo-img {
        width: 24px;
        height: 24px;
        border-radius: 6px;
        display: block;
        flex-shrink: 0;
      }
      .bs-fab-img {
        width: 18px;
        height: 18px;
        border-radius: 4px;
        display: block;
        flex-shrink: 0;
      }
      .bs-model-badge {
        font-size: 11.5px;
        font-weight: 500;
        color: #64748b;
        max-width: 210px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        user-select: none;
        padding: 0 4px;
      }

      /* 底部简约双图标 + 弹出菜单 */
      .bs-footer-min {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        padding: 7px 14px;
        border-top: 1px solid rgba(0, 0, 0, 0.06);
        background: #fafafa;
      }
      .bs-menu-wrap {
        position: relative;
        display: inline-flex;
      }
      .bs-footer-icon {
        width: 32px;
        height: 32px;
        border-radius: 8px;
        border: 1px solid rgba(0, 0, 0, 0.08);
        background: #ffffff;
        color: #475569;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }
      .bs-footer-icon:hover:not(:disabled) {
        border-color: #fb7299;
        color: #fb7299;
        background: #fff5f8;
      }
      .bs-footer-icon:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
      .bs-popover {
        position: absolute;
        bottom: calc(100% + 8px);
        right: 0;
        min-width: 152px;
        background: #ffffff;
        border: 1px solid rgba(15, 23, 42, 0.08);
        border-radius: 10px;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
        padding: 4px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        z-index: 20;
      }
      .bs-popover.bs-popover-left {
        right: auto;
        left: 0;
      }
      .bs-popover-item {
        width: 100%;
        text-align: left;
        border: none;
        background: transparent;
        color: #1e293b;
        font-size: 12px;
        padding: 7px 10px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.12s, color 0.12s;
      }
      .bs-popover-item:hover {
        background: #fff0f5;
        color: #fb7299;
      }
      .bs-msg-copy-btn {
        width: 24px;
        height: 24px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: #64748b;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s, color 0.15s;
      }
      .bs-msg-copy-btn:hover {
        background: rgba(0, 0, 0, 0.06);
        color: #fb7299;
      }
      .bs-prompt-pills {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        width: 100%;
      }
      .bs-prompt-pill {
        max-width: 92%;
        padding: 10px 18px;
        border-radius: 999px;
        border: 1px solid rgba(15, 23, 42, 0.06);
        background: #ffffff;
        color: #1e293b;
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
        box-shadow: 0 3px 12px rgba(15, 23, 42, 0.06);
        transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease, color 0.16s ease;
      }
      .bs-prompt-pill:hover:not(:disabled) {
        transform: translateY(-1px);
        border-color: rgba(251, 114, 153, 0.45);
        color: #fb7299;
        box-shadow: 0 6px 18px rgba(251, 114, 153, 0.14);
      }
      .bs-prompt-pill:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .bs-ai-welcome-hint {
        margin-top: 14px;
        font-size: 11.5px;
        color: #8c9199;
      }

      /* 底部大圆角卡片输入框 */
      .bs-composer-wrap {
        padding: 8px 12px 12px;
        background: linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, #f8fafc 40%);
      }
      .bs-composer {
        background: #ffffff;
        border: 1px solid rgba(15, 23, 42, 0.1);
        border-radius: 16px;
        padding: 10px 12px 8px;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06);
        display: flex;
        flex-direction: column;
        gap: 8px;
        transition: border-color 0.15s, box-shadow 0.15s;
      }
      .bs-composer:focus-within {
        border-color: rgba(0, 174, 236, 0.55);
        box-shadow: 0 4px 20px rgba(0, 174, 236, 0.12);
      }
      .bs-textarea {
        width: 100%;
        min-height: 24px;
        max-height: 88px;
        resize: none;
        border: none;
        padding: 0 2px;
        font-size: 13px;
        font-family: inherit;
        background: transparent;
        color: #18191c;
        outline: none;
        line-height: 1.5;
      }
      .bs-textarea::placeholder {
        color: #94a3b8;
      }
      .bs-composer-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .bs-composer-left {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .bs-composer-right {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .bs-composer-icon {
        width: 28px;
        height: 28px;
        border-radius: 999px;
        border: none;
        background: transparent;
        color: #008ac5;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s;
      }
      .bs-composer-icon:hover:not(:disabled) {
        background: #f0f9ff;
      }
      .bs-composer-icon:disabled {
        opacity: 0.35;
        cursor: not-allowed;
      }
      .bs-model-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 26px;
        max-width: 210px;
        padding: 0 8px;
        border-radius: 999px;
        border: none;
        background: transparent;
        color: #475569;
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.15s, color 0.15s;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .bs-model-pill:hover {
        background: #f1f5f9;
        color: #0f172a;
      }
      .bs-model-pill span {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .bs-send-btn {
        width: 30px;
        height: 30px;
        border-radius: 999px;
        border: none;
        background: linear-gradient(135deg, #60a5fa, #38bdf8);
        color: #fff;
        cursor: pointer;
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: transform 0.15s, opacity 0.15s, background 0.15s;
      }
      .bs-send-btn:hover:not(:disabled) {
        transform: scale(1.04);
      }
      .bs-send-btn.stop {
        background: #ef4444;
      }
      .bs-send-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }

      /* Toast */
      .bs-toast {
        position: absolute;
        left: 50%;
        bottom: 54px;
        transform: translateX(-50%) translateY(8px);
        background: rgba(24, 25, 28, 0.88);
        color: #fff;
        font-size: 12px;
        padding: 6px 14px;
        border-radius: 999px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.2s, transform 0.2s;
        white-space: nowrap;
      }
      .bs-toast.show {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
    </style>

    <div class="bs-fab bs-hidden" id="bsFab" title="展开哔搭子面板">
      <img class="bs-fab-img" src="${LOGO_URL}" alt="哔搭子" />
      <span>哔搭子</span>
      <span class="bs-fab-badge" id="bsFabBadge">0</span>
    </div>

    <div class="bs-panel bs-hidden" id="bsPanel">
      <div class="bs-header" id="bsHeader">
        <div class="bs-title-wrap">
          <img class="bs-logo-img" src="${LOGO_URL}" alt="哔搭子" />
          <span class="bs-title">哔搭子</span>
        </div>
        <div class="bs-header-actions">
          <select class="bs-select bs-hidden" id="bsTrackSelect" title="切换字幕轨道"></select>
          <button class="bs-icon-btn" id="bsRefreshBtn" title="重新获取字幕">
            <svg class="bs-svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
              <polyline points="21 3 21 9 15 9"/>
            </svg>
          </button>
          <button class="bs-icon-btn" id="bsCollapseBtn" title="收起面板">
            <svg class="bs-svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
      </div>

      <div class="bs-tabs">
        <button class="bs-tab active" id="bsTabSubtitle">
          <svg class="bs-svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="8" y1="13" x2="16" y2="13"/>
            <line x1="8" y1="17" x2="13" y2="17"/>
          </svg>
          <span>口播字幕</span>
          <span class="bs-tab-pill" id="bsCount">0</span>
        </button>
        <button class="bs-tab" id="bsTabAi">
          <svg class="bs-svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/>
            <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>
          </svg>
          <span>AI 问答</span>
        </button>
      </div>

      <!-- Tab 1: 口播字幕 -->
      <div class="bs-pane" id="bsPaneSubtitle">
        <div class="bs-toolbar">
          <input class="bs-search" id="bsSearch" type="text" placeholder="搜索字幕..." />
          <select class="bs-lang-select" id="bsTranslateSelect" title="内置多语言翻译（双语对照）">
            <option value="off">原文</option>
            <option value="zh-Hans">译·中文</option>
            <option value="en">译·English</option>
            <option value="ja">译·日本語</option>
            <option value="ko">译·한국어</option>
            <option value="zh-Hant">译·繁體</option>
          </select>
          <button class="bs-chip active" id="bsFollowBtn" title="自动跟随视频播放高亮滚动">跟随</button>
          <button class="bs-chip" id="bsViewBtn" title="切换时间轴 / 纯文本段落模式">段落</button>
        </div>

        <div class="bs-body" id="bsBody"></div>

        <div class="bs-footer-min">
          <div class="bs-menu-wrap">
            <button class="bs-footer-icon" id="bsCopyMenuBtn" title="复制字幕" type="button" disabled>
              <svg class="bs-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
              </svg>
            </button>
            <div class="bs-popover bs-hidden" id="bsCopyPopover">
              <button class="bs-popover-item" id="bsCopyPlain" type="button">复制纯文本口播稿</button>
              <button class="bs-popover-item" id="bsCopyTime" type="button">复制带时间戳字幕</button>
            </div>
          </div>
          <div class="bs-menu-wrap">
            <button class="bs-footer-icon" id="bsExportMenuBtn" title="导出字幕文件" type="button" disabled>
              <svg class="bs-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
            </button>
            <div class="bs-popover bs-hidden" id="bsExportPopover">
              <button class="bs-popover-item" id="bsExportTxt" type="button">导出 TXT 文本</button>
              <button class="bs-popover-item" id="bsExportSrt" type="button">导出 SRT 字幕</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Tab 2: AI 问答 -->
      <div class="bs-pane bs-hidden" id="bsPaneAi">
        <!-- 内嵌双模式配置面板 -->
        <div class="bs-ai-config bs-hidden" id="bsAiConfigBox">
          <div class="bs-ai-config-title">
            <span>AI 服务配置</span>
            <button class="bs-mini-link" id="bsAiConfigClose">收起</button>
          </div>
          <div class="bs-mode-tabs">
            <button class="bs-mode-tab active" id="bsTabCloud" type="button">会员激活码（免配置）</button>
            <button class="bs-mode-tab" id="bsTabByok" type="button">自带 API Key（免费）</button>
          </div>

          <!-- 视图 1：会员激活码 -->
          <div id="bsViewCloud" style="display:flex;flex-direction:column;gap:7px;">
            <div id="bsCloudAuthBox" style="display:flex;flex-direction:column;gap:7px;">
              <div class="bs-mode-tabs">
                <button class="bs-mode-tab active" data-bs-auth="pwd" type="button">密码登录</button>
                <button class="bs-mode-tab" data-bs-auth="otp" type="button">验证码登录</button>
                <button class="bs-mode-tab" data-bs-auth="reg" type="button">首次注册</button>
              </div>
              <div class="bs-field">
                <div class="bs-inline-row">
                  <input class="bs-input" id="bsCloudEmail" type="email" placeholder="输入邮箱地址" />
                  <button class="bs-btn bs-hidden" id="bsCloudSendOtp" type="button">发验证码</button>
                </div>
              </div>
              <div class="bs-field" id="bsCloudPwdField">
                <input class="bs-input" id="bsCloudPassword" type="password" placeholder="输入登录密码（至少 6 位）" />
              </div>
              <div class="bs-field-row bs-hidden" id="bsCloudOtpRow">
                <div class="bs-field">
                  <input class="bs-input" id="bsCloudOtp" type="text" maxlength="6" placeholder="6 位验证码" />
                </div>
                <div class="bs-field bs-hidden" id="bsCloudInviteField">
                  <input class="bs-input" id="bsCloudInvite" type="text" placeholder="邀请码（选填，各+5）" />
                </div>
              </div>
              <button class="bs-btn primary" id="bsCloudLogin" type="button">密码登录</button>
            </div>

            <div id="bsCloudAccountBox" class="bs-hidden" style="display:flex;flex-direction:column;gap:7px;">
              <div class="bs-cloud-card">
                <div class="bs-cloud-top">
                  <strong id="bsCloudUserEmail">-</strong>
                  <span class="bs-cloud-credits">余额 <span id="bsCloudCredits">0</span> 积分</span>
                </div>
                <div class="bs-cloud-top" style="font-size:11px;color:#61666d;">
                  <span>邀请码：<strong id="bsCloudMyInvite">-</strong></span>
                  <div style="display:flex;gap:6px;">
                    <button class="bs-mini-link" id="bsCloudCopyInvite" type="button">复制</button>
                    <button class="bs-mini-link" id="bsCloudConsole" type="button">控制台</button>
                    <button class="bs-mini-link" id="bsCloudLogout" type="button">退出</button>
                  </div>
                </div>
              </div>
              <div class="bs-field">
                <label>输入积分激活码 / 卡密充值</label>
                <div class="bs-inline-row">
                  <input class="bs-input" id="bsCloudRedeemInput" type="text" placeholder="如 BILI100-XXXX-XXXX" />
                  <button class="bs-btn primary" id="bsCloudRedeemBtn" type="button">兑换</button>
                </div>
              </div>
            </div>

            <div class="bs-hint-note">本插件免费开源，仅官方渠道提供免配置积分，谨防第三方倒卖。</div>
          </div>

          <!-- 视图 2：自带 API Key -->
          <div id="bsViewByok" class="bs-hidden" style="display:flex;flex-direction:column;gap:7px;">
            <div class="bs-field-row">
              <div class="bs-field">
                <label>服务商预设</label>
                <select class="bs-input" id="bsCfgPreset">
                  <option value="deepseek">DeepSeek</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="kimi">月之暗面 Kimi</option>
                  <option value="siliconflow">硅基流动</option>
                  <option value="ollama">本地 Ollama</option>
                  <option value="custom">自定义兼容接口</option>
                </select>
              </div>
              <div class="bs-field">
                <label>API 格式</label>
                <select class="bs-input" id="bsCfgFormat">
                  <option value="openai">OpenAI 兼容</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="ollama">Ollama 原生</option>
                </select>
              </div>
            </div>
            <div class="bs-field">
              <label>Base URL（接口地址）</label>
              <input class="bs-input" id="bsCfgBaseUrl" type="text" placeholder="https://api.deepseek.com/v1" />
            </div>
            <div class="bs-field-row">
              <div class="bs-field">
                <label>模型名称（Model）</label>
                <input class="bs-input" id="bsCfgModel" type="text" placeholder="deepseek-chat" />
              </div>
              <div class="bs-field">
                <label>API Key（Ollama可留空）</label>
                <input class="bs-input" id="bsCfgKey" type="password" placeholder="sk-..." />
              </div>
            </div>
            <div class="bs-config-actions">
              <button class="bs-btn primary" id="bsCfgSave" type="button">保存配置</button>
              <button class="bs-btn" id="bsCfgTest" type="button">测试连接</button>
            </div>
          </div>

          <div class="bs-config-status" id="bsCfgStatus"></div>
        </div>

        <div class="bs-ai-chat" id="bsAiChat"></div>

        <div class="bs-composer-wrap">
          <div class="bs-composer">
            <textarea class="bs-textarea" id="bsAiInput" rows="1" placeholder="聊聊这个视频，输入问题 Enter 发送..."></textarea>
            <div class="bs-composer-bar">
              <div class="bs-composer-left">
                <button class="bs-composer-icon" id="bsAiClear" title="新对话 / 清空记录" type="button">
                  <svg class="bs-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="12" y1="5" x2="12" y2="19"/>
                    <line x1="5" y1="12" x2="19" y2="12"/>
                  </svg>
                </button>
              </div>
              <div class="bs-composer-right">
                <span class="bs-model-badge" id="bsModelLabel">云端模型</span>
                <button class="bs-send-btn" id="bsAiSend" title="发送" type="button">
                  <svg class="bs-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="12" y1="19" x2="12" y2="5"/>
                    <polyline points="5 12 12 5 19 12"/>
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="bs-toast" id="bsToast"></div>
    </div>
  `;

  // DOM 引用
  const elFab = shadow.getElementById('bsFab');
  const elFabBadge = shadow.getElementById('bsFabBadge');
  const elPanel = shadow.getElementById('bsPanel');
  const elHeader = shadow.getElementById('bsHeader');
  const elCount = shadow.getElementById('bsCount');
  const elTrackSelect = shadow.getElementById('bsTrackSelect');
  const elRefreshBtn = shadow.getElementById('bsRefreshBtn');
  const elCollapseBtn = shadow.getElementById('bsCollapseBtn');

  const elTabSubtitle = shadow.getElementById('bsTabSubtitle');
  const elTabAi = shadow.getElementById('bsTabAi');
  const elPaneSubtitle = shadow.getElementById('bsPaneSubtitle');
  const elPaneAi = shadow.getElementById('bsPaneAi');

  const elSearch = shadow.getElementById('bsSearch');
  const elTranslateSelect = shadow.getElementById('bsTranslateSelect');
  const elFollowBtn = shadow.getElementById('bsFollowBtn');
  const elViewBtn = shadow.getElementById('bsViewBtn');
  const elBody = shadow.getElementById('bsBody');
  const elCopyMenuBtn = shadow.getElementById('bsCopyMenuBtn');
  const elCopyPopover = shadow.getElementById('bsCopyPopover');
  const elExportMenuBtn = shadow.getElementById('bsExportMenuBtn');
  const elExportPopover = shadow.getElementById('bsExportPopover');
  const elCopyPlain = shadow.getElementById('bsCopyPlain');
  const elCopyTime = shadow.getElementById('bsCopyTime');
  const elExportTxt = shadow.getElementById('bsExportTxt');
  const elExportSrt = shadow.getElementById('bsExportSrt');

  const elAiClear = shadow.getElementById('bsAiClear');
  const elAiConfigToggle = shadow.getElementById('bsAiConfigToggle');
  const elModelLabel = shadow.getElementById('bsModelLabel');
  const elAiConfigBox = shadow.getElementById('bsAiConfigBox');
  const elAiConfigClose = shadow.getElementById('bsAiConfigClose');
  const elTabCloud = shadow.getElementById('bsTabCloud');
  const elTabByok = shadow.getElementById('bsTabByok');
  const elViewCloud = shadow.getElementById('bsViewCloud');
  const elViewByok = shadow.getElementById('bsViewByok');
  const elCloudAuthBox = shadow.getElementById('bsCloudAuthBox');
  const elCloudAccountBox = shadow.getElementById('bsCloudAccountBox');
  const elCloudEmail = shadow.getElementById('bsCloudEmail');
  const elCloudPwdField = shadow.getElementById('bsCloudPwdField');
  const elCloudPassword = shadow.getElementById('bsCloudPassword');
  const elCloudOtpRow = shadow.getElementById('bsCloudOtpRow');
  const elCloudOtp = shadow.getElementById('bsCloudOtp');
  const elCloudInviteField = shadow.getElementById('bsCloudInviteField');
  const elCloudInvite = shadow.getElementById('bsCloudInvite');
  const elCloudSendOtp = shadow.getElementById('bsCloudSendOtp');
  const elCloudLogin = shadow.getElementById('bsCloudLogin');
  let bsAuthMode = 'pwd'; // 'pwd' | 'otp' | 'reg'
  const elCloudUserEmail = shadow.getElementById('bsCloudUserEmail');
  const elCloudCredits = shadow.getElementById('bsCloudCredits');
  const elCloudMyInvite = shadow.getElementById('bsCloudMyInvite');
  const elCloudCopyInvite = shadow.getElementById('bsCloudCopyInvite');
  const elCloudConsole = shadow.getElementById('bsCloudConsole');
  const elCloudLogout = shadow.getElementById('bsCloudLogout');
  const elCloudRedeemInput = shadow.getElementById('bsCloudRedeemInput');
  const elCloudRedeemBtn = shadow.getElementById('bsCloudRedeemBtn');
  const elCfgPreset = shadow.getElementById('bsCfgPreset');
  const elCfgFormat = shadow.getElementById('bsCfgFormat');
  const elCfgBaseUrl = shadow.getElementById('bsCfgBaseUrl');
  const elCfgModel = shadow.getElementById('bsCfgModel');
  const elCfgKey = shadow.getElementById('bsCfgKey');
  const elCfgSave = shadow.getElementById('bsCfgSave');
  const elCfgTest = shadow.getElementById('bsCfgTest');
  const elCfgStatus = shadow.getElementById('bsCfgStatus');
  const elAiChat = shadow.getElementById('bsAiChat');
  const elAiInput = shadow.getElementById('bsAiInput');
  const elAiSend = shadow.getElementById('bsAiSend');

  const elToast = shadow.getElementById('bsToast');

  let toastTimer = null;
  function showToast(msg) {
    elToast.textContent = msg;
    elToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.remove('show'), 2200);
  }

  // ==================== 渲染逻辑 ====================
  function updateVisibility() {
    const hasVideo = Boolean(parseVideoFromUrl());
    if (!hasVideo) {
      elFab.classList.add('bs-hidden');
      elPanel.classList.add('bs-hidden');
      return;
    }
    if (state.expanded) {
      elPanel.classList.remove('bs-hidden');
      elFab.classList.add('bs-hidden');
    } else {
      elPanel.classList.add('bs-hidden');
      elFab.classList.remove('bs-hidden');
    }
  }

  function updateTabs() {
    const isSub = state.activeTab === 'subtitle';
    elTabSubtitle.classList.toggle('active', isSub);
    elTabAi.classList.toggle('active', !isSub);
    elPaneSubtitle.classList.toggle('bs-hidden', !isSub);
    elPaneAi.classList.toggle('bs-hidden', isSub);

    if (!isSub) {
      state.aiShowConfig = false;
      renderAiConfigBox();
      renderAiChat();
    }
  }

  function updateToolbarAndFooter() {
    const count = state.subtitles.length;
    elCount.textContent = String(count);
    elFabBadge.textContent = state.loading ? '...' : String(count);

    elFollowBtn.classList.toggle('active', settings.autoScroll);
    elViewBtn.classList.toggle('active', state.viewMode === 'article');
    elViewBtn.textContent = state.viewMode === 'article' ? '时间轴' : '段落';

    const hasSubtitles = count > 0 && !state.loading;
    elCopyMenuBtn.disabled = !hasSubtitles;
    elExportMenuBtn.disabled = !hasSubtitles;
    elCopyPlain.disabled = !hasSubtitles;
    elCopyTime.disabled = !hasSubtitles;
    elExportTxt.disabled = !hasSubtitles;
    elExportSrt.disabled = !hasSubtitles;

    // 翻译选择器状态
    elTranslateSelect.value = state.translateLang;
    elTranslateSelect.disabled = !hasSubtitles || state.translating;
    elTranslateSelect.classList.toggle('active', state.translateLang !== 'off');

    // AI 底部输入栏状态
    elAiClear.disabled = state.aiMessages.length === 0 || state.aiGenerating;

    const configured = isAiConfigured();
    const isCloud = (aiConfig.mode || 'cloud') === 'cloud';
    if (!configured) {
      elModelLabel.textContent = '请在插件图标中配置 AI';
    } else if (isCloud) {
      elModelLabel.textContent = `云端模型 · 余额 ${aiConfig.cloudCredits ?? 0}`;
    } else {
      const presetLabel = AI_PRESETS[aiConfig.preset]?.label || aiConfig.format.toUpperCase();
      elModelLabel.textContent = `${presetLabel} · ${aiConfig.model}`;
    }

    elAiSend.classList.toggle('stop', state.aiGenerating);
    elAiSend.title = state.aiGenerating ? '停止生成' : '发送';
    elAiSend.innerHTML = state.aiGenerating
      ? '<svg class="bs-svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>'
      : '<svg class="bs-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
    elAiSend.disabled = !state.aiGenerating && !hasSubtitles;

    // 轨道下拉框
    if (state.tracks.length > 0) {
      elTrackSelect.classList.remove('bs-hidden');
      elTrackSelect.innerHTML = state.tracks
        .map(
          (t, i) =>
            `<option value="${i}" ${i === state.activeTrackIndex ? 'selected' : ''}>${escapeHtml(
              t.lanDoc
            )}</option>`
        )
        .join('');
    } else {
      elTrackSelect.classList.add('bs-hidden');
      elTrackSelect.innerHTML = '';
    }
  }

  function renderBody() {
    updateToolbarAndFooter();

    if (state.loading) {
      elBody.innerHTML = `
        <div class="bs-state">
          <div class="bs-spinner"></div>
          <div class="bs-state-title">正在自动提取口播字幕...</div>
          <div class="bs-state-desc">正在读取视频字幕轨道，请稍候</div>
        </div>
      `;
      return;
    }

    if (state.error) {
      const isInvalidated = String(state.error).includes('Extension context invalidated');
      const title = isInvalidated ? '插件已更新，请刷新当前页面' : '获取字幕失败';
      const desc = isInvalidated
        ? '插件刚刚重新加载，当前页面需要刷新一次才能重新连接插件（无需配置 AI API 也能正常查看口播字幕）。'
        : state.error;
      const btnText = isInvalidated ? '立即刷新页面' : '重新获取';
      elBody.innerHTML = `
        <div class="bs-state">
          <div class="bs-state-title">${escapeHtml(title)}</div>
          <div class="bs-state-desc">${escapeHtml(desc)}</div>
          <button class="bs-retry-btn" id="bsRetryBtn">${escapeHtml(btnText)}</button>
        </div>
      `;
      const retryBtn = shadow.getElementById('bsRetryBtn');
      if (retryBtn) {
        retryBtn.addEventListener('click', () => {
          if (isInvalidated) {
            location.reload();
          } else {
            loadCurrentVideoSubtitles(true);
          }
        });
      }
      return;
    }

    if (!state.subtitles.length) {
      const desc = !state.isLogin
        ? '未检测到 B 站登录状态。B 站的 AI 口播字幕需要登录后才可获取，请先登录 B 站账号后再点刷新。'
        : '该视频目前没有 AI 生成字幕或 UP 主上传的 CC 字幕（部分纯音乐/新发布视频可能尚未生成）。';
      elBody.innerHTML = `
        <div class="bs-state">
          <div class="bs-state-title">暂无可用口播字幕</div>
          <div class="bs-state-desc">${escapeHtml(desc)}</div>
          <button class="bs-retry-btn" id="bsRetryBtn">重新检测</button>
        </div>
      `;
      const retryBtn = shadow.getElementById('bsRetryBtn');
      if (retryBtn) retryBtn.addEventListener('click', () => loadCurrentVideoSubtitles(true));
      return;
    }

    const query = state.searchQuery.trim();
    const filtered = query
      ? state.subtitles.filter((item) => {
          const q = query.toLowerCase();
          const tr = getTranslatedLine(item.index).toLowerCase();
          return item.content.toLowerCase().includes(q) || tr.includes(q);
        })
      : state.subtitles;

    if (!filtered.length) {
      elBody.innerHTML = `
        <div class="bs-state">
          <div class="bs-state-title">未找到匹配内容</div>
          <div class="bs-state-desc">没有包含「${escapeHtml(query)}」的字幕句子</div>
        </div>
      `;
      return;
    }

    const transBanner = state.translating
      ? '<div class="bs-trans-banner">正在翻译全部口播字幕，请稍候...</div>'
      : '';

    if (state.viewMode === 'article') {
      const paragraphs = buildArticleParagraphs(filtered);
      elBody.innerHTML =
        transBanner +
        paragraphs
          .map(
            (p) => `
          <div class="bs-para ${p.index === state.activeParaIndex ? 'active' : ''}" data-para-index="${p.index}" data-from="${p.from}" data-to="${p.to}" title="点击跳转到 ${formatTime(p.from)}">
            <span class="bs-para-time">[${formatTime(p.from)}]</span>${highlightText(p.text, query)}
            ${p.transText ? `<span class="bs-para-trans">${highlightText(p.transText, query)}</span>` : ''}
          </div>
        `
          )
          .join('');
    } else {
      elBody.innerHTML =
        transBanner +
        filtered
          .map((item) => {
            const tr = getTranslatedLine(item.index);
            return `
          <div class="bs-item ${item.index === state.activeIndex ? 'active' : ''}" data-index="${item.index}" data-from="${item.from}">
            <span class="bs-time">${formatTime(item.from)}</span>
            <span class="bs-text">
              ${highlightText(item.content, query)}
              ${tr ? `<span class="bs-trans">${highlightText(tr, query)}</span>` : ''}
            </span>
          </div>
        `;
          })
          .join('');
    }
  }

  function renderAiConfigBox() {
    elAiConfigBox.classList.toggle('bs-hidden', !state.aiShowConfig);
    if (state.aiShowConfig) {
      const isCloud = (aiConfig.mode || 'cloud') === 'cloud';
      elTabCloud.classList.toggle('active', isCloud);
      elTabByok.classList.toggle('active', !isCloud);
      elViewCloud.classList.toggle('bs-hidden', !isCloud);
      elViewByok.classList.toggle('bs-hidden', isCloud);

      const loggedIn = Boolean(aiConfig.cloudToken);
      elCloudAuthBox.classList.toggle('bs-hidden', loggedIn);
      elCloudAccountBox.classList.toggle('bs-hidden', !loggedIn);
      if (loggedIn) {
        elCloudUserEmail.textContent = aiConfig.cloudEmail || '已登录用户';
        elCloudCredits.textContent = String(aiConfig.cloudCredits ?? 0);
        elCloudMyInvite.textContent = aiConfig.cloudInviteCode || '-';
      }

      elCfgPreset.value = aiConfig.preset || 'custom';
      elCfgFormat.value = aiConfig.format || 'openai';
      elCfgBaseUrl.value = aiConfig.baseUrl || '';
      elCfgModel.value = aiConfig.model || '';
      elCfgKey.value = aiConfig.apiKey || '';
    }
  }

  function renderAiChat(scrollToBottom = true) {
    updateToolbarAndFooter();

    if (!state.subtitles.length && !state.aiMessages.length) {
      elAiChat.innerHTML = `
        <div class="bs-state">
          <div class="bs-state-title">等待视频口播字幕</div>
          <div class="bs-state-desc">当前视频尚无可用字幕，获取字幕后即可使用 AI 总结与口播问答。</div>
        </div>
      `;
      return;
    }

    if (!state.aiMessages.length) {
      const configured = isAiConfigured();
      elAiChat.innerHTML = `
        <div class="bs-ai-welcome">
          <img class="bs-ai-welcome-logo" src="${LOGO_URL}" alt="哔搭子" />
          <div class="bs-prompt-pills">
            <button class="bs-prompt-pill" data-quick-prompt="summarize" type="button">一键总结这期视频的核心内容</button>
            <button class="bs-prompt-pill" data-quick-prompt="keypoints" type="button">提炼视频里最有价值的干货知识点</button>
            <button class="bs-prompt-pill" data-quick-prompt="outline" type="button">按时间顺序生成章节大纲</button>
          </div>
          ${
            configured
              ? '<div class="bs-ai-welcome-hint">AI 回复中的时间戳可一键点击跳转原视频</div>'
              : '<div class="bs-ai-welcome-hint">请点击浏览器右上角「哔搭子」图标登录或配置 AI</div>'
          }
        </div>
      `;
      return;
    }

    elAiChat.innerHTML = state.aiMessages
      .map((msg, idx) => {
        if (msg.role === 'user') {
          return `
            <div class="bs-msg user">
              <div class="bs-bubble">${escapeHtml(msg.content).replace(/\n/g, '<br/>')}</div>
            </div>
          `;
        }
        const isLastStreaming = state.aiGenerating && idx === state.aiMessages.length - 1;
        const bodyHtml = msg.content
          ? renderMarkdown(msg.content)
          : isLastStreaming
          ? '<span style="color:#8c9199;">正在思考并阅读口播字幕...</span>'
          : '';
        return `
          <div class="bs-msg assistant ${msg.error ? 'error' : ''}">
            <div class="bs-bubble">${bodyHtml}</div>
            ${
              !isLastStreaming && msg.content && !msg.error
                ? `<div class="bs-msg-meta">
                     <div class="bs-menu-wrap">
                       <button class="bs-msg-copy-btn" data-toggle-msg-copy="${idx}" title="复制回答" type="button">
                         <svg class="bs-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                           <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
                           <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                         </svg>
                       </button>
                       <div class="bs-popover bs-popover-left bs-hidden" data-msg-copy-menu="${idx}">
                         <button class="bs-popover-item" data-copy-idx="${idx}" type="button">复制干净纯文本</button>
                         <button class="bs-popover-item" data-copy-md-idx="${idx}" type="button">复制原始 Markdown</button>
                       </div>
                     </div>
                   </div>`
                : ''
            }
          </div>
        `;
      })
      .join('');

    if (scrollToBottom) {
      elAiChat.scrollTop = elAiChat.scrollHeight;
    }
  }

  // ==================== AI 流式对话 ====================
  function abortAiStream() {
    if (activeAiPort) {
      try {
        activeAiPort.postMessage({ type: 'ABORT' });
        activeAiPort.disconnect();
      } catch (_) {}
      activeAiPort = null;
    }
    state.aiGenerating = false;
  }

  function sendAiPrompt(userText) {
    const text = String(userText || '').trim();
    if (!text) return;

    if (!state.subtitles.length) {
      showToast('当前视频暂无字幕，无法进行 AI 分析');
      return;
    }

    if (!isAiConfigured()) {
      state.activeTab = 'ai';
      state.aiShowConfig = false;
      updateTabs();
      showToast('请点击浏览器右上角「哔搭子」图标登录或配置 AI');
      return;
    }

    abortAiStream();

    state.activeTab = 'ai';
    state.aiShowConfig = false;
    state.aiMessages.push({ role: 'user', content: text });
    const historyToSend = state.aiMessages
      .filter((m) => !m.error && m.content)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    state.aiMessages.push({ role: 'assistant', content: '' });
    state.aiGenerating = true;
    updateTabs();

    const assistantIdx = state.aiMessages.length - 1;
    let port;
    try {
      port = chrome.runtime.connect({ name: 'ai-stream' });
    } catch (err) {
      state.aiGenerating = false;
      state.aiMessages[assistantIdx].error = true;
      state.aiMessages[assistantIdx].content = '插件刚刚更新，请先按 Cmd+R 刷新当前 B 站视频页后再试。';
      renderAiChat(true);
      return;
    }
    activeAiPort = port;

    port.onMessage.addListener((msg) => {
      if (port !== activeAiPort) return;
      if (msg.type === 'CHUNK') {
        state.aiMessages[assistantIdx].content += msg.chunk || '';
        renderAiChat(true);
      } else if (msg.type === 'META' && msg.meta) {
        if (typeof msg.meta.credits === 'number') {
          aiConfig = { ...aiConfig, cloudCredits: msg.meta.credits };
          chrome.storage.local.set({ aiConfig });
          if (msg.meta.inviteRewarded) {
            showToast('首次总结完成！你和邀请人各获赠 +5 积分');
          }
        }
      } else if (msg.type === 'DONE') {
        state.aiGenerating = false;
        activeAiPort = null;
        try { port.disconnect(); } catch (_) {}
        if (!state.aiMessages[assistantIdx].content.trim()) {
          state.aiMessages[assistantIdx].content = '（模型未返回内容）';
        }
        renderAiChat(true);
      } else if (msg.type === 'ABORTED') {
        state.aiGenerating = false;
        activeAiPort = null;
        if (!state.aiMessages[assistantIdx].content.trim()) {
          state.aiMessages[assistantIdx].content = '（已停止生成）';
        }
        renderAiChat(false);
      } else if (msg.type === 'ERROR') {
        state.aiGenerating = false;
        activeAiPort = null;
        try { port.disconnect(); } catch (_) {}
        state.aiMessages[assistantIdx].error = true;
        state.aiMessages[assistantIdx].content = msg.error || 'AI 请求失败';
        renderAiChat(true);
      }
    });

    port.onDisconnect.addListener(() => {
      if (port === activeAiPort && state.aiGenerating) {
        state.aiGenerating = false;
        activeAiPort = null;
        if (!state.aiMessages[assistantIdx].content.trim()) {
          state.aiMessages[assistantIdx].error = true;
          state.aiMessages[assistantIdx].content = '与后台服务断开连接，请刷新当前 B 站页面后重试。';
        }
        renderAiChat(false);
      }
    });

    port.postMessage({
      type: 'START_AI_CHAT',
      payload: {
        config: aiConfig,
        systemPrompt: buildAiSystemPrompt(),
        messages: historyToSend,
        meta: {
          videoBvid: state.videoInfo?.bvid || '',
          videoDuration: state.videoInfo?.duration || 0,
          action: state.aiMessages.length <= 2 ? 'summary' : 'qa'
        }
      }
    });
  }

  // ==================== 数据拉取 ====================
  let currentRequestId = 0;

  async function loadCurrentVideoSubtitles(force = false) {
    const parsed = parseVideoFromUrl();
    updateVisibility();
    if (!parsed) return;
    if (!force && parsed.key === state.videoKey) return;

    // 切换视频时重置 AI 对话与翻译状态
    abortAiStream();
    state.aiMessages = [];
    state.translateLang = 'off';
    state.translating = false;
    state.translatedTexts = null;

    state.videoKey = parsed.key;
    state.loading = true;
    state.error = '';
    state.subtitles = [];
    state.tracks = [];
    state.activeTrackIndex = -1;
    state.activeIndex = -1;
    renderBody();
    if (state.activeTab === 'ai') renderAiChat();

    const reqId = ++currentRequestId;

    try {
      const res = await chrome.runtime.sendMessage({
        type: 'GET_VIDEO_SUBTITLES',
        payload: {
          bvid: parsed.bvid,
          aid: parsed.aid,
          page: parsed.page
        }
      });

      if (reqId !== currentRequestId) return;

      if (!res || !res.ok) {
        state.loading = false;
        state.error = res?.error || '无法连接到扩展后台服务';
        renderBody();
        if (state.activeTab === 'ai') renderAiChat();
        return;
      }

      state.loading = false;
      state.videoInfo = res.videoInfo;
      state.tracks = res.tracks || [];
      state.activeTrackIndex = res.activeTrackIndex ?? -1;
      state.subtitles = res.subtitles || [];
      state.isLogin = res.isLogin !== false;
      renderBody();
      if (state.activeTab === 'ai') renderAiChat();
    } catch (err) {
      if (reqId !== currentRequestId) return;
      state.loading = false;
      state.error = err?.message || '请求字幕时发生异常';
      renderBody();
      if (state.activeTab === 'ai') renderAiChat();
    }
  }

  async function switchTrack(trackIndex) {
    const track = state.tracks[trackIndex];
    if (!track) return;

    state.activeTrackIndex = trackIndex;
    state.loading = true;
    state.error = '';
    renderBody();

    const reqId = ++currentRequestId;
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'FETCH_SUBTITLE_TRACK',
        payload: { url: track.url }
      });
      if (reqId !== currentRequestId) return;

      state.loading = false;
      if (!res || !res.ok) {
        state.error = res?.error || '切换字幕失败';
      } else {
        state.subtitles = res.subtitles || [];
        state.activeIndex = -1;
        state.activeParaIndex = -1;
        state.translateLang = 'off';
        state.translating = false;
        state.translatedTexts = null;
      }
      renderBody();
    } catch (err) {
      if (reqId !== currentRequestId) return;
      state.loading = false;
      state.error = err?.message || '切换字幕异常';
      renderBody();
    }
  }

  // ==================== 播放器实时同步 ====================
  function scrollItemIntoCenter(targetEl) {
    if (!targetEl || !settings.autoScroll || !state.expanded || Date.now() <= state.userScrollingUntil) return;
    const bodyRect = elBody.getBoundingClientRect();
    const itemRect = targetEl.getBoundingClientRect();
    const offset = itemRect.top - bodyRect.top - bodyRect.height / 2 + itemRect.height / 2;
    elBody.scrollTop += offset;
  }

  function syncWithPlayer() {
    if (!state.subtitles.length || state.activeTab !== 'subtitle') return;
    const video = getVideoElement();
    if (!video) return;

    const currentTime = Number(video.currentTime) || 0;

    if (state.viewMode === 'article') {
      const paraEls = elBody.querySelectorAll('.bs-para');
      if (!paraEls.length) return;
      let foundPara = -1;
      for (const el of paraEls) {
        const from = parseFloat(el.dataset.from);
        const to = parseFloat(el.dataset.to);
        if (currentTime >= from && currentTime <= to + 0.5) {
          foundPara = parseInt(el.dataset.paraIndex, 10);
          break;
        }
      }
      if (foundPara === state.activeParaIndex) return;
      state.activeParaIndex = foundPara;

      const prevActive = elBody.querySelector('.bs-para.active');
      if (prevActive) prevActive.classList.remove('active');
      if (foundPara !== -1) {
        const nextActive = elBody.querySelector(`.bs-para[data-para-index="${foundPara}"]`);
        if (nextActive) {
          nextActive.classList.add('active');
          scrollItemIntoCenter(nextActive);
        }
      }
      return;
    }

    let lo = 0;
    let hi = state.subtitles.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const item = state.subtitles[mid];
      if (currentTime >= item.from && currentTime <= item.to + 0.3) {
        found = item.index;
        break;
      } else if (currentTime < item.from) {
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    if (found === state.activeIndex) return;
    state.activeIndex = found;

    const prevActive = elBody.querySelector('.bs-item.active');
    if (prevActive) prevActive.classList.remove('active');

    if (found !== -1) {
      const nextActive = elBody.querySelector(`.bs-item[data-index="${found}"]`);
      if (nextActive) {
        nextActive.classList.add('active');
        scrollItemIntoCenter(nextActive);
      }
    }
  }

  // ==================== 面板拖拽 ====================
  function initDrag() {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let initLeft = 0;
    let initTop = 0;

    elHeader.addEventListener('mousedown', (e) => {
      if (e.target.closest('button, select, input')) return;
      dragging = true;
      const rect = elPanel.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      initLeft = rect.left;
      initTop = rect.top;
      elPanel.style.right = 'auto';
      elPanel.style.left = `${initLeft}px`;
      elPanel.style.top = `${initTop}px`;
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const maxLeft = Math.max(0, window.innerWidth - elPanel.offsetWidth);
      const maxTop = Math.max(0, window.innerHeight - 48);
      elPanel.style.left = `${Math.max(0, Math.min(maxLeft, initLeft + dx))}px`;
      elPanel.style.top = `${Math.max(0, Math.min(maxTop, initTop + dy))}px`;
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
    });
  }

  // ==================== 事件绑定 ====================
  elFab.addEventListener('click', () => {
    state.expanded = true;
    updateVisibility();
    if (!state.videoKey && !state.loading) {
      loadCurrentVideoSubtitles(true);
    }
  });

  elCollapseBtn.addEventListener('click', () => {
    state.expanded = false;
    updateVisibility();
  });

  elRefreshBtn.addEventListener('click', () => {
    loadCurrentVideoSubtitles(true);
    showToast('正在重新获取字幕...');
  });

  elTabSubtitle.addEventListener('click', () => {
    state.activeTab = 'subtitle';
    updateTabs();
  });

  elTabAi.addEventListener('click', () => {
    state.activeTab = 'ai';
    updateTabs();
  });

  elTrackSelect.addEventListener('change', (e) => {
    const idx = parseInt(e.target.value, 10);
    if (!Number.isNaN(idx)) switchTrack(idx);
  });

  elSearch.addEventListener('input', (e) => {
    state.searchQuery = e.target.value || '';
    renderBody();
  });

  elFollowBtn.addEventListener('click', () => {
    settings.autoScroll = !settings.autoScroll;
    chrome.storage.sync.set({ autoScroll: settings.autoScroll });
    updateToolbarAndFooter();
    showToast(settings.autoScroll ? '已开启播放跟随' : '已关闭播放跟随');
  });

  elViewBtn.addEventListener('click', () => {
    state.viewMode = state.viewMode === 'timeline' ? 'article' : 'timeline';
    renderBody();
  });

  elBody.addEventListener(
    'wheel',
    () => {
      state.userScrollingUntil = Date.now() + 4000;
    },
    { passive: true }
  );

  elBody.addEventListener('click', (e) => {
    const row = e.target.closest('.bs-item, .bs-para');
    if (!row) return;
    const from = parseFloat(row.dataset.from);
    if (!Number.isNaN(from)) seekTo(from);
  });

  function closeAllPopovers() {
    shadow.querySelectorAll('.bs-popover').forEach((p) => p.classList.add('bs-hidden'));
  }

  shadow.addEventListener('click', (e) => {
    if (!e.target.closest('.bs-menu-wrap')) {
      closeAllPopovers();
    }
  });

  elCopyMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = elCopyPopover.classList.contains('bs-hidden');
    closeAllPopovers();
    if (wasHidden) elCopyPopover.classList.remove('bs-hidden');
  });

  elExportMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = elExportPopover.classList.contains('bs-hidden');
    closeAllPopovers();
    if (wasHidden) elExportPopover.classList.remove('bs-hidden');
  });

  elCopyPlain.addEventListener('click', async () => {
    closeAllPopovers();
    if (!state.subtitles.length) return;
    const ok = await copyToClipboard(buildPlainText(state.subtitles));
    showToast(ok ? `已复制全部 ${state.subtitles.length} 句纯文本` : '复制失败');
  });

  elCopyTime.addEventListener('click', async () => {
    closeAllPopovers();
    if (!state.subtitles.length) return;
    const ok = await copyToClipboard(buildTimestampedText(state.subtitles));
    showToast(ok ? '已复制带时间戳字幕' : '复制失败');
  });

  elExportTxt.addEventListener('click', () => {
    closeAllPopovers();
    if (!state.subtitles.length) return;
    const title = state.videoInfo?.title || state.videoKey || 'bilibili_subtitle';
    const part = state.videoInfo?.partTitle ? `_${state.videoInfo.partTitle}` : '';
    const header = `${title}${part ? ` - ${state.videoInfo.partTitle}` : ''}\n${location.href}\n\n`;
    downloadFile(header + buildTimestampedText(state.subtitles), `${sanitizeFilename(title + part)}.txt`);
    showToast('已下载 TXT 字幕文件');
  });

  elExportSrt.addEventListener('click', () => {
    closeAllPopovers();
    if (!state.subtitles.length) return;
    const title = state.videoInfo?.title || state.videoKey || 'bilibili_subtitle';
    const part = state.videoInfo?.partTitle ? `_${state.videoInfo.partTitle}` : '';
    downloadFile(buildSrtText(state.subtitles), `${sanitizeFilename(title + part)}.srt`);
    showToast('已下载 SRT 字幕文件');
  });

  const QUICK_PROMPTS = {
    summarize:
      '请帮我全面总结这个视频的内容，包括：\n1. 一句话核心主题\n2. 核心要点与逻辑脉络（请附带 [MM:SS] 时间戳）\n3. 最终结论或行动建议',
    keypoints: '请从口播内容中提炼最有价值的干货知识点、数据或方法论，按条列出并附带 [MM:SS] 时间戳。',
    outline: '请按时间顺序为这个视频生成清晰的章节大纲，每个章节标注起始时间 [MM:SS] 和内容概括。'
  };

  let translateRequestId = 0;
  async function handleTranslateChange(targetLang) {
    state.translateLang = targetLang;
    if (targetLang === 'off' || !state.subtitles.length) {
      state.translating = false;
      state.translatedTexts = null;
      renderBody();
      return;
    }

    const cacheKey = `${state.videoKey}_${state.activeTrackIndex}_${targetLang}`;
    if (translationCache.has(cacheKey)) {
      state.translating = false;
      state.translatedTexts = translationCache.get(cacheKey);
      renderBody();
      return;
    }

    state.translating = true;
    state.translatedTexts = null;
    renderBody();

    const reqId = ++translateRequestId;
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'TRANSLATE_SUBTITLES',
        payload: {
          texts: state.subtitles.map((s) => s.content),
          targetLang
        }
      });
      if (reqId !== translateRequestId) return;
      state.translating = false;
      if (res && res.ok && Array.isArray(res.translated)) {
        translationCache.set(cacheKey, res.translated);
        state.translatedTexts = res.translated;
        showToast('字幕翻译完成（已开启双语对照）');
      } else {
        state.translateLang = 'off';
        state.translatedTexts = null;
        showToast(res?.error || '翻译失败，请稍后重试');
      }
      renderBody();
    } catch (err) {
      if (reqId !== translateRequestId) return;
      state.translating = false;
      state.translateLang = 'off';
      state.translatedTexts = null;
      showToast(err?.message || '翻译请求异常');
      renderBody();
    }
  }

  elTranslateSelect.addEventListener('change', (e) => {
    handleTranslateChange(e.target.value || 'off');
  });

  elAiClear.addEventListener('click', () => {
    abortAiStream();
    state.aiMessages = [];
    renderAiChat();
  });

  if (elAiConfigToggle) {
    elAiConfigToggle.addEventListener('click', () => {
      state.aiShowConfig = !state.aiShowConfig;
      elCfgStatus.textContent = '';
      elCfgStatus.className = 'bs-config-status';
      renderAiConfigBox();
    });
  }

  elAiConfigClose.addEventListener('click', () => {
    state.aiShowConfig = false;
    renderAiConfigBox();
  });

  function saveAiConfigPatch(patch, cb) {
    aiConfig = { ...aiConfig, ...patch };
    chrome.storage.local.set({ aiConfig }, () => {
      if (cb) cb();
    });
  }

  elTabCloud.addEventListener('click', () => {
    elCfgStatus.textContent = '';
    elCfgStatus.className = 'bs-config-status';
    saveAiConfigPatch({ mode: 'cloud' }, () => {
      renderAiConfigBox();
      renderAiChat();
    });
  });

  elTabByok.addEventListener('click', () => {
    elCfgStatus.textContent = '';
    elCfgStatus.className = 'bs-config-status';
    saveAiConfigPatch({ mode: 'byok' }, () => {
      renderAiConfigBox();
      renderAiChat();
    });
  });

  elCloudSendOtp.addEventListener('click', async () => {
    const email = elCloudEmail.value.trim();
    if (!email || !email.includes('@')) {
      elCfgStatus.textContent = '请输入正确的邮箱地址';
      elCfgStatus.className = 'bs-config-status err';
      return;
    }
    elCloudSendOtp.disabled = true;
    elCfgStatus.textContent = '正在发送验证码...';
    elCfgStatus.className = 'bs-config-status';
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'CLOUD_SEND_OTP',
        payload: { serverUrl: aiConfig.cloudServerUrl, email }
      });
      if (res && res.ok) {
        const devTip = res.devCode ? `（测试码：${res.devCode}）` : '';
        elCfgStatus.textContent = `验证码已发送${devTip}`;
        elCfgStatus.className = 'bs-config-status ok';
      } else {
        elCfgStatus.textContent = res?.error || '发送失败';
        elCfgStatus.className = 'bs-config-status err';
      }
    } catch (err) {
      elCfgStatus.textContent = err?.message || '发送异常';
      elCfgStatus.className = 'bs-config-status err';
    } finally {
      elCloudSendOtp.disabled = false;
    }
  });

  function renderBsAuthMode(mode) {
    bsAuthMode = mode;
    shadow.querySelectorAll('[data-bs-auth]').forEach((b) =>
      b.classList.toggle('active', b.dataset.bsAuth === mode)
    );
    const isPwd = mode === 'pwd';
    const isOtp = mode === 'otp';
    const isReg = mode === 'reg';
    elCloudSendOtp.classList.toggle('bs-hidden', isPwd);
    elCloudPwdField.classList.toggle('bs-hidden', isOtp);
    elCloudPassword.placeholder = isReg ? '设置登录密码（至少 6 位）' : '输入登录密码';
    elCloudOtpRow.classList.toggle('bs-hidden', isPwd);
    elCloudInviteField.classList.toggle('bs-hidden', !isReg);
    elCloudLogin.textContent = isReg ? '注册并领取 5 积分' : isOtp ? '验证码登录' : '密码登录';
    elCfgStatus.textContent = '';
    elCfgStatus.className = 'bs-config-status';
  }
  shadow.querySelectorAll('[data-bs-auth]').forEach((b) =>
    b.addEventListener('click', () => renderBsAuthMode(b.dataset.bsAuth))
  );
  renderBsAuthMode('pwd');

  elCloudLogin.addEventListener('click', async () => {
    const email = elCloudEmail.value.trim();
    const password = elCloudPassword.value;
    const code = elCloudOtp.value.trim();
    const inviteCode = elCloudInvite.value.trim().toUpperCase();
    if (!email) {
      elCfgStatus.textContent = '请输入邮箱地址';
      elCfgStatus.className = 'bs-config-status err';
      return;
    }
    if (bsAuthMode === 'pwd' && !password) {
      elCfgStatus.textContent = '请输入登录密码';
      elCfgStatus.className = 'bs-config-status err';
      return;
    }
    if (bsAuthMode === 'otp' && !code) {
      elCfgStatus.textContent = '请输入 6 位邮箱验证码';
      elCfgStatus.className = 'bs-config-status err';
      return;
    }
    if (bsAuthMode === 'reg' && (password.length < 6 || !code)) {
      elCfgStatus.textContent = '注册请设置至少 6 位密码并填写 6 位验证码';
      elCfgStatus.className = 'bs-config-status err';
      return;
    }
    elCloudLogin.disabled = true;
    elCfgStatus.textContent = bsAuthMode === 'reg' ? '正在注册...' : '正在登录...';
    elCfgStatus.className = 'bs-config-status';
    try {
      let res;
      if (bsAuthMode === 'pwd') {
        res = await chrome.runtime.sendMessage({
          type: 'CLOUD_LOGIN_PASSWORD',
          payload: { serverUrl: aiConfig.cloudServerUrl, email, password }
        });
      } else if (bsAuthMode === 'otp') {
        res = await chrome.runtime.sendMessage({
          type: 'CLOUD_VERIFY_OTP',
          payload: { serverUrl: aiConfig.cloudServerUrl, email, code }
        });
      } else {
        res = await chrome.runtime.sendMessage({
          type: 'CLOUD_REGISTER',
          payload: { serverUrl: aiConfig.cloudServerUrl, email, password, code, inviteCode }
        });
      }
      if (res && res.ok && res.token && res.user) {
        saveAiConfigPatch(
          {
            mode: 'cloud',
            cloudToken: res.token,
            cloudEmail: res.user.email,
            cloudCredits: res.user.credits,
            cloudInviteCode: res.user.inviteCode
          },
          () => {
            renderAiConfigBox();
            renderAiChat();
            showToast(res.isNewUser ? '欢迎加入！已赠送 5 积分' : '登录成功');
          }
        );
      } else {
        elCfgStatus.textContent = res?.error || '验证失败';
        elCfgStatus.className = 'bs-config-status err';
      }
    } catch (err) {
      elCfgStatus.textContent = err?.message || '登录异常';
      elCfgStatus.className = 'bs-config-status err';
    } finally {
      elCloudLogin.disabled = false;
    }
  });

  elCloudRedeemBtn.addEventListener('click', async () => {
    const code = elCloudRedeemInput.value.trim().toUpperCase();
    if (!code) {
      elCfgStatus.textContent = '请输入激活码 / 卡密';
      elCfgStatus.className = 'bs-config-status err';
      return;
    }
    elCloudRedeemBtn.disabled = true;
    elCfgStatus.textContent = '正在兑换积分...';
    elCfgStatus.className = 'bs-config-status';
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'CLOUD_REDEEM_CODE',
        payload: { serverUrl: aiConfig.cloudServerUrl, token: aiConfig.cloudToken, code }
      });
      if (res && res.ok) {
        elCloudRedeemInput.value = '';
        saveAiConfigPatch({ cloudCredits: res.credits }, () => {
          renderAiConfigBox();
          renderAiChat();
        });
        elCfgStatus.textContent = `兑换成功！+${res.added} 积分，当前余额 ${res.credits} 积分`;
        elCfgStatus.className = 'bs-config-status ok';
        showToast(`充值成功 +${res.added} 积分`);
      } else {
        elCfgStatus.textContent = res?.error || '兑换失败';
        elCfgStatus.className = 'bs-config-status err';
      }
    } catch (err) {
      elCfgStatus.textContent = err?.message || '兑换异常';
      elCfgStatus.className = 'bs-config-status err';
    } finally {
      elCloudRedeemBtn.disabled = false;
    }
  });

  elCloudCopyInvite.addEventListener('click', async () => {
    if (!aiConfig.cloudInviteCode) return;
    try {
      await navigator.clipboard.writeText(aiConfig.cloudInviteCode);
      showToast('已复制邀请码，好友首单双方各得 5 积分');
    } catch (_) {}
  });

  elCloudConsole.addEventListener('click', () => {
    const base = (aiConfig.cloudServerUrl || DEFAULT_AI_CONFIG.cloudServerUrl).replace(/\/+$/, '');
    const hash = aiConfig.cloudToken ? `#token=${encodeURIComponent(aiConfig.cloudToken)}` : '';
    window.open(`${base}/${hash}`, '_blank');
  });

  elCloudLogout.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({
      type: 'CLOUD_LOGOUT',
      payload: { serverUrl: aiConfig.cloudServerUrl, token: aiConfig.cloudToken }
    }).catch(() => {});
    saveAiConfigPatch(
      { cloudToken: '', cloudEmail: '', cloudCredits: 0, cloudInviteCode: '' },
      () => {
        renderAiConfigBox();
        renderAiChat();
        showToast('已退出登录');
      }
    );
  });

  elCfgPreset.addEventListener('change', () => {
    const preset = AI_PRESETS[elCfgPreset.value];
    if (preset && elCfgPreset.value !== 'custom') {
      elCfgFormat.value = preset.format;
      elCfgBaseUrl.value = preset.baseUrl;
      elCfgModel.value = preset.model;
    }
  });

  function readConfigForm() {
    return {
      ...aiConfig,
      mode: 'byok',
      preset: elCfgPreset.value,
      format: elCfgFormat.value,
      baseUrl: elCfgBaseUrl.value.trim(),
      model: elCfgModel.value.trim(),
      apiKey: elCfgKey.value.trim()
    };
  }

  elCfgSave.addEventListener('click', () => {
    aiConfig = readConfigForm();
    chrome.storage.local.set({ aiConfig }, () => {
      elCfgStatus.textContent = '配置已保存！';
      elCfgStatus.className = 'bs-config-status ok';
      showToast('AI API 配置已保存');
      setTimeout(() => {
        state.aiShowConfig = false;
        renderAiConfigBox();
        renderAiChat();
      }, 450);
    });
  });

  elCfgTest.addEventListener('click', async () => {
    const testCfg = readConfigForm();
    elCfgStatus.textContent = '正在测试连接...';
    elCfgStatus.className = 'bs-config-status';
    elCfgTest.disabled = true;
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'TEST_AI_CONFIG',
        payload: testCfg
      });
      if (res && res.ok) {
        elCfgStatus.textContent = `连接成功！模型返回：${res.reply}`;
        elCfgStatus.className = 'bs-config-status ok';
      } else {
        elCfgStatus.textContent = res?.error || '连接失败';
        elCfgStatus.className = 'bs-config-status err';
      }
    } catch (err) {
      elCfgStatus.textContent = err?.message || '测试请求异常';
      elCfgStatus.className = 'bs-config-status err';
    } finally {
      elCfgTest.disabled = false;
    }
  });

  elAiChat.addEventListener('click', async (e) => {
    const quickBtn = e.target.closest('[data-quick-prompt]');
    if (quickBtn) {
      const promptText = QUICK_PROMPTS[quickBtn.dataset.quickPrompt];
      if (promptText) sendAiPrompt(promptText);
      return;
    }

    const tsEl = e.target.closest('.bs-ts-link');
    if (tsEl) {
      const sec = parseFloat(tsEl.dataset.sec);
      if (!Number.isNaN(sec)) {
        seekTo(sec);
        showToast(`已跳转到 ${formatTime(sec)}`);
      }
      return;
    }

    const toggleCopyBtn = e.target.closest('[data-toggle-msg-copy]');
    if (toggleCopyBtn) {
      e.stopPropagation();
      const idx = toggleCopyBtn.dataset.toggleMsgCopy;
      const menu = elAiChat.querySelector(`[data-msg-copy-menu="${idx}"]`);
      if (menu) {
        const wasHidden = menu.classList.contains('bs-hidden');
        closeAllPopovers();
        if (wasHidden) menu.classList.remove('bs-hidden');
      }
      return;
    }

    const copyBtn = e.target.closest('[data-copy-idx]');
    if (copyBtn) {
      closeAllPopovers();
      const idx = parseInt(copyBtn.dataset.copyIdx, 10);
      const msg = state.aiMessages[idx];
      if (msg && msg.content) {
        const cleanText = stripMarkdownToCleanText(msg.content);
        const ok = await copyToClipboard(cleanText);
        showToast(ok ? '已复制干净纯文本' : '复制失败');
      }
      return;
    }

    const copyMdBtn = e.target.closest('[data-copy-md-idx]');
    if (copyMdBtn) {
      closeAllPopovers();
      const idx = parseInt(copyMdBtn.dataset.copyMdIdx, 10);
      const msg = state.aiMessages[idx];
      if (msg && msg.content) {
        const ok = await copyToClipboard(msg.content);
        showToast(ok ? '已复制原始 Markdown' : '复制失败');
      }
    }
  });

  elAiSend.addEventListener('click', () => {
    if (state.aiGenerating) {
      abortAiStream();
      renderAiChat(false);
      return;
    }
    const val = elAiInput.value.trim();
    if (!val) return;
    elAiInput.value = '';
    elAiInput.style.height = 'auto';
    sendAiPrompt(val);
  });

  elAiInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      elAiSend.click();
    }
  });

  elAiInput.addEventListener('input', () => {
    elAiInput.style.height = 'auto';
    elAiInput.style.height = `${Math.min(88, elAiInput.scrollHeight)}px`;
  });

  // 监听来自 Popup 的实时设置更新
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.autoFetch) settings.autoFetch = changes.autoFetch.newValue;
      if (changes.autoScroll) settings.autoScroll = changes.autoScroll.newValue;
      if (changes.defaultExpanded) settings.defaultExpanded = changes.defaultExpanded.newValue;
      updateToolbarAndFooter();
    }
    if (area === 'local' && changes.aiConfig) {
      aiConfig = { ...DEFAULT_AI_CONFIG, ...(changes.aiConfig.newValue || {}) };
      if (state.activeTab === 'ai') {
        renderAiConfigBox();
        renderAiChat(false);
      }
    }
  });

  // ==================== 启动初始化 ====================
  initDrag();

  Promise.all([
    new Promise((resolve) => chrome.storage.sync.get(DEFAULT_SETTINGS, resolve)),
    new Promise((resolve) => chrome.storage.local.get({ aiConfig: DEFAULT_AI_CONFIG }, resolve))
  ]).then(([storedSettings, storedLocal]) => {
    settings = { ...DEFAULT_SETTINGS, ...storedSettings };
    aiConfig = { ...DEFAULT_AI_CONFIG, ...(storedLocal.aiConfig || {}) };
    state.expanded = settings.defaultExpanded;
    updateVisibility();

    if (settings.autoFetch) {
      loadCurrentVideoSubtitles(true);
    } else {
      renderBody();
    }
  });

  // 监听 B站 SPA 切视频/切分P
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      const parsed = parseVideoFromUrl(lastHref);
      updateVisibility();
      if (parsed && parsed.key !== state.videoKey) {
        if (settings.autoFetch) {
          loadCurrentVideoSubtitles(false);
        } else {
          abortAiStream();
          state.videoKey = '';
          state.subtitles = [];
          state.aiMessages = [];
          renderBody();
          if (state.activeTab === 'ai') renderAiChat();
        }
      }
    }
  }, 600);

  window.addEventListener('popstate', () => {
    if (settings.autoFetch) {
      loadCurrentVideoSubtitles(false);
    }
  });

  // 每 300ms 同步一次播放进度
  setInterval(syncWithPlayer, 300);
})();
