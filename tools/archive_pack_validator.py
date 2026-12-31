#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""主题包（.meng）格式校验器。
用法：python3 tools/archive_pack_validator.py meng/110-meng_px_smile.meng meng/111-meng_dream.meng meng/112-meng_xingnai.meng [...]
检查项对应 docs/主题包格式.md：
  1. pack.json 存在且 type == "theme"
  2. 主 JSON 引用的 atlas / manifest / speech / growth / backgrounds[*].file 都在 zip 里
  3. 帧表 imagePath 也在 zip 里
  4. 台词表：四人格 × 24 池、每池 ≥ 4 句、每人格 ≥ 30 句、全表无重复
  5. 每个 actions[*].anim 在 animations 里存在
  6. actions[*].anim 的衣服前缀属于 24 池之一（可选）
退出码 0 = 全过，1 = 有错。
"""
import json
import sys
import zipfile

P4 = ["standard", "sharp", "gentle", "community"]
MIN_PER_POOL = 4
MIN_PER_PERS = 30
POOLS = [
    "idle.idle", "idle.return",
    "interaction.tap", "interaction.head", "interaction.food",
    "state.tired", "state.annoyed", "state.restless", "state.cheerful",
    "state.affectionate", "state.steady", "state.sad",
    "relationship.new", "relationship.familiar", "relationship.close",
    "routine.first_today", "routine.repeated_poke", "routine.repeated_feed", "routine.long_focus",
    "daily.lines",
    "outfit.switch", "outfit.unlock",
    "bg.switch", "bg.unlock",
]


def check(path):
    errs, warns = [], []
    try:
        z = zipfile.ZipFile(path)
    except Exception as e:
        return ["打不开：%s" % e], []
    names = z.namelist()

    if "pack.json" not in names:
        errs.append("缺 pack.json")
        return errs, warns
    pack = json.loads(z.read("pack.json"))
    if pack.get("type") != "theme":
        errs.append("pack.json type 不是 theme：%r" % pack.get("type"))

    jsons = [n for n in names if n.endswith(".json") and n != "pack.json" and n not in
             ("px_dialog.json", "px_growth.json", "px_smile_dialog.json", "px_smile_growth.json")]
    # 主 JSON = 顶层带 enhance 或 info 的那个
    main = None
    for n in jsons:
        d = json.loads(z.read(n))
        if isinstance(d, dict) and ("enhance" in d or "info" in d):
            main = (n, d)
            break
    if not main:
        errs.append("找不到主 JSON（带 enhance / info）")
        return errs, warns
    mname, man = main
    # 视频背景：主题 json 的 backgroundVideo 必须是 zip 里真有的文件（写错名 = 装上没视频）
    bv = (man.get("backgroundVideo") or "").strip()
    if bv:
        if bv not in names:
            errs.append("backgroundVideo 指向的文件不在 zip：%s" % bv)
        elif not bv.lower().endswith((".mp4", ".webm", ".mkv")):
            warns.append("backgroundVideo 后缀不像视频：%s" % bv)
    it = (man.get("enhance") or {}).get("interact")
    if not it:
        warns.append("没有 enhance.interact（不是互动包，跳过后续检查）")
        return errs, warns

    # 2. 引用文件
    for k in ("atlas", "manifest", "speech", "growth"):
        v = it.get(k)
        if v and v not in names:
            errs.append("%s 指向的文件不在 zip：%s" % (k, v))
    for b in it.get("backgrounds") or []:
        f = b.get("file")
        if f and f not in names:
            errs.append("backgrounds 指向的文件不在 zip：%s" % f)
        if not b.get("name"):
            warns.append("backgrounds 有条目缺 name：%s" % f)

    # 3/5. 帧表
    frames = None
    if it.get("manifest") in names:
        frames = json.loads(z.read(it["manifest"]))
        ip = frames.get("imagePath")
        if ip and ip not in names:
            errs.append("帧表 imagePath 不在 zip：%s" % ip)
        anims = frames.get("animations") or {}
        for ak, av in (frames.get("actions") or {}).items():
            if av.get("anim") not in anims:
                errs.append("action %s 的 anim %s 不在 animations" % (ak, av.get("anim")))

    # 4. 台词表
    if it.get("speech") in names:
        dlg = json.loads(z.read(it["speech"]))
        flat = {}
        for sc, keys in dlg.items():
            for key, byp in keys.items():
                flat["%s.%s" % (sc, key)] = byp
        got = set(flat)
        for p in POOLS:
            if p not in got:
                errs.append("台词池缺：%s" % p)
        for p in sorted(got - set(POOLS)):
            warns.append("台词池多（不在 24 池表内）：%s" % p)
        per = {k: 0 for k in P4}
        seen = {}
        for pname, byp in flat.items():
            for pers in P4:
                arr = byp.get(pers) or []
                per[pers] += len(arr)
                if len(arr) < MIN_PER_POOL:
                    errs.append("%s/%s 只有 %d 句（需 ≥ %d）" % (pname, pers, len(arr), MIN_PER_POOL))
            for pers, arr in byp.items():
                if pers not in P4:
                    warns.append("%s 有多余人格 %s" % (pname, pers))
                for s in arr:
                    if s in seen:
                        errs.append("台词重复：「%s」（%s / %s）" % (s, seen[s], pname))
                    seen[s] = pname
        for pers, n in per.items():
            if n < MIN_PER_PERS:
                errs.append("人格 %s 总句数 %d < %d" % (pers, n, MIN_PER_PERS))
        pl = it.get("personalities") or []
        if set(pl) != set(P4):
            warns.append("personalities 不是四人：%s" % pl)

    return errs, warns


def main():
    paths = sys.argv[1:]
    if not paths:
        print("用法: python3 tools/archive_pack_validator.py <a.meng> [...]")
        return 2
    bad = 0
    for p in paths:
        errs, warns = check(p)
        print("==", p, "→", "✅ 通过" if not errs else "❌ %d 个错" % len(errs))
        for e in errs:
            print("   ✗", e)
        for w in warns:
            print("   ⚠", w)
        bad |= bool(errs)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
