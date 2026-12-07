#!/usr/bin/env python3
"""TVBox 源自动采集器。

定位：这是**仓库侧**的定时任务，不是云端运行时。云端继续只做配置下发，
不在 Edge Function 里抓第三方站点（避免不可控流量与超时）。

链路：
    导航目录（江江 data.php?f=api / zoo.ink 页面 / --seed）
      → 逐条抓取配置 JSON（校验、剥注释、相对路径绝对化）
      → 归一成 library.vod.sources / sites
      → 写本地报告；可选 PUT /api/library 合并回资源库

合并策略：只替换 note 以 AUTO: 开头的条目，保留人工在编辑器里维护的源与站点；
每条源 id 由配置 URL 的 md5 前 8 位派生，重复运行不会堆积。

用法：
    python scripts/collect_tvbox_sources.py --output data/tvbox_sources.json
    python scripts/collect_tvbox_sources.py --apply     # 同时同步到线上资源库
"""
from __future__ import annotations

import argparse
import base64
import concurrent.futures
import hashlib
import json
import os
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from cloud.schema import (  # noqa: E402
    MAX_LIBRARY_VOD_SITES,
    MAX_LIBRARY_VOD_SOURCES,
    MAX_VOD_SITES_PER_SOURCE,
    normalize_library,
    parse_spider_field,
    resolve_vod_asset,
)

JIANG_API_URL = "https://tv.xn--9swa.com/data.php?f=api"
ZOO_PAGE_URL = "https://zoo.ink/tvbox.html"
AUTO_MARK = "AUTO:"
USER_AGENT = "Mozilla/5.0 (compatible; SUTV-source-collector/1.0)"
MAX_CONFIG_BYTES = 2 * 1024 * 1024
MAX_SEEDS = 240
# 有效性检测：连续失败到这个次数才标 down，避免一次网络抖动就切掉整条线路。
HEALTH_FAIL_THRESHOLD = 2
# 每轮最多探测多少个站点接口：csp_ 站点要在终端靠 jar 反射，云端探不了。
DEFAULT_MAX_PROBE_SITES = 80
HEALTH_WORKERS = 8
# 采集 240 个目录接口若串行会把定时任务拖到几十分钟；并发抓取、串行落库。
COLLECT_WORKERS = 12
# 单个接口的失败说明写进源备注，编辑器列表里能直接看到为什么没站点。
FAIL_NOTE_MAX = 120
_KEEP_SOURCE_FIELDS = ("name", "mode", "jar", "health", "failCount",
                       "lastCheckAt", "lastOkAt", "defaultSiteId")
_KEEP_SITE_FIELDS = ("health", "failCount", "lastCheckAt")

_URL_RE = re.compile(r"^https?://[^\s]+$", re.IGNORECASE)
_HTTP_URL_RE = re.compile(r"https?://[^\s\"'<>]+", re.IGNORECASE)
_SITE_ID_RE = re.compile(r"^[A-Za-z0-9_:-]{1,96}$")
_MD5_RE = re.compile(r"^[0-9a-f]{32}$", re.IGNORECASE)

# 这些配置/站点里混有成人内容源（实测江江 18.json 大量 🔞 条目）。
# 采集器在做静态聚合，无法逐条鉴别版权，至少先把明显成人条目挡在门外。
_BLOCKED_SITE_RE = re.compile(
    r"🔞|成人|番号|淫|色情|写真|伦理|成人影片|\b(?:porn|hentai|xxx|jav)\b",
    re.IGNORECASE,
)
_BLOCKED_SOURCE_RE = re.compile(r"18\.json|成人|色情|\bporn\b", re.IGNORECASE)

# 从导航页里挑「像配置地址」的链接，跳过软件下载、文档、图片等噪声。
_CONFIG_HINT_RE = re.compile(
    r"(?:^|/)(?:api|tv|iptv|box|jk|json|index|m3u)[^/]*$|\.json(?:[?#]|$)|\.php(?:[?#]|$)",
    re.IGNORECASE,
)

Fetcher = Callable[[str], str]


def strip_json_comments(text: str) -> str:
    """剥掉整行 // 注释与尾部逗号；不碰 URL 里的 //。"""
    raw = text.lstrip("\ufeff")
    lines = [line for line in raw.splitlines() if not re.match(r"^\s*//", line)]
    return re.sub(r",\s*([}\]])", r"\1", "\n".join(lines))


def parse_config_text(text: str) -> dict | list | None:
    """配置正文 → JSON。先按原文，再按 base64 兜底；失败返回 None。"""
    for candidate in (text, _decode_base64(text), _decode_hex(text)):
        if not candidate:
            continue
        try:
            value = json.loads(strip_json_comments(candidate))
        except (ValueError, TypeError):
            continue
        if isinstance(value, (dict, list)):
            return value
    return None


def _decode_base64(text: str) -> str:
    compact = re.sub(r"\s+", "", text)
    if len(compact) < 64 or not re.fullmatch(r"[A-Za-z0-9+/=]+", compact):
        return ""
    try:
        return base64.b64decode(compact, validate=True).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return ""


def _decode_hex(text: str) -> str:
    """部分接口（如 kstore 的 bh2.json）返回整段十六进制文本。"""
    compact = re.sub(r"\s+", "", text)
    if len(compact) < 64 or len(compact) % 2 or not re.fullmatch(r"[0-9a-fA-F]+", compact):
        return ""
    try:
        return bytes.fromhex(compact).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return ""


def extract_configs(value: Any, base_url: str) -> list[dict]:
    """把任意形态的配置拍平成 [{name, url, jar, md5, sites, child_urls}]。

    与编辑器 collectTvboxConfigs 保持同一套语义：对象 / 顶层数组 / 配置数组，
    站点级 jar 按 url;md5;hash 拆，api/ext 与 ./libs/ 按配置地址解析。
    """
    out: list[dict] = []

    def normalize_site(raw: Any) -> dict | None:
        if not isinstance(raw, dict):
            return None
        api = resolve_vod_asset(raw.get("api", ""), base_url)
        if not api or not (api.startswith("http://") or api.startswith("https://")
                           or api.startswith("csp_")):
            return None
        key = str(raw.get("key", "")).strip()
        if not key or len(key) > 96:
            return None
        name = str(raw.get("name", "")).strip() or key
        if _BLOCKED_SITE_RE.search(name) or _BLOCKED_SITE_RE.search(key):
            return None
        ext = resolve_vod_asset(raw.get("ext", ""), base_url)
        site_jar, site_md5 = parse_spider_field(raw.get("jar", ""), base_url)
        return {
            "key": key,
            "name": name,
            "api": api,
            "ext": ext,
            "jar": site_jar,
            "jarMd5": site_md5,
            "type": _int_in_range(raw.get("type"), 0, 4),
            "searchable": _int_in_range(raw.get("searchable"), 0, 2),
            "quickSearch": _int_in_range(raw.get("quickSearch"), 0, 2),
        }

    def walk(node: Any) -> None:
        if isinstance(node, list):
            if any(isinstance(item, dict) and isinstance(item.get("api"), str)
                   for item in node):
                out.append({
                    "name": "", "url": base_url,
                    "jar": "", "md5": "", "sites": node, "child_urls": [],
                })
                return
            for item in node:
                walk(item)
            return
        if not isinstance(node, dict):
            return
        out.append({
            "name": str(node.get("name", "")).strip(),
            "url": base_url,
            "jar": parse_spider_field(node.get("spider", ""), base_url)[0],
            "md5": parse_spider_field(node.get("spider", ""), base_url)[1],
            "sites": node.get("sites") or [],
            "child_urls": [resolve_vod_asset(item.get("url", "") if isinstance(item, dict)
                                              else item, base_url)
                           for item in (node.get("urls") or [])],
        })

    walk(value)
    # 统一在这里做站点过滤，walk 只负责结构拍平。
    for cfg in out:
        cfg["sites"] = [site for site in (normalize_site(item) for item in cfg["sites"]) if site]
    return out


def _int_in_range(value: Any, low: int, high: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return low
    return max(low, min(high, number))


def discover_seeds(fetch: Fetcher, use_jiang: bool = True, use_zoo: bool = True,
                   extra: list[str] | None = None) -> tuple[list[tuple[str, str]], list[str]]:
    """从导航目录收集 (name, url)。网络失败只记 warning，不中断整轮采集。"""
    seeds: list[tuple[str, str]] = []
    errors: list[str] = []

    if use_jiang:
        try:
            data = json.loads(fetch(JIANG_API_URL))
            for section in ("single", "multi", "indexjs"):
                for item in (data.get(section) or []):
                    if isinstance(item, list) and len(item) >= 2:
                        name, url = str(item[0]), str(item[-1])
                    elif isinstance(item, dict):
                        name = str(item.get("name", ""))
                        url = str(item.get("url", ""))
                    else:
                        continue
                    if _URL_RE.match(url):
                        seeds.append((name, url))
        except Exception as exc:  # 导航站随时可能挂，不能因此终止采集
            errors.append(f"江江目录: {exc}")

    if use_zoo:
        try:
            html = fetch(ZOO_PAGE_URL)
            for url in _HTTP_URL_RE.findall(html):
                url = url.rstrip("\"'<>)")
                if _CONFIG_HINT_RE.search(urllib.parse.urlparse(url).path):
                    seeds.append(("", url))
        except Exception as exc:
            errors.append(f"zoo 目录: {exc}")

    for url in (extra or []):
        if _URL_RE.match(url):
            seeds.append(("", url))

    unique: dict[str, str] = {}
    for name, url in seeds:
        if url not in unique or (not unique[url] and name):
            unique[url] = name
    return [(name, url) for url, name in unique.items()][:MAX_SEEDS], errors


def _source_id(url: str) -> str:
    return "vs_" + hashlib.md5(url.encode("utf-8")).hexdigest()[:8]


def _site_id(source_id: str, key: str) -> str:
    safe = re.sub(r"[^A-Za-z0-9_-]", "_", key).strip("_")[:64] or "site"
    candidate = f"{source_id}:{safe}"
    return candidate if _SITE_ID_RE.match(candidate) else f"{source_id}:site"


def build_library(configs: list[dict], max_sources: int = MAX_LIBRARY_VOD_SOURCES,
                  max_sites: int = MAX_LIBRARY_VOD_SITES) -> dict:
    """接口清单 → 符合契约的 library.vod 片段。

    每个单仓接口都生成一条源：抓到站点的带站点，抓不到的（风控盾 / 返回图片 /
    超时 / 非法配置）也保留接口地址与名称，在 note 里写明原因。这样编辑器源
    列表能看到导航站里的全部接口，而不是只剩恰好解析成功的那几条。
    """
    sources: list[dict] = []
    sites: list[dict] = []
    seen_sources: set[str] = set()
    seen_sites: set[str] = set()
    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    for cfg in configs:
        url = cfg["url"]
        if not _URL_RE.match(url) or _BLOCKED_SOURCE_RE.search(cfg.get("name", "") + " " + url):
            continue
        source_id = _source_id(url)
        if source_id in seen_sources or len(sources) >= max_sources:
            continue
        seen_sources.add(source_id)
        # 失败原因进备注（以 AUTO: 开头，合并时仍按自动源管理）；
        # health 不预置 down——单次网络抖动不该让终端跳过，留给 --check 的两次阈值判定。
        failure = str(cfg.get("error") or "").strip()
        note = (f"{AUTO_MARK}抓取失败：{failure[:FAIL_NOTE_MAX]}（{now}）" if failure
                else f"{AUTO_MARK}自动采集 {now}")
        sources.append({
            "id": source_id,
            "name": (cfg.get("name") or urllib.parse.urlparse(url).hostname or "自动采集")[:64],
            "url": url,
            "jar": cfg.get("jar", ""),
            "spiderMd5": cfg.get("md5", ""),
            "spiderFlavor": "fongmi",
            "mode": "parsed",
            "siteCount": 0,
            "addedAt": now,
            "note": note,
        })
        for site in cfg.get("sites") or []:
            if len(sites) >= max_sites:
                break
            if sum(1 for item in sites if item["sourceId"] == source_id) >= MAX_VOD_SITES_PER_SOURCE:
                break
            site_id = _site_id(source_id, site["key"])
            if site_id in seen_sites:
                continue
            seen_sites.add(site_id)
            sites.append({
                "id": site_id,
                "sourceId": source_id,
                "key": site["key"],
                "name": site["name"],
                "api": site["api"],
                "ext": site.get("ext", ""),
                "jar": site.get("jar", ""),
                "jarMd5": site.get("jarMd5", ""),
                "type": site.get("type", 0),
                "searchable": site.get("searchable", 0),
                "quickSearch": site.get("quickSearch", 0),
                "note": AUTO_MARK,
            })
        sources[-1]["siteCount"] = sum(1 for item in sites if item["sourceId"] == source_id)

    return {"sources": sources, "sites": sites, "defaultSiteId": ""}


def merge_library(existing: dict, collected: dict) -> dict:
    """只替换自动采集条目，人工维护的源/站点原样保留。"""
    result = json.loads(json.dumps(existing))  # 深拷贝，不改动调用方
    result.setdefault("vod", {})
    old_sources = result["vod"].get("sources") or []
    old_sites = result["vod"].get("sites") or []

    auto_ids = {item["id"] for item in collected["sources"]}
    kept_sources = [item for item in old_sources
                    if not str(item.get("note", "")).startswith(AUTO_MARK)
                    and item.get("id") not in auto_ids]
    kept_sites = [item for item in old_sites
                  if not str(item.get("note", "")).startswith(AUTO_MARK)]
    valid_source_ids = {item.get("id") for item in kept_sources + collected["sources"]}
    kept_sites = [item for item in kept_sites if item.get("sourceId") in valid_source_ids]

    # 自动源由采集器重建，但编辑器里改过的名称/模式/jar/线路默认站点，以及
    # 定时检测写回的健康数据都要保住，否则每天采集一次就把这些状态清一次。
    old_auto_sources = {item.get("id"): item for item in old_sources
                        if str(item.get("note", "")).startswith(AUTO_MARK)}
    old_auto_sites = {item.get("id"): item for item in old_sites
                      if str(item.get("note", "")).startswith(AUTO_MARK)}
    for src in collected["sources"]:
        old = old_auto_sources.get(src.get("id")) or {}
        for field in _KEEP_SOURCE_FIELDS:
            if field in old and old[field] not in ("", None):
                src[field] = old[field]
    for site in collected["sites"]:
        old = old_auto_sites.get(site.get("id")) or {}
        for field in _KEEP_SITE_FIELDS:
            if field in old and old[field] not in ("", None):
                site[field] = old[field]

    result["vod"]["sources"] = (kept_sources + collected["sources"])[:MAX_LIBRARY_VOD_SOURCES]
    result["vod"]["sites"] = (kept_sites + collected["sites"])[:MAX_LIBRARY_VOD_SITES]
    if result["vod"].get("defaultSiteId") not in {item["id"] for item in result["vod"]["sites"]}:
        result["vod"]["defaultSiteId"] = ""
    return result


def fetchable_url(url: str) -> str:
    """IDN 域名与中文路径转成 urllib 能发出的 ASCII 形式。

    导航目录里大量接口直接写中文域名（`宝盒接口.top`、`box原.json`），
    交给 urlopen 会直接抛 UnicodeEncodeError，整条源被误判为失效。
    """
    parts = urllib.parse.urlsplit(url)
    host = parts.hostname or ""
    try:
        host = host.encode("idna").decode("ascii")
    except UnicodeError:
        pass
    if parts.port:
        host = f"{host}:{parts.port}"
    path = urllib.parse.quote(parts.path, safe="/%-._~!$&'()*+,;=:@")
    query = urllib.parse.quote(parts.query, safe="=&%-._~!$&'()*+,;:@/?")
    return urllib.parse.urlunsplit((parts.scheme, host, path, query, parts.fragment))


def default_fetch(timeout: float = 15.0, insecure: bool = False) -> Fetcher:
    # 仅供本地调试：开发机的 HTTPS 代理会用自签 CA 拦截公网请求。
    # CI / 线上定时任务保持默认校验，不给中间人留后门。
    context = ssl._create_unverified_context() if insecure else None

    def fetch(url: str) -> str:
        request = urllib.request.Request(fetchable_url(url), headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json,text/plain,*/*",
        })
        with urllib.request.urlopen(request, timeout=timeout, context=context) as response:
            raw = response.read(MAX_CONFIG_BYTES + 1)
            if len(raw) > MAX_CONFIG_BYTES:
                raise ValueError("配置超过 2 MB 上限")
            charset = response.headers.get_content_charset() or "utf-8"
            return raw.decode(charset, errors="replace")
    return fetch


def collect(fetch: Fetcher, use_jiang: bool = True, use_zoo: bool = True,
            extra: list[str] | None = None, max_configs: int = MAX_LIBRARY_VOD_SOURCES,
            workers: int = COLLECT_WORKERS) -> dict:
    """完整采集流程；fetch 可注入以便离线测试。

    每个单仓接口都占一条源记录：解析成功的展开站点，失败的保留地址 + 原因。
    """
    seeds, errors = discover_seeds(fetch, use_jiang, use_zoo, extra)
    # 同一 URL 只留一条（子配置会二次入队，这里按 URL 建槽位避免重复）。
    slots: dict[str, dict] = {}
    for name, url in seeds:
        slots.setdefault(url, {"name": name, "url": url, "sites": [], "error": "",
                               "tried": False})

    queue = list(seeds)
    depth = 0
    fetched = 0
    while queue and depth < 2 and fetched < max_configs:
        batch, queue = queue, []
        for name, url in batch:
            if _URL_RE.match(url):
                slots.setdefault(url, {"name": name, "url": url, "sites": [],
                                       "error": "", "tried": False})
        pending = [(name, url) for name, url in batch
                   if _URL_RE.match(url) and not slots[url]["sites"]
                   and not slots[url]["tried"]][:max_configs - fetched]
        for _, url in pending:
            slots[url]["tried"] = True
        fetched += len(pending)
        # 并发抓，结果再按 seeds 原序落库，保证报告稳定可比对。
        results: dict[str, tuple[list[dict], str, str, list[str]]] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            futures = {pool.submit(_fetch_configs, fetch, name, url): url
                       for name, url in pending}
            for future in concurrent.futures.as_completed(futures):
                url = futures[future]
                try:
                    results[url] = future.result()
                except Exception as exc:  # 线程里没兜住的情况也不能丢整轮
                    results[url] = ([], "", str(exc)[:FAIL_NOTE_MAX], [])

        for name, url in batch:
            if url not in results:
                continue
            found, used_name, error, children = results[url]
            slot = slots[url]
            if used_name and not slot["name"]:
                slot["name"] = used_name
            slot["sites"].extend(found)
            if error:
                slot["error"] = error
                errors.append(f"{url}: {error}")
            queue.extend((("", child) for child in children
                          if _URL_RE.match(child) and child not in slots))
        depth += 1

    configs = []
    for slot in slots.values():
        item = {k: v for k, v in slot.items() if k != "tried"}
        # 超过本轮抓取额度的接口仍保留为源，但要标明「未抓取」，不能伪装成
        # 抓取失败，也不能让人误以为它本来就没有站点。
        if not slot["tried"] and not slot["sites"] and not slot["error"]:
            item["error"] = "未在本轮抓取额度内，下次采集会补抓"
        configs.append(item)
    vod = build_library(configs)
    library, warnings = normalize_library({"vod": vod})
    ok_count = sum(1 for cfg in configs if cfg["sites"])
    return {
        "generatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "stats": {
            "seeds": len(seeds), "interfaces": len(configs), "ok": ok_count,
            "failed": len(configs) - ok_count,
            "sources": len(library["vod"]["sources"]), "sites": len(library["vod"]["sites"]),
        },
        "errors": errors[:80],
        "warnings": warnings[:80],
        "vod": library["vod"],
    }


def _fetch_configs(fetch: Fetcher, name: str, url: str
                   ) -> tuple[list[dict], str, str, list[str]]:
    """抓单个接口 → (站点, 配置名, 失败原因, 子配置地址)。线程内不外抛异常。"""
    try:
        value = parse_config_text(fetch(url))
        if value is None:
            return [], "", "不是合法 TVBox 配置（可能返回图片 / 风控页）", []
        found = extract_configs(value, url)
        sites: list[dict] = []
        children: list[str] = []
        cfg_name = ""
        for cfg in found:
            cfg_name = cfg_name or cfg.get("name") or ""
            sites.extend(cfg.get("sites") or [])
            children.extend(cfg.get("child_urls") or [])
        if not sites:
            return [], cfg_name, "配置里没有可用站点", children
        return sites, cfg_name or name, "", children
    except Exception as exc:
        return [], "", str(exc)[:FAIL_NOTE_MAX], []


def probe_source(url: str, fetch: Fetcher) -> tuple[bool, str]:
    """源级探测：配置能抓到、能解析、里面有站点，才算活着。"""
    try:
        value = parse_config_text(fetch(url))
        if value is None:
            return False, "不是合法 TVBox 配置"
        if not any(cfg.get("sites") for cfg in extract_configs(value, url)):
            return False, "配置里没有可用站点"
        return True, ""
    except Exception as exc:
        return False, str(exc)[:200]


def probe_site(api: str, fetch: Fetcher) -> tuple[bool, str]:
    """站点级轻量探测：只取第一页，不下载详情，更不去碰网盘解析。"""
    if not api.startswith(("http://", "https://")):
        # csp_ 站点要在终端用 spider jar 反射调用，云端没有宿主环境，不冒充检测结果。
        return None, ""
    target = api + ("&ac=list" if "?" in api else "?ac=list") if "ac=" not in api else api
    try:
        text = fetch(target).strip()
    except Exception as exc:
        return False, str(exc)[:200]
    if len(text) < 40:
        return False, "响应过短"
    lowered = text[:600].lower()
    if '"msg"' in lowered and '"code"' in lowered and '"list"' not in lowered:
        return False, "接口返回错误"
    return True, ""


def _apply_health(entry: dict, ok: bool, now: str, threshold: int,
                  has_ok_at: bool = False) -> None:
    entry["lastCheckAt"] = now
    if ok:
        entry["health"] = "ok"
        entry["failCount"] = 0
        if has_ok_at:
            entry["lastOkAt"] = now
    else:
        failures = int(entry.get("failCount") or 0) + 1
        entry["failCount"] = failures
        # 单次抖动不立刻判死，连续失败到阈值才让终端跳过它。
        if failures >= threshold:
            entry["health"] = "down"


def check_library_health(library: dict, fetch: Fetcher, *, max_sites: int = DEFAULT_MAX_PROBE_SITES,
                         workers: int = HEALTH_WORKERS, threshold: int = HEALTH_FAIL_THRESHOLD,
                         now: str | None = None) -> tuple[dict, dict]:
    """并发探测资源库里的源与站点，把健康状态写回库（不改入参）。

    返回 (更新后的库, 检测报告)。检测只标记、不删除：任何一条记录都还可能
    在下一轮恢复，删了就得靠人工重新采集。
    """
    result = json.loads(json.dumps(library))
    vod = result.setdefault("vod", {})
    sources = vod.get("sources") or []
    sites = vod.get("sites") or []
    now = now or datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    source_tasks = [(item.get("id", ""), item.get("url", "")) for item in sources
                    if item.get("url")]
    site_tasks = [(item.get("id", ""), item.get("api", "")) for item in sites[:max_sites]]

    failures: list[dict] = []
    counts = {"sourceOk": 0, "sourceDown": 0, "siteOk": 0, "siteDown": 0,
              "siteSkipped": len(sites) - len(site_tasks)}

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        source_futures = {pool.submit(probe_source, url, fetch): sid
                          for sid, url in source_tasks}
        site_futures = {pool.submit(probe_site, api, fetch): sid
                        for sid, api in site_tasks}
        for future in concurrent.futures.as_completed(source_futures):
            sid = source_futures[future]
            entry = next((item for item in sources if item.get("id") == sid), None)
            if entry is None:
                continue
            try:
                ok, error = future.result()
            except Exception as exc:
                ok, error = False, str(exc)[:200]
            _apply_health(entry, ok, now, threshold, has_ok_at=True)
            counts["sourceOk" if ok else "sourceDown"] += 1
            if not ok:
                failures.append({"kind": "source", "id": sid, "error": error})
        for future in concurrent.futures.as_completed(site_futures):
            sid = site_futures[future]
            entry = next((item for item in sites if item.get("id") == sid), None)
            if entry is None:
                continue
            try:
                ok, error = future.result()
            except Exception as exc:
                ok, error = False, str(exc)[:200]
            if ok is None:
                counts["siteSkipped"] += 1
                continue
            _apply_health(entry, ok, now, threshold)
            counts["siteOk" if ok else "siteDown"] += 1
            if not ok:
                failures.append({"kind": "site", "id": sid, "error": error})

    vod["sources"] = sources
    vod["sites"] = sites
    report = {
        "generatedAt": now,
        "stats": {"sources": len(source_tasks), "sites": len(site_tasks), **counts},
        "failures": failures[:80],
    }
    return result, report


def read_library(cloud_url: str, read_token: str, timeout: float = 30.0) -> dict:
    """读取当前资源库；手写站点清单也在这里，采集器要把它当种子。"""
    headers = {"Accept": "application/json"}
    if read_token:
        headers["Authorization"] = f"Bearer {read_token}"
    req = urllib.request.Request(cloud_url.rstrip("/") + "/api/library", headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def apply_to_cloud(report: dict, cloud_url: str, read_token: str,
                   write_token: str, timeout: float = 30.0, current: dict | None = None) -> dict:
    """合并 → 带 If-Match PUT，避免覆盖并发改动。current 可复用已读到的库。"""
    if current is None:
        current = read_library(cloud_url, read_token, timeout)
    return write_library(merge_library(current, report["vod"]), cloud_url,
                         write_token, current, timeout)


def write_library(library: dict, cloud_url: str, write_token: str,
                  current: dict, timeout: float = 30.0) -> dict:
    """带 If-Match 整库写回；采集合并与健康检测共用，避免并发覆盖。"""
    payload = dict(library)
    payload["expectedRevision"] = current.get("revision", 0)
    # PUT 单独用写令牌，不能沿用 GET 的只读令牌。
    write_headers = {"Authorization": f"Bearer {write_token}"} if write_token else {}
    req = urllib.request.Request(
        cloud_url.rstrip("/") + "/api/library",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="PUT",
        headers={
            "Content-Type": "application/json",
            "If-Match": str(current.get("revision", 0)),
            **write_headers,
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def main() -> int:
    parser = argparse.ArgumentParser(description="TVBox 源自动采集")
    parser.add_argument("--output", default="data/tvbox_sources.json")
    parser.add_argument("--seed", action="append", default=[], help="额外配置地址，可重复")
    parser.add_argument("--no-jiang", action="store_true")
    parser.add_argument("--no-zoo", action="store_true")
    parser.add_argument("--max-configs", type=int, default=MAX_LIBRARY_VOD_SOURCES,
                        help="本轮最多抓取多少个接口（默认覆盖资源库全部源）")
    parser.add_argument("--timeout", type=float, default=15.0)
    parser.add_argument("--insecure", action="store_true",
                        help="仅本地调试：跳过 TLS 校验（代理自签 CA 场景）；CI 不要用")
    parser.add_argument("--apply", action="store_true", help="采集后合并到线上资源库")
    parser.add_argument("--check", action="store_true",
                        help="只做有效性检测：探测资源库里的源与站点并写回健康状态")
    parser.add_argument("--max-probe-sites", type=int, default=DEFAULT_MAX_PROBE_SITES)
    parser.add_argument("--workers", type=int, default=HEALTH_WORKERS)
    parser.add_argument("--fail-threshold", type=int, default=HEALTH_FAIL_THRESHOLD,
                        help="连续失败达到该次数才标记为 down")
    parser.add_argument("--cloud-url", default=os.environ.get("CONFIG_URL", ""))
    parser.add_argument("--read-token", default=os.environ.get("CONFIG_READ_TOKEN", ""))
    parser.add_argument("--write-token", default=os.environ.get("CONFIG_WRITE_TOKEN", ""))
    args = parser.parse_args()

    # 手工收集的站点清单存在资源库里：既能让编辑器维护，也不会直接下发给终端。
    current: dict | None = None
    manual_seeds: list[str] = []
    if args.cloud_url and args.read_token:
        try:
            current = read_library(args.cloud_url, args.read_token, args.timeout)
            manual_seeds = [url for url in
                            (current.get("vod", {}).get("manualSeedUrls") or [])
                            if isinstance(url, str) and _URL_RE.match(url)]
        except Exception as exc:
            print(f"读取手工站点清单失败，本轮只用自动发现：{exc}", file=sys.stderr)

    fetch = default_fetch(args.timeout, args.insecure)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)

    if args.check:
        if current is None:
            if not args.cloud_url or not args.read_token:
                print("有效性检测需要 --cloud-url / --read-token 读取资源库", file=sys.stderr)
                return 2
            current = read_library(args.cloud_url, args.read_token, args.timeout)
        checked, health_report = check_library_health(
            current, fetch, max_sites=args.max_probe_sites,
            workers=args.workers, threshold=args.fail_threshold,
        )
        output.write_text(json.dumps(health_report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(health_report["stats"], ensure_ascii=False))
        print(f"检测报告已写入 {output}")
        if args.apply:
            if not args.cloud_url or not args.write_token:
                print("缺少 --cloud-url / --write-token，健康状态未写回", file=sys.stderr)
                return 2
            result = write_library(checked, args.cloud_url, args.write_token,
                                   current, args.timeout)
            print("健康状态已写回：" + json.dumps({"revision": result.get("revision")},
                                                ensure_ascii=False))
        return 0

    seeds = list(args.seed) + manual_seeds
    report = collect(fetch, not args.no_jiang, not args.no_zoo, seeds, args.max_configs)
    report["stats"]["manualSeeds"] = len(manual_seeds)
    print(json.dumps(report["stats"], ensure_ascii=False))

    output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"报告已写入 {output}")

    if args.apply:
        if not args.cloud_url or not args.write_token:
            print("缺少 --cloud-url / --write-token，跳过同步", file=sys.stderr)
            return 2
        result = apply_to_cloud(report, args.cloud_url, args.read_token,
                                args.write_token, args.timeout, current)
        print("资源库已更新：" + json.dumps({
            "revision": result.get("revision"), "affectedDevices": result.get("affectedDevices"),
        }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
