#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""动态选项链路验证（等价复刻宿主 PluginOptionFetcher 的 substitute + parse）。

不起 Android，但走真实 HTTP、真实 manifest 声明、真实服务响应，验证：
  1. {占位} 替换（url 引用 mttsUrl/mttsEngine，header 引用 mttsToken）
  2. 空值 header 不发送（没填 token 就不带空鉴权头）
  3. 解析：list/valueField/labelField/去重/显示文字
"""
import json
import os
import re
import sys
import urllib.request
import urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# tts-voice 已转正为宿主原生插件（源码归档在 archive/，不再进 dist/src）。
# 这份脚本验证的是「动态选项链路」的协议本身，所以对着 archive 里那份 manifest 跑。
MANIFEST = os.path.join(ROOT, "archive/tts-voice/plugin/manifest.json")

TOKEN = "55721e3e60ec00e540d3b5dc733ce177eb6c624bcfb01835bd623c1303ffed34"


def substitute(tpl, resolve):
    """与 Kotlin 版同规则：只替换像设置键的 {xxx}，其余原样。"""
    if "{" not in tpl:
        return tpl
    out = []
    i = 0
    while i < len(tpl):
        c = tpl[i]
        if c == "{":
            close = tpl.find("}", i + 1)
            if close > i + 1:
                key = tpl[i + 1:close]
                if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
                    out.append(resolve(key))
                    i = close + 1
                    continue
        out.append(c)
        i += 1
    return "".join(out)


def parse(body, src):
    try:
        root = json.loads(body)
    except Exception:
        root = None
    if not src.get("list"):
        arr = root if isinstance(root, list) else None
    else:
        arr = root.get(src["list"]) if isinstance(root, dict) else None
    if arr is None:
        return None
    out = []
    for item in arr:
        if isinstance(item, str):
            out.append((item, item))
            continue
        if not isinstance(item, dict):
            continue
        vf = src.get("valueField") or ""
        value = str(item.get(vf, "")) if vf else json.dumps(item, ensure_ascii=False)
        if not value:
            continue
        label = ""
        for f in ("labelField", "labelFallbackField"):
            fld = src.get(f) or ""
            if fld and item.get(fld):
                label = str(item[fld])
                break
        if not label:
            label = value
        out.append((value, label if label == value else "%s（%s）" % (label, value)))
    seen, uniq = set(), []
    for v, l in out:
        if v in seen:
            continue
        seen.add(v)
        uniq.append((v, l))
    return uniq or None


def fetch(src, resolve):
    url = substitute(src["url"], resolve)
    headers = {"Accept": "application/json"}
    for k, v in (src.get("headers") or {}).items():
        hv = substitute(v, resolve)
        if hv:
            headers[k] = hv
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=src.get("timeoutMs", 10000) / 1000.0) as r:
            body = r.read(100 * 1024 + 1).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return None, "HTTP %d %s" % (e.code, e.read(200).decode("utf-8", "replace").strip())
    except Exception as e:
        return None, str(e)
    return parse(body, src), None


def main():
    m = json.load(open(MANIFEST, encoding="utf-8"))
    settings = {s["key"]: s for s in m["settings"]}
    store = {
        "ttsEngine": "mtts",
        "mttsUrl": "http://127.0.0.1:8000",
        "mttsEngine": "gtts",
        "mttsVoice": "",
        "mttsToken": TOKEN,
    }

    def resolve(k):
        return store.get(k, settings.get(k, {}).get("defaultValue", ""))

    fails = 0
    for key in ("mttsEngine", "mttsVoice"):
        st = settings[key]
        src = st["optionsFrom"]
        print("=" * 58)
        print("设置项 %s（%s）" % (key, st["label"]))
        print("  URL 模板:", src["url"])
        print("  实际 URL:", substitute(src["url"], resolve))
        opts, err = fetch(src, resolve)
        if err:
            print("  ✗ 拉取失败:", err)
            fails += 1
            continue
        if not opts:
            print("  ✗ 列表为空")
            fails += 1
            continue
        print("  ✓ 拉到 %d 项" % len(opts))
        for v, l in opts[:8]:
            print("      %-12s | %s" % (v, l))
        if len(opts) > 8:
            print("      …共 %d 项" % len(opts))

    print("=" * 58)
    print("空 token 场景（已验证服务开了鉴权）：")
    store2 = dict(store, mttsToken="")

    def resolve2(k):
        return store2.get(k, settings.get(k, {}).get("defaultValue", ""))

    src = settings["mttsEngine"]["optionsFrom"]
    hdr = [substitute(v, resolve2) for v in (src.get("headers") or {}).values()]
    print("  header 替换后 =", hdr)
    print("  空值不发送 =", all(x == "" for x in hdr))
    opts, err = fetch(src, resolve2)
    if opts:
        print("  ✓ %d 项" % len(opts))
    else:
        print("  ✗", err)
        if "401" in (err or ""):
            print("  ✓ 401 被识别为鉴权失败，宿主会给出「手动填写/重试」两个出口")

    # 兜底场景：地址打不通时不能崩，只能给原因
    print("=" * 58)
    print("服务不可达场景：")
    dead = {"url": "http://127.0.0.1:59999/api/v1/engines", "timeoutMs": 3000,
            "list": "engines", "valueField": "code", "labelField": "name"}
    opts, err = fetch(dead, lambda k: "")
    print("  ", "✗ 列表为空" if opts else "✗ %s（宿主弹手填/重试）" % err)
    ok = err is not None

    print("=" * 58)
    print("结论:", "全部通过" if (fails == 0 and ok) else "有失败项")
    return 0 if (fails == 0 and ok) else 1


if __name__ == "__main__":
    sys.exit(main())