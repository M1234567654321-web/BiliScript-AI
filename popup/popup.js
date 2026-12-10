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

let currentConfig = { ...DEFAULT_AI_CONFIG };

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

// 模式切换 DOM
const tabCloud = document.getElementById('tabCloud');
const tabByok = document.getElementById('tabByok');
const viewCloud = document.getElementById('viewCloud');
const viewByok = document.getElementById('viewByok');
const elStatus = document.getElementById('aiStatus');

// 云端会员 DOM
const cloudAuthBox = document.getElementById('cloudAuthBox');
const cloudAccountBox = document.getElementById('cloudAccountBox');
const elCloudEmail = document.getElementById('cloudEmail');
const elCloudPassword = document.getElementById('cloudPassword');
const elCloudPwdField = document.getElementById('cloudPwdField');
const elCloudOtpRow = document.getElementById('cloudOtpRow');
const elCloudOtp = document.getElementById('cloudOtp');
const elCloudInviteField = document.getElementById('cloudInviteField');
const elCloudInviteInput = document.getElementById('cloudInviteInput');
const elSendOtpBtn = document.getElementById('sendOtpBtn');
const elVerifyOtpBtn = document.getElementById('verifyOtpBtn');
let popupAuthMode = 'pwd'; // 'pwd' | 'otp' | 'reg'

function renderPopupAuthMode(mode) {
  popupAuthMode = mode;
  document.querySelectorAll('[data-auth-mode]').forEach((b) =>
    b.classList.toggle('active', b.dataset.authMode === mode)
  );
  const isPwd = mode === 'pwd';
  const isOtp = mode === 'otp';
  const isReg = mode === 'reg';
  elSendOtpBtn.classList.toggle('hidden', isPwd);
  elCloudPwdField.classList.toggle('hidden', isOtp);
  elCloudPassword.placeholder = isReg ? '设置登录密码（至少 6 位）' : '输入登录密码';
  elCloudOtpRow.classList.toggle('hidden', isPwd);
  elCloudInviteField.classList.toggle('hidden', !isReg);
  elVerifyOtpBtn.textContent = isReg ? '注册并领取 5 积分' : isOtp ? '验证码登录' : '密码登录';
  setStatus('');
}
document.querySelectorAll('[data-auth-mode]').forEach((b) =>
  b.addEventListener('click', () => renderPopupAuthMode(b.dataset.authMode))
);
renderPopupAuthMode('pwd');
const elCloudUserEmail = document.getElementById('cloudUserEmail');
const elCloudCredits = document.getElementById('cloudCredits');
const elCloudMyInvite = document.getElementById('cloudMyInvite');
const elCopyInviteBtn = document.getElementById('copyInviteBtn');
const elOpenConsoleBtn = document.getElementById('openConsoleBtn');
const elCloudLogoutBtn = document.getElementById('cloudLogoutBtn');
const elRedeemCodeInput = document.getElementById('redeemCodeInput');
const elRedeemBtn = document.getElementById('redeemBtn');
const elCloudServerUrl = document.getElementById('cloudServerUrl');

// BYOK DOM
const elPreset = document.getElementById('aiPreset');
const elFormat = document.getElementById('aiFormat');
const elBaseUrl = document.getElementById('aiBaseUrl');
const elModel = document.getElementById('aiModel');
const elApiKey = document.getElementById('aiApiKey');
const elSaveBtn = document.getElementById('saveAiBtn');
const elTestBtn = document.getElementById('testAiBtn');

function setStatus(msg, type = '') {
  elStatus.textContent = msg;
  elStatus.className = `status ${type}`.trim();
}

function saveConfig(patch, callback) {
  currentConfig = { ...currentConfig, ...patch };
  chrome.storage.local.set({ aiConfig: currentConfig }, () => {
    if (callback) callback();
  });
}

function renderMode() {
  const isCloud = (currentConfig.mode || 'cloud') === 'cloud';
  tabCloud.classList.toggle('active', isCloud);
  tabByok.classList.toggle('active', !isCloud);
  viewCloud.classList.toggle('hidden', !isCloud);
  viewByok.classList.toggle('hidden', isCloud);
}

function renderCloudState() {
  const loggedIn = Boolean(currentConfig.cloudToken);
  cloudAuthBox.classList.toggle('hidden', loggedIn);
  cloudAccountBox.classList.toggle('hidden', !loggedIn);
  if (loggedIn) {
    elCloudUserEmail.textContent = currentConfig.cloudEmail || '已登录用户';
    elCloudCredits.textContent = String(currentConfig.cloudCredits ?? 0);
    elCloudMyInvite.textContent = currentConfig.cloudInviteCode || '-';
  }
}

async function refreshCloudProfile() {
  if (!currentConfig.cloudToken) return;
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'CLOUD_GET_ME',
      payload: {
        serverUrl: currentConfig.cloudServerUrl,
        token: currentConfig.cloudToken
      }
    });
    if (res && res.ok && res.user) {
      saveConfig({
        cloudEmail: res.user.email,
        cloudCredits: res.user.credits,
        cloudInviteCode: res.user.inviteCode
      });
      renderCloudState();
    }
  } catch (_) {}
}

chrome.storage.local.get({ aiConfig: DEFAULT_AI_CONFIG }, (res) => {
  currentConfig = { ...DEFAULT_AI_CONFIG, ...(res.aiConfig || {}) };
  elCloudServerUrl.value = currentConfig.cloudServerUrl || DEFAULT_AI_CONFIG.cloudServerUrl;
  elPreset.value = currentConfig.preset || 'custom';
  elFormat.value = currentConfig.format || 'openai';
  elBaseUrl.value = currentConfig.baseUrl || '';
  elModel.value = currentConfig.model || '';
  elApiKey.value = currentConfig.apiKey || '';
  renderMode();
  renderCloudState();
  refreshCloudProfile();
});

tabCloud.addEventListener('click', () => {
  setStatus('');
  saveConfig({ mode: 'cloud' });
  renderMode();
});

tabByok.addEventListener('click', () => {
  setStatus('');
  saveConfig({ mode: 'byok' });
  renderMode();
});

elCloudServerUrl.addEventListener('change', () => {
  saveConfig({ cloudServerUrl: elCloudServerUrl.value.trim() || DEFAULT_AI_CONFIG.cloudServerUrl });
  setStatus('云端服务地址已更新', 'ok');
});

elSendOtpBtn.addEventListener('click', async () => {
  const email = elCloudEmail.value.trim();
  if (!email || !email.includes('@')) {
    setStatus('请输入正确的邮箱地址', 'err');
    return;
  }
  const serverUrl = elCloudServerUrl.value.trim() || DEFAULT_AI_CONFIG.cloudServerUrl;
  saveConfig({ cloudServerUrl: serverUrl });
  elSendOtpBtn.disabled = true;
  setStatus('正在发送验证码...');
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'CLOUD_SEND_OTP',
      payload: { serverUrl, email }
    });
    if (res && res.ok) {
      const devTip = res.devCode ? `（本地测试码：${res.devCode}）` : '';
      setStatus(`验证码已发送，请查收邮箱${devTip}`, 'ok');
    } else {
      setStatus(res?.error || '发送失败', 'err');
    }
  } catch (err) {
    setStatus(err?.message || '请求异常', 'err');
  } finally {
    elSendOtpBtn.disabled = false;
  }
});

elVerifyOtpBtn.addEventListener('click', async () => {
  const email = elCloudEmail.value.trim();
  const password = elCloudPassword.value;
  const code = elCloudOtp.value.trim();
  const inviteCode = elCloudInviteInput.value.trim().toUpperCase();
  const serverUrl = elCloudServerUrl.value.trim() || DEFAULT_AI_CONFIG.cloudServerUrl;

  if (!email) {
    setStatus('请输入邮箱地址', 'err');
    return;
  }
  if (popupAuthMode === 'pwd' && !password) {
    setStatus('请输入登录密码', 'err');
    return;
  }
  if (popupAuthMode === 'otp' && !code) {
    setStatus('请输入 6 位邮箱验证码', 'err');
    return;
  }
  if (popupAuthMode === 'reg' && (password.length < 6 || !code)) {
    setStatus('注册请设置至少 6 位密码并填写 6 位验证码', 'err');
    return;
  }

  elVerifyOtpBtn.disabled = true;
  setStatus(popupAuthMode === 'reg' ? '正在注册...' : '正在登录...');
  try {
    let res;
    if (popupAuthMode === 'pwd') {
      res = await chrome.runtime.sendMessage({
        type: 'CLOUD_LOGIN_PASSWORD',
        payload: { serverUrl, email, password }
      });
    } else if (popupAuthMode === 'otp') {
      res = await chrome.runtime.sendMessage({
        type: 'CLOUD_VERIFY_OTP',
        payload: { serverUrl, email, code }
      });
    } else {
      res = await chrome.runtime.sendMessage({
        type: 'CLOUD_REGISTER',
        payload: { serverUrl, email, password, code, inviteCode }
      });
    }

    if (res && res.ok && res.token && res.user) {
      saveConfig({
        mode: 'cloud',
        cloudServerUrl: serverUrl,
        cloudToken: res.token,
        cloudEmail: res.user.email,
        cloudCredits: res.user.credits,
        cloudInviteCode: res.user.inviteCode
      });
      renderCloudState();
      setStatus(res.isNewUser ? '欢迎加入！已赠送 5 积分体验额度。' : '登录成功！已同步到 B 站视频页。', 'ok');
    } else {
      setStatus(res?.error || '验证失败', 'err');
    }
  } catch (err) {
    setStatus(err?.message || '登录异常', 'err');
  } finally {
    elVerifyOtpBtn.disabled = false;
  }
});

elRedeemBtn.addEventListener('click', async () => {
  const code = elRedeemCodeInput.value.trim().toUpperCase();
  if (!code) {
    setStatus('请输入激活码 / 卡密', 'err');
    return;
  }
  elRedeemBtn.disabled = true;
  setStatus('正在兑换积分...');
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'CLOUD_REDEEM_CODE',
      payload: {
        serverUrl: currentConfig.cloudServerUrl,
        token: currentConfig.cloudToken,
        code
      }
    });
    if (res && res.ok) {
      elRedeemCodeInput.value = '';
      saveConfig({ cloudCredits: res.credits });
      renderCloudState();
      setStatus(`兑换成功！+${res.added} 积分，当前余额 ${res.credits} 积分。`, 'ok');
    } else {
      setStatus(res?.error || '兑换失败', 'err');
    }
  } catch (err) {
    setStatus(err?.message || '兑换异常', 'err');
  } finally {
    elRedeemBtn.disabled = false;
  }
});

elCopyInviteBtn.addEventListener('click', async () => {
  if (!currentConfig.cloudInviteCode) return;
  try {
    await navigator.clipboard.writeText(currentConfig.cloudInviteCode);
    setStatus('邀请码已复制！好友首单总结后双方各得 5 积分。', 'ok');
  } catch (_) {
    setStatus(`你的邀请码：${currentConfig.cloudInviteCode}`, 'ok');
  }
});

elOpenConsoleBtn.addEventListener('click', () => {
  const base = (currentConfig.cloudServerUrl || DEFAULT_AI_CONFIG.cloudServerUrl).replace(/\/+$/, '');
  const hash = currentConfig.cloudToken ? `#token=${encodeURIComponent(currentConfig.cloudToken)}` : '';
  chrome.tabs.create({ url: `${base}/${hash}` });
});

elCloudLogoutBtn.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({
    type: 'CLOUD_LOGOUT',
    payload: {
      serverUrl: currentConfig.cloudServerUrl,
      token: currentConfig.cloudToken
    }
  }).catch(() => {});
  saveConfig({
    cloudToken: '',
    cloudEmail: '',
    cloudCredits: 0,
    cloudInviteCode: ''
  });
  renderCloudState();
  setStatus('已退出登录');
});

// BYOK 事件
elPreset.addEventListener('change', () => {
  const preset = AI_PRESETS[elPreset.value];
  if (preset && elPreset.value !== 'custom') {
    elFormat.value = preset.format;
    elBaseUrl.value = preset.baseUrl;
    elModel.value = preset.model;
  }
});

function readByokForm() {
  return {
    mode: 'byok',
    preset: elPreset.value,
    format: elFormat.value,
    baseUrl: elBaseUrl.value.trim(),
    model: elModel.value.trim(),
    apiKey: elApiKey.value.trim()
  };
}

elSaveBtn.addEventListener('click', () => {
  saveConfig(readByokForm(), () => {
    setStatus('API 配置已保存，已同步到所有打开的 B 站视频页。', 'ok');
  });
});

elTestBtn.addEventListener('click', async () => {
  const aiConfig = readByokForm();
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
