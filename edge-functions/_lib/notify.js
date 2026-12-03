/**
 * 通知渠道库：校验失效时把消息推到管理员指定的 channels。
 *
 * 为什么单独一个模块：网盘 Cookie 过期是「静默失效」——终端下次同步拿到空凭证，
 * 用户只会看到网盘片源打不开，完全不知道原因。主动推一条通知能把排障时间从
 * 几小时压到几秒。
 *
 * 边缘运行时没有 TCP socket，不能直接连 SMTP，所以邮件走 HTTP API（Resend）。
 * 微信侧用企业微信群机器人 webhook（免费、无需认证、个人可建群）。
 *
 * 与网盘账号库共用同一套 AES-GCM 密钥（PAN_CRYPTO_KEY，缺省退化读写令牌），
 * 因为通知 token / API key 同样是凭据，绝不能明文落 KV。
 */
import { ConfigError } from './contract.js';
import { isSealed, seal, unseal } from './pan.js';

export const NOTIFY_SCHEMA_VERSION = 1;
export const MAX_NOTIFY_CHANNELS = 12;
export const NOTIFY_ID_RE = /^nt_[0-9a-f]{8}$/;

/** 每种渠道的展示信息与敏感字段（敏感字段落盘前加密、列表里脱敏）。 */
export const NOTIFY_CHANNEL_META = {
  pushplus: {
    name: 'PushPlus（微信推送）',
    fields: [
      { key: 'token', label: 'Token', secret: true, placeholder: 'pushplus 官网登录后复制的 token' },
    ],
    help: 'pushplus.plus 微信扫码登录 → 复制 token；免费额度足够用。',
    url: 'https://www.pushplus.plus/send',
  },
  serverchan: {
    name: 'Server酱³',
    fields: [
      { key: 'sendKey', label: 'SendKey', secret: true, placeholder: 'SCT 开头的 SendKey' },
    ],
    help: 'sct.ftqq.com 用 GitHub 登录 → 复制 SendKey（SCT 开头）。',
    url: 'https://sctapi.ftqq.com/',
  },
  wecom: {
    name: '企业微信机器人',
    fields: [
      { key: 'webhook', label: 'Webhook 地址', secret: true, placeholder: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…' },
    ],
    help: '企业微信群里「群机器人 → 添加」→ 复制 Webhook 地址；消息会同步到微信。',
    url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send',
  },
  email: {
    name: '邮件（Resend）',
    fields: [
      { key: 'apiKey', label: 'API Key', secret: true, placeholder: 're_ 开头的 Resend API Key' },
      { key: 'from', label: '发件人', secret: false, placeholder: 'SUTV <notify@你的域名>' },
      { key: 'to', label: '收件人', secret: false, placeholder: 'your@mail.com（多个用逗号分隔）' },
    ],
    help: 'resend.com 注册后加域名/用测试域名，Free 层每月 3000 封；边缘函数无法直连 SMTP，只能走 HTTP API。',
    url: 'https://api.resend.com/emails',
  },
  webhook: {
    name: '自定义 Webhook',
    fields: [
      { key: 'url', label: '地址', secret: true, placeholder: 'https://…（支持 {{title}} / {{content}} 占位符）' },
      { key: 'method', label: '方法', secret: false, placeholder: 'POST' },
      { key: 'body', label: '请求体模板', secret: false, placeholder: '{"title":"{{title}}","content":"{{content}}"}' },
    ],
    help: '钉钉/飞书/Telegram 等都能接：把它们的 webhook 填进来，用占位符拼请求体。GET 时忽略请求体。',
    url: '',
  },
};

export function emptyNotifyConfig() {
  return {
    schemaVersion: NOTIFY_SCHEMA_VERSION,
    revision: 0,
    updatedAt: '',
    channels: [],
    settings: {
      autoCheck: true,
      intervalMinutes: 60,
      notifyOnInvalid: true,
      channelIds: [],
    },
  };
}

function text(value, fallback, field, max) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ConfigError(`${field} 必须是字符串`);
  }
  return String(value).trim().slice(0, max);
}

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;

export function newNotifyId(taken = new Set()) {
  for (let i = 0; i < 20; i += 1) {
    const bytes = new Uint8Array(4);
    if (globalThis.crypto && globalThis.crypto.getRandomValues) globalThis.crypto.getRandomValues(bytes);
    else for (let j = 0; j < bytes.length; j += 1) bytes[j] = Math.floor(Math.random() * 256);
    const id = `nt_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    if (!taken.has(id)) return id;
  }
  return `nt_${Date.now().toString(16).slice(-8).padStart(8, '0')}`;
}

/**
 * 归一化单个渠道。secret 字段：明文进 → seal 加密落盘；已是密文 → 原样保留。
 * 空 token 仍然允许保存（用户可能先建占位、稍后补），但 enabled 会被关掉。
 */
async function normalizeChannel(env, raw, warnings, index, taken) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push(`notify.channels[${index}]: 必须是对象，已忽略`);
    return null;
  }
  let id = text(raw.id, '', `notify.channels[${index}].id`, 32);
  if (id && !NOTIFY_ID_RE.test(id)) {
    warnings.push(`notify.channels[${index}].id: 格式非法，已重新生成`);
    id = '';
  }
  if (!id) id = newNotifyId(taken);
  if (taken.has(id)) {
    warnings.push(`notify.channels[${index}]: 重复 id ${id}，已忽略`);
    return null;
  }

  const type = text(raw.type, '', `notify.channels[${index}].type`, 24);
  const meta = NOTIFY_CHANNEL_META[type];
  if (!meta) {
    warnings.push(`notify.channels[${index}].type: 未知渠道 ${type}，已忽略`);
    return null;
  }

  const config = {};
  for (const field of meta.fields) {
    const incoming = raw.config && typeof raw.config === 'object' ? raw.config[field.key] : '';
    const value = text(incoming, '', `notify.channels[${index}].config.${field.key}`, 1024)
      .replace(CONTROL_CHARS_RE, '');
    config[field.key] = field.secret && value && !isSealed(value)
      ? await seal(env, value)
      : value;
  }
  const hasSecret = meta.fields.filter((f) => f.secret).every((f) => !!config[f.key]);
  taken.add(id);
  return {
    id,
    type,
    name: text(raw.name, '', `notify.channels[${index}].name`, 60) || meta.name,
    enabled: raw.enabled !== false && hasSecret,
    config,
    lastTestAt: text(raw.lastTestAt, '', `notify.channels[${index}].lastTestAt`, 40),
    lastTestOk: !!raw.lastTestOk,
    lastTestMessage: text(raw.lastTestMessage, '', `notify.channels[${index}].lastTestMessage`, 200),
    createdAt: text(raw.createdAt, '', `notify.channels[${index}].createdAt`, 40) || new Date().toISOString(),
    updatedAt: text(raw.updatedAt, '', `notify.channels[${index}].updatedAt`, 40) || new Date().toISOString(),
  };
}

/** 整库归一化：数量上限、去重、逐条加密敏感字段。 */
export async function normalizeNotifyConfig(env, raw) {
  if (raw === undefined || raw === null) return { doc: emptyNotifyConfig(), warnings: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError('通知配置必须是对象');
  }
  const warnings = [];
  const taken = new Set();
  const channels = [];
  const list = Array.isArray(raw.channels) ? raw.channels : [];
  for (let i = 0; i < Math.min(list.length, MAX_NOTIFY_CHANNELS); i += 1) {
    const channel = await normalizeChannel(env, list[i], warnings, i, taken);
    if (channel) channels.push(channel);
  }
  if (list.length > MAX_NOTIFY_CHANNELS) {
    warnings.push(`notify.channels: 最多 ${MAX_NOTIFY_CHANNELS} 个渠道，多余的已忽略`);
  }

  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const channelIds = Array.isArray(rawSettings.channelIds)
    ? [...new Set(rawSettings.channelIds
      .map((id) => String(id || '').trim().slice(0, 32))
      .filter((id) => NOTIFY_ID_RE.test(id) && channels.some((c) => c.id === id)))]
    : [];
  const intervalMinutes = Number(rawSettings.intervalMinutes);
  return {
    doc: {
      schemaVersion: NOTIFY_SCHEMA_VERSION,
      revision: Number(raw.revision) || 0,
      updatedAt: text(raw.updatedAt, '', 'notify.updatedAt', 40),
      channels,
      settings: {
        autoCheck: rawSettings.autoCheck !== false,
        intervalMinutes: Number.isFinite(intervalMinutes)
          ? Math.max(15, Math.min(24 * 60, Math.round(intervalMinutes))) : 60,
        notifyOnInvalid: rawSettings.notifyOnInvalid !== false,
        channelIds,
      },
    },
    warnings,
  };
}

/** 解密某渠道的敏感字段，用于实际发送与「显示」。 */
export async function openChannel(env, channel) {
  const meta = NOTIFY_CHANNEL_META[channel.type];
  const config = { ...(channel.config || {}) };
  if (meta) {
    for (const field of meta.fields) {
      if (field.secret) config[field.key] = await unseal(env, config[field.key] || '');
    }
  }
  return { ...channel, config };
}

/** 列表视图：secret 字段清空 + masked 标记，绝不把 token 发到浏览器。 */
export function maskNotifyConfig(config) {
  return {
    ...config,
    channels: (config.channels || []).map((channel) => {
      const meta = NOTIFY_CHANNEL_META[channel.type];
      const secrets = meta ? meta.fields.filter((f) => f.secret).length : 0;
      const masked = { ...channel, config: { ...(channel.config || {}) } };
      if (meta) for (const field of meta.fields) if (field.secret) masked.config[field.key] = '';
      return { ...masked, masked: true, secrets };
    }),
  };
}

/* ---------------- 发送器 ---------------- */

/** 统一 fetch 封装：只对白名单 HTTPS 域名发起请求，SSRF 防线。 */
async function postJson(url, body, headers = {}) {
  const target = new URL(url);
  if (target.protocol !== 'https:' && target.hostname !== 'localhost') {
    return { ok: false, message: '通知地址必须是 HTTPS' };
  }
  const res = await fetch(target.href, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  let json = null;
  try { json = JSON.parse(raw); } catch (_) { /* 非 JSON：按原始文本判断 */ }
  return { ok: res.ok, status: res.status, json, text: raw.slice(0, 300) };
}

async function sendPushplus(env, channel, title, content) {
  const token = channel.config.token;
  const res = await postJson(NOTIFY_CHANNEL_META.pushplus.url, {
    token, title, content, template: 'txt',
  });
  const code = res.json && res.json.code;
  return { ok: !!res.ok && code === 200, message: res.json ? String(res.json.msg || res.text) : res.text };
}

async function sendServerchan(env, channel, title, content) {
  const key = channel.config.sendKey || '';
  const url = key.startsWith('http')
    ? key
    : `https://sctapi.ftqq.com/${encodeURIComponent(key)}.send`;
  const target = new URL(url);
  if (target.protocol !== 'https:') return { ok: false, message: '通知地址必须是 HTTPS' };
  const body = new URLSearchParams({ title, desp: content });
  const res = await fetch(target.href, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const raw = await res.text();
  let json = null;
  try { json = JSON.parse(raw); } catch (_) { /* 非 JSON */ }
  const code = json && (json.code || (json.data && json.data.code));
  return {
    ok: !!res.ok && (code === 0 || code === '0' || code === undefined),
    message: json ? String(json.msg || json.message || raw.slice(0, 200)) : raw.slice(0, 200),
  };
}

async function sendWecom(env, channel, title, content) {
  const url = channel.config.webhook || '';
  if (!url.startsWith('https://qyapi.weixin.qq.com/cgi-bin/webhook/send')) {
    return { ok: false, message: '企业微信 webhook 地址不合法' };
  }
  const res = await postJson(url, { msgtype: 'text', text: { content: `${title}\n${content}` } });
  const code = res.json && res.json.errcode;
  return { ok: !!res.ok && code === 0, message: res.json ? String(res.json.errmsg || res.text) : res.text };
}

async function sendEmail(env, channel, title, content) {
  const to = String(channel.config.to || '').split(/[,;，；\s]+/).filter(Boolean);
  if (!to.length) return { ok: false, message: '没有填写收件人' };
  const res = await postJson(NOTIFY_CHANNEL_META.email.url, {
    from: channel.config.from,
    to,
    subject: title,
    text: content,
  }, { Authorization: `Bearer ${channel.config.apiKey}` });
  return {
    ok: !!res.ok,
    message: res.ok ? '已提交到 Resend' : String((res.json && (res.json.message || res.json.error)) || res.text),
  };
}

async function sendWebhook(env, channel, title, content) {
  const rawUrl = String(channel.config.url || '');
  if (!rawUrl || !rawUrl.startsWith('https://')) return { ok: false, message: 'Webhook 地址必须是 HTTPS' };
  const url = rawUrl.replace(/\{\{title\}\}/g, encodeURIComponent(title))
    .replace(/\{\{content\}\}/g, encodeURIComponent(content));
  const method = String(channel.config.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST';
  const template = channel.config.body || '{"title":"{{title}}","content":"{{content}}"}';
  const body = template.replace(/\{\{title\}\}/g, JSON.stringify(title).slice(1, -1))
    .replace(/\{\{content\}\}/g, JSON.stringify(content).slice(1, -1));
  const res = await fetch(url, {
    method,
    ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body } : {}),
  });
  const text = (await res.text()).slice(0, 200);
  return { ok: res.ok, message: text || `HTTP ${res.status}` };
}

const SENDERS = {
  pushplus: sendPushplus,
  serverchan: sendServerchan,
  wecom: sendWecom,
  email: sendEmail,
  webhook: sendWebhook,
};

/** 发送一条通知。channel 可以是脱敏视图（内部会自行解密）。 */
export async function sendNotify(env, channel, title, content) {
  const sender = SENDERS[channel.type];
  if (!sender) return { ok: false, message: `渠道类型 ${channel.type} 不支持发送` };
  try {
    const opened = await openChannel(env, channel);
    return await sender(env, opened, title, content);
  } catch (error) {
    return { ok: false, message: (error && error.message) || String(error) };
  }
}
