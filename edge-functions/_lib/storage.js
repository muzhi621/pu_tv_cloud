/**
 * 存储层：优先 KV，KV 不可用时自动回退到 Blob。
 *
 * 键位布局（两种后端完全一致，便于随时切换）：
 *   config_current                    全局模板文档（新设备的初始配置来源）
 *   config_snapshot_000000NN          全局写入快照
 *   config_revisions                  全局快照索引
 *   device_<id>_current               某台设备的独立完整文档
 *   device_<id>_snapshot_000000NN     该设备的快照
 *   device_<id>_revisions             该设备的快照索引
 *   devices_index                     设备注册表（别名 / 上线时间 / 版本 / revision / 套餐）
 *   library_current                   全局资源库（IPTV 源/套餐 + TVBox 源/站点）
 *   bundles_current                   全局下发套餐库（导航/启动/退出弹窗/源选择）
 *
 * 「每设备完整独立」语义：不带 deviceId 的请求读写全局模板；带 deviceId 的请求读写
 * 该设备自己的完整文档。设备首次上线时自动以当前全局模板深拷贝一份（revision 0），
 * 之后两者互不影响；改全局不会覆盖已有设备，需要编辑器里逐台改或重置设备。
 *
 * 为什么要有 Blob 兜底：EdgeOne KV 需申请审核并绑定变量名，而 Blob 是
 * getStore("名字") 即用即得，首次调用自动建命名空间。KV 审批期间靠 Blob 即可运行。
 *
 * 一致性：Blob 统一用强一致读，保证写后立刻读到新 revision，ETag / If-Match
 * 乐观锁才有意义；两者都没有跨节点 CAS，多写入者并发仍可能出现 409，重试即可。
 *
 * 可通过 CONFIG_STORAGE=kv|blob 强制指定后端（默认 auto：有 KV 用 KV）。
 */
import {
  buildDocument, ConfigError, emptyBundles, emptyLibrary, BUNDLE_SCHEMA_VERSION,
  LIBRARY_SCHEMA_VERSION, nowIso, seedDocument,
} from './contract.js';

const KEY_CURRENT = 'config_current';
const KEY_INDEX = 'config_revisions';
const KEY_SNAPSHOT = (revision) => `config_snapshot_${String(revision).padStart(8, '0')}`;
const KEY_DEVICES = 'devices_index';
/** 全局资源库（IPTV 源/套餐 + TVBox 源/站点），与任何设备文档解耦。 */
const KEY_LIBRARY = 'library_current';
/** 全局下发套餐库（导航 + 启动/退出弹窗 + IPTV/TVBox 选择的具名组合）。 */
const KEY_BUNDLES = 'bundles_current';
const MAX_HISTORY = 100;
const MAX_DEVICES = 200;
const DEFAULT_BLOB_NAMESPACE = 'pu_tv_cloud';
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const clone = (value) => JSON.parse(JSON.stringify(value));

export class Conflict extends Error {
  constructor(current) {
    super('配置已被其他设备修改');
    this.name = 'Conflict';
    this.current = current;
  }
}

/** 没有任何可用存储时抛出，HTTP 层映射成 503 并给出可执行的修复提示。 */
export class StorageUnavailable extends Error {
  constructor(message) {
    super(message);
    this.name = 'StorageUnavailable';
  }
}

/** 校验并返回规范化的设备 id；空值表示「全局模板」，非法值直接 400。 */
export function normalizeDeviceId(raw) {
  const value = (raw || '').trim();
  if (!value) return null;
  if (!DEVICE_ID_RE.test(value)) {
    throw new ConfigError('deviceId 只能包含字母、数字、下划线或连字符，最长 64 位');
  }
  return value;
}

function scopeKeys(deviceId) {
  if (!deviceId) {
    return { current: KEY_CURRENT, index: KEY_INDEX, snapshot: KEY_SNAPSHOT };
  }
  const prefix = `device_${deviceId}_`;
  return {
    current: `${prefix}current`,
    index: `${prefix}revisions`,
    snapshot: (revision) => `${prefix}snapshot_${String(revision).padStart(8, '0')}`,
  };
}

/** KV 命名空间在 EdgeOne 里是「全局变量名」，不在 context.env 上。 */
function kvBinding(env) {
  const name = ((env && env.CONFIG_KV_BINDING) || 'PURETV_KV').trim();
  const candidates = [globalThis[name]];
  try {
    // 某些运行时把绑定挂成同名词法变量，用 typeof 探测不会抛 ReferenceError。
    if (typeof PURETV_KV !== 'undefined') candidates.push(PURETV_KV);
  } catch (_) { /* 未声明则忽略 */ }
  return candidates.find((c) => c && typeof c.get === 'function' && typeof c.put === 'function') || null;
}

let blobModule = null; // null=未加载/不可用；object=已加载模块

/**
 * 取 Blob Store。
 * - 测试和本地脚本可通过 globalThis.__PURETV_BLOB_STORE__ 注入内存实现。
 * - 生产环境由平台注入凭证（process.env.PAGES_BLOB_STS_ENV），SDK 自动认证。
 */
async function blobStore(env) {
  const injected = globalThis.__PURETV_BLOB_STORE__;
  if (injected) return injected;

  const namespace = ((env && env.CONFIG_BLOB_NAMESPACE) || '').trim() || DEFAULT_BLOB_NAMESPACE;
  if (!blobModule) {
    try {
      blobModule = await import('@edgeone/pages-blob');
    } catch (error) {
      throw new StorageUnavailable(
        `Blob SDK 未安装（${error && error.message}）：请在项目 package.json 保留 `
        + '@edgeone/pages-blob 依赖，并把安装命令设为 npm install',
      );
    }
  }
  if (typeof blobModule.getStore !== 'function') {
    throw new StorageUnavailable('Blob SDK 缺少 getStore 导出，请检查 @edgeone/pages-blob 版本');
  }
  try {
    return blobModule.getStore({ name: namespace, consistency: 'strong' });
  } catch (error) {
    throw new StorageUnavailable(
      `Blob 命名空间 ${namespace} 不可用（${error && error.message}）：`
      + 'Blob 只能在 Makers Functions 运行时内自动认证，本地脚本需额外提供 projectId 与 token',
    );
  }
}

/** 统一适配层：getJSON / put，KV 与 Blob 行为一致。 */
async function backend(env) {
  const forced = ((env && env.CONFIG_STORAGE) || 'auto').trim().toLowerCase();

  if (forced !== 'blob') {
    const kv = kvBinding(env);
    if (kv) {
      return {
        kind: 'kv',
        async getJSON(key) {
          const value = await kv.get(key, 'json');
          return value == null ? null : value;
        },
        async put(key, value) {
          await kv.put(key, value);
        },
      };
    }
    if (forced === 'kv') {
      throw new StorageUnavailable(
        'CONFIG_STORAGE=kv，但未检测到 KV 绑定：请把命名空间绑定到变量名 PURETV_KV，或改用 CONFIG_STORAGE=blob',
      );
    }
  }

  const store = await blobStore(env);
  return {
    kind: 'blob',
    async getJSON(key) {
      const value = await store.get(key, { type: 'json', consistency: 'strong' });
      return value == null ? null : value;
    },
    async put(key, value) {
      await store.set(key, value);
    },
  };
}

/** 供 /health 使用：报告当前实际生效的后端，失败不抛异常。 */
export async function describeStorage(env) {
  try {
    const db = await backend(env);
    return { backend: db.kind === 'kv' ? 'edgeone-kv' : 'edgeone-blob', ok: true };
  } catch (error) {
    return { backend: 'none', ok: false, error: error && error.message };
  }
}

/**
 * 读取配置文档。
 * - 全局：不存在时写 seed。
 * - 设备：不存在时以当前全局模板深拷贝一份（revision 0），此后完全独立。
 */
export async function read(env, deviceId = null) {
  const db = await backend(env);
  const keys = scopeKeys(deviceId);
  let document = await db.getJSON(keys.current);
  if (!document) {
    if (deviceId) {
      const template = (await db.getJSON(KEY_CURRENT)) || seedDocument();
      // 不能从 0 开始：终端首次启动会带 since=0，revision 0 会命中 304 而拿不到
      // 新设备复制出来的配置（尤其是模板已开启云端接管时）。从 1 起保证首包必达。
      const initial = Math.max(1, (template.revision || 0) + 1);
      document = buildDocument(clone(template.sections), initial, nowIso());
    } else {
      document = seedDocument();
    }
    await db.put(keys.current, JSON.stringify(document));
  }
  return document;
}

/**
 * 写入新 revision。
 *
 * options.snapshot === false 用于「非人工编辑」的追平写入（例如库变更后设备懒触发
 * 追平 libraryRevision）：只推进 current 里的 revision，不写快照也不动索引。
 * 否则库每改一次、每台设备心跳一次就各留一条历史，几天就能把真正的人工编辑
 * 快照（MAX_HISTORY=100）挤掉，回滚功能等于失效。
 * 这种情况下的 revision 没有快照，回滚它会得到「找不到快照」的 400。
 */
export async function write(env, sections, expectedRevision, deviceId = null, options = {}) {
  const db = await backend(env);
  const keys = scopeKeys(deviceId);
  let current = await db.getJSON(keys.current);
  if (!current) {
    if (deviceId) {
      const template = (await db.getJSON(KEY_CURRENT)) || seedDocument();
      current = buildDocument(clone(template.sections),
        Math.max(1, (template.revision || 0) + 1), nowIso());
    } else {
      current = seedDocument();
    }
  }
  if (current.revision !== expectedRevision) throw new Conflict(current);

  const document = buildDocument(sections, expectedRevision + 1, nowIso());
  const payload = JSON.stringify(document);
  const withSnapshot = options.snapshot !== false;

  // 并发边界：上面已按 revision 做乐观锁校验，但 OSS/EdgeOne KV/Blob 都不提供
  // 跨节点原子 CAS，"读 current → 写 current"之间另一实例仍可能提交同 revision，
  // 后写静默覆盖前写。这不是代码层能彻底解决的——部署必须把业务写并发限制为 1
  // （见 docs/DEPLOY_EDGEONE.md）；彻底解决要迁移到支持条件写的存储。
  // 不在这里加"写前二次读"：它同样非原子，只是把窗口挪位置，还会破坏单实例内
  // 连续写入的正确性（同一请求内前一次 write 的结果会被后一次误判为冲突）。

  if (withSnapshot) {
    // 先写不可变快照，再切换 current，避免 current 指向不存在的历史。
    await db.put(keys.snapshot(document.revision), payload);
  }
  await db.put(keys.current, payload);

  if (withSnapshot) {
    const index = (await db.getJSON(keys.index)) || [];
    index.unshift({
      revision: document.revision,
      updatedAt: document.updatedAt,
      size: new TextEncoder().encode(payload).length,
    });
    await db.put(keys.index, JSON.stringify(index.slice(0, MAX_HISTORY)));
  }

  if (deviceId) {
    const devices = (await db.getJSON(KEY_DEVICES)) || [];
    const item = devices.find((entry) => entry.id === deviceId);
    if (item) {
      item.revision = document.revision;
      item.editedAt = document.updatedAt;
      await db.put(KEY_DEVICES, JSON.stringify(devices));
    }
  }
  return document;
}

export async function revisions(env, limit = 20, deviceId = null) {
  const db = await backend(env);
  const n = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 20, MAX_HISTORY));
  const index = (await db.getJSON(scopeKeys(deviceId).index)) || [];
  return index.slice(0, n);
}

export async function readRevision(env, revision, deviceId = null) {
  const db = await backend(env);
  return (await db.getJSON(scopeKeys(deviceId).snapshot(revision))) || null;
}

export async function rollback(env, revision, deviceId = null) {
  const snapshot = await readRevision(env, revision, deviceId);
  if (!snapshot) throw new ConfigError(`找不到 revision ${revision} 的快照`);
  const current = await read(env, deviceId);
  return write(env, snapshot.sections, current.revision, deviceId);
}

/* ---------------- 全局资源库 ---------------- */

/** 读资源库；从未写过时返回默认空库（revision 0），调用方无需判空。 */
export async function readLibrary(env) {
  const db = await backend(env);
  const value = await db.getJSON(KEY_LIBRARY);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyLibrary();
  return value;
}

/**
 * 写资源库：与配置文档同样的 If-Match 乐观锁语义（expectedRevision 不符抛 Conflict）。
 * 库不保留快照历史：它只是「共享字典」，设备文档里才是真正下发的配置。
 */
export async function writeLibrary(env, library, expectedRevision) {
  const db = await backend(env);
  const current = (await db.getJSON(KEY_LIBRARY)) || emptyLibrary();
  if (current.revision !== expectedRevision) throw new Conflict(current);
  const next = {
    ...library,
    schemaVersion: LIBRARY_SCHEMA_VERSION,
    revision: expectedRevision + 1,
    updatedAt: nowIso(),
  };
  await db.put(KEY_LIBRARY, JSON.stringify(next));
  return next;
}

/* ---------------- 全局下发套餐库 ---------------- */

/** 读套餐库；从未写过时返回空库（revision 0）。 */
export async function readBundles(env) {
  const db = await backend(env);
  const value = await db.getJSON(KEY_BUNDLES);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyBundles();
  return value;
}

/**
 * 写套餐库：与资源库同样的 If-Match 乐观锁语义。
 *
 * 套餐本身保留 revision，设备文档靠 bundleStamp 记录「渲染自哪一版套餐」，
 * 所以改一次套餐，所有绑定该套餐的设备在下次 GET 时各推进一格 revision，
 * 不需要批量写设备（设备再多也不会把一次保存放大成 N 次写）。
 */
export async function writeBundles(env, bundles, expectedRevision) {
  const db = await backend(env);
  const current = (await db.getJSON(KEY_BUNDLES)) || emptyBundles();
  if (current.revision !== expectedRevision) throw new Conflict(current);

  // 逐套餐自增 revision：只有内容真的变了才 +1，绑定别的套餐的设备不会被牵连重写。
  // 用 sections + name + remark 比对（而不是整个对象），避免 updatedAt 每次都不同
  // 导致「什么都没改也推进版本」。
  const previous = new Map((current.items || []).map((item) => [item.id, item]));
  const items = (bundles.items || []).map((item) => {
    const before = previous.get(item.id);
    const same = !!before
      && JSON.stringify(before.sections) === JSON.stringify(item.sections)
      && before.name === item.name
      && (before.remark || '') === (item.remark || '');
    const revision = before
      ? (same ? (before.revision || 1) : (before.revision || 0) + 1)
      : 1;
    return {
      ...item,
      revision,
      createdAt: (before && before.createdAt) || item.createdAt || nowIso(),
      updatedAt: same ? before.updatedAt : nowIso(),
    };
  });

  // 默认套餐在套餐被删后必须立刻失效，否则新终端会指向一个不存在的 id，
  // 表现成「新设备上线后什么都没拿到」。
  const defaultBundleId = items.some((item) => item.id === bundles.defaultBundleId)
    ? bundles.defaultBundleId : '';
  const next = {
    ...bundles,
    items,
    defaultBundleId,
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    revision: expectedRevision + 1,
    updatedAt: nowIso(),
  };
  await db.put(KEY_BUNDLES, JSON.stringify(next));
  return next;
}

/**
 * 统计绑定了这些套餐的设备台数。用于编辑器保存前提示影响面。
 */
export async function countBundleDevices(env, bundleIds = []) {
  const wanted = new Set(bundleIds);
  if (!wanted.size) return 0;
  const db = await backend(env);
  const devices = (await db.getJSON(KEY_DEVICES)) || [];
  return devices.filter((entry) => entry && wanted.has(entry.packageId)).length;
}

/* ---------------- 网盘账号库 ---------------- */

/**
 * 全局网盘账号库：Cookie 与 prefs 键名存在这里，设备/套餐只保留 id 引用。
 *
 * 与资源库一样按 revision 做乐观锁；账号数量是个位数级别，整库重写没有压力。
 * 值在写入前已由 _lib/pan.js 加密（`v1:` 前缀），本层不碰明文。
 */
const KEY_PAN = 'pan_current';

export async function readPanLibrary(env) {
  const db = await backend(env);
  const value = await db.getJSON(KEY_PAN);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { schemaVersion: 1, revision: 0, updatedAt: '', accounts: [] };
  }
  if (!Array.isArray(value.accounts)) value.accounts = [];
  return value;
}

export async function writePanLibrary(env, library, expectedRevision) {
  const db = await backend(env);
  const current = (await db.getJSON(KEY_PAN)) || { revision: 0, accounts: [] };
  const currentRevision = Number.isInteger(current.revision) ? current.revision : 0;
  if (currentRevision !== expectedRevision) throw new Conflict(current);
  const next = {
    schemaVersion: 1,
    revision: expectedRevision + 1,
    updatedAt: nowIso(),
    accounts: Array.isArray(library.accounts) ? library.accounts : [],
  };
  await db.put(KEY_PAN, JSON.stringify(next));
  return next;
}

/* ---------------- 扫码登录会话 ---------------- */

/**
 * 扫码会话（`pan_login_<id>`）：保存 token/uid/sign 这类**短期**中间态。
 *
 * 边缘函数无状态，start 与 poll 是两个独立请求，只能落盘；10 分钟过期，
 * 每次轮询顺带清理（没有 delete API，用写 null 表示已失效）。
 */
const KEY_PAN_LOGIN = (id) => `pan_login_${id}`;
export const PAN_LOGIN_TTL_MS = 10 * 60 * 1000;

export async function writePanSession(env, id, value) {
  await writeMeta(env, KEY_PAN_LOGIN(id), value);
  return value;
}

export async function readPanSession(env, id) {
  const value = await readMeta(env, KEY_PAN_LOGIN(id));
  if (!value || typeof value !== 'object') return null;
  if (!value.expiresAt || Date.parse(value.expiresAt) < Date.now()) return null;
  return value;
}

export async function dropPanSession(env, id) {
  await writeMeta(env, KEY_PAN_LOGIN(id), null);
}

/* ---------------- 通知渠道配置 ---------------- */

/**
 * 通知配置（`notify_current`）：与网盘账号库分开存，避免改渠道时碰 Cookie 的 revision。
 * 敏感字段（token / API key / webhook）已由 _lib/notify.js 加密，本层不碰明文。
 */
const KEY_NOTIFY = 'notify_current';

export async function readNotifyConfig(env) {
  const db = await backend(env);
  const value = await db.getJSON(KEY_NOTIFY);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}

export async function writeNotifyConfig(env, config, expectedRevision) {
  const db = await backend(env);
  const current = (await db.getJSON(KEY_NOTIFY)) || { revision: 0 };
  const currentRevision = Number.isInteger(current.revision) ? current.revision : 0;
  if (currentRevision !== expectedRevision) throw new Conflict(current);
  const next = {
    ...config,
    schemaVersion: 1,
    revision: expectedRevision + 1,
    updatedAt: nowIso(),
  };
  await db.put(KEY_NOTIFY, JSON.stringify(next));
  return next;
}

/** 统计「引用了这些库 id 且未锁定」的设备台数。 */
export async function countAffectedDevices(env, refs = {}) {
  const packageIds = new Set(refs.packageIds || []);
  const sourceIds = new Set(refs.sourceIds || []);
  const siteIds = new Set(refs.siteIds || []);
  const panAccountIds = new Set(refs.panAccountIds || []);
  if (!packageIds.size && !sourceIds.size && !siteIds.size && !panAccountIds.size) return 0;

  const db = await backend(env);
  const devices = ((await db.getJSON(KEY_DEVICES)) || []).filter((entry) => entry && entry.id);
  const check = async (entry) => {
    const document = await db.getJSON(scopeKeys(entry.id).current);
    const sections = document && document.sections;
    if (!sections) return false;
    const iptv = sections.iptv || {};
    const vod = sections.vod || {};
    const pan = sections.pan || {};
    const iptvHit = iptv.lockLibrary !== true
      && Array.isArray(iptv.packageIds)
      && iptv.packageIds.some((id) => packageIds.has(id));
    const vodHit = vod.lockLibrary !== true
      && ((Array.isArray(vod.sourceIds) && vod.sourceIds.some((id) => sourceIds.has(id)))
        || (Array.isArray(vod.siteIds) && vod.siteIds.some((id) => siteIds.has(id))));
    const panHit = Array.isArray(pan.accountIds)
      && pan.accountIds.some((id) => panAccountIds.has(id));
    return iptvHit || vodHit || panHit;
  };
  const CONCURRENCY = 20;
  let count = 0;
  for (let i = 0; i < devices.length; i += CONCURRENCY) {
    const batch = devices.slice(i, i + CONCURRENCY);
    const hits = await Promise.all(batch.map(check));
    count += hits.filter(Boolean).length;
  }
  return count;
}

/* ---------------- 设备注册表 ---------------- */

const KEY_BLOCKED = 'devices_blocked';
const DEFAULT_ONLINE_MINUTES = 30;

function onlineWindowMs(env) {
  const raw = Number((env && env.CONFIG_ONLINE_WINDOW_MINUTES) || DEFAULT_ONLINE_MINUTES);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_ONLINE_MINUTES * 60 * 1000;
  return Math.min(raw, 24 * 60) * 60 * 1000;
}

export function onlineWindowMinutes(env) {
  return onlineWindowMs(env) / 60000;
}

async function readBlocked(env) {
  const db = await backend(env);
  return (await db.getJSON(KEY_BLOCKED)) || [];
}

export async function isBlocked(env, deviceId) {
  if (!deviceId) return false;
  return (await readBlocked(env)).includes(deviceId);
}

export async function listBlocked(env) {
  return readBlocked(env);
}

/**
 * 终端每次拉配置时登记/刷新上线信息。客户端 v3.0.14 起前台每 15 分钟同步一次，
 * 因此 lastSeen 既是「最后上线」也是在线判据；云端另有 30 分钟超时兜底。
 * 被拉黑的设备不再登记，且 GET /api/config 会直接 403。
 * 被「删除」（purge）的设备不在注册表里，再次上线会重新登记为新记录。
 */
export async function touchDevice(env, deviceId, meta = {}) {
  if (!deviceId) return null;
  const db = await backend(env);
  if (((await db.getJSON(KEY_BLOCKED)) || []).includes(deviceId)) return null;
  const devices = (await db.getJSON(KEY_DEVICES)) || [];
  const now = nowIso();
  let item = devices.find((entry) => entry.id === deviceId);
  const isNew = !item;
  if (!item) {
    item = {
      id: deviceId,
      alias: '',
      comment: '',
      hidden: false,
      hiddenAt: '',
      pushedAt: '',
      pushedRevision: 0,
      firstSeen: now,
      lastSeen: now,
      appVersion: '',
      model: '',
      revision: 0,
      editedAt: '',
      /** 绑定的下发套餐 id；空串表示「不用套餐」，设备文档按老逻辑独立维护。 */
      packageId: '',
    };
    devices.unshift(item);
  }
  item.lastSeen = now;
  if (meta.appVersion) item.appVersion = String(meta.appVersion).slice(0, 64);
  if (meta.model) item.model = String(meta.model).slice(0, 64);
  if (meta.deviceAlias && !item.alias) item.alias = String(meta.deviceAlias).slice(0, 64);
  const doc = await db.getJSON(scopeKeys(deviceId).current);
  if (doc && doc.sections) item.revision = doc.revision;
  await db.put(KEY_DEVICES, JSON.stringify(devices.slice(0, MAX_DEVICES)));
  // isNew 只对本进程有效（未落盘）：GET /api/config 用它决定要不要自动套默认套餐。
  return { ...item, isNew };
}

/** 返回带在线状态的视图；所有连接过的设备都在里面（含已移除的，由编辑器筛选）。 */
export async function listDevices(env, now = Date.now()) {
  const db = await backend(env);
  const devices = (await db.getJSON(KEY_DEVICES)) || [];
  const blocked = (await db.getJSON(KEY_BLOCKED)) || [];
  const window = onlineWindowMs(env);
  return devices.map((item) => {
    const ts = Date.parse(item.lastSeen || '');
    const lastSeenAgo = Number.isFinite(ts)
      ? Math.max(0, Math.floor((now - ts) / 1000)) : null;
    const online = lastSeenAgo !== null && lastSeenAgo * 1000 <= window;
    return {
      ...clone(item),
      hidden: !!item.hidden,
      blocked: blocked.includes(item.id),
      online,
      status: online ? 'online' : 'offline',
      lastSeenAgo,
    };
  });
}

/** 读单台设备的注册项（含 packageId）；不存在返回 null。 */
export async function readDevice(env, deviceId) {
  if (!deviceId) return null;
  const db = await backend(env);
  const devices = (await db.getJSON(KEY_DEVICES)) || [];
  return devices.find((entry) => entry && entry.id === deviceId) || null;
}

export async function updateDevice(env, deviceId, patch = {}) {  const db = await backend(env);
  const devices = (await db.getJSON(KEY_DEVICES)) || [];
  const item = devices.find((entry) => entry.id === deviceId);
  if (!item) throw new ConfigError(`找不到设备 ${deviceId}`);
  if (typeof patch.alias === 'string') item.alias = patch.alias.trim().slice(0, 64);
  if (typeof patch.comment === 'string') item.comment = patch.comment.trim().slice(0, 200);
  if (typeof patch.hidden === 'boolean') {
    item.hidden = patch.hidden;
    item.hiddenAt = patch.hidden ? nowIso() : '';
  }
  // 套餐绑定/解绑。空串 = 解除绑定（回到设备独立配置）。
  if (typeof patch.packageId === 'string') {
    item.packageId = patch.packageId.trim().slice(0, 64);
  }
  await db.put(KEY_DEVICES, JSON.stringify(devices));
  return item;
}

/** 记录一次显式「配置下发」，供编辑器展示最近下发时间与 revision。 */
export async function markPushed(env, deviceId, revision) {
  if (!deviceId) return;
  const db = await backend(env);
  const devices = (await db.getJSON(KEY_DEVICES)) || [];
  const item = devices.find((entry) => entry.id === deviceId);
  if (!item) return;
  item.pushedAt = nowIso();
  item.pushedRevision = revision;
  item.editedAt = item.pushedAt;
  await db.put(KEY_DEVICES, JSON.stringify(devices));
}

/** 软删除：只从默认列表隐藏，配置与历史都保留，可随时恢复。 */
export async function deleteDevice(env, deviceId) {
  return updateDevice(env, deviceId, { hidden: true });
}

export async function restoreDevice(env, deviceId) {
  return updateDevice(env, deviceId, { hidden: false });
}

/**
 * 彻底删除：只移除注册项，不涉及拉黑。
 *
 * 「删除」和「拉黑」是两个独立动作：
 * - purge（删除）：把设备从注册表抹掉。设备若再次上线会重新登记（是无害的新记录）。
 * - block（拉黑）：只加黑名单、保留注册项，配置请求一律 403，直到管理员 unblock。
 * 想让某台设备永远进不来，用 block；只是清理注册表，用 purge。
 *
 * 旧配置文档本身不物理删除（Blob/KV 适配层没有 list/delete），成本可忽略；
 * 设备若重新登记会沿用原文档，符合「删除只是清理登记」的语义。
 */
export async function purgeDevice(env, deviceId) {
  const db = await backend(env);
  const devices = (await db.getJSON(KEY_DEVICES)) || [];
  await db.put(KEY_DEVICES, JSON.stringify(devices.filter((entry) => entry.id !== deviceId)));
  return { id: deviceId, purged: true };
}

/**
 * 只拉黑、不删记录。
 *
 * 与 purge 的区别：purge 是「彻底删除」但不拉黑，设备还能重新登记；
 * 这里保留注册表里的行并加黑名单，用户还能看到这台设备曾经来过、再解除。
 * 拉黑后该终端的配置请求一律 403。
 */
export async function blockDevice(env, deviceId) {
  const db = await backend(env);
  const blocked = (await db.getJSON(KEY_BLOCKED)) || [];
  if (!blocked.includes(deviceId)) blocked.push(deviceId);
  await db.put(KEY_BLOCKED, JSON.stringify(blocked.slice(-MAX_DEVICES)));
  return { id: deviceId, blocked: true };
}

export async function unblockDevice(env, deviceId) {
  const db = await backend(env);
  const blocked = (await db.getJSON(KEY_BLOCKED)) || [];
  await db.put(KEY_BLOCKED, JSON.stringify(blocked.filter((id) => id !== deviceId)));
  return { id: deviceId, unblocked: true };
}

/** 把某台设备的配置重置为当前全局模板，生成该设备的新 revision。 */
export async function resetDevice(env, deviceId) {
  const template = await read(env, null);
  const current = await read(env, deviceId);
  return write(env, clone(template.sections), current.revision, deviceId);
}

/* ================= 图片资源（退出弹窗二维码等） ================= */

/**
 * 图片存 KV，键 `asset_<id>`，值 `{id, contentType, data(base64), name, size, createdAt}`。
 *
 * 为什么不直接让用户填图片地址：电视上没法贴图，用户手里只有一张二维码截图。
 * 编辑器上传 → 存 KV → 返回 `/api/assets?id=as_xxxxxxxx`，退出弹窗配置里只留这个 URL，
 * 终端照常用 CachedNetworkImage 拉。id 是随机 8 位 hex，不可枚举。
 */
const KEY_ASSET = (id) => `asset_${id}`;
export const ASSET_ID_RE = /^as_[0-9a-f]{8}$/;
/** 单张图上限 512 KB：二维码 200×200 的 PNG 只有十几 KB，留足余量又不至于塞爆 KV。 */
export const MAX_ASSET_BYTES = 512 * 1024;

export async function readAsset(env, id) {
  const key = String(id || '');
  if (!ASSET_ID_RE.test(key)) return null;
  const db = await backend(env);
  const value = await db.getJSON(KEY_ASSET(key));
  return value && typeof value === 'object' && typeof value.data === 'string' ? value : null;
}

export async function writeAsset(env, asset) {
  if (!ASSET_ID_RE.test(String(asset.id || ''))) throw new Error('asset id 非法');
  const db = await backend(env);
  await db.put(KEY_ASSET(asset.id), JSON.stringify(asset));
  return asset;
}

/* ================= 上传的更新清单 ================= */

/**
 * 编辑器「上传清单」存这里，终端读 `/api/update/manifest`。
 *
 * 为什么单独存一个键而不是塞进 update 节：清单本身可能几 KB 到几十 KB（版本说明 +
 * 历史版本），放进配置文档会把每次 GET 的响应撑大，也污染 revision 快照历史。
 * 这里只存一份「当前生效的清单」，重新上传即覆盖。
 */
const KEY_UPDATE_MANIFEST = 'update_manifest';
/** 256 KB：足够放版本说明与几十条历史，再大就不是清单了。 */
export const MAX_UPDATE_MANIFEST_BYTES = 256 * 1024;

export async function readUpdateManifest(env) {
  const db = await backend(env);
  const value = await db.getJSON(KEY_UPDATE_MANIFEST);
  if (!value || typeof value !== 'object' || !value.manifest) return null;
  return value;
}

export async function writeUpdateManifest(env, manifest, name = '') {
  const db = await backend(env);
  const record = {
    manifest,
    name: String(name || '').slice(0, 120),
    uploadedAt: new Date().toISOString(),
  };
  await db.put(KEY_UPDATE_MANIFEST, JSON.stringify(record));
  return record;
}

/* ================= 上传的安装包（APK） ================= */

/**
 * APK 以原始字节存 Blob，**不走 getJSON**。
 *
 * 为什么不放 KV：KV 单值上限 25 MB，而我们的安装包就在这个量级；再套一层
 * base64 还要膨胀 33%，塞不进去。Blob 支持 ArrayBuffer / ReadableStream
 * 直存直取，也不需要把二进制塞进 JSON。
 *
 * 也不能走 backend()：那条路在 KV 可用时会选 KV（配置只有几十 KB，用 KV 更快），
 * 但 APK 必须落在 Blob 上，所以这里直接取 Blob store，与 CONFIG_STORAGE 无关。
 */
export async function apkStore(env) {
  return blobStore(env);
}

/** 写入一个安装包对象。body 可以是 ArrayBuffer / ReadableStream。 */
export async function putApk(env, key, body) {
  const store = await apkStore(env);
  await store.set(key, body);
  return key;
}

/** 读取安装包原始字节（算摘要、校验魔数用）。 */
export async function readApkBytes(env, key) {
  const store = await apkStore(env);
  const value = await store.get(key, { type: 'arrayBuffer', consistency: 'strong' });
  return value || null;
}

/** 打开安装包流（下载用）：不必把 25 MB 全读进内存。 */
export async function openApkStream(env, key) {
  const store = await apkStore(env);
  return (await store.get(key, { type: 'stream' })) || null;
}

export async function deleteApk(env, key) {
  const store = await apkStore(env);
  await store.delete(key);
}

/**
 * 认证类数据的通用读写（账号哈希 / 会话表 / 失败计数）。
 *
 * 这几份数据与设备文档无关，也不进 revision 体系，所以不复用 `read()`——
 * 它会补齐 seed 文档、会走设备作用域，用在这里只会把键空间搞乱。
 * 键名与结构由 auth.js 决定，存储层只负责落盘，两边各写一份结构必然会漂移。
 */
export async function readMeta(env, key) {
  const db = await backend(env);
  return db.getJSON(key);
}

export async function writeMeta(env, key, value) {
  const db = await backend(env);
  // 与 write() 一致：两种后端的 put 都接受字符串，KV 存对象在部分运行时会被
  // 当成 "[object Object]" 落盘。
  await db.put(key, JSON.stringify(value));
}
