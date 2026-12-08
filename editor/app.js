/* IPTV / TVBox 云端配置编辑器（零依赖，直接由配置服务同源托管） */
'use strict';

const state = {
  base: '',
  token: '',          // 会话令牌（只在账号登录后由 /api/auth/login 写入）
  writeToken: '',     // 保留字段：令牌直连下线后恒为空
  // '' = 未登录 | 'session' = 账号登录（读写都走会话）
  authMode: '',
  authUser: '',
  authExpiresAt: 0,
  deviceId: '',       // 空 = 全局模板；非空 = 某台终端的独立配置
  devices: [],        // 上线终端注册表
  blocked: [],        // 已拉黑的设备 id（与「删除」无关，需单独 block/unblock）
  onlineWindow: 30,   // 云端在线判定窗口（分钟）
  deviceStatusError: '', // 顶部常驻状态条的最近一次读取错误
  showHiddenDevices: false,
  checkedDevices: new Set(),
  drawerDeviceId: '', // 单终端全设置面板当前设备
  // ---- 资源库（与设备无关，GET/PUT /api/library） ----
  library: null,          // 资源库文档；null = 尚未加载
  libraryState: 'idle',   // idle | loading | ready | unsupported | error
  libraryError: '',
  libraryDirty: false,
  libUrlText: '',         // 导入区：订阅地址（一行一个）
  libPasteText: '',       // 导入区：粘贴/文件内容
  libSummary: '',         // 最近一次解析摘要
  libParsed: [],          // 最近一次解析出的频道（待入库）
  libSourcesUsed: [],     // 本次解析涉及的 URL 源 [{name,url,channelCount}]
  libPreviewId: '',       // 展开预览的套餐 id
  libAppendTo: '',        // 「追加到已有套餐」当前选择
  // ---- IPTV 套餐（两级分组：分组 → 频道） ----
  planPkgId: '',          // 当前编辑的套餐 id
  planPickerPkg: '',      // 频道选择器正在编辑的套餐
  planPickerGroup: '',    // 频道选择器正在编辑的分组
  planPickerSource: null, // 该分组绑定的源（对象）
  planPickerOnlyPicked: false, // 选择器「只看已选」开关
  planPreviewPkg: '',     // 预览弹窗正在看的套餐
  planSourceChannels: {}, // sourceId → {busy, channels, at, error}：源频道缓存
  tvboxUrl: '',           // TVBox 配置地址输入
  tvboxName: '',          // TVBox 源自定义名称（添加时可选，留空按配置名/文件名自动取）
  tvboxSummary: '',       // TVBox 最近一次导入摘要
  vodOpenSource: '',      // 源列表里正在展开「查看站点」的源 id（空 = 全部收起）
  // ---- 在线更新版本库（与 IPTV 源 / TVBox 源并列的第三类资源） ----
  // 新建表单的临时输入。放在 state 里而不是直接读 DOM：上传 APK 是异步的
  // （签名 → 直传 → 校验），中途只要重绘一次，未保存的输入就全丢了。
  updForm: {
    version: '',
    name: '',
    desc: '',
    urls: { 'arm64-v8a': '', 'armeabi-v7a': '' },
    files: { 'arm64-v8a': null, 'armeabi-v7a': null },
  },
  updUploading: '',       // `${abi}` 正在上传的架构，用于按钮禁用与文案
  // ---- 网盘账号库（与设备无关，GET/POST /api/pan） ----
  // 扫码得到的 Cookie 存在云端，套餐/终端只引用 pn_xxxxxxxx，换号不用发版。
  pan: null,              // 账号库文档；null = 尚未加载
  panState: 'idle',       // idle | loading | ready | unsupported | error
  panError: '',
  panProviders: [],       // 服务端下发的网盘清单（含预置 prefsFile/键名）
  panCrypto: '',          // aes-256-gcm | base64：让用户知道凭据是不是加密存的
  panReveal: {},          // id → entries[]：点了「显示」才有的明文
  panChecking: '',        // 正在校验的账号 id
  panAutoBusy: false,     // 自动校验正在进行，避免多页签/重复触发并发
  panAutoResult: null,    // 最近一次批量校验汇总：{checkedAt,total,invalid}
  panForm: {              // 手工添加表单（重绘不丢打字内容）
    provider: 'quark',
    label: '',
    prefsFile: '',
    keys: '',
    cookie: '',
    editId: '',           // 非空 = 正在编辑已有账号（保存时带上 id 覆盖，而不是新建）
    editLabel: '',        // 编辑态显示用
  },
  panLogin: null,         // 扫码会话：{sessionId, provider, name, qr, tip, status, message, debug}
  panLoginTimer: 0,       // 轮询定时器句柄
  panLoginBusy: false,    // 换票要连打好几个请求，防并发重入
  panManualOpen: false,   // 「手工填写 Cookie」表单是否展开
  // ---- 通知渠道库（与设备无关，GET/POST /api/notify） ----
  notify: null,           // 通知配置文档；null = 尚未加载
  notifyState: 'idle',    // idle | loading | ready | unsupported | error
  notifyError: '',
  notifyReveal: {},       // id → 明文渠道（点「显示」才有）
  notifyForm: {           // 添加/编辑表单，重绘不丢打字内容
    id: '', type: 'pushplus', name: '', enabled: true, config: {},
  },
  notifyOpen: false,      // 添加/编辑表单是否展开
  notifyTesting: '',      // 正在试发的渠道 id
  notifySaving: false,
  doc: null,
  original: null,
  catalog: null,
  revision: 0,
  activeTab: 'bundles',
  extraMode: null,
  extraData: null,
  sectionModalId: '',  // 套餐/单终端正在弹窗编辑的模块 id；空 = 弹窗关闭
  vodModalSource: '',  // TVBox 下发弹窗里展开看站点的线路 id；空 = 全部收起
  dirty: false,
  devMode: false,
  // ---- 下发套餐（与设备无关，GET/PUT /api/bundles） ----
  // 套餐是「导航栏 + 启动/退出弹窗 + IPTV 选择 + TVBox 选择」的具名组合。
  // 进入套餐编辑时 state.doc / state.original 指向该套餐的 sections，
  // 这样下面所有表单渲染函数完全复用，不需要为套餐再写一套控件。
  bundles: null,          // 套餐库文档；null = 尚未加载
  bundleState: 'idle',    // idle | loading | ready | unsupported | error
  bundleError: '',
  bundleRevision: 0,
  bundleId: '',           // 当前编辑的套餐 id；空 = 显示套餐列表
  bundleTab: 'base',      // base | navigation | startup | iptv | vod | update
  editing: 'template',    // bundle | device | template —— 决定保存走哪个接口
};

const $ = (id) => document.getElementById(id);
const clone = (value) => JSON.parse(JSON.stringify(value));
const esc = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function getPath(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let cursor = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (typeof cursor[keys[i]] !== 'object' || cursor[keys[i]] === null) cursor[keys[i]] = {};
    cursor = cursor[keys[i]];
  }
  cursor[keys[keys.length - 1]] = value;
  // 终端只在 managed:true 时应用该节（导航 / IPTV / TVBox 都是）。
  // 用户改了内容却忘了勾「云端接管本节」，保存后不生效——这里顺手打开，
  // 少一个必踩的坑。显式取消 managed 的勾选不受影响（keys[1] === 'managed'）。
  const section = keys[0];
  // navigation.wallpaper 是独立功能（客户端不看 managed 门槛），改它不应连带
  // 打开导航白名单接管，否则用户只想设个壁纸却把菜单也改了。
  // iptv.requestHeaders 同理：它按字段下发，改了只要终端拉到配置就生效，
  // 不该顺手把「整节接管频道列表」也打开。
  // update 同理：改了更新策略却不勾「云端接管」，保存后终端还在用本地默认，
  // 是最容易踩的坑（这一节所有字段都以 managed 为门槛生效）。
  if ((section === 'iptv' || section === 'vod' || section === 'navigation' || section === 'update'
      || section === 'pan')
      && keys.length > 1 && keys[1] !== 'managed' && keys[1] !== 'wallpaper'
      && keys[1] !== 'requestHeaders'
      && obj[section] && typeof obj[section] === 'object' && !Array.isArray(obj[section])) {
    obj[section].managed = true;
  }
}

function headers(extra, token) {
  const base = { 'Content-Type': 'application/json' };
  // 服务端读写令牌分离：读接口只认 CONFIG_READ_TOKEN，写接口只认
  // CONFIG_WRITE_TOKEN。这里按请求类型选令牌，避免「能加载但保存 401」。
  const value = token === undefined ? state.token : token;
  if (value) base.Authorization = 'Bearer ' + value;
  return Object.assign(base, extra || {});
}

async function request(path, options) {
  const opts = options || {};
  // 配置类接口按设备隔离：全局模板不带 deviceId，选中终端后所有读写都指向它。
  // /health、/api/config/catalog、/api/devices 不需要带设备范围。
  let url = state.base.replace(/\/$/, '') + path;
  if (state.deviceId && /^\/api\/config(?:\/|\?|$)/.test(path)) {
    url += (url.includes('?') ? '&' : '?') + 'deviceId=' + encodeURIComponent(state.deviceId);
  }
  // 编辑器需要完整套餐库来增删改；终端心跳不带此参数，只拿展开后的轻量文档。
  if (/^\/api\/config(?:\/|\?|$)/.test(path)) {
    url += (url.includes('?') ? '&' : '?') + 'withPackages=1';
  }
  const token = opts.write ? (state.writeToken || state.token) : state.token;
  const response = await fetch(url, {
    method: opts.method || 'GET',
    headers: headers(opts.headers, token),
    body: opts.body,
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (_) { data = text; }
  }
  if (!response.ok) {
    // 会话过期：直接弹登录框，别让人对着「保存失败 401」猜原因。
    // /api/auth/* 的 401 是「密码错」这类业务结果，交给调用方处理。
    if (response.status === 401 && state.authMode === 'session' && !path.startsWith('/api/auth/')) {
      clearSession();
      state.authMode = '';
      state.token = '';
      showLogin('登录已过期，请重新登录');
    }
    const error = new Error((data && data.message) || ('HTTP ' + response.status));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

/* ---------------- 登录 / 会话 ---------------- */

/**
 * 会话只存在 localStorage 的这一处，且只存「会话令牌」——真实读写令牌从不
 * 落到浏览器，这也是改用账号登录的初衷。
 */
const SESSION_KEY = 'purelive_session';

function saveSession() {
  if (state.authMode !== 'session' || !state.token) return;
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    token: state.token,
    user: state.authUser,
    expiresAt: state.authExpiresAt,
    base: state.base,
  }));
  // 历史版本把令牌存在这个键里；会话模式下它不该再留任何东西，
  // 否则下次启动会被当成长期令牌直连。
  localStorage.removeItem('purelive_config_token');
}

function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

function savedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.token) return null;
    // 过期就当场丢掉：与其发一次必 401 的请求，不如直接给登录框。
    if (!(Number(data.expiresAt) > Date.now())) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return data;
  } catch (_) {
    return null;
  }
}

function syncAccountBar() {
  const logged = state.authMode === 'session';
  const badge = $('accountBadge');
  if (badge) {
    badge.hidden = !logged;
    badge.textContent = logged ? ('已登录 · ' + state.authUser) : '';
  }
  const logout = $('btnLogout');
  if (logout) logout.hidden = !logged;
  // 用令牌连接的部署同样要能改密码（密码存在服务端，与连接方式无关）。
  const pwd = $('btnChangePassword');
  if (pwd) pwd.hidden = !state.authMode;
}

function showLogin(reason) {
  syncAccountBar();
  // 登录是独立页面：把编辑器本体藏起来，避免半透明遮罩透出内容让人以为没登录也能看。
  document.body.classList.add('login-page');
  const mask = $('loginMask');
  if (!mask) return;
  mask.hidden = false;
  const error = $('loginError');
  if (error) {
    error.textContent = reason || '';
    error.hidden = !reason;
  }
  const user = $('loginUser');
  if (user && !user.value) user.value = 'admin';
  const pass = $('loginPass');
  if (pass && document.activeElement !== pass) pass.focus();
}

function hideLogin() {
  const mask = $('loginMask');
  if (mask) mask.hidden = true;
  document.body.classList.remove('login-page');
}

/** 账号登录：成功后自动带出同源 API 地址并加载全部数据。 */
async function loginWithAccount(username, password) {
  const base = ((state.base || '').trim() || window.location.origin).replace(/\/$/, '');
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (_) { data = null; }
  }
  if (!response.ok) {
    const error = new Error((data && data.message) || ('HTTP ' + response.status));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  state.base = ((data && data.base) || base).replace(/\/$/, '');
  state.token = data.token;
  state.writeToken = '';
  state.authMode = 'session';
  state.authUser = data.user || username;
  state.authExpiresAt = Number(data.expiresAt) || 0;
  const baseInput = $('apiBase');
  if (baseInput) baseInput.value = state.base;
  saveSession();
  hideLogin();
  syncAccountBar();
  await reloadAll();
}

/**
 * 页面启动：先看有没有能用的会话。
 *
 * 有效就直接连接加载（用户完全感知不到登录这回事），无效才显示登录框。
 * 校验必须问服务端：localStorage 里的 expiresAt 只是本地时钟，会话也可能
 * 因为「改了密码」被服务端提前作废。
 */
async function restoreSession() {
  const saved = savedSession();
  if (!saved) {
    showLogin();
    return;
  }
  state.base = (saved.base || window.location.origin).replace(/\/$/, '');
  state.token = saved.token;
  state.authMode = 'session';
  state.authUser = saved.user || '';
  state.authExpiresAt = Number(saved.expiresAt) || 0;
  const baseInput = $('apiBase');
  if (baseInput) baseInput.value = state.base;
  try {
    const info = await request('/api/auth/session');
    state.authUser = (info && info.user) || state.authUser;
    state.authExpiresAt = Number(info && info.expiresAt) || state.authExpiresAt;
    saveSession();
    syncAccountBar();
    hideLogin();
    await reloadAll();
  } catch (error) {
    clearSession();
    state.authMode = '';
    state.token = '';
    showLogin(error.status === 401
      ? '登录已过期，请重新登录'
      : '无法连接服务端：' + error.message + hintOf(error));
  }
}

async function logout() {
  try {
    await request('/api/auth/logout', { method: 'POST' });
  } catch (_) {
    // 登出失败也要清本地：会话可能已经过期，用户意图是「离开」。
  }
  clearSession();
  state.authMode = '';
  state.token = '';
  state.writeToken = '';
  state.authUser = '';
  state.authExpiresAt = 0;
  showLogin('已退出登录');
}

function loginError(message) {
  const box = $('loginError');
  if (!box) return;
  box.textContent = message || '';
  box.hidden = !message;
}

async function onLoginSubmit(event) {
  event.preventDefault();
  const user = ($('loginUser').value || '').trim();
  const pass = $('loginPass').value || '';
  if (!user || !pass) {
    loginError('请填写账号与密码');
    return;
  }
  const button = $('btnLogin');
  if (button) button.disabled = true;
  loginError('');
  try {
    await loginWithAccount(user, pass);
    const passInput = $('loginPass');
    if (passInput) passInput.value = '';
  } catch (error) {
    // 未初始化 / 被限流时把服务端的可执行提示原样带出来，别只显示「登录失败」。
    loginError(error.message + (error.data && error.data.hint ? '：' + error.data.hint : ''));
  } finally {
    if (button) button.disabled = false;
  }
}

function openPasswordDialog() {
  const mask = $('pwdMask');
  if (!mask) return;
  ['pwdOld', 'pwdNew', 'pwdNew2'].forEach((id) => {
    const input = $(id);
    if (input) input.value = '';
  });
  const error = $('pwdError');
  if (error) { error.textContent = ''; error.hidden = true; }
  mask.hidden = false;
  const first = $('pwdOld');
  if (first) first.focus();
}

function passwordError(message) {
  const box = $('pwdError');
  if (!box) return;
  box.textContent = message || '';
  box.hidden = !message;
}

async function onPasswordSubmit(event) {
  event.preventDefault();
  const oldPassword = $('pwdOld').value || '';
  const next = $('pwdNew').value || '';
  const again = $('pwdNew2').value || '';
  if (!oldPassword || !next) {
    passwordError('请填写当前密码与新密码');
    return;
  }
  if (next !== again) {
    passwordError('两次输入的新密码不一致');
    return;
  }
  passwordError('');
  try {
    await request('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ oldPassword, newPassword: next }),
    });
    const mask = $('pwdMask');
    if (mask) mask.hidden = true;
    // 服务端改完密码会把所有会话作废，这里同步清本地并回到登录框，
    // 否则页面看起来「已登录」但每个请求都 401。
    clearSession();
    state.authMode = '';
    state.token = '';
    state.writeToken = '';
    toast('密码已更新，请用新密码重新登录');
    showLogin('密码已更新，请用新密码重新登录');
  } catch (error) {
    passwordError(error.message);
  }
}

function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 2600);
}

function message(text, kind) {
  const node = $('message');
  node.className = 'message ' + (kind || 'info');
  node.innerHTML = esc(text);
  node.hidden = false;
}

function clearMessage() {
  $('message').hidden = true;
  $('message').innerHTML = '';
}

/** 服务端在 503 等场景会给可执行提示（hint），贴出来免得用户只看一句「内部错误」。 */
function hintOf(error) {
  const hint = error && error.data && error.data.hint;
  return hint ? '\n\n' + hint : '';
}

function markDirty() {
  if (!state.doc || !state.original) return;
  state.dirty = JSON.stringify(state.doc.sections) !== JSON.stringify(state.original.sections);
  const saveButton = $('btnSave');
  if (saveButton) saveButton.disabled = !state.dirty;
}

function statusText(text) { $('statusText').textContent = text; }

/* ---------------- 渲染 ---------------- */

function managedHtml(section, label) {
  const model = state.doc.sections[section];
  return '<div class="managed">' +
    '<input class="switch" type="checkbox" data-path="' + section + '.managed"' +
    (model.managed ? ' checked' : '') + '>' +
    '<label>由云端接管' + esc(label) + '</label>' +
    '<span>关闭时终端完全使用本地设置，本节改动不会下发</span></div>';
}

function checkline(path, text, note) {
  const value = !!getPath(state.doc.sections, path);
  return '<div class="checkline"><input class="switch" type="checkbox" data-path="' + path + '"' +
    (value ? ' checked' : '') + '><span>' + esc(text) + '</span>' +
    (note ? '<small>' + esc(note) + '</small>' : '') + '</div>';
}

function textField(path, label, type, note) {
  const value = getPath(state.doc.sections, path);
  return '<div class="field"><span>' + esc(label) + '</span>' +
    '<input type="' + (type || 'text') + '" data-path="' + path + '" value="' + esc(value) + '">' +
    (note ? '<small class="muted">' + esc(note) + '</small>' : '') + '</div>';
}

function textArea(path, label, note) {
  const value = getPath(state.doc.sections, path) || '';
  return '<div class="field"><span>' + esc(label) + '</span>' +
    '<textarea data-path="' + path + '">' + esc(value) + '</textarea>' +
    (note ? '<small class="muted">' + esc(note) + '</small>' : '') + '</div>';
}

function selectField(path, label, options) {
  const current = getPath(state.doc.sections, path);
  return '<div class="field"><span>' + esc(label) + '</span><select data-path="' + path + '">' +
    options.map((item) => {
      const value = typeof item === 'string' ? item : item.value;
      const name = typeof item === 'string' ? item : item.label;
      return '<option value="' + esc(value) + '"' + (value === current ? ' selected' : '') + '>' + esc(name) + '</option>';
    }).join('') + '</select></div>';
}

function renderNavigation() {
  const model = state.doc.sections.navigation;
  const order = model.railMenuIds || [];
  const catalog = state.catalog.menus || [];
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const chosen = order.filter((id) => byId.has(id));
  const rest = catalog.map((item) => item.id).filter((id) => !chosen.includes(id));

  const chosenRows = chosen.map((id, index) => {
    const item = byId.get(id);
    return '<div class="menu-item"><span class="idx">' + (index + 1) + '</span>' +
      '<input class="switch" type="checkbox" data-menu="' + esc(id) + '" checked>' +
      '<span class="name">' + esc(item.name) + '</span><code>' + esc(id) + '</code>' +
      '<button class="tiny" data-action="menu-up" data-id="' + esc(id) + '"' + (index === 0 ? ' disabled' : '') + '>上移</button>' +
      '<button class="tiny" data-action="menu-down" data-id="' + esc(id) + '"' + (index === chosen.length - 1 ? ' disabled' : '') + '>下移</button></div>';
  }).join('');
  const restRows = rest.map((id) => {
    const item = byId.get(id);
    return '<div class="menu-item"><span class="idx">–</span>' +
      '<input class="switch" type="checkbox" data-menu="' + esc(id) + '">' +
      '<span class="name">' + esc(item.name) + '</span><code>' + esc(id) + '</code>' +
      '<small class="muted">未显示</small></div>';
  }).join('');

  const settings = model.settings || { managed: false, enabledEntryPaths: [] };
  return '<h2>首页导航栏</h2>' +
    '<p class="hint">白名单 + 顺序一起下发。终端会在启动迁移之后、runApp 之前应用，因此首帧不会出现被隐藏的菜单。</p>' +
    managedHtml('navigation', '导航白名单') +
    '<div class="menu-list">' + chosenRows + restRows + '</div>' +
    '<div class="row" style="margin-top:18px">' +
      checkline('navigation.sidebarExpanded', '侧栏默认展开') +
      checkline('navigation.homeKeepAlive', '首页页面缓存') +
    '</div>' +
    '<h2 style="margin-top:24px">设置菜单目录（P1 预留）</h2>' +
    '<p class="hint">P0 终端尚未接线，此处填写不会生效；P1 上线后可按 AppRoutes 路径隐藏已有设置条目，不允许新增。</p>' +
    '<div class="checkline"><input class="switch" type="checkbox" data-path="navigation.settings.managed"' +
      (settings.managed ? ' checked' : '') + '><span>由云端接管设置菜单</span></div>' +
    '<div class="field"><span>允许显示的路由路径（每行一个）</span>' +
      '<textarea data-special="settings-paths">' + esc((settings.enabledEntryPaths || []).join('\n')) + '</textarea></div>';
}

function renderStartup() {
  return '<h2>开机弹窗与协议</h2>' +
    '<p class="hint">协议用 requiredVersion 控制重新同意；公告默认可关闭，任何解析失败都不会阻断主界面。</p>' +
    managedHtml('startup', '启动行为') +
    '<h3>用户协议</h3>' +
    checkline('startup.agreement.enabled', '显示协议页') +
    textField('startup.agreement.requiredVersion', '要求同意的版本号', 'number',
      '已同意版本低于此值时重新弹协议；不要通过翻 isFirstInApp 实现') +
    '<div class="row">' +
      textField('startup.agreement.titleI18n.zh', '协议标题（中文）') +
      textField('startup.agreement.titleI18n.en', '协议标题（英文）') +
    '</div>' +
    textArea('startup.agreement.bodyI18n.zh', '协议正文（中文）') +
    textArea('startup.agreement.bodyI18n.en', '协议正文（英文）') +
    '<h3 style="margin-top:24px">公告</h3>' +
    checkline('startup.notice.enabled', '启用公告') +
    checkline('startup.notice.dismissible', '允许关闭', '强烈建议保持开启') +
    selectField('startup.notice.mode', '显示频率', [
      { value: 'once_per_revision', label: '每个 revision 一次' },
      { value: 'always', label: '每次启动' },
      { value: 'never', label: '不显示' },
    ]) +
    '<div class="row">' +
      textField('startup.notice.titleI18n.zh', '公告标题（中文）') +
      textField('startup.notice.titleI18n.en', '公告标题（英文）') +
    '</div>' +
    textArea('startup.notice.bodyI18n.zh', '公告正文（中文）') +
    textArea('startup.notice.bodyI18n.en', '公告正文（英文）') +
    '<h3 style="margin-top:24px">其他</h3>' +
    checkline('startup.showSplashPage', '显示启动页');
}

/** 更新源：与 config/site_catalog.json 的 updateSources 一一对应。 */
const UPDATE_SOURCE_OPTIONS = [
  { value: 'cloud', label: '云端（推荐）：本域名代取 GitHub' },
  { value: 'github', label: 'GitHub 直连：终端访问 api.github.com' },
  { value: 'mirror', label: 'GitHub 镜像：终端走反代前缀' },
  { value: 'custom', label: '自行输入：任意清单地址' },
  { value: 'upload', label: '上传文件：清单存到云端' },
];

const UPDATE_SOURCE_HINTS = {
  cloud: '终端只请求本域名 /api/update，由云端出网取 GitHub。国内网络最稳，推荐。',
  github: '终端直接访问 api.github.com。仅海外网络或有可用出口时使用。',
  mirror: '终端在 GitHub 地址前拼上反代前缀；反代不可用时回落到云端清单。',
  custom: '终端只请求你填的清单地址（自建服务、对象存储都可以）。',
  upload: '把 version.json 上传到云端，终端读 /api/update/manifest，完全不依赖 GitHub。',
};

/** 常用 GitHub 反代，与云端 UPDATE_PROXY_PREFIXES、客户端内置列表同源。 */
const UPDATE_MIRROR_PRESETS = [
  'https://cdn.gh-proxy.org/',
  'https://edgeone.gh-proxy.org/',
  'https://hk.gh-proxy.org/',
  'https://gh-proxy.com/',
  'https://ghproxy.net/',
  'https://gh-proxy.org/',
  'https://wget.la/',
];

function renderUpdate() {
  const model = state.doc.sections.update || {};
  const known = UPDATE_SOURCE_OPTIONS.map((item) => item.value);
  const source = known.indexOf(model.source) >= 0 ? model.source : 'cloud';
  const mirrors = (getPath(state.doc.sections, 'update.mirrorUrls') || []).join('\n');

  let sourceExtra = '';
  if (source === 'mirror') {
    sourceExtra = '<div class="row">' +
      textField('update.mirrorPrefix', '反代前缀', 'text', '形如 https://cdn.gh-proxy.org/，末尾斜杠可省略') +
      '<div class="field"><span>常用反代（选中即填入）</span><select data-special="mirror-preset">' +
        '<option value="">— 选择 —</option>' +
        UPDATE_MIRROR_PRESETS.map((item) => '<option value="' + esc(item) + '">' + esc(item) + '</option>').join('') +
      '</select></div>' +
      '</div>';
  } else if (source === 'custom') {
    sourceExtra = textField('update.manifestUrl', '清单地址（http/https）', 'text',
      '终端直接请求这个地址，返回结构要和 version.json 一致');
  } else if (source === 'upload') {
    sourceExtra = '<div class="qr-upload">' +
        '<input type="file" accept="application/json,.json" data-manifest-upload>' +
        '<span class="meta">这里传的是清单文件（version.json），不是 APK；≤ 256 KB</span>' +
      '</div>' +
      textField('update.manifestUrl', '清单地址（上传后自动填）', 'text',
        '留空 = 终端读本域名 /api/update/manifest');
  } else if (source === 'github') {
    sourceExtra = '<p class="hint">不需要额外地址：终端直接访问 api.github.com 查询、github.com 下载。</p>';
  } else {
    sourceExtra = textField('update.manifestUrl', '自定义清单端点（可留空）', 'text',
      '留空 = 本域名 /api/update；换域名时填新地址，老终端也能迁过去');
  }

  return '<h2>在线更新策略</h2>' +
    '<p class="hint">云端接管时，终端以云端为版本真值；本地 assets/version.json 降级为离线兜底。</p>' +
    managedHtml('update', '更新策略') +
    checkline('update.autoCheck', '自动检查更新') +
    '<div class="row">' +
      textField('update.checkIntervalHours', '检查间隔（小时，0 = 每次启动）', 'number') +
      selectField('update.prompt', '提示策略', [
        { value: 'silent', label: '静默（不弹窗）' },
        { value: 'dialog', label: '弹窗提示' },
        { value: 'force', label: '强制更新（谨慎）' },
      ]) +
    '</div>' +
    '<div class="row">' +
      textField('update.minSupportedVersion', '最低支持版本', 'text', '例如 3.0.7，留空表示不限制') +
      textField('update.changelogI18n.zh', '更新日志（中文）') +
    '</div>' +
    checkline('update.allowPrerelease', '允许预发布版本') +
    checkline('update.allowUserOverride', '允许终端本地覆盖', '关闭后设置页对应开关置灰') +
    '<h3 style="margin-top:24px">更新源</h3>' +
    '<p class="hint">' + esc(UPDATE_SOURCE_HINTS[source]) + '</p>' +
    selectField('update.source', '清单从哪取', UPDATE_SOURCE_OPTIONS) +
    sourceExtra +
    '<h3 style="margin-top:24px">按架构的安装包</h3>' +
    '<p class="hint">留空 = 用清单里的 release 资产（云端代取时会自动带 64 位与 32 位两个包）。' +
      '把 APK 放到自己的 CDN 或网盘时在这里填直链，终端就完全不走 GitHub。</p>' +
    '<div class="row">' +
      textField('update.downloads.arm64-v8a', 'arm64-v8a（arm8 / 64 位）', 'text', 'APK 直链') +
      textField('update.downloads.armeabi-v7a', 'armeabi-v7a（arm7 / 32 位）', 'text', 'APK 直链') +
    '</div>' +
    '<details class="adv"><summary>高级：version.json 完整 URL 列表</summary>' +
      '<p class="hint">仅在清单地址都取不到时兜底。留空 = 使用内置 GitHub 镜像。</p>' +
      '<div class="field"><textarea data-special="mirror-urls">' + esc(mirrors) + '</textarea></div>' +
    '</details>';
}


/* ---------------- 终端与 IPTV ---------------- */

const IPTV_PROTOCOL_RE = /^(https?|rtmp|rtsp|udp|mms|p2p):\/\/[^\s]+$/i;
const MAX_IPTV_CHANNELS = 3000;

function deviceLabel() {
  if (!state.deviceId) return '全局模板';
  const item = state.devices.find((d) => d.id === state.deviceId);
  return item && item.alias ? item.alias + '（' + state.deviceId + '）' : state.deviceId;
}

function renderDeviceSelect() {
  const select = $('deviceSelect');
  if (!select) return;
  const rows = ['<option value="">全局模板（新设备初始值）</option>'];
  for (const d of state.devices) {
    const label = d.alias ? esc(d.alias) + ' · ' + esc(d.id) : esc(d.id);
    rows.push('<option value="' + esc(d.id) + '"' +
      (d.id === state.deviceId ? ' selected' : '') + '>' + label + '</option>');
  }
  if (state.deviceId && !state.devices.some((d) => d.id === state.deviceId)) {
    rows.push('<option value="' + esc(state.deviceId) + '" selected>' + esc(state.deviceId) + '</option>');
  }
  select.innerHTML = rows.join('');
}

/**
 * 前端解析 M3U / M3U Plus / TXT genre，产出云端 iptv 节的精简频道列表。
 * 云端只存解析结果并做二次校验，不代理任何播放流量。
 */
function parsePlaylist(text) {
  const channels = [];
  const seen = new Set();
  const groups = [];
  let pending = null;
  let group = '';
  let truncated = false;
  const push = (name, url, grp, logo) => {
    const n = String(name || '').trim().slice(0, 120);
    const u = String(url || '').trim().slice(0, 1000);
    if (!n || !IPTV_PROTOCOL_RE.test(u)) return;
    const key = u.toLowerCase();
    if (seen.has(key) || truncated) return;
    seen.add(key);
    const g = String(grp || '').trim().slice(0, 64);
    if (g && !groups.includes(g)) groups.push(g);
    channels.push({ name: n, url: u, group: g, logo: String(logo || '').trim().slice(0, 300) });
    if (channels.length >= MAX_IPTV_CHANNELS) truncated = true;
  };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#EXTINF/i.test(line)) {
      const gm = /group-title="([^"]*)"/i.exec(line);
      const lm = /tvg-logo="([^"]*)"/i.exec(line);
      const comma = line.lastIndexOf(',');
      pending = {
        name: comma >= 0 ? line.slice(comma + 1).trim() : '',
        group: gm ? gm[1].trim() : group,
        logo: lm ? lm[1].trim() : '',
      };
      continue;
    }
    if (/^#EXTGRP/i.test(line)) { group = line.replace(/^#EXTGRP:?/i, '').trim(); continue; }
    if (line.startsWith('#')) continue;
    if (line.includes(',#genre#')) {
      group = line.split(',')[0].trim();
      if (group && !groups.includes(group)) groups.push(group);
      continue;
    }
    if (IPTV_PROTOCOL_RE.test(line)) {
      push(pending ? pending.name : '', line, pending ? pending.group : group,
        pending ? pending.logo : '');
      pending = null;
      continue;
    }
    // TXT: 名称,url1#url2（多线路）
    if (line.includes(',')) {
      const parts = line.split(',');
      const name = parts.shift();
      for (const u of parts.join(',').split('#')) push(name, u, group, '');
    }
  }
  return { channels, groups, truncated };
}

function iptvSection() {
  const sections = state.doc.sections;
  if (!sections.iptv) {
    sections.iptv = {
      managed: false, sources: [], groups: [], channels: [], epgUrl: '',
      packages: [], selectedPackageIds: [], packageIds: [], lockLibrary: false,
    };
  }
  const iptv = sections.iptv;
  if (!Array.isArray(iptv.packages)) iptv.packages = [];
  if (!Array.isArray(iptv.selectedPackageIds)) iptv.selectedPackageIds = [];
  // 请求头（UA / Referer / Cookie）由云端下发，字段固定三项，缺了就地补空对象，
  // 表单才不会因为老文档没有这一段而渲染成 undefined。
  if (!isObj(iptv.requestHeaders)) iptv.requestHeaders = { userAgent: '', referer: '', cookie: '' };
  // packageIds 指向资源库套餐；老文档只有 selectedPackageIds + 内联 packages。
  if (!Array.isArray(iptv.packageIds)) iptv.packageIds = [];
  if (!Array.isArray(iptv.channels)) iptv.channels = [];
  if (!Array.isArray(iptv.groups)) iptv.groups = [];
  if (!Array.isArray(iptv.sources)) iptv.sources = [];
  return iptv;
}

function mergeChannels(existing, incoming) {
  const seen = new Set((existing || []).map((c) => String(c.url || '').toLowerCase()));
  const out = (existing || []).slice();
  for (const channel of incoming || []) {
    const key = String(channel.url || '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(channel);
    if (out.length >= 3000) break;
  }
  return out;
}

/* ---------------- 资源库公共（与设备无关） ---------------- */

const LIBRARY_UNSUPPORTED_HINT = '当前服务端不支持资源库（GET /api/library 未实现），请先升级云端。'
  + '其它页签不受影响，升级后点「重新加载资源库」即可。';

function arr(value) { return Array.isArray(value) ? value : []; }
function isObj(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function nowIso() { return new Date().toISOString(); }

/** 服务端要求库 id 形如 pkg_1a2b3c4d / s_… / vs_…（8 位十六进制）。 */
function hexId(prefix) {
  const bytes = new Uint8Array(4);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 4; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function newLibraryId(kind) {
  const prefix = kind === 'src' ? 's_' : (kind === 'vod' ? 'vs_'
    : (kind === 'upd' ? 'up_' : (kind === 'grp' ? 'g_' : 'pkg_')));
  const lib = state.library;
  const taken = new Set();
  if (lib) {
    if (kind === 'pkg') for (const pkg of arr(lib.iptv.packages)) taken.add(pkg.id);
    if (kind === 'grp') {
      for (const pkg of arr(lib.iptv.packages)) for (const group of arr(pkg.groups)) taken.add(group.id);
    }
    if (kind === 'src') for (const src of arr(lib.iptv.sources)) taken.add(src.id);
    if (kind === 'vod') for (const src of arr(lib.vod.sources)) taken.add(src.id);
    if (kind === 'upd') for (const item of arr(lib.updates)) taken.add(item.id);
  }
  let id = hexId(prefix);
  // 8 位十六进制空间够大，正常一两次就够；加个上限防止 RNG 异常时死循环。
  for (let i = 0; i < 20 && taken.has(id); i += 1) id = hexId(prefix);
  return id;
}

/** 连接参数：地址固定同源，令牌直连已下线，这里只保证 base 有值。 */
function syncConnection() {
  // 编辑器与 API 永远同源部署（/api/* 就在本站路径下），所以不再让人手填地址：
  // 多一个输入框只会让人填错域名、或把「连接并加载」误解成需要额外一步。
  const baseInput = $('apiBase');
  const typed = baseInput ? baseInput.value.trim() : '';
  if (typed) state.base = typed.replace(/\/$/, '');
  if (!state.base) state.base = window.location.origin;
}

/**
 * 没有云端文档时的导航兜底。
 *
 * 套餐是「独立于终端」的对象：新建套餐时可能一个终端都没连、也还没加载过
 * 全局模板，此时 sections.navigation.groups 是空的。直接渲染会让「导航栏」
 * 一片空白（只剩一句「保存一次后服务端会补齐」），用户以为不能选。
 * 这里按服务端 SEED 的同一套默认值补齐，界面与保存后的结果保持一致。
 */
const DEFAULT_NAV_GROUPS = [
  { id: 'iptv', label: 'IPTV', icon: 'live_tv', children: ['iptv'] },
  { id: 'vod', label: '影音', icon: 'movie', children: ['vodBrowse'] },
  { id: 'settings', label: '设置', icon: 'settings', children: ['settings'] },
];

/** 二级菜单清单：优先用服务端 catalog，拿不到时退回内置三项。 */
function menuItems() {
  const menus = (state.catalog && state.catalog.menus) || [];
  const list = menus.length ? menus : [
    { id: 'iptv', name: 'IPTV' }, { id: 'vodBrowse', name: '影音' }, { id: 'settings', name: '设置' },
  ];
  // 'settings' 是合法二级项但不在站点 catalog 的 menus 里（它不是菜单页而是设置目录）。
  return list.some((item) => item.id === 'settings')
    ? list : list.concat([{ id: 'settings', name: '设置' }]);
}

/** 保证 sections.navigation.groups 有值（就地补默认三大类），返回分组数组。 */
function ensureNavGroups() {
  const sections = state.doc && state.doc.sections;
  if (!sections) return clone(DEFAULT_NAV_GROUPS);
  if (!isObj(sections.navigation)) {
    sections.navigation = { managed: false, railMenuIds: [], groups: [], defaultGroupId: 'iptv' };
  }
  const nav = sections.navigation;
  if (!arr(nav.groups).length) nav.groups = clone(DEFAULT_NAV_GROUPS);
  if (!nav.defaultGroupId) nav.defaultGroupId = 'iptv';
  return nav.groups;
}

/** 兼容老服务端/半成品数据：缺失的数组一律补空，避免渲染时到处判空。 */
function ensureLibrary(raw) {
  const doc = isObj(raw) ? raw : {};
  doc.schemaVersion = Number(doc.schemaVersion) || 1;
  doc.revision = Number(doc.revision) || 0;
  doc.updatedAt = typeof doc.updatedAt === 'string' ? doc.updatedAt : '';
  if (!isObj(doc.iptv)) doc.iptv = { sources: [], packages: [], epgUrl: '' };
  if (!isObj(doc.vod)) doc.vod = { sources: [], sites: [] };
  if (typeof doc.iptv.epgUrl !== 'string') doc.iptv.epgUrl = '';
  if (!Array.isArray(doc.iptv.sources)) doc.iptv.sources = [];
  if (!Array.isArray(doc.iptv.packages)) doc.iptv.packages = [];
  if (!Array.isArray(doc.vod.sources)) doc.vod.sources = [];
  if (!Array.isArray(doc.vod.sites)) doc.vod.sites = [];
  if (!Array.isArray(doc.updates)) doc.updates = [];
  for (const item of doc.updates) {
    if (!isObj(item)) continue;
    if (!isObj(item.urls)) item.urls = {};
    if (!isObj(item.files)) item.files = {};
  }
  for (const pkg of doc.iptv.packages) {
    if (!isObj(pkg)) continue;
    if (!Array.isArray(pkg.channels)) pkg.channels = [];
    if (!Array.isArray(pkg.sources)) pkg.sources = [];
  }
  return doc;
}

/** 可用时返回套餐数组；返回 null 表示服务端不支持资源库（区分「空库」与「不支持」）。 */
function libraryPackages() {
  if (state.libraryState !== 'ready' || !state.library || !isObj(state.library.iptv)) return null;
  return arr(state.library.iptv.packages);
}
function libraryVodSources() {
  if (state.libraryState !== 'ready' || !state.library || !isObj(state.library.vod)) return null;
  return arr(state.library.vod.sources);
}
function libraryVodSites() {
  if (state.libraryState !== 'ready' || !state.library || !isObj(state.library.vod)) return null;
  return arr(state.library.vod.sites);
}

function formatWhen(value) {
  if (!value) return '—';
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return String(value);
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

/** 文本输入只改模型、不重绘面板（重绘会打断输入焦点），只点亮「未保存」角标。 */
function markLibraryDirty() {
  if (!state.library) return;
  state.libraryDirty = true;
  const badge = $('libDirtyBadge');
  if (badge) badge.hidden = false;
}

function libraryUnsupportedHtml() {
  return '<div class="lib-notice">' + esc(LIBRARY_UNSUPPORTED_HINT) + '</div>'
    + '<div class="toolbar"><button class="ghost" data-lib="reload-library">重新加载资源库</button></div>';
}

function libraryLoadFailedHtml() {
  if (state.libraryState !== 'error' || !state.libraryError) return '';
  return '<div class="lib-notice">加载资源库失败：' + esc(state.libraryError) + '</div>';
}

/** 套餐 sources 存的是源 id（服务端统一）；兼容旧数据里的 URL。 */
function findLibrarySource(ref) {
  const value = String(ref == null ? '' : ref);
  if (!value) return null;
  return arr(state.library && state.library.iptv && state.library.iptv.sources)
    .find((item) => item.id === value || String(item.url || '') === value) || null;
}

/** 订阅源展示名：自定义名优先，导入时按 URL 文件名自动生成的名字只作兜底。 */
function sourceDisplayName(src) {
  if (!src) return '';
  return String(src.name || '').trim() || String(src.url || '').trim();
}

/**
 * 分组「来源」可以是订阅源，也可以是资源库里的频道套餐（用户按业务起的名字，
 * 如「湖北移动a」）。套餐引用用 REF_PACKAGE_PREFIX + 套餐 id 编码在 sourceId 里，
 * 与 s_xxxxxxxx 的源 id 区分；频道选择时套餐直接展开自己的频道，不必再抓 URL。
 */
const REF_PACKAGE_PREFIX = 'pkgref:';

/** 把来源引用归一化成 {kind, id, name, channels, url}；空/失效返回 null。 */
function resolveSourceRef(ref) {
  const value = String(ref == null ? '' : ref).trim();
  if (!value) return null;
  if (value.indexOf(REF_PACKAGE_PREFIX) === 0) {
    const pkg = planPackageById(value.slice(REF_PACKAGE_PREFIX.length));
    if (!pkg) return null;
    const groups = arr(pkg.groups);
    const channels = groups.length
      ? groups.reduce((out, group) => out.concat(arr(group.channels)), [])
      : arr(pkg.channels);
    return {
      kind: 'package', id: value, name: String(pkg.name || '').trim() || '未命名套餐',
      channels, url: '', originId: pkg.id,
    };
  }
  const src = findLibrarySource(value);
  if (!src) return null;
  return {
    kind: 'source', id: src.id, name: sourceDisplayName(src),
    channels: null, url: String(src.url || ''), originId: src.id,
  };
}

/** 来源引用的展示名：套餐名 / 源自定义名 / 旧 URL 兜底。 */
function sourceRefLabel(ref) {
  const hit = resolveSourceRef(ref);
  if (hit) return hit.name;
  const value = String(ref == null ? '' : ref).trim();
  return /^https?:\/\//i.test(value) ? value : '';
}

function sourceLabel(ref) {
  const value = String(ref == null ? '' : ref);
  if (!value) return '';
  const hit = resolveSourceRef(value);
  if (hit) return (hit.kind === 'package' ? '套餐：' : '') + hit.name;
  const src = findLibrarySource(ref);
  if (src) return sourceDisplayName(src);
  // 源被删掉后残留的 id：显式标注，不要露出一串 s_xxxxxxxx。
  return /^s_[0-9a-f]{8}$/i.test(value) ? '未知来源(' + value + ')' : value;
}

function sourceUrlOf(ref) {
  const hit = resolveSourceRef(ref);
  if (hit) return hit.url;
  return String(ref == null ? '' : ref);
}

function channelPreviewHtml(channels, limit) {
  const size = limit || 20;
  const list = arr(channels);
  if (!list.length) return '<p class="muted">这个套餐还没有频道。</p>';
  return '<div class="preview-list">' + list.slice(0, size).map((c) =>
    '<div>' + esc(c.group || '未分组') + ' · <strong>' + esc(c.name) + '</strong>'
    + ' <code>' + esc(c.url) + '</code></div>').join('') + '</div>'
    + (list.length > size ? '<p class="meta">仅显示前 ' + size + ' 条，共 ' + list.length + ' 条。</p>' : '');
}

/**
 * 本地（旧）套餐 = 既不在资源库里、也不在 packageIds 引用里的内联套餐。
 * GET ?withPackages=1 会把「被引用的库套餐」也塞进 iptv.packages，不能用它判断。
 */
function legacyInlinePackages(iptv) {
  const libIds = new Set(arr(libraryPackages()).map((pkg) => pkg.id));
  const refIds = new Set(arr(iptv.packageIds));
  return arr(iptv.packages).filter((pkg) => pkg && !libIds.has(pkg.id) && !refIds.has(pkg.id));
}

function packageChannelCount(pkg) {
  // 两级套餐的频道在 group.channels，扁平套餐才在 pkg.channels；
  // 只数后者会把分组套餐显示成 0 个频道。统一走展开后的列表。
  const list = packageChannelList(pkg).length;
  if (list) return list;
  return Number(pkg && pkg.channelCount) || 0;
}

/** 旧模型残留：设备里内联的 packages / selectedPackageIds，展示 + 一键迁移。 */
function legacyIptvHtml(iptv) {
  const inline = legacyInlinePackages(iptv);
  if (!inline.length) return '';
  const selected = new Set(arr(iptv.selectedPackageIds));
  return '<h3>本地（旧）套餐</h3>'
    + '<p class="hint">这些套餐还保存在本配置的 <code>iptv.packages</code> 里（旧模型）。'
    + '可以继续用；迁移到资源库后即可按套餐统一维护、多终端复用。</p>'
    + '<div class="lib-list">' + inline.map((pkg) =>
      '<div class="lib-row"><strong>' + esc(pkg.name || pkg.id) + '</strong>'
      + '<span class="meta">' + packageChannelCount(pkg) + ' 个频道</span>'
      + (selected.has(pkg.id) ? '<span class="badge">当前勾选</span>' : '')
      + '</div>').join('') + '</div>'
    + '<div class="toolbar"><button class="ghost" data-lib="migrate-inline">迁移到资源库</button></div>';
}

/** 「IPTV 下发」页签：只给当前选中的终端勾选资源库套餐 + 锁定开关。 */
function renderIptvDispatch() {
  if (!state.doc) return '<p class="muted">请先点击右上角「连接并加载」。</p>';
  const head = '<h2>IPTV 套餐下发</h2>';
  if (!state.deviceId) {
    return head
      + '<p class="hint">请先在终端管理里选择一台终端（或在顶部「配置对象」里选中它），再勾选套餐。</p>'
      + '<div class="lib-notice">未选择终端：这里只负责勾选，不会改动资源库本身。</div>'
      + '<div class="toolbar"><button class="ghost" data-action="goto-devices">去终端管理</button></div>';
  }
  const iptv = iptvSection();
  const pkgs = libraryPackages();
  const picked = new Set(arr(iptv.packageIds));
  // 勾选顺序就是终端频道列表里套餐的先后：这里直接标出序号，省得猜。
  const orderOf = new Map(arr(iptv.packageIds).map((id, index) => [id, index + 1]));
  const picker = pkgs === null
    ? libraryUnsupportedHtml()
    : (pkgs.length
      ? '<div class="df-multi">' + pkgs.map((pkg) => {
        const stats = packageGroupStats(pkg);
        const seq = orderOf.get(pkg.id);
        return '<label><input type="checkbox" data-pkg="' + esc(pkg.id) + '"'
          + (picked.has(pkg.id) ? ' checked' : '') + '> '
          + (seq ? '<span class="badge">#' + seq + '</span> ' : '') + esc(pkg.name)
          + '（' + (stats.groups ? stats.groups + ' 个分组 · ' : '')
          + stats.channels + ' 个频道）</label>';
      }).join('') + '</div>'
      : '<p class="meta">资源库里还没有套餐：先到「IPTV 源」导入订阅，'
        + '再到「IPTV 套餐」里按分组挑频道。</p>');

  return head
    + '<p class="hint">当前对象：<strong>' + esc(deviceLabel()) + '</strong>。'
    + '这里只能勾选「IPTV 套餐」（不能直接选导入的源），套餐内容在「IPTV 套餐」页维护。</p>'
    + managedHtml('iptv', ' IPTV 频道')
    + '<h3>资源库套餐</h3>'
    + '<p class="meta">勾选顺序决定终端频道列表里套餐的先后（#1 在最前）。</p>'
    + picker
    + (pkgs === null ? '' :
      '<div class="checkline"><input class="switch" type="checkbox" data-path="iptv.lockLibrary"'
      + (iptv.lockLibrary ? ' checked' : '') + '><span>锁定资源库</span>'
      + '<small>锁定后该终端不再跟随资源库变化，保持当前频道表</small></div>')
    + legacyIptvHtml(iptv)
    + '<p class="hint">勾选变化会记下当时的资源库 revision，随套餐一起保存。</p>';
}

/* ---------------- IPTV 源页（库层） ---------------- */

const LIBRARY_HEAD = '<h2>IPTV 源 · 频道套餐库</h2>'
  + '<p class="hint">资源库与终端无关：先导入 M3U / TXT 源、组成套餐，'
  + '再到「套餐管理」里勾选它们组成套餐。终端没连也能编辑资源库。</p>';

function libraryToolbar(doc) {
  return '<div class="toolbar">'
    + '<button class="primary" data-lib="save-library">保存资源库</button>'
    + '<button class="ghost" data-lib="reload-library">重新加载</button>'
    + '<span class="badge">资源库 revision ' + esc(doc.revision) + '</span>'
    + (doc.updatedAt ? '<span class="meta">更新于 ' + esc(formatWhen(doc.updatedAt)) + '</span>' : '')
    + '<span class="badge warn" id="libDirtyBadge"' + (state.libraryDirty ? '' : ' hidden')
    + '>有未保存改动</span>'
    + '</div>';
}

function renderIptvLibrary() {
  if (state.libraryState === 'unsupported') return LIBRARY_HEAD + libraryUnsupportedHtml();
  if (!state.library) {
    return LIBRARY_HEAD + libraryLoadFailedHtml()
      + '<p class="muted">资源库尚未加载。请先点击右上角「连接并加载」，或单独加载资源库。</p>'
      + '<div class="toolbar"><button class="ghost" data-lib="reload-library">加载资源库</button></div>';
  }
  const doc = state.library;
  const iptv = doc.iptv;
  const sources = arr(iptv.sources);
  const packages = arr(iptv.packages);

  const sourceRows = sources.map((src) =>
    '<tr>'
    + '<td><input class="lib-input" data-lib-input="source-name" data-id="' + esc(src.id)
    + '" value="' + esc(src.name || '') + '"></td>'
    + '<td><code title="' + esc(src.url || '') + '">' + esc(src.url || '—') + '</code></td>'
    + '<td>' + esc(src.channelCount || 0) + '</td>'
    + '<td><span class="meta">' + esc(formatWhen(src.addedAt)) + '</span></td>'
    + '<td><input class="lib-input" data-lib-input="source-note" data-id="' + esc(src.id)
    + '" value="' + esc(src.note || '') + '" placeholder="备注"></td>'
    + '<td><button class="tiny danger" data-lib="delete-source" data-id="' + esc(src.id)
    + '">删除</button></td></tr>').join('');

  const parsedBlock = state.libSummary
    ? '<p class="hint">' + esc(state.libSummary) + '</p>'
      + (state.libParsed.length ? channelPreviewHtml(state.libParsed, 20) : '')
    : '';

  const pkgRows = packages.map((pkg) => {
    const count = packageChannelCount(pkg);
    const open = state.libPreviewId === pkg.id;
    const srcs = arr(pkg.sources).map(sourceLabel).filter(Boolean);
    return '<div class="lib-row">'
      + '<input class="lib-input lib-name" data-lib-input="pkg-name" data-id="' + esc(pkg.id)
      + '" value="' + esc(pkg.name || '') + '">'
      + '<span class="meta">' + count + ' 个频道</span>'
      + '<span class="meta lib-src" title="' + esc(arr(pkg.sources).map(sourceUrlOf).join('、')) + '">'
      + esc(srcs.length ? srcs.join('、') : '本地/粘贴导入') + '</span>'
      + '<span class="lib-row-ops">'
      + '<button class="tiny" data-lib="preview-package" data-id="' + esc(pkg.id) + '">'
      + (open ? '收起' : '预览') + '</button>'
      + '<button class="tiny danger" data-lib="delete-package" data-id="' + esc(pkg.id)
      + '">删除</button></span></div>'
      + (open ? channelPreviewHtml(pkg.channels, 20) : '');
  }).join('');

  return LIBRARY_HEAD
    + libraryToolbar(doc)

    + '<h3>订阅源（' + sources.length + '）</h3>'
    + '<p class="hint">每导入一个 URL 就会登记一条源（最多 30 条），频道数是最近一次解析的数量，'
    + '可在备注里写来源说明。</p>'
    + (sources.length
      ? '<table class="device-table lib-table"><thead><tr><th>名称</th><th>URL</th><th>频道数</th>'
        + '<th>添加时间</th><th>备注</th><th></th></tr></thead><tbody>' + sourceRows + '</tbody></table>'
      : '<p class="muted">还没有源，先在下面导入。</p>')

    + '<h3>导入源</h3>'
    + '<div class="iptv-tools">'
    + '<div class="grow"><span>订阅地址（一行一个，云端代抓不受 CORS 限制）</span>'
    + '<textarea data-lib-input="import-urls" placeholder="https://example.com/list.m3u">'
    + esc(state.libUrlText) + '</textarea></div>'
    + '<div class="grow"><span>或粘贴 M3U / M3U8 / TXT 内容</span>'
    + '<textarea data-lib-input="import-text" placeholder="#EXTM3U&#10;#EXTINF:-1 group-title=&quot;央视&quot;,CCTV1&#10;http://...">'
    + esc(state.libPasteText) + '</textarea></div>'
    + '<div><span>本地文件（txt / m3u，自动识别 GBK）</span><br>'
    + '<input type="file" data-lib-input="import-file" accept=".m3u,.m3u8,.txt"></div>'
    + '</div>'
    + '<div class="toolbar">'
    + '<button class="primary" data-lib="fetch-urls">云端抓取并解析</button>'
    + '<button class="ghost" data-lib="parse-text">解析粘贴内容</button>'
    + '<button class="ghost" data-lib="clear-parse">清空解析结果</button>'
    + '</div>'
    + '<p class="hint">支持标准 M3U / M3U Plus（group-title、tvg-logo）与 TXT genre'
    + '（分组,#genre# + 名称,url，多线路用 # 分隔）。按地址去重，仅保留'
    + ' http/https/rtmp/rtsp/udp/mms/p2p，单个套餐最多 3000 条。云端只搬运文本，不转流。</p>'
    + parsedBlock

    + '<h3>组成套餐</h3>'
    + '<div class="toolbar">'
    + '<input class="pkg-name" data-lib-input="new-package-name" placeholder="套餐名称，例如：央视+卫视">'
    + '<button class="primary" data-lib="create-package">存为新套餐</button>'
    + '</div>'
    + (packages.length
      ? '<div class="toolbar">'
        + '<select class="pkg-name" data-lib-input="append-target">'
        + packages.map((pkg) => '<option value="' + esc(pkg.id) + '"'
          + (state.libAppendTo === pkg.id ? ' selected' : '') + '>' + esc(pkg.name || pkg.id)
          + '（' + packageChannelCount(pkg) + ' 个频道）</option>').join('')
        + '</select>'
        + '<button class="ghost" data-lib="append-package">追加到已有套餐（合并去重）</button>'
        + '</div>'
      : '')
    + '<p class="hint">「存为新套餐」把本次解析出的频道写成一个<b>扁平套餐</b>（旧模型），'
    + '并把本次用到的 URL 记入上面的订阅源列表。'
    + '要给终端做两级频道列表（分组 → 频道），到「IPTV 套餐」页新建套餐、按分组挑频道即可；'
    + '扁平套餐也能在那里一键按分组拆分。</p>'

    + '<h3>频道套餐（' + packages.length + '）</h3>'
    + (packages.length
      ? '<div class="lib-list">' + pkgRows + '</div>'
      : '<p class="muted">还没有套餐，先导入源再「存为新套餐」。</p>')

    + '<div class="field" style="margin-top:18px"><span>EPG 地址（可选，http/https）</span>'
    + '<input type="text" data-lib-input="epg-url" value="' + esc(iptv.epgUrl || '') + '"></div>';
}

/* ---------------- IPTV 套餐页（库层，两级分组） ---------------- */

const PLAN_HEAD = '<h2>IPTV 套餐</h2>'
  + '<p class="hint">套餐就是终端看到的频道列表：<b>分组 → 频道</b> 两级。'
  + '每个分组在「来源」里选一条频道套餐（按你起的名字，如 湖北移动a）或一条 IPTV 源，'
  + '再从里面挑出要下发的频道；终端按这里的分组与顺序展示。'
  + '到「套餐管理 → IPTV」勾选套餐即完成下发。'
  + '选套餐时直接展开该套餐已有的频道；选订阅源时按地址抓取。源的文件名可用「改名」覆盖。</p>';

/** 可用时返回套餐数组；null 表示服务端不支持资源库。 */
function planPackages() {
  if (state.libraryState !== 'ready' || !state.library) return null;
  return arr(state.library.iptv.packages);
}

function planPackageById(id) {
  return arr(planPackages()).find((pkg) => pkg && pkg.id === id) || null;
}

/** 当前编辑的套餐：选中的那个，否则第一个。 */
function planCurrentPackage() {
  const list = planPackages();
  if (!list || !list.length) return null;
  return planPackageById(state.planPkgId) || list[0];
}

/**
 * 套餐真正要下发的频道：有分组就按分组顺序展开，并把分组名写进 channel.group。
 * 与云端 contract.js 的 packageChannels 同一套规则，编辑器这里的预览才不会
 * 和终端拿到的内容不一致。
 */
function packageChannelList(pkg) {
  const groups = arr(pkg && pkg.groups);
  if (!groups.length) return arr(pkg && pkg.channels);
  const out = [];
  for (const group of groups) {
    for (const channel of arr(group.channels)) {
      out.push(Object.assign({}, channel, { group: group.name || channel.group || '' }));
    }
  }
  return out;
}

function packageGroupStats(pkg) {
  const groups = arr(pkg && pkg.groups);
  return {
    groups: groups.length,
    channels: packageChannelList(pkg).length,
  };
}

function planSourceOptions(selectedRef) {
  const sources = arr(state.library && state.library.iptv && state.library.iptv.sources);
  const packages = planPackages() || [];
  // 老套餐（扁平套餐拆分/早期下发）的 sourceId 存的是 URL 而不是 s_xxx id。
  // option 的 value 一律是引用值，直接拿 URL 比较会导致没有一项 selected，
  // 浏览器回落到第一个源（常是 iptv4.m3u），看起来就像"改名没生效"。先归一化。
  const selected = resolveSourceRef(selectedRef);
  const selectedValue = selected ? selected.id : String(selectedRef == null ? '' : selectedRef);
  let html = '<option value="">— 不绑定来源 —</option>';
  if (packages.length) {
    html += '<optgroup label="频道套餐（按名字挑频道）">'
      + packages.map((pkg) => {
        const value = REF_PACKAGE_PREFIX + pkg.id;
        return '<option value="' + esc(value) + '"' + (value === selectedValue ? ' selected' : '')
          + ' title="从套餐「' + esc(pkg.name || '') + '」的频道里挑">'
          + esc(String(pkg.name || '').trim() || '未命名套餐') + '</option>';
      }).join('') + '</optgroup>';
  }
  if (sources.length) {
    html += '<optgroup label="IPTV 源（按订阅地址抓频道）">'
      + sources.map((src) =>
        '<option value="' + esc(src.id) + '"' + (src.id === selectedValue ? ' selected' : '')
        + ' title="' + esc(src.url || '') + '">' + esc(sourceDisplayName(src)) + '</option>').join('')
      + '</optgroup>';
  }
  return html;
}

/** 一个分组一行：序号 / 名称 / 来源 / 频道数 / 操作。 */
function planGroupRowHtml(pkg, group, index) {
  const ref = resolveSourceRef(group.sourceId);
  const count = arr(group.channels).length;
  const idAttr = ' data-plan="' + esc(pkg.id) + '" data-id="' + esc(group.id) + '"';
  const renameButton = (ref && ref.kind === 'source')
    ? '<button class="tiny" data-lib="rename-source" data-id="' + esc(ref.originId)
      + '" title="给这条源起个能认出来的名字（所有引用它的分组同步）">改名</button>'
    : '';
  return '<div class="plan-group">'
    + '<span class="plan-group-index">' + (index + 1) + '</span>'
    + '<input class="lib-input plan-group-name" data-lib-input="group-name"' + idAttr
    + ' value="' + esc(group.name || '') + '" placeholder="分组名，如 央视 / 卫视 / 地方台">'
    + '<select class="lib-input plan-group-source" data-lib-input="group-source"' + idAttr + '>'
    + planSourceOptions(group.sourceId) + '</select>'
    + renameButton
    + '<span class="meta plan-group-count">' + count + ' 个频道</span>'
    + '<span class="lib-row-ops">'
    + '<button class="tiny primary" data-lib="pick-channels"' + idAttr + '>选择频道</button>'
    + '<button class="tiny" data-lib="group-up"' + idAttr + ' title="上移">↑</button>'
    + '<button class="tiny" data-lib="group-down"' + idAttr + ' title="下移">↓</button>'
    + '<button class="tiny danger" data-lib="delete-group"' + idAttr + '>删除</button>'
    + '</span></div>'
    + (ref ? '' : '<p class="meta plan-warn">这个分组还没绑定来源：先选套餐或订阅源，再点「选择频道」。</p>');
}

function renderIptvPlans() {
  if (state.libraryState === 'unsupported') return PLAN_HEAD + libraryUnsupportedHtml();
  if (!state.library) {
    return PLAN_HEAD + libraryLoadFailedHtml()
      + '<p class="muted">资源库尚未加载。登录后会自动加载，也可以点下面的按钮单独加载。</p>'
      + '<div class="toolbar"><button class="ghost" data-lib="reload-library">加载资源库</button></div>';
  }
  const packages = planPackages() || [];
  const sources = arr(state.library.iptv.sources);
  const current = planCurrentPackage();

  const pkgRows = packages.map((pkg) => {
    const stats = packageGroupStats(pkg);
    const active = current && current.id === pkg.id;
    return '<div class="lib-row' + (active ? ' plan-row-active' : '') + '">'
      + '<button class="tiny' + (active ? ' primary' : '') + '" data-lib="select-plan" data-id="'
      + esc(pkg.id) + '">' + (active ? '编辑中' : '编辑') + '</button>'
      + '<strong>' + esc(pkg.name || pkg.id) + '</strong>'
      + '<span class="meta">' + stats.groups + ' 个分组 · ' + stats.channels + ' 个频道</span>'
      + '<span class="lib-row-ops">'
      + '<button class="tiny" data-lib="preview-plan" data-id="' + esc(pkg.id) + '">预览</button>'
      + '<button class="tiny danger" data-lib="delete-package" data-id="' + esc(pkg.id) + '">删除</button>'
      + '</span></div>';
  }).join('');

  let editor = '';
  if (current) {
    const groups = arr(current.groups);
    const stats = packageGroupStats(current);
    const legacy = !groups.length && arr(current.channels).length > 0;
    const groupRows = groups.map((group, index) => planGroupRowHtml(current, group, index)).join('');
    const preview = groups.length
      ? '<div class="plan-preview">' + groups.map((group) =>
        '<div class="plan-preview-group"><strong>' + esc(group.name || '未命名分组') + '</strong>'
        + '<span class="meta">' + arr(group.channels).length + ' 个频道</span>'
        + '<div class="plan-preview-chips">'
        + (arr(group.channels).slice(0, 12).map((channel) =>
          '<span class="chip">' + esc(channel.name) + '</span>').join('')
          || '<span class="muted">还没有频道</span>')
        + (arr(group.channels).length > 12
          ? '<span class="meta">…等 ' + arr(group.channels).length + ' 个</span>' : '')
        + '</div></div>').join('') + '</div>'
      : '';

    editor = '<h3>分组（' + stats.groups + '）· 共 ' + stats.channels + ' 个频道</h3>'
      + '<div class="toolbar">'
      + '<label class="plan-name-field">套餐名称'
      + '<input class="lib-input" data-lib-input="plan-name" data-id="' + esc(current.id)
      + '" value="' + esc(current.name || '') + '"></label>'
      + '<button class="primary" data-lib="add-group" data-plan="' + esc(current.id) + '">新增分组</button>'
      + '<button class="ghost" data-lib="preview-plan" data-id="' + esc(current.id)
      + '">预览终端效果</button>'
      + (legacy
        ? '<button class="ghost" data-lib="split-plan" data-plan="' + esc(current.id)
          + '">把旧频道按分组拆成两级</button>'
        : '')
      + '</div>'
      + (legacy
        ? '<p class="hint">这个套餐还是旧的一层结构（只有频道，没有分组）：'
          + '点「按分组拆成两级」会按频道自带的分组名自动切成多个分组，再逐个绑定来源即可。</p>'
        : '')
      + (groups.length
        ? '<div class="plan-groups">' + groupRows + '</div>'
        : '<p class="muted">还没有分组。点「新增分组」，给它起个名字（如 央视 / 卫视）并选择来源。</p>')
      + (groups.length
        ? '<h3>分组概览</h3>'
          + '<p class="meta">这里只列每组前 12 个频道；要看完整顺序与全部频道，'
          + '点上面的「预览终端效果」。</p>' + preview
        : '');
  }

  return PLAN_HEAD
    + libraryToolbar(state.library)
    + '<h3>套餐（' + packages.length + '）</h3>'
    + (packages.length ? '<div class="lib-list">' + pkgRows + '</div>' : '<p class="muted">还没有套餐。</p>')
    + '<div class="toolbar">'
    + '<input class="pkg-name" data-lib-input="new-plan-name" placeholder="新套餐名称，例如：家庭版">'
    + '<button class="primary" data-lib="create-plan">新建套餐</button>'
    + '</div>'
    + (sources.length ? '' : '<p class="hint">资源库里还没有 IPTV 源：先到「IPTV 源」导入订阅，再回来建分组。</p>')
    + editor;
}

/* ---------------- 频道选择器（分组下钻） ---------------- */

function planGroupById(pkgId, groupId) {
  const pkg = planPackageById(pkgId);
  const group = arr(pkg && pkg.groups).find((item) => item.id === groupId);
  return group ? { pkg, group } : null;
}

/** 打开某个分组的频道选择器：来源频道先看缓存，没有就云端抓一次。 */
async function openChannelPicker(pkgId, groupId) {
  const hit = planGroupById(pkgId, groupId);
  if (!hit) { message('找不到这个分组，请重新加载资源库。', 'err'); return; }
  state.planPickerPkg = pkgId;
  state.planPickerGroup = groupId;
  state.planPickerError = '';
  const ref = resolveSourceRef(hit.group.sourceId);
  if (!ref) {
    state.planPickerSource = null;
    renderPlanPicker();
    $('planPicker').hidden = false;
    return;
  }
  state.planPickerSource = ref;
  renderPlanPicker();
  $('planPicker').hidden = false;
  // 套餐来源直接展开自己的频道（本地数据），不需要抓订阅地址。
  if (ref.kind === 'package') {
    state.planSourceChannels[ref.id] = {
      busy: false, channels: ref.channels, groups: [], at: Date.now(), error: '',
    };
    renderPlanPicker();
    return;
  }
  if (!planSourceCached(ref.id)) await loadPlanSourceChannels(ref.id);
}

function planSourceCached(sourceId) {
  const cache = state.planSourceChannels[sourceId];
  return !!(cache && cache.channels && cache.channels.length);
}

async function loadPlanSourceChannels(sourceId) {
  const ref = resolveSourceRef(sourceId);
  if (!ref) return;
  // 套餐来源的频道来自资源库本身，切来源时由 openChannelPicker/switchPickerSource 注入。
  if (ref.kind === 'package') {
    state.planSourceChannels[sourceId] = {
      busy: false, channels: ref.channels, groups: [], at: Date.now(), error: '',
    };
    renderPlanPicker();
    return;
  }
  const src = findLibrarySource(sourceId);
  if (!src) return;
  state.planSourceChannels[sourceId] = { busy: true, channels: [], at: 0, error: '' };
  renderPlanPicker();
  try {
    const text = await fetchRemoteText(src.url);
    const parsed = parsePlaylist(text);
    state.planSourceChannels[sourceId] = {
      busy: false,
      channels: parsed.channels,
      groups: parsed.groups || [],
      at: Date.now(),
      error: parsed.channels.length ? '' : '这个地址没有解析出频道',
    };
    // 顺手把源上的频道数刷新成最新一次解析结果。
    if (src.channelCount !== parsed.channels.length) {
      src.channelCount = parsed.channels.length;
      markLibraryDirty();
    }
  } catch (error) {
    state.planSourceChannels[sourceId] = {
      busy: false, channels: [], at: 0, error: error.message || String(error),
    };
  }
  renderPlanPicker();
}

/** 频道 URL 归一化：勾选状态与「是否属于当前源」都按它比对。 */
function channelKey(channel) {
  return String((channel && channel.url) || '').trim().toLowerCase();
}

/**
 * 选择器里的「来源」下拉：允许在这里直接换源，不必回分组行再点一次。
 * 换源不会丢掉已经选好的频道——它们变成「其他来源」，确定时按原顺序保留，
 * 这就是「跨源挑频道」：一个分组里可以同时有多个源的频道。
 */
function pickerSourceSelect(currentRef) {
  // 与 planSourceOptions 共用下拉：套餐 + 订阅源，选中值先归一化。
  const packages = planPackages() || [];
  const sources = arr(state.library && state.library.iptv && state.library.iptv.sources);
  if (!packages.length && !sources.length) return '';
  const current = resolveSourceRef(currentRef);
  const currentValue = current ? current.id : String(currentRef == null ? '' : currentRef);
  let options = '<option value="">— 不绑定来源 —</option>';
  if (packages.length) {
    options += '<optgroup label="频道套餐">'
      + packages.map((pkg) => {
        const value = REF_PACKAGE_PREFIX + pkg.id;
        return '<option value="' + esc(value) + '"' + (value === currentValue ? ' selected' : '') + '>'
          + esc(String(pkg.name || '').trim() || '未命名套餐') + '</option>';
      }).join('') + '</optgroup>';
  }
  if (sources.length) {
    options += '<optgroup label="IPTV 源">'
      + sources.map((src) =>
        '<option value="' + esc(src.id) + '"' + (src.id === currentValue ? ' selected' : '')
        + ' title="' + esc(src.url || '') + '">' + esc(sourceDisplayName(src)) + '</option>').join('')
      + '</optgroup>';
  }
  return '<label class="picker-source">来源<select data-picker-source>' + options + '</select></label>';
}

function pickerSectionHtml(name, list, picked, extraClass) {
  const rows = list.map((channel) => {
    const url = String(channel.url || '');
    return '<label class="picker-row" data-picker-row>'
      + '<input type="checkbox" value="' + esc(url) + '" data-name="' + esc(channel.name)
      + '" data-logo="' + esc(channel.logo || '') + '"'
      + (picked.has(channelKey(channel)) ? ' checked' : '') + '>'
      + '<span class="picker-name">' + esc(channel.name) + '</span>'
      + '</label>';
  }).join('');
  return '<div class="picker-section' + (extraClass ? ' ' + extraClass : '')
    + '" data-picker-section>'
    + '<div class="picker-section-head"><strong>' + esc(name) + '</strong>'
    + '<span class="meta picker-section-count"></span>'
    + '<span class="picker-section-ops">'
    + '<button class="tiny" data-picker="group-all">全选</button>'
    + '<button class="tiny" data-picker="group-none">取消全选</button>'
    + '</span></div>'
    + rows
    + '</div>';
}

function renderPlanPicker() {
  const host = $('planPickerCard');
  if (!host) return;
  const hit = planGroupById(state.planPickerPkg, state.planPickerGroup);
  if (!hit) { host.innerHTML = ''; return; }
  const { group } = hit;
  const ref = state.planPickerSource;
  const srcName = ref ? (ref.kind === 'package' ? '套餐：' : '源：') + esc(ref.name) : '';
  const head = '<div class="picker-head"><div><h2>' + esc(group.name || '未命名分组') + '</h2>'
    + '<p class="meta">' + (ref ? '来源：' + srcName : '这个分组还没有绑定来源')
    + '；换来源不会丢掉已选频道，可跨来源拼一个分组。</p>'
    + pickerSourceSelect(ref ? ref.id : '') + '</div>'
    + '<button class="ghost" data-picker="close">关闭</button></div>';

  if (!ref) {
    host.innerHTML = head + '<p class="muted">先在分组行里选套餐或订阅源，再回来挑频道。</p>';
    return;
  }

  const cache = state.planSourceChannels[ref.id] || { busy: true, channels: [] };
  if (cache.busy) {
    host.innerHTML = head + '<p class="muted">正在云端抓取并解析这个来源的频道…</p>';
    return;
  }
  if (cache.error && !cache.channels.length) {
    host.innerHTML = head + '<div class="lib-notice">抓取失败：' + esc(cache.error) + '</div>'
      + '<div class="toolbar"><button class="primary" data-picker="retry">重试</button></div>';
    return;
  }

  const picked = new Set(arr(group.channels).map(channelKey));
  const cachedUrls = new Set(cache.channels.map(channelKey));
  // 已经选进来、但不属于当前来源的频道：单独一组展示（默认勾选），
  // 取消勾选即从分组里移除。没有它们，换来源一次就等于把跨源结果清空。
  const others = arr(group.channels).filter((channel) => !cachedUrls.has(channelKey(channel)));

  const byGroup = new Map();
  for (const channel of cache.channels) {
    const key = channel.group || '未分组';
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(channel);
  }
  const sections = (others.length
    ? pickerSectionHtml('其他来源已选（' + others.length + '）', others, picked, 'picker-section-other')
    : '')
    + [...byGroup.entries()].map(([name, list]) =>
      pickerSectionHtml(name, list, picked, '')).join('');

  host.innerHTML = head
    + '<div class="picker-tools">'
    + '<input class="picker-filter" data-picker-filter placeholder="搜索频道名 / 分组">'
    + '<button class="tiny" data-picker="select-all">全选</button>'
    + '<button class="tiny" data-picker="select-none">全不选</button>'
    + '<button class="tiny" data-picker="only-picked">只看已选</button>'
    + '<span class="meta" id="pickerCount"></span>'
    + '</div>'
    + '<div class="picker-list">' + (sections || '<p class="muted">这个来源没有解析出频道。</p>') + '</div>'
    + '<div class="picker-foot">'
    + '<span class="meta">每个分组最多 800 个频道；确定后记得点「保存资源库」。</span>'
    + '<button class="primary" data-picker="apply">确定</button>'
    + '</div>';
  syncPickerCount();
}

/** 计数字样随勾选变化，不必重绘整个列表（重绘会丢掉键盘焦点）。 */
function syncPickerCount() {
  const boxes = document.querySelectorAll('#planPicker .picker-row input[type=checkbox]');
  let checked = 0;
  boxes.forEach((box) => { if (box.checked) checked += 1; });
  const label = $('pickerCount');
  if (label) label.textContent = '已选 ' + checked + ' / 共 ' + boxes.length;
  // 每个分组头也显示「已选 x / y」，否则勾到一半根本不知道哪组漏了。
  document.querySelectorAll('#planPicker [data-picker-section]').forEach((section) => {
    const rows = [...section.querySelectorAll('input[type=checkbox]')];
    const on = rows.filter((box) => box.checked).length;
    const out = section.querySelector('.picker-section-count');
    if (out) out.textContent = '已选 ' + on + ' / ' + rows.length;
  });
}

function filterPlanPicker(keyword) {
  const needle = String(keyword || '').trim().toLowerCase();
  document.querySelectorAll('#planPicker [data-picker-section]').forEach((section) => {
    let visible = 0;
    section.querySelectorAll('[data-picker-row]').forEach((row) => {
      const text = row.textContent.toLowerCase();
      const show = !needle || text.includes(needle);
      row.hidden = !show;
      if (show) visible += 1;
    });
    section.hidden = visible === 0;
  });
}

/** 「只看已选」：勾选变化时即时生效，用来核对跨源拼出来的结果。 */
function applyPickerOnlyPicked() {
  if (!state.planPickerOnlyPicked) {
    const input = document.querySelector('#planPicker [data-picker-filter]');
    filterPlanPicker(input ? input.value : '');
    return;
  }
  document.querySelectorAll('#planPicker [data-picker-section]').forEach((section) => {
    let visible = 0;
    section.querySelectorAll('[data-picker-row]').forEach((row) => {
      const box = row.querySelector('input[type=checkbox]');
      const show = !!(box && box.checked);
      row.hidden = !show;
      if (show) visible += 1;
    });
    section.hidden = visible === 0;
  });
}

function setPickerSection(kind, scope) {
  const root = scope || $('planPicker');
  const boxes = root.querySelectorAll('.picker-row input[type=checkbox]');
  boxes.forEach((box) => { box.checked = kind === 'all'; });
  syncPickerCount();
  applyPickerOnlyPicked();
}

function closePlanPicker() {
  const mask = $('planPicker');
  if (mask) mask.hidden = true;
  state.planPickerPkg = '';
  state.planPickerGroup = '';
  state.planPickerOnlyPicked = false;
  renderPlanPicker();
}

/** 在选择器里换来源：直接改绑分组，已选频道保留为「其他来源」。 */
function switchPickerSource(sourceRef) {
  const hit = planGroupById(state.planPickerPkg, state.planPickerGroup);
  if (!hit) return;
  const ref = resolveSourceRef(sourceRef);
  if (!ref) return;
  hit.group.sourceId = sourceRef;
  syncPlanPackageSources(hit.pkg);
  markLibraryDirty();
  state.planPickerSource = ref;
  if (ref.kind === 'package') {
    state.planSourceChannels[sourceRef] = {
      busy: false, channels: ref.channels, groups: [], at: Date.now(), error: '',
    };
    renderPlanPicker();
    return;
  }
  renderPlanPicker();
  if (!planSourceCached(sourceRef)) loadPlanSourceChannels(sourceRef);
}

function onPlanPickerAction(button) {
  const kind = button.dataset.picker;
  if (kind === 'close') { closePlanPicker(); return; }
  if (kind === 'retry') {
    if (state.planPickerSource) loadPlanSourceChannels(state.planPickerSource.id);
    return;
  }
  if (kind === 'select-all') { setPickerSection('all'); return; }
  if (kind === 'select-none') { setPickerSection('none'); return; }
  if (kind === 'group-all' || kind === 'group-none') {
    const section = button.closest('[data-picker-section]');
    setPickerSection(kind === 'group-all' ? 'all' : 'none', section);
    return;
  }
  if (kind === 'only-picked') {
    state.planPickerOnlyPicked = !state.planPickerOnlyPicked;
    button.classList.toggle('primary', state.planPickerOnlyPicked);
    applyPickerOnlyPicked();
    return;
  }
  if (kind === 'apply') applyChannelPicker();
}

/**
 * 把勾选结果写回分组。
 *
 * DOM 顺序 = 「其他来源已选（按原顺序）」+「当前源（按源里顺序）」，
 * 正好等于要下发的频道顺序；大于 800 条截断（与服务端单组上限一致）。
 */
function applyChannelPicker() {
  const hit = planGroupById(state.planPickerPkg, state.planPickerGroup);
  if (!hit) { closePlanPicker(); return; }
  const { group } = hit;
  let channels = [];
  document.querySelectorAll('#planPicker .picker-row input[type=checkbox]').forEach((box) => {
    if (!box.checked) return;
    channels.push({
      name: box.dataset.name || '',
      url: box.value,
      group: group.name || '',
      logo: box.dataset.logo || '',
    });
  });
  if (channels.length > 800) {
    channels = channels.slice(0, 800);
    message('单个分组最多 800 个频道，超出的已被截断。', 'err');
  }
  group.channels = channels;
  markLibraryDirty();
  closePlanPicker();
  render();
  message('「' + (group.name || '分组') + '」已选 ' + channels.length
    + ' 个频道，记得点「保存资源库」。', 'ok');
}

/* ---------------- 套餐预览（按终端排列展开） ---------------- */

/**
 * 终端（APK）拿到的频道表 = 分组顺序 → 分组内频道顺序，分组名会写进
 * 每个频道的 group 字段，客户端再按 genre 解析成频道列表。
 * 所以预览就是「照下发顺序把所有频道平铺出来」，不做任何排序/去重，
 * 用户在这里看到的第 1 个频道，就是电视上分组里第一个。
 */
function planPreviewChannels(pkg) {
  const groups = arr(pkg && pkg.groups);
  if (groups.length) {
    return groups.map((group) => ({
      name: group.name || '未命名分组',
      channels: arr(group.channels),
    }));
  }
  // 旧的一层结构：没有分组，直接按频道自带 group 顺序展示
  return [{ name: '（未分组 · 旧结构）', channels: arr(pkg && pkg.channels) }];
}

function openPlanPreview(pkgId) {
  const pkg = planPackageById(pkgId);
  if (!pkg) { message('找不到这个套餐，请重新加载资源库。', 'err'); return; }
  state.planPreviewPkg = pkg.id;
  renderPlanPreview();
  const mask = $('planPreview');
  if (mask) mask.hidden = false;
}

function closePlanPreview() {
  const mask = $('planPreview');
  if (mask) mask.hidden = true;
  state.planPreviewPkg = '';
}

function renderPlanPreview() {
  const host = $('planPreviewCard');
  if (!host) return;
  const pkg = planPackageById(state.planPreviewPkg);
  if (!pkg) { host.innerHTML = ''; return; }
  const blocks = planPreviewChannels(pkg);
  const total = blocks.reduce((sum, block) => sum + block.channels.length, 0);

  const nav = blocks.map((block, index) =>
    '<button class="preview-nav-item" data-preview="goto" data-index="' + index + '">'
    + (index + 1) + '. ' + esc(block.name)
    + '<span class="meta">' + block.channels.length + '</span></button>').join('');

  let seq = 0;
  const body = blocks.map((block, index) => {
    const rows = block.channels.map((channel) => {
      seq += 1;
      return '<div class="preview-channel"><span class="preview-num">' + seq + '</span>'
        + '<span class="preview-name">' + esc(channel.name || '未命名') + '</span>'
        + '</div>';
    }).join('');
    return '<section class="preview-block" data-preview-block="' + index + '">'
      + '<header><span class="preview-block-index">' + (index + 1) + '</span>'
      + '<strong>' + esc(block.name) + '</strong>'
      + '<span class="meta">' + block.channels.length + ' 个频道</span></header>'
      + (rows
        ? '<div class="preview-grid">' + rows + '</div>'
        : '<p class="muted">这个分组还没有频道。</p>')
      + '</section>';
  }).join('');

  host.innerHTML = '<div class="preview-head"><div>'
    + '<h2>预览 · ' + esc(pkg.name || pkg.id) + '</h2>'
    + '<p class="meta">按终端排列展开：' + blocks.length + ' 个分组 · ' + total + ' 个频道。'
    + '序号就是电视上分组内的先后顺序。</p></div>'
    + '<button class="ghost" data-preview="close">关闭</button></div>'
    + '<div class="preview-body">'
    + '<nav class="preview-nav">' + (nav || '<span class="muted">还没有分组</span>') + '</nav>'
    + '<div class="preview-main" id="planPreviewMain">'
    + (body || '<p class="muted">这个套餐还没有频道，先在编辑区挑几个。</p>')
    + '</div></div>'
    + '<div class="preview-foot"><span class="meta">'
    + (total ? '共 ' + total + ' 个频道会下发到终端。' : '当前没有可下发的频道。')
    + '</span><button class="primary" data-preview="close">关闭</button></div>';
}

/* ---------------- TVBox 源页（库层） ---------------- */

const VOD_HEAD = '<h2>TVBox 源 · 站点库</h2>'
  + '<p class="hint">资源库与终端无关：先添加 TVBox 配置源（可自己起名，区分不同订阅），'
  + '站点随源一起入库。点源列表里的「<b>查看站点</b>」展开该源下的站点、设默认站点；'
  + '再到「套餐管理 → TVBox 站点下发」给套餐 / 终端勾选整源或单个站点。</p>';

/** 有效性检测状态；unchecked 是老数据的默认值，不把它误报成失效。 */
function vodHealthBadge(item) {
  const status = String((item && item.health) || 'unchecked');
  if (status === 'ok') return '<span class="badge ok" title="最近检测可用">有效</span>';
  if (status === 'down') {
    return '<span class="badge warn" title="连续 '
      + esc(String((item && item.failCount) || 0)) + ' 次检测失败">失效</span>';
  }
  return '<span class="badge off" title="还没有跑过有效性检测">未检测</span>';
}

function renderVodLibrary() {
  if (state.libraryState === 'unsupported') return VOD_HEAD + libraryUnsupportedHtml();
  if (!state.library) {
    return VOD_HEAD + libraryLoadFailedHtml()
      + '<p class="muted">资源库尚未加载。请先点击右上角「连接并加载」，或单独加载资源库。</p>'
      + '<div class="toolbar"><button class="ghost" data-lib="reload-library">加载资源库</button></div>';
  }
  const doc = state.library;
  const sources = arr(doc.vod.sources);
  const sites = arr(doc.vod.sites);
  // 库级默认站点：所有终端共用，套餐/终端没单独指定时用它。
  const defaultSiteId = String((doc.vod && doc.vod.defaultSiteId) || '');
  const spiderCountOf = (sourceId) =>
    sites.filter((site) => site.sourceId === sourceId
      && String(site.api || '').startsWith('csp_')).length;
  const sourceRows = sources.map((src) => {
    const needJar = spiderCountOf(src.id);
    const own = sites.filter((site) => site.sourceId === src.id);
    const open = state.vodOpenSource === src.id;
    return '<tr>'
      + '<td><input class="lib-input" data-lib-input="vod-source-name" data-id="' + esc(src.id)
      + '" value="' + esc(src.name || '') + '" title="改个名字，用来区分不同的订阅源">'
      + (needJar && !src.jar
        ? '<br><span class="badge off">缺 jar</span>'
        : '')
      + (String(src.note || '').startsWith('AUTO:')
        ? '<br><span class="badge off">自动采集</span>' : '')
      + (String(src.note || '').startsWith('AUTO:抓取失败')
        ? '<br><span class="meta" title="' + esc(src.note || '')
          + '">' + esc(String(src.note || '').slice(5, 45)) + '</span>' : '') + '</td>'
      + '<td><code title="' + esc(src.url || '') + '">' + esc(src.url || '—') + '</code></td>'
      + '<td><select class="lib-input" data-lib-input="vod-source-mode" data-id="' + esc(src.id) + '">'
      + '<option value="parsed"' + (src.mode === 'url' ? '' : ' selected')
      + '>云端解析（默认）</option>'
      + '<option value="url"' + (src.mode === 'url' ? ' selected' : '')
      + '>终端直连</option></select>'
      + '<br><span class="meta">' + (src.mode === 'url'
        ? '终端自行拉取配置，云端站点作兜底' : '下发已展开的站点列表') + '</span></td>'
      + '<td><input class="lib-input" data-lib-input="vod-source-jar" data-id="' + esc(src.id)
      + '" value="' + esc(src.jar || '') + '" placeholder="spider.jar 地址'
      + (needJar ? '（必填）' : '（可留空）') + '"></td>'
      + '<td>' + own.length + (needJar ? '<br><span class="meta">' + needJar
        + ' 个 csp_</span>' : '')
      + '<br><button class="tiny' + (open ? ' primary' : '') + '" data-lib="toggle-vod-sites"'
      + ' data-id="' + esc(src.id) + '">' + (open ? '收起站点' : '查看站点') + '</button></td>'
      + '<td>' + vodHealthBadge(src) + '</td>'
      + '<td><span class="meta">' + esc(formatWhen(src.addedAt)) + '</span></td>'
      + '<td><button class="tiny danger" data-lib="delete-vod-source" data-id="' + esc(src.id)
      + '">删除</button></td></tr>'
      + (open
        ? '<tr class="lib-expand-row"><td colspan="8">'
          + vodSiteBlock(src, own) + '</td></tr>'
        : '');
  }).join('');

  const defaultSite = sites.find((site) => site.id === defaultSiteId);

  return VOD_HEAD
    + libraryToolbar(doc)
    + '<h3>自动采集与手工补充</h3>'
    + vodCollectBlock(doc)

    + '<h3>添加源</h3>'
    + '<div class="toolbar">'
    + '<input class="pkg-name tvbox-name-input" data-lib-input="tvbox-name"'
    + ' placeholder="源名称（可选，用来区分订阅；留空自动取）"'
    + ' value="' + esc(state.tvboxName) + '">'
    + '<input class="pkg-name tvbox-url-input" data-lib-input="tvbox-url"'
    + ' placeholder="https://example.com/tvbox.json"'
    + ' value="' + esc(state.tvboxUrl) + '">'
    + '<button class="primary" data-lib="add-vod-source">云端抓取并解析</button>'
    + '<button class="ghost" data-lib="add-vod-source-url">不解析，只下发配置 URL</button>'
    + '</div>'
    + '<p class="hint">从配置里取 <code>sites</code>，映射成库站点；'
    + '<code>api</code> 不是 http(s):// 或 csp_ 开头、<code>key</code> 缺失或重复的站点会被跳过并统计。'
    + '同时兼容顶层数组，以及 <code>urls</code> 里指向多份子配置的写法（最多取 5 个子配置）。'
    + '<br><b>源名称</b>留空时依次取配置里的名称、配置文件名；导入多个订阅时可以自己起名区分。'
    + '<br>配置顶层的 <code>spider</code> 会自动记成该源的 <b>spider jar</b>；'
    + '站点的 <code>ext</code> 也会一并保存。'
    + '<b>api 以 csp_ 开头的站点必须有 jar 才能播</b>，缺了会在列表里标红。'
    + '<br>下发模式：<b>云端解析（默认）</b>把站点展开后下发，兼容所有客户端；'
    + '<b>终端直连</b>只把配置 URL 交给终端自行拉取解析（配置更新自动生效，'
    + '可绕开云端代抓的反爬/编码问题），解析失败时自动回退到云端已展开的站点。'
    + '<br><b>云端抓不到 / 解析不了这个配置？</b>直接点「不解析，只下发配置 URL」，'
    + '或抓取失败后在弹窗里选「终端直连」，地址照样入库并下发给终端自己解析；'
    + '这类源没有云端站点，终端也拉不到时才会空，需设备能访问该地址且客户端支持 url 模式。</p>'
    + (state.tvboxSummary ? '<p class="hint">' + esc(state.tvboxSummary) + '</p>' : '')

    + '<h3>源列表（' + sources.length + '）</h3>'
    + '<p class="hint">名称可直接在表格里改；「查看站点」展开该源下的站点，'
    + '在里面改 ext / 备注、设置默认站点。'
    + '「默认站点」是打开影音时自动选中的那个，全库只有一个，对所有终端生效'
    + '（套餐 / 单终端里单独指定的优先）。'
    + (defaultSiteId
      ? '当前默认：<b>' + esc(defaultSite ? (defaultSite.name || defaultSite.key) : defaultSiteId)
        + '</b>；再点一次该行按钮即可取消。'
      : '当前没有设置，终端会按源顺序用第一个站点。')
    + '改完记得点「保存资源库」，终端下次同步即生效。</p>'
    + (sources.length
      ? '<table class="device-table lib-table"><thead><tr><th>名称</th><th>配置 URL</th>'
        + '<th>下发模式</th><th>spider jar</th><th>站点数</th><th>有效性</th><th>添加时间</th><th></th></tr></thead>'
        + '<tbody>' + sourceRows + '</tbody></table>'
      : '<p class="muted">还没有 TVBox 源，先在上面添加。</p>')
    + '<h3>jx 解析接口（' + arr(doc.vod.parses).length + '）</h3>'
    + '<p class="hint">网盘 / 盘搜类站点的播放地址常常要靠这些接口还原。'
    + '随 TVBox 配置自动导入，也可以手工改。格式：<code>[{"name":"解析A","type":1,"url":"https://jx.example.com/?url="}]</code>；'
    + 'type 1 = 网页型，0 = JSON 型。终端会先按 URL 编码拼参数，再按 Base64 重试。'
    + '最多 ' + MAX_VOD_PARSES + ' 条，改完点「保存资源库」。</p>'
    + '<textarea data-lib-input="vod-parses" rows="6" style="width:100%;font-family:monospace"'
    + ' placeholder="[]">' + esc(JSON.stringify(arr(doc.vod.parses), null, 2)) + '</textarea>';
}

/**
 * 源列表里「查看站点」展开出来的站点块：ext / 备注 / 默认站点都在这里改。
 *
 * 站点不再单独成节——同一个 TVBox 配置导入两次（不同订阅）时，站点表按源
 * 分块才看得清「这批站点属于哪个源」，也避免整库几百条站点摊在同一屏。
 */
function vodSiteBlock(src, own) {
  // 线路默认站点：终端「选线路」切到这条线路时落在这里；空 = 该线路第一个站点。
  const srcDefault = String(src.defaultSiteId || '');
  const srcDefaultHit = own.find((site) => site.id === srcDefault);
  const head = '<div class="lib-source-head"><strong>' + esc(src.name || src.id) + '</strong>'
    + '<span class="meta">' + own.length + ' 个站点</span>'
    + (own.length
      ? '<span class="meta">线路默认：'
        + esc(srcDefaultHit ? (srcDefaultHit.name || srcDefaultHit.key) : '（未设，用第一个站点）')
        + '</span>'
      : '')
    + '<code class="lib-site-api">' + esc(src.url || '') + '</code></div>';
  if (!own.length) {
    return head + '<p class="muted">这个源还没有云端站点'
      + (src.mode === 'url' ? '（终端直连模式，由终端自己解析配置）' : '') + '。</p>';
  }
  const rows = own.map((site) => {
    const isDefault = srcDefault === site.id;
    return '<div class="lib-site-row"><code>' + esc(site.key) + '</code>'
      + '<span class="lib-site-name">' + esc(site.name || site.key) + '</span>'
      + vodHealthBadge(site)
      + '<code class="lib-site-api" title="' + esc(site.api || '') + '">' + esc(site.api || '')
      + '</code>'
      + '<input class="lib-input" data-lib-input="site-ext" data-id="' + esc(site.id)
      + '" value="' + esc(site.ext || '') + '" placeholder="ext（多数留空）">'
      + '<input class="lib-input" data-lib-input="site-note" data-id="' + esc(site.id)
      + '" value="' + esc(site.note || '') + '" placeholder="备注">'
      + '<button class="tiny' + (isDefault ? ' primary' : '') + '" data-lib="set-default-site"'
      + ' data-id="' + esc(site.id) + '" title="'
      + (isDefault ? '再点一次取消这条线路的默认站点' : '切到这条线路时默认选中这个站点') + '">'
      + (isDefault ? '默认站点' : '设为默认') + '</button></div>';
  }).join('');
  return head + '<div class="lib-scroll">' + rows + '</div>';
}

/* ---------------- 在线更新版本库 ---------------- */

const UPDATE_ABI_KEYS = ['arm64-v8a', 'armeabi-v7a'];
const UPDATE_ABI_NAMES = { 'arm64-v8a': '64 位（arm64-v8a）', 'armeabi-v7a': '32 位（armeabi-v7a）' };

const UPDATE_HEAD = '<h2>在线更新</h2>'
  + '<p class="meta">这里管理安装包版本——和 IPTV 源、TVBox 源一样属于「资源」。'
  + '到套餐的「在线更新」里选定一条后，绑定该套餐的终端就会认定有新版本，'
  + '直接从对应地址下载安装：不必等云端清单，也不依赖 GitHub。'
  + '两种来源可以按架构混用——<b>上传</b>存在云端（占 Blob 额度，换包后旧包会失效），'
  + '<b>外链</b>填自己的 CDN / 网盘地址。</p>';

function updateItems() {
  if (!state.library) return [];
  if (!Array.isArray(state.library.updates)) state.library.updates = [];
  return state.library.updates;
}

function updateById(id) {
  return updateItems().find((item) => item && item.id === id) || null;
}

/** 与 contract.js / 客户端同一套规则：100000 产品位 + major*10000 + minor*100 + patch。 */
function flattenVersionNum(version) {
  const parts = String(version || '').split('.').map((part) => Number.parseInt(part, 10));
  if (!parts.length || !Number.isFinite(parts[0])) return 0;
  const major = parts[0];
  const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
  const patch = Number.isFinite(parts[2]) ? parts[2] : 0;
  return 100000 + major * 10000 + minor * 100 + patch;
}

/** API 的绝对前缀：state.base 可能为空（同源部署），此时用当前页面 origin。 */
function originBase() {
  const base = String(state.base || '').trim().replace(/\/+$/, '');
  if (!base) return location.origin;
  return /^https?:\/\//i.test(base) ? base : location.origin + (base.startsWith('/') ? base : '/' + base);
}

/** 套餐「在线更新」下拉的选项：来自版本库。 */
function updateVersionOptions() {
  const sections = (state.doc && state.doc.sections) || {};
  const current = String(getPath(sections, 'update.updateId') || '');
  const options = [{ value: '', label: '不指定（按更新源查云端清单）' }];
  for (const item of updateItems()) {
    if (!item || !item.version || item.enabled === false) continue;
    const label = 'v' + item.version
      + (item.name && item.name !== ('v' + item.version) ? ' · ' + item.name : '');
    options.push({ value: item.id, label });
  }
  // 引用的条目已被删掉时，别让下拉静默跳到第一项——那等于悄悄改了套餐。
  if (current && !options.some((option) => option.value === current)) {
    options.push({ value: current, label: '（引用的版本已删除，请重新选择）' });
  }
  return options;
}

/**
 * 把「选中的版本」展开写进 sections.update。
 *
 * 终端只认这一节：版本号决定「有没有新版」，downloads 决定「从哪下」。
 * 展开发生在选中的那一刻（而不是保存时统一展开），是为了让用户在保存前就能
 * 在原始 JSON 里看到实际下发内容，也避免保存路径上再分叉出一套逻辑。
 */
function applyUpdateVersion(id) {
  const sections = state.doc && state.doc.sections;
  if (!sections) return;
  if (!isObj(sections.update)) sections.update = {};
  const update = sections.update;
  const item = id ? updateById(id) : null;
  if (!item) {
    update.updateId = '';
    update.version = '';
    update.versionNum = 0;
    update.versionDesc = '';
    // 不动 downloads：用户可能手填了直链，清掉等于替他删配置。
    return;
  }
  const base = originBase();
  update.updateId = item.id;
  update.version = item.version;
  update.versionNum = Number(item.versionNum) || flattenVersionNum(item.version);
  update.versionDesc = item.desc || '';
  if (!isObj(update.downloads)) update.downloads = { 'arm64-v8a': '', 'armeabi-v7a': '' };
  for (const abi of UPDATE_ABI_KEYS) {
    const file = isObj(item.files) ? item.files[abi] : null;
    const url = isObj(item.urls) ? String(item.urls[abi] || '').trim() : '';
    if (file && file.key) {
      // 上传的包走本服务的下载端点：地址稳定，终端不需要知道 Blob 的存在。
      update.downloads[abi] = base + '/api/update/apk?key=' + encodeURIComponent(file.key);
    } else if (url) {
      update.downloads[abi] = url;
    } else {
      update.downloads[abi] = '';
    }
  }
}

/** 版本库里一条版本在某架构上的来源，表格里展示用。 */
function updateAbiCell(item, abi) {
  const file = isObj(item.files) ? item.files[abi] : null;
  if (file && file.key) {
    const size = Number(file.size) > 0
      ? (Number(file.size) / 1048576).toFixed(1) + ' MB' : '';
    return '<span class="badge ok">云端已存 ' + esc(size) + '</span>'
      + (file.sha256
        ? '<br><span class="meta">sha256 ' + esc(String(file.sha256).slice(0, 12)) + '…</span>'
        : '');
  }
  const url = isObj(item.urls) ? String(item.urls[abi] || '') : '';
  if (!url) return '<span class="badge off">未提供</span>';
  return '<span class="badge">外链</span><br><code title="' + esc(url) + '">'
    + esc(url.length > 40 ? url.slice(0, 40) + '…' : url) + '</code>';
}

function updateFormAbiRow(abi) {
  const form = state.updForm;
  const busy = state.updUploading === abi;
  const file = form.files[abi];
  const state0 = file && file.key
    ? '<span class="badge ok">已上传 ' + esc((Number(file.size) / 1048576).toFixed(1)) + ' MB</span>'
      + ' <button class="tiny ghost" data-lib="clear-update-file" data-abi="' + esc(abi)
      + '">移除</button>'
    : (busy
      ? '<span class="badge warn">上传中…</span>'
      : '<button class="tiny" data-lib="pick-update-apk" data-abi="' + esc(abi)
        + '">选择 APK 上传</button>');
  return '<div class="upd-abi-row">'
    + '<span class="upd-abi-name">' + esc(UPDATE_ABI_NAMES[abi]) + '</span>'
    + '<input class="lib-input" data-upd-url="' + esc(abi) + '" value="'
    + esc(form.urls[abi] || '') + '" placeholder="或填安装包直链 https://…"'
    + (file && file.key ? ' disabled' : '') + '>'
    + '<span class="upd-abi-state">' + state0 + '</span>'
    + '</div>';
}

function renderUpdateLibrary() {
  if (state.libraryState === 'unsupported') return UPDATE_HEAD + libraryUnsupportedHtml();
  if (!state.library) {
    return UPDATE_HEAD + libraryLoadFailedHtml()
      + '<p class="muted">资源库尚未加载。请先点击右上角「连接并加载」，或单独加载资源库。</p>'
      + '<div class="toolbar"><button class="ghost" data-lib="reload-library">加载资源库</button></div>';
  }
  const doc = state.library;
  const items = updateItems();
  const form = state.updForm;

  const rows = items.map((item) => {
    const inUse = bundleItems().filter((bundle) => isObj(bundle.sections)
      && isObj(bundle.sections.update)
      && bundle.sections.update.updateId === item.id).length;
    return '<tr>'
      + '<td><strong>v' + esc(item.version) + '</strong>'
      + (item.prerelease ? '<br><span class="badge warn">预发布</span>' : '')
      + (item.enabled === false ? '<br><span class="badge off">已停用</span>' : '')
      + '</td>'
      + '<td>' + esc(item.name || '—') + '</td>'
      + '<td>' + updateAbiCell(item, 'arm64-v8a') + '</td>'
      + '<td>' + updateAbiCell(item, 'armeabi-v7a') + '</td>'
      + '<td>' + (inUse
        ? '<span class="badge ok">' + inUse + ' 个套餐在用</span>'
        : '<span class="meta">未被引用</span>') + '</td>'
      + '<td><span class="meta">' + esc(formatWhen(item.addedAt)) + '</span></td>'
      + '<td><button class="tiny danger" data-lib="delete-update" data-id="' + esc(item.id)
      + '">删除</button></td></tr>';
  }).join('');

  return UPDATE_HEAD
    + libraryToolbar(doc)
    + '<div class="df-grid">'
    + '<div class="df-block"><h3>版本信息</h3>'
    + '<label class="df-field"><span>版本号（终端据此比大小，必须大于它当前版本）</span>'
    + '<input data-upd-input="version" value="' + esc(form.version) + '" placeholder="3.0.43"></label>'
    + '<label class="df-field"><span>名称（可选）</span>'
    + '<input data-upd-input="name" value="' + esc(form.name) + '" placeholder="默认 v3.0.43"></label>'
    + '<label class="df-field"><span>更新说明（可选，终端更新弹窗里显示）</span>'
    + '<textarea rows="3" data-upd-input="desc">' + esc(form.desc) + '</textarea></label>'
    + '</div>'
    + '<div class="df-block"><h3>安装包</h3>'
    + updateFormAbiRow('arm64-v8a')
    + updateFormAbiRow('armeabi-v7a')
    + '<p class="meta">每个架构给一种来源即可：上传就是把文件存到云端（推荐，链接不会失效），'
    + '外链适合把包放在自己的 CDN。上传后点「添加到版本库」，再点上面的「保存资源库」。</p>'
    + '<div class="toolbar"><button class="primary" data-lib="add-update">添加到版本库</button></div>'
    + '</div></div>'
    + '<h3 style="margin-top:22px">版本库（' + items.length + '）</h3>'
    + (items.length
      ? '<table class="device-table lib-table"><thead><tr>'
        + '<th>版本</th><th>名称</th><th>arm64-v8a</th><th>armeabi-v7a</th>'
        + '<th>套餐引用</th><th>添加时间</th><th></th></tr></thead><tbody>'
        + rows + '</tbody></table>'
      : '<p class="muted">还没有在线更新版本。填好版本号与安装包后点「添加到版本库」。</p>');
}

/**
 * 上传一个 APK：签名 → 浏览器直传 Blob → 服务端校验。
 *
 * 直传的原因很实在：安装包 25 MB 上下，塞进函数请求体还要再套 base64（膨胀 33%），
 * 边缘函数的请求体上限兜不住；预签名 PUT 让字节直接从浏览器进对象存储。
 */
async function uploadUpdateApk(abi) {
  if (state.updUploading) return;
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.apk,application/vnd.android.package-archive';
  picker.addEventListener('change', async () => {
    const file = picker.files && picker.files[0];
    if (!file) return;
    if (!/\.apk$/i.test(file.name)) {
      message('只支持 .apk 安装包，收到的是 ' + file.name, 'err');
      return;
    }
    state.updUploading = abi;
    render();
    try {
      clearMessage();
      message('正在申请上传地址…');
      const signed = await request('/api/update/apk', {
        method: 'POST',
        write: true,
        body: JSON.stringify({ action: 'sign', abi }),
      });
      message('正在上传 ' + file.name + '（' + (file.size / 1048576).toFixed(1) + ' MB）…');
      const put = await fetch(signed.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/vnd.android.package-archive' },
        body: file,
      });
      if (!put.ok) throw new Error('直传失败：HTTP ' + put.status + '（上传地址可能已过期，重试即可）');
      message('上传完成，正在校验安装包…');
      const done = await request('/api/update/apk', {
        method: 'POST',
        write: true,
        body: JSON.stringify({ action: 'finish', key: signed.key }),
      });
      state.updForm.files[abi] = {
        key: done.key,
        name: file.name,
        size: done.size,
        sha256: done.sha256,
      };
      // 同一架构只留一种来源：上传成功后清掉手填链接，免得两份数据打架。
      state.updForm.urls[abi] = '';
      clearMessage();
      toast('已上传 ' + (done.size / 1048576).toFixed(1) + ' MB，记得「添加到版本库」再保存');
    } catch (error) {
      message('上传失败：' + error.message + hintOf(error), 'err');
    } finally {
      state.updUploading = '';
      render();
    }
  });
  picker.click();
}

function addUpdateEntry() {
  const form = state.updForm;
  const version = String(form.version || '').trim();
  if (!/^\d+(\.\d+){0,3}$/.test(version)) {
    message('版本号要写成 3.0.43 这样的数字点分格式', 'err');
    return;
  }
  if (updateItems().some((item) => item && item.version === version)) {
    message('版本 ' + version + ' 已经在库里了：换个版本号，或先删掉旧的那条', 'err');
    return;
  }
  const urls = {};
  const files = {};
  for (const abi of UPDATE_ABI_KEYS) {
    const url = String((form.urls && form.urls[abi]) || '').trim();
    if (url) {
      if (!/^https?:\/\//i.test(url)) {
        message(UPDATE_ABI_NAMES[abi] + ' 的地址必须以 http:// 或 https:// 开头', 'err');
        return;
      }
      urls[abi] = url;
    }
    const file = form.files && form.files[abi];
    if (file && file.key) files[abi] = Object.assign({}, file);
  }
  if (!UPDATE_ABI_KEYS.some((abi) => urls[abi] || files[abi])) {
    message('至少要给一个架构填链接或上传安装包，否则终端选中它也没东西可下', 'err');
    return;
  }
  updateItems().unshift({
    id: newLibraryId('upd'),
    name: String(form.name || '').trim() || ('v' + version),
    version,
    versionNum: flattenVersionNum(version),
    desc: String(form.desc || '').trim(),
    prerelease: false,
    urls,
    files,
    enabled: true,
    addedAt: nowIso(),
  });
  state.updForm = {
    version: '', name: '', desc: '',
    urls: { 'arm64-v8a': '', 'armeabi-v7a': '' },
    files: { 'arm64-v8a': null, 'armeabi-v7a': null },
  };
  markLibraryDirty();
  render();
  toast('已加入版本库，记得点「保存资源库」');
}

function deleteUpdateEntry(id) {
  const item = updateById(id);
  if (!item) return;
  const used = bundleItems().filter((bundle) => isObj(bundle.sections)
    && isObj(bundle.sections.update) && bundle.sections.update.updateId === id).length;
  if (used) {
    message('v' + item.version + ' 还有 ' + used + ' 个套餐在用，先到套餐里换掉再删。', 'err');
    return;
  }
  state.library.updates = updateItems().filter((entry) => entry && entry.id !== id);
  markLibraryDirty();
  render();
  toast('已从版本库移除；上传的安装包对象会在下次保存后不再被引用');
}

function agoText(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return Math.max(0, Math.floor(seconds)) + ' 秒前';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' 分钟前';
  if (seconds < 86400) return Math.floor(seconds / 3600) + ' 小时前';
  return Math.floor(seconds / 86400) + ' 天前';
}

function agoFromIso(value) {
  if (!value) return '—';
  const ts = Date.parse(value);
  return Number.isFinite(ts) ? agoText((Date.now() - ts) / 1000) : '—';
}

function deviceById(id) {
  return state.devices.find((item) => item.id === id);
}

/**
 * 顶部常驻状态条：只显示终端在线 / 离线。
 * 与「配置对象」选了谁、配置文档有没有加载完全解耦——打开编辑器就能看到。
 */
function renderDeviceStatus() {
  const node = $('deviceStatus');
  if (!node) return;
  if (state.deviceStatusError) {
    node.innerHTML = '<span class="badge off">终端状态：' + esc(state.deviceStatusError) + '</span>';
    return;
  }
  const visible = arr(state.devices).filter((d) => !d.hidden);
  if (!visible.length) {
    node.innerHTML = '<span class="badge off">终端：暂无上线记录</span>';
    return;
  }
  const online = visible.filter((d) => d.online).length;
  const chips = visible.slice(0, 6).map((d) =>
    '<span class="dev-chip ' + (d.online ? 'on' : 'off') + '">'
    + esc(String(d.alias || d.id || '').slice(0, 12)) + ' · '
    + (d.online ? '在线' : '离线') + '</span>').join('');
  node.innerHTML = '<span class="badge ok">在线 ' + online + '</span>'
    + '<span class="badge off">离线 ' + (visible.length - online) + '</span>'
    + chips
    + (visible.length > 6 ? '<span class="meta">共 ' + visible.length + ' 台</span>' : '');
}

/**
 * 独立拉取终端注册表：不需要先点「连接并加载」，也不需要选中某台设备。
 * /api/devices 只认读令牌、不带 deviceId，所以配置文档加载失败也不会影响它。
 */
async function loadDeviceStatus() {
  if (!state.base) state.base = window.location.origin;
  // 未登录不发请求：登录前每次轮询都会 401，日志和状态条都会被无意义的红字占满。
  if (!state.token) return;
  try {
    const data = await request('/api/devices');
    state.devices = arr(data && data.devices);
    state.blocked = arr(data && data.blocked);
    state.onlineWindow = (data && data.onlineWindowMinutes) || 30;
    state.deviceStatusError = '';
    renderDeviceSelect();
    renderDeviceStatus();
    if (state.activeTab === 'devices') renderPanel();
  } catch (error) {
    state.deviceStatusError = error && error.status === 401
      ? '未授权（检查读令牌）' : '读取失败';
    renderDeviceStatus();
  }
}

/* ---------------- 套餐管理 ---------------- */

function bundleItems() { return arr(state.bundles && state.bundles.items); }

function bundleById(id) { return bundleItems().find((item) => item && item.id === id) || null; }

/**
 * 读套餐库。服务端未升级（404）时降级为「不支持」，页面给出升级提示，
 * 其余功能（资源库、终端）照常可用，不会白屏。
 */
async function loadBundles() {
  if (!state.base) return;
  state.bundleState = 'loading';
  try {
    const data = await request('/api/bundles');
    state.bundles = data;
    state.bundleRevision = Number(data && data.revision) || 0;
    state.bundleState = 'ready';
    state.bundleError = '';
  } catch (error) {
    if (error.status === 404) {
      state.bundleState = 'unsupported';
      state.bundleError = '当前云端还没有 /api/bundles 接口，请先部署最新 Edge Functions。';
    } else if (error.status === 401) {
      state.bundleState = 'error';
      state.bundleError = '读令牌无效（套餐库只认 CONFIG_READ_TOKEN）。';
    } else {
      state.bundleState = 'error';
      state.bundleError = error.message || '读取套餐库失败';
    }
  }
}

/** 当前套餐绑定了几台设备（服务端 GET 时顺带算好）。 */
function bundleUsage(id) {
  const usage = (state.bundles && state.bundles.usage) || {};
  return Number(usage[id]) || 0;
}

/** 进入套餐编辑：把 state.doc 指向这份套餐，下面的表单全部复用。 */
function openBundle(id) {
  const bundle = bundleById(id);
  if (!bundle) return;
  if (state.dirty && !window.confirm('当前有未保存的改动，切到套餐会丢弃，继续？')) return;
  state.bundleId = id;
  state.editing = 'bundle';
  state.doc = {
    schemaVersion: 1,
    revision: state.bundleRevision,
    updatedAt: bundle.updatedAt || '',
    sections: clone(bundle.sections),
  };
  state.original = clone(state.doc);
  state.revision = state.bundleRevision;
  state.dirty = false;
  state.extraMode = null;
  render();
}

/** 退出套餐编辑，回到套餐列表。 */
function closeBundle() {
  if (state.dirty && !window.confirm('套餐有未保存的改动，确定放弃？')) return;
  state.bundleId = '';
  state.doc = null;
  state.original = null;
  state.dirty = false;
  state.extraMode = null;
  render();
}

/** 新建套餐：以当前全局模板为底稿，避免从空白开始配置。 */
function createBundle() {
  const name = window.prompt('新套餐名称（例如：客厅电视 / 老家盒子）', '新套餐');
  if (name === null) return;
  // 以当前「全局模板」为底稿：用户已经配好的导航/弹窗/源选择不用重来。
  // 必须走 sectionsForSave() 清洗 —— GET 带 withPackages=1 会把库里的频道和
  // 站点整份展开，直接 clone 会把几百条频道固化进套餐，一份就撑爆文档上限。
  const base = state.doc && state.editing !== 'bundle'
    ? clone(sectionsForSave())
    : clone((bundleItems()[0] && bundleItems()[0].sections) || {});
  const id = 'bd_' + Math.random().toString(16).slice(2, 10).padEnd(8, '0').slice(0, 8);
  const item = {
    id,
    name: String(name).trim().slice(0, 64) || '新套餐',
    remark: '',
    sections: base,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  state.bundles = state.bundles || { schemaVersion: 1, revision: 0, items: [] };
  state.bundles.items = arr(state.bundles.items).concat([item]);
  // 直接进入编辑态，用户填完点保存才真正落库。
  state.bundleId = id;
  state.editing = 'bundle';
  state.doc = { schemaVersion: 1, revision: state.bundleRevision, sections: clone(base) };
  state.original = { schemaVersion: 1, revision: state.bundleRevision, sections: {} };
  state.revision = state.bundleRevision;
  state.dirty = true;
  toast('已创建套餐草稿，填好后点「保存套餐」');
  render();
}

/**
 * 设置 / 取消「默认套餐」。
 *
 * 默认套餐只影响新设备：所有已登记终端保持各自绑定不变。取消后新设备回到
 * 「复制全局模板」的老行为。
 */
async function setDefaultBundle(id, makeDefault) {
  const bundle = bundleById(id);
  if (!bundle) return;
  const next = {
    ...state.bundles,
    defaultBundleId: makeDefault ? id : '',
    items: bundleItems(),
  };
  try {
    const result = await request('/api/bundles', {
      write: true,
      method: 'PUT',
      headers: { 'If-Match': String(state.bundleRevision) },
      body: JSON.stringify({ ...next, expectedRevision: state.bundleRevision }),
    });
    state.bundleRevision = result.revision;
    await loadBundles();
    toast(makeDefault ? '已设为默认：新终端上线自动绑定' : '已取消默认套餐');
    render();
  } catch (error) {
    message('设置失败：' + error.message + hintOf(error), 'err');
  }
}

async function deleteBundle(id) {
  const bundle = bundleById(id);
  if (!bundle) return;
  const used = bundleUsage(id);
  const extra = used ? '\n\n注意：有 ' + used + ' 台终端正在使用它，删除后这些终端会停留在上一次的内容。' : '';
  if (!window.confirm('删除套餐「' + bundle.name + '」？' + extra)) return;
  const next = {
    ...state.bundles,
    items: bundleItems().filter((item) => item.id !== id),
  };
  try {
    const result = await request('/api/bundles', {
      write: true,
      method: 'PUT',
      headers: { 'If-Match': String(state.bundleRevision) },
      body: JSON.stringify({
        ...next,
        defaultBundleId: (state.bundles && state.bundles.defaultBundleId) || '',
        expectedRevision: state.bundleRevision,
      }),
    });
    state.bundleRevision = result.revision;
    await loadBundles();
    if (state.bundleId === id) { state.bundleId = ''; state.doc = null; state.original = null; }
    state.dirty = false;
    toast('已删除套餐');
    render();
  } catch (error) {
    message('删除失败：' + error.message + hintOf(error), 'err');
  }
}

async function saveBundle() {
  const bundle = bundleById(state.bundleId);
  if (!bundle) return;
  clearMessage();
  // 与设备文档同样清洗：套餐里只存「源 id 引用」，不存展开后的几百条频道，
  // 否则一份套餐就能把 900 KB 的文档上限吃掉。
  bundle.sections = sectionsForSave();
  bundle.updatedAt = new Date().toISOString();
  try {
    const result = await request('/api/bundles', {
      write: true,
      method: 'PUT',
      headers: { 'If-Match': String(state.bundleRevision) },
      body: JSON.stringify({
        schemaVersion: 1,
        revision: state.bundleRevision,
        // 默认套餐是库级字段：保存套餐时一起带上，否则会被服务端按空值规范化掉。
        defaultBundleId: (state.bundles && state.bundles.defaultBundleId) || '',
        items: bundleItems(),
        expectedRevision: state.bundleRevision,
      }),
    });
    state.bundleRevision = result.revision;
    await loadBundles();
    // 服务端会重新规范化（可能改 id、补默认值），以返回值刷新编辑中的 doc。
    const fresh = bundleById(state.bundleId) || bundle;
    state.doc = { schemaVersion: 1, revision: state.bundleRevision, sections: clone(fresh.sections) };
    state.original = clone(state.doc);
    state.dirty = false;
    statusText('套餐已保存，套餐库 revision ' + result.revision);
    message('套餐「' + fresh.name + '」已保存，套餐库 revision ' + result.revision + '。'
      + (result.affectedDevices ? '\n有 ' + result.affectedDevices + ' 台终端绑定了套餐，它们下次同步（约 3 分钟内）会自动拿到新配置。' : '')
      + ((result.warnings && result.warnings.length) ? '\n服务端兜底提示：\n' + result.warnings.join('\n') : ''), 'ok');
    render();
  } catch (error) {
    if (error.status === 409) {
      message('套餐库已被其他页面修改（当前 revision ' + state.bundleRevision + '）。请刷新后重试。', 'err');
      $('message').innerHTML += '<div class="toolbar" style="margin-top:10px">'
        + '<button class="ghost" data-bundle="reload">重新加载套餐库</button></div>';
    } else {
      message('保存套餐失败：' + error.message + hintOf(error), 'err');
    }
  }
}

/** 把某个套餐绑定并立即下发到一台终端。 */
async function dispatchBundle(deviceId, bundleId) {
  if (!deviceId) { message('请先选择终端。', 'err'); return; }
  if (!bundleId) { message('请先选择套餐。', 'err'); return; }
  try {
    const result = await request('/api/devices', {
      write: true,
      method: 'POST',
      body: JSON.stringify({ action: 'bind', deviceId, packageId: bundleId }),
    });
    const row = arr(result.results).find((item) => item.deviceId === deviceId);
    if (row && row.ok === false) throw new Error(row.error || '下发失败');
    toast('已下发，revision ' + ((row && row.revision) || '?'));
    await refreshDevices();
    renderPanel();
  } catch (error) {
    message('下发失败：' + error.message + hintOf(error), 'err');
  }
}

function bundleSelectHtml(selected, attrs) {
  return '<select ' + (attrs || '') + '><option value="">未绑定套餐</option>'
    + bundleItems().map((item) =>
      '<option value="' + esc(item.id) + '"' + (item.id === selected ? ' selected' : '') + '>'
      + esc(item.name) + '</option>').join('')
    + '</select>';
}

/* ---------------- 套餐页面 ---------------- */

function renderBundleList() {
  if (state.bundleState === 'loading') return '<p class="muted">正在读取套餐库…</p>';
  if (state.bundleState === 'unsupported' || state.bundleState === 'error') {
    return '<h2>套餐管理</h2><div class="message err">' + esc(state.bundleError) + '</div>'
      + '<div class="toolbar"><button class="ghost" data-bundle="reload">重新加载</button></div>';
  }
  const items = bundleItems();
  // 没绑套餐的终端仍在用「全局模板」的独立文档，列出来提醒用户去绑定，
  // 否则「改了套餐但这台没变」会被当成 bug。
  const orphans = arr(state.devices).filter((d) => !d.hidden && !d.packageId);
  const orphanHtml = orphans.length
    ? '<div class="lib-scroll">' + orphans.map((d) =>
      '<div class="lib-source-head"><code>' + esc(d.alias || d.id.slice(0, 12)) + '</code>'
      + '<span class="meta">' + (d.online ? '在线' : '离线') + ' · r' + esc(d.revision)
      + ' · 未绑定套餐</span></div>').join('') + '</div>'
    : '<p class="muted">所有终端都已绑定套餐。</p>';
  const cards = items.map((bundle) => {
    const iptv = (bundle.sections && bundle.sections.iptv) || {};
    const vod = (bundle.sections && bundle.sections.vod) || {};
    const pkgCount = arr(iptv.packageIds).length;
    const vodCount = arr(vod.sourceIds).length;
    const used = bundleUsage(bundle.id);
    const isDefault = !!state.bundles && state.bundles.defaultBundleId === bundle.id;
    return '<div class="bundle-card">'
      + '<div class="bundle-head"><strong>' + esc(bundle.name) + '</strong>'
      + (used ? '<span class="badge ok">' + used + ' 台在用</span>' : '<span class="badge off">未绑定</span>')
      + (isDefault ? '<span class="badge ok">新终端默认</span>' : '')
      + '</div>'
      + '<p class="meta">' + esc(bundle.remark || '无备注') + '</p>'
      + '<p class="meta">IPTV ' + pkgCount + ' 个源套餐 · TVBox ' + vodCount + ' 个源 · 更新于 '
      + esc((bundle.updatedAt || '').replace('T', ' ').slice(0, 19)) + '</p>'
      + '<div class="toolbar">'
      + '<button class="tiny primary" data-bundle="edit" data-id="' + esc(bundle.id) + '">编辑</button>'
      + '<button class="tiny" data-bundle="delete" data-id="' + esc(bundle.id) + '">删除</button>'
      + (isDefault
        ? '<button class="tiny" data-bundle="undefault" data-id="' + esc(bundle.id) + '">取消默认</button>'
        : '<button class="tiny" data-bundle="default" data-id="' + esc(bundle.id) + '">设为默认</button>')
      + '</div></div>';
  }).join('');

  return '<h2>套餐管理</h2>'
    + '<p class="hint">套餐 = 导航栏 + 启动/退出弹窗 + IPTV 源分组 + TVBox 源站点 的<b>具名组合</b>。'
    + '终端只需要「选择套餐 → 下发」，不再逐台改配置。'
    + '要改内容就回来改套餐再保存——所有绑定该套餐的终端会在下次同步（约 3 分钟内）自动生效。</p>'
    + '<div class="toolbar"><button class="primary" data-bundle="create">+ 新建套餐</button>'
    + '<button class="ghost" data-bundle="reload">刷新</button></div>'
    + (cards || '<p class="muted">还没有套餐。点「新建套餐」创建第一个，'
      + '它会以当前全局模板为底稿。</p>')
    + '<h3 style="margin-top:24px">未使用套餐的终端</h3>'
    + '<p class="hint">新设备上线会<b>自动绑定「默认套餐」</b>（在套餐卡片上点「设为默认」）；'
    + '没有设默认套餐时才复制全局模板。重装 APK 换了设备 id 也不用再来手动点一次。'
    + '下面这些终端还没绑套餐，到「终端管理」里选一个即可。</p>'
    + orphanHtml;
}

function renderBundleEditor() {
  const bundle = bundleById(state.bundleId);
  if (!bundle) return '<p class="muted">套餐不存在，请刷新。</p>';
  const deviceOptions = arr(state.devices).filter((d) => !d.hidden)
    .map((d) => '<option value="' + esc(d.id) + '">'
      + esc(d.alias || d.id.slice(0, 12)) + (d.online ? '（在线）' : '（离线）') + '</option>').join('');

  return '<div class="toolbar">'
    + '<button class="ghost" data-bundle="back">← 返回套餐列表</button>'
    + '<span class="badge">套餐库 revision ' + esc(state.bundleRevision) + '</span>'
    + '<span class="badge ' + (bundleUsage(bundle.id) ? 'ok' : 'off') + '">'
    + bundleUsage(bundle.id) + ' 台终端在用</span></div>'
    + '<h2>编辑套餐 · ' + esc(bundle.name) + '</h2>'
    + '<div class="df-block" style="margin-bottom:16px">'
    + '<label class="df-field"><span>套餐名称</span>'
    + '<input data-bundle-field="name" value="' + esc(bundle.name) + '"></label>'
    + '<label class="df-field"><span>备注（给谁用、什么区别）</span>'
    + '<input data-bundle-field="remark" value="' + esc(bundle.remark || '') + '"></label>'
    + '<p class="meta">保存后，绑定该套餐的终端会在约 3 分钟内自动拿到新配置。'
    + '想立刻生效，用下面的「下发到终端」。</p>'
    + '<div class="toolbar">'
    + '<select id="bundleDispatchDevice">' + (deviceOptions || '<option value="">暂无终端</option>') + '</select>'
    + '<button class="tiny primary" data-bundle="dispatch" data-id="' + esc(bundle.id) + '">下发到终端</button>'
    + '</div></div>'
    + sectionCardsHtml()
    + '<div class="toolbar" style="margin-top:16px">'
    + '<button class="primary" data-bundle="save">保存套餐</button>'
    + '<button class="ghost" data-bundle="back">取消</button>'
    + '</div>';
}

function renderBundles() {
  return state.bundleId ? renderBundleEditor() : renderBundleList();
}

/** 网盘凭证下发（sections.pan）首次支持的客户端版本。 */
const PAN_MIN_APP_VERSION = '3.0.67';

/** a < b（只比较数字段，容忍 "3.0.68+69" 这类尾巴）。 */
function versionLessThan(a, b) {
  const norm = (value) => String(value || '').split(/[+\-]/)[0]
    .split('.').map((part) => Number.parseInt(part, 10) || 0);
  const left = norm(a);
  const right = norm(b);
  const size = Math.max(left.length, right.length);
  for (let i = 0; i < size; i += 1) {
    const x = left[i] || 0;
    const y = right[i] || 0;
    if (x !== y) return x < y;
  }
  return false;
}

/**
 * 终端版本过低时提示「网盘凭证不会生效」。
 *
 * 这不是可选的锦上添花：凭证是宿主进程写进 jar 的 prefs，老版本客户端里
 * 根本没有这段代码，云端配得再对，电视上也只会得到 jar 的
 * 「还没有配置 XX Cookie」，排查方向会被彻底带偏。
 */
function panVersionHint(version) {
  if (!version) return '';
  const accounts = panAccounts().length;
  if (!accounts) return '';
  if (!versionLessThan(version, PAN_MIN_APP_VERSION)) return '';
  return '<br><span class="badge warn" title="网盘凭证写进 jar 的 prefs 需要客户端 '
    + PAN_MIN_APP_VERSION + ' 及以上；该版本没有这段逻辑，云端的账号不会生效">'
    + '网盘凭证不生效</span>';
}

function renderDevices() {
  const visible = state.devices.filter((d) => state.showHiddenDevices || !d.hidden);
  const online = state.devices.filter((d) => d.online && !d.hidden).length;
  const rows = visible.map((d) => {
    const checked = state.checkedDevices.has(d.id);
    // 终端只有一件事可配：绑哪个套餐。其余都是设备管理动作。
    const ops = [
      '<button class="tiny" data-device="rename" data-id="' + esc(d.id) + '">改名</button>',
      '<button class="tiny primary" data-device="push" data-id="' + esc(d.id) + '">下发配置</button>',
      '<button class="tiny" data-device="block" data-id="' + esc(d.id) + '">拉黑</button>',
      d.hidden
        ? '<button class="tiny" data-device="restore" data-id="' + esc(d.id) + '">恢复</button>'
        : '<button class="tiny" data-device="delete" data-id="' + esc(d.id) + '">移除</button>',
      '<button class="tiny danger" data-device="purge" data-id="' + esc(d.id) + '">删除</button>',
    ].join(' ');
    return '<tr' + (d.hidden ? ' class="row-hidden"' : '') + '>'
      + '<td><input type="checkbox" data-device-check="' + esc(d.id) + '"'
      + (checked ? ' checked' : '') + '></td>'
      + '<td>' + (d.online
        ? '<span class="badge ok">在线</span>'
        : '<span class="badge off">离线</span>') + '</td>'
      + '<td><input data-device-alias="' + esc(d.id) + '" value="' + esc(d.alias || '')
      + '" placeholder="未命名"></td>'
      + '<td><code>' + esc(d.id) + '</code>' + (d.hidden ? ' <span class="badge off">已移除</span>' : '')
      + (d.comment ? '<br><span class="meta">' + esc(d.comment) + '</span>' : '') + '</td>'
      + '<td>' + esc(d.appVersion || '—') + panVersionHint(d.appVersion) + '</td>'
      + '<td>' + agoText(d.lastSeenAgo) + '<br><span class="meta">' + esc(d.lastSeen || '—') + '</span></td>'
      + '<td>r' + esc(d.revision) + '</td>'
      + '<td>' + (bundleItems().length
        ? bundleSelectHtml(d.packageId || '', 'data-device-bundle="' + esc(d.id) + '"')
        : '<span class="meta">' + (d.packageId ? esc(d.packageId) : '—') + '</span>') + '</td>'
      + '<td>' + (d.pushedAt ? agoFromIso(d.pushedAt) + '<br><span class="meta">r'
        + esc(d.pushedRevision || 0) + '</span>' : '—') + '</td>'
      + '<td class="ops">' + ops + '</td></tr>';
  }).join('');
  const blockedRows = (state.blocked || []).map((id) =>
    '<div class="history-row"><code>' + esc(id) + '</code>'
    + '<span class="meta">已拉黑，终端再上线会被 403 拒绝</span>'
    + '<button class="tiny" data-device="unblock" data-id="' + esc(id) + '">解除拉黑</button></div>').join('');

  return '<h2>上线终端 · ' + online + ' 台在线 / ' + state.devices.length + ' 台已连接</h2>'
    + '<p class="hint">所有连接过的设备都会登记在这里。'
    + '<b>「删除」只移除注册项，不会拉黑</b>，设备再次上线会重新出现；'
    + '<b>「拉黑」才会拒绝它上线</b>（终端请求配置返回 403），可随时解除。'
    + '「移除」只是暂时隐藏，用「恢复」找回来。'
    + '云端以「最后上线距今 ≤ ' + esc(state.onlineWindow) + ' 分钟」判定在线。'
    + '<b>日常只需要在「套餐」列里选一个套餐</b>：选完立即下发，终端约 3 分钟内同步生效。'
    + '没绑套餐的终端沿用「全局模板」的独立配置，改模板不会影响已登记设备。'
    + '要长期改内容请去「套餐管理」改套餐，而不是逐台编辑。</p>'
    + '<div class="toolbar device-batch">'
    + '<label><input type="checkbox" data-batch="all"> 全选可见设备</label>'
    + '<button class="tiny" data-batch="push">批量下发</button>'
    + '<button class="tiny" data-batch="delete">批量移除</button>'
    + '<button class="tiny" data-batch="restore">批量恢复</button>'
    + '<label><input type="checkbox" data-batch="show-hidden"'
    + (state.showHiddenDevices ? ' checked' : '') + '> 显示已移除</label>'
    + '<button class="tiny" data-batch="refresh">刷新状态</button>'
    + '</div>'
    + '<table class="device-table"><thead><tr><th></th><th>状态</th><th>别名</th><th>设备 ID</th>'
    + '<th>App 版本</th><th>最后上线</th><th>版本</th><th>套餐</th><th>最近下发</th><th>操作</th>'
    + '</tr></thead><tbody>'
    + (rows || '<tr><td colspan="10">还没有终端上线。安装并打开一次 App 即会出现在这里。</td></tr>')
    + '</tbody></table>'
    + (blockedRows ? '<h3>已拉黑的设备</h3>' + blockedRows : '');
}

async function refreshDevices() {
  try {
    const data = await request('/api/devices');
    state.devices = data.devices || [];
    state.blocked = data.blocked || [];
    state.onlineWindow = data.onlineWindowMinutes || 30;
    state.deviceStatusError = '';
    renderDeviceSelect();
    renderDeviceStatus();
    if (state.activeTab === 'devices') renderPanel();
  } catch (error) {
    message('读取终端列表失败：' + error.message, 'err');
  }
}

async function deviceAction(action, ids, extra = {}) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
  if (!list.length) { message('请先勾选至少一台设备。', 'err'); return; }
  const body = Object.assign({ action }, extra);
  if (list.length === 1) body.deviceId = list[0];
  else body.deviceIds = list;
  if (action === 'rename') {
    const input = document.querySelector('[data-device-alias="' + list[0] + '"]');
    body.alias = input ? input.value.trim() : '';
  }
  if (action === 'purge' && !window.confirm(
    '删除 ' + list.length + ' 台设备？只会移除注册项，不会拉黑；终端再次上线会重新登记。'
    + '若想让它无法再上线，请点「拉黑」。')) return;
  if (action === 'reset' && !window.confirm(
    '把 ' + list.length + ' 台设备的配置重置为当前全局模板？会各生成一个新 revision。')) return;
  try {
    const result = await request('/api/devices', {
      write: true, method: 'POST', body: JSON.stringify(body),
    });
    const failed = (result.results || []).filter((item) => !item.ok);
    if (failed.length) {
      message('部分操作失败：' + failed.map((item) => item.deviceId + ' → ' + item.error).join('；'), 'err');
    } else if (action === 'push') {
      const first = (result.results || [])[0] || {};
      toast('已下发：' + list.length + ' 台，终端下次同步即生效');
      message('配置下发成功，revision ' + (first.revision || '—') + '。'
        + '终端 3.0.18 起每 3 分钟同步一次，旧版本约 15 分钟；'
        + '若电视上仍为空，请确认已升级到 3.0.18 并在影音页点「重新获取配置」。'
        + (first.note || ''), 'ok');
    } else {
      toast('操作成功：' + list.length + ' 台设备');
    }
    await refreshDevices();
    if ((action === 'reset' || action === 'push') && list.includes(state.deviceId)) await load();
  } catch (error) {
    message('操作失败：' + error.message + hintOf(error), 'err');
  }
}

/** 显式下发：先把当前编辑保存到该设备，再生成新 revision。 */
async function pushToDevice(id, saveFirst) {
  if (saveFirst && state.dirty) {
    await save();
    if (state.dirty) { message('配置尚未保存成功，已取消下发。', 'err'); return; }
  }
  await deviceAction('push', id);
}

function onBatchAction(kind) {
  if (kind === 'refresh') { refreshDevices(); return; }
  const ids = [...state.checkedDevices];
  if (!ids.length) { message('请先勾选至少一台设备。', 'err'); return; }
  if (kind === 'push') deviceAction('push', ids);
  else if (kind === 'delete') deviceAction('delete', ids);
  else if (kind === 'restore') deviceAction('restore', ids);
}

/* ---------------- 资源库读写 ---------------- */

/** 加载资源库。force=false 时若本地有未保存改动，跳过重载以免丢失编辑。 */
async function loadLibrary(force) {
  if (!force && state.libraryDirty && state.library) { state.libraryState = 'ready'; return; }
  syncConnection();
  state.libraryState = 'loading';
  try {
    const raw = await request('/api/library');
    // 老服务端的 catch-all 可能把 index.html 当 200 返回，这里一并视为「未升级」。
    if (!isObj(raw) || !isObj(raw.iptv)) {
      state.library = null;
      state.libraryError = '';
      state.libraryState = 'unsupported';
      return;
    }
    state.library = ensureLibrary(clone(raw));
    state.libraryDirty = false;
    state.libraryState = 'ready';
    state.libraryError = '';
    state.libParsed = [];
    state.libSourcesUsed = [];
    state.libSummary = '';
    state.libPreviewId = '';
  } catch (error) {
    state.library = null;
    if (error.status === 404 || error.status === 405) {
      state.libraryError = '';
      state.libraryState = 'unsupported';
    } else {
      state.libraryError = error.message
        + (error.status === 401 ? '（请检查「访问令牌（读）」）' : '');
      state.libraryState = 'error';
    }
  }
}

async function saveLibrary() {
  if (!state.library) { message('资源库尚未加载。', 'err'); return; }
  if (!state.libraryDirty) { toast('资源库没有改动'); return; }
  clearMessage();
  try {
    const result = await request('/api/library', {
      write: true,
      method: 'PUT',
      headers: { 'If-Match': '"' + state.library.revision + '"' },
      body: JSON.stringify({
        iptv: state.library.iptv,
        vod: state.library.vod,
        updates: state.library.updates,
        expectedRevision: state.library.revision,
      }),
    });
    state.library.revision = Number(result && result.revision) || state.library.revision;
    if (result && result.updatedAt) state.library.updatedAt = result.updatedAt;
    state.libraryDirty = false;
    state.libraryState = 'ready';
    const affected = Number(result && result.affectedDevices) || 0;
    const warnings = arr(result && result.warnings);
    message('资源库已保存，revision ' + state.library.revision + '。'
      + '预计影响 ' + affected + ' 台终端，它们会在下次同步时自动更新。'
      + (warnings.length ? '\n服务端提示：\n' + warnings.join('\n') : ''), 'ok');
    render();
  } catch (error) {
    if (error.status === 409) {
      const current = error.data && error.data.currentRevision;
      message('保存失败：资源库已被其他人修改'
        + (current != null ? '（当前 revision ' + current + '）' : '')
        + '。请点「重新加载」拿到最新版本后再改。', 'err');
    } else {
      const guide = error.status === 401
        ? '\n\n「保存令牌（写）」请填 CONFIG_WRITE_TOKEN。读令牌只能用于加载，保存会 401。'
        : '';
      message('保存资源库失败：' + error.message + hintOf(error) + guide, 'err');
    }
    render();
  }
}

/** 统一规范化订阅地址：去空白 + percent-encode。
 *  中文路径若不编码，部分源站（如 live.hacks.tools）会直接返回 400，
 *  所以两端都统一用 new URL().href 处理后再请求。 */
function normalizeHttpUrl(raw) {
  // 从网页复制地址时常混入零宽字符/行分隔符，URL 解析不会报错但源站会 400，先清掉。
  const text = String(raw == null ? '' : raw)
    .replace(/[\u200b-\u200f\u2028\u2029\ufeff]/g, '')
    .trim();
  if (!text) throw new Error('地址为空');
  let parsed;
  try { parsed = new URL(text); } catch (_) {
    throw new Error('不是合法的 URL（含空格、中文未编码或不可见字符时容易失败）');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http(s) 地址');
  }
  return parsed.href;
}

/** 云端代抓单个地址；失败时退回浏览器直连（仍受 CORS 限制），并把两端原因都带出来。 */
async function fetchRemoteText(rawUrl) {
  const url = normalizeHttpUrl(rawUrl);
  let cloudError = '';
  try {
    const data = await request('/api/iptv/fetch', {
      write: true, method: 'POST', body: JSON.stringify({ urls: [url] }),
    });
    if (data && typeof data.text === 'string' && data.text.trim()) return data.text;
    const results = arr(data && data.results);
    const failed = results.filter((item) => !item.ok);
    cloudError = (failed[0] && failed[0].error) || (results.length ? '云端抓取成功但内容为空' : '云端无响应');
  } catch (error) {
    cloudError = '云端接口' + (error.status ? ' HTTP ' + error.status : '') + '：' + error.message;
  }
  let directError = '';
  try {
    const response = await fetch(url, { headers: { Accept: '*/*' } });
    if (response.ok) return await response.text();
    directError = 'HTTP ' + response.status;
  } catch (_) {
    directError = '被浏览器拦截（多为 CORS 或证书问题）';
  }
  throw new Error('云端：' + cloudError + '；浏览器直连：' + directError);
}

function sourceNameFromUrl(url) {
  try {
    const parsed = new URL(url);
    const raw = parsed.pathname.split('/').filter(Boolean).pop() || '';
    let name = raw;
    try { name = decodeURIComponent(raw); } catch (_) { /* 保留原样 */ }
    return (name || parsed.hostname).slice(0, 64);
  } catch (_) {
    return String(url || '').slice(0, 64);
  }
}

/**
 * 构造「云端不解析、只下发配置 URL」的源记录。
 * 云端代抓/解析失败（反爬、返回图片、非标准配置）时仍要保住这个地址：
 * 终端拿到 mode=url 会自己拉配置解析。这里统一把中文域名转 punycode、
 * 中文路径 percent-encode，避免终端 Uri.parse 与云端 URL_RE 校验踩坑。
 */
function buildVodUrlOnlySource(rawUrl, sourceId, preferredName) {
  const url = normalizeHttpUrl(rawUrl);
  return {
    id: sourceId,
    name: (String(preferredName || '').trim() || sourceNameFromUrl(url)).slice(0, 64),
    url,
    jar: '',
    spiderMd5: '',
    spiderFlavor: 'fongmi',
    mode: 'url',
    siteCount: 0,
    addedAt: nowIso(),
    note: '云端未解析，终端自行拉取配置',
  };
}

function readLibInput(kind) {
  const node = document.querySelector('[data-lib-input="' + kind + '"]');
  if (!node) return '';
  return String(node.value == null ? '' : node.value);
}

/** 统一收口解析结果：写入待入库频道 + 摘要，并刷新页面。 */
function setLibraryParseResult(text, sourcesUsed, note) {
  const result = parsePlaylist(text);
  state.libParsed = result.channels;
  state.libSourcesUsed = arr(sourcesUsed);
  state.libSummary = '解析完成：' + result.channels.length + ' 个频道'
    + (state.libSourcesUsed.length ? '，来自 ' + state.libSourcesUsed.length + ' 个源' : '')
    + (result.groups.length ? '，' + result.groups.length + ' 个分组' : '')
    + (result.truncated ? '（已达 3000 条上限，多余的被丢弃）' : '')
    + (note ? '。' + note : '');
  render();
  message(state.libSummary, result.channels.length ? 'ok' : 'err');
}

function parseLibraryText() {
  const box = document.querySelector('[data-lib-input="import-text"]');
  const text = box ? box.value : state.libPasteText;
  state.libPasteText = text;
  if (!text.trim()) { message('请先粘贴 M3U / TXT 内容，或选择本地文件。', 'err'); return; }
  setLibraryParseResult(text, [], '');
}

async function fetchLibraryUrls() {
  const box = document.querySelector('[data-lib-input="import-urls"]');
  const text = box ? box.value : state.libUrlText;
  state.libUrlText = text;
  const urls = text.split('\n').map((line) => line.trim())
    .filter((line) => /^https?:\/\//i.test(line)).slice(0, 10);
  if (!urls.length) { message('请先在「订阅地址」里填至少一个 http(s) 地址。', 'err'); return; }
  statusText('正在云端抓取订阅…');
  const texts = [];
  const used = [];
  const failed = [];
  for (const url of urls) {
    try {
      const body = await fetchRemoteText(url);
      const parsed = parsePlaylist(body);
      used.push({ name: sourceNameFromUrl(url), url, channelCount: parsed.channels.length, type: 'url' });
      texts.push(body);
    } catch (error) {
      failed.push(url + ' → ' + error.message);
    }
  }
  statusText(state.deviceId ? '已连接（' + deviceLabel() + '）' : '已连接');
  if (!texts.length) {
    message('抓取失败：' + failed.join('；')
      + '\n提示：中文路径/域名已自动编码；若提示「图片 / HTML 网页 / 空内容」，'
      + '说明该地址当前返回的不是订阅文本，请核对配置地址是否失效。'
      + '也可下载文件后用「本地文件」导入，或直接粘贴内容。', 'err');
    return;
  }
  state.libPasteText = texts.join('\n');
  setLibraryParseResult(texts.join('\n'), used,
    failed.length ? '部分源失败：' + failed.join('；') : '');
}

/** 把本次解析用到的 URL 记进订阅源列表（同 URL 只更新频道数），返回 url → 源 id 映射。 */
function registerLibrarySources() {
  const list = arr(state.library && state.library.iptv && state.library.iptv.sources);
  const byUrl = new Map();
  for (const item of state.libSourcesUsed) {
    if (!item.url) continue;
    const hit = list.find((src) => String(src.url || '').toLowerCase() === item.url.toLowerCase());
    if (hit) {
      hit.channelCount = item.channelCount;
      if (!hit.name) hit.name = item.name;
      byUrl.set(item.url, hit.id);
      continue;
    }
    if (list.length >= 30) continue; // 与 contract.js 的 MAX_LIBRARY_SOURCES 对齐
    const id = newLibraryId('src');
    list.push({
      id,
      name: item.name,
      url: item.url,
      type: item.type || 'url',
      channelCount: item.channelCount,
      addedAt: nowIso(),
      note: '',
    });
    byUrl.set(item.url, id);
  }
  if (state.library && state.library.iptv) state.library.iptv.sources = list;
  return byUrl;
}

function createPackageFromParse(nameInput) {
  if (!state.library) { message('资源库尚未加载。', 'err'); return; }
  if (!state.libParsed.length) { message('请先抓取或解析出频道，再存为套餐。', 'err'); return; }
  const packages = arr(state.library.iptv.packages);
  if (packages.length >= MAX_IPTV_PACKAGES) {
    message('资源库最多 ' + MAX_IPTV_PACKAGES + ' 个套餐，请先删除不用的套餐。', 'err');
    return;
  }
  const name = String(nameInput || '').trim().slice(0, 64) || ('套餐 ' + (packages.length + 1));
  const pkg = {
    id: newLibraryId('pkg'),
    name,
    sources: [],
    channels: clone(state.libParsed),
  };
  packages.push(pkg);
  // 服务端 packages[].sources 统一存源 id，这里先换算好，避免本地/云端两种形态来回跳。
  const byUrl = registerLibrarySources();
  pkg.sources = [...new Set(state.libSourcesUsed.map((item) => byUrl.get(item.url)).filter(Boolean))];
  // 用订阅地址建的套餐：若源名还是导入时自动取的文件名（如 iptv4.m3u），
  // 就顺势改成用户刚起的套餐名，这样编辑器各处「来源」优先显示业务名。
  for (const sourceId of pkg.sources) {
    const src = arr(state.library.iptv.sources).find((item) => item.id === sourceId);
    if (!src) continue;
    const autoName = sourceNameFromUrl(String(src.url || ''));
    if (!String(src.name || '').trim() || String(src.name).trim() === autoName) {
      src.name = name;
    }
  }
  state.library.iptv.packages = packages;
  const summary = '已创建套餐「' + name + '」（' + state.libParsed.length
    + ' 个频道）。记得点「保存资源库」。';
  state.libParsed = [];
  state.libSourcesUsed = [];
  state.libSummary = summary;
  markLibraryDirty();
  render();
  message(summary, 'ok');
}

function appendToPackage() {
  if (!state.library) { message('资源库尚未加载。', 'err'); return; }
  if (!state.libParsed.length) { message('请先抓取或解析出频道，再追加到套餐。', 'err'); return; }
  const id = state.libAppendTo || readLibInput('append-target');
  const pkg = arr(state.library.iptv.packages).find((item) => item.id === id);
  if (!pkg) { message('请选择要追加的套餐。', 'err'); return; }
  const before = arr(pkg.channels).length;
  pkg.channels = mergeChannels(pkg.channels, state.libParsed);
  const byUrl = registerLibrarySources();
  const newIds = state.libSourcesUsed.map((item) => byUrl.get(item.url)).filter(Boolean);
  pkg.sources = [...new Set(arr(pkg.sources).concat(newIds))].slice(0, 20);
  const summary = '已向「' + pkg.name + '」追加 ' + (pkg.channels.length - before)
    + ' 个频道（现有 ' + pkg.channels.length + ' 个）。记得点「保存资源库」。';
  state.libSummary = summary;
  markLibraryDirty();
  render();
  message(summary, 'ok');
}

function clearParseResult() {
  state.libParsed = [];
  state.libSourcesUsed = [];
  state.libSummary = '';
  render();
  toast('已清空解析结果');
}

function readLibraryFile(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const bytes = new Uint8Array(reader.result || new ArrayBuffer(0));
    let text = new TextDecoder('utf-8').decode(bytes);
    const badUtf8 = (text.match(/\uFFFD/g) || []).length;
    if (badUtf8 > 0) {
      try {
        const gbk = new TextDecoder('gbk').decode(bytes);
        if ((gbk.match(/\uFFFD/g) || []).length < badUtf8) text = gbk;
      } catch (_) { /* 浏览器不支持 GBK 时保留 UTF-8 结果 */ }
    }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    state.libPasteText = text;
    const box = document.querySelector('[data-lib-input="import-text"]');
    if (box) box.value = text;
    setLibraryParseResult(text, [], '本地文件：' + file.name);
  };
  reader.onerror = () => message('文件读取失败', 'err');
  reader.readAsArrayBuffer(file);
}

async function reloadLibrary() {
  if (state.libraryDirty && !window.confirm('资源库有未保存的改动，重新加载会丢弃，继续？')) return;
  state.libraryDirty = false;
  statusText('正在加载资源库…');
  await loadLibrary(true);
  render();
  if (state.libraryState === 'unsupported') message(LIBRARY_UNSUPPORTED_HINT, 'err');
  else if (state.libraryState === 'error') message('加载资源库失败：' + state.libraryError, 'err');
  else {
    statusText(state.doc ? '已连接（' + deviceLabel() + '）' : '资源库已加载');
    toast('资源库已加载');
  }
}

/* ---------------- 资源库交互 ---------------- */

function deleteLibraryPackage(id) {
  const packages = arr(state.library && state.library.iptv && state.library.iptv.packages);
  const pkg = packages.find((item) => item.id === id);
  if (!pkg) return;
  if (!window.confirm('从资源库删除套餐「' + (pkg.name || id) + '」？'
    + '引用它的终端会在下次同步时由云端自动剔除。')) return;
  state.library.iptv.packages = packages.filter((item) => item.id !== id);
  if (state.libPreviewId === id) state.libPreviewId = '';
  if (state.libAppendTo === id) state.libAppendTo = '';
  markLibraryDirty();
  render();
  message('已删除套餐「' + (pkg.name || id) + '」。记得点「保存资源库」。', 'ok');
}

function deleteLibrarySource(id) {
  const sources = arr(state.library && state.library.iptv && state.library.iptv.sources);
  const src = sources.find((item) => item.id === id);
  if (!src) return;
  const refs = arr(state.library.iptv.packages).filter((pkg) => arr(pkg.sources).includes(id));
  const tail = refs.length
    ? '仍有 ' + refs.length + ' 个套餐引用该来源，删除后会同时从这些套餐的「来源」里移除（频道不受影响）。'
    : '';
  if (!window.confirm('删除源「' + (src.name || src.url) + '」？套餐里的频道不会被删除。'
    + (tail ? '\n' + tail : ''))) return;
  state.library.iptv.sources = sources.filter((item) => item.id !== id);
  // 顺手清掉引用，避免留下悬空 id。
  for (const pkg of arr(state.library.iptv.packages)) {
    if (arr(pkg.sources).includes(id)) pkg.sources = arr(pkg.sources).filter((ref) => ref !== id);
  }
  markLibraryDirty();
  render();
  message('已删除源「' + (src.name || src.url) + '」'
    + (refs.length ? '，并从 ' + refs.length + ' 个套餐的「来源」里移除（频道未变）' : '')
    + '。记得点「保存资源库」。', 'ok');
}

function deleteVodSource(id) {
  const sources = arr(state.library && state.library.vod && state.library.vod.sources);
  const src = sources.find((item) => item.id === id);
  if (!src) return;
  if (!window.confirm('删除源「' + (src.name || src.url) + '」？它下面的站点会一并删除。')) return;
  state.library.vod.sources = sources.filter((item) => item.id !== id);
  state.library.vod.sites = arr(state.library.vod.sites).filter((site) => site.sourceId !== id);
  // 展开状态跟着源一起清，否则下次打开页面还留着一个不存在的 id。
  if (state.vodOpenSource === id) state.vodOpenSource = '';
  // 默认站点跟着源一起删掉了，否则库里留一个指向不存在站点的引用。
  if (state.library.vod.defaultSiteId
      && !arr(state.library.vod.sites).some((site) => site.id === state.library.vod.defaultSiteId)) {
    state.library.vod.defaultSiteId = '';
  }
  markLibraryDirty();
  render();
  message('已删除源「' + (src.name || src.url) + '」及其站点。记得点「保存资源库」。', 'ok');
}

/**
 * 库级默认站点：打开影音时自动选中的站点，全库只有这一个。
 *
 * 再点一次同一个站点就是取消（回到「按源顺序第一个」），不需要额外的清除按钮；
 * 只是本地改动，点「保存资源库」后才写云端、终端下次同步才生效。
 */
/**
 * 站点行的「设为默认」。
 *
 * 写两层：
 *  1. `sources[i].defaultSiteId` —— **这条线路自己的默认站点**。终端「选线路」
 *     切过来就落在这里；没有它就退回该线路第一个站点。
 *  2. `library.vod.defaultSiteId` —— 全局总入口，决定「打开影音先进哪条线路」。
 *     总是跟随最后一次设置：给 B 线路设默认，总入口就变成 B，A 的线路默认
 *     仍然保留（下次切回 A 还是落 A 那个站点）。
 */
function setVodDefaultSite(siteId) {
  const vod = state.library && state.library.vod;
  if (!vod) return;
  const sites = arr(vod.sites);
  const site = sites.find((item) => item.id === siteId);
  if (!site) { message('找不到这个站点，请重新加载资源库。', 'err'); return; }
  const source = arr(vod.sources).find((item) => item.id === site.sourceId);
  const current = String((source && source.defaultSiteId) || '');
  if (current === siteId) {
    if (source) source.defaultSiteId = '';
    if (String(vod.defaultSiteId || '') === siteId) vod.defaultSiteId = '';
    markLibraryDirty();
    render();
    message('已取消这条线路的默认站点，切到它时按站点顺序用第一个。', 'ok');
    return;
  }
  if (source) source.defaultSiteId = siteId;
  vod.defaultSiteId = siteId;
  markLibraryDirty();
  render();
  message('已把「' + (site.name || site.key) + '」设为'
    + (source ? '「' + (source.name || source.id) + '」' : '')
    + '的默认站点，保存资源库后终端同步生效。', 'ok');
}

/* ---- TVBox 配置解析 ---- */

const TVBOX_API_RE = /^(https?:\/\/|csp_)/i;

/** 纯 base64 封装的 TVBox 配置（可含换行/空白）→ UTF-8 文本；不是 base64 原样返回。 */
function decodeTvboxBase64(raw) {
  const compact = raw.replace(/\s+/g, '');
  if (compact.length < 40 || !/^[A-Za-z0-9+/=]+$/.test(compact)) return raw;
  try {
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
  } catch (_) { return raw; }
}

/**
 * 解析 TVBox 配置：兼容 UTF-8 BOM、整行 `//` 注释（不动 URL 里的 `//`）、
 * 尾部逗号、以及常见的 base64 封装。失败时带上内容预览，便于区分
 「地址失效返回网页/图片」与「配置格式暂不支持」。
 */
/** 整段十六进制文本 → 字节；只接受偶数位合法 hex，失败直接抛错。 */
function hexToBytes(raw) {
  const text = String(raw == null ? '' : raw).replace(/\s+/g, '');
  if (text.length < 64 || text.length % 2 || !/^[0-9a-fA-F]+$/.test(text)) {
    throw new Error('不是合法的十六进制配置');
  }
  const bytes = new Uint8Array(text.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * 解密 TVBox 的 2423 加密配置。
 *
 * 结构（整段先 hex 解码）：`$#` + key(右补 0 到 16 字节) + `#$` + 密文 +
 * 末尾 13 字节 IV(同样右补 0)。密文是 AES-128-CBC / PKCS7；Web Crypto
 * 的 decrypt 会自动去掉 PKCS7 填充。非 2423 内容原样返回，避免影响明文、
 * base64 与普通 hex 配置。
 */
async function decodeTvboxEncryptedText(raw) {
  const text = String(raw == null ? '' : raw).trim();
  if (!/^2423/i.test(text)) return raw;
  let bytes;
  try { bytes = hexToBytes(text); } catch (_) { return raw; }
  // 只取可打印 ASCII 头尾，二进制密文不能直接 String.fromCharCode 拼大字符串。
  let head = '';
  for (let i = 0; i < Math.min(64, bytes.length); i += 1) head += String.fromCharCode(bytes[i]);
  const start = head.indexOf('$#');
  const mid = head.indexOf('#$', start + 2);
  let tail = '';
  for (let i = Math.max(0, bytes.length - 16); i < bytes.length; i += 1) {
    tail += String.fromCharCode(bytes[i]);
  }
  if (start !== 0 || mid < 0) return raw;
  const keyText = head.slice(start + 2, mid);
  const ivText = tail.slice(-13);
  const cipher = bytes.slice(mid + 2, bytes.length - 13);
  if (!keyText || !ivText || !cipher.length || cipher.length % 16) {
    throw new Error('2423 加密配置结构不完整');
  }
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) {
    throw new Error('当前浏览器不支持 Web Crypto，无法解密 2423 配置；可改用「不解析，只下发配置 URL」');
  }
  const enc = new TextEncoder();
  const key = await subtle.importKey('raw', enc.encode(keyText.padEnd(16, '0')),
    { name: 'AES-CBC' }, false, ['decrypt']);
  const plain = await subtle.decrypt(
    { name: 'AES-CBC', iv: enc.encode(ivText.padEnd(16, '0')) }, key, cipher);
  return new TextDecoder('utf-8').decode(plain);
}

function parseTvboxJson(text) {
  const raw = String(text == null ? '' : text).replace(/^\uFEFF/, '').trim();
  if (!raw) throw new Error('返回内容为空');
  const strip = (value) => String(value)
    .split(/\r?\n/)
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n')
    .replace(/,\s*([}\]])/g, '$1');
  const attempt = (value) => {
    try { return JSON.parse(strip(value)); } catch (_) { return null; }
  };
  let json = attempt(raw);
  if (json === null) json = attempt(decodeTvboxBase64(raw));
  if (json === null) {
    const preview = raw.slice(0, 80).replace(/\s+/g, ' ');
    throw new Error('返回内容不是合法 JSON / base64 配置，可能不是 TVBox 配置地址'
      + '（开头：' + preview + '…）');
  }
  return json;
}

/**
 * 把 `./xxx` / `/xxx` 按配置地址解析成绝对 URL。
 * `csp_Xxx`、普通 ext 文本、已是 http(s) 的地址原样返回。
 */
function resolveVodAsset(ref, baseUrl) {
  const value = String(ref == null ? '' : ref).trim();
  if (!value || /^https?:\/\//i.test(value) || !/^\.?\//.test(value)) return value;
  if (!/^https?:\/\//i.test(baseUrl || '')) return value;
  try { return new URL(value.replace(/^\.\//, ''), baseUrl).href; }
  catch (_) { return value; }
}

/**
 * spider 字段拆成 {jar, md5}。真实配置常写成
 * `./fty.jar;md5;3d161697458ecbcd2651a749db761ba1`，FongMi 的
 * `BaseLoader.parseJar(spider, true)` 就是按 `url;md5;hash` 拆的。
 * 直接当 URL 存会被云端判非法清空，导致该源所有 csp_ 站点不可用。
 */
function parseSpiderField(raw, baseUrl) {
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return { jar: '', md5: '' };
  const parts = text.split(';').map((item) => item.trim()).filter(Boolean);
  const jar = resolveVodAsset(parts[0] || '', baseUrl);
  let md5 = '';
  for (let i = 1; i < parts.length; i += 1) {
    if (/^md5$/i.test(parts[i])) continue;
    if (/^[0-9a-f]{16,64}$/i.test(parts[i])) { md5 = parts[i]; break; }
  }
  return { jar: /^https?:\/\//i.test(jar) ? jar : '', md5 };
}

/** 把任意形态的 TVBox 配置拍平成 [{name, spider, sites, urls}]：对象 / 顶层数组 / 配置数组。 */
function collectTvboxConfigs(json, baseUrl) {
  const configs = [];
  const base = baseUrl || '';
  const normalizeSite = (raw) => {
    if (!isObj(raw)) return raw;
    const site = Object.assign({}, raw);
    if (typeof site.api === 'string') site.api = resolveVodAsset(site.api, base);
    if (typeof site.ext === 'string') site.ext = resolveVodAsset(site.ext, base);
    // 站点级 jar（TVBox 站点自带的 `jar` 字段，常写 `url;md5;hash`）必须留下：
    // 聚合配置里各族站点靠它指向自己的爬虫包，丢了就是「jar 里找不到类」。
    if (typeof site.jar === 'string' && site.jar) {
      const parsed = parseSpiderField(site.jar, base);
      site.jar = parsed.jar;
      site.jarMd5 = parsed.md5;
    }
    return site;
  };
  const walk = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      if (node.some((item) => isObj(item) && typeof item.api === 'string')) {
        configs.push({ name: '', spider: { jar: '', md5: '' }, sites: node.map(normalizeSite), urls: [] });
        return;
      }
      for (const item of node) walk(item);
      return;
    }
    if (!isObj(node)) return;
    configs.push({
      name: typeof node.name === 'string' ? node.name : '',
      // 顶层 spider 就是 csp_ 站点要用的爬虫 jar。它决定了这台设备能不能
      // 加载 type 3 的站点，必须跟着源一起存进库。
      spider: parseSpiderField(node.spider, base),
      sites: arr(node.sites).map(normalizeSite),
      // 多仓 urls 既有字符串也有 {url,name} 对象，还可能是 ./ 相对地址。
      urls: arr(node.urls)
        .map((item) => (typeof item === 'string'
          ? item
          : (isObj(item) && typeof item.url === 'string' ? item.url : '')))
        .map((item) => resolveVodAsset(item, base))
        .filter((item) => /^https?:\/\//i.test(item)),
    });
  };
  walk(json);
  return configs;
}

/** sites → 库站点；api 非 http(s)/csp_、key 缺失或重复都跳过并计数。 */
const VOD_SITE_ID_RE = /^[A-Za-z0-9_:-]{1,96}$/;
const MAX_VOD_SITES_PER_SOURCE = 200;
/** 与 contract.js 的 MAX_VOD_PARSES 对齐。 */
const MAX_VOD_PARSES = 20;
const MAX_VOD_SITES = 500;
const MAX_VOD_SOURCES = 20;
// 资源库是站点池，容量独立于下发层（见 contract.js / schema.py）。
const MAX_LIBRARY_VOD_SOURCES = 250;
const MAX_LIBRARY_VOD_SITES = 2000;
/** 与 contract.js / schema.py 对齐。 */
const MAX_MANUAL_SEED_URLS = 50;
const MAX_IPTV_PACKAGES = 12;
/** 与 contract.js / schema.py 的 MAX_IPTV_GROUPS、MAX_GROUP_CHANNELS 对齐。 */
const MAX_IPTV_GROUPS = 24;
const MAX_GROUP_CHANNELS = 800;

/** 站点 id 必须满足 [A-Za-z0-9_:-]，key 里的点号/斜杠等统一换成下划线。 */
function tvboxSiteId(sourceId, key) {
  const raw = sourceId + ':' + key;
  if (VOD_SITE_ID_RE.test(raw)) return raw;
  return sourceId + ':' + key.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

/**
 * sites → 库站点；api 非 http(s)/csp_、key 缺失或重复都跳过并计数。
 *
 * [familySpider] 是这套配置自己的 spider（`{jar, md5}`）：csp_ 站点没有
 * 站点级 jar 时继承它（族 jar）。多仓聚合只把第一个源的 spider 记成源级
 * jar，其它族的站点（如 Wex*Guard 系）离了自己的 jar 会在 prepare 阶段
 * 报「找不到类」。与源级 jar 相同的部分在导入收尾时清掉，不重复下发。
 */
function tvboxSitesFrom(list, sourceId, seen, seenIds, familySpider) {
  const sites = [];
  const ids = seenIds || new Set();
  let skipped = 0;
  for (const raw of arr(list)) {
    if (sites.length >= MAX_VOD_SITES_PER_SOURCE) { skipped += 1; continue; }
    if (!isObj(raw)) { skipped += 1; continue; }
    const key = String(raw.key == null ? '' : raw.key).trim();
    const api = String(raw.api == null ? '' : raw.api).trim();
    if (!key || seen.has(key) || !TVBOX_API_RE.test(api)) { skipped += 1; continue; }
    const id = tvboxSiteId(sourceId, key);
    if (ids.has(id)) { skipped += 1; continue; }
    seen.add(key);
    ids.add(id);
    const ownJar = String(raw.jar == null ? '' : raw.jar).trim();
    const needJar = /^csp_/i.test(api);
    const effJar = ownJar
      || (needJar && familySpider && familySpider.jar ? familySpider.jar : '');
    const effMd5 = ownJar
      ? String(raw.jarMd5 == null ? '' : raw.jarMd5).trim()
      : (needJar && familySpider && familySpider.jar ? (familySpider.md5 || '') : '');
    sites.push({
      id,
      sourceId,
      key: key.slice(0, 64),
      name: (String(raw.name == null ? key : raw.name).trim() || key).slice(0, 64),
      api: api.slice(0, 1000),
      // ext 是 spider 初始化时原样透传的参数（token、接口地址等）。
      // 少数配置写成对象，统一序列化成字符串，终端直接收字符串。
      ext: raw.ext == null
        ? ''
        : (typeof raw.ext === 'string' ? raw.ext.trim() : JSON.stringify(raw.ext)).slice(0, 1000),
      jar: effJar.slice(0, 1000),
      jarMd5: effMd5.slice(0, 64),
      type: String(raw.type == null ? '' : raw.type).trim().slice(0, 16),
      searchable: raw.searchable == null ? true : !!raw.searchable,
      quickSearch: !!raw.quickSearch,
      note: '',
    });
  }
  return { sites, skipped };
}

/**
 * 写入前的公共检查：地址已在库里则确认替换（连同旧站点一起清掉），
 * 否则检查源数上限。「云端解析」与「只下发 URL」两条路径共用。
 */
function prepareVodSourceSlot(url) {
  const existing = arr(state.library.vod.sources)
    .find((src) => String(src.url || '') === url);
  if (existing) {
    if (!window.confirm('该地址已在资源库中，继续会替换它下面的所有站点与解析结果，继续？')) {
      return false;
    }
    state.library.vod.sources = arr(state.library.vod.sources)
      .filter((src) => src.id !== existing.id);
    state.library.vod.sites = arr(state.library.vod.sites)
      .filter((site) => site.sourceId !== existing.id);
  } else if (arr(state.library.vod.sources).length >= MAX_LIBRARY_VOD_SOURCES) {
    message('资源库最多 ' + MAX_LIBRARY_VOD_SOURCES + ' 个 TVBox 源，请先删除不用的源。', 'err');
    return false;
  }
  return true;
}

/** 跳过云端抓取/解析，直接把配置地址以「终端直连」模式入库。 */
function addVodSourceUrlOnly(reason) {
  if (!state.library) { message('资源库尚未加载。', 'err'); return false; }
  const box = document.querySelector('[data-lib-input="tvbox-url"]');
  const raw = (box ? box.value : state.tvboxUrl).trim();
  state.tvboxUrl = raw;
  if (!/^https?:\/\//i.test(raw)) {
    message('请填写 http(s) 开头的 TVBox 配置地址。', 'err');
    return false;
  }
  let source;
  const typedName = readLibInput('tvbox-name').trim().slice(0, 64);
  state.tvboxName = typedName;
  try {
    source = buildVodUrlOnlySource(raw, newLibraryId('vod'), typedName);
  } catch (error) {
    message('配置地址不合法：' + error.message, 'err');
    return false;
  }
  if (!prepareVodSourceSlot(source.url)) return false;
  state.library.vod.sources.push(source);
  state.tvboxSummary = '已按「终端直连」保存「' + source.name + '」：云端不解析站点，'
    + '只把配置地址下发给终端自行拉取（配置更新自动生效）。'
    + '记得在设备里勾选这个源并点「保存资源库」；'
    + '需客户端支持 url 模式且设备能访问该地址，终端也拉不到时该源不会有站点。'
    + (reason ? ' 云端解析失败原因：' + reason : '');
  state.tvboxName = '';
  markLibraryDirty();
  render();
  message(state.tvboxSummary, 'ok');
  return true;
}

/** 云端抓取/解析失败（或解析出 0 站点）时，给用户一个「只下发配置 URL」的兜底选择。 */
function offerVodUrlOnlyFallback(why) {
  const prompt = '云端无法解析这个 TVBox 配置：\n' + why
    + '\n\n是否改为「终端直连」，只把配置地址下发给终端？\n'
    + '保存后终端会自己拉取并解析这份配置（可绕开云端代抓的反爬/编码问题，'
    + '配置更新也会自动生效）。需要客户端支持 url 模式且设备能访问该地址。';
  if (!window.confirm(prompt)) return false;
  try {
    return addVodSourceUrlOnly(why);
  } catch (error) {
    message('改为终端直连失败：' + (error && error.message ? error.message : error), 'err');
    return false;
  }
}

async function addVodSource() {
  if (!state.library) { message('资源库尚未加载。', 'err'); return; }
  const box = document.querySelector('[data-lib-input="tvbox-url"]');
  const raw = (box ? box.value : state.tvboxUrl).trim();
  state.tvboxUrl = raw;
  if (!/^https?:\/\//i.test(raw)) { message('请填写 http(s) 开头的 TVBox 配置地址。', 'err'); return; }
  // 统一规范化（中文域名 punycode / 中文路径 percent-encode），
  // 保证「解析入库」与「只下发 URL」两条路径得到同一个地址，不会存出两份源。
  let url;
  try { url = normalizeHttpUrl(raw); } catch (error) {
    message('配置地址不合法：' + error.message, 'err');
    return;
  }
  statusText('正在抓取 TVBox 配置…');
  try {
    const text = await fetchRemoteText(url);
    const decodedText = await decodeTvboxEncryptedText(text);
    let json = null;
    try { json = parseTvboxJson(decodedText); } catch (error) {
      // 保留解析器给出的具体原因（内容预览 / base64 失败等），别再吞成一句笼统提示。
      throw new Error(error && error.message ? error.message : '返回内容不是合法 TVBox 配置');
    }
    const sourceId = newLibraryId('vod');
    const seen = new Set();
    const seenIds = new Set();
    const names = [];
    let spiderJar = '';
    let spiderMd5 = '';
    const mergeSpider = (spider) => {
      if (spiderJar || !spider || !spider.jar) return;
      spiderJar = spider.jar;
      spiderMd5 = spider.md5 || '';
    };
    let sites = [];
    let skipped = 0;
    // parses 不属于单个源，但一份订阅里常带 4~10 个 jx 接口；网盘/盘搜站
    // 的播放全靠它们，导入时必须随站点一起入库。
    let parses = [];
    const seenParseUrls = new Set(arr(state.library.vod.parses).map((item) => item.url));
    const mergeParses = (list) => {
      for (const raw of arr(list)) {
        if (!isObj(raw)) continue;
        const link = String(raw.url == null ? '' : raw.url).trim();
        if (!/^https?:\/\//i.test(link) || seenParseUrls.has(link)) continue;
        if (parses.length >= MAX_VOD_PARSES) continue;
        seenParseUrls.add(link);
        parses.push({
          name: String(raw.name == null ? '' : raw.name).trim().slice(0, 64) || link,
          type: Number(raw.type) === 0 ? 0 : 1,
          url: link.slice(0, 1000),
        });
      }
    };
    const configs = collectTvboxConfigs(json, url);
    for (const cfg of configs) {
      if (cfg.name) names.push(cfg.name);
      mergeSpider(cfg.spider);
      mergeParses(cfg.parses);
      const part = tvboxSitesFrom(cfg.sites, sourceId, seen, seenIds, cfg.spider);
      sites = sites.concat(part.sites);
      skipped += part.skipped;
    }
    const subSet = new Set();
    for (const cfg of configs) for (const sub of cfg.urls) subSet.add(sub);
    // 多仓订阅常有 10+ 个族（每族一个 spider jar），截到 5 会让后半部分族
    // 的站点全部落到错误的 jar 上。
    const subUrls = [...subSet].slice(0, 12);
    // 聚合订阅里常有大量失效子线路，串行抓每条都要等云端 10s 超时，用户
    // 只会看到按钮「卡死」。改成小并发抓取，结果按原顺序合并，保证站点顺序稳定。
    const fetchSub = async (sub) => {
      try {
        // 子仓里的 ./ 相对路径要按「子仓自己的地址」解析，不能用主仓的 base。
        const subText = await fetchRemoteText(sub);
        const subJson = parseTvboxJson(await decodeTvboxEncryptedText(subText));
        return { ok: true, sub, configs: collectTvboxConfigs(subJson, sub) };
      } catch (error) {
        return { ok: false, sub, reason: String(error && error.message ? error.message : error) };
      }
    };
    const subResults = [];
    const SUB_BATCH = 4;
    for (let i = 0; i < subUrls.length; i += SUB_BATCH) {
      const end = Math.min(i + SUB_BATCH, subUrls.length);
      statusText('正在抓取子配置 ' + end + '/' + subUrls.length + '…');
      const batch = await Promise.all(subUrls.slice(i, end).map(fetchSub));
      subResults.push(...batch);
    }
    let subFailed = 0;
    let firstSubError = '';
    for (const item of subResults) {
      if (!item.ok) {
        subFailed += 1;
        if (!firstSubError) firstSubError = item.sub + '：' + item.reason;
        continue;
      }
      for (const cfg of item.configs) {
        if (cfg.name) names.push(cfg.name);
        mergeSpider(cfg.spider);
        mergeParses(cfg.parses);
        const part = tvboxSitesFrom(cfg.sites, sourceId, seen, seenIds, cfg.spider);
        sites = sites.concat(part.sites);
        skipped += part.skipped;
      }
    }
    // 与源级 jar 相同的站点级 jar 不重复下发（省流量；语义不变——终端
    // jarFor 对空 jar 会回退到源 jar）。
    for (const site of sites) {
      if (site.jar && site.jar === spiderJar) { site.jar = ''; site.jarMd5 = ''; }
    }
    statusText(state.deviceId ? '已连接（' + deviceLabel() + '）' : '已连接');
    if (!sites.length) {
      const why = '没有解析出可用站点（跳过 ' + skipped + ' 条），'
        + '可能不是标准 TVBox 配置，或 sites 的 api 都不合法';
      if (offerVodUrlOnlyFallback(why)) return;
      message(why + '。请确认 sites 里 api 以 http(s):// 或 csp_ 开头。', 'err');
      return;
    }
    if (!prepareVodSourceSlot(url)) return;
    const room = MAX_LIBRARY_VOD_SITES - arr(state.library.vod.sites).length;
    if (room <= 0) { message('资源库站点已达 ' + MAX_LIBRARY_VOD_SITES + ' 条上限，请先删除不用的源。', 'err'); return; }
    let dropped = 0;
    if (sites.length > room) { dropped = sites.length - room; sites = sites.slice(0, room); }
    const name = (readLibInput('tvbox-name').trim() || names[0]
      || sourceNameFromUrl(url)).slice(0, 64);
    const needJar = sites.filter((site) => /^csp_/i.test(String(site.api || ''))).length;
    const ownJarCount = sites.filter((site) => String(site.jar || '')).length;
    state.library.vod.sources.push({
      id: sourceId, name, url, jar: spiderJar,
      spiderMd5, spiderFlavor: 'fongmi',
      // 新源默认走云端解析；切到「终端直连」后终端会自己拉这份配置，
      // 云端已展开的站点仍随文档下发作为失败兜底。
      mode: 'parsed',
      siteCount: sites.length, addedAt: nowIso(), note: '',
    });
    state.library.vod.sites.push(...sites);
    state.library.vod.parses = arr(state.library.vod.parses).concat(parses).slice(0, MAX_VOD_PARSES);
    state.tvboxSummary = '已导入「' + name + '」：' + sites.length + ' 个站点'
      + (parses.length ? '，' + parses.length + ' 个 jx 解析接口' : '')
      + (spiderJar ? '，spider jar 已识别' + (spiderMd5 ? '（含 md5 校验）' : '') : '，未发现 spider jar')
      + (ownJarCount ? '，' + ownJarCount + ' 个站点带站点级/族 jar' : '')
      + (needJar && !spiderJar ? '，有 ' + needJar + ' 个 csp_ 站点会缺 jar' : '')
      + (skipped ? '，跳过 ' + skipped + ' 条（api 非法 / key 缺失或重复 / 超出单源 '
        + MAX_VOD_SITES_PER_SOURCE + ' 条上限）' : '')
      + (dropped ? '，超出资源库 ' + MAX_LIBRARY_VOD_SITES + ' 条上限丢弃 ' + dropped + ' 条' : '')
      + (subFailed ? '，子配置抓取失败 ' + subFailed + ' 个'
        + (firstSubError ? '（首个：' + firstSubError.slice(0, 120) + '）' : '') : '')
      + '。记得点「保存资源库」。';
    // 名称用过就清掉：下一个源重新起名，不会误带上一批的订阅名。
    state.tvboxName = '';
    markLibraryDirty();
    render();
    message(state.tvboxSummary, 'ok');
  } catch (error) {
    statusText(state.deviceId ? '已连接（' + deviceLabel() + '）' : '已连接');
    const why = String(error.message || error) + hintOf(error);
    // 最常见的「无法解析」就是云端代抓失败：给一条「不下发解析结果、
    // 只下发配置地址」的退路，别让这个源直接丢失。
    if (offerVodUrlOnlyFallback(why)) return;
    message('添加 TVBox 源失败：' + why, 'err');
  }
}

/** 把当前终端里的旧内联套餐搬进资源库（同名去重），再把 packageIds 指向库套餐。 */
function migrateInlinePackages() {
  if (!state.doc) { message('请先连接云端。', 'err'); return; }
  if (state.libraryState !== 'ready' || !state.library) {
    message('资源库不可用，暂时不能迁移。请先升级云端并「重新加载资源库」。', 'err');
    return;
  }
  const iptv = iptvSection();
  const inline = legacyInlinePackages(iptv);
  if (!inline.length) { message('当前配置里没有本地（旧）套餐。', 'err'); return; }
  const totalChannels = inline.reduce((sum, pkg) => sum + arr(pkg.channels).length, 0);
  if (!totalChannels) {
    message('读不到本地套餐的频道内容（服务端只返回了摘要）。请确认已「连接并加载」，或先升级云端再迁移。', 'err');
    return;
  }
  const map = new Map();
  let created = 0;
  let merged = 0;
  for (const pkg of inline) {
    const name = (String(pkg.name == null ? '' : pkg.name).trim() || '未命名套餐').slice(0, 64);
    const hit = arr(state.library.iptv.packages)
      .find((item) => String(item.name || '').trim() === name);
    if (hit) {
      const before = arr(hit.channels).length;
      hit.channels = mergeChannels(hit.channels, pkg.channels);
      if (hit.channels.length !== before) merged += 1;
      map.set(pkg.id, hit.id);
    } else {
      const id = newLibraryId('pkg');
      state.library.iptv.packages.push({
        id,
        name,
        sources: arr(pkg.sources).filter(Boolean),
        channels: clone(arr(pkg.channels)),
      });
      map.set(pkg.id, id);
      created += 1;
    }
  }
  const picked = arr(iptv.selectedPackageIds).map((id) => map.get(id)).filter(Boolean);
  if (!picked.length) for (const id of map.values()) picked.push(id);
  iptv.packageIds = [...new Set(picked)];
  const migratedIds = new Set(inline.map((pkg) => pkg.id));
  iptv.packages = arr(iptv.packages).filter((pkg) => !migratedIds.has(pkg.id));
  iptv.selectedPackageIds = [];
  markLibraryDirty();
  markDirty();
  render();
  message('已迁移 ' + inline.length + ' 个本地套餐到资源库（新建 ' + created
    + ' 个、合并 ' + merged + ' 个）。请先点「保存资源库」，再保存本终端配置。', 'ok');
}

/* ---------------- IPTV 套餐（两级分组）交互 ---------------- */

/** 新建套餐：默认带一个分组，来源取资源库第一条，省掉「先建空壳再点新增」。 */
function createPlanPackage(nameInput) {
  if (!state.library) { message('资源库尚未加载。', 'err'); return; }
  const packages = arr(state.library.iptv.packages);
  if (packages.length >= MAX_IPTV_PACKAGES) {
    message('资源库最多 ' + MAX_IPTV_PACKAGES + ' 个套餐，请先删除不用的套餐。', 'err');
    return;
  }
  const sources = arr(state.library.iptv.sources);
  const name = String(nameInput || '').trim().slice(0, 64) || ('套餐 ' + (packages.length + 1));
  const firstSource = sources.length ? sources[0].id : '';
  const pkg = {
    id: newLibraryId('pkg'),
    name,
    sources: firstSource ? [firstSource] : [],
    groups: [{
      id: newLibraryId('grp'),
      name: '分组 1',
      sourceId: firstSource,
      channels: [],
    }],
    channels: [],
  };
  packages.push(pkg);
  state.planPkgId = pkg.id;
  markLibraryDirty();
  render();
  message('已新建套餐「' + name + '」：先改分组名、选来源，再点「选择频道」。'
    + '完成后记得保存资源库。', 'ok');
}

function addPlanGroup(pkgId) {
  const pkg = planPackageById(pkgId);
  if (!pkg) return;
  if (!Array.isArray(pkg.groups)) pkg.groups = [];
  if (pkg.groups.length >= MAX_IPTV_GROUPS) {
    message('一个套餐最多 ' + MAX_IPTV_GROUPS + ' 个分组。', 'err');
    return;
  }
  const sources = arr(state.library.iptv.sources);
  pkg.groups.push({
    id: newLibraryId('grp'),
    name: '分组 ' + (pkg.groups.length + 1),
    sourceId: sources.length ? sources[0].id : '',
    channels: [],
  });
  syncPlanPackageSources(pkg);
  markLibraryDirty();
  render();
}

/** 分组的来源即套餐的来源：勾掉分组后自动收敛，不留悬空引用。 */
function syncPlanPackageSources(pkg) {
  const ids = [];
  for (const group of arr(pkg && pkg.groups)) {
    if (group.sourceId && !ids.includes(group.sourceId)) ids.push(group.sourceId);
  }
  pkg.sources = ids;
}

/** 给订阅源起个能认出来的名字；与「IPTV 源」页的名称字段是同一份数据。 */
function renameLibrarySource(id) {
  const src = arr(state.library && state.library.iptv && state.library.iptv.sources)
    .find((item) => item.id === id);
  if (!src) { message('这条来源已被删除，无法改名。', 'err'); return; }
  const next = window.prompt('给这条 IPTV 源起个名字（所有引用它的分组会同步显示）：',
    String(src.name || '').slice(0, 64));
  if (next === null) return;
  const name = next.trim().slice(0, 64) || sourceNameFromUrl(String(src.url || ''));
  src.name = name;
  markLibraryDirty();
  render();
  message('来源已改名为「' + name + '」，记得点「保存资源库」。', 'ok');
}

function deletePlanGroup(pkgId, groupId) {
  const pkg = planPackageById(pkgId);
  if (!pkg) return;
  const group = arr(pkg.groups).find((item) => item.id === groupId);
  if (!group) return;
  const count = arr(group.channels).length;
  if (!window.confirm('删除分组「' + (group.name || '未命名') + '」？'
    + (count ? '它下面的 ' + count + ' 个频道也会一起移除（源本身不受影响）。' : ''))) return;
  pkg.groups = arr(pkg.groups).filter((item) => item.id !== groupId);
  syncPlanPackageSources(pkg);
  markLibraryDirty();
  render();
}

/** 上移/下移：分组的次序就是终端频道列表里分组条的次序。 */
function movePlanGroup(pkgId, groupId, delta) {
  const pkg = planPackageById(pkgId);
  if (!pkg) return;
  const groups = arr(pkg.groups);
  const index = groups.findIndex((item) => item.id === groupId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= groups.length) return;
  const [moved] = groups.splice(index, 1);
  groups.splice(target, 0, moved);
  pkg.groups = groups;
  markLibraryDirty();
  render();
}

/**
 * 旧的一层结构 → 两级：按频道自带的分组名切。
 *
 * 老套餐的频道带着 M3U 的 group-title（导入时写进去的），所以能无损拆开；
 * 分组名重复的合并到一起，顺序沿用第一次出现的次序。来源只能挂第一个
 * （老数据没有「频道属于哪个源」的信息），用户可以逐组改。
 */
function splitPlanPackage(pkgId) {
  const pkg = planPackageById(pkgId);
  if (!pkg) return;
  const channels = arr(pkg.channels);
  if (!channels.length) { message('这个套餐没有可拆的频道。', 'err'); return; }
  const order = [];
  const buckets = new Map();
  for (const channel of channels) {
    const name = String(channel.group || '').trim() || '未分组';
    if (!buckets.has(name)) { buckets.set(name, []); order.push(name); }
    buckets.get(name).push(channel);
  }
  // 老套餐的 pkg.sources 存的是订阅 URL（契约层如此），必须换算成资源库里
  // 真正的 s_xxxxxxxx id 再写入分组：否则 sourceId 是 URL，下拉匹配不上 option
  // （显示回落成第一个源），且服务端按 LIB_SOURCE_ID_RE 校验时会把它置空。
  const firstSource = arr(pkg.sources).map((ref) => findLibrarySource(ref)).find(Boolean);
  const sourceId = firstSource ? firstSource.id : '';
  pkg.groups = order.map((name) => ({
    id: newLibraryId('grp'),
    name: name.slice(0, 32),
    sourceId,
    channels: buckets.get(name),
  }));
  pkg.channels = [];
  syncPlanPackageSources(pkg);
  markLibraryDirty();
  render();
  message('已拆成 ' + pkg.groups.length + ' 个分组。逐个确认来源与频道后保存资源库。', 'ok');
}

function onLibraryAction(button) {
  const kind = button.dataset.lib;
  if (kind === 'save-library') { saveLibrary(); return; }
  if (kind === 'reload-library') { reloadLibrary(); return; }
  if (kind === 'fetch-urls') { fetchLibraryUrls(); return; }
  if (kind === 'parse-text') { parseLibraryText(); return; }
  if (kind === 'clear-parse') { clearParseResult(); return; }
  if (kind === 'create-package') { createPackageFromParse(readLibInput('new-package-name')); return; }
  if (kind === 'append-package') { appendToPackage(); return; }
  if (kind === 'preview-package') {
    state.libPreviewId = state.libPreviewId === button.dataset.id ? '' : button.dataset.id;
    renderPanel();
    return;
  }
  if (kind === 'delete-package') { deleteLibraryPackage(button.dataset.id); return; }
  if (kind === 'delete-source') { deleteLibrarySource(button.dataset.id); return; }
  // ---- IPTV 套餐（两级分组） ----
  if (kind === 'create-plan') { createPlanPackage(readLibInput('new-plan-name')); return; }
  if (kind === 'select-plan') {
    state.planPkgId = button.dataset.id;
    renderPanel();
    return;
  }
  if (kind === 'rename-source') { renameLibrarySource(button.dataset.id); return; }
  if (kind === 'add-group') { addPlanGroup(button.dataset.plan); return; }
  if (kind === 'delete-group') { deletePlanGroup(button.dataset.plan, button.dataset.id); return; }
  if (kind === 'group-up') { movePlanGroup(button.dataset.plan, button.dataset.id, -1); return; }
  if (kind === 'group-down') { movePlanGroup(button.dataset.plan, button.dataset.id, 1); return; }
  if (kind === 'split-plan') { splitPlanPackage(button.dataset.plan); return; }
  if (kind === 'pick-channels') { openChannelPicker(button.dataset.plan, button.dataset.id); return; }
  if (kind === 'preview-plan') { openPlanPreview(button.dataset.id || button.dataset.plan); return; }
  if (kind === 'add-vod-source') { addVodSource(); return; }
  if (kind === 'add-vod-source-url') { addVodSourceUrlOnly(); return; }
  if (kind === 'toggle-vod-sites') {
    const id = button.dataset.id;
    state.vodOpenSource = state.vodOpenSource === id ? '' : id;
    render();
    return;
  }
  if (kind === 'delete-vod-source') { deleteVodSource(button.dataset.id); return; }
  if (kind === 'set-default-site') { setVodDefaultSite(button.dataset.id); return; }
  if (kind === 'clear-vod-orphan-sites') { clearVodOrphanSites(); return; }
  if (kind === 'migrate-inline') { migrateInlinePackages(); return; }
  // ---- 在线更新版本库 ----
  if (kind === 'add-update') { addUpdateEntry(); return; }
  if (kind === 'delete-update') { deleteUpdateEntry(button.dataset.id); return; }
  if (kind === 'pick-update-apk') { uploadUpdateApk(button.dataset.abi); return; }
  if (kind === 'clear-update-file') { clearUpdateFile(button.dataset.abi); return; }
}

/** 在线更新新建表单：只写 state 不重绘，否则输入框会失焦。 */
function onUpdateFormInput(target) {
  const field = target.dataset.updInput;
  if (field) {
    state.updForm[field] = target.value;
    return true;
  }
  const abi = target.dataset.updUrl;
  if (abi) {
    state.updForm.urls[abi] = target.value.trim();
    return true;
  }
  return false;
}

/** 移除刚上传的文件：连同 Blob 里的对象一起删掉，别白占额度。 */
async function clearUpdateFile(abi) {
  const file = state.updForm.files && state.updForm.files[abi];
  if (!file || !file.key) return;
  state.updForm.files[abi] = null;
  render();
  try {
    await request('/api/update/apk', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'delete', key: file.key }),
    });
    toast('已移除并删除云端文件');
  } catch (error) {
    message('已从表单移除，但云端文件没删掉：' + error.message + hintOf(error), 'err');
  }
}

/**
 * 网盘凭证输入：prefsFile 直接写，entries 是一段 JSON 文本。
 *
 * 输入过程中可能是半截 JSON，解析失败就不动模型——等服务端在保存时给出
 * 明确报错，而不是在这里把用户敲到一半的内容清空。
 */
/* ---------------- 网盘账号库（云端扫码 + 下发引用） ---------------- */

function panAccounts() {
  return arr(state.pan && state.pan.accounts);
}

function providerMeta(id) {
  return arr(state.panProviders).find((item) => item.id === id) || null;
}

/** 网盘清单可能还没加载完（账号先到），退回用 id 当名字。 */
function providerName(id) {
  const meta = providerMeta(id);
  return meta ? meta.name : (id || '自定义');
}

async function loadPan(force) {
  syncConnection();
  if (!state.base) return;
  if (state.panState === 'loading' && !force) return;
  state.panState = 'loading';
  try {
    const data = await request('/api/pan');
    if (!isObj(data) || !Array.isArray(data.accounts)) {
      state.pan = null;
      state.panState = 'unsupported';
      return;
    }
    state.pan = data;
    state.panProviders = arr(data.providers);
    state.panCrypto = String(data.crypto || '');
    state.panState = 'ready';
    state.panError = '';
    // 账号被删后残留的明文缓存一并清掉，避免「显示」按钮还挂着旧值。
    const known = new Set(arr(data.accounts).map((item) => item.id));
    Object.keys(state.panReveal).forEach((id) => { if (!known.has(id)) delete state.panReveal[id]; });
  } catch (error) {
    state.pan = null;
    state.panError = error.message + (error.status === 401 ? '（请检查登录状态）' : '');
    state.panState = error.status === 404 || error.status === 405 ? 'unsupported' : 'error';
  }
}

/** 扫码内容 → data URL。二维码库是本地的（构建时内联），不联网。 */
function qrDataUrl(text) {
  if (typeof qrcode !== 'function') return '';
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createDataURL(6, 8);
  } catch (_) {
    return '';
  }
}

function panStatusBadge(account) {
  if (account.status === 'ok') return '<span class="badge">有效</span>';
  if (account.status === 'invalid') {
    return '<span class="badge off" title="' + esc(account.statusMessage || '')
      + '">已失效</span>';
  }
  return '<span class="badge warn" title="还没有用网盘接口校验过">未测试</span>';
}

/** 校验结论放在状态列：结果 + 网盘给的原因 + 最近一次通过的时间。 */
function panStatusDetail(account) {
  let text = '';
  if (account.status === 'ok') text = '测试通过';
  else if (account.status === 'invalid') text = account.statusMessage || 'Cookie 已失效';
  if (account.verifiedAt) text += (text ? ' · ' : '') + '通过于 ' + formatWhen(account.verifiedAt);
  if (!text) text = '尚未测试';
  // 「云端测试通过」和「终端能用」是两个判定：云端走的是网盘开放接口，
  // 终端走的是 jar 内部的 key。键名没在真机确认过时，前者过了后者照样报未配置，
  // 不写出来用户会一直以为「显示有效=已经成功」。
  const meta = providerMeta(account.provider);
  const unverifiedKey = !!meta && meta.verified !== true;
  const title = unverifiedKey
    ? text + '\n注意：这个网盘的 prefs 键名还没在真机确认过。'
      + '云端接口通过只代表 Cookie 本身有效；终端仍可能报「还没有配置 … Cookie」，'
      + '这时要用「手填 ④ 导出凭证」拿到 jar 真正读的键名。'
    : text;
  const cls = account.status === 'ok' ? '' : (account.status === 'invalid' ? ' err' : '');
  return '<span class="pan-check' + cls + '" title="' + esc(title) + '">' + esc(text)
    + (unverifiedKey ? '<b class="pan-keyflag">键名未验证</b>' : '') + '</span>';
}

function panLoginState(login) {
  if (!login) return '';
  if (login.status === 'confirmed') return '已登录，正在保存…';
  if (login.status === 'scanned') return '已扫码，请在手机上点「确认登录」';
  if (login.status === 'error') return login.message || '登录失败';
  if (login.status === 'expired') return login.message || '二维码已过期';
  if (login.status === 'starting') return '正在向网盘申请二维码…';
  return '等待扫码…';
}

function renderPanLogin() {
  const mask = $('panLogin');
  const host = $('panLoginCard');
  if (!mask || !host) return;
  const login = state.panLogin;
  if (!login) {
    mask.hidden = true;
    host.innerHTML = '';
    return;
  }
  mask.hidden = false;
  let qr = '';
  if (login.qr && login.qr.type === 'content') {
    const url = qrDataUrl(login.qr.content);
    qr = url
      ? '<img class="pan-qr-img" alt="扫码登录二维码" src="' + url + '">'
      : '<p class="muted">二维码生成失败，请在手机上打开：<br><code>'
        + esc(login.qr.content) + '</code></p>';
  } else if (login.qr && login.qr.type === 'image') {
    qr = '<img class="pan-qr-img" alt="扫码登录二维码" src="' + esc(login.qr.url) + '">';
  } else {
    qr = '<p class="muted">这个网盘没有返回二维码。</p>';
  }
  const dead = login.status === 'error' || login.status === 'expired';
  const debug = arr(login.debug);
  const debugHtml = debug.length
    ? '<details class="pan-debug"><summary>接口原始返回（排查用）</summary><pre>'
      + esc(debug.map((item) => `[${item.step}] HTTP ${item.status}\n${item.body || ''}`).join('\n\n'))
      + '</pre></details>'
    : '';
  // 轮询期间的原始返回直接摊在明面上：之前就是把它折叠起来，才让
  // 「client_id 漏传 → 恒返回 Token Not Found」这种问题看起来像「一直在等」。
  const last = debug.length ? debug[debug.length - 1] : null;
  const trace = (login.status === 'wait' && last)
    ? '<p class="meta pan-trace">最近一次轮询：HTTP ' + esc(String(last.status))
      + ' · ' + esc(String(last.body || '').slice(0, 140)) + '</p>'
    : '';
  host.innerHTML = '<h2>扫码登录 · ' + esc(login.name || providerName(login.provider)) + '</h2>'
    + '<p class="meta">' + esc(login.tip || '') + '</p>'
    // 二维码作废后还挂在屏幕上只会让人白扫一次，直接收起来换成「重新扫码」。
    + (dead ? '' : '<div class="pan-qr">' + qr + '</div>')
    + '<p class="pan-login-state' + (login.status === 'error' ? ' err' : '') + '">'
    + esc(panLoginState(login)) + '</p>'
    + trace
    + debugHtml
    + '<p class="hint">扫码只拿到「登录态」（Cookie），不会保存网盘账号密码。'
    + '拿到后立刻加密存进云端账号库，编辑器默认看不到明文。</p>'
    + '<div class="toolbar">'
    + (dead ? '<button class="primary" data-pan="login-restart">重新扫码</button>' : '')
    + (debug.length ? '<button class="ghost" data-pan="copy-debug">复制排查信息</button>' : '')
    + '<button class="ghost" data-pan="login-cancel">关闭</button></div>';
}

function stopPanPolling() {
  if (state.panLoginTimer) {
    window.clearInterval(state.panLoginTimer);
    state.panLoginTimer = 0;
  }
  // 停止轮询时顺手释放重入锁，否则重新扫码的第一轮会被上一轮的锁挡住。
  state.panLoginBusy = false;
}

async function startPanLogin() {
  const provider = state.panForm.provider || 'quark';
  const meta = providerMeta(provider);
  if (meta && !meta.qr) {
    message(providerName(provider) + ' 暂不支持云端扫码，请用「手工填写 Cookie」。', 'err');
    return;
  }
  stopPanPolling();
  state.panLogin = { provider, name: providerName(provider), status: 'starting', tip: '', qr: null, debug: [] };
  renderPanLogin();
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({
        action: 'login-start',
        provider,
        label: state.panForm.label,
        prefsFile: state.panForm.prefsFile || (meta && meta.prefsFile) || '',
        keys: parsePanKeys(state.panForm.keys || ((meta && meta.keys) || []).join(',')),
        // 有 editId 表示「重新扫码刷新这个账号」，服务端会覆盖而不是新增。
        accountId: state.panForm.editId || '',
      }),
    });
    state.panLogin = {
      sessionId: data.sessionId,
      provider: data.provider || provider,
      name: data.name || providerName(provider),
      qr: data.qr || null,
      tip: data.tip || '',
      status: 'wait',
      message: '',
      debug: arr(data.debug),
      expiresAt: data.expiresAt,
    };
    renderPanLogin();
    state.panLoginTimer = window.setInterval(pollPanLogin, 2500);
  } catch (error) {
    state.panLogin = {
      provider, name: providerName(provider), status: 'error', qr: null,
      message: error.message + hintOf(error), debug: arr(error.data && error.data.debug),
    };
    renderPanLogin();
  }
}

async function pollPanLogin() {
  const login = state.panLogin;
  if (!login || !login.sessionId) return;
  // 换票要连打好几个请求，单次轮询可能超过 2.5 秒的间隔；不防重入会并发换票。
  if (state.panLoginBusy) return;
  if (login.expiresAt && Date.parse(login.expiresAt) < Date.now()) {
    stopPanPolling();
    state.panLogin = { ...login, status: 'expired' };
    renderPanLogin();
    return;
  }
  state.panLoginBusy = true;
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'login-poll', sessionId: login.sessionId }),
    });
    if (!state.panLogin || state.panLogin.sessionId !== login.sessionId) return;
    if (data.status === 'confirmed') {
      stopPanPolling();
      state.panLogin = { ...state.panLogin, status: 'confirmed', debug: arr(data.debug) };
      renderPanLogin();
      const name = (data.account && data.account.label) || '网盘账号';
      state.panForm.editId = '';
      state.panForm.editLabel = '';
      await loadPan(true);
      toast('已保存：' + name);
      message('「' + name + '」' + (data.updated ? '凭据已更新' : '登录成功')
        + '，已加密存进云端。'
        + '到「套餐管理」或「终端管理」里勾选它，终端下次同步就会带上。', 'ok');
      window.setTimeout(() => closePanLogin(), 1200);
      render();
      return;
    }
    // error / expired 都是终态：服务端已丢弃本次扫码会话，再轮询只会重复报错。
    if (data.status === 'error' || data.status === 'expired') stopPanPolling();
    state.panLogin = {
      ...state.panLogin,
      status: data.status || 'wait',
      message: data.message || '',
      debug: arr(data.debug).length ? arr(data.debug) : state.panLogin.debug,
    };
    renderPanLogin();
  } catch (error) {
    state.panLogin = { ...state.panLogin, status: 'error', message: error.message };
    renderPanLogin();
  } finally {
    state.panLoginBusy = false;
  }
}

async function closePanLogin() {
  const login = state.panLogin;
  stopPanPolling();
  state.panLogin = null;
  renderPanLogin();
  // 「重新扫码刷新某个账号」的上下文只对这一次扫码有效，关掉就复位。
  // 不复位的话，下次点「扫码登录」会莫名其妙覆盖掉上一次那个账号。
  if (state.panForm.editId) {
    state.panForm.editId = '';
    state.panForm.editLabel = '';
    render();
  }
  if (login && login.sessionId && login.status !== 'confirmed') {
    // 尽力而为：取消会话，别在 KV 里留一个 10 分钟的空壳。
    try {
      await request('/api/pan', {
        method: 'POST', write: true,
        body: JSON.stringify({ action: 'cancel', sessionId: login.sessionId }),
      });
    } catch (_) { /* 无所谓 */ }
  }
}

function parsePanKeys(raw) {
  return String(raw || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 手工填写时，跟着网盘类型带出预置的 prefs 文件名与键名。 */
function applyProviderDefaults(provider) {
  const meta = providerMeta(provider);
  state.panForm.provider = provider;
  state.panForm.prefsFile = meta ? (meta.prefsFile || '') : '';
  state.panForm.keys = meta ? arr(meta.keys).join(',') : '';
}

/** 自动校验状态条：显示开关、上次结果与「去通知设置」入口。 */
function panAutoBarHtml() {
  const notify = state.notify;
  const settings = (notify && notify.settings) || {};
  const enabled = settings.autoCheck !== false;
  const minutes = Number(settings.intervalMinutes) || 60;
  const last = state.panAutoResult;
  let summary = '';
  if (last) {
    summary = '上次自动测试：' + esc(formatWhen(last.checkedAt))
      + ' · ' + esc(last.total) + ' 个账号';
    if (last.invalid) summary += ' · <b class="err">' + esc(last.invalid) + ' 个已失效</b>';
  }
  return '<div class="pan-auto-bar">'
    + '<span class="badge' + (enabled ? '' : ' warn') + '">'
    + (enabled ? '自动测试：开' : '自动测试：关') + '</span>'
    + '<span class="meta">每 ' + esc(minutes) + ' 分钟检查一次；失效推通知'
    + (settings.notifyOnInvalid === false ? '（已关闭）' : '') + '</span>'
    + (summary ? '<span class="meta">' + summary + '</span>' : '')
    + '<button class="tiny" data-pan="goto-notify">通知设置</button>'
    + '</div>';
}

function renderPanLibrary() {
  if (state.panState === 'unsupported') {
    return '<h2>网盘配置</h2>' + libraryUnsupportedHtml();
  }
  const accounts = panAccounts();
  const providers = arr(state.panProviders);
  const form = state.panForm;
  const cryptoNote = state.panCrypto === 'aes-256-gcm'
    ? '凭据以 <b>AES-256-GCM</b> 加密存储（密钥来自服务端环境变量 / 读写令牌）。'
    : '当前运行时不支持 WebCrypto，凭据只做了 base64 混淆——请勿在共享环境长期保存。';

  const rows = accounts.map((account) => {
    const reveal = state.panReveal[account.id];
    const keys = arr(account.entries).map((item) => item.key);
    const fields = arr(account.cookieFields);
    // UC 只做手工填 Cookie：从浏览器复制时很容易漏掉 __puus（网页登录票据），
    // 只剩接口用的 cToken——云端校验能过，jar 走网页接口却判未登录。
    const missUcAuth = account.provider === 'uc' && fields.length
      && !fields.includes('__puus');
    const values = reveal
      ? '<tr class="lib-expand-row"><td colspan="5"><div class="pan-reveal"><p class="meta">'
        + esc(account.prefsFile) + '</p><textarea rows="' + Math.min(6, keys.length + 1)
        + '" readonly style="width:100%;font-family:monospace">'
        + esc(arr(reveal).map((item) => `${item.key}=${item.value}`).join('\n'))
        + '</textarea></div></td></tr>'
      : '';
    return '<tr>'
      + '<td><input class="lib-input" data-pan-input="label" data-id="' + esc(account.id)
      + '" value="' + esc(account.label || '') + '">'
      + (account.nickname ? '<br><span class="meta">账号：' + esc(account.nickname) + '</span>' : '')
      + '</td>'
      + '<td>' + esc(providerName(account.provider)) + '</td>'
      + '<td><code>' + esc(account.prefsFile) + '</code><br><span class="meta">'
      + esc(keys.join(' / ')) + '</span>'
      + (fields.length
        ? '<br><span class="meta">Cookie 字段：' + esc(fields.join('、')) + '</span>' : '')
      + (missUcAuth
        ? '<br><span class="meta pan-warn">缺 __puus（网页登录票据），jar 可能判定未登录</span>' : '')
      + '</td>'
      + '<td>' + panStatusBadge(account) + '<br>' + panStatusDetail(account) + '</td>'
      + '<td class="pan-actions">'
      + '<button class="tiny" data-pan="check" data-id="' + esc(account.id) + '">'
      + (state.panChecking === account.id ? '测试中…' : '测试有效性') + '</button>'
      + '<button class="tiny" data-pan="edit" data-id="' + esc(account.id) + '">'
      + '编辑</button>'
      + (providerMeta(account.provider) && providerMeta(account.provider).qr
        ? '<button class="tiny" data-pan="rescan" data-id="' + esc(account.id) + '">'
          + '重新扫码</button>'
        : '')
      + '<button class="tiny" data-pan="' + (reveal ? 'hide' : 'reveal') + '" data-id="'
      + esc(account.id) + '">' + (reveal ? '隐藏' : '显示') + '</button>'
      + '<button class="tiny danger" data-pan="delete" data-id="' + esc(account.id)
      + '">删除</button>'
      + '</td></tr>' + values;
  }).join('');

  const providerOptions = providers.map((item) =>
    '<option value="' + esc(item.id) + '"' + (form.provider === item.id ? ' selected' : '') + '>'
    + esc(item.name) + (item.qr ? '' : '（仅手工）')
    + (item.experimental ? ' · 实验' : '') + '</option>').join('');
  const meta = providerMeta(form.provider);

  return '<h2>网盘配置（' + accounts.length + ' 个账号）</h2>'
    + '<p class="hint">在这里扫码一次，就能让所有引用它的终端免登录播放网盘片源。'
    + '扫码只拿登录态（Cookie），不保存账号密码；' + cryptoNote
    + '<br>账号加好后，到 <b>套餐管理 → TVBox/网盘</b> 或 <b>终端管理 → 网盘凭证下发</b> 里勾选，'
    + '终端下次同步即生效（约 3 分钟，或在影音页点「重新获取配置」立即拉取）。</p>'
    + '<div class="toolbar">'
    + '<button class="ghost" data-pan="refresh">刷新账号库</button>'
    + '<button class="ghost" data-pan="check-all"'
    + (state.panAutoBusy ? ' disabled' : '')
    + '>' + (state.panAutoBusy ? '校验中…' : '立即测试全部') + '</button>'
    + '<span class="meta">上限 ' + esc((state.pan && state.pan.maxAccounts) || 20) + ' 个</span>'
    + '</div>'
    + panAutoBarHtml()

    + '<h3>添加网盘</h3>'
    + '<div class="toolbar">'
    + '<select class="lib-input" data-pan-input="provider">' + providerOptions + '</select>'
    + '<input class="lib-input" data-pan-input="label" placeholder="备注名（可空，如「家里夸克」）"'
    + ' value="' + esc(form.label) + '">'
    + '<button class="primary" data-pan="login-start"'
    + (meta && !meta.qr ? ' disabled title="该网盘只支持手工填写"' : '') + '>扫码登录</button>'
    + '<button class="ghost" data-pan="manual-toggle">'
    + (state.panManualOpen ? '收起手工填写' : '手工填写 Cookie') + '</button>'
    + '</div>'
    + (meta && meta.hint ? '<p class="hint">' + esc(meta.hint) + '</p>' : '')
    + (state.panManualOpen ? panManualForm(form, meta) : '')

    + '<h3>账号列表（' + accounts.length + '）</h3>'
    + (accounts.length
      ? '<table class="device-table lib-table"><thead><tr><th>名称</th><th>网盘</th>'
        + '<th>写入位置</th><th>状态</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>'
      : '<p class="muted">还没有账号。选一个网盘点「扫码登录」，或用「手工填写 Cookie」。</p>')
    + '<p class="hint">「校验」会用网盘自己的接口试一次 Cookie：'
    + '夸克 / 115 / 百度能给出结论，其它网盘只能靠终端实测。'
    + 'Cookie 过期（常见于在手机上退出登录、或同账号在多处反复登录）时，重新扫码即可。</p>';
}

/** 手工填写的图文教程：三个框分别是什么、Cookie 具体从哪一步复制。 */
function panManualGuide(meta) {
  const loginUrl = meta && meta.loginUrl ? meta.loginUrl : '';
  const cookieNames = meta && meta.cookieNames ? meta.cookieNames : '';
  const prefsFile = meta && meta.prefsFile ? meta.prefsFile : '';
  const keys = meta ? arr(meta.keys).join('、') : '';
  const providerName2 = meta ? meta.name : '这个网盘';
  return '<div class="pan-guide-box">'
    + '<p class="pan-guide-title">手工填写教程 · ' + esc(providerName2) + '</p>'

    + '<details class="pan-guide" open><summary>① prefs 文件名 —— 写到 Android 的哪个文件里</summary>'
    + '<p>Android 应用把设置存在 <code>/data/data/包名/shared_prefs/</code> 下的 xml 文件里，'
    + 'jar 就是从这个目录读网盘登录态的。所以这一栏填的是<b>文件名</b>，要带 <code>.xml</code>。</p>'
    + '<ul><li>选好「网盘类型」后已经自动填好' + (prefsFile ? '（<code>' + esc(prefsFile)
      + '</code>）' : '') + '，通常不用改。</li>'
    + '<li>不确定是哪一个？终端 → 影音页「诊断」→「扫描宿主存储」，'
    + '会列出 <code>shared_prefs</code> 里所有文件名和里面的键。</li>'
    + '<li>加固 jar 自己用的是 <code>NewWexFnw_preferences.xml</code>（里面有 '
    + '<code>wex_quark_cookie</code>、<code>wex_guazi_token</code> 这些）。'
    + '旧配置里指向别的文件、键名写成 <code>wx_…</code> 也没关系：'
    + '下发时会自动镜像一份 <code>wex_…</code> 到 jar 的文件，不用手改。</li></ul></details>'

    + '<details class="pan-guide"><summary>② 键名 —— 那个文件里的「哪一行」</summary>'
    + '<p>一个 xml 里有很多键，这里要填 jar 真正读取的那一条。</p>'
    + (meta && meta.verified !== true
      ? '<p class="pan-guide-warn"><b>这个网盘的键名还没拿到终端回执。</b>'
        + '预设值按 jar 自己的 <code>wex_&lt;网盘&gt;_cookie</code> 命名 —— '
        + '真机 prefs 里 <code>wex_quark_cookie</code>、<code>wex_guazi_token</code> '
        + '就是这个规律。云端点「测试」通过只证明 Cookie 本身有效，不代表 jar 会读这个键；'
        + '若终端仍报「还没有配置 … Cookie」，请用诊断页「导出网盘凭证」拿真实键名（见 ④）。</p>'
      : '')
    + '<ul><li><b>它和浏览器里看到的 Cookie 名不是一回事。</b>'
    + '浏览器里是 <code>__pus</code>、<code>BDUSS</code> 这种；这里要填 jar 内部的键名'
    + (keys ? '（' + esc(providerName2) + ' 预设是 <code>' + esc(keys) + '</code>）' : '')
    + '。</li>'
    + '<li>填错不会弄坏任何东西，只是不生效 —— 大胆试。</li>'
    + '<li>可以一次填多个（逗号分隔），同一份值会写进每个键。猜不准时就用这招：'
    + 'jar 只读它自己那一个，多写无害。</li>'
    + '<li><b>例外</b>：像「瓜子」这种每个键的值都不一样的，不能用逗号，'
    + '要改用下面的 JSON 方式逐键填写。</li>'
    + '<li>怎么确认：终端诊断页「扫描宿主存储」里能看到真实键名。</li></ul></details>'

    + '<details class="pan-guide"><summary>③ Cookie / 凭证值 —— 从浏览器复制（最常见的一步）</summary>'
    + '<ol>'
    + '<li>电脑浏览器打开 ' + (loginUrl
      ? '<a href="' + esc(loginUrl) + '" target="_blank" rel="noopener">' + esc(loginUrl) + '</a>'
      : '该网盘网页版')
    + '，用<b>要下发到电视的那个账号</b>登录</li>'
    + '<li>按 <code>F12</code>（或右键 → 检查）打开开发者工具，切到 <b>Network / 网络</b></li>'
    + '<li>刷新页面，在请求列表里随便点一条</li>'
    + '<li>右侧 <b>Headers</b> → <b>Request Headers</b> → 找到 <code>Cookie:</code> 那一行</li>'
    + '<li>复制 <code>Cookie:</code> <b>冒号后面</b>的整串，粘到下面的输入框</li>'
    + '</ol>'
    + '<p class="meta">怎么判断复制全了：'
    + (cookieNames ? '串里应该能看到 <code>' + esc(cookieNames) + '</code>。' : '')
    + '三个常见错误 ——'
    + '① 把 <code>Cookie:</code> 前缀也复制进去了（要去掉）；'
    + '② 复制成多行（把换行删掉，或用分号连接）；'
    + '③ 复制了 Response Headers 里的 <code>set-cookie</code>（那是服务端写的，不是你的登录态）。'
    + '</p></details>'

    + '<details class="pan-guide"><summary>④ 更省事：让终端把凭证导出成 JSON</summary>'
    + '<p>如果这个账号在某台终端上已经登录过，直接导出比手抄可靠得多：</p>'
    + '<ol><li>终端 → 影音页 →「诊断」→ 底部「导出网盘凭证」</li>'
    + '<li>结果自动进剪贴板，形如 <code>{"prefsFile":"…","entries":[{"key":"…","value":"…"}]}</code></li>'
    + '<li>把它整个粘到下面第 ③ 个框里就行 —— 文件名和键值会<b>直接从 JSON 里读</b>，'
    + '上面两栏留空也不影响保存</li></ol>'
    + '<p class="meta">这条路径连「每个键不同值」都能正确写入，是最稳的方式。</p></details>'
    + '</div>';
}

function panManualForm(form, meta) {
  const editing = !!form.editId;
  const banner = editing
    ? '<div class="pan-edit-note"><b>正在编辑「' + esc(form.editLabel || form.editId)
      + '」</b> —— 改完点「保存修改」会覆盖原来那份凭据（账号名与引用关系不变）。'
      + '<button class="tiny ghost" data-pan="manual-cancel">取消编辑</button></div>'
    : '';
  return '<div class="pan-manual">' + banner + panManualGuide(meta)
    + '<label class="df-field"><span>prefs 文件名（shared_prefs 目录下，要带 .xml）</span>'
    + '<input type="text" data-pan-input="prefsFile" value="' + esc(form.prefsFile)
    + '" placeholder="NewWexFnw_preferences.xml"></label>'
    + '<label class="df-field"><span>键名（多个用逗号分隔，同一份值会写进每个键）</span>'
    + '<input type="text" data-pan-input="keys" value="' + esc(form.keys)
    + '" placeholder="wex_ucpan_cookie"></label>'
    + '<label class="df-field"><span>Cookie / 凭证值（也可以直接粘终端导出的 JSON）</span>'
    + '<textarea rows="4" data-pan-input="cookie" style="font-family:monospace"'
    + ' placeholder="__pus=...; __puus=...">' + esc(form.cookie) + '</textarea></label>'
    + '<p class="meta">粘的是 <code>{"prefsFile":…,"entries":[…]}</code> 形式时，'
    + '会按里面的键值逐条写入（推荐用于多键网盘）。'
    + (meta && meta.experimental ? '<br>该网盘为实验支持，扫码拿不到就走这条路。' : '') + '</p>'
    + '<div class="toolbar"><button class="primary" data-pan="manual-save">'
    + (editing ? '保存修改' : '保存账号') + '</button>'
    + (editing ? '' : '<button class="ghost" data-pan="manual-toggle">收起</button>')
    + '</div></div>';
}

/** 解析终端「导出网盘凭证」生成的 JSON；不是 JSON 就返回 null。 */
function importPanExport(raw) {
  const text = String(raw || '').trim();
  if (!text.startsWith('{')) return null;
  try {
    const doc = JSON.parse(text);
    const prefsFile = String(doc.prefsFile || '').trim();
    const entries = arr(doc.entries)
      .filter((item) => item && String(item.key || '').trim())
      .map((item) => ({ key: String(item.key).trim(), value: String(item.value || '') }));
    if (!prefsFile || !entries.length) return null;
    return { prefsFile, entries };
  } catch (_) {
    return null;
  }
}

function onPanFormInput(target) {
  const kind = target.dataset.panInput;
  const id = target.dataset.id || '';
  // 同一个 `prefsFile` 标签在「手工添加表单」和「内联凭证（高级）」里都出现，
  // 靠 scope 区分，否则内联值会被写进表单状态、文档永远拿不到。
  const scope = target.dataset.panScope || 'form';
  if (kind === 'label' && id) {
    // 账号重命名：直接改库（低频操作，不必再点保存）。
    const account = panAccounts().find((item) => item.id === id);
    if (account) account.label = String(target.value || '').trim().slice(0, 60);
    return;
  }
  if (scope === 'inline') {
    if (!state.doc || !isObj(state.doc.sections)) return;
    if (!isObj(state.doc.sections.pan)) {
      state.doc.sections.pan = {
        managed: false, accountIds: [], targets: [], prefsFile: '', entries: [],
      };
    }
    const pan = state.doc.sections.pan;
    if (kind === 'prefsFile') {
      pan.prefsFile = String(target.value || '').trim().slice(0, 64);
      pan.managed = true;
      markDirty();
      return;
    }
    if (kind === 'entries') {
      try {
        const parsed = JSON.parse(target.value || '[]');
        if (!Array.isArray(parsed)) return;
        pan.entries = parsed
          .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
          .map((item) => ({
            key: String(item.key == null ? '' : item.key),
            value: String(item.value == null ? '' : item.value),
          }));
        // 有内容就顺手打开「云端接管本节」，少一个「填了却没生效」的坑。
        if (pan.entries.length || pan.prefsFile) pan.managed = true;
        markDirty();
      } catch (_) { /* 半截 JSON：等服务端保存时再报错 */ }
    }
    return;
  }
  if (kind === 'provider') {
    applyProviderDefaults(target.value);
    render();
    return;
  }
  if (kind === 'label') {
    state.panForm.label = String(target.value || '').trim().slice(0, 60);
    return;
  }
  if (kind === 'prefsFile' || kind === 'keys' || kind === 'cookie') {
    state.panForm[kind] = target.value;
  }
}

/* ---------------- 网盘账号库：操作 ---------------- */

async function savePanManual() {
  const form = state.panForm;
  // 粘的是终端导出的 JSON 时，按里面的键值逐条写（多键网盘只能用这条路）。
  const imported = importPanExport(form.cookie);
  let prefsFile = String(form.prefsFile || '').trim();
  let entries = [];
  if (imported) {
    prefsFile = prefsFile || imported.prefsFile;
    entries = imported.entries;
  } else {
    const keys = parsePanKeys(form.keys);
    if (!prefsFile) { message('请先填 prefs 文件名（例如 NewWexFnw_preferences.xml）。', 'err'); return; }
    if (!keys.length) { message('请填至少一个键名（例如 wx_quark_cookie）。', 'err'); return; }
    const value = String(form.cookie || '').trim();
    if (!value) { message('请粘贴 Cookie 值。', 'err'); return; }
    entries = keys.map((key) => ({ key, value }));
  }
  const editing = !!form.editId;
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({
        action: 'save',
        account: {
          id: form.editId || undefined,
          provider: form.provider,
          label: form.label,
          prefsFile,
          entries,
          status: 'unverified',
        },
      }),
    });
    const savedId = data.account && data.account.id;
    const name = (data.account && data.account.label) || '网盘账号';
    state.panForm.cookie = '';
    state.panForm.editId = '';
    state.panForm.editLabel = '';
    state.panManualOpen = false;
    // 存完立刻用网盘自己的接口试一次：用户最关心的就是「这份 Cookie 还能不能用」。
    const check = savedId ? await runPanCheck(savedId) : null;
    await loadPan(true);
    render();
    if (check && check.unsupported) {
      message('已' + (editing ? '更新' : '保存') + '「' + name + '」。该网盘没有云端校验接口，'
        + '请到「套餐管理 / 终端管理」里勾选它，再到终端上打开一个网盘片源实测。', 'ok');
    } else if (check && check.ok) {
      message('已' + (editing ? '更新' : '保存') + '「' + name + '」，测试通过'
        + (check.nickname ? '，账号：' + check.nickname : '') + '。'
        + '到套餐管理 / 终端管理里勾选它即可下发。', 'ok');
    } else {
      message('已' + (editing ? '更新' : '保存') + '「' + name + '」，但测试没通过：'
        + ((check && check.message) || '网盘返回未登录')
        + '\n\n多半是 Cookie 没复制全或已过期，可以点列表里的「编辑」重填，或改用「重新扫码」。', 'err');
    }
  } catch (error) {
    message('保存失败：' + error.message + hintOf(error), 'err');
  }
}

/** 用网盘自己的接口验一次 Cookie：返回 {ok, nickname, message, unsupported}。 */
async function runPanCheck(id) {
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'check', id }),
    });
    if (data.unsupported) return { unsupported: true, ok: false, message: '' };
    return {
      ok: !!data.ok,
      nickname: data.nickname || '',
      message: data.message || '',
    };
  } catch (error) {
    return { ok: false, message: error.message };
  }
}

/** 编辑已有账号：读出明文、回填表单，保存时带 id 覆盖。 */
async function editPanAccount(id) {
  const account = panAccounts().find((item) => item.id === id);
  if (!account) return;
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'reveal', id }),
    });
    const full = arr(data.accounts)[0];
    const entries = arr(full && full.entries).map((item) => ({
      key: String(item.key || ''), value: String(item.value || ''),
    }));
    if (!entries.length) {
      message('这个账号读不出凭据（可能是旧密钥加密的），请改用「重新扫码」或重填 Cookie。', 'err');
    }
    // 每个键值不同时用 JSON 预填，避免「一份值覆盖所有键」把它写坏。
    const distinct = new Set(entries.map((item) => item.value));
    const multi = entries.length > 1 && distinct.size > 1;
    state.panForm = {
      provider: account.provider,
      label: account.label || '',
      prefsFile: account.prefsFile || '',
      keys: entries.map((item) => item.key).join(','),
      cookie: multi
        ? JSON.stringify({ prefsFile: account.prefsFile, entries }, null, 2)
        : (entries[0] ? entries[0].value : ''),
      editId: id,
      editLabel: account.label || id,
    };
    state.panManualOpen = true;
    render();
    const box = document.querySelector('.pan-manual');
    if (box && box.scrollIntoView) box.scrollIntoView({ block: 'center' });
  } catch (error) {
    message('读取明文失败：' + error.message + hintOf(error), 'err');
  }
}

/** 重新扫码刷新已有账号：确认后覆盖这个账号的凭据，不新增条目。 */
function rescanPanAccount(id) {
  const account = panAccounts().find((item) => item.id === id);
  if (!account) return;
  const meta = providerMeta(account.provider);
  if (!meta || !meta.qr) {
    message((meta ? meta.name : '该网盘') + ' 不支持云端扫码，请用「编辑」重填 Cookie。', 'err');
    editPanAccount(id);
    return;
  }
  state.panForm.provider = account.provider;
  state.panForm.editId = id;
  state.panForm.editLabel = account.label || id;
  state.panForm.label = account.label || '';
  state.panForm.prefsFile = account.prefsFile || meta.prefsFile || '';
  state.panManualOpen = false;
  startPanLogin();
}

async function savePanLabel(id) {
  const account = panAccounts().find((item) => item.id === id);
  if (!account) return;
  try {
    await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'rename', id, label: account.label }),
    });
  } catch (_) { /* 改名失败不值得打断用户，下次进页面还会是旧名字 */ }
}

async function revealPanAccount(id) {
  if (state.panReveal[id]) { delete state.panReveal[id]; render(); return; }
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'reveal', id }),
    });
    const account = arr(data.accounts)[0];
    state.panReveal[id] = arr(account && account.entries);
    render();
  } catch (error) {
    message('读取明文失败：' + error.message + hintOf(error), 'err');
  }
}

/* ---------------- 通知渠道库 ---------------- */

async function loadNotify(force) {
  if (!state.base) return;
  if (state.notifyState === 'loading' && !force) return;
  state.notifyState = 'loading';
  try {
    const data = await request('/api/notify');
    state.notify = data;
    state.notifyState = 'ready';
    state.notifyError = '';
    const known = new Set(arr(data.channels).map((c) => c.id));
    Object.keys(state.notifyReveal).forEach((id) => { if (!known.has(id)) delete state.notifyReveal[id]; });
    if (state.notifyForm.id && !known.has(state.notifyForm.id)) {
      state.notifyForm = { id: '', type: 'pushplus', name: '', enabled: true, config: {} };
      state.notifyOpen = false;
    }
  } catch (error) {
    state.notify = null;
    state.notifyError = error.message + (error.status === 401 ? '（请检查登录状态）' : '');
    state.notifyState = error.status === 404 || error.status === 405 ? 'unsupported' : 'error';
  }
}

function channelMeta(type) {
  return arr(state.notify && state.notify.channelMetas).find((item) => item.id === type) || null;
}

function notifyStatusBadge(channel) {
  if (!channel.enabled) return '<span class="badge warn">未启用</span>';
  if (channel.lastTestAt) {
    return channel.lastTestOk
      ? '<span class="badge">测试通过</span>'
      : '<span class="badge off" title="' + esc(channel.lastTestMessage || '') + '">测试失败</span>';
  }
  return '<span class="badge">已启用</span>';
}

/** 通知渠道表单：字段由服务端下发的 channelMetas 决定，新增渠道不用改前端。 */
function notifyFormHtml(form) {
  const metas = arr(state.notify && state.notify.channelMetas);
  const options = metas.map((item) =>
    '<option value="' + esc(item.id) + '"' + (form.type === item.id ? ' selected' : '') + '>'
    + esc(item.name) + '</option>').join('');
  const meta = channelMeta(form.type);
  const fields = arr(meta && meta.fields).map((field) => {
    const value = form.config[field.key] || '';
    const attrs = 'data-notify-field="' + esc(field.key) + '"'
      + ' placeholder="' + esc(field.placeholder || '') + '"';
    return '<label class="df-field"><span>' + esc(field.label)
      + (field.secret ? '（加密保存）' : '') + '</span>'
      + (field.key === 'body'
        ? '<textarea rows="3" style="font-family:monospace"' + attrs + '>' + esc(value) + '</textarea>'
        : '<input type="' + (field.secret ? 'password' : 'text') + '"' + attrs
          + ' value="' + esc(value) + '">')
      + '</label>';
  }).join('');
  return '<div class="pan-manual notify-form">'
    + '<label class="df-field"><span>渠道类型</span>'
    + '<select data-notify-input="type"' + (form.id ? ' disabled' : '') + '>' + options + '</select></label>'
    + '<label class="df-field"><span>备注名</span>'
    + '<input type="text" data-notify-input="name" value="' + esc(form.name)
    + '" placeholder="如「家里微信」「邮箱」"></label>'
    + fields
    + '<label class="df-field checkbox"><input type="checkbox" data-notify-input="enabled"'
    + (form.enabled ? ' checked' : '') + '><span>启用这个渠道</span></label>'
    + (meta && meta.help ? '<p class="hint">' + esc(meta.help) + '</p>' : '')
    + '<div class="toolbar">'
    + (form.id ? '<button class="ghost" data-notify="cancel">取消编辑</button>' : '')
    + '<button class="primary" data-notify="save">'
    + (state.notifySaving ? '保存中…' : (form.id ? '保存修改' : '添加渠道')) + '</button>'
    + (form.id ? '<button class="ghost" data-notify="test-form">试发一条</button>'
      : '<button class="ghost" data-notify="test-form">试发一条</button>')
    + '</div></div>';
}

/**
 * TVBox 源页里的自动采集区块：目录发现 + 手工补充都在这里汇合。
 * 真正的抓取在仓库侧定时任务里，云端 Edge Function 不爬第三方站点。
 */
function vodCollectBlock() {
  const links = [
    ['zoo.ink · TvBox 资源导航', 'https://zoo.ink/tvbox.html', '软件 / 接口 / 资源站点导航'],
    ['江江TVBox · 接口合集', 'https://tv.xn--9swa.com/api.php', '单仓 / 多仓 / 直播 / Emby 接口目录'],
  ];
  const rows = links.map((entry) => '<div class="lib-row">'
    + '<a class="lib-name" href="' + esc(entry[1]) + '" target="_blank" rel="noopener noreferrer">'
    + esc(entry[0]) + '</a>'
    + '<span class="lib-src">' + esc(entry[1]) + '</span>'
    + '<span class="meta">' + esc(entry[2]) + '</span></div>').join('');
  const vod = (state.library && state.library.vod) || {};
  const allSources = arr(vod.sources);
  const autoCount = allSources.filter((src) => String(src.note || '').startsWith('AUTO:')).length;
  const checked = allSources.map((src) => String(src.lastCheckAt || ''))
    .filter(Boolean).sort().pop() || '';
  const seeds = arr(vod.manualSeedUrls).join('\n');
  return '<p class="hint">采集器抓取的是别人整理好的 TVBox 配置 JSON，'
    + '不是直接去爬采集站的 CMS 原始接口——那些站点本身就是内容源，'
    + '无法靠「再采一遍」避免失效。校验后合并进下面的源列表；'
    + '你在这里改过的名称、模式、jar 和默认站点不会被下一次采集覆盖。</p>'
    + '<div class="lib-list">' + rows + '</div>'
    + '<p class="hint">发现的新接口粘在下面，每行一个配置地址。保存后会被下一次采集一起抓取；'
    + '未验证的地址不会直接下发给终端。手工添加源请用下面的「添加源」。</p>'
    + '<textarea id="collectManualSeeds" rows="4" data-lib-input="manual-seeds" '
    + 'style="width:100%;font-family:monospace" placeholder="https://example.com/tv.json">'
    + esc(seeds) + '</textarea>'
    + '<div class="toolbar" style="margin-top:8px">'
    + '<button class="ghost" data-lib="save-library">保存手工站点</button></div>'
    + '<p class="meta">最多 ' + MAX_MANUAL_SEED_URLS + ' 条，仅 http(s) 地址会被采集器接受。'
    + '自动采集源 ' + autoCount + ' 条；最近检测：' + esc(formatWhen(checked)) + '。</p>'
    + '<p class="meta">运行方式：仓库 <code>.github/workflows/collect-tvbox.yml</code> '
    + '每日 14:17 / 02:17（北京时间）采集并检测有效性；也可在 GitHub Actions 手动触发。'
    + '本地执行 <code>python scripts/collect_tvbox_sources.py</code>，'
    + '检测加 <code>--check</code>。健康状态连续两次失败才标「失效」，'
    + '终端打开影音时会优先选有效站点，失败后自动尝试下一个。</p>';
}

function renderNotify() {
  const notify = state.notify;
  if (state.notifyState === 'error' || state.notifyState === 'unsupported') {
    $('panel').innerHTML = '<h2>通知设置</h2><p class="err">'
      + esc(state.notifyError || '通知接口不可用') + '</p>'
      + '<div class="toolbar"><button class="ghost" data-notify="reload">重试</button></div>';
    return;
  }
  if (!notify || state.notifyState === 'loading') {
    $('panel').innerHTML = '<h2>通知设置</h2><p class="muted">正在加载通知渠道…</p>';
    return;
  }
  const settings = notify.settings || {};
  const channels = arr(notify.channels);
  const picked = new Set(arr(settings.channelIds));
  const rows = channels.map((channel) => {
    const reveal = state.notifyReveal[channel.id];
    const meta = channelMeta(channel.type);
    const detail = reveal
      ? '<tr class="lib-expand-row"><td colspan="5"><div class="pan-reveal">'
        + '<textarea rows="3" readonly style="width:100%;font-family:monospace">'
        + esc(arr(meta && meta.fields).filter((f) => f.secret)
          .map((f) => f.key + '=' + (reveal.config[f.key] || '')).join('\n'))
        + '</textarea></div></td></tr>'
      : '';
    return '<tr>'
      + '<td>' + esc(channel.name)
      + (reveal ? '' : '<br><span class="meta">敏感字段已加密</span>') + '</td>'
      + '<td>' + esc((meta && meta.name) || channel.type) + '</td>'
      + '<td>' + notifyStatusBadge(channel)
      + (channel.lastTestAt ? '<br><span class="meta">' + esc(formatWhen(channel.lastTestAt))
        + (channel.lastTestMessage ? ' · ' + esc(channel.lastTestMessage.slice(0, 30)) : '') + '</span>' : '')
      + '</td>'
      + '<td><label class="df-field checkbox"><input type="checkbox" data-notify-pick="'
      + esc(channel.id) + '"' + (picked.has(channel.id) ? ' checked' : '') + '>'
      + '<span>失效时通知</span></label></td>'
      + '<td class="pan-actions">'
      + '<button class="tiny" data-notify="test" data-id="' + esc(channel.id) + '">'
      + (state.notifyTesting === channel.id ? '发送中…' : '测试') + '</button>'
      + '<button class="tiny" data-notify="edit" data-id="' + esc(channel.id) + '">编辑</button>'
      + '<button class="tiny" data-notify="' + (reveal ? 'hide' : 'reveal') + '" data-id="'
      + esc(channel.id) + '">' + (reveal ? '隐藏' : '显示') + '</button>'
      + '<button class="tiny danger" data-notify="delete" data-id="' + esc(channel.id)
      + '">删除</button>'
      + '</td></tr>' + detail;
  }).join('');

  $('panel').innerHTML = '<h2>通知设置</h2>'
    + '<p class="hint">网盘 Cookie 会静默失效——电视上打不开片源，却没人知道原因。'
    + '这里配置好渠道并勾选「失效时通知」，编辑器自动测试发现失效时就会推送提醒。'
    + '敏感字段（token / webhook / API Key）加密保存，页面默认看不到明文。</p>'

    + '<h3>自动测试</h3>'
    + '<div class="notify-settings">'
    + '<label class="df-field checkbox"><input type="checkbox" data-notify-setting="autoCheck"'
    + (settings.autoCheck !== false ? ' checked' : '') + '><span>打开「网盘配置」页时自动测试</span></label>'
    + '<label class="df-field"><span>测试间隔（分钟）</span>'
    + '<input type="number" min="15" max="1440" data-notify-setting="intervalMinutes"'
    + ' value="' + esc(settings.intervalMinutes || 60) + '" style="width:110px"></label>'
    + '<label class="df-field checkbox"><input type="checkbox" data-notify-setting="notifyOnInvalid"'
    + (settings.notifyOnInvalid !== false ? ' checked' : '') + '><span>发现失效时推送通知</span></label>'
    + '<span class="meta">边缘函数没有定时器，自动测试在打开网盘页时触发；同一账号失效 24 小时内只推一次。</span>'
    + '</div>'

    + '<h3>通知渠道（' + channels.length + ' / ' + esc(notify.maxChannels || 12) + '）</h3>'
    + '<div class="toolbar">'
    + '<button class="primary" data-notify="add">添加渠道</button>'
    + '<button class="ghost" data-notify="reload">刷新</button>'
    + '</div>'
    + (state.notifyOpen ? notifyFormHtml(state.notifyForm) : '')
    + (channels.length
      ? '<table class="device-table lib-table"><thead><tr><th>名称</th><th>类型</th><th>状态</th>'
        + '<th>订阅</th><th>操作</th></tr></thead><tbody>' + rows + '</tbody></table>'
      : '<p class="muted">还没有渠道。点「添加渠道」，选 PushPlus / Server酱 / 企业微信 / 邮件 / 自定义 Webhook。</p>');
}

/** 通知表单输入：只改模型不重绘（逐字重绘会丢焦点）。 */
function onNotifyFormInput(target) {
  const form = state.notifyForm;
  if (!form) return;
  const field = target.dataset.notifyField;
  if (field) {
    form.config[field] = target.value;
    return;
  }
  const input = target.dataset.notifyInput;
  if (input === 'type') {
    // 切类型时保留同名配置项（如 token），清掉旧类型专属字段。
    const meta = channelMeta(target.value);
    const kept = {};
    arr(meta && meta.fields).forEach((f) => { if (form.config[f.key]) kept[f.key] = form.config[f.key]; });
    form.type = target.value;
    form.config = kept;
    render();
  } else if (input === 'name') form.name = target.value;
  else if (input === 'enabled') form.enabled = target.checked;
}

/** 统一分发通知页按钮。 */
async function onNotifyAction(button) {
  const kind = button.dataset.notify;
  const id = button.dataset.id || '';
  if (kind === 'reload') { loadNotify(true).then(render); return; }
  if (kind === 'add') {
    state.notifyForm = { id: '', type: 'pushplus', name: '', enabled: true, config: {} };
    state.notifyOpen = true;
    render();
    return;
  }
  if (kind === 'cancel') {
    state.notifyForm = { id: '', type: 'pushplus', name: '', enabled: true, config: {} };
    state.notifyOpen = false;
    render();
    return;
  }
  if (kind === 'edit') {
    const channel = arr(state.notify && state.notify.channels).find((c) => c.id === id);
    if (!channel) return;
    state.notifyForm = {
      id: channel.id, type: channel.type, name: channel.name, enabled: channel.enabled,
      // 编辑时先用脱敏空值；用户可直接填新值覆盖，不填则保留原值。
      config: Object.assign({}, channel.config),
    };
    state.notifyOpen = true;
    render();
    return;
  }
  if (kind === 'reveal' || kind === 'hide') { revealNotifyAccount(id); return; }
  if (kind === 'delete') { deleteNotifyChannel(id); return; }
  if (kind === 'test' || kind === 'test-form') { await testNotifyChannel(id); return; }
  if (kind === 'save') { await saveNotifyChannel(); return; }
}

async function revealNotifyAccount(id) {
  if (state.notifyReveal[id]) { delete state.notifyReveal[id]; render(); return; }
  try {
    const data = await request('/api/notify', {
      method: 'POST', write: true,
      body: JSON.stringify({ action: 'reveal', id }),
    });
    state.notifyReveal[id] = data.channel;
    render();
  } catch (error) {
    message('显示失败：' + error.message + hintOf(error), 'err');
  }
}

async function deleteNotifyChannel(id) {
  const channel = arr(state.notify && state.notify.channels).find((c) => c.id === id);
  if (!window.confirm('确定删除通知渠道「' + ((channel && channel.name) || id) + '」？')) return;
  try {
    await request('/api/notify', {
      method: 'POST', write: true,
      body: JSON.stringify({ action: 'delete', id }),
    });
    await loadNotify(true);
    render();
    message('通知渠道已删除。', 'ok');
  } catch (error) {
    message('删除失败：' + error.message + hintOf(error), 'err');
  }
}

/** 试发：优先用表单里的临时配置（保存前也能测），否则用已保存渠道。 */
async function testNotifyChannel(id) {
  if (state.notifyTesting) return;
  const form = state.notifyForm;
  const useForm = state.notifyOpen && form && (id ? form.id === id : true);
  const payload = useForm
    ? { action: 'test', channel: { id: form.id, type: form.type, name: form.name, enabled: form.enabled, config: form.config } }
    : { action: 'test', id };
  state.notifyTesting = id || 'form';
  render();
  try {
    const data = await request('/api/notify', {
      method: 'POST', write: true, body: JSON.stringify(payload),
    });
    if (data.ok) toast('测试通知已发送');
    else message('测试通知发送失败：' + (data.message || '未知错误'), 'err');
    if (id) await loadNotify(true);
  } catch (error) {
    message('测试失败：' + error.message + hintOf(error), 'err');
  } finally {
    state.notifyTesting = '';
    render();
  }
}

async function saveNotifyChannel() {
  const form = state.notifyForm;
  if (state.notifySaving) return;
  if (!form.name.trim()) { message('请填备注名。', 'err'); return; }
  state.notifySaving = true;
  render();
  try {
    await request('/api/notify', {
      method: 'POST', write: true,
      body: JSON.stringify({
        action: 'save',
        channel: { id: form.id, type: form.type, name: form.name, enabled: form.enabled, config: form.config },
      }),
    });
    state.notifyForm = { id: '', type: 'pushplus', name: '', enabled: true, config: {} };
    state.notifyOpen = false;
    await loadNotify(true);
    render();
    message('通知渠道已保存。点「测试」确认能收到消息。', 'ok');
  } catch (error) {
    message('保存失败：' + error.message + hintOf(error), 'err');
  } finally {
    state.notifySaving = false;
    render();
  }
}

/** settings 控件变更即落库（低频操作，不必再点保存）。 */
async function saveNotifySettings(target) {
  const settings = Object.assign({}, (state.notify && state.notify.settings) || {});
  const key = target.dataset.notifySetting;
  if (key === 'autoCheck' || key === 'notifyOnInvalid') settings[key] = target.checked;
  else if (key === 'intervalMinutes') {
    const value = Math.max(15, Math.min(1440, Number(target.value) || 60));
    settings.intervalMinutes = value;
  }
  try {
    const data = await request('/api/notify', {
      method: 'POST', write: true,
      body: JSON.stringify({ action: 'settings', settings }),
    });
    if (state.notify) state.notify.settings = data.settings;
    render();
    toast('自动测试设置已保存');
  } catch (error) {
    message('设置保存失败：' + error.message + hintOf(error), 'err');
  }
}

/** 批量校验。manual=true 时立即执行并给出结论；否则只在「距上次自动测试超过设定间隔」
 * 时才跑，结果写 localStorage 做节流——边缘函数没有 cron，自动测试只能由编辑器
 * 打开网盘页时触发，靠时间戳避免每次切页都把网盘接口打一遍。
 */
async function runPanCheckAll(manual) {
  if (state.panAutoBusy) return;
  const accounts = arr(state.pan && state.pan.accounts);
  if (!accounts.length) return;
  const settings = (state.notify && state.notify.settings) || {};
  const minutes = Math.max(15, Number(settings.intervalMinutes) || 60);
  const stampKey = 'purelive_pan_autocheck_at';
  const last = Number(window.localStorage.getItem(stampKey) || 0);
  if (!manual && Date.now() - last < minutes * 60 * 1000) return;
  state.panAutoBusy = true;
  render();
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'check-all' }),
    });
    state.panAutoResult = {
      checkedAt: data.checkedAt || new Date().toISOString(),
      total: Number(data.total) || 0,
      invalid: Number(data.invalid) || 0,
    };
    window.localStorage.setItem(stampKey, String(Date.now()));
    await loadPan(true);
    render();
    if (manual) {
      const bad = arr(data.results).filter((item) => !item.ok && !item.unsupported);
      if (bad.length) {
        message('测试完成：' + bad.length + ' 个账号已失效（' + bad.map((item) => item.label).join('、')
          + '）。若已开启失效通知，对应渠道会收到提醒。', 'err');
      } else {
        message('测试完成：' + (data.total || 0) + ' 个账号全部有效'
          + (arr(data.results).some((item) => item.unsupported) ? '（部分网盘不支持云端测试）' : '') + '。', 'ok');
      }
    }
  } catch (error) {
    if (manual) message('批量测试失败：' + error.message + hintOf(error), 'err');
  } finally {
    state.panAutoBusy = false;
    render();
  }
}

async function checkPanAccount(id) {
  if (state.panChecking) return;
  state.panChecking = id;
  render();
  try {
    const result = await runPanCheck(id);
    await loadPan(true);
    render();
    if (result.unsupported) {
      message('该网盘没有云端校验接口，只能靠终端实测：勾到套餐里、在电视上打开一个网盘片源看看。', 'ok');
    } else if (result.ok) {
      message('测试通过，Cookie 有效' + (result.nickname ? '，账号：' + result.nickname : '') + '。', 'ok');
    } else {
      message('测试没通过，Cookie 已失效：' + (result.message || '网盘返回未登录')
        + '\n\n点「编辑」重填，或用「重新扫码」换一份；失效最常见的原因是手机上退出了该账号。', 'err');
    }
  } finally {
    state.panChecking = '';
    render();
  }
}

async function deletePanAccount(id) {
  const account = panAccounts().find((item) => item.id === id);
  const name = (account && account.label) || id;
  if (!window.confirm('删除「' + name + '」？\n\n引用它的套餐 / 终端会失去这个网盘的登录态，'
    + '需要重新扫码。已经下发到终端的 Cookie 不会被远程抹掉。')) return;
  try {
    const data = await request('/api/pan', {
      method: 'POST',
      write: true,
      body: JSON.stringify({ action: 'delete', id }),
    });
    await loadPan(true);
    render();
    const affected = Number(data && data.affectedDevices) || 0;
    message('已删除「' + name + '」'
      + (affected ? '，有 ' + affected + ' 台终端引用了它，下次同步会失去该网盘。' : '。'), 'ok');
  } catch (error) {
    message('删除失败：' + error.message + hintOf(error), 'err');
  }
}

function onPanAction(button) {
  const kind = button.dataset.pan;
  const id = button.dataset.id || '';
  if (kind === 'refresh') { loadPan(true).then(render); return; }
  if (kind === 'goto-lib') {
    // 从单终端抽屉跳过去时先把抽屉关掉，否则切了页抽屉还盖在上面。
    if (state.extraMode) { state.extraMode = null; renderExtra(); }
    state.activeTab = 'pan-lib';
    render();
    ensureRemoteData('pan-lib').catch(() => null);
    return;
  }
  if (kind === 'login-start' || kind === 'login-restart') { startPanLogin(); return; }
  if (kind === 'copy-debug') {
    // 只复制接口状态与 cookie 名，不含值：给排查用，复制出去也不泄露凭据。
    const text = arr(state.panLogin && state.panLogin.debug)
      .map((item) => `[${item.step}] HTTP ${item.status}\n${item.body || ''}`)
      .join('\n\n');
    if (!text) { message('还没有可复制的信息。', 'err'); return; }
    const done = () => toast('排查信息已复制，直接粘给我就行');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => message(text, 'err'));
    } else {
      message(text, 'err');
    }
    return;
  }
  if (kind === 'login-cancel') { closePanLogin(); return; }
  if (kind === 'manual-toggle') { state.panManualOpen = !state.panManualOpen; render(); return; }
  if (kind === 'manual-cancel') {
    state.panForm.editId = '';
    state.panForm.editLabel = '';
    state.panForm.cookie = '';
    state.panManualOpen = false;
    render();
    return;
  }
  if (kind === 'manual-save') { savePanManual(); return; }
  if (kind === 'reveal' || kind === 'hide') { revealPanAccount(id); return; }
  if (kind === 'delete') { deletePanAccount(id); return; }
  if (kind === 'check') { checkPanAccount(id); return; }
  if (kind === 'check-all') { runPanCheckAll(true); return; }
  if (kind === 'goto-notify') {
    if (state.extraMode) { state.extraMode = null; renderExtra(); }
    state.activeTab = 'notify';
    render();
    ensureRemoteData('notify').catch(() => null);
    return;
  }
  if (kind === 'edit') { editPanAccount(id); return; }
  if (kind === 'rescan') { rescanPanAccount(id); return; }
}

/** 资源库输入：只写模型 + 点亮「未保存」，不重绘（重绘会抢走输入焦点）。 */function onLibraryInput(target) {
  const kind = target.dataset.libInput;
  if (!kind) return;
  if (kind === 'import-urls') { state.libUrlText = target.value; return; }
  if (kind === 'import-text') { state.libPasteText = target.value; return; }
  if (kind === 'import-file') { readLibraryFile(target); return; }
  if (kind === 'tvbox-url') { state.tvboxUrl = target.value; return; }
  if (kind === 'tvbox-name') { state.tvboxName = target.value; return; }
  if (kind === 'new-package-name') return;
  if (!state.library) return;
  if (kind === 'append-target') { state.libAppendTo = target.value; return; }
  if (kind === 'epg-url') { state.library.iptv.epgUrl = target.value.trim().slice(0, 500); markLibraryDirty(); return; }
  if (kind === 'manual-seeds') {
    state.library.vod.manualSeedUrls = target.value.split(/\r?\n/)
      .map((line) => line.trim()).filter(Boolean).slice(0, MAX_MANUAL_SEED_URLS);
    markLibraryDirty();
    return;
  }
  if (kind === 'vod-parses') {
    // 输入过程中可能是半截 JSON，不重绘也不弹错；保存时由服务端合约做最终校验。
    try {
      const parsed = JSON.parse(target.value || '[]');
      state.library.vod.parses = Array.isArray(parsed) ? parsed.slice(0, MAX_VOD_PARSES) : [];
      markLibraryDirty();
    } catch (_) { /* 等用户把 JSON 写完 */ }
    return;
  }
  const id = target.dataset.id;
  if (kind === 'pkg-name') {
    const pkg = arr(state.library.iptv.packages).find((item) => item.id === id);
    if (pkg) { pkg.name = target.value.slice(0, 64); markLibraryDirty(); }
    return;
  }
  if (kind === 'new-plan-name') return;
  if (kind === 'plan-name') {
    const pkg = planPackageById(id);
    if (pkg) { pkg.name = target.value.slice(0, 64); markLibraryDirty(); }
    return;
  }
  if (kind === 'group-name') {
    const pkg = planPackageById(target.dataset.plan);
    const group = arr(pkg && pkg.groups).find((item) => item.id === id);
    if (group) {
      group.name = target.value.slice(0, 32);
      // 组内频道带着分组名（终端靠它归组），改名要一起改，否则预览与下发不一致。
      for (const channel of arr(group.channels)) channel.group = group.name;
      markLibraryDirty();
    }
    return;
  }
  if (kind === 'group-source') {
    const pkg = planPackageById(target.dataset.plan);
    const group = arr(pkg && pkg.groups).find((item) => item.id === id);
    if (group) {
      group.sourceId = target.value;
      syncPlanPackageSources(pkg);
      markLibraryDirty();
      // 说明文字要跟着变（没绑来源的提示），重绘一次；select 已失焦，不会抢输入。
      renderPanel();
    }
    return;
  }
  if (kind === 'source-name') {
    const src = arr(state.library.iptv.sources).find((item) => item.id === id);
    if (src) { src.name = target.value.slice(0, 64); markLibraryDirty(); }
    return;
  }
  if (kind === 'source-note') {
    const src = arr(state.library.iptv.sources).find((item) => item.id === id);
    if (src) { src.note = target.value.slice(0, 200); markLibraryDirty(); }
    return;
  }
  if (kind === 'site-note') {
    const site = arr(state.library.vod.sites).find((item) => item.id === id);
    if (site) { site.note = target.value.slice(0, 200); markLibraryDirty(); }
    return;
  }
  if (kind === 'site-ext') {
    const site = arr(state.library.vod.sites).find((item) => item.id === id);
    if (site) { site.ext = target.value.slice(0, 1000); markLibraryDirty(); }
    return;
  }
  if (kind === 'vod-source-name') {
    const src = arr(state.library.vod.sources).find((item) => item.id === id);
    // 允许清空（保存时服务端会把空名补成配置地址），不要边打字边自动改名。
    if (src) { src.name = target.value.slice(0, 64); markLibraryDirty(); }
    return;
  }
  if (kind === 'vod-source-jar') {
    const src = arr(state.library.vod.sources).find((item) => item.id === id);
    if (src) { src.jar = target.value.trim().slice(0, 1000); markLibraryDirty(); }
    return;
  }
  if (kind === 'vod-source-mode') {
    const src = arr(state.library.vod.sources).find((item) => item.id === id);
    if (src) {
      src.mode = target.value === 'url' ? 'url' : 'parsed';
      markLibraryDirty();
      // 下拉旁的说明文字要跟着变，重绘不会抢焦点（select 已失焦）。
      renderPanel();
    }
  }
}

function renderPanel() {
  // 资源库、终端管理页签都不依赖配置文档：前者单独加载资源库，后者只读
  // /api/devices。这样即使没点「连接并加载」，终端在线/离线也能日常显示。
  const standaloneTab = state.activeTab === 'iptv-lib' || state.activeTab === 'iptv-plan'
    || state.activeTab === 'vod-lib' || state.activeTab === 'devices'
    || state.activeTab === 'update-lib' || state.activeTab === 'pan-lib'
    || state.activeTab === 'notify' || state.activeTab === 'bundles';
  if (!state.doc && !standaloneTab) {
    $('panel').innerHTML = '<p class="muted">请先点击右上角「连接并加载」。</p>';
    return;
  }
  const renderers = { bundles: renderBundles,
    navigation: renderNavigation,
    startup: renderStartup, update: renderUpdate,
    iptv: renderIptvDispatch, 'iptv-lib': renderIptvLibrary,
    'iptv-plan': renderIptvPlans,
    'vod-lib': renderVodLibrary, 'update-lib': renderUpdateLibrary,
    'pan-lib': renderPanLibrary, devices: renderDevices, notify: renderNotify };
  const renderer = renderers[state.activeTab] || renderBundles;
  $('panel').innerHTML = renderer();
  // 弹窗里的表单与 #panel 共用模型；面板重绘后同步弹窗，避免看到旧值。
  if (state.sectionModalId) renderSectionModal();
}

function diffLines() {
  const before = state.original.sections;
  const after = state.doc.sections;
  const lines = [];
  Object.keys(after).forEach((section) => {
    const keys = new Set(Object.keys(before[section] || {}).concat(Object.keys(after[section] || {})));
    keys.forEach((key) => {
      const a = JSON.stringify(before[section] ? before[section][key] : undefined);
      const b = JSON.stringify(after[section][key]);
      if (a !== b) {
        lines.push('【' + section + '.' + key + '】');
        lines.push('  - ' + (a === undefined ? '(无)' : a));
        lines.push('  + ' + b);
      }
    });
  });
  return lines.length ? lines.join('\n') : '当前没有改动。';
}

/* ---------------- 单终端全设置面板 ---------------- */

function dfCheck(path, label) {
  const value = getPath(state.doc.sections, path) === true;
  return '<label class="df-check"><input type="checkbox" data-df="' + esc(path) + '"'
    + (value ? ' checked' : '') + '> ' + esc(label) + '</label>';
}

function dfText(path, label, type) {
  const value = getPath(state.doc.sections, path);
  return '<label class="df-field"><span>' + esc(label) + '</span>'
    + '<input type="' + (type || 'text') + '" data-df="' + esc(path) + '" value="'
    + esc(value == null ? '' : value) + '"></label>';
}

function dfTextArea(path, label, rows) {
  const value = getPath(state.doc.sections, path);
  return '<label class="df-field"><span>' + esc(label) + '</span>'
    + '<textarea rows="' + (rows || 3) + '" data-df="' + esc(path) + '">'
    + esc(value == null ? '' : value) + '</textarea></label>';
}

/**
 * 开机公告的终端弹窗实时预览：只展示中文文案，终端实际按系统 locale 选 zh/en。
 * 用 aria-live 让读屏软件在编辑时也能感知内容变化。
 */
function noticePreviewHtml() {
  const title = String(getPath(state.doc.sections, 'startup.notice.titleI18n.zh') || '').trim();
  const body = String(getPath(state.doc.sections, 'startup.notice.bodyI18n.zh') || '').trim();
  return '<div class="notice-preview" aria-live="polite">'
    + '<div class="np-label">终端弹窗预览（中文）</div>'
    + '<div class="np-dialog">'
    + '<div class="np-title" id="npTitle">'
    + (title ? esc(title) : '<span class="muted">公告（默认标题）</span>') + '</div>'
    + '<div class="np-body" id="npBody">'
    + (body ? esc(body) : '<span class="muted">标题与正文都留空时，终端不会弹出公告。</span>') + '</div>'
    + '<div class="np-actions"><span>知道了</span></div>'
    + '</div></div>';
}

function syncNoticePreview() {
  const title = $('npTitle');
  const body = $('npBody');
  if (!title || !body) return;
  const t = String(getPath(state.doc.sections, 'startup.notice.titleI18n.zh') || '').trim();
  const b = String(getPath(state.doc.sections, 'startup.notice.bodyI18n.zh') || '').trim();
  title.innerHTML = t ? esc(t) : '<span class="muted">公告（默认标题）</span>';
  body.innerHTML = b ? esc(b) : '<span class="muted">标题与正文都留空时，终端不会弹出公告。</span>';
}

function dfSelect(path, label, options) {
  const current = String(getPath(state.doc.sections, path) == null
    ? '' : getPath(state.doc.sections, path));
  const items = options.map((item) => {
    const value = typeof item === 'string' ? item : item.value;
    const name = typeof item === 'string' ? item : item.label;
    return '<option value="' + esc(value) + '"' + (value === current ? ' selected' : '')
      + '>' + esc(name) + '</option>';
  }).join('');
  return '<label class="df-field"><span>' + esc(label) + '</span>'
    + '<select data-df="' + esc(path) + '">' + items + '</select></label>';
}

function dfMulti(path, items, labelFn) {
  const current = new Set(getPath(state.doc.sections, path) || []);
  return '<div class="df-multi">' + items.map((item) =>
    '<label><input type="checkbox" data-df-multi="' + esc(path) + '" data-value="'
    + esc(item.id) + '"' + (current.has(item.id) ? ' checked' : '') + '> '
    + esc(labelFn(item)) + '</label>').join('') + '</div>';
}

/** 单终端 IPTV 区：勾选资源库套餐 + 锁定开关；旧内联套餐仍展示并支持迁移。 */
function deviceIptvBlock() {
  const libPackages = libraryPackages();
  const iptv = (state.doc.sections.iptv && isObj(state.doc.sections.iptv))
    ? state.doc.sections.iptv : { packages: [], selectedPackageIds: [], packageIds: [] };
  let html = dfCheck('iptv.managed', '云端接管本节');
  if (libPackages === null) {
    // 三种情况必须分开说，否则用户看到「尚未加载成功」会以为功能坏了：
    // 加载中 / 读令牌或版本问题 / 服务端没这个接口。
    if (state.libraryState === 'loading' || state.libraryState === 'idle') {
      html += '<p class="meta">正在读取资源库…</p>';
    } else if (state.libraryState === 'unsupported') {
      html += '<p class="meta">当前服务端没有资源库接口，请先部署最新 Edge Functions；'
        + '导入源请到「IPTV 源」页。</p>';
    } else {
      html += '<p class="meta">资源库读取失败：' + esc(state.libraryError || '检查「访问令牌（读）」')
        + '。导入源请到「IPTV 源」页。</p>';
    }
  } else {
    html += libPackages.length
      ? '<div class="df-multi">' + libPackages.map((pkg) => {
        const stats = packageGroupStats(pkg);
        return '<label><input type="checkbox" data-df-multi="iptv.packageIds" data-value="' + esc(pkg.id) + '"'
          + (arr(iptv.packageIds).includes(pkg.id) ? ' checked' : '') + '> '
          + esc(pkg.name) + '（' + (stats.groups ? stats.groups + ' 个分组 · ' : '')
          + stats.channels + ' 个频道）</label>';
      }).join('')
        + '</div>'
      : '<p class="meta">资源库里还没有套餐，请先到「IPTV 源」页导入并创建套餐。</p>';
    html += '<label class="df-check"><input type="checkbox" data-df="iptv.lockLibrary"'
      + (iptv.lockLibrary ? ' checked' : '') + '> 锁定资源库</label>'
      + '<p class="meta">锁定后该终端不再跟随资源库变化，保持当前频道表。</p>';
    // 引用的套餐被删掉后，勾选框自然消失，但 id 还在文档里——不提示的话
    // 用户只会看到「频道少了几个」，找不到原因。
    const known = new Set(libPackages.map((pkg) => pkg.id));
    const stale = arr(iptv.packageIds).filter((id) => !known.has(id));
    if (stale.length) {
      html += '<p class="meta">有 ' + stale.length + ' 个引用已失效（源套餐被删）：'
        + esc(stale.join('、')) + '。取消勾选后重新选择即可。</p>';
    }
  }
  return html + legacyIptvHtml(iptv);
}

/** 单终端 TVBox 区：勾选库源（整源）与具体站点 + 锁定开关。 */
/**
 * 网盘凭证下发：把 jar 私有 SharedPreferences 里的登录态交给云端统一管理。
 *
 * 目标是「云端配一次、终端不扫码」：终端在初始化 spider 之前，把这里的键值
 * 原样写回同名 prefs 文件。键名是 jar 的私有实现，编辑器不猜语义，只做 JSON
 * 的宽松解析；白名单（文件名 / 键名 / 值长度）在服务端契约里校验。
 */
/**
 * 单终端 / 套餐的网盘区：勾选账号库里的账号（可多选）。
 *
 * 以前这里是一段 JSON 文本框，用户得先在电视上扫码、再把导出的 JSON 粘进来。
 * 现在账号由「网盘配置」页统一管理（云端扫码或手工填），这里只剩引用关系：
 * 勾哪个账号，这台终端就带上哪个网盘的登录态。
 */
function devicePanBlock() {
  const pan = isObj(state.doc.sections.pan) ? state.doc.sections.pan : {};
  const accounts = panAccounts();
  let html = dfCheck('pan.managed', '云端接管本节');
  if (state.panState === 'loading' || state.panState === 'idle') {
    return html + '<p class="meta">正在读取网盘账号库…</p>';
  }
  if (state.panState === 'unsupported') {
    return html + '<p class="meta">当前服务端还没有网盘账号库接口，请先部署最新 Edge Functions。'
      + '</p>' + panInlineHtml(pan);
  }
  if (state.panState === 'error') {
    return html + '<p class="meta">账号库读取失败：'
      + esc(state.panError || '检查「访问令牌（读）」') + '。</p>' + panInlineHtml(pan);
  }
  const picked = arr(pan.accountIds);
  if (picked.length && pan.managed !== true) {
    // 服务端展开时会兜底打开，但这里先说清楚：否则用户以为勾了就等于下发。
    html += '<p class="meta pan-warn">已勾选账号，但「云端接管本节」没开——终端会忽略整节。'
      + '保存时会自动打开。</p>';
  }
  if (!accounts.length) {
    html += '<p class="meta">账号库还是空的：先到「<b>网盘配置</b>」页添加一个网盘账号'
      + '（夸克/115 可直接扫码，其它手工填 Cookie），再回来这里勾选。</p>'
      + '<div class="toolbar"><button class="tiny primary" data-pan="goto-lib">去「网盘配置」添加</button>'
      + '<button class="tiny ghost" data-pan="refresh">刷新账号库</button></div>';
  } else {
    html += '<p class="meta">勾选要下发给这台终端的网盘账号；不同网盘写不同 prefs 文件，可同时勾选。</p>'
      + '<div class="df-multi">' + accounts.map((account) => {
        const meta = providerMeta(account.provider);
        const keys = arr(account.entries).map((item) => item.key).join(' / ');
        return '<label><input type="checkbox" data-df-multi="pan.accountIds" data-value="'
          + esc(account.id) + '"' + (picked.includes(account.id) ? ' checked' : '') + '> '
          + esc(account.label || account.id)
          + '（' + esc(meta ? meta.name : account.provider) + ' · <code>' + esc(keys) + '</code>）'
          + (account.status === 'invalid' ? ' <span class="badge off">已失效</span>' : '')
          + (account.status === 'ok' ? ' <span class="badge">已验证</span>' : '')
          + '</label>';
      }).join('') + '</div>';
    const known = new Set(accounts.map((account) => account.id));
    const stale = picked.filter((id) => !known.has(id));
    if (stale.length) {
      html += '<p class="meta">有 ' + stale.length + ' 个引用已失效（账号被删）：'
        + esc(stale.join('、')) + '。取消勾选后重新选择即可。</p>';
    }
  }
  return html + panInlineHtml(pan);
}

/** 内联凭证（不建账号也能下发）：折叠起来，避免和「勾账号」打架。 */
function panInlineHtml(pan) {
  return '<details class="pan-advanced"><summary>高级：直接内联一份凭证（不走账号库）</summary>'
    + '<label class="df-field"><span>prefs 文件名（shared_prefs 目录下）</span>'
    + '<input type="text" data-pan-input="prefsFile" data-pan-scope="inline" value="'
    + esc(pan.prefsFile || '')
    + '" placeholder="NewWexFnw_preferences.xml"></label>'
    + '<label class="df-field"><span>键值对 JSON</span>'
    + '<textarea rows="5" data-pan-input="entries" data-pan-scope="inline"'
    + ' style="font-family:monospace"'
    + ' placeholder="[{&quot;key&quot;:&quot;wx_quark_cookie&quot;,&quot;value&quot;:&quot;...&quot;}]">'
    + esc(JSON.stringify(arr(pan.entries), null, 2)) + '</textarea></label>'
    + '<p class="meta">勾了账号就不用填这里；这里是给「某个 jar 版本要特殊键名」留的后门。'
    + '</p></details>';
}

function deviceVodBlock() {
  const sources = libraryVodSources();
  const sites = libraryVodSites();
  const vod = isObj(state.doc.sections.vod) ? state.doc.sections.vod : {};
  let html = dfCheck('vod.managed', '云端接管本节');
  if (sources === null) {
    if (state.libraryState === 'loading' || state.libraryState === 'idle') {
      return html + '<p class="meta">正在读取资源库…</p>';
    }
    if (state.libraryState === 'unsupported') {
      return html + '<p class="meta">当前服务端没有资源库接口，请先部署最新 Edge Functions。</p>';
    }
    return html + '<p class="meta">资源库读取失败：'
      + esc(state.libraryError || '检查「访问令牌（读）」') + '。</p>';
  }
  if (!sources.length) {
    return html + '<p class="meta">资源库里还没有 TVBox 源，请先到「TVBox 源」页添加。</p>';
  }
  const pickedSources = arr(vod.sourceIds);
  const pickedSites = arr(vod.siteIds);
  const allSites = arr(sites);
  const knownSources = new Set(sources.map((src) => src.id));
  const staleSources = pickedSources.filter((id) => !knownSources.has(id));
  if (staleSources.length) {
    html += '<p class="meta">有 ' + staleSources.length + ' 个源引用已失效（源被删）：'
      + esc(staleSources.join('、')) + '。取消勾选后重新选择即可。</p>';
  }
  // 这台终端最终会拿到的站点：整源勾选的源下所有站点 + 单独勾选的站点。
  // 「默认站点」只能从这里选——选一个根本不下发的站点没有意义，服务端
  // expandVodSites 展开时也会把它清空（否则终端会去开一个不存在的站点）。
  const defaultSite = String(vod.defaultSiteId || '');
  // 默认线路：只列勾选的源，且只在该源确实有站点时有意义（空线路进不去）。
  const defaultSource = String(vod.defaultSourceId || '');
  // 资源库级默认站点：这一项留空时终端就用它（服务端展开时兜底），
  // 所以下拉里要写清楚「跟随时会用谁」，而不是笼统写「第一个站点」。
  const libDefaultSite = String(
    (state.library && state.library.vod && state.library.vod.defaultSiteId) || '');
  const libDefaultHit = allSites.find((site) => site.id === libDefaultSite);
  // 站点清单与「默认站点」都只跟着**已勾选的源**走：勾一个源就只看到该源的站点，
  // 换一个源整块换掉。以前这里铺的是全库/全部已勾选站点，选完源还得在几百条里找。
  const sitesOfPicked = allSites.filter((site) => pickedSources.includes(site.sourceId));
  // 单独勾选、但所属源没勾的站点仍然会下发，不能凭空消失——收进折叠区，
  // 默认站点也不把它们铺进下拉（否则又变回「全部内容」）。
  const orphanPicked = allSites.filter((site) => !pickedSources.includes(site.sourceId)
    && pickedSites.includes(site.id));
  const sourceNameOf = (sourceId) => {
    const src = sources.find((item) => item.id === sourceId);
    return src ? (src.name || src.url || sourceId) : sourceId;
  };
  // 默认站点落在「勾选源」里才算正常；落在折叠区（单独勾选）或已被删掉时，
  // 补一条显式选项，别让 <select> 静默跳到第一项。
  const defaultInPool = !defaultSite || sitesOfPicked.some((site) => site.id === defaultSite);
  const defaultOrphan = defaultInPool ? null
    : orphanPicked.find((site) => site.id === defaultSite);
  // 线路改成一行一个：默认收起，点「展开编辑」才铺该线路的站点，
  // 避免几十条线路 + 几百个站点一起把弹窗塞满。勾选与默认线路仍走原
  // data-df-multi / data-df 路径，没有另建表单模型。
  const sitesBySource = (sid) => allSites.filter((site) => site.sourceId === sid);
  const sourceRowsHtml = sources.map((src) => {
    const sid = src.id;
    const list = sitesBySource(sid);
    const picked = pickedSources.includes(sid);
    const expanded = state.vodModalSource === sid;
    const isDefault = defaultSource === sid;
    const detail = expanded
      ? '<div class="vod-source-detail">'
        + '<p class="meta">' + (picked
          ? '该源已整源勾选，下面站点全部下发；这里只作查看。取消源勾选后，站点勾选才会生效。'
          : '该源未整源勾选，勾选下面站点可单独下发。')
        + '</p>'
        + (list.length
          ? '<div class="lib-scroll lib-site-checks">' + list.map((site) =>
            '<label><input type="checkbox" data-df-multi="vod.siteIds" data-value="' + esc(site.id) + '"'
            + (pickedSites.includes(site.id) ? ' checked' : '') + '> '
            + '<code>' + esc(site.key) + '</code> ' + esc(site.name || '')
            + (site.note ? ' <span class="meta">' + esc(site.note) + '</span>' : '')
            + '</label>').join('') + '</div>'
          : '<p class="muted">这个源下还没有站点。</p>')
        + '</div>'
      : '';
    return '<div class="vod-source-row' + (picked ? ' picked' : '')
      + (isDefault ? ' is-default' : '') + '">'
      + '<div class="vod-source-main">'
      + '<label class="vod-source-name"><input type="checkbox" data-df-multi="vod.sourceIds"'
      + ' data-value="' + esc(sid) + '"' + (picked ? ' checked' : '') + '> '
      + '<strong>' + esc(src.name || src.url) + '</strong></label>'
      + '<span class="meta">' + list.length + ' 个站点</span>'
      + (isDefault ? '<span class="badge">默认线路</span>' : '')
      + '<span class="vod-source-actions">'
      + '<label class="tiny vod-default-btn' + (isDefault ? ' primary' : '') + '"'
      + ' title="设为打开影音时进入的线路">'
      + '<input type="radio" name="vod-default-source" data-df="vod.defaultSourceId"'
      + ' value="' + esc(sid) + '"' + (isDefault ? ' checked' : '') + '>'
      + (isDefault ? '已设默认' : '设置默认') + '</label>'
      + '<button type="button" class="tiny" data-action="vod-source-detail"'
      + ' data-id="' + esc(sid) + '">' + (expanded ? '收起' : '展开编辑') + '</button>'
      + '</span></div>' + detail + '</div>';
  }).join('');
  html += '<p class="meta">整源下发：勾选后该源下所有站点都会下发；'
    + '点「展开编辑」查看该线路的站点。点「设置默认」指定打开影音时进入的线路。</p>'
    + '<div class="vod-source-list">' + sourceRowsHtml + '</div>'
    // 单独勾选、但源没勾的站点：仍然下发，收在折叠区里，主清单保持「只跟源走」。
    + (orphanPicked.length
      ? '<details class="vod-orphan"><summary>另有 ' + orphanPicked.length
        + ' 个站点是单独勾选的（所属源未勾选，仍然会下发）</summary>'
        + '<div class="lib-scroll lib-site-checks">'
        + orphanPicked.slice(0, 300).map((site) =>
          '<label><input type="checkbox" data-df-multi="vod.siteIds" data-value="' + esc(site.id) + '"'
          + (pickedSites.includes(site.id) ? ' checked' : '') + '> '
          + '<code>' + esc(site.key) + '</code> ' + esc(site.name || '')
          + ' <span class="meta">' + esc(sourceNameOf(site.sourceId)) + '</span>'
          + '</label>').join('')
        + '</div>'
        + '<div class="toolbar"><button class="tiny danger" data-lib="clear-vod-orphan-sites">'
        + '清空这些站点勾选</button></div>'
        + '</details>'
      : '');
    + '<label class="df-field"><span>默认线路（也可直接点上面列表的「设置默认」）</span>'
    + '<select data-df="vod.defaultSourceId">'
    + '<option value="">不指定（跟随默认站点所属线路 / 第一条线路）</option>'
    + pickedSources.map((sid) => {
      const src = sources.find((item) => item.id === sid);
      const count = allSites.filter((site) => site.sourceId === sid).length;
      return '<option value="' + esc(sid) + '"' + (defaultSource === sid ? ' selected' : '') + '>'
        + esc((src && (src.name || src.url)) || sid) + '（' + count + ' 个站点）</option>';
    }).join('')
    + '</select></label>'
    + '<p class="meta">只决定「打开影音先进入哪条线路」；终端切线路后，'
    + '下面的「选站点」清单与首页内容跟随该线路。选中的源被取消后，'
    + '服务端会清掉这个默认值。</p>'
    + '<label class="df-field"><span>默认站点（打开影音时自动选中）</span>'
    + '<select data-df="vod.defaultSiteId">'
    + '<option value="">' + (libDefaultHit
      ? '跟随资源库默认（' + esc(libDefaultHit.name || libDefaultHit.key) + '）'
      : '不指定（用第一个站点）') + '</option>'
    + (defaultInPool ? '' : (defaultOrphan
      ? '<option value="' + esc(defaultSite) + '" selected>'
        + esc(defaultOrphan.name || defaultOrphan.key) + '（单独勾选，来源未勾选）</option>'
      : '<option value="' + esc(defaultSite) + '" selected>'
        + esc(defaultSite) + '（已失效，需重新选择）</option>'))
    + pickedSources.map((sid) => {
      const list = sitesOfPicked.filter((site) => site.sourceId === sid).slice(0, 300);
      if (!list.length) return '';
      const options = list.map((site) =>
        '<option value="' + esc(site.id) + '"'
        + (defaultSite === site.id ? ' selected' : '') + '>'
        + esc(site.name || site.key) + '</option>').join('');
      // 多源时按源分组，一眼能看出这个站点属于哪个源；单源就不加缩进。
      return pickedSources.length > 1
        ? '<optgroup label="' + esc(sourceNameOf(sid)) + '">' + options + '</optgroup>'
        : options;
    }).join('')
    + '</select></label>'
    + '<p class="meta">只决定「打开影音先显示哪个站点」，不影响哪些站点可见；'
    + (sitesOfPicked.length
      ? '可选项<b>只来自上面勾选的源</b>——换一个源，这里就只列那个源的站点；'
        + '选「跟随资源库默认」就到「TVBox 源」页的「查看站点」里改。'
      : '请先勾选源，否则只能不指定。')
    + '</p>'
    + '<label class="df-check"><input type="checkbox" data-df="vod.lockLibrary"'
    + (vod.lockLibrary ? ' checked' : '') + '> 锁定资源库</label>'
    + '<p class="meta">锁定后该终端不再跟随资源库变化，保持当前站点表。</p>';
  return html;
}

/**
 * 清掉「所属源未勾选」的单独站点勾选（折叠区里的那些）。
 *
 * 站点清单现在只跟勾选的源走，这些残留勾选收在折叠区：一个个取消太累，
 * 清掉之后这台终端/套餐下发的站点就等于「勾选的源」本身。
 * 只动站点勾选，源勾选与默认站点该清的顺带清掉，不碰资源库。
 */
function clearVodOrphanSites() {
  const vod = state.doc && state.doc.sections && state.doc.sections.vod;
  if (!isObj(vod)) return;
  const all = arr(libraryVodSites());
  const pickedSources = arr(vod.sourceIds);
  const byId = new Map(all.map((site) => [site.id, site]));
  const before = arr(vod.siteIds);
  const kept = before.filter((id) => {
    const site = byId.get(id);
    // 库里已经找不到的旧 id 不算「来源未勾选」，留着交给服务端忽略。
    return !site || pickedSources.includes(site.sourceId);
  });
  const dropped = before.length - kept.length;
  if (!dropped) { message('没有需要清理的站点勾选。', 'ok'); return; }
  vod.siteIds = kept;
  if (vod.defaultSiteId) {
    const site = byId.get(String(vod.defaultSiteId));
    if (site && !pickedSources.includes(site.sourceId)) vod.defaultSiteId = '';
  }
  markDirty();
  render();
  message('已清掉 ' + dropped + ' 个「来源未勾选」的站点勾选。', 'ok');
}

/**
 * 一份完整配置的表单：导航 / 公告 / 退出弹窗 / 在线更新 / IPTV / TVBox。
 *
 * 抽出来是因为「套餐」和「单终端」需要一模一样的控件——套餐就是一份可复用的
 * 配置，终端只是绑定了某份套餐。两者共用同一套 data-df 路径，写入的都是
 * state.doc.sections，所以不存在「套餐能改但终端不支持」的字段。
 */
/**
 * 退出弹窗二维码：允许直接上传图片。
 *
 * 之前只有一个「二维码图片地址」输入框——用户手里是张截图，没有可填的 URL，
 * 等于这个功能不可用。现在上传到云端（POST /api/assets）后自动回填成
 * `/api/assets?id=as_xxx` 的绝对地址，终端照常用 CachedNetworkImage 拉。
 */
function qrImageField() {
  const value = String(getPath(state.doc.sections, 'startup.exitDialog.qrImageUrl') || '');
  const isImage = /^https?:\/\//i.test(value) || value.startsWith('data:');
  return '<label class="df-field"><span>二维码图片</span>'
    + '<input type="text" data-df="startup.exitDialog.qrImageUrl" value="' + esc(value)
    + '" placeholder="留空 = 用内置图片；也可以直接上传">'
    + '</label>'
    + '<div class="qr-upload">'
    + '<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-qr-upload>'
    + '<span class="meta">PNG / JPG / WEBP / GIF，≤ 512 KB</span>'
    + '</div>'
    + '<div class="qr-preview-box">'
    + (isImage
      ? '<img class="qr-preview" src="' + esc(value) + '" alt="二维码">'
      : '<span class="meta">未设置，终端使用内置二维码</span>')
    + '</div>';
}

async function uploadQrImage(file) {
  if (!state.doc || !file) return;
  if (file.size > 512 * 1024) {
    message('图片请小于 512 KB：二维码不需要大图，压缩后再传。', 'err');
    return;
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
  try {
    const res = await request('/api/assets', {
      write: true, method: 'POST',
      body: JSON.stringify({ data: dataUrl, name: file.name }),
    });
    const base = (state.base || window.location.origin).replace(/\/$/, '');
    const url = /^https?:/i.test(res.url) ? res.url : base + res.url;
    setPath(state.doc.sections, 'startup.exitDialog.qrImageUrl', url);
    markDirty();
    toast('二维码已上传');
    render();
  } catch (error) {
    message('上传失败：' + error.message + hintOf(error), 'err');
  }
}

/**
 * 上传更新清单（version.json）。
 *
 * 用途：把清单托在云端，终端就完全不需要访问 GitHub —— 配合「按架构的安装包」填自己的
 * 下载直链，国内网络也能正常收到更新。上传成功后自动把更新源切成 upload 并回填绝对
 * 地址，省得用户自己拼 `/api/update/manifest`。
 */
async function uploadUpdateManifest(file) {
  if (!state.doc || !file) return;
  if (file.size > 256 * 1024) {
    message('清单请小于 256 KB（只放版本号、说明和历史，不要塞 APK）。', 'err');
    return;
  }
  let manifest;
  try {
    manifest = JSON.parse(await file.text());
  } catch (error) {
    message('不是合法的 JSON 文件：' + error.message, 'err');
    return;
  }
  try {
    const res = await request('/api/update/manifest', {
      write: true, method: 'POST',
      body: JSON.stringify({ manifest: manifest, name: file.name }),
    });
    const base = (state.base || window.location.origin).replace(/\/$/, '');
    const url = /^https?:/i.test(res.url) ? res.url : base + res.url;
    setPath(state.doc.sections, 'update.source', 'upload');
    setPath(state.doc.sections, 'update.manifestUrl', url);
    markDirty();
    toast('清单已上传：' + res.version + '（' + Math.round(res.bytes / 1024) + ' KB）');
    render();
  } catch (error) {
    message('上传失败：' + error.message + hintOf(error), 'err');
  }
}

/**
 * 首页壁纸（全局背景）：上传到 /api/assets 后下发绝对 http(s) 地址。
 * 与二维码共用同一上传通道，受同一上限（512 KB）约束——建议 16:9 横图压缩后上传。
 */
function wallpaperField(includeHeading) {
  const value = String(getPath(state.doc.sections, 'navigation.wallpaper.imageUrl') || '');
  const isImage = /^https?:\/\//i.test(value) || value.startsWith('data:');
  // 弹窗标题已经写了模块名，体内再挂一个 h3 会重复；老调用点不传参时保持原样。
  return (includeHeading === false ? ''
    : '<h3 style="margin-top:24px">首页壁纸（全局背景）</h3>') +
    '<p class="hint">上传后下发到所有终端的主界面背景。留空或关闭开关时终端沿用本地壁纸设置。</p>' +
    checkline('navigation.wallpaper.enabled', '启用云端壁纸') +
    '<label class="df-field"><span>壁纸图片地址（http/https）</span>' +
      '<input type="text" data-df="navigation.wallpaper.imageUrl" value="' + esc(value) +
      '" placeholder="留空 = 终端用本地壁纸；也可以直接上传">' +
    '</label>' +
    '<div class="qr-upload">' +
      '<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-wallpaper-upload>' +
      '<span class="meta">PNG / JPG / WEBP / GIF，≤ 512 KB，建议 16:9 横图并压缩</span>' +
    '</div>' +
    '<div class="wp-preview-box">' +
      (isImage
        ? '<img class="qr-preview" src="' + esc(value) + '" alt="壁纸预览">'
        : '<span class="meta">未设置壁纸</span>') +
    '</div>' +
    '<div class="row">' +
      selectField('navigation.wallpaper.boxFit', '填充方式', [
        { value: 'cover', label: 'cover（铺满裁切，推荐）' },
        { value: 'contain', label: 'contain（完整显示）' },
        { value: 'fill', label: 'fill（拉伸）' },
        { value: 'fitWidth', label: 'fitWidth（按比例铺满宽）' },
        { value: 'fitHeight', label: 'fitHeight（按比例铺满高）' },
        { value: 'scaleDown', label: 'scaleDown（仅缩小）' },
        { value: 'none', label: 'none（原始尺寸）' },
      ]) +
      textField('navigation.wallpaper.blurSigma', '背景模糊（0-60，0 = 不模糊）', 'number') +
      textField('navigation.wallpaper.maskOpacityPercent', '遮罩不透明度（0-100，越大文字越清晰）', 'number') +
    '</div>';
}

async function uploadWallpaper(file) {
  if (!state.doc || !file) return;
  if (file.size > 512 * 1024) {
    message('壁纸图片请小于 512 KB（与云端素材上限一致）。请用 16:9 横图并适当压缩：1920×1080 的 JPG 通常 200-400 KB。', 'err');
    return;
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
  try {
    const res = await request('/api/assets', {
      write: true, method: 'POST',
      body: JSON.stringify({ data: dataUrl, name: file.name }),
    });
    const base = (state.base || window.location.origin).replace(/\/$/, '');
    const url = /^https?:/i.test(res.url) ? res.url : base + res.url;
    setPath(state.doc.sections, 'navigation.wallpaper.imageUrl', url);
    setPath(state.doc.sections, 'navigation.wallpaper.enabled', true);
    markDirty();
    toast('壁纸已上传并启用');
    render();
  } catch (error) {
    message('上传失败：' + error.message + hintOf(error), 'err');
  }
}

/**
 * 套餐 / 单终端共用的配置模块。
 *
 * 内容越来越多后一整页铺开会找不到字段，这里把每节拆成「标题 + 摘要 +
 * 表单体」：外层只画上下列表，点一行才渲染对应模块的表单。所有 data-df /
 * data-df-multi / data-path 路径与原整页版完全一致，写入的还是
 * state.doc.sections，所以不会出现「弹窗里改了但保存不带」。
 */
function sectionModules() {
  const menus = menuItems();
  // 空分组就地补默认三大类：套餐与终端无关，界面不能因为「还没加载过文档」
  // 就渲染成空白。保存时这些默认值随之落库，与终端内置默认一致。
  const groups = ensureNavGroups();
  const childItems = menus;
  const noticeModes = [
    { value: 'once_per_revision', label: '每个新版本弹一次' },
    { value: 'always', label: '每次都弹' },
    { value: 'never', label: '不弹' },
  ];
  const prompts = [
    { value: 'silent', label: '静默' },
    { value: 'dialog', label: '弹窗提示' },
    { value: 'force', label: '强制更新' },
  ];
  const sec = (key) => (state.doc && state.doc.sections && isObj(state.doc.sections[key])
    ? state.doc.sections[key] : {});

  return [
    {
      id: 'navigation',
      title: '导航（左侧三大类）',
      summary: () => {
        const nav = sec('navigation');
        return (nav.managed ? '云端接管' : '本地默认') + ' · '
          + arr(nav.railMenuIds).length + ' 个二级菜单';
      },
      render: () => dfCheck('navigation.managed', '云端接管本节')
        + '<p class="meta">一级栏固定为 ' + esc(groups.map((g) => g.label).join(' / ') || 'IPTV / 影音 / 设置')
        + '；下面的白名单控制全局可见的二级菜单，分组勾选控制每个一级块展开哪些项。</p>'
        + dfSelect('navigation.defaultGroupId', '启动默认一级块',
          groups.map((g) => ({ value: g.id, label: g.label })))
        + dfMulti('navigation.railMenuIds', menus, (item) => item.name || item.id)
        + '<p class="meta">各一级块的二级菜单（终端取「白名单 ∩ 本块勾选」的交集，两处都要勾）：</p>'
        + (groups.length
          ? groups.map((group, index) =>
              '<p class="meta">' + esc(group.label || group.id) + '</p>'
              + dfMulti('navigation.groups.' + index + '.children', childItems,
                (item) => item.name || item.id)).join('')
          : '<p class="meta">当前文档还没有分组信息，保存一次后服务端会按默认三大类补齐。</p>'),
    },
    {
      id: 'wallpaper',
      title: '首页壁纸（全局背景）',
      summary: () => {
        const wp = getPath(state.doc && state.doc.sections, 'navigation.wallpaper') || {};
        return wp.enabled ? '已启用 · ' + String(wp.boxFit || 'cover') : '未启用';
      },
      render: () => wallpaperField(false),
    },
    {
      id: 'notice',
      title: '开机公告',
      summary: () => {
        const n = sec('startup').notice || {};
        if (!n.enabled) return '未启用';
        const hit = noticeModes.find((item) => item.value === n.mode);
        return '已启用 · ' + (hit ? hit.label : '每次都弹');
      },
      render: () => dfCheck('startup.notice.enabled', '启用公告')
        + dfCheck('startup.notice.dismissible', '允许关闭')
        + dfSelect('startup.notice.mode', '显示频率', noticeModes)
        + dfText('startup.notice.titleI18n.zh', '公告标题（中文）')
        + dfText('startup.notice.titleI18n.en', '公告标题（英文）')
        + dfTextArea('startup.notice.bodyI18n.zh', '公告正文（中文）')
        + dfTextArea('startup.notice.bodyI18n.en', '公告正文（英文）')
        + '<p class="meta">终端按系统语言选择中文/英文文案；标题与正文都留空时不弹公告。</p>'
        + noticePreviewHtml(),
    },
    {
      id: 'exitDialog',
      title: '退出 App 弹窗',
      summary: () => {
        const d = sec('startup').exitDialog || {};
        return d.enabled ? '云端接管 · ' + (d.dismissible ? '可取消' : '不可取消') : '本地默认';
      },
      render: () => dfCheck('startup.exitDialog.enabled', '云端接管退出弹窗（关闭则沿用本地默认）')
        + dfCheck('startup.exitDialog.dismissible', '可取消（关掉则只能退出）')
        + dfCheck('startup.exitDialog.showDonate', '显示捐赠二维码')
        + dfSelect('startup.exitDialog.mode', '显示频率', noticeModes)
        + dfText('startup.exitDialog.titleI18n.zh', '标题（中文）', 'text')
        + dfTextArea('startup.exitDialog.bodyI18n.zh', '正文（中文）', 3)
        + qrImageField()
        + dfText('startup.exitDialog.qrCaptionI18n.zh', '二维码下方标题（中文）', 'text')
        + dfText('startup.exitDialog.donateBodyI18n.zh', '捐赠说明（中文）', 'text')
        + dfText('startup.exitDialog.confirmTextI18n.zh', '确定按钮文案（中文）', 'text')
        + dfText('startup.exitDialog.cancelTextI18n.zh', '取消按钮文案（中文）', 'text'),
    },
    {
      id: 'update',
      title: '在线更新',
      summary: () => {
        const u = sec('update');
        if (!u.managed) return '本地默认';
        if (u.updateId) return '指定版本 · ' + u.updateId;
        return u.autoCheck ? '自动检查 · ' + (u.checkIntervalHours || 0) + ' 小时' : '手动检查';
      },
      render: () => dfCheck('update.managed', '云端接管本节')
        + dfSelect('update.updateId', '指定更新版本', updateVersionOptions())
        + '<p class="meta">选定版本后，绑定该套餐的终端会直接认定「有新版本」，'
        + '并从该版本的安装包地址下载：版本号、说明、按架构的直链会一起写进本节，'
        + '终端不必再去查云端清单。选「不指定」则维持原来的「按更新源查云端清单」。</p>'
        + dfCheck('update.autoCheck', '自动检查更新')
        + dfText('update.checkIntervalHours', '检查间隔（小时）', 'number')
        + dfSelect('update.prompt', '提示方式', prompts),
    },
    {
      id: 'iptv',
      title: 'IPTV 套餐下发',
      summary: () => {
        const iptv = sec('iptv');
        return arr(iptv.packageIds).length + ' 个源套餐'
          + (iptv.managed ? ' · 已接管' : '');
      },
      render: () => deviceIptvBlock(),
    },
    {
      id: 'headers',
      title: 'IPTV 请求头',
      summary: () => {
        const h = sec('iptv').requestHeaders || {};
        const count = ['userAgent', 'referer', 'cookie']
          .filter((key) => String(h[key] || '').trim()).length;
        return count ? '已填 ' + count + ' 项' : '沿用终端现值';
      },
      render: () => dfText('iptv.requestHeaders.userAgent', 'User-Agent')
        + dfText('iptv.requestHeaders.referer', 'Referer')
        + dfTextArea('iptv.requestHeaders.cookie', 'Cookie（形如 a=b; c=d）', 2)
        + '<p class="meta">这三项随拉流与播放请求一起带给源站，用于少数需要防盗链 Referer / 专用 UA 的源。'
        + '<b>留空＝不改动终端现有值</b>（升级后终端上已配好的请求头不会被清掉）；'
        + '改动按字段生效，不需要勾「云端接管本节」，终端下一次同步（约 3 分钟内）后生效。</p>',
    },
    {
      id: 'vod',
      title: 'TVBox 站点下发',
      summary: () => {
        const vod = sec('vod');
        return arr(vod.sourceIds).length + ' 条线路 · '
          + (vod.defaultSourceId ? '已设默认线路' : '默认线路自动');
      },
      render: () => deviceVodBlock(),
    },
    {
      id: 'pan',
      title: '网盘凭证下发',
      summary: () => {
        const pan = sec('pan');
        return arr(pan.accountIds).length + ' 个账号'
          + (pan.managed ? ' · 已接管' : '');
      },
      render: () => devicePanBlock(),
    },
  ];
}

/** 兼容旧调用点：一整页表单（调试/对比时用，界面本身已改成卡片入口）。 */
function sectionsFormHtml() {
  return '<div class="df-grid">'
    + sectionModules().map((mod) => sectionBlockHtml(mod)).join('')
    + '</div>';
}

function sectionBlockHtml(mod) {
  return '<div class="df-block" data-section-block="' + esc(mod.id) + '">'
    + '<h3>' + esc(mod.title) + '</h3>' + mod.render() + '</div>';
}

/** 上下模块列表：一行一个模块，从上往下依次排列。 */
function sectionCardsHtml() {
  return '<p class="hint">配置项已经按模块收进下面的列表：点一行只编辑这一块，'
    + '改完点「完成」；整份配置仍需点页面底部的保存/下发按钮才会生效。</p>'
    + '<div class="section-card-row">' + sectionModules().map((mod, index) =>
      '<button type="button" class="section-card" data-section="' + esc(mod.id) + '"'
      + ' title="编辑' + esc(mod.title) + '">'
      + '<span class="section-card-index">' + String(index + 1).padStart(2, '0') + '</span>'
      + '<strong>' + esc(mod.title) + '</strong>'
      + '<span class="section-card-summary">' + esc(mod.summary()) + '</span>'
      + '<span class="section-card-edit">点击编辑 →</span>'
      + '</button>').join('') + '</div>';
}

/** 弹窗只有在编辑套餐或单终端时才有意义；切页/返回列表时必须自动关掉。 */
function sectionModalAllowed() {
  return (state.activeTab === 'bundles' && !!state.bundleId) || state.extraMode === 'device';
}

function renderSectionModal() {
  const mask = $('sectionModal');
  if (!mask) return;
  const mod = state.sectionModalId ? sectionModules().find((item) => item.id === state.sectionModalId) : null;
  if (!mod || !sectionModalAllowed()) { closeSectionModal(); return; }
  mask.hidden = false;
  const title = $('sectionModalTitle');
  if (title) title.textContent = mod.title;
  const body = $('sectionModalBody');
  if (body) {
    // 部分控件（勾选线路 / 上传图片）会重绘面板；保留滚动位置，别把用户弹回顶部。
    const top = body.scrollTop;
    body.innerHTML = '<div class="df-grid">' + sectionBlockHtml(mod) + '</div>';
    body.scrollTop = top;
  }
}

function openSectionModal(id) {
  if (!sectionModalAllowed()) return;
  state.sectionModalId = id;
  renderSectionModal();
}

function closeSectionModal() {
  state.sectionModalId = '';
  const mask = $('sectionModal');
  if (mask) mask.hidden = true;
}

function renderDeviceEditor() {
  if (!state.doc) return '<p class="muted">请先连接云端。</p>';
  const id = state.drawerDeviceId;
  const device = deviceById(id) || {};

  return '<h2>单终端配置 · ' + esc(device.alias || id) + '</h2>'
    + '<p class="hint">以下设置<b>只对 <code>' + esc(id) + '</code> 生效</b>，'
    + '不会影响其它终端或全局模板。若这台终端已绑定套餐，套餐每次同步都会覆盖这里的改动——'
    + '<b>要长期生效请改套餐</b>。改完点「下发配置」：先保存本页改动，再生成新 revision，'
    + '终端（3.0.18+）约 3 分钟内自动同步；影音页的「重新获取配置」可让终端立即重拉。</p>'
    + sectionCardsHtml()
    + '<div class="toolbar" style="margin-top:16px">'
    + '<button class="primary" data-extra="device-push">下发配置到这台终端</button>'
    + '<button class="ghost" data-extra="device-save">仅保存（不生成额外 revision）</button>'
    + '<button class="ghost" data-extra="close">关闭</button>'
    + '</div>';
}

async function openDeviceEditor(id) {
  if (state.dirty && !window.confirm('当前有未保存的改动，切换配置对象会丢弃，继续？')) return;
  if (state.deviceId !== id) {
    state.deviceId = id;
    renderDeviceSelect();
    await load();
  }
  state.drawerDeviceId = id;
  state.extraMode = 'device';
  renderExtra();
  $('extra').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderExtra() {
  const node = $('extra');
  if (!state.extraMode) { node.hidden = true; node.innerHTML = ''; return; }
  node.hidden = false;
  if (state.extraMode === 'raw') {
    node.innerHTML = '<h2>原始配置 JSON</h2><p class="hint">可直接编辑整份文档，保存时只提交 sections。schemaVersion 必须为 1。</p>' +
      '<textarea class="raw" id="rawText">' + esc(JSON.stringify(state.doc, null, 2)) + '</textarea>' +
      '<div class="toolbar" style="margin-top:12px">' +
        '<button class="ghost" data-extra="raw-apply">应用到表单</button>' +
        '<button class="ghost" data-extra="close">关闭</button></div>';
  } else if (state.extraMode === 'diff') {
    node.innerHTML = '<h2>本次改动</h2><pre class="diff">' + esc(diffLines()) + '</pre>' +
      '<div class="toolbar" style="margin-top:12px"><button class="ghost" data-extra="close">关闭</button></div>';
  } else if (state.extraMode === 'history') {
    const rows = (state.extraData || []).map((item) =>
      '<div class="history-row"><strong>revision ' + esc(item.revision) + '</strong>' +
      '<span class="meta">' + esc(item.updatedAt || '') + ' · ' + esc(item.size || 0) + ' B</span>' +
      '<button class="tiny" data-extra="rollback" data-rev="' + esc(item.revision) + '">回滚到此版本</button></div>').join('');
    node.innerHTML = '<h2>历史快照</h2><p class="hint">回滚会生成一个新 revision，不会覆盖历史记录。</p>' +
      (rows || '<p class="muted">暂无历史</p>') +
      '<div class="toolbar" style="margin-top:12px"><button class="ghost" data-extra="close">关闭</button></div>';
  } else if (state.extraMode === 'device') {
    node.innerHTML = renderDeviceEditor();
  }
}

/**
 * 顶栏只负责「状态」。
 *
 * 「当前编辑哪份文档」这个概念已经不存在了：云端只有 套餐 / 源 / 终端 三样东西，
 * 每台终端的配置由套餐渲染。所以 dropdown、保存、原始 JSON、查看改动、历史回滚
 * 这一整套按文档编辑的控件全部下线，顶栏只留连接状态、套餐库版本和在线数。
 */
function render() {
  const badge = $('bundleBadge');
  if (badge) {
    badge.textContent = '套餐库 r'
      + (state.bundleState === 'ready' ? state.bundleRevision : '—');
  }
  const devBadge = $('devBadge');
  if (devBadge) devBadge.hidden = !state.devMode;
  Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), (button) => {
    const active = button.dataset.tab === state.activeTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  renderPanel();
  renderExtra();
  // 扫码弹窗不在 #panel 里（它是 body 级遮罩），重绘面板时单独刷新。
  renderPanLogin();
}

/* ---------------- 操作 ---------------- */

/**
 * 目录 / 设备 / 资源库 / 套餐库的独立加载。
 *
 * 这四份数据都**不属于某台终端**：套餐里要选 IPTV 源、TVBox 站点、导航二级项，
 * 全都来自它们。以前只有点「连接并加载」才会拉取，于是没连设备时进套餐页，
 * 导航栏和 IPTV/TVBox 选择区都是空的，看起来像「不能选」。
 */
async function loadCatalogOnly() {
  if (!state.base) return null;
  try {
    state.catalog = await request('/api/config/catalog');
    return state.catalog;
  } catch (_) {
    return null;
  }
}

async function loadDevicesOnly() {
  if (!state.base) return;
  try {
    const data = await request('/api/devices');
    state.devices = data.devices || [];
    state.blocked = data.blocked || [];
    state.onlineWindow = data.onlineWindowMinutes || 30;
  } catch (_) {
    // 设备列表拿不到不影响套餐编辑，静默降级。
  }
}

/**
 * 进入某个页签前，把该页依赖的远程数据补齐。
 * 已经加载过的不会重复请求；加载完成后重绘一次，加载态才会被真实内容替换。
 */
async function ensureRemoteData(tab) {
  if (!state.base || !state.token) return;
  const jobs = [];
  if (!state.catalog) jobs.push(loadCatalogOnly());
  if (tab === 'bundles' || tab === 'iptv-lib' || tab === 'iptv-plan' || tab === 'vod-lib'
    || tab === 'update-lib') {
    if (state.libraryState !== 'ready' && state.libraryState !== 'loading') {
      jobs.push(loadLibrary(true));
    }
  }
  // 网盘账号库：网盘页要用，套餐/终端的「网盘凭证下发」也要用它列账号。
  if ((tab === 'pan-lib' || tab === 'bundles' || tab === 'devices')
    && state.panState !== 'ready' && state.panState !== 'loading') {
    jobs.push(loadPan(true));
  }
  // 通知配置：网盘页的自动测试开关/失效通知勾选、通知页自身都要用。
  if ((tab === 'notify' || tab === 'pan-lib') && !state.notify && state.notifyState !== 'loading') {
    jobs.push(loadNotify(true));
  }
  // 在线更新页要显示「几个套餐在引用这条版本」，套餐库也得就位。
  if ((tab === 'bundles' || tab === 'devices' || tab === 'update-lib')
    && state.bundleState !== 'ready' && state.bundleState !== 'loading') {
    jobs.push(loadBundles());
  }
  if ((tab === 'bundles' || tab === 'devices') && !arr(state.devices).length) {
    jobs.push(loadDevicesOnly());
  }
  if (!jobs.length) return;
  render();
  await Promise.all(jobs);
  render();
}

/**
 * 顶部「连接 / 刷新数据」。
 *
 * 只拉四份与终端无关的数据：目录、设备表、资源库、套餐库。设备文档不再读——
 * 它现在只是「套餐的渲染结果」，没有编辑入口。
 */
async function reloadAll() {
  syncConnection();
  // 地址固定同源，不会为空；保留兜底只为兼容旧代码路径。
  if (!state.base) state.base = window.location.origin;
  localStorage.setItem('purelive_config_base', state.base);
  saveSession();
  clearMessage();
  statusText('正在连接…');
  try {
    const health = await request('/health');
    state.devMode = !!health.devMode;
    // 强制重拉：用户点「刷新数据」就是不信任缓存。
    state.catalog = null;
    state.bundleState = 'idle';
    state.libraryState = 'idle';
    state.panState = 'idle';
    state.notifyState = 'idle';
    await Promise.all([
      loadCatalogOnly(), loadDevicesOnly(), loadLibrary(true), loadBundles(), loadPan(true),
      loadNotify(true),
    ]);
    const online = arr(state.devices).filter((d) => d.online && !d.hidden).length;
    statusText('已就绪 · 在线 ' + online + ' / 共 ' + arr(state.devices).length + ' 台');
    render();
    toast('数据已刷新');
  } catch (error) {
    statusText('连接失败');
    message('连接失败：' + error.message + hintOf(error), 'err');
  }
}

async function load() {
  clearMessage();
  syncConnection();
  localStorage.setItem('purelive_config_base', state.base);
  saveSession();
  statusText('正在连接…');
  try {
    const health = await request('/health');
    state.devMode = !!health.devMode;
    const [doc, catalog, deviceData] = await Promise.all([
      request('/api/config'),
      request('/api/config/catalog'),
      request('/api/devices').catch(() => ({ devices: [] })),
    ]);
    state.devices = deviceData.devices || [];
    state.blocked = deviceData.blocked || [];
    state.onlineWindow = deviceData.onlineWindowMinutes || 30;
    renderDeviceSelect();
    state.doc = doc;
    state.original = clone(doc);
    state.catalog = catalog;
    state.revision = doc.revision;
    state.dirty = false;
    state.extraMode = null;
    // 切到具体终端时退出套餐编辑态，否则保存会写错端点。
    state.bundleId = '';
    state.editing = state.deviceId ? 'device' : 'template';
    renderDeviceSelect();
    statusText('已连接（' + deviceLabel() + '，schemaVersion ' + doc.schemaVersion + '）');
    render();
    // 资源库 / 套餐库与设备无关，单独加载；加载失败不影响配置编辑。
    await Promise.all([loadLibrary(false), loadBundles()]);
    render();
    toast('配置加载成功');
  } catch (error) {
    statusText('连接失败');
    const guide = error.status === 401
      ? '\n\n「访问令牌（读）」请填 CONFIG_READ_TOKEN。写令牌只能用于保存，填到这里会 401。'
      : '';
    message('加载失败：' + error.message + hintOf(error) + guide, 'err');
  }
}

/**
 * 保存前清掉「由资源库派生」的数据。
 * GET ?withPackages=1 会把被引用的库套餐和展开后的频道塞进文档，
 * 原样 PUT 等于把它们再存一份，会把设备文档撑大；服务端下次 GET 会重新展开。
 */
function sectionsForSave() {
  const sections = clone(state.doc.sections);
  // bundleStamp 是服务端渲染套餐时写进设备文档的标记，不是用户配置。
  // 跟着 PUT 上去只会变成一条「忽略未知节」的警告。
  delete sections.bundleStamp;
  const iptv = sections.iptv;
  if (isObj(iptv) && iptv.lockLibrary !== true && arr(iptv.packageIds).length) {
    const refIds = new Set(arr(iptv.packageIds));
    iptv.packages = arr(iptv.packages).filter((pkg) => !refIds.has(pkg.id));
    iptv.channels = [];
    iptv.groups = [];
  }
  // vod 同理：引用库时 sources/sites 是 GET 的展开产物，写回去等于把一份
  // 快照固化成人工配置，库一改就和文档里的副本对不上。
  // 只有锁定（lockLibrary）才保留，因为那时它确实是「不跟随库」的快照。
  const vod = sections.vod;
  if (isObj(vod) && vod.lockLibrary !== true && arr(vod.sourceIds).length) {
    vod.sources = [];
    vod.sites = [];
  }
  return sections;
}

async function save() {
  // 套餐编辑写 /api/bundles，终端/模板编辑写 /api/config：两条链路语义不同，
  // 不能共用一个端点（套餐没有「设备 revision」概念）。
  if (state.editing === 'bundle') {
    if (!state.bundleId) return;
    return saveBundle();
  }
  if (!state.doc || !state.dirty) return;
  clearMessage();
  const saveButton = $('btnSave');
  if (saveButton) saveButton.disabled = true;
  try {
    const result = await request('/api/config', {
      write: true,
      method: 'PUT',
      headers: { 'If-Match': String(state.revision) },
      body: JSON.stringify({ sections: sectionsForSave(), expectedRevision: state.revision }),
    });
    state.revision = result.revision;
    state.original = clone(state.doc);
    state.dirty = false;
    state.extraMode = null;
    statusText('已保存，revision ' + result.revision);
    message('保存成功，revision ' + result.revision +
      ((result.warnings && result.warnings.length) ? '\n服务端兜底提示：\n' + result.warnings.join('\n') : '') +
      (result.devMode ? '\n注意：当前为开发模式，接口未鉴权。' : ''), 'ok');
    render();
  } catch (error) {
    if (error.status === 409 && error.data && error.data.document) {
      statusText('版本冲突');
      message('云端配置已被其他设备修改（当前 revision ' + error.data.currentRevision +
        '）。请载入云端最新版后再重新编辑，避免覆盖他人改动。', 'err');
      $('message').innerHTML += '<div class="toolbar" style="margin-top:10px">' +
        '<button class="ghost" data-conflict="reload">载入云端最新版</button></div>';
    } else {
      const guide = error.status === 401
        ? '\n\n「保存令牌（写）」请填 CONFIG_WRITE_TOKEN。读令牌只能用于加载，保存会 401；留空时会用访问令牌。'
        : '';
      message('保存失败：' + error.message + hintOf(error) + guide, 'err');
    }
    render();
  }
}

async function showHistory() {
  try {
    const result = await request('/api/config/revisions?limit=30');
    state.extraData = result.revisions || [];
    state.extraMode = 'history';
    renderExtra();
  } catch (error) {
    message('读取历史失败：' + error.message, 'err');
  }
}

async function rollback(revision) {
  if (!window.confirm('确认回滚到 revision ' + revision + '？将生成一个新 revision。')) return;
  try {
    const result = await request('/api/config/rollback', {
      write: true,
      method: 'POST',
      body: JSON.stringify({ revision: Number(revision) }),
    });
    toast('已回滚，新 revision ' + result.revision);
    state.extraMode = null;
    await load();
  } catch (error) {
    message('回滚失败：' + error.message, 'err');
  }
}

function applyRaw() {
  try {
    const parsed = JSON.parse($('rawText').value);
    if (!parsed || parsed.schemaVersion !== 1 || !parsed.sections) {
      throw new Error('schemaVersion 必须为 1 且包含 sections');
    }
    state.doc = parsed;
    state.revision = parsed.revision;
    state.extraMode = null;
    markDirty();
    render();
    toast('已应用到表单');
  } catch (error) {
    message('原始 JSON 无效：' + error.message, 'err');
  }
}

/**
 * 把 `data-df` / `data-df-multi` 控件写进当前文档（套餐与终端共用同一套表单）。
 *
 * 之前这两个属性只在「单终端设置抽屉」里被监听，套餐页渲染进 #panel 后
 * 标题/正文/勾选框/下拉全都不生效——用户看到的是「填了没用」。
 */
function applyDfControl(target) {
  if (!state.doc) return false;
  if (target.dataset.df) {
    let value;
    if (target.type === 'checkbox') value = target.checked;
    else if (target.type === 'number') value = Number(target.value) || 0;
    else value = target.value;
    setPath(state.doc.sections, target.dataset.df, value);
    // 选定在线更新版本后，把版本号与按架构直链一起展开进本节：
    // 终端只读展开后的字段，选择本身没有下发意义。
    if (target.dataset.df === 'update.updateId') applyUpdateVersion(value);
    markDirty();
    // 线路行里的「设置默认」是 radio；重绘一次让徽标、按钮状态和套餐摘要同步。
    if (target.dataset.df === 'vod.defaultSourceId') render();
    // 公告文案改动即时反映到预览，不整页重绘（避免输入框失焦）。
    if (target.dataset.df.indexOf('startup.notice.') === 0) syncNoticePreview();
    return true;
  }
  if (target.dataset.dfMulti) {
    const path = target.dataset.dfMulti;
    const current = new Set(getPath(state.doc.sections, path) || []);
    if (target.checked) current.add(target.dataset.value);
    else current.delete(target.dataset.value);
    const next = [...current];
    setPath(state.doc.sections, path, next);
    // 勾了账号就顺手打开「云端接管本节」：两个开关分开时，用户只勾账号
    // 不勾开关，终端会整节跳过（云端存着凭证但电视报没配置）。
    if (path === 'pan.accountIds' && target.checked) {
      setPath(state.doc.sections, 'pan.managed', true);
    }
    markDirty();
    // 站点清单跟着「勾选的源」走：勾上/取消一个源必须立刻重绘，
    // 否则下面列的还是上一次的站点，用户会以为勾了没反应。
    if (path === 'vod.sourceIds') {
      if (state.vodModalSource && !next.includes(state.vodModalSource)) state.vodModalSource = '';
      render();
    }
    return true;
  }
  return false;
}

function onFieldChange(target) {
  if (!state.doc) return;
  const path = target.dataset.path;
  if (path) {
    let value;
    if (target.type === 'checkbox') value = target.checked;
    else if (target.type === 'number') value = Number(target.value);
    else value = target.value;
    setPath(state.doc.sections, path, value);
    markDirty();
    // 更新源一换，下面该填地址还是该上传文件就变了，必须立刻重绘。
    if (path === 'update.source') render();
    return;
  }
  if (target.dataset.special === 'mirror-preset') {
    if (!target.value) return;
    setPath(state.doc.sections, 'update.mirrorPrefix', target.value);
    markDirty();
    render();
    return;
  }
  if (target.dataset.special === 'mirror-urls') {
    state.doc.sections.update.mirrorUrls = target.value.split('\n')
      .map((line) => line.trim()).filter(Boolean);
    markDirty();
    return;
  }
  if (target.dataset.special === 'settings-paths') {
    state.doc.sections.navigation.settings.enabledEntryPaths = target.value.split('\n')
      .map((line) => line.trim()).filter(Boolean);
    markDirty();
  }
}

function onAction(button) {
  const action = button.dataset.action;
  if (action === 'goto-devices') { state.activeTab = 'devices'; render(); return; }
  if (action === 'goto-vod-lib') { state.activeTab = 'vod-lib'; render(); return; }
  if (action === 'vod-source-detail') {
    // 纯展开/收起，不改配置；别在这里 markDirty，否则取消勾选也算「未保存」。
    state.vodModalSource = state.vodModalSource === button.dataset.id ? '' : button.dataset.id;
    renderPanel();
    return;
  }
  if (action === 'menu-up' || action === 'menu-down') {
    const list = state.doc.sections.navigation.railMenuIds;
    const index = list.indexOf(button.dataset.id);
    const target = index + (action === 'menu-up' ? -1 : 1);
    if (index >= 0 && target >= 0 && target < list.length) {
      const tmp = list[index]; list[index] = list[target]; list[target] = tmp;
    }
  }
  markDirty();
  renderPanel();
}

function onMenuToggle(target) {
  const id = target.dataset.menu;
  const list = state.doc.sections.navigation.railMenuIds;
  const index = list.indexOf(id);
  if (target.checked && index < 0) list.push(id);
  if (!target.checked && index >= 0) list.splice(index, 1);
  markDirty();
  renderPanel();
}

/* ---------------- 事件绑定 ---------------- */

document.addEventListener('DOMContentLoaded', () => {
  // 连接信息优先级：本机改过（localStorage）> 服务端注入的默认值 > 空白。
  // 默认值由 EdgeOne 环境变量在响应页面时注入，不写进公开仓库。
  const injected = window.__PURETV_DEFAULTS__ || null;
  // 令牌直连已下线：历史版本留在浏览器里的读写令牌就地清掉，
  // 既不留死凭据，也避免下次启动被当成「已登录」。
  localStorage.removeItem('purelive_config_token');
  localStorage.removeItem('purelive_config_write_token');
  sessionStorage.removeItem('purelive_config_write_token');
  const savedBase = localStorage.getItem('purelive_config_base');
  // 地址没有输入框：注入值 / 历史值只用于兼容「API 与编辑器不同源」的部署。
  state.base = ((savedBase || (injected && injected.base) || window.location.origin) || '')
    .replace(/\/$/, '');

  // 「连接」现在只做一件事：把与终端无关的四份数据（目录 / 设备 / 资源库 / 套餐库）拉一次。
  // 设备文档不再是编辑对象——每台终端的配置由它绑定的套餐渲染。
  $('btnConnect').addEventListener('click', reloadAll);
  $('btnReload').addEventListener('click', reloadAll);

  // ---- 登录 / 账号 ----
  $('loginForm').addEventListener('submit', onLoginSubmit);
  $('btnLogout').addEventListener('click', logout);
  $('btnChangePassword').addEventListener('click', openPasswordDialog);
  $('pwdForm').addEventListener('submit', onPasswordSubmit);
  $('btnPwdCancel').addEventListener('click', () => { $('pwdMask').hidden = true; });

  // ---- IPTV 分组频道选择器 ----
  // 勾选状态只在「确定」时读 DOM，所以这里只需要按钮与筛选两个入口；
  // 每次点击重绘列表会丢焦点与滚动位置。
  const picker = $('planPicker');
  if (picker) {
    picker.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-picker]');
      if (button) { onPlanPickerAction(button); return; }
      if (event.target === picker) closePlanPicker();
    });
    picker.addEventListener('input', (event) => {
      const box = event.target.closest('input[data-picker-filter]');
      if (box) filterPlanPicker(box.value);
    });
    picker.addEventListener('change', (event) => {
      const select = event.target.closest('select[data-picker-source]');
      if (select) { switchPickerSource(select.value); return; }
      if (event.target && event.target.type === 'checkbox') {
        syncPickerCount();
        applyPickerOnlyPicked();
      }
    });
  }

  // ---- 套餐预览：只读弹窗，点分组名滚动到对应分组 ----
  const preview = $('planPreview');
  if (preview) {
    preview.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-preview]');
      if (button) {
        if (button.dataset.preview === 'close') { closePlanPreview(); return; }
        if (button.dataset.preview === 'goto') {
          const block = preview.querySelector('[data-preview-block="'
            + button.dataset.index + '"]');
          if (block) block.scrollIntoView({ block: 'start', behavior: 'smooth' });
          return;
        }
      }
      if (event.target === preview) closePlanPreview();
    });
  }

  // ---- 网盘扫码弹窗：二维码在本地渲染，状态由轮询更新 ----
  const panMask = $('panLogin');
  if (panMask) {
    panMask.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-pan]');
      if (button) { onPanAction(button); return; }
      // 点遮罩空白处等于「关闭」：扫码往往只是顺手看一眼，别逼用户找按钮。
      if (event.target === panMask) closePanLogin();
    });
  }

  // ---- 套餐 / 单终端模块弹窗：只代理弹窗内的控件，不重复 #panel 的全局监听 ----
  const sectionMask = $('sectionModal');
  if (sectionMask) {
    sectionMask.addEventListener('click', (event) => {
      const closeButton = event.target.closest('button[data-section-modal]');
      if (closeButton) { closeSectionModal(); return; }
      const actionButton = event.target.closest('button[data-action]');
      if (actionButton) { onAction(actionButton); return; }
      const libButton = event.target.closest('button[data-lib]');
      if (libButton) { onLibraryAction(libButton); return; }
      const panButton = event.target.closest('button[data-pan]');
      if (panButton) {
        // 跳到网盘页后弹窗已经没有宿主页面，留着只会盖住新页面。
        if (panButton.dataset.pan === 'goto-lib') closeSectionModal();
        onPanAction(panButton);
        return;
      }
      if (event.target === sectionMask) closeSectionModal();
    });
    sectionMask.addEventListener('change', (event) => {
      const target = event.target;
      if ('qrUpload' in target.dataset) {
        const file = target.files && target.files[0];
        if (file) uploadQrImage(file);
        return;
      }
      if ('wallpaperUpload' in target.dataset) {
        const file = target.files && target.files[0];
        if (file) uploadWallpaper(file);
        return;
      }
      if (target.dataset.panInput) { onPanFormInput(target); return; }
      if (applyDfControl(target)) return;
      if (target.dataset.menu) onMenuToggle(target);
      else onFieldChange(target);
    });
    sectionMask.addEventListener('input', (event) => {
      const target = event.target;
      if (target.dataset.panInput) { onPanFormInput(target); return; }
      if (target.dataset.df || target.dataset.dfMulti) { applyDfControl(target); return; }
      if (target.tagName === 'TEXTAREA' || target.type === 'text' || target.type === 'number') {
        onFieldChange(target);
      }
    });
  }

  $('tabs').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-tab]');
    if (!button) return;
    state.activeTab = button.dataset.tab;
    render();
    // 套餐 / 源 / 终端页依赖的资源库、目录、设备表与「当前终端」无关，
    // 切过去就补一次，不需要先点「连接并加载」。
    ensureRemoteData(state.activeTab)
      .then(() => { if (state.activeTab === 'pan-lib') runPanCheckAll(false); })
      .catch(() => null);
  });

  // ---- 套餐管理 ----
  $('panel').addEventListener('click', (event) => {
    const sectionButton = event.target.closest('button[data-section]');
    if (sectionButton) { openSectionModal(sectionButton.dataset.section); return; }
    const button = event.target.closest('button[data-bundle]');
    if (!button) return;
    const action = button.dataset.bundle;
    if (action === 'create') createBundle();
    else if (action === 'reload') loadBundles().then(render);
    else if (action === 'edit') openBundle(button.dataset.id);
    else if (action === 'delete') deleteBundle(button.dataset.id);
    else if (action === 'default') setDefaultBundle(button.dataset.id, true);
    else if (action === 'undefault') setDefaultBundle(button.dataset.id, false);
    else if (action === 'back') closeBundle();
    else if (action === 'save') saveBundle();
    else if (action === 'dispatch') {
      const select = $('bundleDispatchDevice');
      dispatchBundle(select ? select.value : '', button.dataset.id);
    }
  });

  $('panel').addEventListener('change', (event) => {
    const target = event.target;
    // 终端列表里直接改套餐：选完即下发，不需要再点按钮。
    if ('deviceBundle' in target.dataset) {
      dispatchBundle(target.dataset.deviceBundle, target.value);
      return;
    }
    if (target.dataset.bundleField) {
      const bundle = bundleById(state.bundleId);
      if (!bundle) return;
      const field = target.dataset.bundleField;
      bundle[field] = target.value.slice(0, field === 'name' ? 64 : 200);
      state.dirty = true;
      const saveButton = $('btnSave');
      if (saveButton) saveButton.disabled = false;
    }
  });

  $('panel').addEventListener('input', (event) => {
    const target = event.target;
    if (!target.dataset.bundleField) return;
    const bundle = bundleById(state.bundleId);
    if (!bundle) return;
    const field = target.dataset.bundleField;
    bundle[field] = target.value.slice(0, field === 'name' ? 64 : 200);
    state.dirty = true;
    const saveButton = $('btnSave');
    if (saveButton) saveButton.disabled = false;
  });

  $('panel').addEventListener('change', (event) => {
    const target = event.target;
    if ('qrUpload' in target.dataset) {
      const file = target.files && target.files[0];
      if (file) uploadQrImage(file);
      return;
    }
    if ('wallpaperUpload' in target.dataset) {
      const file = target.files && target.files[0];
      if (file) uploadWallpaper(file);
      return;
    }
    if ('manifestUpload' in target.dataset) {
      const file = target.files && target.files[0];
      if (file) uploadUpdateManifest(file);
      return;
    }
    if (target.dataset.updInput || target.dataset.updUrl) { onUpdateFormInput(target); return; }
    if (target.dataset.libInput) { onLibraryInput(target); return; }
    // 套餐表单（#panel）的勾选框 / 下拉 / 数字框
    if (applyDfControl(target)) return;
    if (target.dataset.menu) onMenuToggle(target);
    else onFieldChange(target);
  });
  $('panel').addEventListener('input', (event) => {
    const target = event.target;
    if (target.dataset.notifyField || target.dataset.notifyInput === 'name') {
      onNotifyFormInput(target);
      return;
    }
    if (target.dataset.panInput) { onPanFormInput(target); return; }
    if (target.dataset.updInput || target.dataset.updUrl) { onUpdateFormInput(target); return; }
    if (target.dataset.libInput) {
      // 文件选择走 change，避免 input + change 重复读取同一份文件。
      if (target.type !== 'file') onLibraryInput(target);
      return;
    }
    if (target.dataset.df) { applyDfControl(target); return; }
    if (target.tagName === 'TEXTAREA' || target.type === 'text' || target.type === 'number') onFieldChange(target);
  });
  $('panel').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (button) onAction(button);
  });

  $('extra').addEventListener('click', (event) => {
    const sectionButton = event.target.closest('button[data-section]');
    if (sectionButton) { openSectionModal(sectionButton.dataset.section); return; }
    // 单终端抽屉复用 panel 里的网盘块（勾账号 / 去网盘配置 / 刷新账号库），
    // 这些按钮带的是 data-pan，必须在这里也接一次，否则抽屉里点了没反应。
    const panButton = event.target.closest('button[data-pan]');
    if (panButton) { onPanAction(panButton); return; }
    const libButton = event.target.closest('button[data-lib]');
    if (libButton) { onLibraryAction(libButton); return; }
    const button = event.target.closest('button[data-extra]');
    if (!button) return;
    const kind = button.dataset.extra;
    if (kind === 'close') { closeSectionModal(); state.extraMode = null; renderExtra(); }
    else if (kind === 'raw-apply') applyRaw();
    else if (kind === 'rollback') rollback(button.dataset.rev);
    else if (kind === 'device-save') save();
    else if (kind === 'device-push') pushToDevice(state.drawerDeviceId, true);
  });

  // 单终端全设置面板：所有字段用 data-df 路径直接写进当前设备文档。
  $('extra').addEventListener('change', (event) => {
    if (event.target.dataset.panInput) { onPanFormInput(event.target); return; }
    applyDfControl(event.target);
  });


  $('panel').addEventListener('click', (event) => {
    const notifyButton = event.target.closest('button[data-notify]');
    if (notifyButton) { onNotifyAction(notifyButton); return; }
    const panButton = event.target.closest('button[data-pan]');
    if (panButton) { onPanAction(panButton); return; }
    const libButton = event.target.closest('button[data-lib]');
    if (libButton) { onLibraryAction(libButton); return; }
    const batchButton = event.target.closest('button[data-batch]');
    if (batchButton) { onBatchAction(batchButton.dataset.batch); return; }
    const deviceButton = event.target.closest('button[data-device]');
    if (!deviceButton) return;
    const id = deviceButton.dataset.id;
    const action = deviceButton.dataset.device;
    if (action === 'push') { pushToDevice(id, false); return; }
    if (action === 'unblock') { deviceAction('unblock', id); return; }
    deviceAction(action, id);
  });

  $('panel').addEventListener('change', (event) => {
    const target = event.target;
    if (target.dataset.notifySetting) { saveNotifySettings(target); return; }
    if (target.dataset.notifyPick) {
      const picked = new Set(arr(state.notify && state.notify.settings && state.notify.settings.channelIds));
      if (target.checked) picked.add(target.dataset.notifyPick);
      else picked.delete(target.dataset.notifyPick);
      if (state.notify) state.notify.settings.channelIds = [...picked];
      request('/api/notify', {
        method: 'POST', write: true,
        body: JSON.stringify({ action: 'settings', settings: { channelIds: [...picked] } }),
      }).then(() => toast('失效通知渠道已保存')).catch((error) => {
        message('保存失败：' + error.message + hintOf(error), 'err');
      });
      return;
    }
    if (target.dataset.notifyField || target.dataset.notifyInput) { onNotifyFormInput(target); return; }
    // 账号改名：输入时只改模型，失焦/回车才落库，避免每敲一个字一次请求。
    if (target.dataset.panInput === 'label' && target.dataset.id) {
      savePanLabel(target.dataset.id);
      return;
    }
    if (target.dataset.pkg && state.doc) {
      // 勾选的是资源库套餐 id，写入 iptv.packageIds 并记录当时的资源库 revision。
      const iptv = iptvSection();
      const picked = new Set(arr(iptv.packageIds));
      if (target.checked) picked.add(target.dataset.pkg);
      else picked.delete(target.dataset.pkg);
      iptv.packageIds = [...picked];
      iptv.managed = true;
      markDirty();
      // 重绘一次：#序号 反映的是 packageIds 顺序，不重绘会看到旧编号。
      renderPanel();
      return;
    }
    if (target.dataset.deviceCheck) {
      if (target.checked) state.checkedDevices.add(target.dataset.deviceCheck);
      else state.checkedDevices.delete(target.dataset.deviceCheck);
      return;
    }
    if (target.dataset.batch === 'all') {
      const visible = state.devices.filter((d) => state.showHiddenDevices || !d.hidden);
      for (const d of visible) {
        if (target.checked) state.checkedDevices.add(d.id);
        else state.checkedDevices.delete(d.id);
      }
      renderPanel();
      return;
    }
    if (target.dataset.batch === 'show-hidden') {
      state.showHiddenDevices = target.checked;
      renderPanel();
    }
  });

  $('message').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-conflict]');
    if (button && button.dataset.conflict === 'reload') load();
    const bundleButton = event.target.closest('button[data-bundle]');
    if (bundleButton && bundleButton.dataset.bundle === 'reload') loadBundles().then(render);
  });

  render();
  // 终端在线 / 离线常驻显示：打开页面立即拉取，之后每 60 秒在页面可见时刷新。
  // 这条链路独立于 load()，配置文档加载失败、或没点「连接并加载」也能看到。
  loadDeviceStatus();
  window.setInterval(() => {
    if (document.visibilityState === 'visible') loadDeviceStatus();
  }, 60000);
  // 启动顺序：有会话 → 直接连接加载；否则弹登录框。
  // 未登录时一个业务请求都不发（会话过期时每个页签都会 401，那串红字没有意义）。
  if (savedSession()) {
    restoreSession();
  } else {
    syncConnection();
    showLogin();
  }
});
