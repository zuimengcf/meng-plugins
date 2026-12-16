#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""联网申请契约校验：**凡会产生网络请求的插件，必须在 manifest 里声明 net。**

为什么需要这个脚本
------------------
2026-07 出过一次真事故：`link-tools` 声明了 `shortLink: true`（请宿主在粘贴前
发一次 HEAD 去展开短链），但 manifest 里没有 `net`。当时宿主侧写的是
「`netEnabled || shortLink` → 视为要联网」，于是它工作得很好，看不出问题。

等到把权限链收紧成「没有 net 声明一律拦」之后，同一个插件立刻哑掉——功能看起来
坏了，而用户找不到任何开关能修好它（联网页只列 netEnabled 的插件，它不在其中）。

真正的错误在于：**联网申请该由插件提出，不该由宿主从别的声明里推断。**
本脚本的作用是把这条规矩变成机器可查的事实，而不是靠人记得——
`shortLink`、`dynamic` 选项、面板里的 `imageUrl`/`webviewUrl`，每一项都是
「插件要联网」的证据，只要有证据却没有 `net`，就在这里报**错误**（不是警告）。

用法
----
  python3 tools/check/check_net_declaration.py        # 检查 src/ 下全部插件
  python3 tools/check/check_net_declaration.py --quiet

退出码 0 = 全部合规；1 = 有插件会联网却没申请。
"""
import json
import os
import re
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(os.path.dirname(os.path.dirname(SCRIPT_DIR)), 'src')

# 判定「这个插件会联网」的证据。
# 每条是 (说明, 判定函数(manifest, js) -> bool)。
# 【为什么分成这几类】它们是**互不相同**的能力，任何一条成立都足以产生外连，
# 所以不能只查其中一类（当初就是只想到了 net 指令这一类）。
EVIDENCE = [
    ('脚本会发 net 指令', lambda m, js: bool(re.search(r'type\s*:\s*["\']net["\']', js))),
    ('设置项用 dynamic 由宿主代拉', lambda m, js: any(
        s.get('type') == 'dynamic' for s in m.get('settings', []))),
    ('声明了 shortLink（宿主代发 HEAD）', lambda m, js: bool(m.get('shortLink'))),
    ('面板用 imageUrl 让宿主下载图片', lambda m, js: 'imageUrl' in js),
    ('面板用 webviewUrl 加载网页', lambda m, js: 'webviewUrl' in js),
    ('菜单声明了 probe 连通性测试', lambda m, js: any(
        x.get('type') == 'probe' for x in m.get('menus', []))),
    ('脚本里出现 fetch/XHR（沙箱不支持，属误用）', lambda m, js: bool(
        re.search(r'\bfetch\s*\(|XMLHttpRequest', js))),
]


def net_enabled(m):
    """manifest 里的 net 声明是否真的开启了（与宿主 MengPackage.parseManifest 同语义）"""
    n = m.get('net')
    if not isinstance(n, dict):
        return False
    return bool(n.get('enabled', True))


def check_one(pdir):
    mf = os.path.join(pdir, 'manifest.json')
    if not os.path.exists(mf):
        return None
    with open(mf, encoding='utf-8') as f:
        m = json.load(f)
    js = ''
    js_path = os.path.join(pdir, 'plugin.js')
    if os.path.exists(js_path):
        with open(js_path, encoding='utf-8') as f:
            js = f.read()
    hits = [label for label, fn in EVIDENCE if fn(m, js)]
    return m, hits


def main():
    quiet = '--quiet' in sys.argv
    if not os.path.isdir(ROOT):
        print('找不到 src/: %s' % ROOT)
        return 1
    errors, ok = [], 0
    rows = []
    for name in sorted(os.listdir(ROOT)):
        pdir = os.path.join(ROOT, name, 'plugin')
        if not os.path.isdir(pdir):
            continue
        r = check_one(pdir)
        if r is None:
            continue
        m, hits = r
        pid, declared = m.get('id', name), net_enabled(m)
        if hits and not declared:
            errors.append('%s v%s：这些能力会让宿主联网，但 manifest 没声明 net → %s'
                          % (pid, m.get('version'), '、'.join(hits)))
        if hits and declared:
            ok += 1
        rows.append((pid, m.get('version'), declared, hits))

    if not quiet:
        print('%-20s %-8s %-6s %s' % ('id', 'ver', 'net', '联网证据'))
        for pid, ver, declared, hits in rows:
            mark = '是' if declared else '否'
            note = '、'.join(hits) if hits else '（不联网）'
            flag = '  ✗ 缺申请' if hits and not declared else ''
            print('%-20s %-8s %-6s %s%s' % (pid, ver, mark, note, flag))
        print()
        print('合规的联网插件 %d 个' % ok)

    if errors:
        print('\n=== 错误 %d：会联网但没申请 ===' % len(errors))
        for e in errors:
            print('  x', e)
        print('\n修法：在该插件 manifest.json 顶层加')
        print('  "net": {"enabled": true, "timeoutMs": <毫秒>}')
        print('并在 description 里说明联网用途——用户要据此决定给不给权限。')
        return 1
    if not quiet:
        print('全部插件都已按契约声明联网（或确实不联网）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
