#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""互动主题包 → 两只正式桌宠增强包（No.111 梦 / No.112 星奈）

源：tmp/qbao/meng-qbao-pet-complete（梦四套 + 星奈 100 帧）
产物（纯增强包，只带 interact 一件，一个外观字段都没有）：
  meng/111-meng_dream_pet.meng
  meng/112-meng_xingnai_pet.meng
  thumbs/111.webp  111.webp
  themes.json 里登记两条 category=增强主题

结构与 No.110 逐字对齐：
  pack.json / MengXxx.json / xxx_pet_frames.webp / xxx_pet_frames.json /
  xxx_dialog.json / xxx_growth.json

端上约束（读 EnhancePetView.onDraw 得出，决定资源怎么做）：
  - 每帧在图集里是矩形 [x,y,w,h,ms]，播放器只认这一种，**没有 dx/dy 翻转**
    → 星奈 manifest 的 steps{dx,dy} 必须在烘焙阶段合进图里
  - 屏幕上大小 = cellW × density × 2 × scale（scale 被 coerce 到 0.5..4）
    → scale=0.5 时 on-screen = cell dp。源帧 512 放上去是 512dp，撑爆键盘，
      所以统一缩到 CELL=128 → 128dp 高，约键盘高度的 1/3
  - interpolate：源图是精细插画不是像素画 → 写 "linear"（开平滑），不是 nearest
"""
import json
import os
import zipfile

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, ".."))
WS = os.path.abspath(os.path.join(SITE, "..", ".."))
SRC = os.path.join(WS, "tmp", "qbao", "meng-qbao-pet-complete")

CELL = 512
COLS = 12

ENHANCE_ORDER = ("sfx", "anim", "interact")
AUTHOR = {
    "author": "官方",
    "authorAvatar": "assets/avatar-official.jpg",
    "authorUrl": "https://github.com/zuimengcf",
    "version": "1.0.0",
    "minAppVersion": "1.1.0",
    "license": "仅限个人非商业使用",
    "remark": "",
    "updatedAt": "2026-12-29",
    "feedbackUrl": "https://github.com/zuimengcf/meng-plugins/issues",
    "reserved": {},
}


# ---------------------------------------------------------------- 台词表
# 文件(类别) → 场景 key → 人格 → 台词。端上 EnhanceSpeech.pick 只认这个三层结构。
DIALOG_DREAM = {
    "idle": {
        "idle": {
            "standard": [
                "……我在。",
                "屏幕亮着，我就在这儿。",
                "你敲你的，不用管我。",
                "发呆也比空着好。",
                "……没在看你。",
            ]
        },
        "return": {
            "standard": [
                "……回来了。",
                "刚才那一会儿，键盘是空的。",
                "我没在等你。只是刚好在。",
            ]
        },
    },
    "interaction": {
        "tap": {
            "standard": [
                "……碰什么。",
                "按一下就够了吧。",
                "手别乱放。",
                "……再一下，也行。",
            ]
        },
        "head": {
            "standard": [
                "……",
                "头发会乱。",
                "一次。就一次。",
                "……光线太软了，不是别的原因。",
            ]
        },
        "food": {
            "standard": [
                "吃不到真的。这点我认。",
                "饱食度涨了。假的也算。",
                "……谢谢。",
                "味道是算出来的，我知道。",
            ]
        },
    },
    "state": {
        "tired": {"standard": ["眼皮沉了。", "我先安静一会儿。", "困。别盯我。"]},
        "annoyed": {"standard": ["够了。", "我不是按键。", "再点，我就沉默更久。"]},
        "restless": {"standard": ["这一页看了很久了。", "……有点闲。", "要不走两步。"]},
        "cheerful": {"standard": ["今天还行。", "心情不错。不用问为什么。", "这样待着也好。"]},
        "affectionate": {"standard": ["习惯了你在。", "你不在的时候，键盘有点空。", "……没什么。"]},
        "steady": {"standard": ["还成。", "平平常常。", "不吵不闹，挺好。"]},
        "sad": {"standard": ["……没事。", "让我安静一会儿。", "说不清。"]},
    },
    "relationship": {
        "new": {"standard": ["刚认识。", "你叫什么，我还没问。", "先看着。"]},
        "familiar": {"standard": ["熟了点。", "现在不怕你乱点了。", "你话不多，正好。"]},
        "close": {"standard": ["你在，就够了。", "不用说什么。", "……别走太久。"]},
    },
    "routine": {
        "first_today": {"standard": ["今天第一次见。", "新的一天。"]},
        "repeated_poke": {"standard": ["已经第五下了。", "手停一下。"]},
        "repeated_feed": {"standard": ["第二份了。", "饱食度满了，谢谢。"]},
        "long_focus": {"standard": ["坐很久了。", "去走两步。"]},
    },
    "daily": {
        "lines": {
            "standard": [
                "今天也平平常常。",
                "字打得挺多。",
                "键盘又亮起来了。",
                "你打的每个字，我都看着。",
                "今天的字，比昨天多。",
                "窗关了没有。……问一句而已。",
            ]
        }
    },
}

DIALOG_XINGNAI = {
    "idle": {
        "idle": {
            "standard": [
                "抽我抽我！",
                "这个好看吧！",
                "老板老板，我在这儿！",
                "灯亮着呢，我没睡！",
                "要不要随机抽一个？",
            ]
        },
        "return": {
            "standard": [
                "你回来啦！刚才黑屏了，我数了三十颗星星。",
                "灯一亮我就醒了！",
                "下台好黑……不过你回来了。",
            ]
        },
    },
    "interaction": {
        "tap": {
            "standard": [
                "哎哟！点我算你有眼光。",
                "再点再点，我血条不掉。",
                "抽中我啦！",
                "老板的手气真好。",
            ]
        },
        "head": {
            "standard": [
                "发饰乱啦！……不过可以再摸一下。",
                "摸头？稀有度很高哦。",
                "嘿嘿，我记下来了。",
            ]
        },
        "food": {
            "standard": [
                "星星糖！没有的话热牛奶也行。",
                "吃了吃了，裙摆都亮了！",
                "老板请客，我记着！",
                "饿的时候裙摆都不亮了，你看——现在好了。",
            ]
        },
    },
    "state": {
        "tired": {"standard": ["眼皮沉……但灯还亮着。", "我就靠一下下。", "别关灯啊。"]},
        "annoyed": {"standard": ["够了哦！", "我不是摆设！", "再点我就背过身去。"]},
        "restless": {"standard": ["好无聊！谁来点我！", "这一页我转过八圈了。", "要不要抽一个？"]},
        "cheerful": {"standard": ["今天状态满格！", "心情值涨了，我排的！", "转转转！"]},
        "affectionate": {"standard": ["你在我旁边，我就安心。", "今天不用展示，我也想待在这儿。", "……习惯你了。"]},
        "steady": {"standard": ["还行还行。", "不吵不闹，挺好。", "就这样待着。"]},
        "sad": {"standard": ["……没人看的展示，等于没做。", "我数星星去了。", "让我自己待三秒。"]},
    },
    "relationship": {
        "new": {"standard": ["初次见面，我是星奈！", "看我看我，这个好看！", "点我的人都叫老板。"]},
        "familiar": {"standard": ["老板，今天抽哪个？", "你上次喜欢那套，我给你留着位置了。", "熟人啦！"]},
        "close": {"standard": ["不用抽了，我就在这儿。", "光分你一半。", "你来，灯就亮。"]},
    },
    "routine": {
        "first_today": {"standard": ["今天第一次见！早上好！", "新的一天，新的一圈。"]},
        "repeated_poke": {"standard": ["连点好几次啦老板！", "手停一下，星星都晃掉了。"]},
        "repeated_feed": {"standard": ["第二份啦！吃成球就不能转圈了。", "撑了撑了，谢谢老板。"]},
        "long_focus": {"standard": ["你专心很久了。", "打这么多字，不累吗？看我转一圈歇歇。"]},
    },
    "daily": {
        "lines": {
            "standard": [
                "今天的展示，全是星星！",
                "这个主题热度涨了，我排的。",
                "老板老板，看我转圈。",
                "没人点我的时候，我就数星星。数到一百你就来了。",
                "灯亮着，我就没下班。",
                "好看的东西没人看见，等于没做——所以看我。",
            ]
        }
    },
}

GROWTH_DREAM = {
    "charsPerFill": 1200,
    "fillsPerDay": 2,
    "cooldownMs": 7200000,
    "affinityStart": 0.30,
    "affinityPerChar": 0.00002,
    "affinityMax": 1,
}

GROWTH_XINGNAI = {
    "charsPerFill": 800,
    "fillsPerDay": 3,
    "cooldownMs": 5400000,
    "affinityStart": 0.50,
    "affinityPerChar": 0.000025,
    "affinityMax": 1,
}


# ---------------------------------------------------------------- 帧表烘焙
class Bakery:
    """把一堆源帧（512 格）收进一个 CELL 格的新图集。

    对齐规则（重要）：**同一套皮肤内所有帧共用一个包围盒**。
    逐帧裁 alpha bbox 会让人物一帧大一帧小（抖动）；源图本来就是
    「固定 512 格裁、底对齐」，所以只在整个套内取并集 bbox 缩一次，
    帧间的相对位移（挥手、跳、呼吸）就全保住了。
    """

    def __init__(self):
        self.cells = []      # list[Image]
        self.index = {}      # key -> cell idx

    def add(self, img, key):
        if key in self.index:
            return self.index[key]
        self.cells.append(img)
        self.index[key] = len(self.cells) - 1
        return self.index[key]

    def rect(self, idx):
        return [(idx % COLS) * CELL, (idx // COLS) * CELL, CELL, CELL]

    def sheet(self):
        rows = (len(self.cells) + COLS - 1) // COLS
        out = Image.new("RGBA", (COLS * CELL, rows * CELL), (0, 0, 0, 0))
        for i, im in enumerate(self.cells):
            out.paste(im, ((i % COLS) * CELL, (i // COLS) * CELL))
        return out



def union_bbox(imgs):
    """多张同尺寸图取并集 alpha 包围盒。"""
    x0 = y0 = 10 ** 9
    x1 = y1 = 0
    for im in imgs:
        bb = im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
        if not bb:
            continue
        x0, y0 = min(x0, bb[0]), min(y0, bb[1])
        x1, y1 = max(x1, bb[2]), max(y1, bb[3])
    if x1 <= x0 or y1 <= y0:
        return (0, 0, imgs[0].width, imgs[0].height)
    return (x0, y0, x1, y1)


def fit_cell(im, bbox):
    """按统一 bbox 裁出人物 → 底对齐居中落 CELL 画布（512 原尺寸，不再缩放）。"""
    body = im.crop(bbox)
    if body.width > CELL or body.height > CELL:
        # 源图整套 bbox 超过 512 才会走到这（缩放是无损清晰度的下策）
        s = min(CELL / body.width, CELL / body.height)
        body = body.resize((max(1, int(body.width * s)), max(1, int(body.height * s))), Image.LANCZOS)
    canvas = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    canvas.paste(body, ((CELL - body.width) // 2, CELL - body.height), body)
    return canvas


# ---- 梦：四套皮肤的 pet_frames.json 直读 ----
DREAM_SETS = [
    ("daily", "meng/1-daily", "日常白纱裙"),
    ("gothic", "meng/2-gothic-100frames", "哥特蕾丝洛丽塔"),
    ("pajama", "meng/3-pajama", "小猫连体睡衣"),
    ("outing", "meng/4-outing", "出门连身洋装"),
]


def bake_dream_set(bakery, tag, path):
    """梦的一套皮肤：pet_frames.json 直接读，整套共用一个 bbox。"""
    d = json.load(open(os.path.join(SRC, path, "pet_frames.json"), encoding="utf-8"))
    atlas = Image.open(os.path.join(SRC, path, "pet_frames.webp")).convert("RGBA")
    # 先收集所有出现过的源格
    need = {}
    for name, a in d["animations"].items():
        for f in a["frames"]:
            key = (f[0], f[1], f[2], f[3])
            if key not in need:
                need[key] = atlas.crop((f[0], f[1], f[0] + f[2], f[1] + f[3]))
    bbox = union_bbox(list(need.values()))
    cells = {k: fit_cell(v, bbox) for k, v in need.items()}
    anims = {}
    for name, a in d["animations"].items():
        frames = []
        for f in a["frames"]:
            idx = bakery.add(cells[(f[0], f[1], f[2], f[3])], "%s|%d,%d" % (tag, f[0], f[1]))
            frames.append(bakery.rect(idx) + [f[4] if len(f) > 4 else 300])
        anims["%s_%s" % (tag, name)] = {"loop": bool(a.get("loop", True)), "frames": frames}
    return anims, d.get("actions", {})


def bake_dream_outfits134(bakery):
    path = "meng/outfits134-new-actions-100frames"
    d = json.load(open(os.path.join(SRC, path, "manifest.json"), encoding="utf-8"))
    atlas = Image.open(os.path.join(SRC, path, d["atlas"])).convert("RGBA")
    frames = d["frames"]
    need = {}
    for fid, v in frames.items():
        x, y, w, h = v[0], v[1], v[2], v[3]
        need[fid] = atlas.crop((x, y, x + w, y + h))
    bbox = union_bbox(list(need.values()))
    cells = {fid: fit_cell(im, bbox) for fid, im in need.items()}
    anims = {}
    for key, a in d["actions"].items():
        fr = []
        for fid in (a.get("sequence") or []):
            if fid not in cells:
                continue
            idx = bakery.add(cells[fid], "o134|%s" % fid)
            fr.append(bakery.rect(idx) + [frames[fid][4] if len(frames[fid]) > 4 else 300])
        if fr:
            anims["o134_" + key.replace(".", "_")] = {"loop": bool(a.get("loop", False)), "frames": fr}
    return anims, d["actions"]


def bake_xingnai(bakery):
    """星奈：manifest 是 steps{frame,dx,dy,flip}，端上不认位移 → 这里烘进图。

    做法：先按源尺寸把 dx/dy 位移 / 翻转落到 512 画布，再整套取同一 bbox。
    """
    path = "qbao/pet-100frames"
    d = json.load(open(os.path.join(SRC, path, "manifest.json"), encoding="utf-8"))
    atlas = Image.open(os.path.join(SRC, path, "atlas.webp")).convert("RGBA")
    fmap = {f["id"]: f for f in d["frames"]}

    need = {}
    for a in d["actions"]:
        for st in a["steps"]:
            f = fmap[st["frame"]]
            at = f["atlas"]
            crop = atlas.crop((at["x"], at["y"], at["x"] + at["w"], at["y"] + at["h"]))
            if st.get("flip"):
                crop = crop.transpose(Image.FLIP_LEFT_RIGHT)
            dx, dy = st.get("dx", 0), st.get("dy", 0)
            if dx or dy:
                sh = Image.new("RGBA", crop.size, (0, 0, 0, 0))
                sh.paste(crop, (-int(dx), -int(dy)), crop)
                crop = sh
            need[(st["frame"], dx, dy, 1 if st.get("flip") else 0)] = crop

    bbox = union_bbox(list(need.values()))
    cells = {k: fit_cell(v, bbox) for k, v in need.items()}
    anims = {}
    for a in d["actions"]:
        fr = []
        for st in a["steps"]:
            k = (st["frame"], st.get("dx", 0), st.get("dy", 0), 1 if st.get("flip") else 0)
            idx = bakery.add(cells[k], "xn|%s|%d,%d,%d" % k)
            fr.append(bakery.rect(idx) + [st.get("ms", 300)])
        anims[a["id"]] = {"loop": bool(a.get("loop", True)), "frames": fr}
    return anims, d["actions"]


# ---------------------------------------------------------------- 动作表（端上认的关键字）
def dream_actions():
    """端上写死的只有：默认动作(pri 最低) / HAPPY / PAT / WALK（moveTo 时播）。"""
    A = {
        "IDLE_BLINK": {"anim": "daily_idle_blink", "dur": 0, "pri": 10, "inter": True, "desc": "待机眨眼（日常）"},
        "IDLE_GOTHIC": {"anim": "gothic_idle_blink", "dur": 0, "pri": 12, "inter": True, "desc": "待机（哥特）"},
        "IDLE_PAJAMA": {"anim": "pajama_idle_blink", "dur": 0, "pri": 13, "inter": True, "desc": "待机（睡衣）"},
        "IDLE_OUTING": {"anim": "outing_idle_blink", "dur": 0, "pri": 14, "inter": True, "desc": "待机（出门洋装）"},
        "SLEEPY": {"anim": "daily_sleepy", "dur": 0, "pri": 20, "inter": True, "desc": "犯困"},
        "CURL_SLEEP": {"anim": "pajama_curl_sleep", "dur": 0, "pri": 22, "inter": True, "desc": "蜷着睡"},
        "DOZE": {"anim": "gothic_sleepy", "dur": 0, "pri": 23, "inter": True, "desc": "打盹（哥特）"},
        "WALK": {"anim": "daily_walk", "dur": 0, "pri": 25, "inter": True, "desc": "走路"},
        "WALK_OUTING": {"anim": "outing_walk", "dur": 0, "pri": 26, "inter": True, "desc": "走路（洋装）"},
        "TYPING": {"anim": "daily_typing", "dur": 0, "pri": 30, "inter": True, "desc": "打字"},
        "TYPING_SIDE": {"anim": "o134_daily_typing_side", "dur": 0, "pri": 31, "inter": True, "desc": "侧面打字"},
        "TEA": {"anim": "gothic_tea", "dur": 0, "pri": 32, "inter": True, "desc": "喝茶"},
        "READING": {"anim": "gothic_reading", "dur": 0, "pri": 33, "inter": True, "desc": "看书"},
        "PIANO": {"anim": "gothic_piano", "dur": 0, "pri": 34, "inter": True, "desc": "弹琴"},
        "LACE_CUFF": {"anim": "gothic_lace_cuff", "dur": 4100, "pri": 35, "inter": True, "desc": "理蕾丝袖口"},
        "MIRROR": {"anim": "gothic_mirror", "dur": 3900, "pri": 36, "inter": True, "desc": "照镜子"},
        "LETTER": {"anim": "gothic_letter", "dur": 3250, "pri": 37, "inter": True, "desc": "写信"},
        "EMBROIDERY": {"anim": "gothic_embroidery", "dur": 0, "pri": 38, "inter": True, "desc": "刺绣"},
        "POCKET_WATCH": {"anim": "gothic_pocket_watch", "dur": 2550, "pri": 39, "inter": True, "desc": "看怀表"},
        "WAVE": {"anim": "daily_wave", "dur": 960, "pri": 40, "inter": True, "desc": "摆手"},
        "PARASOL": {"anim": "gothic_parasol", "dur": 0, "pri": 42, "inter": True, "desc": "撑伞"},
        "BLACK_CAT": {"anim": "gothic_black_cat", "dur": 5650, "pri": 43, "inter": True, "desc": "黑猫"},
        "CANDLE_WISH": {"anim": "gothic_candle_wish", "dur": 3600, "pri": 44, "inter": True, "desc": "许愿"},
        "SHY": {"anim": "daily_shy", "dur": 1620, "pri": 45, "inter": True, "desc": "害羞"},
        "FAN": {"anim": "gothic_fan", "dur": 3900, "pri": 46, "inter": True, "desc": "摇扇"},
        "MUSIC_BOX": {"anim": "gothic_music_box", "dur": 0, "pri": 47, "inter": True, "desc": "八音盒"},
        "VIOLIN": {"anim": "gothic_violin", "dur": 0, "pri": 48, "inter": True, "desc": "小提琴"},
        "TEA_POUR": {"anim": "gothic_tea_pour", "dur": 4550, "pri": 49, "inter": True, "desc": "斟茶"},
        "CURTSY": {"anim": "gothic_curtsy", "dur": 3700, "pri": 50, "inter": True, "desc": "行礼"},
        "CANDLE": {"anim": "gothic_candle", "dur": 2700, "pri": 52, "inter": True, "desc": "烛光"},
        "TWIRL": {"anim": "gothic_twirl", "dur": 0, "pri": 55, "inter": False, "desc": "转一圈"},
        "STRETCH": {"anim": "pajama_stretch", "dur": 1700, "pri": 56, "inter": True, "desc": "伸懒腰"},
        "YAWN": {"anim": "pajama_yawn", "dur": 1820, "pri": 57, "inter": True, "desc": "打哈欠"},
        "HOT_MILK": {"anim": "pajama_hot_milk", "dur": 2000, "pri": 58, "inter": True, "desc": "喝热牛奶"},
        "HAPPY": {"anim": "daily_happy", "dur": 1560, "pri": 60, "inter": False, "desc": "高兴"},
        "HAPPY_GOTHIC": {"anim": "gothic_happy", "dur": 1680, "pri": 61, "inter": False, "desc": "高兴（哥特）"},
        "PAT": {"anim": "gothic_hair_brush", "dur": 2400, "pri": 68, "inter": False, "desc": "被摸头（理头发）"},
    }
    return A


def xingnai_actions():
    return {
        "IDLE_BLINK": {"anim": "idle_blink", "dur": 0, "pri": 10, "inter": True, "desc": "待机眨眼"},
        "STARLIGHT_IDLE": {"anim": "starlight_idle", "dur": 0, "pri": 13, "inter": True, "desc": "星光裙待机"},
        "DOZE": {"anim": "doze", "dur": 0, "pri": 20, "inter": True, "desc": "打盹"},
        "SLEEP_MEDITATE": {"anim": "sleep_meditate", "dur": 0, "pri": 22, "inter": True, "desc": "抱星星睡"},
        "HUG_GOODNIGHT": {"anim": "hug_goodnight", "dur": 3000, "pri": 24, "inter": True, "desc": "抱星星枕晚安"},
        "WALK": {"anim": "walk", "dur": 0, "pri": 25, "inter": True, "desc": "走路"},
        "TYPING": {"anim": "typing", "dur": 0, "pri": 30, "inter": True, "desc": "打字办公"},
        "TEA": {"anim": "tea", "dur": 0, "pri": 32, "inter": True, "desc": "品茶"},
        "READ": {"anim": "read", "dur": 0, "pri": 33, "inter": True, "desc": "读书"},
        "IDEA": {"anim": "idea", "dur": 1920, "pri": 34, "inter": True, "desc": "想到点子了"},
        "WAVE": {"anim": "wave", "dur": 1800, "pri": 40, "inter": True, "desc": "摆手招呼"},
        "PEACE": {"anim": "peace", "dur": 1360, "pri": 42, "inter": True, "desc": "比耶"},
        "STARLIGHT_GREET": {"anim": "starlight_greet", "dur": 0, "pri": 43, "inter": True, "desc": "星光裙串烧"},
        "SHRINK": {"anim": "shy", "dur": 2080, "pri": 45, "inter": True, "desc": "害羞"},
        "STRETCH_YAWN": {"anim": "stretch_yawn", "dur": 2600, "pri": 46, "inter": True, "desc": "伸懒腰"},
        "MORNING": {"anim": "morning", "dur": 1840, "pri": 47, "inter": True, "desc": "早安"},
        "SPRINKLE": {"anim": "sprinkle_starlight", "dur": 2080, "pri": 50, "inter": True, "desc": "撒星星"},
        "DANCE_JUMP": {"anim": "dance_jump", "dur": 1800, "pri": 52, "inter": True, "desc": "跳舞"},
        "SPIN": {"anim": "spin", "dur": 2400, "pri": 55, "inter": True, "desc": "转圈"},
        "HAPPY": {"anim": "dance_jump", "dur": 1800, "pri": 60, "inter": False, "desc": "高兴"},
        "PAT": {"anim": "heart_sprinkle", "dur": 1680, "pri": 68, "inter": False, "desc": "被摸头（比心撒星星）"},
    }


# ---------------------------------------------------------------- manifest / 包
def manifest(name, image_path, anims, actions):
    return {
        "name": name,
        "fps": 12,
        "cell": [CELL, CELL],
        "imagePath": image_path,
        "animations": anims,
        "actions": actions,
    }


def theme_json(theme_id, meng_name, pack_name, description, files_prefix, intercultural_scale=0.5):
    return {
        "name": meng_name,
        "enhance": {
            "interact": {
                "enabled": True,
                "kind": "pet",
                "atlas": "%s_pet_frames.webp" % files_prefix,
                "manifest": "%s_pet_frames.json" % files_prefix,
                "interpolate": "linear",
                "speech": "%s_dialog.json" % files_prefix,
                "growth": "%s_growth.json" % files_prefix,
                "personalities": ["standard"],
                "anchor": "space",
                "scale": intercultural_scale,
            }
        },
        "version": "2.2",
        "info": {
            "themeId": str(theme_id),
            "author": AUTHOR["author"],
            "authorAvatar": AUTHOR["authorAvatar"],
            "authorUrl": AUTHOR["authorUrl"],
            "description": description,
            "version": AUTHOR["version"],
            "minAppVersion": AUTHOR["minAppVersion"],
            "license": AUTHOR["license"],
            "note": "增强包：不含背景、配色、键帽、音效，只带互动模块（桌宠动画算在互动里）；可单独开关。",
            "remark": "",
            "updatedAt": AUTHOR["updatedAt"],
            "feedbackUrl": AUTHOR["feedbackUrl"],
            "reserved": {},
            "sourceUrl": "https://zuimengcf.github.io/meng-plugins/#/theme/%d" % theme_id,
        },
    }


def make_thumb(theme_id, sheet, first_frame):
    W, H = 1440, 960
    img = Image.new("RGB", (W, H), (18, 20, 30))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=(int(18 + 14 * t), int(20 + 12 * t), int(30 + 26 * t)))
    x, y, w, h = first_frame[0], first_frame[1], first_frame[2], first_frame[3]
    face = sheet.crop((x, y, x + w, y + h))
    big = face.resize((int(w * 5.2), int(h * 5.2)), Image.LANCZOS)
    big.putalpha(big.getchannel("A").point(lambda a: int(a * 0.9)))
    img.paste(big, ((W - big.width) // 2, (H - big.height) // 2), big)
    small = face.resize((int(w * 1.1), int(h * 1.1)), Image.LANCZOS)
    small.putalpha(small.getchannel("A").point(lambda a: int(a * 0.35)))
    for (sx, sy) in ((80, 70), (W - 190, H - 190), (W - 220, 80), (90, H - 210)):
        img.paste(small, (sx, sy), small)
    path = os.path.join(SITE, "thumbs", "%d.webp" % theme_id)
    img.resize((480, 320), Image.LANCZOS).save(path, format="WEBP", quality=80, method=5)
    print("thumb", path, os.path.getsize(path), "bytes")
    return path


def write_pack(theme_id, pack_id, meng_name, display_name, prefix, sheet, anims, actions,
               dialog, growth, description, thumb_frame):
    out = os.path.join(SITE, "meng", "%d-meng_%s.meng" % (theme_id, prefix))
    man = manifest(meng_name, "%s_pet_frames.webp" % prefix, anims, actions)
    tj = theme_json(theme_id, meng_name, display_name, description, prefix)
    pj = {"type": "theme", "id": pack_id, "name": display_name}

    # 图集
    raw_webp = os.path.join(SITE, "assets", "live", "%s_pet_frames.webp" % prefix)
    os.makedirs(os.path.dirname(raw_webp), exist_ok=True)
    sheet.save(raw_webp, format="WEBP", quality=88, method=4)

    members = []
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        def add(name, data):
            z.writestr(name, data)
            members.append(name)

        add("pack.json", json.dumps(pj, ensure_ascii=False, indent=2).encode("utf-8"))
        add("%s.json" % meng_name, json.dumps(tj, ensure_ascii=False, indent=2).encode("utf-8"))
        add("%s_pet_frames.webp" % prefix, open(raw_webp, "rb").read())
        add("%s_pet_frames.json" % prefix, json.dumps(man, ensure_ascii=False, indent=1).encode("utf-8"))
        add("%s_dialog.json" % prefix, json.dumps(dialog, ensure_ascii=False, indent=1).encode("utf-8"))
        add("%s_growth.json" % prefix, json.dumps(growth, ensure_ascii=False, indent=2).encode("utf-8"))

    with zipfile.ZipFile(out) as z:
        bad = z.testzip()
        if bad:
            raise SystemExit("zip 坏了: %s" % bad)

    size = os.path.getsize(out)
    print("meng", out, size, "bytes,", len(members), "members")
    for n in members:
        print("   ", n)
    make_thumb(theme_id, sheet, thumb_frame)
    return out, size


def register(entries, meng_sizes):
    p = os.path.join(SITE, "themes.json")
    doc = json.load(open(p, encoding="utf-8"))
    themes = [t for t in doc["themes"] if t.get("id") not in {e["id"] for e in entries}]
    for e in entries:
        themes.append(e)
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
    print("themes.json:", doc["subtitle"])


def entry(theme_id, display_name, prefix, description, tags, size):
    return {
        "id": theme_id,
        "name": display_name,
        "category": "增强主题",
        "builtin": False,
        "enhance": ["interact"],
        "tags": tags,
        "effect": description.split("：", 1)[0],
        "keycapLabel": "无外观（纯增强包）",
        "isDark": True,
        "brightness": 100,
        "thumb": "thumbs/%d.webp" % theme_id,
        "background": None,
        "backgroundSecond": None,
        "keycaps": [],
        "download": "meng/%d-meng_%s.meng" % (theme_id, prefix),
        "downloadSize": size,
        "colors": {},
        "keycapOpacity": 0,
        "heat": 0,
        "pressEffect": "",
        "longPressEffect": "",
        "effects": {},
        "info": {
            "themeId": str(theme_id),
            "author": AUTHOR["author"],
            "authorAvatar": AUTHOR["authorAvatar"],
            "authorUrl": AUTHOR["authorUrl"],
            "description": description,
            "version": AUTHOR["version"],
            "minAppVersion": AUTHOR["minAppVersion"],
            "license": AUTHOR["license"],
            "note": "增强包：不含背景、配色、键帽、音效，只带互动模块（桌宠动画算在互动里）；可单独开关。",
            "remark": "",
            "updatedAt": AUTHOR["updatedAt"],
            "feedbackUrl": AUTHOR["feedbackUrl"],
            "reserved": {},
            "sourceUrl": "https://zuimengcf.github.io/meng-plugins/#/theme/%d" % theme_id,
        },
    }


def main():
    # —— 梦 ——
    bd = Bakery()
    danims = {}
    for tag, path, _cn in DREAM_SETS:
        a, _ = bake_dream_set(bd, tag, path)
        danims.update(a)
    oa, _ = bake_dream_outfits134(bd)
    danims.update(oa)
    dsheet = bd.sheet()
    dact = dream_actions()
    # 只留下 anim 确实存在的 action
    dact = {k: v for k, v in dact.items() if v["anim"] in danims}
    print("梦: %d 格 → 图集 %s" % (len(bd.cells), dsheet.size))

    desc_dream = ("梦桌宠增强包：梦输入法精灵「梦」，四套衣服（日常白纱裙 / 哥特蕾丝洛丽塔 / "
                  "小猫连体睡衣 / 出门连身洋装）合成一只桌宠 —— 待机、打字、走路、喝茶、看书、弹琴、"
                  "撑伞、许愿、转圈、喝热牛奶、被摸头；叠到任意主题上，随打字喂饱她、攒好感。")
    outp, s1 = write_pack(111, "theme_meng_dream_pet", "MengDream", "梦 · 桌宠", "dream",
                          dsheet, danims, dact, DIALOG_DREAM, GROWTH_DREAM, desc_dream,
                          danims["daily_idle_blink"]["frames"][0])
    # 方案A统一命名：写包后重命名成 meng_ 前缀形式（保留 pack.id / 类名不变）
    newp = os.path.join(SITE, "meng", "111-meng_dream.meng")
    if os.path.exists(outp) and os.path.basename(outp) != "111-meng_dream.meng":
        os.replace(outp, newp); outp = newp

    # —— 星奈 ——
    bx = Bakery()
    xanims, _ = bake_xingnai(bx)
    xsheet = bx.sheet()
    xact = xingnai_actions()
    xact = {k: v for k, v in xact.items() if v["anim"] in xanims}
    print("星奈: %d 格 → 图集 %s" % (len(bx.cells), xsheet.size))

    desc_xn = ("星奈桌宠增强包：主题展示精灵「星奈」—— 洛丽塔、星光极光裙、星星睡衣三套衣服，"
               "20 个动作：待机眨眼、打字办公、比耶、比心撒星星、品茶、读书、跳舞转圈、"
               "伸懒腰、抱星星枕晚安；叠到任意主题上，抽我抽我。")
    outx, s2 = write_pack(112, "theme_meng_xingnai_pet", "MengXingnai", "星奈 · 桌宠", "xingnai",
                          xsheet, xanims, xact, DIALOG_XINGNAI, GROWTH_XINGNAI, desc_xn,
                          xanims["idle_blink"]["frames"][0])
    newx = os.path.join(SITE, "meng", "112-meng_xingnai.meng")
    if os.path.exists(outx) and os.path.basename(outx) != "112-meng_xingnai.meng":
        os.replace(outx, newx); outx = newx

    register([
        entry(111, "梦 · 桌宠", "dream", desc_dream, ["梦", "增强包 · 互动桌宠", "四套衣服"], s1),
        entry(112, "星奈 · 桌宠", "xingnai", desc_xn, ["星奈", "增强包 · 互动桌宠", "星光极光裙"], s2),
    ], None)


if __name__ == "__main__":
    main()
