#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""像素笑脸：把骨架烘焙成逐帧精灵（runtime → 帧动画）

上一版是 DragonBones 骨架 + dbruntime.js 实时采样；
这一版**把骨架的每一帧烘成静态帧**，播放器只做「换图 + 计时」，不需要任何骨架解析器。

思路：骨架只是**作画工具**，不是运行时依赖。
  * 改动作 / 加表情：还是改 make_px_pet.py 里的骨架数据，重新烘焙
  * 换整套美术：只要有 16x16 像素图，贴同一份 manifest 格式就能播

数据库格式（就是"别写死"的那部分）——manifest 描述一切，代码里不出现任何动画名：
  {
    "name", "fps", "cell":[24,24], "imagePath",
    "animations": { "<任意名>": { "loop": bool,
                     "frames": [[x, y, w, h, ms], ...] } },
    "actions":    { "<任意名>": { "anim": "<动画名>", "dur": ms, "pri": n, "inter": bool } }
  }

产物：
  assets/live/px_pet_frames.webp   帧图集（每帧 24x24，含位移/旋转留边）
  assets/live/px_pet_frames.json   帧 manifest
  assets/live/px_frames.js         同内容内嵌 JS（file:// 下 fetch 被 CORS 拦）
"""
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
OUT = os.path.join(HERE, "..", "assets", "live")

CELL = 16            # 原像素格
OUTSIZE = 24         # 烘焙帧尺寸（留 4px 边给位移/旋转）
COLS = 12            # 帧图集列数
FPS = None           # None = 用骨架的 frameRate


def load_src():
    with open(os.path.join(OUT, "px_pet.json"), encoding="utf-8") as f:
        tex = json.load(f)
    with open(os.path.join(OUT, "px_pet_ske.json"), encoding="utf-8") as f:
        ske = json.load(f)
    atlas = Image.open(os.path.join(OUT, tex["imagePath"])).convert("RGBA")
    subs = {s["name"]: atlas.crop((s["x"], s["y"], s["x"] + s["width"], s["y"] + s["height"]))
            for s in tex["SubTexture"]}
    return ske, subs


# ---------- 轨道采样 ----------
def track_val(frames, idx, key):
    """frames: [{duration, <key>: v}]，返回 idx 处该轨道的值（段内取常数，同 dbruntime）。"""
    if not frames:
        return None
    t = 0
    for fr in frames:
        d = fr.get("duration", 1)
        if idx < t + d:
            return fr.get(key, 0)
        t += d
    return frames[-1].get(key, 0)


def bone_tracks(anim, bone_name):
    for b in anim.get("bone", []):
        if b.get("name") == bone_name:
            return b
    return {}


def slot_face_index(anim, idx):
    for s in anim.get("slot", []):
        if s.get("name") == "face":
            v = track_val(s.get("displayFrame", []), idx, "value")
            return int(v) if v is not None else 0
    return 0


def sample(anim, idx):
    """取某帧的变换：(dx, dy, (sx, sy), rot)。"""
    bb = bone_tracks(anim, "body")
    hb = bone_tracks(anim, "head")
    tf = bb.get("translateFrame", [])
    sf = bb.get("scaleFrame", [])
    dx = track_val(tf, idx, "x") or 0
    dy = track_val(tf, idx, "y") or 0
    sx = track_val(sf, idx, "x") or 1.0
    sy = track_val(sf, idx, "y") or 1.0
    rot = (track_val(bb.get("rotateFrame", []), idx, "rotate") or 0) \
        + (track_val(hb.get("rotateFrame", []), idx, "rotate") or 0)
    return dx, dy, (sx, sy), rot


# ---------- 单帧渲染 ----------
def render(dx, dy, sc, rot, body, face):
    """16x16 身体 + 脸 → 变换 → 24x24 画布。像素最近邻，不抗锯齿。"""
    img = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    img.alpha_composite(body)
    img.alpha_composite(face)

    nw = max(1, int(round(CELL * sc[0])))
    nh = max(1, int(round(CELL * sc[1])))
    if (nw, nh) != (CELL, CELL):
        img = img.resize((nw, nh), Image.NEAREST)

    if abs(rot) > 0.01:
        img = img.rotate(rot, resample=Image.NEAREST, expand=True)

    canvas = Image.new("RGBA", (OUTSIZE, OUTSIZE), (0, 0, 0, 0))
    x = (OUTSIZE - img.width) // 2 + int(round(dx))
    y = (OUTSIZE - img.height) // 2 - int(round(dy))     # DBR y 向上为正
    x = max(0, min(OUTSIZE - img.width, x))
    y = max(0, min(OUTSIZE - img.height, y))
    canvas.paste(img, (x, y), img)
    return canvas


def pick_actions():
    """动作表：优先读 make_px_pet.ACTIONS，读不到就用内置默认。"""
    try:
        import make_px_pet
        return make_px_pet.ACTIONS
    except Exception:
        return {
            "IDLE":  {"anim": "idle",  "dur": 0,    "pri": 10, "inter": True},
            "BLINK": {"anim": "blink", "dur": 340,  "pri": 12, "inter": True},
            "HAPPY": {"anim": "happy", "dur": 1000, "pri": 60, "inter": True},
            "PAT":   {"anim": "pat",   "dur": 1300, "pri": 68, "inter": False},
            "SAD":   {"anim": "sad",   "dur": 1500, "pri": 70, "inter": True},
            "WALK":  {"anim": "walk",  "dur": 0,    "pri": 30, "inter": True},
        }


def bake():
    ske, subs = load_src()
    arm = ske["armature"][0]
    fps = FPS or ske.get("frameRate", 24)
    body = subs["body_img"]
    face_names = ["face_normal", "face_blink", "face_happy", "face_sad"]
    faces = [subs[n] for n in face_names]

    frames = []
    animations = {}
    stats = []

    base_ms = 1000.0 / fps
    for anim in arm["animation"]:
        name = anim["name"]
        dur = anim.get("duration") or 1
        # 游程合并：连续相同的画面只占一格，时长按原始帧数累加
        runs = []                       # [[frame_idx, 帧数], ...]
        for i in range(dur):
            dx, dy, sc, rot = sample(anim, i)
            fi = slot_face_index(anim, i)
            f = render(dx, dy, sc, rot, body, faces[min(fi, len(faces) - 1)])
            if runs and frames[runs[-1][0]].tobytes() == f.tobytes():
                runs[-1][1] += 1
                continue
            frames.append(f)
            runs.append([len(frames) - 1, 1])
        animations[name] = {
            "loop": True,
            "frames": [[(i % COLS) * OUTSIZE, (i // COLS) * OUTSIZE, OUTSIZE, OUTSIZE,
                        round(cnt * base_ms, 2)]
                       for i, cnt in runs],
        }
        stats.append((name, len(runs), round(dur * base_ms)))

    rows = (len(frames) + COLS - 1) // COLS
    sheet = Image.new("RGBA", (COLS * OUTSIZE, rows * OUTSIZE), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        sheet.paste(f, ((i % COLS) * OUTSIZE, (i // COLS) * OUTSIZE))

    p = os.path.join(OUT, "px_pet_frames.webp")
    sheet.save(p, format="WEBP", lossless=True, quality=100, method=4)
    print("px_pet_frames.webp", os.path.getsize(p), "bytes,", sheet.size, ",", len(frames), "frames")

    manifest = {
        "name": "px_pet",
        "fps": fps,
        "cell": [OUTSIZE, OUTSIZE],
        "imagePath": "px_pet_frames.webp",
        "animations": animations,
        "actions": pick_actions(),
    }
    pj = os.path.join(OUT, "px_pet_frames.json")
    with open(pj, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)

    pjs = os.path.join(OUT, "px_frames.js")
    with open(pjs, "w", encoding="utf-8") as f:
        f.write("// 自动生成，勿手改：tools/make_px_frames.py\n")
        f.write("window.PX_PET_FRAMES = " + json.dumps(manifest, ensure_ascii=False) + ";\n")

    print("px_pet_frames.json", os.path.getsize(pj), "bytes,", len(animations), "animations")
    print("px_frames.js", os.path.getsize(pjs), "bytes")
    for n, cnt, total in stats:
        print("  %-6s %2d 帧 总 %.0fms" % (n, cnt, total))
    return manifest


if __name__ == "__main__":
    bake()
