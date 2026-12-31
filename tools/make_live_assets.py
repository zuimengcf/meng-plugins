#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""三功能试验场 · 动态素材生成器（1+2 路线）
产出：
  assets/live/bg_flow.webp        动态 WebP 背景（帧动画，循环）
  assets/live/pet_tex.png         DragonBones 图集
  assets/live/pet_tex.json        DragonBones 图集描述
  assets/live/pet_ske.json        DragonBones 骨骼 + 动画
"""
import json, math, os, sys
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets", "live")
os.makedirs(OUT, exist_ok=True)


# ---------------- 1) 动态 WebP 背景 ----------------
def make_bg_webp():
    """三团柔光斑随相位游走。用 numpy 做高斯叠加（早先用同心椭圆硬叠，
    颜色系数只有 0.02~0.13，整图最大亮度才 36/255，看着就是一片黑）。"""
    import numpy as np
    W, H, N = 240, 132, 24
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    base = np.array([18.0, 16.0, 30.0], dtype=np.float32)
    frames = []
    for i in range(N):
        t = i / N * math.tau
        acc = np.zeros((H, W, 3), dtype=np.float32)
        blobs = [
            (0.30 + 0.10 * math.sin(t), 0.35 + 0.08 * math.cos(t), 0.55, (92, 120, 255), 1.00),
            (0.72 + 0.09 * math.cos(t), 0.60 + 0.10 * math.sin(t), 0.45, (170, 96, 230), 0.85),
            (0.50 + 0.12 * math.sin(t + 1.1), 0.85 + 0.06 * math.cos(t + 0.6), 0.40, (255, 130, 190), 0.70),
        ]
        for cx, cy, rr, col, gain in blobs:
            x0, y0 = cx * W, cy * H
            r = rr * W * (0.78 + 0.12 * math.sin(t + cx * 4))    # 呼吸半径
            d2 = (xx - x0) ** 2 + (yy - y0) ** 2
            g = np.exp(-d2 / (2.0 * (r * 0.55) ** 2)) * gain      # 高斯衰减
            acc += g[..., None] * np.array(col, dtype=np.float32)
        img = np.clip(base + acc * 0.42, 0, 255).astype(np.uint8)
        frames.append(Image.fromarray(img, "RGB"))
    p = os.path.join(OUT, "bg_flow.webp")
    frames[0].save(p, save_all=True, append_images=frames[1:],
                   duration=80, loop=0, quality=80, method=4)
    a = np.asarray(frames[0]).astype(int)
    print("bg_flow.webp", os.path.getsize(p), "bytes,", N,
          "frames, frame0 max", a.max(), "mean %.1f" % a.mean())


# ---------------- 2) DragonBones 素材 ----------------
# 图集 128x128：左 64x64 = 身体，右 64x64 = 脸（眼睛+嘴）
def make_db_atlas():
    S = 128
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # --- 身体（0,0)-(64,64)：圆滚滚的肉团 + 两只小脚（脸不画在这里） ---
    d.ellipse([8, 14, 56, 60], fill=(255, 214, 170, 255))
    d.ellipse([8, 14, 56, 60], outline=(214, 160, 112, 255), width=2)
    d.ellipse([4, 46, 22, 60], fill=(255, 200, 150, 255))
    d.ellipse([42, 46, 60, 60], fill=(255, 200, 150, 255))

    # --- 脸（64,0)-(128,64)：眼睛 + 嘴 + 腮红（独立槽位，方便转头/眨眼） ---
    ox = 64
    d.ellipse([ox + 16, 20, ox + 26, 32], fill=(58, 44, 34, 255))   # 左眼
    d.ellipse([ox + 38, 20, ox + 48, 32], fill=(58, 44, 34, 255))   # 右眼
    d.ellipse([ox + 18, 22, ox + 22, 26], fill=(255, 255, 255, 255))  # 高光
    d.ellipse([ox + 40, 22, ox + 44, 26], fill=(255, 255, 255, 255))
    d.arc([ox + 24, 32, ox + 40, 46], 20, 160, fill=(160, 90, 70, 255), width=3)  # 嘴
    d.ellipse([ox + 8, 30, ox + 18, 38], fill=(255, 150, 160, 140))   # 腮红（与眼同高）
    d.ellipse([ox + 46, 30, ox + 56, 38], fill=(255, 150, 160, 140))
    # 呆毛
    d.line([(ox + 26, 8), (ox + 30, 0), (ox + 34, 8)], fill=(214, 160, 112, 255), width=2)

    p = os.path.join(OUT, "pet_tex.png")
    im.save(p)
    print("pet_tex.png", os.path.getsize(p), "bytes")

    tex = {
        "name": "pet",
        "imagePath": "pet_tex.png",
        "width": S,
        "height": S,
        "SubTexture": [
            {"name": "body_img", "x": 0, "y": 0, "width": 64, "height": 64},
            {"name": "face_img", "x": 64, "y": 0, "width": 64, "height": 64},
        ],
    }
    with open(os.path.join(OUT, "pet_tex.json"), "w", encoding="utf-8") as f:
        json.dump(tex, f, ensure_ascii=False, indent=2)
    print("pet_tex.json ok")


def make_db_skeleton():
    """DragonBones 5.5 结构：root → body → head(脸单独槽位)
    动画 idle：头左右轻摆；blink：脸缩放眨眼（用 scale 关键帧模拟）。"""
    ske = {
        "frameRate": 24,
        "name": "pet",
        "version": "5.5",
        "compatibleVersion": "5.5",
        "armature": [
            {
                "type": "Armature",
                "frameRate": 24,
                "name": "pet",
                "aabb": {"x": -40, "y": -72, "width": 80, "height": 96},
                "bone": [
                    {"name": "root"},
                    {
                        "name": "body",
                        "parent": "root",
                        "length": 10,
                        "transform": {"x": 0, "y": 20},
                    },
                    {
                        "name": "head",
                        "parent": "body",
                        "length": 30,
                        # 脸图中心与身体中心对齐（body 在 y=20，脸框 64x64 中心即眼嘴中心）
                        "transform": {"x": 0, "y": 0},
                    },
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
                                "display": [
                                    {
                                        "name": "body_img",
                                        "type": "image",
                                        "transform": {"x": 0, "y": 0},
                                    }
                                ],
                            },
                            {
                                "name": "face",
                                "display": [
                                    {
                                        "name": "face_img",
                                        "type": "image",
                                        "transform": {"x": 0, "y": 0},
                                    }
                                ],
                            },
                        ],
                    }
                ],
                "animation": [
                    {
                        "name": "idle",
                        "duration": 48,
                        "playTimes": 0,
                        "bone": [
                            {
                                "name": "head",
                                "rotateFrame": [
                                    {"duration": 24, "tweenEasing": 0, "rotate": 7},
                                    {"duration": 24, "tweenEasing": 0, "rotate": -7},
                                ],
                            },
                            {
                                "name": "body",
                                "scaleFrame": [
                                    {"duration": 24, "tweenEasing": 0, "x": 1.0, "y": 1.0},
                                    {"duration": 24, "tweenEasing": 0, "x": 1.03, "y": 0.97},
                                ],
                            },
                        ],
                    }
                ],
            }
        ],
        "defaultArmature": "pet",
    }
    p = os.path.join(OUT, "pet_ske.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(ske, f, ensure_ascii=False, indent=2)
    print("pet_ske.json", os.path.getsize(p), "bytes")


    # ---- 数据内嵌成 JS：file:// 下 fetch 两个 json 会被 CORS 拦死 ----
    # （同 sfx-studio 的 SFX_MANIFEST 做法）
    tex_p = os.path.join(OUT, "pet_tex.json")
    with open(tex_p, encoding="utf-8") as f:
        tex = json.load(f)
    js = ("// 自动生成，勿手改：tools/make_live_assets.py\n"
          "window.PET_SKE = " + json.dumps(ske, ensure_ascii=False) + ";\n"
          "window.PET_TEX = " + json.dumps(tex, ensure_ascii=False) + ";\n")
    jp = os.path.join(OUT, "pet_data.js")
    with open(jp, "w", encoding="utf-8") as f:
        f.write(js)
    print("pet_data.js", os.path.getsize(jp), "bytes")


if __name__ == "__main__":
    make_bg_webp()
    make_db_atlas()
    make_db_skeleton()
