#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把插件里内嵌的命令别名表迁移成独立的 commands.json。

背景：命令以前是 manifest 里的一行字符串数组，插件内部另有一份「名字 → 动作」
的词表（dreamworks 的 CMD_ALIAS、telebox 的 ALIAS + if-else 链）。两份数据要靠
人工对齐，宿主也读不到后者——所以「敲了命令要打开哪一页」宿主完全不知道。

本脚本把这两份合成一个文件：一条命令一个对象，别名是它的字段，动作写在里面。

【为什么用「动作」分组而不是「名字」分组】
同一个动作的所有名字，本来就是同一条命令的不同叫法。按名字生成会把 33 个写法
写成 33 条命令，等于把别名降级成独立命令 —— 那正是本次要消灭的东西。

用法：
    python3 tools/gen_commands.py --dry-run
    python3 tools/gen_commands.py
"""

import glob
import json
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')

# 每条命令的展示文案。键是动作名（与 commands.json 里的 action 一致）。
# 没写到的动作会用动作名本身当 label —— 那不好看，所以尽量写全。
LABELS = {
    # ---- dreamworks ----
    'menu':     ('功能首页', '列出全部功能'),
    'fx':       ('金融行情', '汇率 / 币价 / 股价三选一'),
    'fx/rate':  ('汇率换算', '法币实时汇率；`.汇率 100 USD CNY`（金额 从 到）'),
    'fx/crypto': ('虚拟货币', '比特币等币价与涨跌'),
    'fx/stock': ('股票行情', '美股与 A 股报价'),
    'unit':     ('单位换算', '长度重量温度等；`.单位 3米 英尺`（值 从 到）'),
    'web':      ('网页抓取', '取网页正文，去广告与导航'),
    'weather':  ('天气预报', '未来几天的天气与气温'),
    'parse':    ('链接解析', '从链接里取出图片或正文'),
    'x':        ('推文 / 推特', '取推文正文与配图'),
    'girl':     ('随机壁纸', '按词出图：`.壁纸 [源] 关键词`（源可省略）'),
    # ---- telebox ----
    'calc':     ('计算器', '四则运算、括号、百分号'),
    'pangu':    ('盘古之白', '中英文之间补空格'),
    'b64e':     ('Base64 编码', '文本转 Base64'),
    'b64d':     ('Base64 解码', 'Base64 转回文本'),
    'urle':     ('URL 编码', '文本转百分号编码'),
    'urld':     ('URL 解码', '百分号编码转回文本'),
    'rev':      ('文本反转', '整段倒序'),
    'mode':     ('排版模式', '全角半角、大小写等转换'),
    'crazy4':   ('疯狂星期四', '肯德基文案生成'),
    'zhijiao':  ('直角引号', '直角引号与普通引号互转'),
    'diss':     ('祖安语录', '对线文案'),
    'fadian':   ('发电文案', '发电文案生成'),
    'yinglish': ('英式中文', '把中文改成英式腔调'),
    'hitokoto': ('一言', '随机一句语录'),
    'httpcat':  ('HTTP 猫', '按状态码出猫图'),
    'jupai':    ('举牌', '生成举牌图片'),
    'bizhi':    ('随机壁纸', '随机壁纸图'),
    'zpr':      ('二次元图', '二次元插画'),
    'cosplay':  ('Cosplay 图', ' Cosplay 图集'),
    'javdb':    ('番号查询', '按番号查条目'),
    'bin':      ('银行卡头', '按卡号识别发卡行'),
    'epic':     ('Epic 限免', '本周免费游戏'),
    'news':     ('新闻', '实时新闻列表'),
    'rate':     ('汇率', '法币汇率查询'),
    'ip':       ('IP 查询', '查本机公网 IP 与归属地'),
    'moyu':     ('摸鱼日历', '距下一个假期还有几天'),
    'quote':    ('语录卡', '生成语录卡片图'),
    'help':     ('命令帮助', '列出本插件全部命令'),
}


def parse_dreamworks(src):
    """dreamworks：CMD_ALIAS = { "名字": ["动作"] / ["动作","二级"] }"""
    i = src.index('var CMD_ALIAS = {')
    j = src.index('\n};', i)
    pairs = re.findall(r'"([^"]+)"\s*:\s*\[([^\]]*)\]', src[i:j])
    action_of = {}
    for name, arr in pairs:
        parts = [p.strip().strip('"') for p in arr.split(',') if p.strip()]
        action_of[name] = '/'.join(parts)
    return action_of, {}


def parse_telebox(src, declared):
    """telebox：ALIAS = { "名字": "动作" } + if (cmd === "动作") 链给出规范动作名"""
    i = src.index('var ALIAS = {')
    j = src.index('\n};', i)
    pairs = dict(re.findall(r'"([^"]+)"\s*:\s*"([^"]+)"', src[i:j]))
    actions = re.findall(r'if \(cmd === "([a-z0-9]+)"\)', src)
    action_of = {}
    for a in actions:
        action_of[a] = a          # 规范名自己也是一个命令
    for name, a in pairs.items():
        action_of[name] = a
    # 内部动作：有实现但没登记成命令的（不写进 commands.json）
    # """declared：manifest 里登记过的命令名。规范动作名若自己就登记了，它就是一条命令；
    # 只有「有实现但没登记」的才算内部动作（例如 qtpick 是 quote 的二级页，不该被直接敲）。
    # 早先按「不在别名表里就算内部」判，误伤了 ip / yinglish 这类「规范名即命令名」的项。
    declared_low = {c.lower() for c in declared}
    internal = {a for a in actions} - declared_low
    return action_of, internal


def build(action_of, internal, cmd_order):
    """把「名字 → 动作」翻成「动作 → [名字]」，再生成命令对象列表。

    cmd_order 决定输出顺序：沿用 manifest 里的声明序，让文件读起来与作者
    原本的排列一致（有语义分组，比如金融三条挨着）。
    """
    by_action = {}
    for name, a in action_of.items():
        if a in internal:
            continue
        by_action.setdefault(a, []).append(name)

    out = []
    seen = set()
    # 先按 manifest 声明序排，再把 manifest 漏掉的补到最后
    for n in cmd_order:
        a = action_of.get(n)
        if a is None or a in seen or a in internal:
            continue
        seen.add(a)
        out.append(a)
    for a in by_action:
        if a not in seen:
            seen.add(a)
            out.append(a)

    commands = []
    for a in out:
        names = by_action[a]
        # 主名取 manifest 里排最前的那一个：作者通常把它放在第一位
        order = {n: k for k, n in enumerate(cmd_order)}
        names.sort(key=lambda n: order.get(n, 999))
        label, hint = LABELS.get(a, (a, ''))
        commands.append({
            'name': names[0],
            'aliases': names[1:],
            'action': a,
            'label': label,
            'hint': hint,
        })
    return commands


def main():
    dry = '--dry-run' in sys.argv
    report = []

    for d in sorted(glob.glob(os.path.join(ROOT, 'src', '*', 'plugin'))):
        mf = os.path.join(d, 'manifest.json')
        if not os.path.isfile(mf):
            continue
        with open(mf, encoding='utf-8') as f:
            man = json.load(f)
        old_cmds = man.get('commands') or []
        if not old_cmds:
            continue

        jsp = os.path.join(d, 'plugin.js')
        with open(jsp, encoding='utf-8') as f:
            src = f.read()

        if 'CMD_ALIAS' in src:
            action_of, internal = parse_dreamworks(src)
        elif 'var ALIAS = {' in src:
            action_of, internal = parse_telebox(src, old_cmds)
        else:
            report.append((man['id'], 'SKIP 未识别的别名表', ''))
            continue

        commands = build(action_of, internal, old_cmds)

        # 校验：manifest 里声明的每个名字都必须能在文件里找到
        all_names = {n.lower() for c in commands for n in [c['name']] + c['aliases']}
        missing = [c for c in old_cmds if c.lower() not in all_names]
        if missing:
            report.append((man['id'], 'ERROR 漏了 ' + ','.join(missing), ''))
            continue

        payload = {'commands': commands}
        if not dry:
            with open(os.path.join(d, 'commands.json'), 'w', encoding='utf-8') as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
                f.write('\n')
            # manifest 里的 commands 退役
            man.pop('commands', None)
            with open(mf, 'w', encoding='utf-8') as f:
                json.dump(man, f, ensure_ascii=False, indent=2)
                f.write('\n')

        n_names = sum(1 + len(c['aliases']) for c in commands)
        report.append((man['id'], '%d 条命令 / %d 个写法' % (len(commands), n_names),
                       '内部动作(未登记): ' + ','.join(sorted(internal)) if internal else ''))

    w = max(len(r[0]) for r in report)
    for pid, a, b in report:
        print('%-*s  %-22s %s' % (w, pid, a, b))
    print('\n%s' % ('（dry-run）' if dry else '已生成 commands.json'))


if __name__ == '__main__':
    main()