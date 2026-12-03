/**
 * 网盘扫码登录：各网盘的「取二维码 → 轮询 → 换 Cookie」流程。
 *
 * 为什么放在云端做：Cookie 是账号凭据，且只有云端那份才有意义（终端扫码一次
 * 就要在几十台电视上重复一次，而且电视上输入困难）。云端拿到一次，写进账号库，
 * 之后所有引用它的终端自动带上，用户不用碰终端。
 *
 * 这里的端点都是从各网盘 Web 登录页的实际请求里核对出来的（2026-12-03 实测）：
 *   夸克  : uop.quark.cn/cas/ajax/getTokenForQrcodeLogin
 *           → getServiceTicketByQrcodeToken → cas/login?st= 换 Cookie
 *   115   : qrcodeapi.115.com/api/1.0/web/1.0/token/ → passportapi…/check/sso 换 Cookie
 *   百度  : passport.baidu.com/v2/api/getqrcode → channel/unicast → v 里带 BDUSS
 * 其它网盘（阿里云盘/123/天翼/迅雷…）的登录态是 token 而非 Cookie，形态与
 * 第三方 jar 的期望未必一致，因此只提供「手工填 Cookie」，不假装能扫码。
 *
 * 每个流程都返回结构化的 debug（步骤/状态码/响应片段），出错时编辑器直接展示，
 * 不用靠猜——这些私有接口随时可能变，能自证是它变了还是我们错了。
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const TIMEOUT_MS = 12000;
const MAX_DEBUG = 240;

/**
 * 网盘清单：prefs 文件名与键名是「给 jar 看的」，用户可改，这里只是预设。
 *
 * - `loginUrl`    手工取 Cookie 时该在哪个网页登录
 * - `cookieNames` 浏览器 Cookie 里必须出现的关键名（用来帮用户判断有没有复制全）
 * - `verified`    prefs 键名是否在真机 shared_prefs 里实测确认过；没确认的只能算推测
 */
export const PAN_PROVIDERS = [
  {
    id: 'quark',
    name: '夸克网盘',
    qr: true,
    prefsFile: 'NewWxovFw_preferences.xml',
    keys: ['wx_quark_cookie'],
    loginUrl: 'https://pan.quark.cn',
    cookieNames: '__pus / __puus',
    verified: true,
    hint: '夸克 App → 右上角「+」→ 扫一扫。',
  },
  {
    id: 'uc',
    name: 'UC 网盘',
    qr: false,
    prefsFile: 'NewWxovFw_preferences.xml',
    keys: ['wx_uc_cookie'],
    loginUrl: 'https://drive.uc.cn',
    cookieNames: '__pus / __puus',
    hint: '网页登录 drive.uc.cn 后复制 Cookie。UC 与夸克同源，可先试夸克的键名。',
  },
  {
    id: '115',
    name: '115 网盘',
    qr: true,
    prefsFile: 'NewWxovFw_preferences.xml',
    keys: ['wx_115_cookie'],
    loginUrl: 'https://115.com',
    cookieNames: 'UID / CID / SEID / KID',
    hint: '115 App → 扫一扫。Cookie 里要带 UID / CID / SEID / KID 四项。',
  },
  {
    id: 'baidu',
    name: '百度网盘',
    qr: true,
    experimental: true,
    prefsFile: 'com.mystyle.sutv.tv_preferences.xml',
    keys: ['baidu_cookie'],
    loginUrl: 'https://pan.baidu.com',
    cookieNames: 'BDUSS / STOKEN',
    verified: true,
    hint: '百度网盘 App → 扫一扫。扫码拿不到就手工填 BDUSS（网页登录后 F12 复制）。',
  },
  {
    id: 'aliyun',
    name: '阿里云盘',
    qr: false,
    prefsFile: 'NewWxovFw_preferences.xml',
    keys: ['wx_ali_cookie'],
    loginUrl: 'https://www.alipan.com',
    cookieNames: '',
    hint: '阿里云盘的登录态是 token，不是 Cookie：网页登录后在 F12 → Application → '
      + 'Local Storage 里找 token，整段贴进来。键名按实际导出填。',
  },
  {
    id: '123pan',
    name: '123 云盘',
    qr: false,
    prefsFile: 'NewWxovFw_preferences.xml',
    keys: ['wx_123_cookie'],
    loginUrl: 'https://www.123pan.com',
    cookieNames: '',
    hint: '网页登录 www.123pan.com 后复制 Cookie。',
  },
  {
    id: 'xunlei',
    name: '迅雷网盘',
    qr: false,
    prefsFile: 'NewWxovFw_preferences.xml',
    keys: ['thunderCfg'],
    loginUrl: 'https://pan.xunlei.com',
    cookieNames: '',
    hint: '实测 jar 在 NewWxovFw_preferences.xml 里用的是 thunderCfg（一段 JSON，'
      + '不是普通 Cookie 串）。建议直接用终端诊断页「导出网盘凭证」拿现成的值。',
  },
  {
    id: 'tianyi',
    name: '天翼云盘',
    qr: false,
    prefsFile: 'NewWxovFw_preferences.xml',
    keys: ['wx_ty_cookie'],
    loginUrl: 'https://cloud.189.cn',
    cookieNames: '',
    hint: '网页登录 cloud.189.cn 后复制 Cookie。',
  },
  {
    id: 'guazi',
    name: '瓜子网盘',
    qr: false,
    prefsFile: 'com.mystyle.sutv.tv_preferences.xml',
    keys: ['wex_guazi_token', 'wex_guazi_device_id', 'wex_guazi_device_key', 'wex_guazi_token_id'],
    loginUrl: '',
    cookieNames: '',
    verified: true,
    hint: '实测是 wex_guazi_* 一组键，各键的值不一样。用「编辑/终端导出 JSON」逐键填写，'
      + '别把同一个值写进 5 个键。',
  },
  {
    id: 'custom',
    name: '自定义',
    qr: false,
    prefsFile: '',
    keys: [],
    loginUrl: '',
    cookieNames: '',
    hint: '任意 prefs 文件名与键名，按 jar 实际读取的来填。',
  },
];

export const PAN_PROVIDER_IDS = PAN_PROVIDERS.map((item) => item.id);

export function providerById(id) {
  return PAN_PROVIDERS.find((item) => item.id === id) || null;
}

/* ---------------- 基础请求工具 ---------------- */

function randHex(length = 16) {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, length);
}

function snippet(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return String(text == null ? '' : text).replace(/\s+/g, ' ').slice(0, MAX_DEBUG);
}

/** 读 Set-Cookie：优先 getSetCookie()（Node 18.14+），退化按逗号切分。 */
function setCookies(headers) {
  if (!headers) return [];
  if (typeof headers.getSetCookie === 'function') {
    const list = headers.getSetCookie();
    if (Array.isArray(list) && list.length) return list;
  }
  const raw = headers.get('set-cookie') || '';
  if (!raw) return [];
  // Expires=Thu, 03 Dec 2026 … 里的逗号不能当分隔符：只在「下一段像 name=」时切。
  return raw.split(/,(?=\s*[A-Za-z0-9_\-$]+\s*=)/).map((item) => item.trim()).filter(Boolean);
}

function cookiePairs(list) {
  const out = new Map();
  for (const item of list) {
    const pair = String(item).split(';')[0].trim();
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name) continue;
    if (!value) continue;
    out.set(name, value);
  }
  return out;
}

function joinCookies(map, skip = () => false) {
  return [...map.entries()]
    .filter(([name]) => !skip(name))
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

/** 把 `a=1; b=2` 形态的 Cookie 串解回 Map（与 cookiePairs 的入参格式不同）。 */
function parseCookieString(cookie) {
  return cookiePairs(String(cookie || '').split(';'));
}

/**
 * 夸克的反爬 / 埋点 Cookie：
 * - `HTTP_REFER_xxxxxx` 是设备指纹（每次下发随机名，5 分钟过期），丢进真正的凭据里
 *   只会让校验接口返回 401 —— 因为它不是登录态，只是 WAF 票据；
 * - `_UP_*` 是 CAS 埋点，`acw_tc` 是 Tengine WAF 票据，`ctoken` 是首页游客态。
 * 会话内部必须带着它们（否则 CAS 认不出会话），但最终写进账号库的只能是业务 Cookie。
 */
function isQuarkNoise(name) {
  return /^_UP_/i.test(name) || /^HTTP_REFER/i.test(name)
    || name === 'acw_tc' || name === 'ctoken';
}

/** 登录态的唯一判据：`__pus`（长期）或 `__puus`（短期）。 */
function hasQuarkLogin(cookie) {
  return /(^|;\s*)__pu(s|us)=/.test(String(cookie || ''));
}

async function request(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeout || TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      redirect: init.redirect || 'manual',
      headers: {
        'User-Agent': UA,
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        ...(init.headers || {}),
      },
    });
    const text = await response.text().catch(() => '');
    return {
      status: response.status,
      headers: response.headers,
      text,
      json: parseJson(text),
      cookies: setCookies(response.headers),
    };
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch (_) { /* 有些接口返回 JSONP */ }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch (_) { /* ignore */ }
  }
  return null;
}

/* ---------------- 夸克 ---------------- */

async function quarkStart() {
  const debug = [];
  const referer = 'https://pan.quark.cn/';
  const service = encodeURIComponent('https://pan.quark.cn/');
  const jar = new Map();
  // 浏览器的顺序是「先打开登录页 → 页面上取二维码 token」，两步共用同一个会话。
  // 我们原来直接打 getTokenForQrcodeLogin，少了这一步：CAS 换票时认不出会话，
  // 直接回登录表单，于是一个登录态都拿不到，只剩下 HTTP_REFER_xxx 这种指纹 Cookie。
  const page = await request(
    `https://uop.quark.cn/cas/login?client_id=532&ssb=weblogin&service=${service}`,
    { headers: { Referer: referer } },
  );
  for (const [name, value] of cookiePairs(page.cookies)) jar.set(name, value);
  const res = await request(
    `https://uop.quark.cn/cas/ajax/getTokenForQrcodeLogin?client_id=532&v=1.2&request_id=${randHex(16)}`,
    { headers: { Referer: referer, ...(jar.size ? { Cookie: joinCookies(jar) } : {}) } },
  );
  for (const [name, value] of cookiePairs(res.cookies)) jar.set(name, value);
  debug.push({
    step: 'getTokenForQrcodeLogin',
    status: res.status,
    // 只记名字，不记值：Cookie 值就是凭据，不能进日志。
    body: `会话 cookie ${jar.size} 个（${[...jar.keys()].join(',') || '无'}）`,
  });
  const token = res.json && res.json.data && res.json.data.members
    && res.json.data.members.token;
  if (!token) {
    return { ok: false, message: '夸克没有返回扫码 token（接口可能变了）', debug };
  }
  return {
    ok: true,
    session: { token, cookie: joinCookies(jar) },
    qr: {
      type: 'content',
      content: `https://su.quark.cn/4_eMHBJ?token=${encodeURIComponent(token)}`
        + '&client_id=532&ssb=weblogin&uc_param_str=',
    },
    tip: '打开夸克 App → 右上角「+」→ 扫一扫',
    debug,
  };
}

/** 拿 service_ticket 换 Cookie：CAS 登录端点会 Set-Cookie，再跟一跳拿 pan 域的 Cookie。 */
async function quarkExchange(ticket, sessionCookie) {
  const debug = [];
  const referer = 'https://pan.quark.cn/';
  // 会话 Cookie 必须跟着换票请求一起走，否则 CAS 只当匿名访问 → 回登录表单。
  const jar = parseCookieString(sessionCookie);
  const service = encodeURIComponent('https://pan.quark.cn/');
  // HTTP_REFER_* 这类设备指纹只有 5 分钟寿命，用户扫码慢一点就过期了。
  // 换票前重新打开一次登录页刷新指纹，和浏览器（页面一直开着、随时点确认）一致。
  const page = await request(
    `https://uop.quark.cn/cas/login?client_id=532&ssb=weblogin&service=${service}`,
    { headers: { Referer: referer, ...(jar.size ? { Cookie: joinCookies(jar) } : {}) } },
  );
  let refreshed = 0;
  for (const [name, value] of cookiePairs(page.cookies)) {
    if (!jar.has(name)) refreshed += 1;
    jar.set(name, value);
  }
  debug.push({
    step: 'cas/refresh',
    status: page.status,
    body: `刷新会话 cookie（新增 ${refreshed} 个，合计 ${jar.size} 个）`,
  });
  let url = `https://uop.quark.cn/cas/login?client_id=532&ssb=weblogin&service=${service}`
    + `&st=${encodeURIComponent(ticket)}`;
  for (let hop = 0; hop < 5; hop += 1) {
    const res = await request(url, {
      headers: { Referer: referer, ...(jar.size ? { Cookie: joinCookies(jar) } : {}) },
    });
    const fresh = cookiePairs(res.cookies);
    for (const [name, value] of fresh) jar.set(name, value);
    const location = res.headers.get('location');
    debug.push({
      step: `cas/login hop${hop + 1}`,
      status: res.status,
      body: `location=${location || '-'}｜本跳新 cookie=${[...fresh.keys()].join(',') || '无'}`,
    });
    if (!location) break;
    const next = new URL(location, url);
    if (!/(^|\.)quark\.cn$/.test(next.hostname)) break;
    url = next.href;
  }
  const business = [...jar.entries()].filter(([name]) => !isQuarkNoise(name));
  const cookie = business.map(([name, value]) => `${name}=${value}`).join('; ');
  return {
    cookie,
    hasLogin: hasQuarkLogin(cookie),
    names: [...jar.keys()],
    debug,
  };
}

async function quarkValidate(cookie) {
  const res = await request('https://pan.quark.cn/1/clouddrive/member?pr=ucpro&fr=pc&uc_param_str=', {
    headers: { Cookie: cookie, Referer: 'https://pan.quark.cn/' },
  });
  const data = res.json && res.json.data;
  const ok = !!(res.json && (res.json.code === 0 || res.json.status === 2000000) && data);
  return {
    ok,
    nickname: (data && (data.nickname || data.nick_name)) || '',
    message: ok ? '' : `校验失败：HTTP ${res.status} ${snippet(res.text)}`,
  };
}

async function quarkPoll(session) {
  const referer = 'https://pan.quark.cn/';
  // `client_id` 必须带：少了它夸克认不出这个 token，恒返回 50004002「Token Not Found」，
  // 表现出来就是「手机上明明扫了，页面一直等待扫码」。带上才是正常的
  // 50004001「Query result is empty」（尚未扫码）。
  const res = await request(
    'https://uop.quark.cn/cas/ajax/getServiceTicketByQrcodeToken'
      + `?token=${encodeURIComponent(session.token)}&client_id=532`,
    {
      headers: {
        Referer: referer,
        ...(session.cookie ? { Cookie: session.cookie } : {}),
      },
    },
  );
  const json = res.json || {};
  if (json.status === 2000000 && json.data && json.data.members && json.data.members.service_ticket) {
    const ticket = json.data.members.service_ticket;
    const exchange = await quarkExchange(ticket, session.cookie || '');
    if (!exchange.hasLogin) {
      // 拿到票据却换不出登录态，多半是 CAS 拒票（回登录表单）。这种 Cookie 存进库里
      // 只会得到一个「已失活」的账号，所以宁可报错让用户重扫，也不要静默落库。
      return {
        status: 'error',
        message: '已确认登录，但没换到登录态 Cookie（CAS 返回了登录表单）。'
          + `收到的 cookie：${exchange.names.join(', ') || '无'}。请关掉弹窗重扫一次。`,
        debug: exchange.debug,
      };
    }
    const check = await quarkValidate(exchange.cookie);
    return {
      status: 'confirmed',
      cookie: exchange.cookie,
      nickname: check.nickname,
      message: check.ok ? '' : check.message,
      verified: check.ok,
      debug: exchange.debug,
    };
  }
  // token 已不存在（过期或被消费）：直接判失效，别让它无限转圈。
  if (json.status === 50004002) {
    return {
      status: 'expired',
      message: '二维码已失效，请关闭后重新点「扫码登录」',
      debug: [{ step: 'poll', status: res.status, body: snippet(res.text) }],
    };
  }
  return { status: 'wait', debug: [{ step: 'poll', status: res.status, body: snippet(res.text) }] };
}

/* ---------------- 115 ---------------- */

async function n115Start() {
  const res = await request('https://qrcodeapi.115.com/api/1.0/web/1.0/token/', {
    headers: { Referer: 'https://115.com/' },
  });
  const data = res.json && res.json.data;
  if (!data || !data.uid || !data.sign) {
    return {
      ok: false,
      message: '115 没有返回扫码 token（接口可能变了）',
      debug: [{ step: 'token', status: res.status, body: snippet(res.text) }],
    };
  }
  return {
    ok: true,
    session: { uid: data.uid, time: data.time, sign: data.sign },
    qr: { type: 'content', content: data.qrcode },
    tip: '打开 115 App → 扫一扫',
    debug: [{ step: 'token', status: res.status, body: snippet(res.text) }],
  };
}

async function n115Poll(session) {
  const body = new URLSearchParams({
    uid: String(session.uid), time: String(session.time), sign: String(session.sign),
  });
  const res = await request('https://passportapi.115.com/app/1.0/web/1.0/check/sso', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://115.com',
      Referer: 'https://115.com/',
    },
    body: body.toString(),
  });
  const jar = cookiePairs(res.cookies);
  // 确认登录成功的判据是拿到 UID/CID/SEID/KID；未扫码时这里返回 40101032「请重新登录」。
  if (jar.has('UID') && jar.has('CID')) {
    const cookie = joinCookies(jar, (name) => name === 'acw_tc');
    return {
      status: 'confirmed',
      cookie,
      nickname: '',
      verified: true,
      debug: [{ step: 'check/sso', status: res.status, body: '已拿到 UID/CID/SEID' }],
    };
  }
  return {
    status: 'wait',
    debug: [{ step: 'check/sso', status: res.status, body: snippet(res.text) }],
  };
}

async function n115Validate(cookie) {
  const res = await request('https://webapi.115.com/files?aid=1&cid=0&offset=0&limit=1&show_dir=1', {
    headers: { Cookie: cookie, Referer: 'https://115.com/' },
  });
  const ok = !!(res.json && res.json.state === true);
  return { ok, nickname: '', message: ok ? '' : `校验失败：HTTP ${res.status} ${snippet(res.text)}` };
}

/* ---------------- 百度 ---------------- */

async function baiduStart() {
  const gid = randHex(32).toUpperCase();
  const res = await request(
    `https://passport.baidu.com/v2/api/getqrcode?lp=pc&qrloginfrom=pc&gid=${gid}`,
    { headers: { Referer: 'https://pan.baidu.com/' } },
  );
  const json = res.json || {};
  if (!json.sign) {
    return {
      ok: false,
      message: '百度没有返回扫码 sign（接口可能变了）',
      debug: [{ step: 'getqrcode', status: res.status, body: snippet(res.text) }],
    };
  }
  // 百度给的是二维码图片地址（相对路径），浏览器直接 <img> 加载即可，不用中转。
  const image = json.imgurl
    ? (json.imgurl.startsWith('http') ? json.imgurl : `https://${json.imgurl}`)
    : '';
  return {
    ok: true,
    session: { sign: json.sign, gid },
    qr: image ? { type: 'image', url: image } : { type: 'none' },
    tip: '打开百度网盘 App → 扫一扫',
    debug: [{ step: 'getqrcode', status: res.status, body: snippet(res.text) }],
  };
}

async function baiduPoll(session) {
  // 百度的轮询通道对非浏览器来源经常迟迟不返回：超时按「还没扫」处理，
  // 别让编辑器因为一次挂住就报错——真正的失败会在确认阶段暴露出来。
  let res;
  try {
    res = await request(
      'https://passport.baidu.com/channel/unicast?channel_id=' + encodeURIComponent(session.sign)
        + `&tpl=netdisk&gid=${encodeURIComponent(session.gid)}&callback=cb`,
      { headers: { Referer: 'https://pan.baidu.com/' }, timeout: 8000 },
    );
  } catch (error) {
    const aborted = error && (error.name === 'AbortError' || /aborted/i.test(error.message || ''));
    return {
      status: 'wait',
      debug: [{ step: 'unicast', status: 0, body: aborted ? '超时（按未扫码处理）' : String(error && error.message) }],
    };
  }
  const json = res.json || parseJson(res.text);
  const channel = json && json.channel_v;
  let state = null;
  if (typeof channel === 'string') state = parseJson(channel);
  else if (channel && typeof channel === 'object') state = channel;
  if (!state) {
    return {
      status: 'wait',
      debug: [{ step: 'unicast', status: res.status, body: snippet(res.text) }],
    };
  }
  if (Number(state.status) !== 2) {
    return {
      status: Number(state.status) === 1 ? 'scanned' : 'wait',
      debug: [{ step: 'unicast', status: res.status, body: snippet(res.text) }],
    };
  }
  const payload = String(state.v || '');
  const direct = /BDUSS=[^;\s]+/.exec(payload);
  if (direct) {
    return {
      status: 'confirmed',
      cookie: direct[0],
      verified: false,
      debug: [{ step: 'unicast', status: res.status, body: 'got BDUSS' }],
    };
  }
  // 有些版本给的是「拿着 v 再请求一次」的登录地址，跟一跳收 Cookie。
  if (/^https?:\/\//.test(payload)) {
    const res2 = await request(payload, { headers: { Referer: 'https://pan.baidu.com/' } });
    const jar = cookiePairs([...(res2.cookies || [])]);
    if (jar.has('BDUSS')) {
      return {
        status: 'confirmed',
        cookie: joinCookies(jar, (name) => name === 'acw_tc' || name === 'BAIDUID'),
        verified: false,
        debug: [{ step: 'qrlogin', status: res2.status, body: 'got BDUSS' }],
      };
    }
  }
  return {
    status: 'error',
    message: '百度已确认扫码，但没解析出 BDUSS；请改用手工填写',
    debug: [{ step: 'unicast', status: res.status, body: snippet(payload) }],
  };
}

async function baiduValidate(cookie) {
  const res = await request('https://pan.baidu.com/api/loginStatus?clienttype=0&app_id=250528&web=1', {
    headers: { Cookie: cookie, Referer: 'https://pan.baidu.com/' },
  });
  const json = res.json || {};
  const ok = !!(json.login_info && json.login_info.is_login === 1);
  return {
    ok,
    nickname: (json.login_info && json.login_info.uname) || '',
    message: ok ? '' : `校验失败：HTTP ${res.status} ${snippet(res.text)}`,
  };
}

/* ---------------- 分发 ---------------- */

const FLOWS = {
  quark: { start: quarkStart, poll: quarkPoll, validate: quarkValidate },
  115: { start: n115Start, poll: n115Poll, validate: n115Validate },
  baidu: { start: baiduStart, poll: baiduPoll, validate: baiduValidate },
};

export function supportsQrLogin(providerId) {
  return !!FLOWS[providerId];
}

/** 发起扫码：返回 {ok, session, qr, tip, debug}。 */
export async function startPanLogin(providerId) {
  const flow = FLOWS[providerId];
  if (!flow) return { ok: false, message: '该网盘暂不支持云端扫码，请手工填写 Cookie' };
  try {
    return await flow.start();
  } catch (error) {
    return { ok: false, message: `请求网盘失败：${(error && error.message) || error}` };
  }
}

/** 轮询扫码状态：{status: wait|scanned|confirmed|error, cookie?, nickname?, debug?}。 */
export async function pollPanLogin(providerId, session) {
  const flow = FLOWS[providerId];
  if (!flow) return { status: 'error', message: '该网盘不支持云端扫码' };
  try {
    return await flow.poll(session || {});
  } catch (error) {
    return { status: 'error', message: `轮询失败：${(error && error.message) || error}` };
  }
}

/** 校验一份已有 Cookie 是否还能用。 */
export async function validatePanCookie(providerId, cookie) {
  const flow = FLOWS[providerId];
  if (!flow) {
    return { ok: false, unsupported: true, message: '该网盘没有云端校验能力（只能靠终端实测）' };
  }
  try {
    return await flow.validate(cookie);
  } catch (error) {
    return { ok: false, message: `校验请求失败：${(error && error.message) || error}` };
  }
}
