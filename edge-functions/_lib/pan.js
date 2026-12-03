/**
 * 网盘账号库：结构归一化 + 加密存储 + 对外脱敏视图。
 *
 * 为什么单独一个库（`pan_current`）而不是塞进资源库：
 * - 资源库每次 GET /api/config 都要读，且是编辑器整库 PUT 的对象；账号里带
 *   第三方登录凭据，混进去会让每次保存资源库都顺手重写一遍 Cookie，
 *   还会被 revision 冲突牵连。分开存、按 id 引用更稳。
 * - 设备文档只保存 `pan.accountIds`，换 Cookie 只改库，几十台终端下次同步即生效。
 *
 * 存储的是**密文**：值统一用 AES-256-GCM 封（前缀 `v1:`），密钥由
 * `PAN_CRYPTO_KEY` 派生，未配置时退化用读写令牌派生（同一部署内稳定）。
 * 目的是「KV 被导出/快照泄漏时不能直接拿去登录网盘」，不是端到端加密——
 * 能读这个库的人本来就能改配置。
 */
import {
  ConfigError, MAX_PAN_ACCOUNTS, MAX_PAN_ENTRIES, MAX_PAN_KEY_LEN, MAX_PAN_VALUE_LEN,
  PAN_ACCOUNT_ID_RE, PAN_PREFS_FILE_RE, nowIso,
} from './contract.js';
import { PAN_PROVIDER_IDS } from './pan_providers.js';

export const PAN_SCHEMA_VERSION = 1;
/** 一个账号最多写几个键：主键 + 若干候选键（jar 版本不同键名不同）。 */
export const MAX_PAN_ACCOUNT_KEYS = 6;

const PAN_KEY_RE = /^[A-Za-z0-9_.-]{1,80}$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;
const SEALED_PREFIX = 'v1:';
const B64_PREFIX = 'b64:';

const clone = (value) => JSON.parse(JSON.stringify(value));

function text(value, fallback, field, max) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new ConfigError(`${field} 必须是字符串`);
  }
  return String(value).trim().slice(0, max);
}

/* ---------------- 加解密 ---------------- */

function toBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function fromBase64(value) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(value, 'base64'));
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const keyCache = new Map();

async function secretMaterial(env) {
  const explicit = ((env && env.PAN_CRYPTO_KEY) || '').trim();
  if (explicit) return `key:${explicit}`;
  const tokens = `${(env && env.CONFIG_WRITE_TOKEN) || ''}|${(env && env.CONFIG_READ_TOKEN) || ''}`.trim();
  return `tok:${tokens}`;
}

async function aesKey(env) {
  const material = await secretMaterial(env);
  if (keyCache.has(material)) return keyCache.get(material);
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle || typeof subtle.digest !== 'function') return null;
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(`sutv-pan|${material}`));
  const key = await subtle.importKey('raw', new Uint8Array(digest), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  keyCache.set(material, key);
  return key;
}

/** 明文 → 密文。运行时不支持 WebCrypto 时退化成 base64（并让上层记警告）。 */
export async function seal(env, plain) {
  const value = plain == null ? '' : String(plain);
  const key = await aesKey(env);
  if (!key) return B64_PREFIX + toBase64(new TextEncoder().encode(value));
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const cipher = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, new TextEncoder().encode(value),
  );
  return `${SEALED_PREFIX}${toBase64(iv)}:${toBase64(new Uint8Array(cipher))}`;
}

/** 密文 → 明文；无法解密时返回空串（旧密钥/被篡改都按「没有这个值」处理）。 */
export async function unseal(env, sealed) {
  const raw = sealed == null ? '' : String(sealed);
  if (!raw) return '';
  if (raw.startsWith(B64_PREFIX)) {
    try { return new TextDecoder().decode(fromBase64(raw.slice(B64_PREFIX.length))); } catch (_) { return ''; }
  }
  if (!raw.startsWith(SEALED_PREFIX)) return raw; // 明文本（早期手工写入/迁移中间态）
  const rest = raw.slice(SEALED_PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep < 0) return '';
  const key = await aesKey(env);
  if (!key) return '';
  try {
    const plain = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(rest.slice(0, sep)) },
      key,
      fromBase64(rest.slice(sep + 1)),
    );
    return new TextDecoder().decode(plain);
  } catch (_) {
    return '';
  }
}

export function isSealed(value) {
  const raw = String(value == null ? '' : value);
  return raw.startsWith(SEALED_PREFIX) || raw.startsWith(B64_PREFIX);
}

/* ---------------- 账号库结构 ---------------- */

export function emptyPanLibrary() {
  return {
    schemaVersion: PAN_SCHEMA_VERSION,
    revision: 0,
    updatedAt: '',
    accounts: [],
  };
}

export function newPanAccountId(taken = new Set()) {
  for (;;) {
    const bytes = new Uint8Array(4);
    if (globalThis.crypto && globalThis.crypto.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 4; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    const id = `pn_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * 归一化单个账号。入参的 `entries[].value` 允许是明文（编辑器提交）或密文
 * （从库里读出来再原样写回），后者跳过二次加密。
 */
async function normalizeAccount(env, raw, warnings, index, taken) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warnings.push(`pan.accounts[${index}]: 必须是对象，已忽略`);
    return null;
  }
  let id = text(raw.id, '', `pan.accounts[${index}].id`, 32);
  if (id && !PAN_ACCOUNT_ID_RE.test(id)) {
    warnings.push(`pan.accounts[${index}].id: 格式非法，已重新生成`);
    id = '';
  }
  if (!id) id = newPanAccountId(taken);
  if (taken.has(id)) {
    warnings.push(`pan.accounts[${index}]: 重复的账号 id ${id}，已忽略`);
    return null;
  }

  const provider = text(raw.provider, 'custom', `pan.accounts[${index}].provider`, 24) || 'custom';
  if (!PAN_PROVIDER_IDS.includes(provider)) {
    warnings.push(`pan.accounts[${index}].provider: 未知网盘 ${provider}，按自定义处理`);
  }

  const prefsFile = text(raw.prefsFile, '', `pan.accounts[${index}].prefsFile`, 64);
  if (!prefsFile || !PAN_PREFS_FILE_RE.test(prefsFile)) {
    warnings.push(`pan.accounts[${index}].prefsFile: 只接受 shared_prefs 目录下的 .xml 文件名，已忽略该账号`);
    return null;
  }

  const rawEntries = raw.entries;
  if (!Array.isArray(rawEntries) || !rawEntries.length) {
    warnings.push(`pan.accounts[${index}]: 没有键值对，已忽略`);
    return null;
  }
  const entries = [];
  for (const item of rawEntries.slice(0, MAX_PAN_ENTRIES)) {
    if (!item || typeof item !== 'object') continue;
    const key = text(item.key, '', `pan.accounts[${index}].entries.key`, MAX_PAN_KEY_LEN);
    if (!key || !PAN_KEY_RE.test(key)) {
      warnings.push(`pan.accounts[${index}].entries: 忽略非法键名 ${key}`);
      continue;
    }
    if (entries.some((entry) => entry.key === key)) continue;
    const value = item.value == null ? '' : String(item.value);
    const clean = isSealed(value)
      ? value
      : await seal(env, value.replace(CONTROL_CHARS_RE, '').trim().slice(0, MAX_PAN_VALUE_LEN));
    entries.push({ key, value: clean });
    if (entries.length >= MAX_PAN_ACCOUNT_KEYS) break;
  }
  if (!entries.length) {
    warnings.push(`pan.accounts[${index}]: 键名全部非法，已忽略`);
    return null;
  }
  taken.add(id);

  const status = ['ok', 'unverified', 'invalid'].includes(raw.status) ? raw.status : 'unverified';
  return {
    id,
    provider,
    label: text(raw.label, '', `pan.accounts[${index}].label`, 60) || prefsFile,
    prefsFile,
    entries,
    nickname: text(raw.nickname, '', `pan.accounts[${index}].nickname`, 60),
    note: text(raw.note, '', `pan.accounts[${index}].note`, 200),
    status,
    statusMessage: text(raw.statusMessage, '', `pan.accounts[${index}].statusMessage`, 200),
    verifiedAt: text(raw.verifiedAt, '', `pan.accounts[${index}].verifiedAt`, 40),
    // 失效通知去重：同一账号只在「有效 → 失效」翻转时推一次，避免每轮自动校验都轰炸。
    notifiedAt: text(raw.notifiedAt, '', `pan.accounts[${index}].notifiedAt`, 40),
    createdAt: text(raw.createdAt, '', `pan.accounts[${index}].createdAt`, 40) || nowIso(),
    updatedAt: text(raw.updatedAt, '', `pan.accounts[${index}].updatedAt`, 40) || nowIso(),
  };
}

/** 整库归一化：账号数量上限、去重、逐条加密。 */
export async function normalizePanLibrary(env, raw) {
  if (raw === undefined || raw === null) return { doc: emptyPanLibrary(), warnings: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError('网盘账号库必须是对象');
  }
  const warnings = [];
  const list = raw.accounts === undefined || raw.accounts === null ? [] : raw.accounts;
  if (!Array.isArray(list)) throw new ConfigError('pan.accounts 必须是数组');
  if (list.length > MAX_PAN_ACCOUNTS) {
    warnings.push(`账号超过 ${MAX_PAN_ACCOUNTS} 个上限，已截断`);
  }
  const taken = new Set();
  const accounts = [];
  for (let i = 0; i < Math.min(list.length, MAX_PAN_ACCOUNTS); i += 1) {
    const account = await normalizeAccount(env, list[i], warnings, i, taken);
    if (account) accounts.push(account);
  }
  return {
    doc: {
      schemaVersion: PAN_SCHEMA_VERSION,
      revision: 0,
      updatedAt: '',
      accounts,
    },
    warnings,
  };
}

/** 解密整库：给 /api/config 展开用（终端要拿到能直接写进 prefs 的明文）。 */
export async function openPanLibrary(env, library) {
  if (!library || !Array.isArray(library.accounts)) return emptyPanLibrary();
  const accounts = [];
  for (const account of library.accounts) {
    const entries = [];
    for (const entry of (Array.isArray(account.entries) ? account.entries : [])) {
      const value = await unseal(env, entry.value);
      if (!value) continue;
      entries.push({ key: entry.key, value });
    }
    if (entries.length) accounts.push({ ...account, entries });
  }
  return { ...library, accounts };
}

/** 脱敏视图：编辑器默认只看到「有几个键、值末 4 位」，点「显示」才走 reveal。 */
export function maskPanLibrary(library) {
  const out = clone(library || emptyPanLibrary());
  out.accounts = (out.accounts || []).map((account) => ({
    ...account,
    entries: (account.entries || []).map((entry) => ({
      key: entry.key,
      value: '',
      valueLength: 0,
      masked: true,
    })),
    secrets: (account.entries || []).length,
  }));
  return out;
}

/** 明文视图（reveal）：只给已登录的管理员，用于核对/迁移。 */
export async function revealPanLibrary(env, library) {
  const opened = await openPanLibrary(env, library);
  return {
    ...opened,
    accounts: opened.accounts.map((account) => ({
      ...account,
      secrets: account.entries.length,
    })),
  };
}
