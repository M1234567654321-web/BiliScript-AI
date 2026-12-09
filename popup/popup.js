const DEFAULT_SETTINGS = {
  autoFetch: true,
  defaultExpanded: true,
  autoScroll: true
};

const AI_PRESETS = {
  deepseek: {
    format: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat'
  },
  openai: {
    format: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini'
  },
  gemini: {
    format: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash'
  },
  anthropic: {
    format: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-20250514'
  },
  kimi: {
    format: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k'
  },
  siliconflow: {
    format: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct'
  },
  ollama: {
    format: 'ollama',
    baseUrl: 'http://localhost:11434',
    model: 'qwen2.5:7b'
  },
  custom: {
    format: 'openai',
    baseUrl: '',
    model: ''
  }
};

const DEFAULT_AI_CONFIG = {
  preset: 'deepseek',
  format: 'openai',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  apiKey: ''
};

// 基础开关
const switchIds = ['autoFetch', 'defaultExpanded', 'autoScroll'];
chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
  const settings = { ...DEFAULT_SETTINGS, ...stored };
  switchIds.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.checked = Boolean(settings[id]);
    el.addEventListener('change', () => {
      chrome.storage.sync.set({ [id]: el.checked });
    });
  });
});

// AI 配置表单
const elPreset = document.getElementById('aiPreset');
const elFormat = document.getElementById('aiFormat');
const elBaseUrl = document.getElementById('aiBaseUrl');
const elModel = document.getElementById('aiModel');
const elApiKey = document.getElementById('aiApiKey');
const elSaveBtn = document.getElementById('saveAiBtn');
const elTestBtn = document.getElementById('testAiBtn');
const elStatus = document.getElementById('aiStatus');

function setStatus(msg, type = '') {
  elStatus.textContent = msg;
  elStatus.className = `status ${type}`.trim();
}

function readAiForm() {
  return {
    preset: elPreset.value,
    format: elFormat.value,
    baseUrl: elBaseUrl.value.trim(),
    model: elModel.value.trim(),
    apiKey: elApiKey.value.trim()
  };
}

chrome.storage.local.get({ aiConfig: DEFAULT_AI_CONFIG }, (res) => {
  const cfg = { ...DEFAULT_AI_CONFIG, ...(res.aiConfig || {}) };
  elPreset.value = cfg.preset || 'custom';
  elFormat.value = cfg.format || 'openai';
  elBaseUrl.value = cfg.baseUrl || '';
  elModel.value = cfg.model || '';
  elApiKey.value = cfg.apiKey || '';
});

elPreset.addEventListener('change', () => {
  const preset = AI_PRESETS[elPreset.value];
  if (preset && elPreset.value !== 'custom') {
    elFormat.value = preset.format;
    elBaseUrl.value = preset.baseUrl;
    elModel.value = preset.model;
  }
});

elSaveBtn.addEventListener('click', () => {
  const aiConfig = readAiForm();
  chrome.storage.local.set({ aiConfig }, () => {
    setStatus('配置已保存，已同步到所有打开的 B 站视频页。', 'ok');
  });
});

elTestBtn.addEventListener('click', async () => {
  const aiConfig = readAiForm();
  setStatus('正在测试 API 连接...');
  elTestBtn.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'TEST_AI_CONFIG',
      payload: aiConfig
    });
    if (res && res.ok) {
      setStatus(`连接成功！模型返回：${res.reply}`, 'ok');
    } else {
      setStatus(res?.error || '连接失败', 'err');
    }
  } catch (err) {
    setStatus(err?.message || '测试请求异常', 'err');
  } finally {
    elTestBtn.disabled = false;
  }
});
