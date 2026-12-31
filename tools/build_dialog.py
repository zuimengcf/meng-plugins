#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""台词表构建器：把 tools/dialog_src/<char>.json 的覆盖层合并进三个角色的台词表。
覆盖格式：{ "scene.key": { "standard": [...], "sharp": [...], "gentle": [...], "community": [...] } }
  dream → meng/111-meng_dream.meng 里的 dream_dialog.json
  xn    → meng/112-meng_xingnai.meng 里的 xingnai_dialog.json
  px    → assets/live/px_dialog.json + assets/live/px_dialog.js
合并后回写 .meng（其余条目原样保留），并把 manifest 的 personalities 补成四人格。
"""
import json, os, zipfile, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, ".."))
SRC = os.path.join(HERE, "dialog_src")
P4 = ["standard", "sharp", "gentle", "community"]

PACKS = {
    "dream": ("meng/111-meng_dream.meng", "MengDream.json", "dream_dialog.json"),
    "xn": ("meng/112-meng_xingnai.meng", "MengXingnai.json", "xingnai_dialog.json"),
}


def overlay(d, ov):
    for k, v in ov.items():
        sc, key = k.split(".", 1)
        d.setdefault(sc, {}).setdefault(key, {})
        for p, arr in v.items():
            d[sc][key][p] = arr
    return d


MIN_PER_PERS = 30   # 每人格起码 30 句


def pool_stats(d):
    """返回 (每人格总句数, 不足 30 的人格列表, 空池列表)"""
    total = {}
    lack = []
    empty = []
    for p in P4:
        n = 0
        for sc, keys in d.items():
            for key, byp in keys.items():
                arr = byp.get(p) or []
                n += len(arr)
                if not arr:
                    empty.append("%s.%s/%s" % (sc, key, p))
        total[p] = n
        if n < MIN_PER_PERS:
            lack.append((p, n))
    return total, lack, empty


def rebuild_zip(path, replace):
    tmp = path + ".tmp"
    zin = zipfile.ZipFile(path)
    zout = zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED)
    for it in zin.infolist():
        data = replace.get(it.filename)
        if data is None:
            data = zin.read(it.filename)
        zout.writestr(it, data)
    zout.close(); zin.close()
    os.replace(tmp, path)


def build_char(name):
    src = os.path.join(SRC, name + ".json")
    if not os.path.exists(src):
        print("  (无源文件)", name); return
    ov = json.load(open(src, encoding="utf-8"))

    if name in PACKS:
        meng, man_name, dlg_name = PACKS[name]
        meng = os.path.join(SITE, meng)
        z = zipfile.ZipFile(meng)
        d = json.loads(z.read(dlg_name))
        man = json.loads(z.read(man_name))
        z.close()
        overlay(d, ov)
        man["enhance"]["interact"]["personalities"] = P4
        rebuild_zip(meng, {
            dlg_name: json.dumps(d, ensure_ascii=False, indent=1).encode("utf-8"),
            man_name: json.dumps(man, ensure_ascii=False).encode("utf-8"),
        })
        total, lack, empty = pool_stats(d)
        print("  %s: %d 个池，各人格总句数 %s%s" % (
            name, sum(len(v) for v in d.values()), total,
            "" if not lack else "  ⚠ 不足 30: " + str(lack)))
        if empty:
            print("    ⚠ 空池:", ", ".join(empty[:10]))
    elif name == "px":
        # 双写：主名 px_*（px-lab 旧源）与包内统一名 px_smile_*，内容保持一致
        jp = os.path.join(SITE, "assets", "live", "px_dialog.json")
        d = json.load(open(jp, encoding="utf-8"))
        overlay(d, ov)
        json.dump(d, open(jp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        jsp = os.path.join(SITE, "assets", "live", "px_smile_dialog.json")
        json.dump(d, open(jsp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        js = "// 像素笑脸台词表（4 人格 × 文件 × key）\n// 生成器：tools/make_px_dialog.py + tools/build_dialog.py\n"
        js += "window.PX_DIALOGUE=" + json.dumps(d, ensure_ascii=False, separators=(",", ":")) + ";\n"
        open(os.path.join(SITE, "assets", "live", "px_dialog.js"), "w", encoding="utf-8").write(js)
        print("  px: 已写入 px_dialog.json / px_smile_dialog.json / px_dialog.js")


def main():
    names = sys.argv[1:] or ["dream", "xn", "px"]
    for n in names:
        print("build", n)
        build_char(n)


if __name__ == "__main__":
    main()
