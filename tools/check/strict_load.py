#!/usr/bin/env python3
# 模拟宿主 ScriptPlugin.buildSource()，在 strict mode 下验证整条 JS 链。
# 目的：复现「所有插件面板渲染失败」的两个 ReferenceError。
import json
import os
import re
import subprocess

MENG = '/data/data/com.ai.assistance.operit/files/workspace/输入法/meng'
PKG = '/data/data/com.ai.assistance.operit/files/workspace/输入法/plugin-packages'
KT = os.path.join(MENG, 'app/src/main/java/org/fcitx/fcitx5/android/plugin/PluginRuntimeLib.kt')


def lib_source():
    s = open(KT, encoding='utf-8').read()
    head = 'val SOURCE: String = """'
    i = s.index(head) + len(head)
    j = s.index('""".trimIndent()', i)
    body = s[i:j]
    ver = re.search(r'const val VERSION = (\d+)', s)
    body = body.replace('$VERSION', ver.group(1) if ver else '1')
    # trimIndent: 去首尾空行 + 按最短缩进左移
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


# 从 ScriptPlugin.kt 里把 wrap 段逐行抽出来（与 Kotlin 侧保持一致）
SP = os.path.join(MENG, 'app/src/main/java/org/fcitx/fcitx5/android/plugin/ScriptPlugin.kt')


def wrap_source():
    s = open(SP, encoding='utf-8').read()
    start = s.index('if (manifest.action == "panel" || PluginHook.Tts in manifest.hooks) {')
    end = s.index('return sb.toString()', start)
    seg = s[start:end]
    out = []
    for ln in seg.split('\n'):
        m = re.search(r'"((?:[^"\\]|\\.)*)"\s*\+?\s*$', ln.strip())
        if ln.strip().startswith('"') and m:
            lit = m.group(1)
            out.append(lit.replace('\\n', '\n').replace('\\"', '"'))
    return ''.join(out)


def build(plugin_id):
    # '../test/xxx' 表示 test/ 下的自检套件（不进 zip，但同样要过严格加载）
    sub = plugin_id if plugin_id.startswith('test') else os.path.join('src', plugin_id)
    pdir = os.path.join(PKG, sub, 'plugin')
    js = open(os.path.join(pdir, 'plugin.js'), encoding='utf-8').read()
    man = json.load(open(os.path.join(pdir, 'manifest.json'), encoding='utf-8'))
    src = lib_source() + '\n' + js
    if man.get('action') == 'panel' or 'Tts' in (man.get('hooks') or []):
        src += wrap_source()
    return src, man


def check_strict(plugin_id):
    src, man = build(plugin_id)
    path = '/tmp/strict_%s.js' % plugin_id.replace('/', '_')
    # 模拟 JS_EVAL_FLAG_STRICT：整段加 use strict
    open(path, 'w', encoding='utf-8').write('"use strict";\n' + src)
    r = subprocess.run(['node', '--check', path], capture_output=True, text=True)
    if r.returncode != 0:
        return False, 'SYNTAX: ' + r.stderr.strip().split('\n')[0]
    runner = '''
const vm=require('vm'),fs=require('fs');
const src=fs.readFileSync('%s','utf8');
const c=vm.createContext({JSON:JSON,Math:Math,Date:Date,String:String,Number:Number,
  Object:Object,Array:Array,isFinite:isFinite,encodeURIComponent:encodeURIComponent,
  decodeURIComponent:decodeURIComponent,parseInt:parseInt,parseFloat:parseFloat});
try{ vm.runInContext(src,c,{timeout:15000}); }catch(e){ console.log('LOAD_FAIL '+e.message); process.exit(2); }
try{
  const p=vm.runInContext('__meng_probe__()',c);
  const out=vm.runInContext('__meng_dispatch__("", JSON.stringify({settings:{},layoutVersion:1}))',c);
  console.log('OK probe='+p+' out='+(typeof out)+' len='+(out?String(out).length:0));
}catch(e){ console.log('RUN_FAIL '+e.message); process.exit(3); }
''' % path
    open('/tmp/_runner.js', 'w', encoding='utf-8').write(runner)
    r2 = subprocess.run(['node', '/tmp/_runner.js'], capture_output=True, text=True)
    out = (r2.stdout or '').strip()
    if r2.returncode != 0 or 'FAIL' in out:
        return False, out or r2.stderr.strip()
    return True, out


if __name__ == '__main__':
    ids = sorted(d for d in os.listdir(os.path.join(PKG, 'src'))
                 if os.path.isfile(os.path.join(PKG, 'src', d, 'plugin', 'plugin.js')))
    # test/ 下的自检套件不进 zip，但严格加载同样要过
    if os.path.isfile(os.path.join(PKG, 'test', 'plugin-selftest', 'plugin', 'plugin.js')):
        ids.append('test/plugin-selftest')
    bad = 0
    for pid in ids:
        ok, msg = check_strict(pid)
        if not ok:
            bad += 1
        print(('  OK  ' if ok else ' FAIL ') + pid.ljust(20) + msg[:110])
    print('---')
    print('%d 个插件，%d 个失败' % (len(ids), bad))
