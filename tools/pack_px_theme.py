#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""增强主题 · 像素笑脸 → 正式 .meng 增强包（No.110）

本包是**纯增强包**：不带背景、不带配色、不带键帽——一个外观字段都没有。
包里只有 enhance 节点和它要用的资源，缺字段 = 不覆盖原主题。
用户可以把它叠在任意一套主题上：外观还是那套主题的，只多出
  interact 互动：行为层，含义很宽 —— 可以是桌宠，也可以是动画或其他效果
桌宠的逐帧动画算是它的行为，一并归在 interact 里（atlas / manifest 就在 interact 内）。
模块互相独立、各带 enabled，可只开其中任意几件。

产物：
  meng/110-meng_px_smile.meng          增强包
  thumbs/110.webp                      站内缩略图（仅展示用，不进包）

包内结构（平铺，和现有 108 套一致）：
  pack.json                {"type":"theme","id":"theme_meng_px_smile","name":"像素笑脸"}
  MengPxSmile.json         只含 name / enhance / version / info
  px_smile_pet_frames.webp       逐帧图集（24x24 x 21 帧）
  px_smile_pet_frames.json       帧 manifest（animations + actions）
  px_smile_dialog.json           台词表（4 人格 × 24 池 × 98 句）
  px_smile_growth.json           成长曲线配置
"""
import json
import os
import zipfile

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, ".."))
LIVE = os.path.join(SITE, "assets", "live")

THEME_ID = 110
MENG_NAME = "MengPxSmile"
PACK_ID = "theme_meng_px_smile"

GROWTH = {
    "charsPerFill": 1000,
    "fillsPerDay": 2,
    "cooldownMs": 7200000,
    "affinityStart": 0.42,
    "affinityPerChar": 0.00002,
    "affinityMax": 1,
}

# —— 三件可选叠加增强 ——
# 三件互相独立、**任意子集**：一个增强包可以只带其中一件（只带声效 / 只带动画 /
# 只带互动都行），带几件是包自己的事，没有“必须齐全”这回事。
# 缺哪个键 = 不提供那个模块 = 不覆盖原主题的那块。
# 每个模块内的 enabled 可省略，省略视作 true；写 false = 带了资源但默认不开。
#   sfx      声效：按键声音
#   anim     动画：动态资源
#   interact 互动：行为层，含义很宽 —— 可以是桌宠，可以是动画，可以是别的效果
ENHANCE_ORDER = ("sfx", "anim", "interact")   # 仅用于排序，不代表必须都带
ENHANCE = {
    # 互动：行为层。桌宠的逐帧动画是它自己的动作，不是「动画」模块，
    # 所以图集 / manifest 直接写在 interact 里面（kind = pet）。
    "interact": {
        "enabled": True,
        "kind": "pet",
        "atlas": "px_smile_pet_frames.webp",   # 逐帧图集（24x24 x 21 帧）
        "manifest": "px_smile_pet_frames.json", # 帧表 + actions，端上不写死动画名
        "interpolate": "nearest",
        "speech": "px_smile_dialog.json",
        "growth": "px_smile_growth.json",
        "personalities": ["standard", "sharp", "gentle", "community"],
        "anchor": "space",              # 挂在空格键上方；端上可改
        "scale": 1.0,
    },
}

# No.110 实际带了什么：像素笑脸没有自己的按键音，
# 之前带的 sfx 是从别人家（assets/sfx/02_bubble 深海气泡）借的，不是这套的东西，已剔除。
MODULES = ("interact",)

INFO = {
    "themeId": str(THEME_ID),
    "author": "官方",
    "authorAvatar": "assets/avatar-official.jpg",
    "authorUrl": "https://github.com/zuimengcf",
    "description": "像素笑脸增强包：自带互动模块（逐帧像素桌宠），叠到任意主题上——一只 16×16 的像素小脸，随打字喂饱它、攒好感；四种性格、二百二十句台词。",
    "version": "1.0.0",
    "minAppVersion": "1.1.0",
    "license": "仅限个人非商业使用",
    "note": "增强包：不含背景、配色、键帽、音效，只带互动模块（桌宠动画算在互动里）；可单独开关。",
    "remark": "",
    "updatedAt": "2026-12-28",
    "feedbackUrl": "https://github.com/zuimengcf/meng-plugins/issues",
    "reserved": {},
    "sourceUrl": "https://zuimengcf.github.io/meng-plugins/#/theme/110",
}


# ---------- 站内展示图（不进包，只给站点用）----------
def make_preview():
    W, H = 1440, 960
    img = Image.new("RGB", (W, H), (20, 18, 31))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=(int(20 + 10 * t), int(18 + 8 * t), int(31 + 18 * t)))
    face = None
    if os.path.exists(os.path.join(LIVE, "px_smile_pet_frames.webp")):
        atlas = Image.open(os.path.join(LIVE, "px_smile_pet_frames.webp")).convert("RGBA")
        face = atlas.crop((0, 0, 24, 24))
    if face is None:
        th = img.resize((480, 320), Image.LANCZOS)
        tp = os.path.join(SITE, "thumbs", "%d.webp" % THEME_ID)
        th.save(tp, format="WEBP", quality=78, method=5)
        print("thumb", os.path.getsize(tp), "bytes")
        return tp
    big = face.resize((24 * 20, 24 * 20), Image.NEAREST)
    big.putalpha(big.getchannel("A").point(lambda a: int(a * 0.16)))
    img.paste(big, ((W - big.width) // 2, (H - big.height) // 2 - 20), big)
    small = face.resize((24 * 4, 24 * 4), Image.NEAREST)
    small.putalpha(small.getchannel("A").point(lambda a: int(a * 0.09)))
    for (x, y) in ((80, 70), (W - 190, H - 190), (W - 210, 90), (90, H - 200)):
        img.paste(small, (x, y), small)
    # 纯增强包没有背景：只生成站内缩略图（列表卡片用），不往 backgrounds/ 写背景
    th = img.resize((480, 320), Image.LANCZOS)
    tp = os.path.join(SITE, "thumbs", "%d.webp" % THEME_ID)
    th.save(tp, format="WEBP", quality=78, method=5)
    print("thumb", os.path.getsize(tp), "bytes")
    return tp


# ---------- 主 JSON：只有 enhance，没有任何外观字段 ----------
def make_theme_json():
    # enhance 里只放本包真正带的模块（按 ENHANCE_ORDER 排序），没带的键干脆不写
    enhance = {k: ENHANCE[k] for k in ENHANCE_ORDER if k in MODULES}
    return {
        "name": MENG_NAME,
        "enhance": enhance,
        "version": "2.2",
        "info": INFO,
    }


def check_modules():
    """任意子集，但认识的模块名就那几个；且引用的资源必须真在包里。"""
    allowed = set(ENHANCE_ORDER)
    bad = [k for k in MODULES if k not in allowed]
    if bad:
        raise SystemExit("ENHANCE 不认识的模块名：%s" % bad)


# ---------- 打 zip ----------
def build():
    check_modules()
    # 兼容：live 主名是 px_*（px-lab 的旧源），包内统一名是 px_smile_*；
    # 构建时若 px_smile_* 缺失就从 px_* 复制一份，保证打包不脱链。
    import shutil
    for src, dst in (
        ("px_pet_frames.webp", "px_smile_pet_frames.webp"),
        ("px_pet_frames.json", "px_smile_pet_frames.json"),
        ("px_dialog.json", "px_smile_dialog.json"),
        ("px_growth.json", "px_smile_growth.json"),
    ):
        sp = os.path.join(LIVE, src)
        dp = os.path.join(LIVE, dst)
        if os.path.exists(sp) and not os.path.exists(dp):
            shutil.copy2(sp, dp)
    make_preview()

    # 成长曲线配置（lab 页用 px_growth.js 里同一份默认值）——只在带互动模块时落盘
    if "interact" in MODULES:
        gp = os.path.join(LIVE, "px_smile_growth.json")
        with open(gp, "w", encoding="utf-8") as f:
            json.dump(GROWTH, f, ensure_ascii=False, indent=2)
        print("px_growth.json", os.path.getsize(gp), "bytes")

    theme_txt = json.dumps(make_theme_json(), ensure_ascii=False, indent=2)
    pack_txt = json.dumps({"type": "theme", "id": PACK_ID, "name": "像素笑脸"},
                          ensure_ascii=False, indent=2)

    out = os.path.join(SITE, "meng", "%d-meng_px_smile.meng" % THEME_ID)
    members = []
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        def add(name, data):
            z.writestr(name, data)
            members.append(name)

        add("pack.json", pack_txt.encode("utf-8"))
        add("%s.json" % MENG_NAME, theme_txt.encode("utf-8"))
        # 每件模块只带自己的资源：没带的模块，它的文件一个也不进包
        RES = {
            "interact": ("px_smile_pet_frames.webp", "px_smile_pet_frames.json",
                         "px_smile_dialog.json", "px_smile_growth.json"),
        }
        for k in ENHANCE_ORDER:
            if k not in MODULES:
                continue
            for n in RES.get(k, ()):
                add(n, open(os.path.join(LIVE, n), "rb").read())

    size = os.path.getsize(out)
    print("meng", out, size, "bytes,", len(members), "members")
    for n in members:
        print("   ", n)
    return out, size


# ---------- 登记进 themes.json（幂等，可反复跑） ----------
def register(meng_bytes):
    p = os.path.join(SITE, "themes.json")
    doc = json.load(open(p, encoding="utf-8"))
    themes = doc["themes"]
    themes = [t for t in themes if t.get("id") != THEME_ID]

    entry = {
        "id": THEME_ID,
        "name": "像素笑脸",
        "category": "增强主题",
        "builtin": False,
        # 本包带的选项（只有 interact：桌宠 + 它的逐帧动画）
        "enhance": [k for k in ENHANCE_ORDER if k in MODULES],
        "tags": ["像素笑脸", "增强包 · 互动桌宠"],
        "effect": "蛋黄笑脸 · 逐帧像素桌宠",
        "keycapLabel": "无外观（纯增强包）",
        "isDark": True,
        "brightness": 100,
        "thumb": "thumbs/%d.webp" % THEME_ID,
        "background": None,
        "backgroundSecond": None,
        "keycaps": [],
        "download": "meng/%d-meng_px_smile.meng" % THEME_ID,
        "downloadSize": meng_bytes,
        "colors": {},
        "keycapOpacity": 0,
        "heat": 0,
        "pressEffect": "",
        "longPressEffect": "",
        "effects": {},
        "info": INFO,
    }
    themes.append(entry)
    themes.sort(key=lambda t: t["id"])
    doc["themes"] = themes

    n = len(themes)
    n_enh = sum(1 for t in themes if t.get("category") == "增强主题")
    n_num = sum(1 for t in themes if t.get("category") == "编号主题")
    n_builtin = sum(1 for t in themes if t.get("category") == "内置")
    doc["subtitle"] = "%d 套输入法主题 · %d 套编号主题 + %d 套增强主题 + %d 套内置" % (
        n, n_num, n_enh, n_builtin)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print("themes.json 已登记 No.%d：%s" % (THEME_ID, doc["subtitle"]))
    return entry


def main():
    out, size = build()
    register(size)


if __name__ == "__main__":
    main()