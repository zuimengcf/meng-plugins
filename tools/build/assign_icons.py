#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给每个插件分配唯一图标，并同步升一个次版本号。

【为什么要升版本】图标写在 manifest 里，而 manifest 是**包内容**。
若内容变了版本号不变：
  · 宿主 OfficialFingerprints 按 `id:版本` 查表，同版本不同内容 → 指纹失配
    → 用户装上后看到「第三方」，明明是自己发的官方包；
  · dist/ 下同名 .meng 被覆盖，台账里两行同版本不同指纹，事后无法追溯。
所以「改 manifest 任何内容」都必须升版本，这里是 (x, y) → (x, y+1)。

【为什么图标要唯一】老分配里 auto_awesome 被 4 个插件共用、mood 被 2 个共用。
「更多」面板是纯图标 + 文字的网格，同图不同名会让用户只能靠读字区分，
而那个面板的字号只有 12sp——图标本该承担「一眼认出」的职责。

用法：python3 tools/assign_icons.py [--dry]
"""
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, "src")

# 插件 id → (图标名, 理由)
# 图标名对应宿主 res/drawable/ic_baseline_<名字>_24.xml
ASSIGN = {
    "ai-assistant":       ("smart_toy",        "AI 助手：机器人头最直白"),
    "api-console":        ("terminal",         "API 控制台：命令行语义"),
    "art-symbols":        ("style",            "艺术字·符号：笔画/润色"),
    "auto-pair":          ("format_quote",     "成对输入：引号括号，本来最贴切"),
    "barcode":            ("qr_code",          "二维码与条码"),
    "dreamworks":         ("auto_fix_high",    "梦工厂：工具箱/魔法棒"),
    "juxueli":            ("gif",              "橘雪莉：25 个 GIF 动图，点明是动图包"),
    "link-tools":         ("insert_link",      "链接工具"),
    "music-keyboard":     ("piano",            "音乐键盘：琴键比键盘更准确"),
    "repeater":           ("repeat",           "复读：循环箭头"),
    "smart-dict":         ("library_books",    "本地词典"),
    "smart-phrases":      ("text_snippet",     "高级短语：定型文本片段"),
    "stickers-tieba":     ("add_reaction",     "贴吧表情：表情加号"),
    "text-to-file":       ("description",      "文本转文件：文档"),
    "text-tools":         ("text_format",      "文本工具：字号/格式"),
    "todo":               ("checklist",        "待办提醒：清单（此前映射表里根本没有这张图）"),
    "translate":          ("translate",        "翻译：字母A文"),
    "tts-voice":          ("record_voice_over","语音参数：人声"),
    "wanxiang-assistant": ("widgets",          "万象助手：Lua 功能面板/积木"),
}


def bump(ver: str) -> str:
    """x.y → x.y+1；x.y.z（每夜版）→ x.y.z。夜版不动：它本来就不查指纹表。"""
    parts = ver.split(".")
    if len(parts) == 2 and all(p.isdigit() for p in parts):
        return "%s.%d" % (parts[0], int(parts[1]) + 1)
    return ver


def main(argv):
    dry = "--dry" in argv
    drawable = os.path.join(ROOT, "..", "meng", "app", "src", "main", "res", "drawable")
    have = set()
    if os.path.isdir(drawable):
        for f in os.listdir(drawable):
            if f.startswith("ic_baseline_") and f.endswith("_24.xml"):
                have.add(f[len("ic_baseline_"):-len("_24.xml")])

    used = {}
    changed = 0
    for name in sorted(os.listdir(SRC)):
        mf_path = os.path.join(SRC, name, "plugin", "manifest.json")
        if not os.path.isfile(mf_path):
            continue
        with io.open(mf_path, encoding="utf-8") as f:
            raw = f.read()
        m = json.loads(raw)
        pid = m.get("id")
        if pid not in ASSIGN:
            print("[skip] %s: 未在 ASSIGN 里指定图标" % pid)
            continue
        icon, why = ASSIGN[pid]
        if have and icon not in have:
            print("[ERR ] %s: 图标 %r 不存在于 drawable，跳过" % (pid, icon))
            continue
        if icon in used:
            print("[ERR ] %s: 图标 %r 与 %s 撞了" % (pid, icon, used[icon]))
            continue
        used[icon] = pid

        old_icon = m.get("icon")
        old_ver = str(m.get("version"))
        new_ver = bump(old_ver)
        if old_icon == icon and new_ver == old_ver:
            print("[same] %-18s %-16s v%s" % (pid, icon, old_ver))
            continue
        m["icon"] = icon
        m["version"] = new_ver
        # json 重排会丢掉原有键序与手写缩进，这里保持 2 空格缩进 + 尾换行，
        # 与仓库里其它 manifest 一致（check_settings.py 不校验格式，但 diff 更干净）。
        out = json.dumps(m, ensure_ascii=False, indent=2) + "\n"
        if not dry:
            with io.open(mf_path, "w", encoding="utf-8") as f:
                f.write(out)
        changed += 1
        print("[ set] %-18s %-16s v%s → v%s   %s" % (pid, icon, old_ver, new_ver, why))

    print("\n共 %d 个插件，改动 %d 个" % (len(used), changed))
    if len(used) != len(set(used.values())):
        print("⚠️ 有图标重复")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))