#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""三功能试验场 · 像素笑脸模板生成器

参考 ds-local-pet 的"状态机 + JSON 描述"骨架（actions 表 / enter-body-exit / 优先级），
但精灵改成像素格 + DragonBones 结构：
  assets/live/px_pet.webp  图集（5 格 16x16：身体 / 常态脸 / 眨眼 / 开心 / 难过），WebP 无损
  assets/live/px_pet.json  图集描述
  assets/live/px_pet_ske.json  DragonBones 5.5 骨骼 + 6 个动画
  assets/live/px_pet.js    数据内嵌 JS（file:// 下 fetch 会被 CORS 拦）

设计要点：
  * 身体和脸分两个 slot（body / face），脸有 4 张图，靠 slot 的 displayFrame 换图做表情
  * 眼睛/嘴都是像素块，运行时 canvas 用 imageSmoothingEnabled=false 最近邻放大
  * 动画都是循环（DragonBones 数据本身没有"播放一次就停"的概念，由运行时 play 控制）
"""
import json, math, os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets", "live")
os.makedirs(OUT, exist_ok=True)

CELL = 16
# 颜色表（像素调色板）
PAL = {
    "outline": (58, 42, 34, 255),     # 深棕描边
    "body": (255, 214, 108, 255),     # 蛋黄
    "light": (255, 240, 176, 255),    # 高光
    "shade": (236, 176, 74, 255),     # 暗部
    "eye": (52, 38, 30, 255),
    "mouth": (150, 76, 56, 255),
    "blush": (255, 150, 160, 170),
}


def blank():
    return Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))


def dot(d, x, y, color):
    if 0 <= x < CELL and 0 <= y < CELL:
        d[x, y] = color


def make_body():
    """16x16 圆脸底：半径 7.2 的圆，描边一圈，左上高光，右下暗部，两颊腮红。"""
    im = blank()
    px = im.load()
    cx = cy = 7.5
    for y in range(CELL):
        for x in range(CELL):
            r = math.hypot(x - cx, y - cy)
            if r <= 7.3:
                px[x, y] = PAL["outline"] if r > 6.3 else PAL["body"]
    # 高光（左上 2x2）
    for (x, y) in ((4, 4), (5, 4), (4, 5)):
        px[x, y] = PAL["light"]
    # 暗部（右下弧）
    for (x, y) in ((10, 12), (11, 11), (12, 10), (9, 12)):
        if px[x, y][3]:
            px[x, y] = PAL["shade"]
    # 腮红（两颊，半透明）
    for (x, y) in ((3, 9), (4, 9), (11, 9), (12, 9)):
        px[x, y] = PAL["blush"]
    return im


def _eyes(im, mode):
    px = im.load()
    if mode == "normal":
        for x in (5, 6):
            for y in (5, 6, 7):
                px[x, y] = PAL["eye"]
        for x in (9, 10):
            for y in (5, 6, 7):
                px[x, y] = PAL["eye"]
        px[5, 5] = PAL["light"]      # 眼里一点高光
        px[9, 5] = PAL["light"]
    elif mode == "blink":
        for x in (5, 6, 9, 10):
            px[x, 7] = PAL["eye"]
    elif mode == "happy":
        # ^ ^ 眼：两条小拱
        for (x, y) in ((5, 7), (6, 6), (7, 7), (9, 7), (10, 6), (11, 7)):
            px[x, y] = PAL["eye"]
    elif mode == "sad":
        for x in (5, 6):
            px[x, 7] = PAL["eye"]
            px[x, 8] = PAL["eye"]
        for x in (9, 10):
            px[x, 7] = PAL["eye"]
            px[x, 8] = PAL["eye"]


def _mouth(im, mode):
    px = im.load()
    if mode in ("normal", "blink"):
        # 浅笑：两端高一点，中间低一点
        for (x, y) in ((5, 10), (6, 11), (7, 11), (8, 11), (9, 11), (10, 10)):
            px[x, y] = PAL["mouth"]
    elif mode == "happy":
        # 张嘴笑（实心 3 行）
        for x in range(5, 11):
            px[x, 10] = PAL["mouth"]
        for (x, y) in ((6, 11), (7, 11), (8, 11), (9, 11)):
            px[x, y] = PAL["mouth"]
        for (x, y) in ((7, 11), (8, 11)):
            px[x, y] = (255, 150, 150, 255)   # 舌头/口腔一点亮
    elif mode == "sad":
        for (x, y) in ((5, 11), (6, 10), (7, 10), (8, 10), (9, 10), (10, 11)):
            px[x, y] = PAL["mouth"]


def make_face(mode):
    im = blank()
    _eyes(im, mode)
    _mouth(im, mode)
    return im


FACES = ["normal", "blink", "happy", "sad"]


def make_atlas():
    """图集 64x16：4 格 —— body / face_normal / face_blink / face_happy / face_sad
    实际 5 格放不下，用 80x16（5 格）。"""
    cells = [("body_img", make_body())] + [("face_" + m, make_face(m)) for m in FACES]
    W = CELL * len(cells)
    atlas = Image.new("RGBA", (W, CELL), (0, 0, 0, 0))
    subs = []
    for i, (name, im) in enumerate(cells):
        atlas.paste(im, (i * CELL, 0))
        subs.append({"name": name, "x": i * CELL, "y": 0, "width": CELL, "height": CELL})
    # WebP 无损：像素图必须无损，否则边缘会被压出杂色
    p = os.path.join(OUT, "px_pet.webp")
    atlas.save(p, format="WEBP", lossless=True, quality=100, method=4)
    print("px_pet.webp", os.path.getsize(p), "bytes,", atlas.size)

    tex = {
        "name": "px_pet",
        "imagePath": "px_pet.webp",
        "width": W,
        "height": CELL,
        "SubTexture": subs,
    }
    with open(os.path.join(OUT, "px_pet.json"), "w", encoding="utf-8") as f:
        json.dump(tex, f, ensure_ascii=False, indent=2)
    print("px_pet.json ok,", len(subs), "subtextures")
    return tex


def make_skeleton():
    """骨骼：root → body → head；槽位：body(身体) / face(表情)
    动画：idle / blink / happy / pat / sad / walk"""
    face_disp = [
        {"name": "face_normal", "type": "image", "transform": {"x": 0, "y": 0}},
        {"name": "face_blink", "type": "image", "transform": {"x": 0, "y": 0}},
        {"name": "face_happy", "type": "image", "transform": {"x": 0, "y": 0}},
        {"name": "face_sad", "type": "image", "transform": {"x": 0, "y": 0}},
    ]
    ske = {
        "frameRate": 24,
        "name": "px_pet",
        "version": "5.5",
        "compatibleVersion": "5.5",
        "armature": [
            {
                "type": "Armature",
                "frameRate": 24,
                "name": "px_pet",
                "aabb": {"x": -8, "y": -8, "width": 16, "height": 16},
                "bone": [
                    {"name": "root"},
                    {"name": "body", "parent": "root", "length": 8, "transform": {"x": 0, "y": 0}},
                    {"name": "head", "parent": "body", "length": 8, "transform": {"x": 0, "y": 0}},
                ],
                "slot": [
                    {"name": "body", "parent": "body"},
                    {"name": "face", "parent": "head"},
                ],
                "skin": [
                    {
                        "name": "",
                        "slot": [
                            {
                                "name": "body",
                                "display": [{"name": "body_img", "type": "image",
                                             "transform": {"x": 0, "y": 0}}],
                            },
                            {"name": "face", "display": face_disp},
                        ],
                    }
                ],
                "animation": [
                    # ---- idle：2 秒一次呼吸 + 末尾 4 帧眨眼 ----
                    {
                        "name": "idle",
                        "duration": 48,
                        "playTimes": 0,
                        "bone": [
                             # 16px 像素画：缩放必须跨过 1 像素才会变（16*1.07≈17），
                             # 1.03 这种幅度取整后画面完全一样，烘帧会被合并掉
                             {"name": "body", "scaleFrame": [
                                 {"duration": 12, "tweenEasing": 0, "x": 1.0, "y": 1.0},
                                 {"duration": 12, "tweenEasing": 0, "x": 1.07, "y": 0.94},
                                 {"duration": 12, "tweenEasing": 0, "x": 1.0, "y": 1.0},
                                 {"duration": 12, "tweenEasing": 0, "x": 0.94, "y": 1.07},
                             ]},
                        ],
                        "slot": [
                            {"name": "face", "displayFrame": [
                                {"duration": 44, "value": 0},
                                {"duration": 4, "value": 1},
                            ]},
                        ],
                    },
                    # ---- blink：纯眨眼（8 帧）----
                    {
                        "name": "blink",
                        "duration": 8,
                        "playTimes": 0,
                        "slot": [{"name": "face", "displayFrame": [
                            {"duration": 2, "value": 0},      # 先睁眼 2 帧
                            {"duration": 6, "value": 1},      # 再闭 6 帧
                        ]}],
                    },
                    # ---- happy：跳一下 + 笑脸 ----
                    {
                        "name": "happy",
                        "duration": 24,
                        "playTimes": 0,
                        "bone": [
                            {"name": "body", "translateFrame": [
                                {"duration": 6, "tweenEasing": 0, "x": 0, "y": -2},
                                {"duration": 6, "tweenEasing": 0, "x": 0, "y": 1},
                                {"duration": 6, "tweenEasing": 0, "x": 0, "y": -1},
                                {"duration": 6, "tweenEasing": 0, "x": 0, "y": 0},
                            ], "scaleFrame": [
                                {"duration": 12, "tweenEasing": 0, "x": 1.06, "y": 0.96},
                                {"duration": 12, "tweenEasing": 0, "x": 1.0, "y": 1.0},
                            ]},
                        ],
                        "slot": [{"name": "face", "displayFrame": [{"duration": 24, "value": 2}]}],
                    },
                    # ---- pat：摸头，脑袋左右晃 ----
                    {
                        "name": "pat",
                        "duration": 32,
                        "playTimes": 0,
                        "bone": [
                            {"name": "head", "rotateFrame": [
                                {"duration": 8, "tweenEasing": 0, "rotate": 8},
                                {"duration": 8, "tweenEasing": 0, "rotate": -8},
                                {"duration": 8, "tweenEasing": 0, "rotate": 6},
                                {"duration": 8, "tweenEasing": 0, "rotate": 0},
                            ]},
                        ],
                        "slot": [{"name": "face", "displayFrame": [{"duration": 32, "value": 2}]}],
                    },
                    # ---- sad：垂头 + 难过脸 ----
                    {
                        "name": "sad",
                        "duration": 36,
                        "playTimes": 0,
                        "bone": [
                            {"name": "body", "translateFrame": [
                                {"duration": 18, "tweenEasing": 0, "x": 0, "y": 1},
                                {"duration": 18, "tweenEasing": 0, "x": 0, "y": 0},
                            ], "rotateFrame": [
                                {"duration": 36, "tweenEasing": 0, "rotate": 0},
                            ]},
                        ],
                        "slot": [{"name": "face", "displayFrame": [{"duration": 36, "value": 3}]}],
                    },
                    # ---- walk：走路小跳 ----
                    {
                        "name": "walk",
                        "duration": 24,
                        "playTimes": 0,
                        "bone": [
                            {"name": "body",
                             "translateFrame": [
                                 {"duration": 6, "tweenEasing": 0, "x": 0, "y": -1.5},
                                 {"duration": 6, "tweenEasing": 0, "x": 0, "y": 0},
                                 {"duration": 6, "tweenEasing": 0, "x": 0, "y": -1.5},
                                 {"duration": 6, "tweenEasing": 0, "x": 0, "y": 0},
                             ],
                             "rotateFrame": [
                                 {"duration": 12, "tweenEasing": 0, "rotate": 4},
                                 {"duration": 12, "tweenEasing": 0, "rotate": -4},
                             ]},
                        ],
                        "slot": [{"name": "face", "displayFrame": [{"duration": 24, "value": 0}]}],
                    },
                ],
            }
        ],
        "defaultArmature": "px_pet",
    }
    p = os.path.join(OUT, "px_pet_ske.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(ske, f, ensure_ascii=False, indent=2)
    print("px_pet_ske.json", os.path.getsize(p), "bytes,", len(ske["armature"][0]["animation"]), "animations")
    return ske


ACTIONS = {
    # 参考 ds-local-pet 的 actions 表：id → 动画 + 时长(ms) + 优先级 + 可打断
    "IDLE":    {"anim": "idle",  "dur": 0,    "pri": 10, "inter": True,  "desc": "默认呼吸+眨眼"},
    "BLINK":   {"anim": "blink", "dur": 340,  "pri": 12, "inter": True,  "desc": "眨眼"},
    "HAPPY":   {"anim": "happy", "dur": 1000, "pri": 60, "inter": True,  "desc": "跳一下+笑脸"},
    "PAT":     {"anim": "pat",   "dur": 1300, "pri": 68, "inter": False, "desc": "摸头晃脑袋（不可打断）"},
    "SAD":     {"anim": "sad",   "dur": 1500, "pri": 70, "inter": True,  "desc": "垂头难过脸"},
    "WALK":    {"anim": "walk",  "dur": 0,    "pri": 30, "inter": True,  "desc": "走路小跳"},
}


def make_js(tex, ske):
    js = ("// 自动生成，勿手改：tools/make_px_pet.py\n"
          "window.PX_PET_SKE = " + json.dumps(ske, ensure_ascii=False) + ";\n"
          "window.PX_PET_TEX = " + json.dumps(tex, ensure_ascii=False) + ";\n"
          "window.PX_PET_ACTIONS = " + json.dumps(ACTIONS, ensure_ascii=False) + ";\n")
    p = os.path.join(OUT, "px_pet.js")
    with open(p, "w", encoding="utf-8") as f:
        f.write(js)
    print("px_pet.js", os.path.getsize(p), "bytes")


if __name__ == "__main__":
    tex = make_atlas()
    ske = make_skeleton()
    make_js(tex, ske)
