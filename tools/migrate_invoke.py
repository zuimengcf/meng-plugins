#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把全部插件迁到统一入口 meng.invoke(payload) 并提升大版本号。

一次性迁移脚本。它做三件事：
  1. 在 plugin.js 末尾追加 meng.invoke 定义（旧入口函数保留为实现细节）；
  2. manifest.version 主版本 +1（接口破坏性变更，必须让用户看到版本跳变）；
  3. manifest.apiVersion 统一提到 PLUGIN_API_VERSION。

【为什么主版本各自 +1 而不是全部写成同一个数字】
宿主有「拒绝降级」保护：新版本号 < 已装版本号 就会被拒装。3.6 的插件写成 2.0
等于降级，用户装不上。所以每个插件在自己原有的主版本上 +1，而不是一刀切成
同一个号——"统一"统一的是接口版本（apiVersion），不是产品版本。

用法：
    python3 tools/migrate_invoke.py            # 执行
    python3 tools/migrate_invoke.py --dry-run  # 只看会改什么
"""

import glob
import json
import os
import re
import sys

API_VERSION = 5

HEADER_PANEL = '''
// ===== 统一入口（插件接口 v{api}）=====
//
// 宿主不再按函数名调用插件，也不再退回旧名（renderPanel / transform / probe /
// keySounds / pairRules）。它只会调下面这一个入口，用 payload.action 说明本次
// 是哪种调用。所以这个赋值是**必需的**，缺了宿主在装载期就会拒用本插件。
//
// 上面的 renderPanel 保留原样，它是实现细节，不再是对外接口。拆成两层的好处
// 是：以后宿主再加一种调用（比如 action=history），只需在这里多一个分支，
// 不必再新增一个同名全局函数、也不必改宿主的 if-else。
//
// payload 形状：
//   {{ action: 'panel' | 'probe',
//     query:  string,   // 面板查询词，action=panel 时有效，其余为空串
//     text:   string,   // 同 query 的值，留给「谁是第一个实参」说不清的场景
//     ctx:    object }}  // 宿主动态注入的上下文（已分层为 input/env/cache/config）
meng.invoke = function (payload) {{
  var p = payload || {{}};
  var ctx = p.ctx || {{}};
  var q = (p.query === null || p.query === undefined) ? '' : String(p.query);
  var t = (p.text === null || p.text === undefined) ? '' : String(p.text);
{body}  return '';
}};
'''

HEADER_TRANSFORM = '''
// ===== 统一入口（插件接口 v{api}）=====
//
// 宿主不再按函数名调用插件，也不再退回旧名。它只调这一个入口，用 payload.action
// 说明本次是哪种调用。缺了这个赋值，宿主在装载期就拒用本插件。
//
// 上面的 transform 保留原样，它是实现细节，不再是对外接口。
meng.invoke = function (payload) {{
  var p = payload || {{}};
  var ctx = p.ctx || {{}};
  var t = (p.text === null || p.text === undefined) ? '' : String(p.text);
  if (p.action === 'transform') return transform(t, ctx);
  return '';
}};
'''

HEADER_KEYSOUNDS = '''
// ===== 统一入口（插件接口 v{api}）=====
//
// 宿主不再按函数名调用插件，也不再退回旧名。它只调这一个入口，用 payload.action
// 说明本次是哪种调用。缺了这个赋值，宿主在装载期就拒用本插件。
//
// 上面的 keySounds 保留原样，它是实现细节，不再是对外接口。
meng.invoke = function (payload) {{
  var p = payload || {{}};
  var ctx = p.ctx || {{}};
  var t = (p.text === null || p.text === undefined) ? '' : String(p.text);
  if (p.action === 'keySounds') return keySounds(t, ctx);
  if (p.action === 'pairRules' && typeof pairRules === 'function') return pairRules('', ctx);
  return '';
}};
'''

PANEL_BRANCH = "  if (p.action === 'panel') return renderPanel(q, ctx);\n"
PROBE_BRANCH = "  if (p.action === 'probe') return probe(t, ctx);\n"


def has_fn(src, name):
    return re.search(r'function\s+' + name + r'\s*\(', src) is not None


def bump_major(version):
    parts = str(version).split('.')
    try:
        major = int(parts[0])
    except ValueError:
        major = 1
    return '%d.0' % (major + 1)


def build_snippet(action, src):
    if action == 'panel':
        body = PANEL_BRANCH
        if has_fn(src, 'probe'):
            body += PROBE_BRANCH
        return HEADER_PANEL.format(api=API_VERSION, body=body)
    if action == 'keysound':
        return HEADER_KEYSOUNDS.format(api=API_VERSION)
    return HEADER_TRANSFORM.format(api=API_VERSION)


def main():
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    dry = '--dry-run' in sys.argv
    rows = []
    for d in sorted(glob.glob(os.path.join(root, 'src', '*', 'plugin'))):
        mf = os.path.join(d, 'manifest.json')
        if not os.path.isfile(mf):
            continue
        with open(mf, encoding='utf-8') as f:
            man = json.load(f)
        pid = man.get('id')
        action = man.get('action')

        jsp = os.path.join(d, 'plugin.js')
        with open(jsp, encoding='utf-8') as f:
            src = f.read()

        if 'meng.invoke' in src:
            rows.append((pid, 'SKIP 已有 meng.invoke', ''))
            continue

        snippet = build_snippet(action, src)
        old_ver = man.get('version')
        new_ver = bump_major(old_ver)

        if not dry:
            with open(jsp, 'w', encoding='utf-8') as f:
                f.write(src.rstrip() + '\n' + snippet)
            man['version'] = new_ver
            man['apiVersion'] = API_VERSION
            with open(mf, 'w', encoding='utf-8') as f:
                json.dump(man, f, ensure_ascii=False, indent=2)
                f.write('\n')

        rows.append((pid, '%s -> %s' % (old_ver, new_ver), 'api=%d' % API_VERSION))

    width = max(len(r[0]) for r in rows) if rows else 10
    for pid, ver, api in rows:
        print('%-*s  %-16s %s' % (width, pid, ver, api))
    print('\n%d 个插件%s' % (len(rows), '（dry-run，未写盘）' if dry else '已迁移'))


if __name__ == '__main__':
    main()
