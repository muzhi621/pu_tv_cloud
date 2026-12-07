"""TVBox 源自动采集器测试：全程注入 fetch，不访问网络。"""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_REPO_ROOT / "scripts"))

from collect_tvbox_sources import (  # noqa: E402
    AUTO_MARK,
    JIANG_API_URL,
    ZOO_PAGE_URL,
    build_library,
    check_library_health,
    collect,
    discover_seeds,
    extract_configs,
    fetchable_url,
    merge_library,
    normalize_library,
    parse_config_text,
    strip_json_comments,
)

BASE = "https://cdn.example.com/box/m.json"


class CollectorTests(unittest.TestCase):
    def test_strip_comments_keeps_url_slashes(self):
        text = '// 整行注释\n{"url": "https://a.example.com//x", "n": 1,}'
        parsed = json.loads(strip_json_comments(text))
        self.assertEqual(parsed["url"], "https://a.example.com//x")
        self.assertEqual(parsed["n"], 1)

    def test_fetchable_url_encodes_idn_and_chinese_path(self):
        self.assertEqual(fetchable_url("http://宝盒接口.top/x"), "http://xn--6orr3pi6g9uu.top/x")
        self.assertEqual(fetchable_url("https://h.example.com/box原.json"),
                         "https://h.example.com/box%E5%8E%9F.json")
        self.assertEqual(fetchable_url(BASE), BASE)

    def test_hex_encoded_config_is_parsed(self):
        raw = '{"sites":[{"key":"ok","api":"https://api.example.com/vod"}]}'
        value = parse_config_text(raw.encode("utf-8").hex())
        self.assertIsNotNone(value)
        self.assertEqual(value["sites"][0]["key"], "ok")

    def test_extract_configs_resolves_assets_and_filters_adult(self):
        text = '''// 互联网收集
{
  "spider": "./fty.jar;md5;3d161697458ecbcd2651a749db761ba1",
  "sites": [
    {"key":"ok","name":"常规源","type":1,"api":"./libs/ok.json","ext":"./libs/e.json",
     "jar":"./site.jar;md5;a392ca741d7598a3c2fb96a860ddd38a"},
    {"key":"adult","name":"🔞番号","api":"https://bad.example.com/api.php"},
    {"key":"csp_x","name":"jar源","api":"csp_Xbpq"}
  ]
}'''
        value = parse_config_text(text)
        self.assertIsNotNone(value)
        configs = extract_configs(value, BASE)
        self.assertEqual(len(configs), 1)
        cfg = configs[0]
        self.assertEqual(cfg["jar"], "https://cdn.example.com/box/fty.jar")
        self.assertEqual(cfg["md5"], "3d161697458ecbcd2651a749db761ba1")
        self.assertEqual([site["key"] for site in cfg["sites"]], ["ok", "csp_x"])
        self.assertEqual(cfg["sites"][0]["api"], "https://cdn.example.com/box/libs/ok.json")
        self.assertEqual(cfg["sites"][0]["ext"], "https://cdn.example.com/box/libs/e.json")
        self.assertEqual(cfg["sites"][0]["jarMd5"], "a392ca741d7598a3c2fb96a860ddd38a")
        self.assertEqual(cfg["sites"][1]["api"], "csp_Xbpq")

    def test_discover_seeds_from_jiang_and_zoo(self):
        jiang = json.dumps({
            "single": [["王二小", "https://9280.kstore.space/newwex.json"], ["坏地址", "not-a-url"]],
            "embyfree": [["忽略", "https://emby.example.com/"]],
        })
        zoo = '<a href="https://zoo.example.com/tv/abc.json">接口</a><a href="/download.apk">软件</a>'

        def fetch(url):
            if url == JIANG_API_URL:
                return jiang
            if url == ZOO_PAGE_URL:
                return zoo
            raise AssertionError(url)

        seeds, errors = discover_seeds(fetch, extra=["https://seed.example.com/api.json"])
        self.assertEqual(errors, [])
        urls = [url for _, url in seeds]
        self.assertIn("https://9280.kstore.space/newwex.json", urls)
        self.assertIn("https://zoo.example.com/tv/abc.json", urls)
        self.assertIn("https://seed.example.com/api.json", urls)
        self.assertNotIn("https://emby.example.com/", urls)

    def test_build_library_is_deterministic_and_marked(self):
        cfg = {
            "name": "测试源", "url": BASE, "jar": "https://cdn.example.com/box/fty.jar",
            "md5": "3d161697458ecbcd2651a749db761ba1",
            "sites": [{"key": "ok", "name": "常规源", "api": "https://api.example.com/vod",
                       "ext": "", "jar": "", "jarMd5": "", "type": 1,
                       "searchable": 1, "quickSearch": 0}],
        }
        first = build_library([cfg])
        second = build_library([cfg])
        self.assertEqual(first["sources"][0]["id"], second["sources"][0]["id"])
        self.assertTrue(first["sources"][0]["id"].startswith("vs_"))
        self.assertTrue(first["sources"][0]["note"].startswith(AUTO_MARK))
        self.assertEqual(first["sources"][0]["spiderMd5"], cfg["md5"])
        self.assertEqual(first["sources"][0]["siteCount"], 1)
        self.assertEqual(first["sites"][0]["id"], first["sources"][0]["id"] + ":ok")

    def test_merge_preserves_manual_entries(self):
        manual = {"id": "vs_12345678", "name": "人工源", "note": "手动添加"}
        auto = {"id": "vs_abcdef01", "name": "旧自动源", "note": AUTO_MARK + "旧"}
        collected = {"sources": [{"id": "vs_abcdef01", "name": "新自动源", "note": AUTO_MARK}],
                     "sites": [], "defaultSiteId": ""}
        existing = {
            "vod": {
                "sources": [manual, auto],
                "sites": [
                    {"id": "vs_12345678:manual", "sourceId": "vs_12345678", "note": "手动"},
                    {"id": "vs_abcdef01:old", "sourceId": "vs_abcdef01", "note": AUTO_MARK},
                ],
                "defaultSiteId": "vs_abcdef01:old",
            }
        }
        merged = merge_library(existing, collected)
        names = [item["name"] for item in merged["vod"]["sources"]]
        self.assertEqual(names, ["人工源", "旧自动源"])
        self.assertEqual([item["id"] for item in merged["vod"]["sites"]], ["vs_12345678:manual"])
        self.assertEqual(merged["vod"]["defaultSiteId"], "")
        self.assertEqual(existing["vod"]["sources"][1]["name"], "旧自动源")

    def test_collect_end_to_end(self):
        config = json.dumps({
            "name": "单仓源",
            "spider": "./fty.jar;md5;3d161697458ecbcd2651a749db761ba1",
            "sites": [{"key": "ok", "name": "常规源", "api": "https://api.example.com/vod"}],
        })
        jiang = json.dumps({"single": [["单仓源", BASE]], "multi": [], "indexjs": []})

        def fetch(url):
            return jiang if url == JIANG_API_URL else config

        report = collect(fetch, use_zoo=False)
        self.assertEqual(report["errors"], [])
        self.assertEqual(report["stats"]["sources"], 1)
        self.assertEqual(report["stats"]["sites"], 1)
        self.assertEqual(report["vod"]["sources"][0]["url"], BASE)
        self.assertEqual(report["vod"]["sites"][0]["api"], "https://api.example.com/vod")

    def test_failed_interface_still_becomes_a_source_with_reason(self):
        """抓不到的单仓接口（风控盾 / 图片）也要进源列表，并写明原因。"""
        urls = [
            "https://a.example.com/tv.json",
            "https://b.example.com/tv.json",
        ]
        jiang = json.dumps({"single": [[name, url] for name, url in
                                       [("动漫城", urls[0]), ("饭太硬", urls[1])]],
                            "multi": [], "indexjs": []})
        good = json.dumps({"sites": [
            {"key": "a", "name": "A", "api": "https://api.example.com/vod"}]})

        def fetch(url):
            if url == JIANG_API_URL:
                return jiang
            if url == urls[0]:
                return good
            raise OSError("返回了图片，抓不到条数")

        report = collect(fetch, use_zoo=False, workers=2)
        sources = report["vod"]["sources"]
        self.assertEqual(report["stats"]["interfaces"], 2)
        self.assertEqual(report["stats"]["ok"], 1)
        self.assertEqual(report["stats"]["failed"], 1)
        self.assertEqual(len(sources), 2)
        by_url = {src["url"]: src for src in sources}
        self.assertEqual(by_url[urls[0]]["siteCount"], 1)
        self.assertTrue(by_url[urls[1]]["note"].startswith(AUTO_MARK + "抓取失败"))
        self.assertIn("抓不到条数", by_url[urls[1]]["note"])
        self.assertEqual(by_url[urls[1]]["siteCount"], 0)
        # 单次失败不预设 down，留给 --check 的两次阈值判定。
        self.assertEqual(by_url[urls[1]]["health"], "unchecked")

    def test_library_source_cap_is_independent_of_delivery_cap(self):
        """资源库能装下的源数量远大于下发层的 20 条上限。"""
        configs = [{"name": f"源{i}", "url": f"https://box{i}.example.com/tv.json",
                    "sites": [], "error": "抓不到条数"} for i in range(30)]
        lib = build_library(configs)
        self.assertEqual(len(lib["sources"]), 30)
        normalized, warnings = normalize_library({"vod": lib})
        self.assertEqual(len(normalized["vod"]["sources"]), 30)
        self.assertFalse(any("library.vod.sources" in w for w in warnings))


class HealthCheckTests(unittest.TestCase):
    def _library(self) -> dict:
        return {"vod": {
            "sources": [{"id": "vs_abc12345", "url": BASE, "health": "unchecked",
                         "failCount": 0}],
            "sites": [
                {"id": "vs_abc12345:http", "sourceId": "vs_abc12345",
                 "api": "https://api.example.com/vod", "health": "unchecked", "failCount": 0},
                {"id": "vs_abc12345:csp", "sourceId": "vs_abc12345",
                 "api": "csp_Abc", "health": "unchecked", "failCount": 0},
            ],
        }}

    def test_failure_threshold_and_recovery(self):
        def broken(_url):
            raise OSError("boom")

        library = self._library()
        for expected in (1, 2):
            library, report = check_library_health(library, broken, max_sites=10,
                                                   now="2026-12-07T00:00:00Z")
            self.assertEqual(library["vod"]["sources"][0]["failCount"], expected)
            self.assertEqual(library["vod"]["sources"][0]["health"],
                             "down" if expected == 2 else "unchecked")
        self.assertEqual(report["stats"]["siteSkipped"], 1)  # csp_ 不冒充检测
        self.assertEqual(library["vod"]["sites"][1]["health"], "unchecked")

        config = json.dumps({"sites": [
            {"key": "a", "name": "A", "api": "https://api.example.com/vod"}]})
        library, _ = check_library_health(
            library, lambda url: config if url == BASE
            else '{"list": [' + ",".join('"item%d"' % i for i in range(12)) + "]}",
            max_sites=10, now="2026-12-07T01:00:00Z")
        self.assertEqual(library["vod"]["sources"][0]["health"], "ok")
        self.assertEqual(library["vod"]["sources"][0]["failCount"], 0)
        self.assertEqual(library["vod"]["sources"][0]["lastOkAt"], "2026-12-07T01:00:00Z")
        self.assertEqual(library["vod"]["sites"][0]["health"], "ok")

    def test_merge_keeps_manual_edits_and_health(self):
        old = {"vod": {
            "sources": [{"id": "vs_abc12345", "name": "我改过的名字", "mode": "url",
                         "jar": "https://example.com/own.jar", "defaultSiteId": "vs_abc12345:a",
                         "health": "down", "failCount": 2, "lastCheckAt": "2026-12-07T00:00:00Z",
                         "lastOkAt": "2026-12-06T00:00:00Z", "note": AUTO_MARK + "旧"}],
            "sites": [{"id": "vs_abc12345:a", "sourceId": "vs_abc12345", "key": "a",
                       "note": AUTO_MARK, "health": "ok", "failCount": 0,
                       "lastCheckAt": "2026-12-06T00:00:00Z"}],
        }}
        collected = {"sources": [{"id": "vs_abc12345", "name": "自动名", "mode": "parsed",
                                  "jar": "", "note": AUTO_MARK + "新"}],
                     "sites": [{"id": "vs_abc12345:a", "sourceId": "vs_abc12345",
                                "note": AUTO_MARK}]}
        merged = merge_library(old, collected)
        src = merged["vod"]["sources"][0]
        self.assertEqual(src["name"], "我改过的名字")
        self.assertEqual(src["mode"], "url")
        self.assertEqual(src["jar"], "https://example.com/own.jar")
        self.assertEqual(src["health"], "down")
        self.assertEqual(src["lastOkAt"], "2026-12-06T00:00:00Z")
        self.assertEqual(merged["vod"]["sites"][0]["health"], "ok")


if __name__ == "__main__":
    unittest.main()
