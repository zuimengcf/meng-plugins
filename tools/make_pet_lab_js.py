#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 .meng 里的帧表 / 台词表 / 成长配置吐成 JS 全局，给 pet-lab.html 用。

为什么是 JS 全局而不是 fetch JSON：
  站点是纯静态、双击 index.html 也能看（file:// 下 fetch 会被 CORS 拦掉）。
  px-lab 当年也是这么干的（px_frames.js / px_dialog.js / px_growth.js）——
  同一个思路，只是这次从 .meng 里现读，不另存一份数据。

产物（assets/live/）：
  pet_lab.js     window.PET_LAB = { "111": {name, manifest, dialog, growth}, "112": {...} }
"""
import json
import os
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, ".."))
LIVE = os.path.join(SITE, "assets", "live")

PACKS = [
    (111, "meng/111-meng_dream.meng", "MengDream.json", "dream"),
    (112, "meng/112-meng_xingnai.meng", "MengXingnai.json", "xingnai"),
]


def read_pack(theme_id, meng_rel, theme_json_name, prefix):
    with zipfile.ZipFile(os.path.join(SITE, meng_rel)) as z:
        names = z.namelist()
        theme = json.loads(z.read(theme_json_name))
        it = theme["enhance"]["interact"]
        manifest = json.loads(z.read("%s_pet_frames.json" % prefix))
        dialog = json.loads(z.read(it["speech"]))
        growth = json.loads(z.read(it["growth"]))
    return {
        "id": theme_id,
        "name": theme.get("name", ""),
        "info": theme.get("info", {}),
        "atlas": it["atlas"],
        "interact": it,
        "manifest": manifest,
        "dialog": dialog,
        "growth": growth,
    }


def main():
    out = {}
    for theme_id, meng, tj, prefix in PACKS:
        out[str(theme_id)] = read_pack(theme_id, meng, tj, prefix)
        print("pet_lab:", theme_id, out[str(theme_id)]["name"],
              len(out[str(theme_id)]["manifest"]["animations"]), "animations")
    path = os.path.join(LIVE, "pet_lab.js")
    with open(path, "w", encoding="utf-8") as f:
        f.write("// 自动生成，勿手改：tools/make_pet_lab_js.py\n")
        f.write("// 从 meng/111-meng_dream.meng 与 meng/112-meng_xingnai.meng 里现读：帧表 + 台词表 + 成长配置\n")
        f.write("window.PET_LAB = ")
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print("write", path, os.path.getsize(path), "bytes")


if __name__ == "__main__":
    main()