#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""梦 · 视频背景主题（No.113–116）→ 正式 .meng 主题包

素材在 video-src/ 下四套（1-daily / 2-gothic / 3-pajama / 4-outing），
每套有一条 5–6 秒静音循环 mp4 + 一张静态底图（poster / static / background）。
本脚本把它们做成四套**普通主题包**（带外观：配色 + 透明键 + 压暗背景），
并给主题 json 写上 `backgroundVideo: "<包内 mp4 名>"`——宿主
`ThemeFilesManager.importTheme` 认这个字段，把 mp4 落进主题目录并写回绝对路径，
`InputView` 的 `ThemeVideoBackground` 层就循环播它；播不了自动退回静态背景图。

产物：
  meng/113-meng_dream_video_daily.meng
  meng/114-meng_dream_video_gothic.meng
  meng/115-meng_dream_video_pajama.meng
  meng/116-meng_dream_video_outing.meng
  thumbs/113..116.webp        站内缩略图 480x320
  backgrounds/bg-video-*.webp 站内详情大图 1440x960
  video/113..116.mp4          站内详情页预览视频（与包内 mp4 同一份）
  themes.json                 登记四条（category=视频主题）

注意：mp4 不重编码（重编码只会掉画质 / 改变循环相位），直接拷包内原件。
"""
import json
import os
import shutil
import zipfile
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, ".."))
SRC = os.path.join(SITE, "video-src")

# (id, 内部名, 站点显示名, tag, 源目录, 静态图, 视频名, 是否深色, 亮度, 配色)
SETS = [
    dict(
        id=113, meng="MengDreamVideoDaily", name="梦 · 视频·日常",
        sub="日常白纱裙喝茶", src="1-daily", still="poster.jpg",
        video="video-loop.mp4", pkg_video="meng-113-dream-video-daily.mp4",
        is_dark=False, brightness=94,
        pal=dict(
            accent=0xFFC48B54, accent_fg=0xFFFFFBF4,
            text=0xFF3A2F28, sub=0xFF7A6450, label=0xFFB07A44,
            key=0x99FFFFFF, alt=0x80FFF7EC, space=0x99FFFFFF,
            bar=0xFFEFE6D6, kb=0xFFE6DCCB, bg=0xFFE8DFD0,
            popup=0xFFFFFDF8, popup_fg=0xFF3A2F28, divider=0x66FFF0DC,
        ),
    ),
    dict(
        id=114, meng="MengDreamVideoGothic", name="梦 · 视频·哥特",
        sub="哥特蕾丝洛丽塔", src="2-gothic", still="meng-2-gothic-static.jpg",
        video="video-loop.mp4", pkg_video="meng-114-dream-video-gothic.mp4",
        is_dark=True, brightness=82,
        pal=dict(
            accent=0xFF7C6BD9, accent_fg=0xFFF4F2FF,
            text=0xFFE8EAF5, sub=0xFF9AA3BC, label=0xFF9E92E8,
            key=0x66202630, alt=0x4D1A2028, space=0x66202630,
            bar=0xCC0E131B, kb=0xCC0B0F16, bg=0xFF0E131B,
            popup=0xEE161B26, popup_fg=0xFFE8EAF5, divider=0x333A4458,
        ),
    ),
    dict(
        id=115, meng="MengDreamVideoPajama", name="梦 · 视频·睡衣",
        sub="小猫睡衣趴床翘脚", src="3-pajama", still="static-1440x960.jpg",
        video="video-loop.mp4", pkg_video="meng-115-dream-video-pajama.mp4",
        is_dark=True, brightness=86,
        pal=dict(
            accent=0xFF7CA3D9, accent_fg=0xFFF6F9FF,
            text=0xFFEDF0FA, sub=0xFFA8B0C4, label=0xFF9CBCE8,
            key=0x66202A3A, alt=0x4D1A2230, space=0x66202A3A,
            bar=0xCC101720, kb=0xCC0D131A, bg=0xFF0F151C,
            popup=0xEE182130, popup_fg=0xFFEDF0FA, divider=0x33384A63,
        ),
    ),
    dict(
        id=116, meng="MengDreamVideoOuting", name="梦 · 视频·洋装",
        sub="出门洋装挽发回首", src="4-outing", still="poster.jpg",
        video="video-loop.mp4", pkg_video="meng-116-dream-video-outing.mp4",
        is_dark=False, brightness=94,
        pal=dict(
            accent=0xFFD9788E, accent_fg=0xFFFFF6F8,
            text=0xFF33313A, sub=0xFF6E6B78, label=0xFFC25F74,
            key=0x99FFFFFF, alt=0x80FFF6F2, space=0x99FFFFFF,
            bar=0xFFF0EAE4, kb=0xFFE9E2DB, bg=0xFFEBE4DC,
            popup=0xFFFFFBF7, popup_fg=0xFF33313A, divider=0x66FFF0E8,
        ),
    ),
]

COLOR_KEYS = [
    "backgroundColor", "barColor", "keyboardColor", "keyBackgroundColor",
    "keyTextColor", "candidateTextColor", "candidateLabelColor", "candidateCommentColor",
    "altKeyBackgroundColor", "altKeyTextColor", "accentKeyBackgroundColor",
    "accentKeyTextColor", "keyPressHighlightColor", "keyShadowColor",
    "popupBackgroundColor", "popupTextColor", "spaceBarColor", "dividerColor",
    "clipboardEntryColor", "genericActiveBackgroundColor", "genericActiveForegroundColor",
]


def to_signed(v):
    return v - 0x100000000 if v >= 0x80000000 else v


def to_css(v):
    return "#%08X" % (v & 0xFFFFFFFF)


def colors_of(s):
    p = s["pal"]
    c = {
        "backgroundColor": s["pal"]["bg"],
        "barColor": p["bar"],
        "keyboardColor": p["kb"],
        "keyBackgroundColor": p["key"],
        "keyTextColor": p["text"],
        "candidateTextColor": p["text"],
        "candidateLabelColor": p["label"],
        "candidateCommentColor": p["sub"],
        "altKeyBackgroundColor": p["alt"],
        "altKeyTextColor": p["sub"],
        "accentKeyBackgroundColor": p["accent"],
        "accentKeyTextColor": p["accent_fg"],
        "keyPressHighlightColor": 0x40FFFFFF if s["is_dark"] else 0x1F000000,
        "keyShadowColor": 0x33000000,
        "popupBackgroundColor": p["popup"],
        "popupTextColor": p["popup_fg"],
        "spaceBarColor": p["space"],
        "dividerColor": p["divider"],
        "clipboardEntryColor": p["key"],
        "genericActiveBackgroundColor": p["accent"],
        "genericActiveForegroundColor": p["accent_fg"],
    }
    assert set(c) == set(COLOR_KEYS), (set(c) ^ set(COLOR_KEYS))
    return c


def make_json(s, colors, still_webp_name):
    return {
        "name": s["meng"],
        "isDark": s["is_dark"],
        "backgroundImage": {
            "croppedFilePath": still_webp_name,
            "srcFilePath": still_webp_name,
            "brightness": s["brightness"],
            "cropRect": None,
            "cropRotation": 0,
        },
        "backgroundColor": to_signed(colors["backgroundColor"]),
        "barColor": to_signed(colors["barColor"]),
        "keyboardColor": to_signed(colors["keyboardColor"]),
        "keyBackgroundColor": to_signed(colors["keyBackgroundColor"]),
        "keyTextColor": to_signed(colors["keyTextColor"]),
        "candidateTextColor": to_signed(colors["candidateTextColor"]),
        "candidateLabelColor": to_signed(colors["candidateLabelColor"]),
        "candidateCommentColor": to_signed(colors["candidateCommentColor"]),
        "altKeyBackgroundColor": to_signed(colors["altKeyBackgroundColor"]),
        "altKeyTextColor": to_signed(colors["altKeyTextColor"]),
        "accentKeyBackgroundColor": to_signed(colors["accentKeyBackgroundColor"]),
        "accentKeyTextColor": to_signed(colors["accentKeyTextColor"]),
        "keyPressHighlightColor": to_signed(colors["keyPressHighlightColor"]),
        "keyShadowColor": to_signed(colors["keyShadowColor"]),
        "popupBackgroundColor": to_signed(colors["popupBackgroundColor"]),
        "popupTextColor": to_signed(colors["popupTextColor"]),
        "spaceBarColor": to_signed(colors["spaceBarColor"]),
        "dividerColor": to_signed(colors["dividerColor"]),
        "clipboardEntryColor": to_signed(colors["clipboardEntryColor"]),
        "genericActiveBackgroundColor": to_signed(colors["genericActiveBackgroundColor"]),
        "genericActiveForegroundColor": to_signed(colors["genericActiveForegroundColor"]),
        "keycaps": {},
        "advanced": {
            "keycapImage": "none",
            "keycapOpacity": 0,
            "keyStyle": "glass",
            "radius": 14,
            "gap": 6,
            "shadowDepth": 2,
            "pressedGlow": True,
            "iconSize": 24,
            "iconColorMode": "follow",
            "iconStyle": "filled",
            "keyBorder": None,
            "keyRippleEffect": None,
            "pressEffect": "none",
            "longPressEffect": "none",
            "hierarchy": {
                "theme": {"keyStyle": "glass", "radius": 14, "gap": 6, "pressedGlow": True},
                "keyType:function": {"radius": 10},
                "keyType:accent": {"radius": 12, "pressedGlow": True},
                "keyType:space": {"radius": 16, "pressedGlow": True},
            },
            "effects": {},
        },
        "version": "2.2",
        # 视频背景：包内 mp4 文件名（导入时宿主拷进主题目录并写回绝对路径）
        "backgroundVideo": s["pkg_video"],
    }


def info_of(s):
    return {
        "themeId": str(s["id"]),
        "author": "官方",
        "authorAvatar": "assets/avatar-official.jpg",
        "authorUrl": "https://github.com/zuimengcf",
        "description": "梦 · 视频背景主题：横版 1.5:1 的静音循环视频作键盘背景（%s），"
                       "按键透明玻璃感、文字高对比，视频解不了时自动退回静态底图。" % s["sub"],
        "version": "1.0.0",
        "minAppVersion": "1.2.0",
        "license": "仅限个人非商业使用",
        "note": "视频背景需输入法 1.2.0+ 才播；旧版本只显示静态底图。",
        "remark": "",
        "updatedAt": "2026-12-29",
        "feedbackUrl": "https://github.com/zuimengcf/issues",
        "reserved": {},
        "sourceUrl": "https://zuimengcf.github.io/meng-plugins/#/theme/%d" % s["id"],
    }


def crop_1_5(im):
    """裁成 3:2（1.5:1）。视频本身已是 1.5:1，这里保证底图同构图。"""
    w, h = im.size
    want = 3 / 2
    if w / h > want:
        nw = int(round(h * want))
        x = (w - nw) // 2
        im = im.crop((x, 0, x + nw, h))
    elif w / h < want:
        nh = int(round(w / want))
        y = (h - nh) // 2
        im = im.crop((0, y, w, y + nh))
    return im


def make_thumbs_and_bg(s):
    """站内缩略图 480x320 + 详情大图 1440x960"""
    src = os.path.join(SRC, s["src"], s["still"])
    im = crop_1_5(Image.open(src).convert("RGB"))
    th = im.resize((480, 320), Image.LANCZOS)
    os.makedirs(os.path.join(SITE, "thumbs"), exist_ok=True)
    th.save(os.path.join(SITE, "thumbs", "%d.webp" % s["id"]), "WEBP", quality=86)
    bg = im.resize((1440, 960), Image.LANCZOS)
    os.makedirs(os.path.join(SITE, "backgrounds"), exist_ok=True)
    bg.save(os.path.join(SITE, "backgrounds", "bg-video-%s.webp" % s["src"].split("-")[1]),
            "WEBP", quality=88)


def build_one(s):
    src_dir = os.path.join(SRC, s["src"])
    still_src = os.path.join(src_dir, s["still"])
    video_src = os.path.join(src_dir, s["video"])
    assert os.path.isfile(video_src), video_src

    # 静态底图（包内）：压成 1440x960 webp，与 cropped/src 同名（同图）
    im = crop_1_5(Image.open(still_src).convert("RGB"))
    im = im.resize((1440, 960), Image.LANCZOS)
    still_name = "%s-bg.webp" % s["meng"].lower()
    tmp = os.path.join(SITE, "video-src", "_build_%s.webp" % s["meng"])
    im.save(tmp, "WEBP", quality=88)

    colors = colors_of(s)
    theme = make_json(s, colors, still_name)
    theme["info"] = info_of(s)
    pack = {"type": "theme", "id": "theme_meng_%s" % s["meng"].replace("Meng", "").lower(),
            "name": s["name"]}

    out = os.path.join(SITE, "meng", "%d-%s.meng" % (s["id"], snake(s["meng"])))
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("pack.json", json.dumps(pack, ensure_ascii=False))
        z.writestr("%s.json" % s["meng"], json.dumps(theme, ensure_ascii=False, indent=2))
        z.write(tmp, still_name)
        z.write(video_src, s["pkg_video"])
    os.remove(tmp)

    # 站内预览视频
    os.makedirs(os.path.join(SITE, "video"), exist_ok=True)
    shutil.copy2(video_src, os.path.join(SITE, "video", "%d.mp4" % s["id"]))
    return out, os.path.getsize(out), colors


def snake(camel):
    out = []
    for i, ch in enumerate(camel):
        if ch.isupper() and i:
            out.append("_")
        out.append(ch.lower())
    return "".join(out)


def register(s, size, colors):
    p = os.path.join(SITE, "themes.json")
    doc = json.load(open(p, encoding="utf-8"))
    themes = [t for t in doc["themes"] if t.get("id") != s["id"]]
    entry = {
        "id": s["id"],
        "name": s["name"],
        "category": "视频主题",
        "builtin": False,
        "tags": ["梦", "视频背景", s["sub"]],
        "effect": "循环视频背景 · %s" % s["sub"],
        "keycapLabel": "玻璃透明键",
        "isDark": s["is_dark"],
        "brightness": s["brightness"],
        "thumb": "thumbs/%d.webp" % s["id"],
        "background": "backgrounds/bg-video-%s.webp" % s["src"].split("-")[1],
        "backgroundSecond": None,
        "video": "video/%d.mp4" % s["id"],
        "keycaps": [],
        "download": "meng/%d-%s.meng" % (s["id"], snake(s["meng"])),
        "downloadSize": size,
        "colors": {k: to_css(v) for k, v in colors.items()},
        "keycapOpacity": 0,
        "heat": 0,
        "pressEffect": "",
        "longPressEffect": "",
        "effects": {},
        "info": info_of(s),
    }
    themes.append(entry)
    themes.sort(key=lambda t: t["id"])
    doc["themes"] = themes
    n = len(themes)
    n_num = sum(1 for t in themes if t.get("category") == "编号主题")
    n_enh = sum(1 for t in themes if t.get("category") == "增强主题")
    n_buildin = sum(1 for t in themes if t.get("category") == "内置")
    n_video = sum(1 for t in themes if t.get("category") == "视频主题")
    doc["subtitle"] = "%d 套输入法主题 · %d 套编号主题 + %d 套视频主题 + %d 套增强主题 + %d 套内置" % (
        n, n_num, n_video, n_enh, n_buildin)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print("themes.json 已登记 No.%d：%s" % (s["id"], doc["subtitle"]))


def main():
    for s in SETS:
        make_thumbs_and_bg(s)
        out, size, colors = build_one(s)
        print("%s %d bytes" % (os.path.basename(out), size))
        register(s, size, colors)


if __name__ == "__main__":
    main()
