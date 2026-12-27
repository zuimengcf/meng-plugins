# -*- coding: utf-8 -*-
"""把「命令逐条行为」写进 src/命令与功能.md 的标记区间。
【为什么要合并探针】只列名字回答不了用户真正想知道的事：
「敲下去会看到什么、要不要带参数、结果落在哪」。
探针（tools/check/probe_commands.js）把每条命令真跑一遍，这里把它的输出
翻译成人话，一起写进文档。
【为什么写进 命令与功能.md 而不是单独一份】命令表就是「插件能干什么」的一部分。
早先它单独输出成 docs/快捷命令清单.md，于是「命令」这件事有了两份文档：
手写的用途说明在一处、实测行为在另一处，谁也不知道该看哪份，而且会各自漂移。
现在只有一份文档，生成器只负责其中一个标记区间。
【为什么要标出「未区分」】探针发现有些插件声明了多条命令却没读 ctx.cmdAction，
导致不同命令进的是同一个首屏。这不是文档问题、是插件问题，但用户会先撞上它，
所以文档必须把它标出来，而不是假装每条命令都有自己的页。
"""
import glob
import io
import json
import os
import re
import subprocess

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, '..', 'src')
# 【为什么写进 命令与功能.md 而不是单独一份】命令表就是「插件能干什么」的一部分。
# 早先它单独输出成 docs/快捷命令清单.md，于是「命令」这件事有了两份文档：
# 手写的用途说明在 命令与功能.md，实测行为在 快捷命令清单.md，谁也不知道该看哪份，
# 而且两份会各自漂移。现在只有一份文档，生成器只负责其中一个标记区间。
OUT = os.path.join(SRC, '命令与功能.md')
BEGIN = '<!-- BEGIN:COMMANDS 本节由 tools/gen_command_list.py 生成，请勿手改 -->'
END = '<!-- END:COMMANDS -->'
PROBE = os.path.join(ROOT, 'check', 'probe_commands.js')


def load_probe():
    """跑探针，拿每条命令的真实渲染结果。失败就返回空表（文档退化为纯条列）。"""
    try:
        raw = subprocess.run(
            ['node', PROBE, '--json'],
            cwd=os.path.join(ROOT, '..'),
            capture_output=True, text=True, timeout=240,
        )
        if raw.returncode != 0 or not raw.stdout.strip():
            print('[warn] probe 失败，文档将不含行为说明')
            return {}
        data = json.loads(raw.stdout)
    except Exception as e:
        print('[warn] probe 异常 %s' % e)
        return {}
    table = {}
    for p in data:
        for c in p.get('commands') or []:
            table[(p['id'], c['name'])] = c
    return table


def behaviour(probe):
    """把探针结果翻译成「用户会看到什么」+「点按效果」，两段都来自实测。

    判据只认实测事实，不做业务猜测：
      - 返回指令（net/export）→ 宿主先跑一步再回来，不是空面板
      - 空参页里有「先在输入框…」「示例：」这类引导语 → 需要参数
      - 图片格子 → 用户看到的是图，说几张
      - 空参 0 行 → 才是真的空
    """
    if not probe or not probe.get('probes'):
        return None, None
    empty = probe['probes'][0]
    if 'error' in empty:
        return '打开就报错：%s' % empty['error'], None
    if 'nonJson' in empty:
        return '返回的不是面板（%s…）' % empty['nonJson'][:40], None

    # 指令型：插件首帧返回「去帮我发个请求」之类，宿主跑完再调一次。
    # 用户体感是「打开就给出内容」，所以这里说清楚它先干了什么。
    if empty.get('directive'):
        kind = empty['directive']
        urls = empty.get('urls') or []
        if kind == 'net':
            host = urls[0].split('/')[2] if urls else '网络'
            return '打开即联网（%s），拿到结果后出内容' % host, '先请求后渲染'
        return '返回指令「%s」，由宿主执行后再渲染' % kind, '先执行后渲染'

    head = empty.get('head') or []
    lines = empty.get('lineCount') or 0
    joined = ' '.join(head)
    pics = [h for h in head if h.startswith('[图 ')]

    need_arg = any(k in joined for k in (
        '先在输入框', '在输入框里', '在输入框粘贴', '输入框为空', '请先在输入框',
        '示例：', '例：', '直接试', '粘贴链接', '输入城市名',
    ))
    # 【随机内容必须先判，且不写行数】`crazy4` / `diss` 每次抽一条不同长度的语录。
    # 早先写成 `if volatile and lines <= 4`，于是抽到 5 行就落到下一个分支输出「5 行」，
    # 而 --check 每次重跑都会重抽一次 —— 文档一会儿是「一个小页」一会儿是「5 行」，
    # 校验时红时绿。不是文档过期，是文档里记着一个本来就每次都变的值。
    # 现在只要是随机的，就只说明「随机」，绝不掺行数与文案。
    volatile = empty.get('volatile')
    if volatile:
        what = '一个小页（内容是随机的，每次不同）'
    elif pics and len(pics) >= max(3, lines // 2):
        what = '铺开 %d 张图' % len(pics)
    elif need_arg:
        what = '先在输入框打字，否则只看到提示'
    elif lines >= 20:
        what = '列出 %d 行可选项' % lines
    elif lines == 0:
        what = '空面板（这条命令缺前置条件）'
    elif lines <= 4:
        what = '一个小页：「%s」' % (head[0] if head else '无文字')
    else:
        what = '%d 行，首行「%s」' % (lines, head[0] if head else '')

    kinds = empty.get('kinds') or {}
    forms = []
    if kinds.get('replace'):
        forms.append('上屏')
    if kinds.get('action'):
        forms.append('下钻')
    if kinds.get('setting'):
        forms.append('改设置')
    if kinds.get('image'):
        forms.append('发图')
    if kinds.get('file'):
        forms.append('发文件')
    return what, ('/'.join(forms) if forms else '只读')


def _denoise(req):
    """抹掉请求体里的「读的时候正好几点」，否则重复检测会被时间骗过去。

    ai-assistant 的 system prompt 第一行是「当前时间：2026年12月16日 星期…」。
    两条命令是先后跑的，只要跨越分钟边界，body 就天然不同 —— 检测器会把
    「其实走同一套逻辑」的真问题判成「已分叉」，也就是假阴性。
    时分秒不是用户能看出的区别，比之前必须洗掉。
    """
    if not isinstance(req, str):
        return req
    req = re.sub(r'当前时间[：:][^"\\\\]*', '当前时间：<T>', req)
    req = re.sub(r'\\d{4}年\\d{1,2}月\\d{1,2}日[^"\\\\]*', '<DATE>', req)
    return req


def signature(probe):
    """判断「多条命令是不是进了同一个页」。

    判据分两种命令，各用各的最严标准：

    1. 有示例参的命令 → 比**示例参**下的渲染结果。
       空参时没内容可处理，多条命令回落同一首屏是合理的（`.问` 没内容可问、
       `.搜` 没词可搜，当然都回首页）。真正的问题是「连带了内容都还落在同一页」，
       那才说明 action 没被用上。

    2. 没有示例参的命令 → 比**空参**下的渲染结果。
       这批（`crazy4`/`help`/`epic`/`news`/`moyu`/梦工厂各页…）本来就不读参数，
       空参首屏就是用户敲下去看到的全部。早先这里直接 return None 让它们退出
       检测，等于对「一整批不读参数的命令」完全没查重。
    """
    if not probe or not probe.get('probes'):
        return None
    ps = probe['probes']
    # 有示例参就用示例参，否则退回空参（不是放弃检测）
    e = ps[1] if len(ps) > 1 else ps[0]
    if 'error' in e or 'nonJson' in e:
        return None
    if e.get('directive'):
        # 【指令型要连请求体一起比】早先只比指令名，于是所有联网命令都成了
        # ('directive','net') 这一个签名，`.网页`/`.天气预报`/`.解析` 被报「进同一页」
        # ——其实它们打的是三个完全不同的接口。signature 的职责是「用户能不能
        # 看出区别」，同一个 net 打不同接口、或同接口带不同参数，用户当然看得出。
        reqs = e.get('reqs') or []
        return ('directive', e.get('directive'), tuple(_denoise(r) for r in reqs))
    return (e.get('lineCount'), tuple(e.get('head') or []))


def splice(block, total_cmds, total_names):
    """把生成的命令节写进 命令与功能.md 的标记区间。
    【为什么用标记而不是整文件重写】这份文档绝大部分是手写内容（17 个插件的功能、
    设置项、踩过的坑），生成器只应该管命令那一块。整文件重写等于把 1300 行手写内容
    交给一个只会拼表格的脚本保管，任何一次疏忽都会静默删掉几节。
    标记缺失时直接报错——宁可不写，也不能默默新建一份把原文冲掉。
    """
    if not os.path.isfile(OUT):
        raise SystemExit('[FAIL] 找不到 %s' % OUT)
    cur = io.open(OUT, encoding='utf-8').read()
    i = cur.find(BEGIN)
    j = cur.find(END)
    if i < 0 or j < 0 or j < i:
        raise SystemExit(
            '[FAIL] %s 里缺少命令标记区  '
            '需要一行 %r 与一行 %r，生成器只改这两行之间的内容。'
            % (OUT, BEGIN, END))
    fresh = cur[:i + len(BEGIN)] + '\n\n' + block + '\n' + cur[j:]
    if fresh != cur:
        io.open(OUT, 'w', encoding='utf-8').write(fresh)
    print('wrote %s（命令节）' % OUT)
    print('命令 %d 条 / 写法 %d 个' % (total_cmds, total_names))

def main():
    probes = load_probe()
    rows = []
    total_cmds = total_names = 0

    for pid_dir in sorted(glob.glob(os.path.join(SRC, '*'))):
        mf = os.path.join(pid_dir, 'plugin', 'manifest.json')
        if not os.path.isfile(mf):
            continue
        manifest = json.load(io.open(mf, encoding='utf-8'))
        pid = manifest.get('id', os.path.basename(pid_dir))
        name = manifest.get('name', pid)
        cmd_path = os.path.join(pid_dir, 'plugin', 'commands.json')
        cmds = []
        if os.path.isfile(cmd_path):
            raw = json.load(io.open(cmd_path, encoding='utf-8'))
            cmds = raw['commands'] if isinstance(raw, dict) else raw
        if manifest.get('action') != 'panel':
            rows.append((pid, name, None, None, {}))
            continue
        if not cmds:
            rows.append((pid, name, [], 0, {}))
            continue
        n = sum(1 + len(c.get('aliases') or []) for c in cmds)
        total_cmds += len(cmds)
        total_names += n
        sigs = {}
        for c in cmds:
            s = signature(probes.get((pid, c['name'])))
            if s is not None:
                sigs.setdefault(s, []).append(c['name'])
        dup = [v for v in sigs.values() if len(v) > 1]
        rows.append((pid, name, cmds, n, {'dup': dup}))

    out = []
    w = out.append
    w('## 命令逐条行为')
    w('')
    w('> 本节由 `plugin-packages/tools/gen_command_list.py` 生成：')
    w('> 条列表来自各插件的 `commands.json`，**行为说明来自把命令真跑一遍的探针**')
    w('> （`tools/check/probe_commands.js`）。请勿手改本文件。')
    w('')
    w('## 敲命令会发生什么')
    w('')
    w('输入框里打 `.`（或 `/`、中文句号 `。`），紧跟命令名，可选带参数：')
    w('')
    w('```')
    w('.calc 1+1      → 面板直接显示 2，再点一下送进输入框')
    w('.天气预报      → 只给提示「先在输入框输入城市名」')
    w('.天气预报 北京  → 出北京这几天的天气')
    w('.汇率换算      → 列出币种让你挑，不用背格式')
    w('```')
    w('')
    w('**带不带参数落到的页不一样**。下面每条命令都标了「空参会看到什么」，')
    w('就是让你知道打到一半会不会卡住。')
    w('')
    w('#### 匹配规则')
    w('')
    w('| 规则 | 说明 |')
    w('|---|---|')
    w('| 首字符必须是字母或 `_` | `.5`、`...`、`/` 不算命令（避免误吞小数与省略号） |')
    w('| 大小写不敏感 | `.Calc` 等于 `.calc` |')
    w('| 全等匹配 | `.calc2` 不会命中 `calc` |')
    w('| 同一名称被两个插件声明 | **双方都不响应**，宿主会点名冲突的插件 |')
    w('| 别名不算独立命令 | 一条命令几个写法，指向同一页 |')
    w('')
    w('#### 「点按效果」那一列怎么读')
    w('')
    w('| 值 | 点一下会发生什么 |')
    w('|---|---|')
    w('| 上屏 | 内容直接进输入框 |')
    w('| 下钻 | 面板换一页（点「北京」看该城市详情） |')
    w('| 改设置 | 开关翻转，面板立即重画 |')
    w('| 发图 / 发文件 | 图或文件交给当前 App（贴纸、二维码） |')
    w('| 只读 | 没有可点的格子，纯粹看内容 |')
    w('')
    w('### 总览')
    w('')
    w('| 插件 | 名称 | 命令 | 写法 |')
    w('|---|---|---|---|')
    for pid, name, cmds, n, _ in rows:
        if cmds is None:
            w('| `%s` | %s | — | — |' % (pid, name))
        elif not cmds:
            w('| `%s` | %s | 0 | 0 |' % (pid, name))
        else:
            w('| `%s` | %s | %d | %d |' % (pid, name, len(cmds), n))
    w('')
    w('合计：**%d 条命令 / %d 个写法**。' % (total_cmds, total_names))
    w('')
    w('> `—` 是非面板型插件（`action` 不是 `panel`）。命令是「打开面板某一页」的入口，')
    w('> 没有面板就没有可打开的页，所以它们不参与路由。')
    w('')

    for pid, name, cmds, n, meta in rows:
        if not cmds:
            continue
        w('---')
        w('')
        w('### %s（`%s`）' % (name, pid))
        w('')
        w('%d 条命令 / %d 个写法。' % (len(cmds), n))
        for group in meta.get('dup') or []:
            w('')
            w('> ⚠️ **%s 目前落在同一个首屏**：插件声明了不同的 `action`，'
              % ' / '.join('`.%s`' % g for g in group))
            w('> 但入口没读 `ctx.cmdAction`，所以敲哪个都打开同一个首页。')
            w('> 功能都在，只是命令没起到「直达某一页」的作用。')
        w('')
        w('| 命令 | 别名 | 说明 | 空参会看到 | 点按效果 |')
        w('|---|---|---|---|---|')
        for c in cmds:
            main = c.get('name', '')
            aliases = c.get('aliases') or []
            label = c.get('label') or main
            hint = (c.get('hint') or '').strip()
            al = ' '.join('`%s`' % a for a in aliases) if aliases else '—'
            what, effects = behaviour(probes.get((pid, main)))
            if what is None:
                what, effects = '（探针未覆盖）', '—'
            desc = ('%s<br>%s' % (label, hint)) if hint else label
            w('| `.%s` | %s | %s | %s | %s |' % (main, al, desc, what, effects))
        w('')

    w('---')
    w('')
    w('### 命令在 commands.json 里长什么样')
    w('')
    w('一条命令在 `commands.json` 里是一个对象，别名是它自己的字段——')
    w('**不是一个别名一个对象**。这样改名、停用、冲突检测都能一次作用在整条命令上：')
    w('')
    w('```json')
    w('{')
    w('  "commands": [')
    w('    {')
    w('      "name": "calc",')
    w('      "aliases": ["c", "算"],')
    w('      "action": "calc",')
    w('      "label": "计算器",')
    w('      "hint": "四则运算、括号、百分号"')
    w('    }')
    w('  ]')
    w('}')
    w('```')
    w('')
    w('| 字段 | 作用 |')
    w('|---|---|')
    w('| `name` | 主名。详情页显示、改名/停用的主键都用它 |')
    w('| `aliases` | 其余写法。与主名路由等价，指向同一 `action` |')
    w('| `action` | 交给插件的动作名，宿主原样透传（`ctx.cmdAction`）。'
      '**插件要读它才能跳到对应页** |')
    w('| `label` | 详情页显示的名字；留空显示 `name` |')
    w('| `hint` | 一句话说明；留空不显示 |')
    w('')
    w('宿主对名字形状有要求：首字符字母或 `_`，其后字母/数字/`_`/`-`。')
    w('不合规的名字会被丢掉并在插件详情页提示——那种名字用户根本敲不中。')

    splice('\n'.join(out) + '\n', total_cmds, total_names)


def check():
    """--check：算出本该写入的命令节，与文件里现有的那份逐字节比对。"""
    import tempfile
    global OUT
    real = OUT
    cur = io.open(real, encoding='utf-8').read() if os.path.isfile(real) else ''
    i = cur.find(BEGIN)
    j = cur.find(END)
    if i < 0 or j < 0 or j < i:
        print('[FAIL] %s 里缺少命令标记区' % real)
        return 1
    have = cur[i + len(BEGIN):j].strip('\n')
    tmp = os.path.join(tempfile.gettempdir(), 'cmdlist_check.md')
    io.open(tmp, 'w', encoding='utf-8').write(
        'x\n' + BEGIN + '\n\n<!--BLOCK-->\n' + END + '\n')
    OUT = tmp
    try:
        import contextlib
        with contextlib.redirect_stdout(io.StringIO()):
            main()
        full = io.open(tmp, encoding='utf-8').read()
    finally:
        OUT = real
        if os.path.isfile(tmp):
            os.remove(tmp)
    a = full.index(BEGIN) + len(BEGIN)
    b = full.index(END)
    want = full[a:b].strip('\n')
    if have == want:
        print('[ok] src/命令与功能.md 的命令节与命令表一致')
        return 0
    print('[FAIL] src/命令与功能.md 的命令节已过期，请重新运行 gen_command_list.py')
    return 1


if __name__ == '__main__':
    import sys
    if '--check' in sys.argv:
        sys.exit(check())
    main()