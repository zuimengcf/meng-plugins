#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""为原本没有命令的插件补 commands.json。

【为什么这件事必须做】改造前 91 条命令全集中在 dreamworks 与 telebox 两个工具箱里，
其余 15 个插件一条也没有——用户敲 `.翻译` `.词典` `.待办` 全都毫无反应。而「命令」
恰好是输入法里最快的一条路：不用点开面板、不用找到那格按钮。

【命名原则】按用户会怎么敲来定，不按插件内部怎么叫：
  1. 中文主名优先（用户敲中文最自然），英文短别名兜底（输入法里中英混打很常见）；
  2. 短。`可用性不能超长`——超过 5 个字符的英文名字基本没人会敲，宁可用缩写；
  3. 不与已有 94 个写法撞号（脚本最后会校验）。
"""

import io
import json
import os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')

# 目录名 -> 命令列表。每条 = (name, aliases, action, label, hint)
NEW = {
    'translate': [
        ('翻译', ['fy', 'tr', 'translate'], 'panel', '翻译', '中英日韩互译，含简繁'),
    ],
    'ai-assistant': [
        ('问', ['ai', 'wen'], 'panel', 'AI 助手', '把输入框内容发给 AI'),
        ('搜', ['ss', 'so'], 'panel', '联网搜索', '不走 AI，直接搜关键词'),
    ],
    'smart-dict': [
        ('词典', ['cd', 'dict'], 'panel', '本地词典', '中文词库 + 英文 + 古典文集'),
    ],
    'todo': [
        ('待办', ['db', 'todo'], 'panel', '待办提醒', '到期提醒与每日打卡'),
    ],
    'translate_placeholder': [],
    'text-to-file': [
        ('导出', ['dc', 'save'], 'panel', '文本转文件', '存成 txt / md / html 或图片'),
    ],
    'text-tools': [
        ('工具', ['gj', 'txt'], 'panel', '文本工具', '拼音标注、繁简、摩斯、数字转中文'),
    ],
    'smart-phrases': [
        ('短语', ['dy', 'ph'], 'panel', '定式短语', '输入框内容嵌进句式，点按上屏整句'),
    ],
    'art-symbols': [
        ('符号', ['fh', 'sym'], 'panel', '艺术字与符号', '颜文字、装饰框、花体、分隔线'),
    ],
    'barcode': [
        ('码', ['qr', 'txm'], 'panel', '二维码与条码', '生成或识别二维码 / 条形码'),
    ],
    'stickers-tieba': [
        ('表情', ['bd', 'biaoqing'], 'panel', '贴吧表情', '93 张贴纸，点按直接发送'),
    ],
    'juxueli': [
        ('橘雪莉', ['jx', 'bqb'], 'panel', '橘雪莉表情包', '25 个 GIF 动图'),
    ],
    'api-console': [
        ('接口', ['api', 'jk'], 'panel', 'API 控制台', '把输入框内容发给你配好的接口'),
    ],
    'wanxiang-assistant': [
        ('万象', ['wx'], 'panel', '万象助手', '万象 Lua 功能的触发码面板'),
    ],
    'js-link': [
        ('链接', ['lj', 'link'], 'panel', '链接工具', '%XX 还原、去追踪参数、只留纯链接'),
    ],
    'music-keyboard': [
        ('琴', ['qin', 'piano'], 'panel', '音乐键盘', '把键盘变成乐器（需先在设置里开启）'),
    ],
}


def main():
    # 先把已有写法收集起来，用于冲突校验
    taken = {}
    for d in os.listdir(os.path.join(ROOT, 'src')):
        f = os.path.join(ROOT, 'src', d, 'plugin', 'commands.json')
        if not os.path.isfile(f):
            continue
        with io.open(f, encoding='utf-8') as fh:
            for c in json.load(fh)['commands']:
                for n in [c['name']] + c.get('aliases', []):
                    taken[n.lower()] = d

    written, problems = [], []
    for dirname, cmds in NEW.items():
        d = os.path.join(ROOT, 'src', dirname, 'plugin')
        if not cmds or not os.path.isdir(d):
            continue
        out = []
        for name, aliases, action, label, hint in cmds:
            for n in [name] + aliases:
                low = n.lower()
                if low in taken:
                    problems.append('%s 的 %s 与 %s 撞名' % (dirname, n, taken[low]))
            for n in [name] + aliases:
                taken[n.lower()] = dirname
            out.append({
                'name': name,
                'aliases': list(aliases),
                'action': action,
                'label': label,
                'hint': hint,
            })
        with io.open(os.path.join(d, 'commands.json'), 'w', encoding='utf-8') as f:
            json.dump({'commands': out}, f, ensure_ascii=False, indent=2)
            f.write('\n')
        written.append((dirname, len(out), sum(1 + len(c['aliases']) for c in out)))

    for dirname, ncmd, nname in written:
        print('%-22s %d 条命令 / %d 个写法' % (dirname, ncmd, nname))
    print()
    if problems:
        print('冲突：')
        for p in problems:
            print('  x ' + p)
    else:
        print('无冲突')
    print('\n共写 %d 个 commands.json' % len(written))


if __name__ == '__main__':
    main()