# 配置服务接口说明（v1）

Base URL：默认部署为腾讯 EdgeOne Pages 项目域名（见 [DEPLOY_EDGEONE.md](DEPLOY_EDGEONE.md)）；
备选阿里云 FC 为 HTTP 触发器域名；本地 Python 版为 `http://127.0.0.1:8080`。

> **两个实现路径的关系（务必区分）**：EdgeOne（JavaScript Edge Functions）与 FC
> （Python WSGI / 本地 Python 版）共享**同一套配置契约**——`schemaVersion`、`sections`
> 六节结构、字段校验规则、`ETag` / `X-Revision` 头、`304` / `409` 语义、核心错误码一致，
> 终端 APK 只需更换 Base URL。但**不是所有接口两端都有**：EdgeOne 版额外提供
> `POST /api/iptv/fetch`、完整的 `GET/POST /api/devices` 设备管理、按 `deviceId` 的
> 设备维度隔离与在线判定、**全局资源库 `GET/PUT /api/library`**、编辑器令牌预填；FC 版
> （`cloud/app.py`）只有 `/health`、`/api/config`、`/api/config/catalog`、
> `/api/config/revisions`、`/api/config/rollback` 与静态编辑器，**没有** `/api/devices`、
> **没有** `/api/iptv/fetch`、**没有** `/api/library`，不登记设备、不返回
> `403 device_blocked`。逐项对照见文末「与 FC 版的差异（API 视角）」。两端的
> `GET /api/config` 轻量视图（套餐展开 + `withPackages=1` 剥离）则**都实现**。

除 `/health`、`/api/auth/status`、`/api/auth/login`、`/api/auth/logout`、`/api/update*`、
`/api/assets?id=` 与静态编辑器外，所有 `/api/*` 请求需要 `Authorization: Bearer <token>`。
写入类接口（PUT、rollback、`PUT /api/library`、`POST /api/devices`、`POST /api/iptv/fetch`）
需要 `<write-token>`。

EdgeOne 版还接受**编辑器会话令牌**（`POST /api/auth/login` 返回，见文末「编辑器账号与会话」）：
会话等价管理员，读接口与写接口都放行，有效期默认 12 小时，改密码即全部失效。
终端始终用真实令牌直连，不受影响。

> **设备维度（仅 EdgeOne 实现）**：`/api/config`、`/api/config/revisions`、
> `/api/config/rollback` 都接受 `?deviceId=<id>`（或 `X-Device-Id` 头）。带上表示读写
> **该设备自己的完整文档**；不带表示读写**全局模板**（也是新设备的初始副本）。
> `deviceId` 只允许 `[A-Za-z0-9_-]{1,64}`，非法值 400。终端还会带 `appVersion` /
> `model`（或 `X-App-Version` / `X-Device-Model` 头）用于注册展示。
> 不带 `deviceId` 的旧版终端仍可正常工作，只是所有设备共用一份配置。
> **FC 版不支持设备维度**：没有设备注册，请求里的 `deviceId` 会被忽略，始终读写全局唯一一份文档。

## 接口总览

| 方法 | 路径 | 鉴权 | 实现 | 说明 |
|---|---|---|---|---|
| GET | `/health` | 无 | 两端 | 存活探测；EdgeOne 返回实际生效的存储后端（`edgeone-kv` / `edgeone-blob` / `none`），FC 返回 `CONFIG_STORAGE_BACKEND`；均带 `devMode` |
| GET | `/api/config` | read | 两端 | 全量配置（轻量视图）；`since=<rev>` 或 `If-None-Match` 命中返回 304；EdgeOne 带 `deviceId` 时自动登记上线 |
| PUT | `/api/config` | write | 两端 | 写入配置；需 `If-Match`，冲突返回 409；EdgeOne 校验 900 KB 文档上限 |
| GET | `/api/config/catalog` | read | 两端 | 站点/导航 id 目录（编辑器选项来源） |
| GET | `/api/config/revisions?limit=20` | read | 两端 | 历史快照列表（倒序；EdgeOne 按设备隔离） |
| POST | `/api/config/rollback` | write | 两端 | 回滚到指定快照，生成新 revision（EdgeOne 按设备隔离） |
| GET | `/api/library` | read | **仅 EdgeOne** | 全局资源库（IPTV 源/套餐 + TVBox 源/站点）；无库时返回空库 revision 0 |
| PUT | `/api/library` | write | **仅 EdgeOne** | 覆盖整库；需 `If-Match`，返回 `{revision, updatedAt, warnings, affectedDevices}` |
| GET | `/api/bundles` | read | **仅 EdgeOne** | 下发套餐库（导航/弹窗/源选择组合）；额外返回 `usage{packageId: 设备数}` |
| PUT | `/api/bundles` | write | **仅 EdgeOne** | 覆盖整库；需 `If-Match`，返回 `{revision, updatedAt, warnings, affectedDevices}` |
| POST | `/api/bundles` | write | **仅 EdgeOne** | `{deviceId, bundleId}` 一次完成绑定 + 立即渲染（`bundleId: ""` 为解绑） |
| POST | `/api/assets` | write | **仅 EdgeOne** | 上传小图片（退出弹窗二维码、首页壁纸等），≤512 KB，PNG/JPG/WEBP/GIF，返回 `{id, url}` |
| GET | `/api/assets?id=` | **无需鉴权** | **仅 EdgeOne** | 公开读取上一步上传的图片（终端用 CachedNetworkImage 拉，带不了令牌） |
| GET | `/api/devices` | read | **仅 EdgeOne** | 设备注册表（在线/离线、别名、绑定套餐、最近下发、拉黑列表、在线判定窗口） |
| POST | `/api/devices` | write | **仅 EdgeOne** | 10 种管理动作（`bind` / `push` / `rename` / `delete` / `restore` / `purge` / `block` / `unblock` …），支持单台 / 批量 |
| POST | `/api/iptv/fetch` | write | **仅 EdgeOne** | 云端代抓 M3U/M3U8/TXT 订阅（受限代理，一次最多 10 个地址） |
| GET | `/api/update` | **无需鉴权** | **仅 EdgeOne** | 应用更新清单：云端代取 GitHub Releases（版本号 + APK 资产 + 历史 + 下载镜像），终端不必直连 GitHub |
| POST | `/api/update/manifest` | write | **仅 EdgeOne** | 上传更新清单（编辑器「更新源 = 上传文件」） |
| GET | `/api/update/manifest` | **无需鉴权** | **仅 EdgeOne** | 读取上传的更新清单 |
| POST | `/api/update/apk` | write | **仅 EdgeOne** | 在线更新版本库：签发 APK 直传地址 / 完工校验 / 删除上传 |
| GET | `/api/update/apk` | **无需鉴权** | **仅 EdgeOne** | 按 key 流式下载安装包（终端装包用） |
| POST | `/api/auth/login` | **无需鉴权** | **仅 EdgeOne** | 编辑器管理员登录：`{username, password}` → `{token, user, expiresAt, base}`（会话令牌） |
| GET | `/api/pan` | read | **仅 EdgeOne** | 网盘账号库（默认脱敏：只回键名与长度）；`?reveal=1` 才回明文；附网盘清单与加密方式 |
| POST | `/api/pan` | write | **仅 EdgeOne** | 网盘账号增删改 + 云端扫码登录（`save` / `rename` / `delete` / `reveal` / `check` / `check-all` / `login-start` / `login-poll` / `cancel`） |
| GET | `/api/notify` | read | **仅 EdgeOne** | 通知渠道库（脱敏）；`?reveal=1` 返回明文（需 write） |
| POST | `/api/notify` | write | **仅 EdgeOne** | 通知渠道增删改、试发、自动测试设置（`save` / `delete` / `test` / `reveal` / `settings`） |
| GET | `/api/auth/status` | **无需鉴权** | **仅 EdgeOne** | 登录页探测服务端有没有配置账号（`{initialized, source}`） |
| GET | `/api/auth/session` | 会话 | **仅 EdgeOne** | 校验已保存的会话是否仍有效（刷新页面免重新登录） |
| POST | `/api/auth/password` | 会话或 write | **仅 EdgeOne** | 修改管理员密码（需当前密码）；改完全部会话失效 |
| POST | `/api/auth/logout` | **无需鉴权** | **仅 EdgeOne** | 注销当前会话，幂等（始终 200） |
| GET | `/` | 无 | 两端 | 在线编辑器；EdgeOne 版为内联单页，只注入同源 API 地址（**不注入任何令牌**），登录后自动加载 |

## GET /api/config

响应头：`ETag: "<revision>"`、`X-Revision`、`X-Schema-Version: 1`、
`Cache-Control: no-store`；FC 版在请求带 `Accept-Encoding: gzip` 时压缩响应体，
EdgeOne 版由平台 CDN 自动压缩（配置文档仅几 KB，无功能差异）。

```json
{
  "schemaVersion": 1,
  "revision": 42,
  "updatedAt": "2026-11-11T08:00:00+08:00",
  "sections": {
    "navigation": {"managed": true, "railMenuIds": ["iptv", "vodBrowse", "moviePlayback"],
                   "groups": [
                     {"id": "iptv", "label": "IPTV", "icon": "live_tv", "children": ["iptv"]},
                     {"id": "vod", "label": "影音", "icon": "movie", "children": ["vodBrowse", "moviePlayback"]},
                     {"id": "settings", "label": "设置", "icon": "settings", "children": ["settings"]}
                   ],
                   "defaultGroupId": "iptv",
                   "sidebarExpanded": false, "homeKeepAlive": true,
                   "wallpaper": {"enabled": true,
                     "imageUrl": "https://tv.1008618.xyz/api/assets?id=as_abc123",
                     "boxFit": "cover", "blurSigma": 0, "maskOpacityPercent": 35},
                   "settings": {"managed": false, "enabledEntryPaths": []}},
    "startup": {"managed": true, "agreement": {"enabled": true, "requiredVersion": 2,
                 "titleI18n": {"zh": "用户协议"}, "bodyI18n": {}},
                 "notice": {"enabled": true, "mode": "once_per_revision", "dismissible": true,
                 "titleI18n": {}, "bodyI18n": {}},
                 "exitDialog": {"enabled": true, "mode": "always", "dismissible": true,
                 "showDonate": true, "titleI18n": {"zh": "确定退出？"}, "bodyI18n": {}},
                 "showSplashPage": true},
    "update": {"managed": true, "autoCheck": true, "checkIntervalHours": 24, "prompt": "dialog",
               "minSupportedVersion": "", "allowPrerelease": false, "allowUserOverride": true,
               "version": "", "versionNum": 0, "versionDesc": "", "updateId": "",
               "mirrorUrls": [], "changelogI18n": {}},
    "iptv": {"managed": true, "sources": [], "groups": ["央视频道"],
             "channels": [{"name": "CCTV-1", "group": "央视频道", "url": "http://.../1.m3u8", "logo": ""}],
             "epgUrl": "",
             "requestHeaders": {"userAgent": "", "referer": "", "cookie": ""},
             "packages": [{"id": "pkg_cctv", "name": "央视+卫视",
                          "sources": ["https://.../list.m3u"], "channelCount": 2}],
             "selectedPackageIds": ["pkg_cctv"],
             "packageIds": ["pkg_1a2b3c4d"],
             "lockLibrary": false,
             "libraryRevision": 7},
    "vod": {"managed": true, "sourceIds": ["vs_1a2b3c4d"],
            "siteIds": ["vs_1a2b3c4d:csp_X"],
            "lockLibrary": false, "libraryRevision": 7}
  }
}
```

> **GET 返回的是「轻量视图」（两端一致）**：`selectedPackageIds` 非空时，服务端按该数组
> 顺序把选中套餐的 `channels` 合并、按 URL 小写去重、上限 3000 条写入顶层
> `iptv.channels`，并把 `iptv.groups` 重算成合并结果里出现的分组；`packages` 只保留
> `{id, name, sources, channelCount}`，不含完整频道列表。带 `?withPackages=1` 才返回
> 完整套餐库（编辑器编辑套餐时使用）。PUT 时选中套餐会把顶层 `channels` 置空，频道
> 只在 `packages` 里存一份，避免同一份频道存两遍撑大文档。
>
> **EdgeOne 版另有「引用全局资源库」路径**：设备只存 `iptv.packageIds`，
> 频道在库里存一份，GET 时按下面的四档优先级展开，`packages` 摘要同时包含
> 「设备内联套餐」与「被引用的库套餐」。客户端拿到的仍是同一个 `channels` 字段，
> 无需感知区别。上面的示例同时列了 `selectedPackageIds` 与 `packageIds` 以便对照，
> 实际一台设备通常只用其中一种。
>
> **`iptv.requestHeaders`（v3.0.41+）**：IPTV 拉流与播放的 `User-Agent` / `Referer` /
> `Cookie`，用于少数需要防盗链 Referer 或专用 UA 的源。三项均为字符串，上限分别是
> 500 / 500 / 2000 字符；服务端会剔除 `\r`、`\n` 与其余控制字符（防止请求头注入），
> 被清理时返回 `warnings`。终端只在字段**非空**时覆盖本地值——留空表示「不改动终端
> 现有请求头」，避免升级后把用户已在用的 Referer/UA 清掉。该字段独立于
> `iptv.managed` 生效，只想下发请求头时无需接管整节。

`GET /api/config` 展开 `iptv.channels` 的四档优先级（仅 EdgeOne 有库；FC 版没有库，
恒走第 3 档）：

1. `iptv.lockLibrary === true`：设备已锁定，**完全忽略资源库**，只用设备内联的
   `packages` / `selectedPackageIds` / `channels`（即 PUT 时落下的自包含快照）；
2. 否则 `iptv.packageIds` 非空且库里存在对应套餐：按 `packageIds` 顺序合并库套餐的
   `channels`，URL 小写去重，上限 3000 条；
3. 否则回退旧逻辑：`selectedPackageIds` + 内联 `packages`；
4. 引用库时最后并入设备内联 `channels`（库频道优先去重），让设备能在库之外再挂自己的
   几个频道。

**懒触发追平（仅 EdgeOne）**：`GET /api/config?deviceId=X` 时，若该设备未锁定
（`iptv.lockLibrary` 不为 `true`）且确实引用了库（`packageIds` / `vod.sourceIds` /
`vod.siteIds` 任一非空），而 `iptv.libraryRevision` 与库当前 `revision` 不一致，服务端
先把这台设备的 `libraryRevision` 追平到库 revision（**只改 revision 标记**，不落盘展开
后的频道），**然后再做 304 判定**——顺序很关键：先追平再判 304，终端才不会因为
`since` 命中旧 revision 而漏掉新频道；如果反过来先判 304，库改了设备却永远拿不到更新。
追平写入**不写快照、不动 revisions 索引**，避免把 100 条人工编辑历史挤掉；写失败
（并发 409 / 存储抖动）会被吞掉，GET 不会因此失败。

`GET /api/config?since=42` 或 `If-None-Match: "42"` → `304 Not Modified`（空响应体，
仍带 ETag / X-Revision）。revision 由服务端维护，客户端只能读取；`iptv.libraryRevision`
与 `vod.libraryRevision` 同样由**服务端维护**（客户端提交的值会被接受，但追平逻辑以
服务端为准）。

**新设备首次拉取（仅 EdgeOne）**：服务端以当前全局模板深拷贝一份独立文档，revision 从
`max(1, 模板 revision+1)` 起，避免终端带 `since=0` 时被判成 304 而拿不到首包。
此后改全局模板**不会**影响这台设备。响应头会带回 `X-Device-Id`。
FC 版没有设备维度，不存在此流程。

## PUT /api/config

请求体必须包含 `sections` 对象；`If-Match` 必填（也接受请求体里的 `expectedRevision`）。

```bash
curl -X PUT "$BASE/api/config" \
  -H "Authorization: Bearer $WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -H 'If-Match: "42"' \
  -d '{"sections":{"navigation":{"managed":true,"railMenuIds":["iptv","vodBrowse","moviePlayback"]}}}'
```

成功 `200`：

```json
{"revision":43,"updatedAt":"...","warnings":[]}
```

`409`：版本冲突，响应带 `currentRevision` 与完整 `document`，编辑器可据此提示
「载入云端最新版」后再编辑，避免覆盖他人改动。

`400 invalid_config`：字段类型/枚举错误或缺少 If-Match；服务端不会写入任何数据。
`warnings` 用于提示被过滤的未知 id、空列表回退、force 策略风险等。

字段校验规则见 `cloud/schema.py` 与 `edge-functions/_lib/contract.js`（两端逐条对齐）、
需求文档 4.3 / 4.4 与附录 F。未知节被忽略，未提供字段沿用内置 seed 值。

**配置契约新增字段（两端一致）**：

- `navigation.groups`：最多 8 个一级块，块 id 白名单 `iptv` / `vod` / `live` /
  `settings`，每项 `{id, label, icon, children}`；`children` 必须是 `catalog.menus`
  的 id 或字面量 `settings`（**原始大小写精确匹配**），未知记 warning 并忽略、去重、
  最多 30 项；`label` ≤ 32、`icon` ≤ 64。非法或重复块记 warning 并忽略该项；
  全部非法则回退 seed 默认 4 组。
- `navigation.defaultGroupId`：默认 `iptv`，必须是 `groups` 里存在的 id，否则记
  warning 并保持原值（seed 值）。
- `navigation.wallpaper`：**首页壁纸（全局背景）**，`{enabled, imageUrl, boxFit,
  blurSigma, maskOpacityPercent}`。图片由编辑器上传到 `/api/assets` 后得到绝对
  http(s) 地址（见「素材上传」）；`imageUrl` 仅接受 http(s)（防 javascript:/data:
  注入），留空表示终端沿用本地壁纸。`boxFit` 取 `cover`(默认) / `contain` / `fill`
  / `fitWidth` / `fitHeight` / `scaleDown` / `none`；`blurSigma` 0-60；
  `maskOpacityPercent` 0-100（越大文字越清晰）。**独立于 `navigation.managed`**：
  只需 `enabled=true` 即下发，不接管导航白名单。终端首次应用前保存本地背景快照，
  关闭下发时自动还原。
- `startup.exitDialog`：`{enabled, mode, dismissible, showDonate, titleI18n, bodyI18n}`，
  `mode` 取 `always` / `once_per_revision` / `never`；`enabled=false` 表示不接管，
  终端沿用本地原弹窗，保证升级平滑。
- `iptv.packages` / `iptv.selectedPackageIds`：见下方「IPTV 节」。
- `iptv.packageIds`（string[]，≤ 12、去重）：设备引用的**全局资源库**套餐 id
  （见「全局资源库」）。格式非法记 warning 并丢弃（类型错误 400）。与
  `selectedPackageIds` 的区别：后者指向设备内联 `packages`，用于旧编辑器与锁定快照；
  两者可以并存，展开时 `packageIds` 优先。
- `iptv.lockLibrary`（bool，默认 `false`）：锁定开关。`true` 表示这台设备冻结在当前
  内容，忽略资源库后续变化。
- `iptv.libraryRevision`（int ≥ 0，默认 0）：设备文档已追平到库的哪个 revision，
  **由服务端维护**（懒触发时 bump），客户端不要自行加一或伪造。
- `vod`：TVBox 源/站点节，`{managed:false, sourceIds:[], siteIds:[], defaultSiteId:"",
  sources:[], sites:[], lockLibrary:false, libraryRevision:0}`。`sourceIds` ≤ 20，元素形如
  `vs_1a2b3c4d`；`siteIds` ≤ 500，元素形如 `vs_1a2b3c4d:csp_X`
  （`^[A-Za-z0-9_:-]{1,96}$`）。设备只存引用，站点清单在库里存一份。
  老文档没有这一节时读出来自动补默认值。
  - `defaultSiteId`（string，默认 `""`）：打开影音时默认选中的站点，
    **只是首屏选谁，不是白名单**（白名单仍是 `siteIds`）。格式同站点 id，非法值记
    warning 并清空。EdgeOne 版展开时会复核它是否真的在本次下发的 `sites` 里，
    不在（站点被删 / 被 `siteIds` 排除）就清空，终端据此回退到第一个站点。
    这一项留空时，展开会兜底用**库级** `library.vod.defaultSiteId`（见下），
    所以「在 TVBox 源页设为默认」对所有没单独指定的套餐 / 终端都生效；
  - `sources` / `sites` 是**展开产物**：GET `/api/config` 时由服务端按当前库实时写入，
    编辑器保存时会清掉未锁定设备的这两个字段（写了也等于把库的快照固化成人工配置）。
  - `vod.lockLibrary === true` 时相反：服务端完全不读库，只用这两个字段充当
    **锁定快照**，PUT 时若为空会先按库展开一次再落地。

**IPTV 节（两端一致）**：`channels` 每项为 `{name, url, group?, logo?}`；服务端按
URL 小写去重，只接受 `http(s)/rtmp(s)/rtsp/udp/mms/p2p` 协议，最多 3000 条。
`packages` 最多 12 个，每项 `{id, name, sources, channels}`：`id` 只允许
`[A-Za-z0-9_-]{1,64}`，非法或重复 id 记 warning 并忽略；`sources` 仅保留 http(s)、
最多 20 个；`channels` 与顶层共用同一套校验（每包最多 3000 条）。**所有套餐频道数
之和**硬上限 5000，超出按剩余额度截断并记 warning。`selectedPackageIds` 最多 12 个，
只能指向已存在的套餐 id（未知静默忽略并记 warning）、去重；非空时顶层 `channels`
在 PUT 后被置空，由 GET 动态展开（见上文轻量视图）。
单份配置文档 `sections` 目标上限 900 KB：EdgeOne 的 PUT 会实际校验并在超限时返回
`400 invalid_config`，FC 版目前不校验。请求体上限：EdgeOne 2 MiB、FC 1 MiB。

**锁定快照（仅 EdgeOne）**：PUT 时若 `iptv.lockLibrary === true` 且 `iptv.channels`
为空、`iptv.packageIds` 非空，服务端会用当前资源库**展开一次**，把频道写入
`channels` / `groups` 并回填 `libraryRevision`（`vod.libraryRevision` 同步回填）。
`vod` 同样处理：`vod.lockLibrary === true` 且 `vod.sites` 为空、`vod.sourceIds` 非空时，
用 `expandVodSites` 展开一次写进 `sources` / `sites`。
这样锁定设备是**自包含**的：离线也能播，库以后怎么改都不影响它。已经带了非空
`channels`（或非空 `sites`）的请求不会被改写（尊重人工填写的内容）。

**订阅导入分工**：编辑器负责解析 M3U / M3U Plus / TXT genre，云端**只保存解析结果**、
不定时抓取、不转发直播流。但 EdgeOne 新增 `POST /api/iptv/fetch` 作为**受限云端代理**，
替编辑器绕过浏览器 CORS 取回订阅文本；FC 版没有该接口，编辑器在云端代抓失败时会
**回退浏览器直连**（仍受 CORS 限制，失败时提示改用本地文件或粘贴文本）。

**字段语义补充**：`update.mirrorUrls` 是**完整的 `version.json` URL 列表**（不是镜像域名前缀），
终端 `VersionUtil._versionUrls` 会直接把它当作下载地址；留空则沿用内置
GitHub 镜像。`navigation.settings` 是 P1 预留节，P0 终端不读取。

## 全局资源库（GET/PUT /api/library，仅 EdgeOne）

> FC 版（`cloud/app.py`）**没有**这两个接口，请求返回 `404 not_supported`。原因：FC 是
> 「单份全局文档」模型，既没有 per-device 文档，也没有独立的 `library_current` 键位，
> 懒触发追平无处落地。编辑器连 FC 时会按「服务端未升级」降级（资源库页签提示先升级
> 云端），配置下发不受影响。FC 的 `sections` 仍完整支持新字段（`vod` 节、
> `packageIds` / `lockLibrary` / `libraryRevision`），只是引用不会被展开。

资源库与设备文档**解耦**：源、套餐、TVBox 站点在库里存一份，设备只存 id 引用。
这样「一台设备都没连」时也能先把源和套餐建好，之后新建设备勾选即可。

存储键 `library_current`（KV 或 Blob，与配置文档同一后端），模型：

```json
{
  "schemaVersion": 1,
  "revision": 7,
  "updatedAt": "2026-11-12T21:00:00+08:00",
  "iptv": {
    "sources": [{"id": "s_1a2b3c4d", "name": "央视源",
                 "url": "https://.../list.m3u", "type": "m3u",
                 "channelCount": 128, "addedAt": "2026-11-10T09:00:00+08:00", "note": ""}],
    "packages": [{
      "id": "pkg_1a2b3c4d", "name": "家庭版",
      "sources": ["s_1a2b3c4d", "s_1a2b3c4e"],
      "groups": [
        {"id": "g_1a2b3c4d", "name": "央视", "sourceId": "s_1a2b3c4d",
         "channels": [{"name": "CCTV-1", "url": "http://.../1.m3u8",
                       "group": "央视", "logo": ""}]},
        {"id": "g_1a2b3c4e", "name": "卫视", "sourceId": "s_1a2b3c4e",
         "channels": [{"name": "湖南卫视", "url": "http://.../hn.m3u8",
                       "group": "卫视", "logo": ""}]}
      ],
      "channels": []
    }],
    "epgUrl": ""
  },
  "vod": {
    "sources": [{"id": "vs_1a2b3c4d", "name": "某 TVBox 配置",
                 "url": "https://.../tvbox.json",
                 "jar": "https://.../spider.jar",
                 "spiderMd5": "3d161697458ecbcd2651a749db761ba1",
                 "spiderFlavor": "fongmi",
                 "siteCount": 2,
                 "addedAt": "2026-11-10T09:00:00+08:00", "note": ""}],
    "sites": [{"id": "vs_1a2b3c4d:csp_X", "sourceId": "vs_1a2b3c4d", "key": "csp_X",
               "name": "测试站点", "api": "csp_X", "ext": "token-abc", "type": 3,
               "searchable": 1, "quickSearch": 0, "note": ""}],
    "defaultSiteId": "vs_1a2b3c4d:csp_X"
  },
  "updates": [
    {"id": "up_1a2b3c4d", "name": "3.0.43 正式版",
     "version": "3.0.43", "versionNum": 130043,
     "desc": "修复了 X；新增 Y",
     "prerelease": false, "enabled": true,
     "urls":  {"arm64-v8a": "https://cdn.example.com/SUTV-arm64.apk", "armeabi-v7a": ""},
     "files": {"arm64-v8a": null,
               "armeabi-v7a": {"key": "apk/0123456789abcdef/armeabi-v7a.apk",
                               "name": "SUTV-armv7.apk", "size": 25983734,
                               "sha256": "a8379a09…"}},
     "addedAt": "2026-11-17T09:00:00+08:00"}
  ]
}
```

`updates` 是**在线更新版本库**，与 IPTV 源、TVBox 源并列的第三类资源。每条版本在
套餐里被选中后会展开写入设备文档的 `sections.update`（版本号 + 说明 + 按架构直链），
终端据此认定「有新版本」并直接从该地址下载——按套餐给不同终端分配不同固件就靠它。

- `urls[abi]` 与 `files[abi]` 可**按架构混用**：前者是自己填的直链（CDN/网盘），
  后者是编辑器上传到 Blob 的安装包。两者都没有的条目会被丢弃（选中了也没东西可下）。
- `files[abi].key` 只接受服务端生成的 `apk/<16 位十六进制>/<abi>.apk`，不接受自定义
  路径：它会拼进对象存储的键路径。
- `versionNum` 缺省按 `3.0.43 → 130043` 推导（与 `version.json` 同一套带产品位的规则）。

### IPTV 套餐：两级结构「分组 → 频道」

终端看到的频道列表就是这一份结构，**分组是列表的一级**，组内频道是二级：

- `packages[].groups[]` 每项 `{id, name, sourceId, channels}`：
  - `name` ≤ 32 字，就是终端分组条上的文字；
  - `sourceId` 指向 `iptv.sources[].id`，表示这个分组从哪条订阅里挑的频道
    （可为空 = 手工整理）。**源被删掉时只把来源置空，频道保留**——删源不该掏空套餐；
  - `channels` 是真正下发的频道，组内按 url 去重，`group` 一律写成分组名。
- **有分组时 `packages[].channels` 必须为空**：同一批频道存两份会吃掉 900 KB 的库上限，
  而且两份数据迟早对不上。展开时由 `packageChannels()` 按分组顺序拼出频道列表。
- 老套餐只有扁平 `channels`（没有 `groups`），行为不变；编辑器可一键按频道自带的
  分组名拆成两级。
- 设备侧无感：`GET /api/config` 的 `iptv.channels` 依然是一条扁平列表，`group`
  字段承载分组名，顺序 = 套餐顺序 + 分组顺序 + 组内顺序。

### id 规则

| 对象 | 格式 | 说明 |
|---|---|---|
| IPTV 源 | `s_` + 8 位十六进制 | 编辑器缺省时由服务端补发 |
| IPTV 套餐 | `pkg_` + 8 位十六进制 | 同上 |
| IPTV 套餐分组 | `g_` + 8 位十六进制 | 缺省/重复时服务端补发 |
| TVBox 源 | `vs_` + 8 位十六进制 | 同上 |
| 在线更新版本 | `up_` + 8 位十六进制 | 同上；设备侧 `sections.update.updateId` 引用它 |
| TVBox 站点 | `${sourceId}:${key}`，须匹配 `^[A-Za-z0-9_:-]{1,96}$` | 由 `sourceId` + 站点 key 派生；传入的 id 合法且属于同一源时沿用 |

id 是引用目标，格式错了会静默失效，因此**非法 id 直接 400**（内容问题才走 warnings）。

### TVBox spider 字段约定

TVBox 配置顶层的 `spider` 常见写法是 `"./fty.jar;md5;<hash>"`（FongMi 用
`BaseLoader.parseJar(spider, true)` 按 `url;md5;hash` 拆分并校验）。编辑器导入时负责：

- 剥离配置里整行 `//` 注释后再 `JSON.parse`；
- 把 `spider` 拆成 `jar`（绝对 http(s) 地址）与 `spiderMd5`；
- 把 `./xxx`、`/xxx` 形式的 `jar` / `ext` / `api` / 子仓 `urls` 按**该配置自己的地址**解析成绝对 URL（中文路径自动 percent-encode）；
- 多仓 `urls` 同时兼容字符串与 `{url, name}` 对象。

服务端 `parseSpiderField()` 会再做一次防御性兼容，老数据或手工填写带后缀的
`jar` 不会被判非法清空。

| 字段 | 说明 |
|---|---|
| `vod.sources[].jar` | 爬虫包绝对地址；`csp_` 站点缺它完全无法运行 |
| `vod.sources[].spiderMd5` | 配置附带的 md5 校验和，可为空；宿主下载 jar 后应比对 |
| `vod.sources[].spiderFlavor` | `fongmi`（默认）或 `tvboxos`。两套 Spider 基类互不兼容，**不能混用宿主**；未知值回退 `fongmi` |
| `vod.sites[].ext` | 透传给 spider 的扩展参数；绝对地址原样保留，`./` 开头按源配置地址解析 |

设备 `vod.sources` / `vod.sites` 的内联快照与 `expandVodSites()` 展开产物都带
`spiderMd5` / `spiderFlavor`，锁定快照也一样，终端不需要再访问资源库。

### 上限

| 项 | 上限 | 超限行为 |
|---|---|---|
| `iptv.sources` | 30 | warning + 截断 |
| `iptv.packages` | 12 | warning + 截断 |
| 每个套餐的分组 | 24 | warning + 截断 |
| 单个分组的频道 | 800 | warning + 截断 |
| 所有套餐频道数之和 | 5000 | warning + 按剩余额度截断 |
| 单个套餐展开后的频道 | 3000 | 展开时截断 |
| `vod.sources` | 20 | warning + 截断 |
| `vod.sites` | 500 | warning + 截断 |
| 单个源下站点 | 200 | warning + 跳过 |
| `updates`（在线更新版本） | 30 | warning + 截断 |
| 单个上传 APK | 200 MB | **400** + 删除该对象 |
| 整库 JSON | 900 KB | **400**（提示精简频道或拆套餐） |

### GET /api/library

读令牌。库未写过时返回**空库**（`revision: 0`、`updatedAt: ""`、`iptv/vod` 均为空数组），
而不是 404，编辑器据此可直接进入编辑态。

```bash
curl "$BASE/api/library" -H "Authorization: Bearer $READ_TOKEN"
```

### PUT /api/library

写令牌 + `If-Match: "<revision>"`（或请求体 `expectedRevision`）。缺版本号返回 400，
版本不匹配返回 409（响应带 `currentRevision` 与当前库文档）。

请求体只传 `{iptv, vod}` 即可，`schemaVersion` / `revision` / `updatedAt` 由服务端维护：

```bash
curl -X PUT "$BASE/api/library" \
  -H "Authorization: Bearer $WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -H 'If-Match: "7"' \
  -d '{"iptv":{"sources":[...],"packages":[...],"epgUrl":""},
       "vod":{"sources":[...],"sites":[...]}}'
```

成功 `200`：

```json
{"revision": 8, "updatedAt": "2026-11-12T21:05:00+08:00",
 "warnings": [], "affectedDevices": 3}
```

`affectedDevices` 语义：**本次保存前后所有可能受影响的设备台数**——库里的旧 id 与新 id
都算（被删掉的套餐/站点同样会让引用它的设备下一跳内容变化），统计时**排除已锁定**
（`iptv.lockLibrary` / `vod.lockLibrary` 为 `true`）以及没有引用这些 id 的设备。它只读
不写：写库**不会**修改任何设备文档，真正生效发生在设备下次 `GET /api/config`
（见上文「懒触发追平」）。这个数字用于编辑器提示「预计影响 N 台终端」，不是立即生效
的保证——离线设备要等下次上线才会追平。

库**不保留快照历史**：它只是共享字典，设备文档里才是真正下发的配置；回滚请针对设备
文档操作。删除库里的套餐/站点不会级联清理设备上的 id 引用，设备下次展开时取不到内容，
表现为该部分频道/站点消失（这也是为什么改库前先看 `affectedDevices`）。

## GET /api/config/revisions 与 POST /api/config/rollback

```json
{"revisions":[{"revision":43,"updatedAt":"...","size":1273},{"revision":42,"...":0}]}
```

```bash
curl -X POST "$BASE/api/config/rollback" \
  -H "Authorization: Bearer $WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{"revision":42}'
```

回滚把旧快照的 `sections` 写为**新的 revision**（不会回退版本号），返回
`{"revision":44,"updatedAt":"...","rolledBackFrom":42}`。快照不存在返回 400。

## GET /api/devices 与 POST /api/devices（仅 EdgeOne）

> FC 版（`cloud/app.py`）**没有**这一对接口，请求返回 `404 not_found`。设备维度隔离、
> 在线判定、拉黑与 `403 device_blocked` 都是 EdgeOne 侧能力。

`GET`（读令牌）返回注册表（按最近上线倒序，上限 200 台）：

```json
{
  "devices": [
    {"id":"3f8c...","alias":"客厅电视","comment":"","firstSeen":"...","lastSeen":"...",
     "lastSeenAgo":120,"online":true,"status":"online","hidden":false,"blocked":false,
     "appVersion":"3.0.14","model":"","revision":5,"editedAt":"...",
     "pushedAt":"...","pushedRevision":5}
  ],
  "total":1, "online":1, "blocked":[], "onlineWindowMinutes":30
}
```

`blocked` 是**被拉黑的设备 id 数组**（不是数量）。在线判定：客户端 v3.0.14 起前台每
15 分钟同步一次配置，每次成功 `GET /api/config` 刷新 `lastSeen`；云端以 `lastSeen`
距今是否超过 `CONFIG_ONLINE_WINDOW_MINUTES`（默认 30 分钟）兜底，输出
`status: "online" | "offline"` 与秒数 `lastSeenAgo`。

`POST`（**写令牌**）用 `action` 区分 **8 种**动作，支持单台 `deviceId` 或批量
`deviceIds`（去重，一次最多 50 台）：

| action | 语义 |
|---|---|
| `rename` | 改别名（`alias`） |
| `comment` | 改备注（`comment`） |
| `delete` | **软删除**：仅隐藏注册项（`hidden=true`），配置与快照保留，可 `restore` |
| `restore` | 恢复显示 |
| `purge` | **彻底删除**：只移除注册项，**不拉黑**；设备再次上线会重新登记 |
| `block` | **拉黑**：保留注册项并把设备加入黑名单，之后请求 `/api/config` 返回 `403 device_blocked` |
| `unblock` | 解除拉黑，允许重新登记 |
| `reset` | 把该设备配置重置为当前全局模板，生成该设备新 revision |
| `push` | **配置下发**：即使内容没改也生成新 revision 并记录 `pushedAt` / `pushedRevision`，触发终端下次心跳取新配置 |

```bash
# 批量显式下发（编辑器「配置下发」按钮：先保存，再 push）
curl -X POST "$BASE/api/devices" -H "Authorization: Bearer $WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"push","deviceIds":["3f8c...","a1b2..."]}'
```

响应统一为：

```json
{"action":"push","total":2,"failed":0,
 "results":[{"deviceId":"3f8c...","ok":true,"revision":6,"pushedAt":"...","note":"..."},
            {"deviceId":"a1b2...","ok":true,"revision":6,"pushedAt":"...","note":"..."}]}
```

**单台失败不影响其它台**：`results` 每台带 `ok`，失败时附 `error`；顶层 `failed`
为失败台数。缺少 `deviceId` / `deviceIds`、动作非法、一次超过 50 台返回
`400 invalid_config`。设备已被拉黑时 `push` 会失败并提示先 `unblock`。

## POST /api/iptv/fetch（仅 EdgeOne）

> FC 版没有该接口（`404 not_found`）；编辑器在该接口不可用时会回退浏览器直连，
> 仍受 CORS 限制。

绕过浏览器 CORS，由 Edge Function 出公网取回订阅文本。**写令牌**必填（导入属编辑动作，
避免被当成开放代理滥用）。这是「带鉴权的受限代理」：不做定时抓取、不解析播放列表、
不转发直播流；解析仍在编辑器 `parsePlaylist` 完成。

请求：`{"url":"https://.../list.m3u"}` 或
`{"urls":["https://.../a.m3u","https://.../b.txt"]}`，一次最多 10 个地址。

响应：

```json
{"results":[{"url":"https://.../a.m3u","finalUrl":"https://.../a.m3u","ok":true,
             "bytes":12345,"encoding":"utf-8","truncated":false},
            {"url":"http://127.0.0.1/x","ok":false,"error":"禁止访问内网 / 环回地址"}],
 "text":"#EXTM3U ...", "total":2, "succeeded":1}
```

`text` 是所有成功源按请求顺序以 `\n` 拼接后的文本；`results` 不含 `text`。
`encoding` 为 `utf-8`（默认）或 `gbk`（UTF-8 解码出现替换字符时自动尝试 GBK）；
`truncated` 表示单源触发 2 MiB 截断；失败项附 `error`。

安全约束（逐跳复核，防 SSRF）：

- 仅公网 `http(s)`；拒绝环回 / 私网 / 链路本地 / 保留段 / CGNAT / 基准测试段 /
  IPv6 本地地址、带账号密码的 URL、无点号的短主机名；
- 危险端口拒绝：21 / 22 / 23 / 25 / 110 / 143 / 445 / 3306 / 3389 / 5432 /
  6379 / 9200 / 11211 / 2375 / 27017；
- 重定向**手动**跟随最多 3 跳，且**每一跳**重新复核上述规则；
- 单源 2 MiB 上限、10s 超时。

> **DNS rebinding 无法在边缘运行时先验解析**，因此请只填写可信订阅地址；
> 不要把这个接口当作通用代理开放给不可信输入。

## GET /api/update（仅 EdgeOne）

应用内「检查更新」的数据源。终端在国内容易连不上 `api.github.com` /
`raw.githubusercontent.com`，第三方 GitHub 反代也时好时坏，于是改由云端出网取
GitHub，终端只请求自己的域名（和拉配置同一个域名，一定可达）。

**无需鉴权**：终端不带令牌；端点不接受任何来自 query 的地址参数，不能被当作代理用。

```json
{"version":"3.0.42","version_num":130042,
 "version_desc":"- 修复…","prerelease":false,
 "android_abis":["arm64-v8a","armeabi-v7a"],
 "download_url":"https://github.com/muzhi621/pu_tv_client/releases/tag/v3.0.42",
 "assets":[{"name":"SUTV-arm64-v8a-impeller.apk",
            "url":"https://github.com/…/SUTV-arm64-v8a-impeller.apk",
            "size":37748736,"digest":"sha256:…"}],
 "releases":[{"version":"3.0.42","title":"…","date":"2026-11-17",
              "github":"https://github.com/…","author":{"name":"…","avatar":"…","profile":"…"},
              "changelog":"…","changeLog":"…",
              "files":[{"name":"SUTV-arm64-v8a-impeller","size":"36.0mb","downloads":0,"url":"…"}]}],
 "downloadPrefixes":["https://cdn.gh-proxy.org/","…"],
 "repo":"muzhi621/pu_tv_client","source":"github",
 "fetchedAt":"2026-11-17T06:20:00.000Z"}
```

- 顶层字段与仓库里的 `assets/version.json` **同形**，客户端 `VersionUtil` 直接复用解析；
  `assets` / `releases` / `downloadPrefixes` 是附加信息，分别替代客户端原本对
  `api.github.com` 与 `assets/releases.json` 的两次访问。
- `releases` 与 `assets/releases.json` 同形，同时带 `changelog` 与 `changeLog`
  （仓库文件用前者，客户端 freezed 模型读后者）。
- `source` 标明这一份来自哪一级数据源：`github`（官方 API）→ `proxy`（反代 + API）
  → `static`（仓库静态清单兜底，此时 `assets` 为空）。`stale: true` 表示 GitHub
  全挂、返回的是 24 小时内的旧清单。
- 响应带 `Cache-Control: public, max-age=300, s-maxage=300, stale-while-revalidate=1800`，
  叠加进程内 5 分钟缓存后，GitHub 实际被访问的频率是「每 PoP 每 5 分钟一次」量级。

可选环境变量：

| 变量 | 作用 |
|---|---|
| `UPDATE_GITHUB_REPO` | 取哪个仓库的 Release（`owner/repo`，非法值回落 `muzhi621/pu_tv_client`） |
| `GITHUB_TOKEN` | GitHub 令牌，把 API 限额从 60/h 提到 5000/h（公开只读 token 即可） |
| `UPDATE_PROXY_PREFIXES` | 逗号分隔的 GitHub 反代前缀，覆盖内置列表（反代挂了改这里，不用发版） |

失败（GitHub 与全部反代都不可达、且没有 24 小时内的旧清单）返回 `503`：

```json
{"error":"update_unavailable","message":"无法获取更新清单（…）",
 "hint":"GitHub 及其反代均不可达。可配置 GITHUB_TOKEN 提升限额，或用 UPDATE_PROXY_PREFIXES 指定可用的反代前缀"}
```

### 更新源（`sections.update.source`）

终端取清单的方式也由云端下发，编辑器里五选一，改一次全部终端生效：

| `source` | 终端行为 | 相关字段 |
|---|---|---|
| `cloud`（默认） | 请求本域名 `/api/update`，云端代取 GitHub | `manifestUrl`（可选，覆盖端点） |
| `github` | 直连 `api.github.com` / `github.com` | — |
| `mirror` | `mirrorPrefix + GitHub 地址` | `mirrorPrefix` |
| `custom` | 只请求 `manifestUrl` | `manifestUrl` |
| `upload` | 请求本域名 `/api/update/manifest`（编辑器上传的清单） | `manifestUrl`（上传后自动回填） |

另有 `downloads.arm64-v8a` / `downloads.armeabi-v7a`：按架构指定 APK 直链。
留空 = 用清单里的 release 资产；填了就以它为准——终端不再访问 GitHub，也不会被套上
镜像前缀（自己的 CDN/网盘地址是完整的，套前缀必然 404）。

老配置没有这些字段时按 `source=cloud` + 空直链处理，行为与之前完全一致。
`mirror` 少了前缀、`custom` 少了地址、`upload` 还没传过清单，都会在保存时给出 warning
（终端会回落到云端清单，不会因此更新失败）。

### 按套餐指定目标版本（`update.version`）

| 字段 | 说明 |
|---|---|
| `version` | 目标版本号（`3.0.43`）。**非空时终端不再查清单**，直接用它判定有没有新版 |
| `versionNum` | 扁平版本号，缺省由 `version` 推导（`3.0.43 → 130043`） |
| `versionDesc` | 更新说明，终端更新弹窗里显示 |
| `updateId` | 引用的在线更新版本 id（`up_xxxxxxxx`），仅供编辑器回显；终端不读 |

`version` 与 `downloads` 由编辑器在套餐里选定版本时**一起展开写入**：选了哪条版本，
这一节就带上那一版的版本号、说明与按架构直链。终端拿到配置即认定「该升到这一版」，
下载走 `downloads`，整条链路不依赖 GitHub，也不依赖云端清单。

不填 `version` 时维持原来的「按 `source` 查清单」行为，`versionNum` 为 0、`updateId` 为空。
填了 `version` 却没有任何架构的下载地址会在保存时 warning——终端会提示有新版本却下不动。


## GET / POST /api/update/manifest（仅 EdgeOne）

编辑器「更新源 = 上传文件」的清单存放点：把一份 `version.json` 形状的 JSON 传到云端，
终端读同一个地址，整条更新链路完全不依赖 GitHub。

- **POST**（写令牌）：body 是清单本身，或 `{ "manifest": {...}, "name": "version.json" }`，
  上限 256 KB。`version` 必须是 `3.0.42` 这样的数字点分版本；`version_num` 给了就必须
  自洽（`3.0.42` → `130042`，首位 1 是产品位）；`android_abis` 只保留
  `arm64-v8a` / `armeabi-v7a`；`assets` 只保留 `.apk` 的 http(s) 直链，`digest` 统一小写；
  `assets` / `releases` 缺省也没关系（终端只少一个大小与校验和）。
  返回：

  ```json
  {"url":"/api/update/manifest","version":"3.0.42","version_num":130042,
   "bytes":1234,"uploadedAt":"2026-11-17T06:20:00.000Z"}
  ```

- **GET**（无需鉴权）：原样返回清单，
  `Cache-Control: public, max-age=300`、`X-Content-Type-Options: nosniff`。
  没上传过返回 `404`：

  ```json
  {"error":"no_manifest","message":"云端还没有上传更新清单",
   "hint":"在编辑器「在线更新策略」里上传 version.json，或把更新源改为云端"}
  ```

只存一份「当前生效的清单」，重新上传即覆盖；它不进配置文档，也不占 revision 历史
（清单可能几十 KB，塞进配置会让每次 GET 都变重）。

## GET / POST /api/update/apk（仅 EdgeOne）

「在线更新」板块的安装包存取。**安装包不走函数请求体**：25 MB 的 APK 塞不进去，
再套一层 base64 还要膨胀 33%，所以用 Blob 预签名地址让浏览器直接上传。

- **POST**（写令牌），按 `action` 分三种：

  | action | body | 返回 |
  |---|---|---|
  | `sign` | `{"abi":"arm64-v8a"}` | `{"key":"apk/<16hex>/arm64-v8a.apk","uploadUrl":"https://…","expiresAt":…,"maxBytes":209715200}` |
  | `finish` | `{"key":"apk/…/arm64-v8a.apk"}` | `{"key":…,"size":25983734,"sha256":"a8379a09…"}` |
  | `delete` | `{"key":"apk/…/arm64-v8a.apk"}` | `{"key":…,"deleted":true}` |

  `sign` 只发 `arm64-v8a` / `armeabi-v7a` 两种 key，且 key 由服务端生成——它会拼进
  对象存储的键路径，不接受客户端自定义。拿到 `uploadUrl` 后直接
  `PUT <uploadUrl>` 并把 `Content-Type` 设为 `application/vnd.android.package-archive`。

  `finish` 会把上传的字节读回来核对：ZIP 魔数不匹配（APK 一定是 ZIP）或超过 200 MB
  都直接删除并返回 400，不让垃圾对象白占额度。返回的 `size` / `sha256` 由编辑器存进
  资源库，终端下载后可据此校验。

- **GET**（无需鉴权）：`?key=apk/<16hex>/<abi>.apk` 流式返回安装包。

  ```
  Content-Type: application/vnd.android.package-archive
  X-Content-Type-Options: nosniff
  Cache-Control: public, max-age=31536000, immutable
  ```

  终端下载装包带不了 Bearer，所以公开可读；key 是 16 位随机十六进制，不可枚举。
  每次上传都换 key，因此可以放心 `immutable` 缓存。key 不匹配格式返回 `400`，
  对象不存在返回 `404 not_found`。

配置里引用上传的包时，`sections.update.downloads[abi]` 填
`https://<配置域名>/api/update/apk?key=<urlencode(key)>`——编辑器选版本时自动展开。

## GET / POST /api/pan（仅 EdgeOne）

**网盘账号库**：把各网盘的登录态（Cookie）集中存在云端，套餐与终端只保存
`pn_xxxxxxxx` 引用。换 Cookie 不用改设备文档，也不用发新版本。

- 存储键 `pan_current`，与资源库/套餐库平级但**独立**：保存资源库不会顺手重写
  Cookie，也不会被资源库的 revision 冲突牵连。
- 值以 **AES-256-GCM** 加密（`v1:<iv>:<ct>`），密钥由 `PAN_CRYPTO_KEY` 派生，
  未配置时用读写令牌派生；运行时不支持 WebCrypto 时退化为 base64 并降级提示。
  - 「派生」= `SHA-256("sutv-pan|" + PAN_CRYPTO_KEY)`，所以该变量**任意非空字符串**即可
    （建议 `openssl rand -hex 32`），代码不校验长度。
  - **设了就不要再改**：密钥变了，`unseal` 解密失败会返回空串，账号的 entries 被丢弃，
    表现为「账号还在但下发是空的」且不报错。已有账号时补设该变量需要重新扫码/重填 Cookie。
  - 响应里的 `crypto` 字段可确认是否真加密：`aes-256-gcm` 正常，`base64` 说明运行时
    没有 WebCrypto（此时 Cookie 等同明文，`PAN_CRYPTO_KEY` 不起作用）。
- 默认列表**脱敏**：只回 `entries[].key` 与 `length`。明文只在显式 `reveal` 时返回。

### POST 的 action

| action | body | 说明 |
|---|---|---|
| `save` | `{account:{provider,label,prefsFile,entries:[{key,value}],status?}}` | 新增或按 `id` 更新；`value` 传明文，服务端加密后落盘 |
| `rename` | `{id,label}` | 只改显示名，不动凭据 |
| `delete` | `{id}` | 删账号，返回 `affectedDevices`（引用它的终端台数） |
| `reveal` | `{id?}` | 取明文键值（管理员核对/迁移）；不传 `id` 返回全部 |
| `check` | `{id}` | 用网盘自己的接口校验 Cookie：夸克/115/百度/UC 可判定，其它返回 `unsupported` |
| `login-start` | `{provider,label?,prefsFile?,keys?,accountId?}` | 返回 `{sessionId, qr:{type,content|url}, tip, debug}`；带 `accountId` 表示「重新扫码刷新该账号」 |
| `login-poll` | `{sessionId}` | 返回 `{status:wait\|scanned\|confirmed\|expired\|error}`；`confirmed` 时写库并回 `account` + `updated`（`true`=覆盖原账号，`false`=新建） |
| `cancel` | `{sessionId}` | 放弃本次扫码 |

扫码会话存 `pan_login_<id>`，10 分钟过期；`login-start` 时就把 `prefsFile` / `keys`
定下来，`login-poll` 只负责拿 Cookie，不依赖前端再传参。

### 支持云端扫码的网盘（2026-12 实测）

| provider | 扫码 | 拿到的凭据 | 备注 |
|---|---|---|---|
| `quark` | ✅ | CAS 登录态 Cookie | `getTokenForQrcodeLogin` → 扫 `su.quark.cn/4_eMHBJ?token=` → `getServiceTicketByQrcodeToken`（**必须带 `client_id=532`**，漏了恒返回 `50004002 Token Not Found`，表象是「扫码后一直等待」）→ **`pan.quark.cn/account/info?st=<ticket>`** 换 `__pus/__puus`。不要走 `cas/login`：它压根不解析 `st`，只会回登录表单 |
| `115` | ✅ | `UID/CID/SEID/KID` | `qrcodeapi.115.com` 取 token → `passportapi…/check/sso` 轮询并收 Cookie |
| `baidu` | ⚠️ 实验 | `BDUSS` | 轮询通道对非浏览器来源常超时，超时按「未扫码」处理 |
| `uc` | ❌（可校验） | `__pus/__puus` | 登录流程有滑块，云端不跑扫码；但 `check` 会用 `pc-api.uc.cn/1/clouddrive/file/sort` 判 Cookie 死活 |
| 其它 | ❌ | — | 登录态是 token 而非 Cookie，与 jar 期望不一致，只提供手工填写 |

每个流程都会回 `debug:[{step,status,body}]`（截断 240 字符），编辑器在扫码弹窗里
展示，接口变动时能直接看出是网盘改了还是我们错了。

### 与 `sections.pan` 的关系

`GET /api/config` 会把 `pan.accountIds` 展开成 `targets`：

```json
{ "managed": true,
  "accountIds": ["pn_1a2b3c4d"],
  "targets": [{ "prefsFile": "NewWxovFw_preferences.xml",
                "entries": [{ "key": "wx_quark_cookie", "value": "…" }] }],
  "prefsFile": "NewWxovFw_preferences.xml",
  "entries": [{ "key": "wx_quark_cookie", "value": "…" }] }
```

- 合并顺序：内联 `targets` / 老格式 `prefsFile+entries` → 引用的账号库条目，
  **账号库赢**（否则设备文档里的旧 Cookie 会一直盖住新值）。
- `prefsFile` / `entries` 是兼容字段，回填**第一个** target：v3.0.67 及更早的客户端
  只认这两个字段，因此新老终端能共用同一份配置（老终端只拿到第一个网盘）。
- **jar 真正读的落点不是上面那个文件。** 加固 jar 自己用的是
  `NewWexFnw_preferences.xml`，键名带 `wex_` 前缀（真机诊断实测：`wex_quark_cookie`
  415 字、`wex_guazi_token`、`wex_quark_device_key`、`pan_credential_quark`）。
  因此展开时会额外追加一个目标，把 `wx_<网盘>_cookie` 镜像成 `wex_<网盘>_cookie`：

  ```json
  { "prefsFile": "NewWexFnw_preferences.xml",
    "entries": [{ "key": "wex_ucpan_cookie", "value": "…" },
                { "key": "pan_credential_ucpan", "value": "{\"a\":\"ucpan\"}" }] }
  ```

  `pan_credential_<网盘>` 是「该网盘已配置」的凭据记录（真机里 quark 那条是 13 字的
  `{"a":"quark"}`）。只有 cookie 没有这条记录时，jar 的 `auth()` 会在读 Cookie 之前
  就判定「还没有配置」。

- **网盘代号可能与 provider id 不同**：jar 内部把 UC 叫 `ucpan`（真机有
  `wex_ucpan_device_id` 32 字、`wex_ucpan_token` 670 字），但它抛的日志标签是
  `[uc][auth]`，模块名也可能是 `uc`。`PAN_JAR_ID_ALIAS = { uc: ['ucpan', 'uc'] }`
  因此两套键都写（`wex_ucpan_cookie` + `wex_uc_cookie`，凭据记录同理）。多写一个
  没人读的键完全无害；只按 provider id 写 `wex_uc_cookie` 时，jar 报的仍是
  「还没有配置 UC Cookie」。

  夸克除外：jar 会自己登录夸克并回写完整 Cookie，云端那份往往只有 `__pus` 半截，
  覆盖过去会把更长的值降级，所以维持 jar 自管。镜像目标排在最后，老客户端不受影响。

## GET / POST /api/notify（仅 EdgeOne）

失效通知渠道库。网盘 Cookie 是**静默失效**的：过期后终端同步拿到空凭证，用户只会看到
网盘片源打不开，完全不知道原因。这里配置的渠道在 Cookie 从「有效」翻到「失效」时收到推送。

存储键 `notify_current`（独立于 `pan_current`），敏感字段（token / webhook / API Key）
与 Cookie 共用 AES-256-GCM 加密（`PAN_CRYPTO_KEY`），列表只回空串 + `masked:true`。

### 渠道类型

| `type` | 名称 | 必填字段 | 说明 |
|---|---|---|---|
| `pushplus` | PushPlus | `token` | 微信推送，pushplus.plus 扫码登录取 token |
| `serverchan` | Server酱³ | `sendKey` | `SCT` 开头的 SendKey |
| `wecom` | 企业微信机器人 | `webhook` | `qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…`，消息同步到微信 |
| `email` | 邮件 | `apiKey` / `from` / `to` | Resend HTTP API；边缘函数没有 TCP socket，不能直连 SMTP |
| `webhook` | 自定义 Webhook | `url` / `method` / `body` | 钉钉、飞书等；支持 `{{title}}` / `{{content}}` 占位符，仅 HTTPS |

### POST action

| action | 请求体 | 说明 |
|---|---|---|
| `save` | `{channel:{id?,type,name,enabled,config}}` | 带 id 覆盖，不带则新建；最多 12 个 |
| `delete` | `{id}` | 同时从订阅列表移除 |
| `test` | `{id}` 或 `{channel:{…}}` | 试发一条；后者可保存前测试；结果写回 `lastTestOk` |
| `reveal` | `{id}` | 取明文（请求体方式，需 write） |
| `settings` | `{settings:{autoCheck,intervalMinutes,notifyOnInvalid,channelIds}}` | 自动测试与订阅 |

`GET /api/notify?reveal=1` 等价于取全部渠道明文，同样需要 write 令牌——读令牌会随终端下发，
不能让它看到通知密钥。

### 自动测试与失效通知

`settings.autoCheck` 打开时，编辑器进入「网盘配置」页会调用 `POST /api/pan {action:'check-all'}`
逐账号校验（本地 localStorage 按 `intervalMinutes` 节流，默认 60 分钟）；边缘函数没有 cron。
只有状态从「有效/未测试」翻到「失效」才推通知，且同一账号 24 小时内不重复（`notifiedAt`）；
恢复有效后清除标记，下次再失效仍会提醒。`check-all` 返回
`{total,invalid,checkedAt,results:[{id,label,ok,unsupported,message,notifications}]}`。

## 编辑器账号与会话（仅 EdgeOne）

编辑器不再让人手填读写令牌：打开页面先登录，登录成功后自动带出同源 API 地址并
加载全部数据。**真实令牌永不下发到浏览器**——会话只代表「已通过密码验证」。

### 账号从哪来

单管理员。首次登录时由环境变量落地到存储，之后以存储为准：

| 环境变量 | 必填 | 说明 |
|---|---|---|
| `CONFIG_ADMIN_USER` | 否 | 管理员账号，默认 `admin` |
| `CONFIG_ADMIN_PASSWORD` | 是（要开登录时） | 初始密码，**至少 8 位**；不足 8 位视为未配置 |
| `CONFIG_SESSION_HOURS` | 否 | 会话有效期（小时），默认 12，范围 1~168 |

> 环境变量**只在存储里还没有账号时生效**。之后在页面上改密码会写入
> `auth_account` 并递增 `epoch`，重新部署也不会被环境变量覆盖回去——否则每次
> 发布都会把新密码重置成环境变量里的旧密码。忘记密码只在存储里删掉
> `auth_account` 这一个键，再让它按环境变量重新初始化。

### 登录

```
POST /api/auth/login
{"username":"admin","password":"••••••••"}

200 {"token":"<64 位十六进制>","user":"admin","expiresAt":1763000000000,
     "base":"https://tv.example.com"}
```

- 会话令牌 32 字节随机数，存储里只留它的 SHA-256 摘要，泄露 KV 也无法据此登录。
- 会话表最多保留 20 条并清理过期项（KV 单值有上限，登录一次加一条会写爆）。
- 失败限流：全局连续 5 次失败锁 5 分钟，锁定期内**正确密码也返回 429**。
- 未配置账号返回 `503 auth_not_initialized`，`message` 里直接写明要设置哪个环境变量。

### 会话怎么用

任何 `/api/*` 请求带上 `Authorization: Bearer <会话 token>` 即可，等价管理员
（读接口与写接口都放行）。校验顺序：先比真实读/写令牌，不是令牌才当会话查。

- 会话过期、或密码被改（`epoch` 前进）→ 401，编辑器自动回到登录框。
- 终端不带会话，仍然用 `CONFIG_READ_TOKEN` 直连，行为与改造前完全一致。

### 改密码 / 登出

```
POST /api/auth/password      (Bearer 会话或写令牌)
{"oldPassword":"...","newPassword":"..."}
200 {"ok":true,"relogin":true}

POST /api/auth/logout        (Bearer 会话)
200 {"ok":true}
```

改密码必须提供当前密码（会话被借用时不能单靠会话改密）。成功后**所有会话立即失效**，
包括发起修改的这一个——编辑器会引导重新登录。

---

## /health 响应

```json
// 正常
{"status":"ok","revision":3,"backend":"edgeone-blob","devMode":false}

// 存储不可用：HTTP 仍是 200，便于监控区分「进程死了」和「配置没做完」
{"status":"degraded","revision":null,"backend":"none","devMode":false,
 "storageError":"..."}
```

`backend` 取值：`edgeone-kv`（已绑定 KV）、`edgeone-blob`（KV 未绑定时自动兜底）、
`none`（都没有，此时 `/api/*` 返回 503 `storage_unavailable`）。

> **FC 版 `/health`**：始终返回 `{"status":"ok","revision":N,"backend":"file","devMode":...}`，
> `backend` 取自 `CONFIG_STORAGE_BACKEND`（默认 `file`）；没有 `degraded` / `none` /
> `storage_unavailable` 这些 EdgeOne 存储层状态。

## 错误码

| 状态 | code | 含义 |
|---|---|---|
| 400 | `invalid_config` | 请求体/字段不合法、缺少 If-Match、快照不存在、设备动作非法 |
| 401 | `unauthorized` | Token 缺失或无效 |
| 403 | `device_blocked` | **仅 EdgeOne**：设备被 `block` 拉黑后请求 `/api/config` 被拒（`purge` 删除不会拉黑） |
| 404 | `not_found` / `not_supported` | 未知接口或静态资源；FC 版请求 `/api/devices`、`/api/iptv/fetch`、`/api/library` 也返回此码（`/api/library` 带 `not_supported` 说明） |
| 405 | `method_not_allowed` | 方法不支持 |
| 409 | `revision_conflict` | 乐观锁冲突 |
| 413 | `payload_too_large` | 请求体超限：EdgeOne 2 MiB、FC 1 MiB |
| 429 | `too_many_attempts` | **仅 EdgeOne**：登录连续失败 5 次后锁定 5 分钟（`retryAfterSeconds`） |
| 500 | `internal_error` | 服务端异常（不向客户端泄露栈） |
| 503 | `storage_unavailable` | **仅 EdgeOne**：KV 未绑定且 Blob SDK 不可用 |
| 503 | `auth_not_initialized` | **仅 EdgeOne**：没有配置管理员账号（`CONFIG_ADMIN_PASSWORD` 缺失或不足 8 位） |

## 与 FC 版的差异（API 视角）

以下为读取 `cloud/app.py` 与 `edge-functions/` 源码核对后的实际支持情况：

| 能力 | EdgeOne | FC / 本地 Python |
|---|---|---|
| 配置契约（六节、`seed`、`normalize_sections`） | 一致 | 一致（`cloud/schema.py`） |
| `GET /api/config` 轻量视图（套餐展开 + `withPackages=1` 剥离） | 有 | 有（`app.py` 调 `expand_iptv_channels`） |
| `vod` 节、`iptv.packageIds` / `lockLibrary` / `libraryRevision` 字段校验 | 有 | 有（结构兼容，老文档自动补默认值） |
| `GET/PUT /api/library` 全局资源库 | 有 | **无此接口**（404 `not_supported`） |
| `packageIds` / `vod.sourceIds` 展开、懒触发追平、锁定快照 | 有 | **无**（没有库可展开；PUT 时给 warning 提示） |
| `GET/PUT /api/config`、`catalog`、`revisions`、`rollback`、`/health` | 有 | 有 |
| `ETag` / `X-Revision` / `X-Schema-Version` / 304 / 409 | 有 | 有 |
| 读写令牌、CORS、`invalid_config` / 401 / 404 / 405 / 409 / 413 / 500 | 有 | 有 |
| 请求体上限 | 2 MiB | **1 MiB** |
| PUT 校验 900 KB 文档上限 | 有 | **无** |
| 应用内 gzip | 由平台 CDN 自动 | 有 |
| 编辑器连接信息预填 / 自动连接 | 有 | **无**（需手动填） |
| `deviceId` 设备维度隔离、设备登记 | 有 | **无**（始终读写全局唯一文档） |
| `GET/POST /api/devices`（8 动作、批量、在线离线） | 有 | **无此接口**（404） |
| `POST /api/iptv/fetch` 云端代抓 | 有 | **无此接口**（404） |
| `GET /api/update` 更新清单（云端代取 GitHub） | 有 | **无此接口**（404） |
| `GET/POST /api/update/manifest` 上传清单 | 有 | **无此接口**（404） |
| `POST/GET /api/update/apk` 安装包直传与下载 | 有 | **无此接口**（404） |
| `403 device_blocked` / `503 storage_unavailable` | 有 | 无 |
| `/health` 存储后端探测 / `degraded` | 有 | 无（固定 `ok`、`backend=file`） |

结论：**核心配置契约一致，EdgeOne 版额外提供 `/api/iptv/fetch`、`/api/update`、
完整设备管理与全局资源库**；依赖设备维度、在线状态、云端代抓或资源库的功能只在 EdgeOne 部署形态下
可用，切回 FC 时这些能力不可用，但 `sections` 结构与终端配置读取逻辑不变。FC 上
`packageIds` / `vod.sourceIds` 这类库引用不会被展开（终端拿到空内容），跨形态迁移时
请先把引用展开成内联频道，或改回 `selectedPackageIds`。
