#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""互动包 · 帧动画最小可运行示例（路线 A：atlas + manifest）
改 PAL / 画法就能画自己的宠物。产物：
  out/pet_frames.webp   帧图集
  out/pet_frames.json   帧 manifest
"""
import json
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
os.makedirs(OUT, exist_ok=True)

CELL = 16      # 原像素格
PAD = 4        # 四周留边（位移/旋转用）
SIZE = CELL + PAD * 2   # 24
COLS = 12
FPS = 12

PAL = {
    "line": (58, 42, 34, 255),
    "body": (140, 200, 255, 255),
    "hi": (200, 232, 255, 255),
    "eye": (40, 34, 30, 255),
}


def blank():
    return Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))


def draw_body():
    im = blank()
    px = im.load()
    for y in range(2, 14):
        for x in range(2, 14):
            px[x, y] = PAL["line"]
    for y in range(3, 13):
        for x in range(3, 13):
            px[x, y] = PAL["body"]
    px[4, 4] = px[5, 4] = px[4, 5] = PAL["hi"]
    return im


def draw_face(mode):
    im = blank()
    px = im.load()
    if mode == "open":
        for y in (6, 7):
            px[5, y] = px[6, y] = PAL["eye"]
            px[9, y] = px[10, y] = PAL["eye"]
    elif mode == "half":          # 半闭眼：一横
        px[5, 7] = px[6, 7] = px[9, 7] = px[10, 7] = PAL["eye"]
    elif mode == "shut":          # 闭眼：一条短横
        px[5, 7] = px[6, 7] = px[9, 7] = px[10, 7] = PAL["eye"]
    return im


def compose(face_mode, dy=0, scale=1.0):
    """16x16 画好 → 缩放（最近邻）→ 贴到 24x24 画布（保留 PAD 边）。"""
    img = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    img.alpha_composite(draw_body())
    img.alpha_composite(draw_face(face_mode))
    if scale != 1.0:
        w = max(1, int(round(CELL * scale)))
        img = img.resize((w, w), Image.NEAREST)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    x = (SIZE - img.width) // 2
    y = (SIZE - img.height) // 2 + dy
    canvas.paste(img, (x, y), img)
    return canvas


# —— 动画表：名字随便起，端上不认识任何名字，全读 manifest ——
#   (face_mode, dy, scale)  每项是一「帧」；同一帧连续出现会被游程合并
ANIMS = {
    "idle": [("open", 0, 1.0)] * 8,
    "blink": [("open", 0, 1.0)] * 3 + [("half", 0, 1.0)] * 2 + [("shut", 0, 1.0)] * 2 + [("half", 0, 1.0)] * 2,
    "happy": [("open", 0, 1.0), ("open", -2, 1.0), ("open", -1, 1.0), ("open", 0, 1.0)],
}


def build():
    base_ms = 1000.0 / FPS
    frames = []          # 去重后的帧图像
    animations = {}
    for name, seq in ANIMS.items():
        runs = []        # [[帧下标, 连续帧数]]
        for spec in seq:
            f = compose(*spec)
            if runs and frames[runs[-1][0]].tobytes() == f.tobytes():
                runs[-1][1] += 1
                continue
            frames.append(f)
            runs.append([len(frames) - 1, 1])
        animations[name] = {
            "loop": True,
            "frames": [[(i % COLS) * SIZE, (i // COLS) * SIZE, SIZE, SIZE,
                        round(cnt * base_ms, 2)] for i, cnt in runs],
        }

    rows = (len(frames) + COLS - 1) // COLS
    sheet = Image.new("RGBA", (COLS * SIZE, rows * SIZE), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        sheet.paste(f, ((i % COLS) * SIZE, (i // COLS) * SIZE))
    wp = os.path.join(OUT, "pet_frames.webp")
    sheet.save(wp, format="WEBP", lossless=True, quality=100, method=4)

    manifest = {
        "name": "demo_pet",
        "fps": FPS,
        "cell": [SIZE, SIZE],
        "imagePath": "pet_frames.webp",
        "animations": animations,
        "actions": {
            "IDLE": {"anim": "idle", "dur": 0, "pri": 10, "inter": True},
            "BLINK": {"anim": "blink", "dur": 500, "pri": 12, "inter": True},
            "HAPPY": {"anim": "happy", "dur": 400, "pri": 60, "inter": True},
        },
    }
    jp = os.path.join(OUT, "pet_frames.json")
    with open(jp, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    print("webp", os.path.getsize(wp), "bytes", sheet.size, len(frames), "frames")
    print("json", os.path.getsize(jp), "bytes")


if __name__ == "__main__":
    build()
