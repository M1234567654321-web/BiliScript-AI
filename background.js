// B站口播字幕提取器 - Background Service Worker
// 负责 WBI 签名、B站视频信息与字幕轨道拉取（绕过页面 CDN CORS 限制，自动携带登录态 Cookie）

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52
];

let wbiCache = {
  mixinKey: '',
  isLogin: false,
  fetchedAt: 0
};

const WBI_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

// ==================== 纯 JS MD5 实现 ====================
function md5(string) {
  function rotateLeft(lValue, iShiftBits) {
    return (lValue << iShiftBits) | (lValue >>> (32 - iShiftBits));
  }

  function addUnsigned(lX, lY) {
    const lX8 = lX & 0x80000000;
    const lY8 = lY & 0x80000000;
    const lX4 = lX & 0x40000000;
    const lY4 = lY & 0x40000000;
    const lResult = (lX & 0x3fffffff) + (lY & 0x3fffffff);
    if (lX4 & lY4) return lResult ^ 0x80000000 ^ lX8 ^ lY8;
    if (lX4 | lY4) {
      if (lResult & 0x40000000) return lResult ^ 0xc0000000 ^ lX8 ^ lY8;
      return lResult ^ 0x40000000 ^ lX8 ^ lY8;
    }
    return lResult ^ lX8 ^ lY8;
  }

  function F(x, y, z) { return (x & y) | (~x & z); }
  function G(x, y, z) { return (x & z) | (y & ~z); }
  function H(x, y, z) { return x ^ y ^ z; }
  function I(x, y, z) { return y ^ (x | ~z); }

  function FF(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(F(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function GG(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(G(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function HH(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(H(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }
  function II(a, b, c, d, x, s, ac) {
    a = addUnsigned(a, addUnsigned(addUnsigned(I(b, c, d), x), ac));
    return addUnsigned(rotateLeft(a, s), b);
  }

  function convertToWordArray(str) {
    const utf8Bytes = new TextEncoder().encode(str);
    const lMessageLength = utf8Bytes.length;
    const lNumberOfWordsTemp1 = lMessageLength + 8;
    const lNumberOfWordsTemp2 = (lNumberOfWordsTemp1 - (lNumberOfWordsTemp1 % 64)) / 64;
    const lNumberOfWords = (lNumberOfWordsTemp2 + 1) * 16;
    const lWordArray = new Array(lNumberOfWords - 1).fill(0);
    let lBytePosition = 0;
    let lByteCount = 0;
    while (lByteCount < lMessageLength) {
      const lWordCount = (lByteCount - (lByteCount % 4)) / 4;
      lBytePosition = (lByteCount % 4) * 8;
      lWordArray[lWordCount] = lWordArray[lWordCount] | (utf8Bytes[lByteCount] << lBytePosition);
      lByteCount++;
    }
    const lWordCount = (lByteCount - (lByteCount % 4)) / 4;
    lBytePosition = (lByteCount % 4) * 8;
    lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80 << lBytePosition);
    lWordArray[lNumberOfWords - 2] = lMessageLength << 3;
    lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29;
    return lWordArray;
  }

  function wordToHex(lValue) {
    let wordToHexValue = '';
    for (let lCount = 0; lCount <= 3; lCount++) {
      const lByte = (lValue >>> (lCount * 8)) & 255;
      const wordToHexValueTemp = '0' + lByte.toString(16);
      wordToHexValue += wordToHexValueTemp.substr(wordToHexValueTemp.length - 2, 2);
    }
    return wordToHexValue;
  }

  const x = convertToWordArray(string);
  let a = 0x67452301;
  let b = 0xefcdab89;
  let c = 0x98badcfe;
  let d = 0x10325476;

  const S11 = 7, S12 = 12, S13 = 17, S14 = 22;
  const S21 = 5, S22 = 9, S23 = 14, S24 = 20;
  const S31 = 4, S32 = 11, S33 = 16, S34 = 23;
  const S41 = 6, S42 = 10, S43 = 15, S44 = 21;

  for (let k = 0; k < x.length; k += 16) {
    const AA = a, BB = b, CC = c, DD = d;
    a = FF(a, b, c, d, x[k + 0], S11, 0xd76aa478);
    d = FF(d, a, b, c, x[k + 1], S12, 0xe8c7b756);
    c = FF(c, d, a, b, x[k + 2], S13, 0x242070db);
    b = FF(b, c, d, a, x[k + 3], S14, 0xc1bdceee);
    a = FF(a, b, c, d, x[k + 4], S11, 0xf57c0faf);
    d = FF(d, a, b, c, x[k + 5], S12, 0x4787c62a);
    c = FF(c, d, a, b, x[k + 6], S13, 0xa8304613);
    b = FF(b, c, d, a, x[k + 7], S14, 0xfd469501);
    a = FF(a, b, c, d, x[k + 8], S11, 0x698098d8);
    d = FF(d, a, b, c, x[k + 9], S12, 0x8b44f7af);
    c = FF(c, d, a, b, x[k + 10], S13, 0xffff5bb1);
    b = FF(b, c, d, a, x[k + 11], S14, 0x895cd7be);
    a = FF(a, b, c, d, x[k + 12], S11, 0x6b901122);
    d = FF(d, a, b, c, x[k + 13], S12, 0xfd987193);
    c = FF(c, d, a, b, x[k + 14], S13, 0xa679438e);
    b = FF(b, c, d, a, x[k + 15], S14, 0x49b40821);

    a = GG(a, b, c, d, x[k + 1], S21, 0xf61e2562);
    d = GG(d, a, b, c, x[k + 6], S22, 0xc040b340);
    c = GG(c, d, a, b, x[k + 11], S23, 0x265e5a51);
    b = GG(b, c, d, a, x[k + 0], S24, 0xe9b6c7aa);
    a = GG(a, b, c, d, x[k + 5], S21, 0xd62f105d);
    d = GG(d, a, b, c, x[k + 10], S22, 0x02441453);
    c = GG(c, d, a, b, x[k + 15], S23, 0xd8a1e681);
    b = GG(b, c, d, a, x[k + 4], S24, 0xe7d3fbc8);
    a = GG(a, b, c, d, x[k + 9], S21, 0x21e1cde6);
    d = GG(d, a, b, c, x[k + 14], S22, 0xc33707d6);
    c = GG(c, d, a, b, x[k + 3], S23, 0xf4d50d87);
    b = GG(b, c, d, a, x[k + 8], S24, 0x455a14ed);
    a = GG(a, b, c, d, x[k + 13], S21, 0xa9e3e905);
    d = GG(d, a, b, c, x[k + 2], S22, 0xfcefa3f8);
    c = GG(c, d, a, b, x[k + 7], S23, 0x676f02d9);
    b = GG(b, c, d, a, x[k + 12], S24, 0x8d2a4c8a);

    a = HH(a, b, c, d, x[k + 5], S31, 0xfffa3942);
    d = HH(d, a, b, c, x[k + 8], S32, 0x8771f681);
    c = HH(c, d, a, b, x[k + 11], S33, 0x6d9d6122);
    b = HH(b, c, d, a, x[k + 14], S34, 0xfde5380c);
    a = HH(a, b, c, d, x[k + 1], S31, 0xa4beea44);
    d = HH(d, a, b, c, x[k + 4], S32, 0x4bdecfa9);
    c = HH(c, d, a, b, x[k + 7], S33, 0xf6bb4b60);
    b = HH(b, c, d, a, x[k + 10], S34, 0xbebfbc70);
    a = HH(a, b, c, d, x[k + 13], S31, 0x289b7ec6);
    d = HH(d, a, b, c, x[k + 0], S32, 0xeaa127fa);
    c = HH(c, d, a, b, x[k + 3], S33, 0xd4ef3085);
    b = HH(b, c, d, a, x[k + 6], S34, 0x04881d05);
    a = HH(a, b, c, d, x[k + 9], S31, 0xd9d4d039);
    d = HH(d, a, b, c, x[k + 12], S32, 0xe6db99e5);
    c = HH(c, d, a, b, x[k + 15], S33, 0x1fa27cf8);
    b = HH(b, c, d, a, x[k + 2], S34, 0xc4ac5665);

    a = II(a, b, c, d, x[k + 0], S41, 0xf4292244);
    d = II(d, a, b, c, x[k + 7], S42, 0x432aff97);
    c = II(c, d, a, b, x[k + 14], S43, 0xab9423a7);
    b = II(b, c, d, a, x[k + 5], S44, 0xfc93a039);
    a = II(a, b, c, d, x[k + 12], S41, 0x655b59c3);
    d = II(d, a, b, c, x[k + 3], S42, 0x8f0ccc92);
    c = II(c, d, a, b, x[k + 10], S43, 0xffeff47d);
    b = II(b, c, d, a, x[k + 1], S44, 0x85845dd1);
    a = II(a, b, c, d, x[k + 8], S41, 0x6fa87e4f);
    d = II(d, a, b, c, x[k + 15], S42, 0xfe2ce6e0);
    c = II(c, d, a, b, x[k + 6], S43, 0xa3014314);
    b = II(b, c, d, a, x[k + 13], S44, 0x4e0811a1);
    a = II(a, b, c, d, x[k + 4], S41, 0xf7537e82);
    d = II(d, a, b, c, x[k + 11], S42, 0xbd3af235);
    c = II(c, d, a, b, x[k + 2], S43, 0x2ad7d2bb);
    b = II(b, c, d, a, x[k + 9], S44, 0xeb86d391);

    a = addUnsigned(a, AA);
    b = addUnsigned(b, BB);
    c = addUnsigned(c, CC);
    d = addUnsigned(d, DD);
  }

  return (wordToHex(a) + wordToHex(b) + wordToHex(c) + wordToHex(d)).toLowerCase();
}

// ==================== B站 WBI 签名 ====================
async function getWbiInfo(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && wbiCache.mixinKey && now - wbiCache.fetchedAt < WBI_CACHE_TTL) {
    return wbiCache;
  }

  const resp = await fetch('https://api.bilibili.com/x/web-interface/nav', {
    credentials: 'include'
  });
  const json = await resp.json();
  const data = json?.data || {};
  const imgUrl = data?.wbi_img?.img_url || '';
  const subUrl = data?.wbi_img?.sub_url || '';

  const imgKey = imgUrl.slice(imgUrl.lastIndexOf('/') + 1, imgUrl.lastIndexOf('.'));
  const subKey = subUrl.slice(subUrl.lastIndexOf('/') + 1, subUrl.lastIndexOf('.'));
  const rawKey = imgKey + subKey;

  let mixinKey = '';
  if (rawKey.length >= 64) {
    mixinKey = MIXIN_KEY_ENC_TAB.map((idx) => rawKey[idx]).join('').slice(0, 32);
  }

  wbiCache = {
    mixinKey,
    isLogin: Boolean(data.isLogin),
    fetchedAt: now
  };
  return wbiCache;
}

function signWbiParams(params, mixinKey) {
  const wts = Math.floor(Date.now() / 1000);
  const fullParams = { ...params, wts };
  const chrFilter = /[!'()*]/g;

  const query = Object.keys(fullParams)
    .sort()
    .map((key) => {
      const value = String(fullParams[key]).replace(chrFilter, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');

  const wRid = md5(query + mixinKey);
  return `${query}&w_rid=${wRid}`;
}

// ==================== B站 API 请求 ====================
async function fetchVideoInfo({ bvid, aid, page = 1 }) {
  const param = bvid ? `bvid=${encodeURIComponent(bvid)}` : `aid=${encodeURIComponent(aid)}`;
  const resp = await fetch(`https://api.bilibili.com/x/web-interface/view?${param}`, {
    credentials: 'include'
  });
  const json = await resp.json();
  if (json.code !== 0 || !json.data) {
    throw new Error(json.message || `获取视频信息失败 (code: ${json.code})`);
  }

  const data = json.data;
  const pages = Array.isArray(data.pages) ? data.pages : [];
  const pageIndex = Math.max(0, Math.min(pages.length - 1, (Number(page) || 1) - 1));
  const currentPage = pages[pageIndex] || { cid: data.cid, part: '', page: 1 };

  return {
    aid: data.aid,
    bvid: data.bvid,
    cid: currentPage.cid || data.cid,
    title: data.title || '',
    partTitle: pages.length > 1 ? currentPage.part || `P${currentPage.page}` : '',
    page: currentPage.page || 1,
    totalPages: pages.length || 1,
    author: data.owner?.name || '',
    duration: currentPage.duration || data.duration || 0
  };
}

async function fetchSubtitleTracks(aid, cid) {
  const wbi = await getWbiInfo();
  let subtitles = [];

  if (wbi.mixinKey) {
    const signedQuery = signWbiParams({ aid, cid }, wbi.mixinKey);
    const resp = await fetch(`https://api.bilibili.com/x/player/wbi/v2?${signedQuery}`, {
      credentials: 'include'
    });
    const json = await resp.json();
    if (json.code === 0 && json.data?.subtitle?.subtitles) {
      subtitles = json.data.subtitle.subtitles;
    }
  }

  // Fallback: 如果 WBI 接口无返回，尝试旧版 v2 接口
  if (!subtitles.length) {
    const resp = await fetch(`https://api.bilibili.com/x/player/v2?aid=${aid}&cid=${cid}`, {
      credentials: 'include'
    });
    const json = await resp.json();
    if (json.code === 0 && json.data?.subtitle?.subtitles) {
      subtitles = json.data.subtitle.subtitles;
    }
  }

  // 过滤掉没有有效 URL 的轨道并规范化 URL
  const validTracks = subtitles
    .filter((item) => item && item.subtitle_url)
    .map((item) => {
      let url = item.subtitle_url;
      if (url.startsWith('//')) {
        url = 'https:' + url;
      } else if (url.startsWith('http://')) {
        url = url.replace('http://', 'https://');
      }
      return {
        id: item.id_str || String(item.id || ''),
        lan: item.lan || '',
        lanDoc: item.lan_doc || item.lan || '字幕',
        isAi: item.type === 1 || String(item.lan || '').startsWith('ai-'),
        url
      };
    });

  return {
    tracks: validTracks,
    isLogin: wbi.isLogin
  };
}

function pickPreferredTrackIndex(tracks) {
  if (!tracks.length) return -1;
  // 优先人工中文 -> AI中文 -> 其他中文 -> 第一条
  const priorities = [
    (t) => t.lan === 'zh-CN' && !t.isAi,
    (t) => t.lan === 'zh-Hans' && !t.isAi,
    (t) => t.lan === 'ai-zh',
    (t) => t.lan.includes('zh')
  ];
  for (const matcher of priorities) {
    const idx = tracks.findIndex(matcher);
    if (idx !== -1) return idx;
  }
  return 0;
}

async function fetchSubtitleBody(url) {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`下载字幕文件失败 (HTTP ${resp.status})`);
  }
  const json = await resp.json();
  const body = Array.isArray(json.body) ? json.body : [];
  return body.map((item, idx) => ({
    index: idx,
    from: Number(item.from) || 0,
    to: Number(item.to) || 0,
    content: String(item.content || '').trim()
  })).filter((item) => item.content.length > 0);
}

// ==================== 消息路由 ====================
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'GET_VIDEO_SUBTITLES') {
    (async () => {
      try {
        const videoInfo = await fetchVideoInfo(message.payload || {});
        const { tracks, isLogin } = await fetchSubtitleTracks(videoInfo.aid, videoInfo.cid);

        if (!tracks.length) {
          sendResponse({
            ok: true,
            videoInfo,
            tracks: [],
            activeTrackIndex: -1,
            subtitles: [],
            isLogin
          });
          return;
        }

        const activeTrackIndex = pickPreferredTrackIndex(tracks);
        const subtitles = await fetchSubtitleBody(tracks[activeTrackIndex].url);

        sendResponse({
          ok: true,
          videoInfo,
          tracks,
          activeTrackIndex,
          subtitles,
          isLogin
        });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || '提取字幕时发生未知错误'
        });
      }
    })();
    return true; // 保持异步通道打开
  }

  if (message.type === 'FETCH_SUBTITLE_TRACK') {
    (async () => {
      try {
        const subtitles = await fetchSubtitleBody(message.payload.url);
        sendResponse({ ok: true, subtitles });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '切换字幕轨道失败' });
      }
    })();
    return true;
  }

  if (message.type === 'TEST_AI_CONFIG') {
    (async () => {
      try {
        const reply = await callAiOnce(message.payload || {}, '你是测试助手。', [
          { role: 'user', content: '请只回复“OK”两个字母。' }
        ]);
        sendResponse({ ok: true, reply: reply.slice(0, 120) });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '连接测试失败' });
      }
    })();
    return true;
  }

  if (message.type === 'TRANSLATE_SUBTITLES') {
    (async () => {
      try {
        const { texts = [], targetLang = 'zh-Hans' } = message.payload || {};
        const translated = await translateBatchTexts(texts, targetLang);
        sendResponse({ ok: true, translated });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '字幕翻译失败' });
      }
    })();
    return true;
  }

  if (message.type === 'CLOUD_SEND_OTP') {
    (async () => {
      try {
        const { serverUrl, email } = message.payload || {};
        const data = await cloudFetch(serverUrl, '/api/auth/send-otp', {
          method: 'POST',
          body: { email }
        });
        sendResponse({ ok: true, ...data });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '发送验证码失败' });
      }
    })();
    return true;
  }

  if (message.type === 'CLOUD_REGISTER') {
    (async () => {
      try {
        const { serverUrl, email, password, code, inviteCode } = message.payload || {};
        const biliUidHash = await getBiliUidHash();
        const data = await cloudFetch(serverUrl, '/api/auth/register', {
          method: 'POST',
          body: { email, password, code, inviteCode, biliUidHash }
        });
        sendResponse({ ok: true, ...data });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '注册失败' });
      }
    })();
    return true;
  }

  if (message.type === 'CLOUD_LOGIN_PASSWORD') {
    (async () => {
      try {
        const { serverUrl, email, password } = message.payload || {};
        const data = await cloudFetch(serverUrl, '/api/auth/login-password', {
          method: 'POST',
          body: { email, password }
        });
        sendResponse({ ok: true, ...data });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '密码登录失败' });
      }
    })();
    return true;
  }

  if (message.type === 'CLOUD_VERIFY_OTP') {
    (async () => {
      try {
        const { serverUrl, email, code, inviteCode } = message.payload || {};
        const biliUidHash = await getBiliUidHash();
        const data = await cloudFetch(serverUrl, '/api/auth/verify-otp', {
          method: 'POST',
          body: { email, code, inviteCode, biliUidHash }
        });
        sendResponse({ ok: true, ...data });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '登录验证失败' });
      }
    })();
    return true;
  }

  if (message.type === 'CLOUD_GET_ME') {
    (async () => {
      try {
        const { serverUrl, token } = message.payload || {};
        const data = await cloudFetch(serverUrl, '/api/user/me', {
          method: 'GET',
          token
        });
        sendResponse({ ok: true, ...data });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '获取账户信息失败' });
      }
    })();
    return true;
  }

  if (message.type === 'CLOUD_REDEEM_CODE') {
    (async () => {
      try {
        const { serverUrl, token, code } = message.payload || {};
        const data = await cloudFetch(serverUrl, '/api/redeem', {
          method: 'POST',
          token,
          body: { code }
        });
        sendResponse({ ok: true, ...data });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '激活码兑换失败' });
      }
    })();
    return true;
  }

  if (message.type === 'CLOUD_LOGOUT') {
    (async () => {
      try {
        const { serverUrl, token } = message.payload || {};
        if (token) {
          await cloudFetch(serverUrl, '/api/auth/logout', { method: 'POST', token }).catch(() => {});
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '退出失败' });
      }
    })();
    return true;
  }

  return false;
});

// ==================== 云端会员服务辅助 ====================
const DEFAULT_CLOUD_SERVER = 'https://bilibiliscript.top';

async function sha256Hex(str) {
  const buf = new TextEncoder().encode(String(str));
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getBiliUidHash() {
  try {
    const resp = await fetch('https://api.bilibili.com/x/web-interface/nav', {
      credentials: 'include'
    });
    const json = await resp.json();
    const mid = json?.data?.mid;
    if (mid) {
      return await sha256Hex(`bili-mid:${mid}`);
    }
  } catch (_) {}
  return '';
}

function resolveCloudServerUrl(serverUrl) {
  const raw = normalizeBaseUrl(serverUrl, DEFAULT_CLOUD_SERVER);
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(raw)) {
    return raw;
  }
  return DEFAULT_CLOUD_SERVER;
}

async function cloudFetch(serverUrl, path, { method = 'GET', token = '', body = null } = {}) {
  const base = resolveCloudServerUrl(serverUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  const text = await resp.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}

  if (!resp.ok) {
    throw new Error(json?.error || json?.message || `服务请求失败 (HTTP ${resp.status})`);
  }
  return json || {};
}

async function streamCloudAiChat(config, systemPrompt, messages, meta, onChunk, onMeta, signal) {
  const base = resolveCloudServerUrl(config.cloudServerUrl);
  const token = String(config.cloudToken || '').trim();
  if (!token) {
    throw new Error('请先在设置中登录「会员激活码」账号，或切换为「自带 API Key」模式');
  }

  const resp = await fetch(`${base}/api/ai/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      systemPrompt,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      videoBvid: meta?.videoBvid || '',
      videoDuration: Number(meta?.videoDuration || 0),
      action: meta?.action || 'summary',
      stream: true
    }),
    signal
  });

  if (!resp.ok) {
    throw new Error(await parseErrorResponse(resp));
  }

  const remainingHeader = resp.headers.get('X-Credits-Remaining');
  const costHeader = resp.headers.get('X-Credits-Cost');
  const rewardHeader = resp.headers.get('X-Invite-Rewarded');
  if (remainingHeader !== null && onMeta) {
    onMeta({
      credits: Number(remainingHeader),
      cost: Number(costHeader || 0),
      inviteRewarded: rewardHeader === '1'
    });
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    const json = await resp.json();
    const fullText = extractTextFromJson('openai', json) || json?.content || '';
    if (fullText) onChunk(fullText);
    if (typeof json?.credits === 'number' && onMeta) {
      onMeta({
        credits: json.credits,
        cost: Number(json.cost || 0),
        inviteRewarded: Boolean(json.inviteRewarded)
      });
    }
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;

      try {
        const json = JSON.parse(dataStr);
        if (json?.type === 'meta' && onMeta) {
          onMeta(json);
          continue;
        }
        const delta = extractDeltaFromChunk('openai', json);
        if (delta) onChunk(delta);
      } catch (_) {}
    }
  }
}

// ==================== 多格式 AI API 客户端 ====================
function normalizeBaseUrl(url, fallback) {
  return String(url || fallback || '').trim().replace(/\/+$/, '');
}

function buildAiRequest(config, systemPrompt, messages, stream = true) {
  const format = (config.format || 'openai').toLowerCase();
  const model = String(config.model || '').trim();
  const apiKey = String(config.apiKey || '').trim();

  if (!model) {
    throw new Error('请先在设置中填写模型名称（Model）');
  }
  if (format !== 'ollama' && !apiKey) {
    throw new Error('请先在设置中填写 API Key');
  }

  if (format === 'anthropic') {
    let base = normalizeBaseUrl(config.baseUrl, 'https://api.anthropic.com/v1');
    let endpoint = base;
    if (!base.endsWith('/messages')) {
      endpoint = /\/v\d+$/.test(base) ? `${base}/messages` : `${base}/v1/messages`;
    }
    return {
      format,
      url: endpoint,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: {
        model,
        max_tokens: 4096,
        system: systemPrompt,
        messages: messages.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content
        })),
        stream
      }
    };
  }

  if (format === 'gemini') {
    let base = normalizeBaseUrl(config.baseUrl, 'https://generativelanguage.googleapis.com/v1beta');
    let endpoint = base;
    const action = stream ? 'streamGenerateContent' : 'generateContent';
    if (!base.includes(':generateContent') && !base.includes(':streamGenerateContent')) {
      if (!/\/v\d+(beta)?$/i.test(base) && !base.includes('/models')) {
        base = `${base}/v1beta`;
      }
      endpoint = base.includes('/models')
        ? `${base}/${encodeURIComponent(model)}:${action}`
        : `${base}/models/${encodeURIComponent(model)}:${action}`;
    }
    const urlObj = new URL(endpoint);
    if (stream) urlObj.searchParams.set('alt', 'sse');
    urlObj.searchParams.set('key', apiKey);

    return {
      format,
      url: urlObj.toString(),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: {
        systemInstruction: {
          parts: [{ text: systemPrompt }]
        },
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }]
        }))
      }
    };
  }

  if (format === 'ollama') {
    let base = normalizeBaseUrl(config.baseUrl, 'http://localhost:11434');
    const endpoint = base.endsWith('/api/chat') ? base : `${base}/api/chat`;
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    return {
      format,
      url: endpoint,
      headers,
      body: {
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages.map((m) => ({ role: m.role, content: m.content }))
        ],
        stream
      }
    };
  }

  // 默认：OpenAI 兼容格式（OpenAI / DeepSeek / Kimi / 智谱 / 千问 / 硅基流动 / OpenRouter / OneAPI 等）
  let base = normalizeBaseUrl(config.baseUrl, 'https://api.openai.com/v1');
  let endpoint = base;
  if (!base.endsWith('/chat/completions')) {
    endpoint = /\/v\d+(beta\d*)?$/i.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
  }
  return {
    format: 'openai',
    url: endpoint,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content }))
      ],
      stream,
      temperature: 0.5
    }
  };
}

function extractTextFromJson(format, json) {
  if (!json) return '';
  if (format === 'anthropic') {
    if (Array.isArray(json.content)) {
      return json.content
        .filter((c) => c && c.type === 'text')
        .map((c) => c.text || '')
        .join('');
    }
    return '';
  }
  if (format === 'gemini') {
    const parts = json.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      return parts.map((p) => p.text || '').join('');
    }
    return '';
  }
  if (format === 'ollama') {
    return json.message?.content || '';
  }
  // openai
  return json.choices?.[0]?.message?.content || json.choices?.[0]?.delta?.content || '';
}

function extractDeltaFromChunk(format, json) {
  if (!json) return '';
  if (format === 'anthropic') {
    if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
      return json.delta.text || '';
    }
    return '';
  }
  if (format === 'gemini') {
    const parts = json.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      return parts.map((p) => p.text || '').join('');
    }
    return '';
  }
  if (format === 'ollama') {
    return json.message?.content || '';
  }
  // openai
  return json.choices?.[0]?.delta?.content || '';
}

async function parseErrorResponse(resp) {
  const status = resp.status;
  let safeUrl = '';
  try {
    if (resp.url) {
      const u = new URL(resp.url);
      u.searchParams.delete('key');
      safeUrl = u.toString();
    }
  } catch (_) {}

  let text = '';
  try {
    text = await resp.text();
    const json = JSON.parse(text);
    const msg =
      json?.error?.message ||
      json?.message ||
      json?.error ||
      (typeof json === 'string' ? json : '');
    if (msg) return `API 请求失败 (${status}): ${msg}`;
  } catch (_) {}

  if (/^\s*<!doctype html|^\s*<html/i.test(text)) {
    return `API 接口返回网页错误 (HTTP ${status})${safeUrl ? `，请求地址：${safeUrl}` : ''}。请点击右上角插件图标核对当前模式与接口地址（Base URL / API 格式）。`;
  }
  return `API 请求失败 (HTTP ${status})${text ? `: ${text.slice(0, 160)}` : ''}`;
}

async function callAiOnce(config, systemPrompt, messages) {
  const req = buildAiRequest(config, systemPrompt, messages, false);
  const resp = await fetch(req.url, {
    method: 'POST',
    headers: req.headers,
    body: JSON.stringify(req.body)
  });
  if (!resp.ok) {
    throw new Error(await parseErrorResponse(resp));
  }
  const json = await resp.json();
  const text = extractTextFromJson(req.format, json);
  if (!text) throw new Error('模型返回内容为空，请检查模型名称和接口格式');
  return text;
}

async function streamAiChat(config, systemPrompt, messages, onChunk, signal) {
  const req = buildAiRequest(config, systemPrompt, messages, true);
  const resp = await fetch(req.url, {
    method: 'POST',
    headers: req.headers,
    body: JSON.stringify(req.body),
    signal
  });

  if (!resp.ok) {
    throw new Error(await parseErrorResponse(resp));
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();

  // 如果服务端不支持流式，直接返回了普通 JSON，则优雅降级
  if (req.format !== 'ollama' && contentType.includes('application/json')) {
    const json = await resp.json();
    const fullText = extractTextFromJson(req.format, json);
    if (fullText) onChunk(fullText);
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (req.format === 'ollama') {
        try {
          const json = JSON.parse(line);
          const delta = extractDeltaFromChunk('ollama', json);
          if (delta) onChunk(delta);
        } catch (_) {}
        continue;
      }

      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;

      try {
        const json = JSON.parse(dataStr);
        const delta = extractDeltaFromChunk(req.format, json);
        if (delta) onChunk(delta);
      } catch (_) {}
    }
  }

  // 处理残留 buffer
  const tail = buffer.trim();
  if (tail) {
    try {
      const jsonStr = tail.startsWith('data:') ? tail.slice(5).trim() : tail;
      if (jsonStr && jsonStr !== '[DONE]') {
        const json = JSON.parse(jsonStr);
        const delta = extractDeltaFromChunk(req.format, json);
        if (delta) onChunk(delta);
      }
    } catch (_) {}
  }
}

// 长连接端口：用于向 Content Script 实时流式推送 AI 生成内容
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'ai-stream') return;
  let controller = null;

  port.onDisconnect.addListener(() => {
    if (controller) {
      controller.abort();
      controller = null;
    }
  });

  port.onMessage.addListener(async (msg) => {
    if (!msg) return;

    if (msg.type === 'ABORT') {
      if (controller) {
        controller.abort();
        controller = null;
      }
      return;
    }

    if (msg.type === 'START_AI_CHAT') {
      if (controller) controller.abort();
      controller = new AbortController();

      try {
        const { config, systemPrompt, messages, meta } = msg.payload || {};
        const onChunk = (chunk) => {
          try {
            port.postMessage({ type: 'CHUNK', chunk });
          } catch (_) {}
        };
        const onMeta = (metaInfo) => {
          try {
            port.postMessage({ type: 'META', meta: metaInfo });
          } catch (_) {}
        };

        if ((config?.mode || 'cloud') === 'cloud') {
          await streamCloudAiChat(config, systemPrompt, messages, meta, onChunk, onMeta, controller.signal);
        } else {
          await streamAiChat(config, systemPrompt, messages, onChunk, controller.signal);
        }

        try {
          port.postMessage({ type: 'DONE' });
        } catch (_) {}
      } catch (err) {
        if (err?.name === 'AbortError') {
          try {
            port.postMessage({ type: 'ABORTED' });
          } catch (_) {}
        } else {
          try {
            port.postMessage({ type: 'ERROR', error: err?.message || 'AI 生成失败' });
          } catch (_) {}
        }
      } finally {
        controller = null;
      }
    }
  });
});

// ==================== 内置多语言批量翻译（微软 Edge 优先，Google 备选） ====================
let edgeTranslateTokenCache = {
  token: '',
  fetchedAt: 0
};

const EDGE_TOKEN_TTL = 8 * 60 * 1000; // 8 minutes

async function getEdgeTranslateToken() {
  const now = Date.now();
  if (edgeTranslateTokenCache.token && now - edgeTranslateTokenCache.fetchedAt < EDGE_TOKEN_TTL) {
    return edgeTranslateTokenCache.token;
  }
  const resp = await fetch('https://edge.microsoft.com/translate/auth', {
    method: 'GET',
    signal: AbortSignal.timeout(6000)
  });
  if (!resp.ok) throw new Error(`Edge translate auth HTTP ${resp.status}`);
  const token = (await resp.text()).trim();
  if (!token) throw new Error('Edge translate token empty');
  edgeTranslateTokenCache = { token, fetchedAt: now };
  return token;
}

function mapLangForGoogle(lang) {
  const map = {
    'zh-Hans': 'zh-CN',
    'zh-Hant': 'zh-TW',
    en: 'en',
    ja: 'ja',
    ko: 'ko',
    fr: 'fr',
    de: 'de',
    es: 'es'
  };
  return map[lang] || lang;
}

async function translateChunkWithEdge(chunk, targetLang) {
  const token = await getEdgeTranslateToken();
  const url = `https://api-edge.cognitive.microsofttranslator.com/translate?from=&to=${encodeURIComponent(
    targetLang
  )}&api-version=3.0&includeSentenceLength=false`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(chunk.map((t) => ({ Text: t }))),
    signal: AbortSignal.timeout(10000)
  });
  if (!resp.ok) {
    if (resp.status === 401) edgeTranslateTokenCache.fetchedAt = 0;
    throw new Error(`Edge translate HTTP ${resp.status}`);
  }
  const json = await resp.json();
  if (!Array.isArray(json) || json.length !== chunk.length) {
    throw new Error('Edge translate response length mismatch');
  }
  return json.map((item, idx) => item?.translations?.[0]?.text || chunk[idx]);
}

async function translateChunkWithGoogle(chunk, targetLang) {
  const tl = mapLangForGoogle(targetLang);
  const sep = '\n';
  const joined = chunk.map((t) => String(t || '').replace(/\r?\n/g, ' ')).join(sep);
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
    tl
  )}&dt=t&q=${encodeURIComponent(joined)}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) throw new Error(`Google translate HTTP ${resp.status}`);
  const json = await resp.json();
  const fullText = Array.isArray(json?.[0]) ? json[0].map((seg) => seg?.[0] || '').join('') : '';
  const lines = fullText.split('\n');
  return chunk.map((orig, idx) => (lines[idx] ? lines[idx].trim() : orig));
}

async function translateBatchTexts(texts, targetLang) {
  if (!Array.isArray(texts) || !texts.length) return [];

  // 按每批最多 35 句且总字符 <= 3500 分块，保证速度与稳定性
  const chunks = [];
  let cur = [];
  let curLen = 0;
  for (const t of texts) {
    const str = String(t || '');
    if (cur.length >= 35 || (cur.length > 0 && curLen + str.length > 3500)) {
      chunks.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push(str);
    curLen += str.length;
  }
  if (cur.length) chunks.push(cur);

  // 并发执行（每次最多 3 批并发）
  const results = new Array(chunks.length);
  let cursor = 0;

  async function worker() {
    while (cursor < chunks.length) {
      const idx = cursor++;
      const chunk = chunks[idx];
      try {
        results[idx] = await translateChunkWithEdge(chunk, targetLang);
      } catch (_edgeErr) {
        results[idx] = await translateChunkWithGoogle(chunk, targetLang);
      }
    }
  }

  const workers = Array.from({ length: Math.min(3, chunks.length) }, () => worker());
  await Promise.all(workers);
  return results.flat();
}


