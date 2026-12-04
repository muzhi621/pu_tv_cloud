/**
 * GET/POST /api/pan —— 网盘账号库与云端扫码登录。
 *
 * 为什么要这个接口：网盘 Cookie 是「一次登录、多处使用」的凭据。以前只能在某台
 * 电视上扫码、再把导出的 JSON 粘进编辑器，每换一台设备就要重来一次；现在云端
 * 直接扫一次，账号存进库，套餐/终端按 id 引用，换 Cookie 也不用改设备文档。
 *
 * GET  列表（默认脱敏：只回键名与长度，不回值）
 * POST action:
 *   save         新增/更新一个账号（值由服务端加密后落盘）
 *   delete       删除账号
 *   reveal       取某个账号的明文键值（管理员核对/迁移用）
 *   login-start  发起扫码，返回二维码内容/图片与 sessionId
 *   login-poll   轮询扫码状态；确认后自动建号
 *   cancel       放弃本次扫码
 *   check        用网盘自己的接口校验 Cookie 是否还有效
 *
 * 与 /api/library 的差异：账号库独立存储（`pan_current`），不进资源库文档，
 * 避免「保存资源库」时顺手重写一遍 Cookie、也被 revision 冲突牵连。
 */
import { ConfigError, MAX_PAN_ACCOUNTS } from '../../_lib/contract.js';
import {
  handle, HttpError, optionsHandler, readJsonBody, requireAuth, send,
} from '../../_lib/http.js';
import {
  maskPanLibrary, newPanAccountId, normalizePanLibrary, openPanLibrary, revealPanLibrary,
} from '../../_lib/pan.js';
import {
  PAN_PROVIDERS, pollPanLogin, providerById, startPanLogin, supportsQrLogin, validatePanCookie,
} from '../../_lib/pan_providers.js';
import {
  Conflict, countAffectedDevices, dropPanSession, PAN_LOGIN_TTL_MS, readNotifyConfig,
  readPanLibrary, readPanSession, writePanLibrary, writePanSession,
} from '../../_lib/storage.js';
import { normalizeNotifyConfig, sendNotify } from '../../_lib/notify.js';

export const onRequestOptions = optionsHandler;

const clone = (value) => JSON.parse(JSON.stringify(value));

/**
 * 失效通知：在账号从「有效/未校验」翻到「失效」时推一次。
 * 失败绝不影响校验结果本身（通知是尽力而为，账号状态才是主链路）。
 */
async function notifyInvalid(env, account, message) {
  try {
    const raw = await readNotifyConfig(env);
    const { doc } = await normalizeNotifyConfig(env, raw);
    const settings = doc.settings;
    if (!settings.notifyOnInvalid || !settings.channelIds.length) return null;
    const chosen = doc.channels.filter((c) => c.enabled && settings.channelIds.includes(c.id));
    if (!chosen.length) return null;
    // 同一账号 24 小时内只推一次，避免多轮自动校验反复轰炸。
    if (account.notifiedAt && Date.now() - Date.parse(account.notifiedAt) < 24 * 60 * 60 * 1000) {
      return null;
    }
    const title = `SUTV 网盘凭证失效：${account.label || account.provider}`;
    const content = [
      `网盘：${account.provider}`,
      `备注：${account.label || '（无）'}`,
      `写入位置：${account.prefsFile}`,
      `原因：${message || '网盘返回未登录'}`,
      `时间：${new Date().toLocaleString('zh-CN')}`,
      '',
      '处理：到编辑器「网盘配置」页重新扫码或点「编辑」重填 Cookie。',
    ].join('\n');
    const results = [];
    for (const channel of chosen) {
      const result = await sendNotify(env, channel, title, content);
      results.push({ id: channel.id, name: channel.name, ...result });
    }
    // 记下通知时间（即使部分渠道失败，也别每轮重试全部渠道）。
    await mutateLibrary(env, (current) => {
      const hit = (current.accounts || []).find((item) => item.id === account.id);
      if (hit) hit.notifiedAt = new Date().toISOString();
      return current;
    });
    return results;
  } catch (error) {
    try { console.error('[pu_tv_cloud] pan invalid notify failed:', error.message); } catch (_) { /* 忽略 */ }
    return null;
  }
}

/** 校验单账号并回写状态；返回 {result, account, flipped}。 */
async function checkAndStore(env, id) {
  const library = await readPanLibrary(env);
  const account = (library.accounts || []).find((item) => item.id === id);
  if (!account) throw new HttpError(404, 'not_found', '找不到该网盘账号');
  const opened = await openPanLibrary(env, { accounts: [account] });
  const cookie = (opened.accounts[0] && opened.accounts[0].entries[0]
    && opened.accounts[0].entries[0].value) || '';
  const result = await validatePanCookie(account.provider, cookie);
  let flipped = false;
  const { library: written } = await mutateLibrary(env, (current) => {
    const hit = (current.accounts || []).find((item) => item.id === id);
    if (!hit) return null;
    flipped = !!result.ok === false && !result.unsupported && hit.status !== 'invalid';
    hit.status = result.ok ? 'ok' : (result.unsupported ? hit.status : 'invalid');
    hit.statusMessage = result.message || '';
    hit.verifiedAt = result.ok ? new Date().toISOString() : hit.verifiedAt;
    if (result.nickname) hit.nickname = result.nickname;
    // 恢复有效时清掉通知去重标记，下次再失效还能收到提醒。
    if (result.ok) hit.notifiedAt = '';
    hit.updatedAt = new Date().toISOString();
    return current;
  });
  const updated = (written.accounts || []).find((item) => item.id === id) || account;
  return {
    result,
    account: updated,
    flipped,
    verifiedAt: updated.verifiedAt || '',
  };
}

function cryptoMode() {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  return subtle ? 'aes-256-gcm' : 'base64';
}

function sessionId() {
  const bytes = new Uint8Array(12);
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `ls_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Cookie 里出现的字段名（只有名字，不含值）。
 *
 * 排查「云端明明有值、终端说没配置」时唯一的抓手：jar 认的未必是我们抓到的
 * 那几个字段（例如缺 `__puus` 就只能走接口鉴权、走不了网页鉴权），而字段名
 * 本身不是凭据，可以随脱敏列表一起返回，省掉「把整串 Cookie 发给人看」。
 */
function cookieFields(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const target = list.find((item) => item && /cookie$/i.test(String(item.key || ''))) || list[0];
  const value = target ? String(target.value || '') : '';
  if (!value) return [];
  const names = [];
  for (const part of value.split(';')) {
    const name = part.split('=')[0].trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names.slice(0, 40);
}

/** 给脱敏列表补上字段名；解密失败（密钥换过）就只回脱敏视图，不影响列表可用。 */
async function attachCookieFields(env, library, view) {
  try {
    const opened = await openPanLibrary(env, library);
    const map = new Map((opened.accounts || []).map((account) => [
      account.id, cookieFields(account.entries),
    ]));
    view.accounts = view.accounts.map((account) => ({
      ...account, cookieFields: map.get(account.id) || [],
    }));
  } catch (_) { /* 忽略 */ }
  return view;
}

function listView(library) {
  return {
    schemaVersion: library.schemaVersion,
    revision: library.revision,
    updatedAt: library.updatedAt,
    accounts: maskPanLibrary(library).accounts,
    providers: PAN_PROVIDERS.map((item) => ({
      id: item.id,
      name: item.name,
      qr: !!item.qr && supportsQrLogin(item.id),
      experimental: !!item.experimental,
      prefsFile: item.prefsFile,
      keys: item.keys,
      hint: item.hint,
      // 手工填写的教程要用：在哪登录、Cookie 里该看到哪些名字、键名是否实测过。
      loginUrl: item.loginUrl || '',
      cookieNames: item.cookieNames || '',
      verified: !!item.verified,
    })),
    maxAccounts: MAX_PAN_ACCOUNTS,
    crypto: cryptoMode(),
  };
}

export async function onRequestGet(context) {
  return handle(context, async ({ env, request }) => {
    const url = new URL(request.url);
    const wantReveal = url.searchParams.get('reveal') === '1';
    // 明文视图必须走写令牌：读令牌会随终端下发（AGP 里能反编译出来），
    // 若它也能 reveal，等于把全部账号的 Cookie 明文交给任意一台终端。
    await requireAuth(request, env, wantReveal ? 'write' : 'read');
    const library = await readPanLibrary(env);
    if (wantReveal) {
      // 明文只在显式请求时返回：默认列表页不需要，也不该在浏览器里长期驻留。
      const opened = await revealPanLibrary(env, library);
      return send({
        env, request, status: 200,
        body: { ...listView(library), accounts: opened.accounts.map((account) => ({
          ...account, secrets: account.entries.length, masked: false,
        })) },
      });
    }
    return send({ env, request, status: 200, body: await attachCookieFields(env, library, listView(library)) });
  });
}

/** 读库 → 改账号 → 写库；被并发改过就重读重试（扫码与编辑器同时操作很常见）。 */
async function mutateLibrary(env, mutate) {
  let lastConflict = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await readPanLibrary(env);
    const next = await mutate(clone(current));
    if (!next) return { library: current, changed: false };
    try {
      const written = await writePanLibrary(env, next, current.revision);
      return { library: written, changed: true };
    } catch (error) {
      if (!(error instanceof Conflict)) throw error;
      lastConflict = error;
    }
  }
  throw new HttpError(409, 'revision_conflict', '网盘账号库正在被其他操作修改，请重试');
}

async function saveAccount(env, body) {
  const incoming = body.account;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    throw new ConfigError('缺少 account 对象');
  }
  const targetId = typeof incoming.id === 'string' ? incoming.id.trim() : '';
  let savedId = '';
  const { library } = await mutateLibrary(env, async (current) => {
    const accounts = Array.isArray(current.accounts) ? current.accounts : [];
    const index = targetId ? accounts.findIndex((item) => item.id === targetId) : -1;
    const previous = index >= 0 ? accounts[index] : null;
    if (!previous && accounts.length >= MAX_PAN_ACCOUNTS) {
      throw new ConfigError(`网盘账号最多 ${MAX_PAN_ACCOUNTS} 个，请先删掉不用的`);
    }
    const taken = new Set(accounts.map((item) => item.id));
    // 传入的值可能是明文（编辑器）或密文（原样回写）；normalizePanLibrary 会区分。
    const { doc, warnings } = await normalizePanLibrary(env, {
      accounts: [{
        ...incoming,
        id: targetId || newPanAccountId(taken),
        createdAt: (previous && previous.createdAt) || incoming.createdAt,
        updatedAt: undefined,
      }],
    });
    const account = doc.accounts[0];
    if (!account) {
      throw new ConfigError(`账号不合法：${warnings.join('；') || '缺少键值对或文件名'}`);
    }
    account.updatedAt = new Date().toISOString();
    if (index >= 0) accounts[index] = account;
    else accounts.push(account);
    savedId = account.id;
    current.accounts = accounts;
    return current;
  });
  const saved = (library.accounts || []).find((item) => item.id === savedId);
  const masked = saved ? maskPanLibrary({ accounts: [saved] }).accounts[0] : null;
  return { account: masked, revision: library.revision };
}

export async function onRequestPost(context) {
  return handle(context, async ({ env, request }) => {
    await requireAuth(request, env, 'write');
    const body = await readJsonBody(request);
    const action = String(body.action || 'save').trim();

    if (action === 'login-start') {
      const provider = String(body.provider || '').trim();
      const meta = providerById(provider);
      if (!meta) throw new ConfigError('未知的网盘类型');
      if (!supportsQrLogin(provider)) {
        throw new ConfigError(`${meta.name} 暂不支持云端扫码，请用「手工填写 Cookie」`);
      }
      const started = await startPanLogin(provider);
      if (!started.ok) {
        return send({
          env, request, status: 502,
          body: {
            error: 'upstream_failed',
            message: started.message || '扫码接口没有返回二维码',
            debug: started.debug || [],
          },
        });
      }
      const id = sessionId();
      const expiresAt = new Date(Date.now() + PAN_LOGIN_TTL_MS).toISOString();
      await writePanSession(env, id, {
        id,
        provider,
        session: started.session,
        // 建号参数在 start 时就定下来：poll 只负责拿 Cookie，不再依赖前端传参。
        prefsFile: String(body.prefsFile || meta.prefsFile || '').trim(),
        keys: Array.isArray(body.keys) && body.keys.length
          ? body.keys.map((key) => String(key)).slice(0, 6)
          : meta.keys,
        // 带上 accountId 表示「刷新已有账号的 Cookie」，而不是新建一条。
        accountId: String(body.accountId || '').trim(),
        label: String(body.label || '').trim(),
        expiresAt,
        createdAt: new Date().toISOString(),
      });
      return send({
        env, request, status: 200,
        body: {
          sessionId: id,
          provider,
          name: meta.name,
          qr: started.qr,
          tip: started.tip || meta.hint,
          expiresAt,
          debug: started.debug || [],
        },
      });
    }

    if (action === 'login-poll') {
      const id = String(body.sessionId || '').trim();
      if (!id) throw new ConfigError('缺少 sessionId');
      const stored = await readPanSession(env, id);
      if (!stored) {
        return send({ env, request, status: 200, body: { status: 'expired', message: '二维码已过期，请重新发起扫码' } });
      }
      const result = await pollPanLogin(stored.provider, stored.session);
      if (result.status !== 'confirmed') {
        // 票据是一次性的：失败或过期后再轮询同一个 session 也只会重复拿到同样的结果，
        // 直接丢掉，让前端明确提示「重新扫码」。
        if (result.status === 'error' || result.status === 'expired') {
          await dropPanSession(env, id);
        }
        return send({
          env, request, status: 200,
          body: {
            status: result.status === 'error' ? 'error' : result.status,
            message: result.message || '',
            debug: result.debug || [],
          },
        });
      }
      await dropPanSession(env, id);
      const meta = providerById(stored.provider);
      // 值就是 Cookie 串本身：jar 只认这个，写别的形式它读不出来。
      const entries = (stored.keys && stored.keys.length ? stored.keys : ['cookie'])
        .map((key) => ({ key, value: result.cookie }));
      let savedId = stored.accountId || '';
      let updated = false;
      const { library } = await mutateLibrary(env, async (current) => {
        current.accounts = Array.isArray(current.accounts) ? current.accounts : [];
        const index = savedId ? current.accounts.findIndex((item) => item.id === savedId) : -1;
        // 「重新扫码」时原账号可能已被删掉，那就退化成新建，不要报错。
        if (savedId && index < 0) savedId = '';
        const previous = index >= 0 ? current.accounts[index] : null;
        const taken = new Set(current.accounts.map((item) => item.id));
        const { doc, warnings } = await normalizePanLibrary(env, {
          accounts: [{
            id: savedId || newPanAccountId(taken),
            provider: stored.provider,
            // 刷新 Cookie 时保留用户起的名字与写入位置，只换凭据。
            label: (previous && previous.label)
              || stored.label || `${(meta && meta.name) || stored.provider}（扫码）`,
            prefsFile: (previous && previous.prefsFile)
              || stored.prefsFile || (meta && meta.prefsFile) || '',
            entries,
            nickname: result.nickname || '',
            status: result.verified ? 'ok' : 'unverified',
            statusMessage: result.message || '',
            verifiedAt: result.verified ? new Date().toISOString() : '',
            createdAt: previous && previous.createdAt,
          }],
        });
        const account = doc.accounts[0];
        if (!account) {
          throw new ConfigError(`扫码成功但建号失败：${warnings.join('；') || 'prefs 文件名不合法'}`);
        }
        account.updatedAt = new Date().toISOString();
        if (index >= 0) {
          current.accounts[index] = account;
          updated = true;
        } else {
          current.accounts.push(account);
        }
        savedId = account.id;
        return current;
      });
      const saved = (library.accounts || []).find((item) => item.id === savedId);
      return send({
        env, request, status: 200,
        body: {
          status: 'confirmed',
          account: saved ? maskPanLibrary({ accounts: [saved] }).accounts[0] : null,
          updated,
          revision: library.revision,
          message: result.message || '',
          debug: result.debug || [],
        },
      });
    }

    if (action === 'cancel') {
      const id = String(body.sessionId || '').trim();
      if (id) await dropPanSession(env, id);
      return send({ env, request, status: 200, body: { ok: true } });
    }

    if (action === 'rename') {
      const id = String(body.id || '').trim();
      const label = String(body.label || '').trim().slice(0, 60);
      if (!id) throw new ConfigError('缺少账号 id');
      let found = false;
      const { library } = await mutateLibrary(env, (current) => {
        const hit = (current.accounts || []).find((item) => item.id === id);
        if (!hit) return null;
        found = true;
        hit.label = label || hit.label;
        hit.updatedAt = new Date().toISOString();
        return current;
      });
      if (!found) throw new HttpError(404, 'not_found', '找不到该网盘账号');
      return send({ env, request, status: 200, body: { ok: true, revision: library.revision } });
    }

    if (action === 'delete') {
      const id = String(body.id || '').trim();
      if (!id) throw new ConfigError('缺少账号 id');
      let removed = false;
      const { library } = await mutateLibrary(env, (current) => {
        const before = Array.isArray(current.accounts) ? current.accounts : [];
        const after = before.filter((item) => item.id !== id);
        if (after.length === before.length) return null;
        removed = true;
        current.accounts = after;
        return current;
      });
      if (!removed) throw new HttpError(404, 'not_found', '找不到该网盘账号');
      const affectedDevices = await countAffectedDevices(env, { panAccountIds: [id] });
      return send({
        env, request, status: 200,
        body: { ok: true, revision: library.revision, affectedDevices },
      });
    }

    if (action === 'reveal') {
      const id = String(body.id || '').trim();
      const library = await readPanLibrary(env);
      const opened = await openPanLibrary(env, library);
      const accounts = id ? opened.accounts.filter((item) => item.id === id) : opened.accounts;
      if (id && !accounts.length) throw new HttpError(404, 'not_found', '找不到该网盘账号');
      return send({
        env, request, status: 200,
        body: {
          accounts: accounts.map((account) => ({
            id: account.id,
            label: account.label,
            prefsFile: account.prefsFile,
            entries: account.entries,
          })),
          revision: library.revision,
        },
      });
    }

    if (action === 'check') {
      const id = String(body.id || '').trim();
      if (!id) throw new ConfigError('缺少账号 id');
      const { result, account, flipped, verifiedAt } = await checkAndStore(env, id);
      const notifications = flipped
        ? await notifyInvalid(env, account, result.message) : null;
      return send({
        env, request, status: 200,
        body: {
          ok: !!result.ok,
          unsupported: !!result.unsupported,
          nickname: result.nickname || '',
          message: result.message || '',
          status: result.ok ? 'ok' : (result.unsupported ? (account.status || 'unverified') : 'invalid'),
          verifiedAt,
          notifications,
        },
      });
    }

    if (action === 'check-all') {
      // 自动校验：逐个账号跑一遍。单账号失败不影响其余账号，逐个回写状态，
      // 只有「有效 → 失效」翻转时才发通知。
      const library = await readPanLibrary(env);
      const accounts = Array.isArray(library.accounts) ? library.accounts : [];
      const results = [];
      for (const account of accounts) {
        try {
          const checked = await checkAndStore(env, account.id);
          const notifications = checked.flipped
            ? await notifyInvalid(env, checked.account, checked.result.message) : null;
          results.push({
            id: account.id,
            label: account.label || account.provider,
            ok: !!checked.result.ok,
            unsupported: !!checked.result.unsupported,
            message: checked.result.message || '',
            notifications,
          });
        } catch (error) {
          results.push({
            id: account.id, label: account.label || account.provider,
            ok: false, message: (error && error.message) || String(error),
          });
        }
      }
      return send({
        env, request, status: 200,
        body: {
          total: results.length,
          invalid: results.filter((item) => !item.ok && !item.unsupported).length,
          checkedAt: new Date().toISOString(),
          results,
        },
      });
    }

    if (action === 'save') {
      const result = await saveAccount(env, body);
      return send({ env, request, status: 200, body: result });
    }

    throw new ConfigError(`未知的 action：${action}`);
  });
}
