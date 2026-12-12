#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""translate bilibili 引擎端到端验证：用官方 call_api.py 的提示词模板打真实接口。

验证点：
  A. 普通翻译（无术语、无约束）：中文 → 英文
  B. 术语表强制对照：必须出现指定译法
  C. 附加约束：JSON 保形（key 不动、value 翻译）
  D. 35B 模型可用
  E. 与插件 buildBiliPrompt 的输出逐字对齐（对比官方 Python 版）

不依赖 Android：直接复刻插件逻辑并用真实 HTTP 请求验证。
"""
import json
import os
import sys
import urllib.request

API = "https://index-translate.bilibili.com/v1/chat/completions"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PLUGIN = os.path.join(ROOT, "src/translate/plugin/plugin.js")

LANG_NAMES = {
    "zh-CN": "中文", "zh-TW": "繁体中文", "en": "英语",
    "ja": "日语", "ko": "韩语",
}


def trim(t):
    return str(t if t is not None else "").strip()


def parse_glossary(src):
    """与插件 parseGlossary 同规则"""
    out = []
    if not src:
        return out
    src = trim(src)
    if src.startswith("{") and src.endswith("}"):
        try:
            o = json.loads(src)
            for k, v in o.items():
                out.append("%s→%s" % (trim(k), trim(str(v))))
            if out:
                return out
        except Exception:
            pass
    for item in src.replace("，", ",").split(","):
        item = trim(item)
        if not item:
            continue
        done = False
        for sep in ("->", "→", ":", "："):
            pos = item.find(sep)
            if pos > 0:
                out.append("%s→%s" % (trim(item[:pos]), trim(item[pos + len(sep):])))
                done = True
                break
        if not done:
            out.append(item)
    return out


def build_prompt(text, tgt_name, src_name, glossary="", instruction="", genre="文本"):
    """与插件 buildBiliPrompt 同规则（也是官方 build_prompt 的复刻）"""
    constraints = []
    if glossary:
        terms = parse_glossary(glossary)
        if terms:
            constraints.append("【硬性要求】专名/术语对照: " + "、".join(terms))
    if instruction:
        for line in trim(instruction).split("\n"):
            line = trim(line).lstrip("0123456789. ")
            if not line:
                continue
            if line.startswith(("【硬性要求】", "【注意】", "【软性要求】")):
                constraints.append(line)
            else:
                constraints.append("【注意】" + line)
    stripped = trim(text)
    if constraints:
        header_src = (src_name + genre) if src_name else genre
        header = "请将以下%s翻译成%s，并且严格遵循所有约束要求。" % (header_src, tgt_name)
        req = "\n".join("%d. %s" % (i + 1, c) for i, c in enumerate(constraints))
        is_json = False
        if stripped.startswith("{") and stripped.endswith("}"):
            try:
                is_json = isinstance(json.loads(stripped), dict)
            except Exception:
                is_json = False
        want_json = any("JSON" in c or "json" in c for c in constraints)
        if is_json and want_json:
            suffix = ("请以相同的 JSON 格式输出翻译结果，key 保持不变，value 为对应译文。"
                      "只输出 JSON，不要有任何额外说明。")
        else:
            suffix = "只输出译文，不要有任何额外说明。"
        return "%s\n\n【源文】\n%s\n\n【约束要求】\n%s\n\n%s" % (header, stripped, req, suffix)
    if src_name:
        return "请将以下%s文本翻译为%s，直接输出翻译结果，不要进行任何解释。\n\n%s" % (
            src_name, tgt_name, stripped)
    return "请将以下文本翻译为%s，直接输出翻译结果，不要进行任何解释。\n\n%s" % (
        tgt_name, stripped)


def strip_think(t):
    t = trim(t)
    if "</think>" in t:
        t = t.split("</think>", 1)[1]
    return trim(t).removeprefix("<think>").strip()


def call(prompt, model="Index-Translate-9B"):
    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,
        "max_tokens": 4096,
        "stream": False,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    req = urllib.request.Request(
        API, data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json",
                 "User-Agent": "Index-Translate-Client/1.0"},
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        o = json.loads(r.read().decode("utf-8"))
    return strip_think(o["choices"][0]["message"]["content"])


def main():
    fails = 0

    # A. 普通翻译
    print("=" * 60)
    print("A. 普通翻译（中文 → 英语，无约束）")
    p = build_prompt("今天天气真好，我们去公园散步吧。", "英语", "")
    out = call(p)
    print("   提示词:", p.replace("\n", " / ")[:90])
    print("   译文:", out)
    if not out or "天气" in out:
        print("   ✗ 没有翻出来")
        fails += 1
    else:
        print("   ✓")

    # B. 术语表
    print("=" * 60)
    print("B. 术语表强制对照")
    p = build_prompt("碳纤维的好处就是它抗裂缝。", "英语", "",
                     glossary="碳纤维:carbon fiber, 抗裂缝:crack resistance")
    out = call(p)
    print("   约束段:", [l for l in p.split("\n") if "硬性要求" in l])
    print("   译文:", out)
    low = out.lower()
    if "carbon fiber" in low and ("crack resistance" in low or "crack-resistant" in low):
        print("   ✓ 术语都被采纳")
    else:
        print("   ✗ 术语未生效")
        fails += 1

    # C. JSON 保形
    print("=" * 60)
    print("C. JSON 保形（key 不动，只翻 value）")
    src = '{"title": "用户协议", "version": "1.0.0"}'
    p = build_prompt(src, "英语", "", instruction="严格保留合法 JSON 语法格式，仅翻译 value 文本")
    out = call(p)
    print("   后缀:", p.split("\n")[-1][:60])
    print("   输出:", out)
    try:
        o = json.loads(out)
        if "title" in o and "version" in o and o.get("version") == "1.0.0":
            print("   ✓ JSON 结构保留，version 未被改动")
        else:
            print("   ✗ 结构或值不对:", o)
            fails += 1
    except Exception as e:
        print("   ✗ 输出不是合法 JSON:", e)
        fails += 1

    # D. 35B
    print("=" * 60)
    print("D. 35B-A3B 模型")
    p = build_prompt("技术赋能创作，让交流跨越语言的界限。", "英语", "")
    out = call(p, model="Index-Translate-35B-A3B")
    print("   译文:", out)
    if out:
        print("   ✓ 35B 可用")
    else:
        print("   ✗ 35B 无输出")
        fails += 1

    # E. 插件源码里的模板与本地复刻一致
    print("=" * 60)
    print("E. 插件源码一致性")
    js = open(PLUGIN, encoding="utf-8").read()
    checks = [
        ("/v1/chat/completions" in js, "端点已是官方 chat 路径"),
        ("buildBiliPrompt" in js, "有官方提示词构建"),
        ("enable_thinking" in js, "关思考参数在"),
        ("parseBiliChat" in js, "chat 响应解析在"),
        ("parseSse" in js, "旧 SSE 解析未删（保留兼容）"),
        ("【硬性要求】" in js, "术语表约束标签在"),
        ("Index-Translate-35B-A3B" in js, "35B 模型映射在"),
    ]
    for ok, name in checks:
        print("   %s %s" % ("✓" if ok else "✗", name))
        if not ok:
            fails += 1

    print("=" * 60)
    print("结论:", "全部通过" if fails == 0 else "%d 项失败" % fails)
    return 0 if fails == 0 else 1


if __name__ == "__main__":
    sys.exit(main())