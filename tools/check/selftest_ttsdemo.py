#!/usr/bin/env python3
# 测试套件自身的验证：注入不同形态的 ctx，确认断言会真的失败/通过。
#
# 【为什么需要这个】一个自检工具最坏的失败模式是「永远全绿」——
# 它比没有自检更糟，因为人会相信它。所以这里故意构造坏数据，
# 确认每条断言在数据不对时确实会翻红。
import json
import os
import re
import subprocess

MENG = '/data/data/com.ai.assistance.operit/files/workspace/输入法/meng'
PKG = '/data/data/com.ai.assistance.operit/files/workspace/输入法/plugin-packages'
KT = os.path.join(MENG, 'app/src/main/java/org/fcitx/fcitx5/android/plugin/PluginRuntimeLib.kt')
SP = os.path.join(MENG, 'app/src/main/java/org/fcitx/fcitx5/android/plugin/ScriptPlugin.kt')


def lib_source():
    s = open(KT, encoding='utf-8').read()
    head = 'val SOURCE: String = """'
    i = s.index(head) + len(head)
    j = s.index('""".trimIndent()', i)
    body = s[i:j]
    ver = re.search(r'const val VERSION = (\d+)', s)
    body = body.replace('$VERSION', ver.group(1) if ver else '1')
    lines = body.split('\n')
    if lines and not lines[0].strip():
        lines.pop(0)
    if lines and not lines[-1].strip():
        lines.pop()
    ind = -1
    for ln in lines:
        if not ln.strip():
            continue
        n = len(ln) - len(ln.lstrip())
        ind = n if ind < 0 or n < ind else ind
    if ind < 0:
        ind = 0
    return '\n'.join(ln[ind:] if ln.strip() else '' for ln in lines)


def wrap_source():
    s = open(SP, encoding='utf-8').read()
    start = s.index('if (manifest.action == "panel" || PluginHook.Tts in manifest.hooks) {')
    end = s.index('return sb.toString()', start)
    out = []
    for ln in s[start:end].split('\n'):
        m = re.search(r'"((?:[^"\\]|\\.)*)"\s*\+?\s*$', ln.strip())
        if ln.strip().startswith('"') and m:
            out.append(m.group(1).replace('\\n', '\n').replace('\\"', '"'))
    return ''.join(out)


def build(pid):
    pdir = os.path.join(PKG, 'test', pid, 'plugin')
    js = open(os.path.join(pdir, 'plugin.js'), encoding='utf-8').read()
    man = json.load(open(os.path.join(pdir, 'manifest.json'), encoding='utf-8'))
    src = lib_source() + '\n' + js
    if man.get('action') == 'panel' or 'Tts' in (man.get('hooks') or []):
        src += wrap_source()
    return src


RUNNER = '''
const vm = require('vm'), fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');
const ctxIn = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const c = vm.createContext({
  JSON, Math, Date, String, Number, Object, Array, isFinite,
  encodeURIComponent, decodeURIComponent, parseInt, parseFloat
});
try { vm.runInContext(src, c, { timeout: 20000 }); }
catch (e) { console.log('LOAD_FAIL ' + e.message); process.exit(2); }
try {
  const out = vm.runInContext(
    '__meng_dispatch__("", ' + JSON.stringify(JSON.stringify(ctxIn)) + ')', c);
  console.log(out);
} catch (e) { console.log('RUN_FAIL ' + e.message); process.exit(3); }
'''

# 只取断言对象：让插件自己在面板外把 case 数组吐出来。
# 这样验证的是断言本身，而不是渲染出来的文字。
DUMPER = '''
const vm = require('vm'), fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');
const ctxIn = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const c = vm.createContext({
  JSON, Math, Date, String, Number, Object, Array, isFinite,
  encodeURIComponent, decodeURIComponent, parseInt, parseFloat
});
vm.runInContext(src, c, { timeout: 20000 });
// 【必须把真实设置传进去】这些 check* 函数都通过 cfg(ctx) 读 ctx.settings；
// 传空对象会让它们全部走「默认/关闭」分支，于是测出来的是默认值而不是被验证的配置。
c.__settings = ctxIn.settings || {};
const all = vm.runInContext(`
  (function(){
    var ctx = { settings: __settings, layoutVersion: 1, config: { settings: __settings } };
    return {
      tf: checkTransform(ctx),
      pr: checkPairRules(ctx),
      ks: checkKeySounds(ctx),
      tt: checkTts(ctx),
      pb: probeCases(ctx, false)
    };
  })()
`, c);
console.log(JSON.stringify(all));
'''


def run(pid, ctx_obj, script_body):
    src = build(pid)
    p = '/tmp/selftest_%s.js' % pid
    open(p, 'w', encoding='utf-8').write('"use strict";\n' + src)
    cp = '/tmp/selftest_ctx.json'
    open(cp, 'w', encoding='utf-8').write(json.dumps(ctx_obj, ensure_ascii=False))
    rp = '/tmp/selftest_runner.js'
    open(rp, 'w', encoding='utf-8').write(script_body)
    r = subprocess.run(['node', rp, p, cp], capture_output=True, text=True)
    return r.stdout.strip(), r.returncode


DEFAULTS = {
    'pairTest': 'true', 'pairSymbols': '()和[]',
    'soundTest': 'false', 'soundBase': 'C3',
    'transformMode': 'echo', 'probeTarget': 'https://www.baidu.com',
    'ttsText': '这是插件接口测试套件',
    'baseUrl': 'http://127.0.0.1:8080', 'engine': 'microsoft',
    'voice': '', 'token': '',
}


def find(cases, cid):
    for c in cases:
        if c['id'] == cid:
            return c
    return None


if __name__ == '__main__':
    pid = 'plugin-selftest'
    fails = 0

    # ===== 场景 A：正常 ctx，面板应能渲染 =====
    ctx_ok = {
        'settings': DEFAULTS,
        'layoutVersion': 1,
        'input': {'query': '测试输入'},
        'config': {'settings': DEFAULTS},
    }
    out, rc = run(pid, ctx_ok, RUNNER)
    if rc != 0 or not out.startswith('{'):
        print('FAIL 场景A：正常 ctx 下面板未返回 UI 树：', out[:200])
        fails += 1
    else:
        node = json.loads(out)
        tabs = node.get('tabs') or []
        print('OK   场景A：面板渲染成功，%d 个页签，标签=%s'
              % (len(tabs), [t.get('label') for t in tabs]))
        # 总览页第一格应该是汇总行
        cells = tabs[0]['body']['cells']
        print('     总览首行：' + str(cells[0]['text'])[:60])

    # ===== 场景 B：断言函数本身是否有效 =====
    out, rc = run(pid, ctx_ok, DUMPER)
    if rc != 0:
        print('FAIL 场景B：断言 dump 失败：', out[:300])
        fails += 1
    else:
        g = json.loads(out)
        tf, pr, ks, tt = g['tf'], g['pr'], g['ks'], g['tt']
        # 正常设置下 transform 四条应全通过
        bad = [c for c in tf if c['ok'] is False]
        print(('OK   ' if not bad else 'FAIL ') + '场景B：transform 正常设置下 %d 条通过' % (len(tf) - len(bad)))
        if bad:
            fails += 1
            print('     意外失败：', [(c['id'], c['got']) for c in bad])

        # pairRules 在 pairTest=true 时应交出 2 对
        shp = find(pr, 'pr-shape')
        print(('OK   ' if shp['ok'] else 'FAIL ') + '场景B：pairRules 交表 %s' % shp['got'])
        if not shp['ok']:
            fails += 1

        # keySounds 关闭时应跳过而非失败
        ksr = find(ks, 'ks-run')
        print(('OK   ' if ksr['ok'] is True else 'FAIL ') + '场景B：keySounds 关闭时返回 null → %s' % ksr['got'])
        if ksr['ok'] is not True:
            fails += 1

        # tts 应给出 http 地址
        pro = find(tt, 'tt-proto')
        print(('OK   ' if pro['ok'] else 'FAIL ') + '场景B：tts 协议 %s' % pro['got'][:40])
        if not pro['ok']:
            fails += 1

    # ===== 场景 C：注入坏设置，断言必须翻红 =====
    bad_settings = dict(DEFAULTS)
    bad_settings['transformMode'] = 'upper'   # 让 echo 分支走不到
    bad_settings['pairSymbols'] = '()'        # 只有一对
    bad_settings['baseUrl'] = 'ftp://x'       # 非 http 协议
    ctx_bad = {'settings': bad_settings, 'layoutVersion': 1,
               'input': {'query': ''}, 'config': {'settings': bad_settings}}
    out, rc = run(pid, ctx_bad, DUMPER)
    if rc != 0:
        print('FAIL 场景C：dump 失败：', out[:300])
        fails += 1
    else:
        g = json.loads(out)
        pro = find(g['tt'], 'tt-proto')
        if pro['ok'] is False:
            print('OK   场景C：坏协议被识别 → %s' % pro['got'][:40])
        else:
            print('FAIL 场景C：ftp:// 地址没有被判为失败（自检失灵）')
            fails += 1

        # pairSymbols 改成 () 后应交 1 对
        shp = find(g['pr'], 'pr-shape')
        if '1' in shp['got']:
            print('OK   场景C：pairSymbols=() 时交 1 对 → %s' % shp['got'])
        else:
            print('FAIL 场景C：符号档位切换没反映到表里 → %s' % shp['got'])
            fails += 1

    # ===== 场景 D：缺 layoutVersion 与分层，probe 应报失败 =====
    ctx_flat = {'settings': DEFAULTS}   # 没有 layoutVersion、没有 config 组
    out, rc = run(pid, ctx_flat, RUNNER)
    if rc != 0 or not out.startswith('{'):
        print('FAIL 场景D：无分层 ctx 下面板崩溃：', out[:200])
        fails += 1
    else:
        node = json.loads(out)
        cells = node['tabs'][0]['body']['cells']
        txt = '\n'.join(str(c['text']) for c in cells)
        if '失败' in txt:
            # 找出具体失败项
            m = re.search(r'✗ [^\n]+', txt)
            print('OK   场景D：无分层 ctx 被识别为异常 → %s' % (m.group(0)[:60] if m else '（有失败项）'))
        else:
            print('FAIL 场景D：无 layoutVersion 却没有报失败（自检失灵）')
            fails += 1

    # ===== 场景 E：联网自检应返回可被宿主解析的 net 指令 =====
    # 【为什么单独测这个】net 指令形状错了，宿主会静默当成「UI 树」去渲染，
    # 结果是面板里出现一个空白页——比报错难查得多。这里按 NetForwarder.parseDirective
    # 的规则（type=net、requests 数组、url 必须 http/https、最多 8 条）逐条校验。
    ctx_net = dict(ctx_ok)
    ctx_net['action'] = {'selfCheck': True}
    out, rc = run(pid, ctx_net, RUNNER)
    if rc != 0:
        print('FAIL 场景E：net 指令返回失败：', out[:300])
        fails += 1
    else:
        try:
            node = json.loads(out)
        except Exception as e:
            print('FAIL 场景E：net 指令不是合法 JSON：', out[:200])
            fails += 1
            node = None
        if node is not None:
            ok = True
            if node.get('type') != 'net':
                print('FAIL 场景E：type 应为 net，实为 %s' % node.get('type'))
                ok = False
            reqs = node.get('requests')
            if not isinstance(reqs, list) or not (1 <= len(reqs) <= 8):
                print('FAIL 场景E：requests 应为 1..8 条数组，实为 %s' % reqs)
                ok = False
            else:
                r0 = reqs[0]
                u = r0.get('url', '')
                if not (u.startswith('http://') or u.startswith('https://')):
                    print('FAIL 场景E：url 必须是 http/https，实为 %s' % u)
                    ok = False
                if not r0.get('id'):
                    print('FAIL 场景E：缺 id（宿主用它对齐回喂结果）')
                    ok = False
            if ok:
                print('OK   场景E：net 指令可被宿主解析 → type=net, %d 条请求, url=%s'
                      % (len(reqs), reqs[0]['url'][:40]))
                if node.get('waiting'):
                    print('     等待文案：%s' % node['waiting'])
            else:
                fails += 1

    # ===== 场景 F：已有 netResponses 时不应再发指令（否则无限循环）=====
    ctx_looped = dict(ctx_ok)
    ctx_looped['action'] = {'selfCheck': True}
    ctx_looped['netResponses'] = [{'id': 'selfcheck', 'status': 200, 'body': 'ok'}]
    ctx_looped['cache'] = {'settings': DEFAULTS,
                           'netResponses': [{'id': 'selfcheck', 'status': 200, 'body': 'ok'}]}
    out, rc = run(pid, ctx_looped, RUNNER)
    if rc != 0:
        print('FAIL 场景F：回喂后渲染失败：', out[:300])
        fails += 1
    else:
        try:
            node = json.loads(out)
            if node.get('type') == 'net':
                print('FAIL 场景F：已有 netResponses 仍返回 net 指令 → 会无限循环')
                fails += 1
            else:
                print('OK   场景F：回喂后正常渲染 UI 树（type=%s），未再发请求' % node.get('type'))
                # 并且 net 项应显示拿到了结果
                txt = '\n'.join(str(c['text']) for c in node['tabs'][0]['body']['cells'])
                if 'net' in txt or 'HTTP 200' in txt:
                    print('     net 项已出现真实结果')
        except Exception as e:
            print('FAIL 场景F：输出不是合法 JSON：', out[:200])
            fails += 1

    print('---')
    print('场景检查：%d 项失败' % fails)
    raise SystemExit(1 if fails else 0)