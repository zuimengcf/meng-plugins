#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 README.md 插件一览表里的「版本」列同步成 dist 里当前的实际版本。

每行形如：
| **[梦工厂](dist/dreamworks-v2.10.meng)** | ...简介... | 2.10 | [`.meng`](dist/dreamworks-v2.10.meng) |
只从 .meng 链接里取版本，回填到倒数第二个单元格（版本列），
其它字符原样不动。
"""
import io
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
p = os.path.join(ROOT, 'README.md')

lines = io.open(p, encoding='utf-8').read().split('\n')
pat = re.compile(r'dist/([a-z0-9-]+)-v([0-9][0-9.]*)\.meng')

changed = 0
out = []
for ln in lines:
    m = pat.search(ln)
    if not m or '|' not in ln:
        out.append(ln)
        continue
    pid, ver = m.group(1), m.group(2)
    cells = ln.split('|')
    # cells[0] 是行首空串；最后一个是行尾空串；倒数第二个是下载格，倒数第三个是版本格
    if len(cells) < 5:
        out.append(ln)
        continue
    # 找版本格：与下载格相邻的前一格
    idx = len(cells) - 2  # 下载格
    ver_idx = idx - 1
    if cells[ver_idx].strip() != ver:
        cells[ver_idx] = ' %s ' % ver
        changed += 1
    # 链接也统一到同一版本（第一格 + 下载格）
    cells = [re.sub(r'dist/([a-z0-9-]+)-v[0-9][0-9.]*\.meng',
                    lambda mo: 'dist/%s-v%s.meng' % (mo.group(1), ver), c)
             for c in cells]
    out.append('|'.join(cells))

io.open(p, 'w', encoding='utf-8').write('\n'.join(out))
print('README 版本列修正 %d 处' % changed)