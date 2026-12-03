/**
 * GET/POST /api/notify —— 通知渠道管理（仅管理员）。
 *
 * 网盘 Cookie 是「静默失效」的：过期后终端同步拿到空凭证，用户只会看到网盘打不开。
 * 这里维护一组通知渠道（PushPlus / Server酱³ / 企业微信机器人 / Resend 邮件 /
 * 自定义 Webhook），在 Cookie 校验失效时由 /api/pan 推送。
 *
 * GET  列表（默认脱敏；?reveal=1 返回明文，需写令牌）
 * POST action:
 *   save      新增/更新渠道（带 id 覆盖）
 *   delete    删除渠道
 *   settings  更新自动校验与通知开关
 *   test      立即试发一条通知
 *   reveal    取单个渠道明文
 */
import { ConfigError } from '../../_lib/contract.js';
import {
  handle, HttpError, optionsHandler, readJsonBody, requireAuth, send,
} from '../../_lib/http.js';
import {
  emptyNotifyConfig, maskNotifyConfig, MAX_NOTIFY_CHANNELS, newNotifyId,
  NOTIFY_CHANNEL_META, normalizeNotifyConfig, openChannel, sendNotify,
} from '../../_lib/notify.js';
import {
  Conflict, readNotifyConfig, writeNotifyConfig,
} from '../../_lib/storage.js';

export const onRequestOptions = optionsHandler;

const clone = (value) => JSON.parse(JSON.stringify(value));

function channelMetaList() {
  return Object.entries(NOTIFY_CHANNEL_META).map(([id, meta]) => ({
    id, name: meta.name, fields: meta.fields, help: meta.help,
  }));
}

function view(config) {
  return {
    ...maskNotifyConfig(config),
    channelMetas: channelMetaList(),
    maxChannels: MAX_NOTIFY_CHANNELS,
  };
}

/** 读库 → 归一化 → 写库；乐观锁冲突重试 3 次。 */
async function mutateConfig(env, mutate) {
  let lastConflict = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const raw = await readNotifyConfig(env);
    const { doc } = await normalizeNotifyConfig(env, raw);
    const next = await mutate(clone(doc));
    if (!next) return { config: doc, changed: false };
    try {
      const written = await writeNotifyConfig(env, next, doc.revision);
      return { config: written, changed: true };
    } catch (error) {
      if (!(error instanceof Conflict)) throw error;
      lastConflict = error;
    }
  }
  throw new HttpError(409, 'revision_conflict', '通知配置正在被其他操作修改，请重试');
}

export async function onRequestGet(context) {
  return handle(context, async ({ env, request }) => {
    const url = new URL(request.url);
    const wantReveal = url.searchParams.get('reveal') === '1';
    // 明文与网盘账号库同理：只对管理员开放，读令牌随终端下发不能看 secret。
    await requireAuth(request, env, wantReveal ? 'write' : 'read');
    const raw = await readNotifyConfig(env);
    const { doc } = await normalizeNotifyConfig(env, raw);
    if (!wantReveal) return send({ env, request, status: 200, body: view(doc) });
    // 明文视图不能再过 maskNotifyConfig（它会清空 secret 字段）。
    const opened = { ...doc, channels: [] };
    for (const channel of doc.channels) opened.channels.push(await openChannel(env, channel));
    return send({
      env, request, status: 200,
      body: {
        ...opened,
        channelMetas: channelMetaList(),
        maxChannels: MAX_NOTIFY_CHANNELS,
      },
    });
  });
}

export async function onRequestPost(context) {
  return handle(context, async ({ env, request }) => {
    await requireAuth(request, env, 'write');
    const body = await readJsonBody(request);
    if (!body || typeof body !== 'object') throw new ConfigError('请求体必须是 JSON 对象');
    const action = String(body.action || '').trim();

    if (action === 'save') {
      const incoming = body.channel;
      if (!incoming || typeof incoming !== 'object') throw new ConfigError('缺少 channel');
      const type = String(incoming.type || '').trim();
      if (!NOTIFY_CHANNEL_META[type]) throw new ConfigError(`未知通知渠道：${type}`);
      let savedId = String(incoming.id || '').trim();
      const { config } = await mutateConfig(env, (current) => {
        const taken = new Set(current.channels.map((c) => c.id));
        const updates = {
          ...incoming,
          ...(savedId ? { id: savedId } : { id: newNotifyId(taken) }),
        };
        // 关键：先在副本里跑一次归一化（它会加密 secret），再把结果交给下一轮 mutate，
        // 否则 writeNotifyConfig 拿到的是明文 body。
        return (async () => {
          const result = await normalizeNotifyConfig(env, {
            ...current, channels: [...current.channels.filter((c) => c.id !== updates.id), updates],
          });
          const saved = result.doc.channels.find((c) => c.id === updates.id);
          if (!saved) throw new ConfigError('渠道保存失败：字段不合法');
          savedId = saved.id;
          return result.doc;
        })();
      });
      const hit = config.channels.find((c) => c.id === savedId);
      // 只回脱敏视图：save 的响应可能被浏览器缓存，不该带任何密文/明文凭据回去。
      return send({
        env, request, status: 200,
        body: {
          channel: hit ? maskNotifyConfig({ channels: [hit] }).channels[0] : null,
          revision: config.revision,
        },
      });
    }

    if (action === 'delete') {
      const id = String(body.id || '').trim();
      if (!id) throw new ConfigError('缺少渠道 id');
      const { config } = await mutateConfig(env, (current) => ({
        ...current,
        channels: current.channels.filter((c) => c.id !== id),
        settings: {
          ...current.settings,
          channelIds: (current.settings.channelIds || []).filter((item) => item !== id),
        },
      }));
      return send({ env, request, status: 200, body: { ok: true, revision: config.revision } });
    }

    if (action === 'settings') {
      const incoming = body.settings;
      if (!incoming || typeof incoming !== 'object') throw new ConfigError('缺少 settings');
      const { config } = await mutateConfig(env, (current) => ({
        ...current,
        settings: { ...current.settings, ...incoming },
      }));
      return send({ env, request, status: 200, body: { settings: config.settings, revision: config.revision } });
    }

    if (action === 'reveal') {
      const id = String(body.id || '').trim();
      if (!id) throw new ConfigError('缺少渠道 id');
      const raw = await readNotifyConfig(env);
      const { doc } = await normalizeNotifyConfig(env, raw);
      const hit = doc.channels.find((c) => c.id === id);
      if (!hit) throw new HttpError(404, 'not_found', '找不到该通知渠道');
      return send({ env, request, status: 200, body: { channel: await openChannel(env, hit) } });
    }

    if (action === 'test') {
      const raw = await readNotifyConfig(env);
      const { doc } = await normalizeNotifyConfig(env, raw);
      let channel = doc.channels.find((c) => c.id === String(body.id || '').trim());
      // 允许「保存前试发」：body.channel 直接带明文配置，服务端临时加密后发送。
      if (!channel && body.channel && typeof body.channel === 'object') {
        const { doc: temp } = await normalizeNotifyConfig(env, {
          channels: [body.channel], settings: doc.settings, revision: doc.revision,
        });
        channel = temp.channels[0];
      }
      if (!channel) throw new HttpError(404, 'not_found', '找不到该通知渠道');
      const result = await sendNotify(env, channel, 'SUTV 通知测试',
        `这是一条测试消息。\n时间：${new Date().toLocaleString('zh-CN')}\n收到即表示渠道配置正确。`);
      // 测试结果写回渠道，列表里能看到上次成功/失败。
      if (body.id) {
        await mutateConfig(env, (current) => ({
          ...current,
          channels: current.channels.map((c) => (c.id === channel.id ? {
            ...c,
            lastTestAt: new Date().toISOString(),
            lastTestOk: !!result.ok,
            lastTestMessage: String(result.message || '').slice(0, 200),
          } : c)),
        }));
      }
      return send({ env, request, status: 200, body: result });
    }

    throw new ConfigError(`未知的 action：${action}`);
  });
}
