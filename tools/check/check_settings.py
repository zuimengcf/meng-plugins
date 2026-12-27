#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""插件设置声明契约校验（宿主 PluginSetting / PluginSettingField 的镜像）。

宿主认的类型是封闭集合，插件写错一个字母不会报错，只会在设置页静默降级：
  - type="boolean" 会被当成未知 → 落到 Preference 默认行为，用户点开关没反应；
  - select 的 defaultValue 不在 options 里 → 摘要显示一个界面上选不到的值；
  - number 的 default 越过 min/max → 一进设置页就是非法态；
  - profiles 的 fields 少写一个 key → 用户编辑时少一个输入框，插件却按那个 key 取值。
  - manifest 声明了但 plugin.js 从不读 → 设置页给用户一个假旋钮。
  - plugin.js 读了但 manifest 没声明 → 宿主不会注入，读到 undefined，功能静默失效。
这些都属于「界面上看不出来，用起来处处别扭」，所以在此一次性扫完。
"""
import io, json, os, sys, re

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'src')
SETTING_TYPES = {'switch', 'select', 'text', 'number', 'profiles', 'dynamic', 'action'}
FIELD_TYPES = {'text', 'secret', 'select', 'multiline', 'datetime'}
# 宿主已实现的动作白名单（对应 PluginSettingPrefs.SUPPORTED_ACTIONS）。
# 与宿主那份必须一致：这里拦的是「插件请求了宿主没实现的动作」——
# 那种设置项点下去只会弹「不支持」，与其装完才发现，不如打包时就报错。
KNOWN_ACTIONS = {'ttsPreview', 'webviewLogin'}

# st.xxx 里 x 是数组/字符串方法，不是设置键。
JS_BUILTIN = set('''
push pop shift unshift slice splice map filter forEach concat join indexOf
lastIndexOf includes length replace split trim trimStart trimEnd toString keys
values entries hasOwnProperty sort reverse reduce reduceRight find findIndex some
every substr substring match matchAll test exec charAt charCodeAt toLowerCase
toUpperCase startsWith endsWith repeat padStart padEnd flat flatMap fill copyWithin
localeCompare normalize replaceAll at
'''.split())

# 有意读取的旧扁平键（升级兼容：老用户存储里还有旧值，插件把它当唯一的一条读）。
# barcode 的 logoRaw/bgImageRaw 是「存档位」内部状态：manifest 不声明，插件读到
# undefined 时有 st.logo 兜底，属于无害读。
LEGACY_OK = {
    'api-console': {'endpoint', 'method', 'headers', 'bodyTemplate'},
    'barcode': {'logoRaw', 'bgImageRaw'},
    # music-keyboard v2.2 把 layout 单选拆成 layout26/layout9 两个开关：
    # 老用户存储里只有 layout，读到它就按旧值把对应那块打开，否则升级后
    # 开关全落默认值，用户会以为设置被清了。
    'music-keyboard': {'layout'},
}

# 由宿主 Kotlin 直接读的设置键（插件脚本不读，但设置页上的旋钮是真生效的）。
# 名单对应 TtsAudioCommit / PluginPanelWindow / PluginSettingPrefs 里的 PluginHost.settingOf(...)。
HOST_CONSUMED = {
    'tts-voice': {'rate', 'pitch', 'oggExt', 'shareFallback',
                  # 发送/导出后清空输入框：宿主 TtsAudioCommit.deliver 成功后直接读，
                  # 插件 settings 型无脚本逻辑，只能登记在宿主侧。
                  'clearAfterSend',
                  # mtts 通道：宿主 TtsAudioCommit / MttsTtsClient 直接读这 5 个键，
                  # 插件不参与（settings 型无脚本逻辑），所以只能登记在宿主侧。
                  # ttsEngine 的取值：system / mtts / plugin:<id>（第三方 TTS 插件，
                  # 由宿主在设置页动态追加进选项，manifest 里不需要声明）。
                  'ttsEngine', 'mttsUrl', 'mttsEngine', 'mttsVoice', 'mttsToken',
                  # 系统音色：宿主 TtsAudioCommit.loadSystemVoice 读，PluginSettingPrefs
                  # 的 showSystemVoiceSetting 会用现拉的 getVoices() 列表渲染选择框。
                  'systemVoice',
                  # 试听:previewText 是试听文本，preview 是动作项本身（不存值、
                  # 不注入沙箱），两者都由 PluginSettingPrefs.runAction 直接读。
                  'previewText', 'preview'},
    'juxueli': {'shareFallback'},
    'stickers-tieba': {'shareFallback'},
    'barcode': {'shareFallback'},
    'dreamworks': {'shareFallback',
                   # 分享/直插时把说明文字写进剪贴板，由宿主 PluginPanelWindow
                   # 的 copyCaptionForShare 直接读（插件脚本不参与）。
                   'autoCopyCaption',
                   # 复制纯链接后台自动解析：宿主 ClipboardHook 读这个开关，插件不读
                   'autoParseClipboard',
                   # action 型设置：宿主 PluginSettingPrefs 的 webviewLogin 分支读
                   # defaultValue（登录 URL），插件脚本本身不读这两个键
                   'pixivLogin', 'pixivR18Setting'},
    'text-to-file': {'shareFallback'},
    # 「点图/分享时顺手把说明文字写进剪贴板」开关：三处触发点
    # （点图直插、单图分享、多图分享）全部收口到 PluginHost.autoCopyCaptionEnabled，
    # 插件脚本不参与，只能登记在宿主侧。
    'telebox': {'autoCopyCaption'},
    'api-console': {'autoCopyCaption'},
    # link-tools 的短链展开开关由宿主 Kotlin 直接读（ShortLinkResolver.SETTING_TOGGLE），
    # 插件脚本不参与——展开逻辑整个在宿主侧，插件只是声明 shortLink:true 并提供设置项。
    'link-tools': {'expandShortLink'},
}

errors, warns, checked = [], [], 0

def err(where, msg): errors.append('%s: %s' % (where, msg))
def warn(where, msg): warns.append('%s: %s' % (where, msg))

def refers(src, key):
    """插件源码是否引用过这个键（点号、方括号、字符串字面量都算）。"""
    if ('"%s"' % key) in src or ("'%s'" % key) in src:
        return True
    if re.search(r'[.\[]\s*["\']' + re.escape(key) + r'["\']', src):
        return True
    if re.search(r'\.' + re.escape(key) + r'\b', src):
        return True
    return False

def concat_ref(src, key):
    """slot1Logo 这类带序号的键常写成 "slot" + si + "Logo"，按前后缀字面量再找一次。"""
    m = re.match(r'^(\D*)(\d+)(\D*)$', key)
    if not m:
        return False
    pre, _, suf = m.groups()
    if not pre:
        return False
    has_pre = ('"%s"' % pre) in src or ("'%s'" % pre) in src
    if not has_pre:
        return False
    if not suf:
        return True
    return ('"%s"' % suf) in src or ("'%s'" % suf) in src

def check_option_default(where, opts, default):
    vals = [o.split('|')[0] for o in opts]
    if default and default not in vals:
        err(where, 'defaultValue=%r 不在 options %r 里' % (default, vals))
    if not opts:
        err(where, 'type=select 但 options 为空')
    for o in opts:
        if '|' in o and not o.split('|', 1)[1].strip():
            err(where, 'option %r 的标签段为空' % o)

def check_number(where, s):
    d = s.get('defaultValue', '0')
    try:
        dv = float(d)
    except (TypeError, ValueError):
        err(where, 'number 的 defaultValue=%r 不是数字' % d)
        return
    mn, mx, fl = s.get('min'), s.get('max'), s.get('float', False)
    if mn is not None and dv < mn: err(where, 'number default %s < min %s' % (dv, mn))
    if mx is not None and dv > mx: err(where, 'number default %s > max %s' % (dv, mx))
    if mn is not None and mx is not None and mn > mx: err(where, 'min %s > max %s' % (mn, mx))
    if not fl and dv != int(dv): err(where, 'number float=false 但 default %s 带小数' % dv)

def check_manifest(path):
    global checked
    rel = os.path.relpath(path, os.path.join(ROOT, '..'))
    try:
        m = json.load(io.open(path, encoding='utf-8'))
    except Exception as e:
        err(rel, 'JSON 解析失败: %s' % e); return
    pid = m.get('id') or m.get('name') or rel
    here = '%s[%s]' % (rel, pid)
    api = m.get('apiVersion', 1)
    if api not in (1, 2, 3, 4, 5):
        err(here, 'apiVersion=%r 宿主不认识' % api)
    seen = set()
    # 全部声明的键（含位置在后面的）：动态选项的占位可能引用后声明的项，
    # 逐项校验会误报「不是本插件声明的设置」。
    all_keys = {x.get('key') for x in (m.get('settings') or []) if isinstance(x, dict)}
    for i, s in enumerate(m.get('settings') or []):
        if not isinstance(s, dict):
            err(here, 'settings[%d] 不是对象' % i); continue
        k = s.get('key')
        if not k:
            err(here, 'settings[%d] 缺 key' % i); continue
        w = '%s settings[%s]' % (here, k)
        checked += 1
        if k in seen: err(w, 'key 重复')
        seen.add(k)
        if not s.get('label'): err(w, '缺 label（设置页会显示成空白行）')
        t = s.get('type', 'switch')
        if t not in SETTING_TYPES:
            err(w, 'type=%r 不在宿主集合 %r' % (t, sorted(SETTING_TYPES))); continue
        if t == 'select':
            check_option_default(w, s.get('options') or [], s.get('defaultValue', ''))
        elif t == 'number':
            check_number(w, s)
        elif t == 'switch':
            if str(s.get('defaultValue', 'false')).lower() not in ('true', 'false'):
                err(w, 'switch defaultValue=%r 只能是 true/false' % s.get('defaultValue'))
        elif t == 'profiles':
            fs = s.get('fields') or []
            if not fs:
                err(w, 'type=profiles 但没声明 fields（宿主无法渲染条目编辑器）')
            fkeys = set()
            for f in fs:
                fk = f.get('key')
                if not fk: err(w, 'field 缺 key'); continue
                fw = '%s field[%s]' % (w, fk)
                if fk in fkeys: err(fw, 'field key 重复')
                fkeys.add(fk)
                if not f.get('label'): err(fw, 'field 缺 label')
                ft = f.get('type', 'text')
                if ft not in FIELD_TYPES: err(fw, 'field type=%r 不在宿主集合' % ft)
                if ft == 'select':
                    fo = f.get('options') or []
                    if not fo: err(fw, 'field select 但 options 为空')
                    fd = f.get('defaultValue', '')
                    if fd and fd not in [o.split('|')[0] for o in fo]:
                        err(fw, 'field default %r 不在 options' % fd)
            # 列表里每一行得让人认得出是哪一条。宿主取「name 字段优先，否则第一个字段」
            # 当行名，所以这里也照同一条规则判：有 name 就行，没有的话第一个字段
            # 必须是能区分身份的文本（下拉/开关只能表达属性，几行会撞成同一个名字）。
            first = fs[0] if fs else {}
            if not any(f.get('key') == 'name' for f in fs):
                if first.get('key') == 'title' or first.get('type', 'text') in ('text', 'secret', 'multiline'):
                    pass  # 首字段本身就是内容，能区分
                elif first.get('type') in ('select', 'switch'):
                    err(w, 'profiles 首字段是 %r 属性，宿主会拿它当行名，列表里无法区分' % first.get('type'))
                else:
                    warn(w, 'profiles 没有 name 字段，宿主列表里每行无法区分')
        elif t == 'action':
            # 动作型：点一下执行一件事，不存值。
            # 动作名必须是宿主实现过并在白名单里登记过的，否则点了只会提示
            # 「宿主不认识」——插件以为加了功能，用户看到的是坏的设置项。
            act = s.get('action')
            if not act:
                err(w, 'type=action 但没声明 action（宿主不知道要执行什么）')
            elif act not in KNOWN_ACTIONS:
                err(w, 'action=%r 不在宿主白名单 %r 里' % (act, sorted(KNOWN_ACTIONS)))
        elif t == 'dynamic':
            of = s.get('optionsFrom')
            if not isinstance(of, dict):
                err(w, 'type=dynamic 但没声明 optionsFrom（宿主会退回手填）')
            else:
                if not of.get('url'):
                    err(w, 'optionsFrom 缺 url')
                if not of.get('valueField'):
                    warn(w, 'optionsFrom 没写 valueField（项是对象时会存整段 JSON）')
                tm = of.get('timeoutMs', 10000)
                if not isinstance(tm, (int, float)) or tm <= 0:
                    err(w, 'optionsFrom.timeoutMs=%r 非法' % tm)
                # 占位必须指向本插件已声明的设置，否则拼出来是空串 → 请求打歪
                for ph in re.findall(r'\{([A-Za-z_][A-Za-z0-9_]*)\}', of.get('url', '')):
                    if ph not in all_keys:
                        warn(w, 'optionsFrom.url 占位 {%s} 不是本插件声明的设置' % ph)
                for hk, hv in (of.get('headers') or {}).items():
                    if not isinstance(hv, str):
                        err(w, 'optionsFrom.headers[%s] 不是字符串' % hk)
                        continue
                    for ph in re.findall(r'\{([A-Za-z_][A-Za-z0-9_]*)\}', hv):
                        if ph not in all_keys:
                            warn(w, 'optionsFrom.headers[%s] 占位 {%s} 不是本插件声明的设置'
                                 % (hk, ph))
        if s.get('secret') and t in ('switch', 'number', 'profiles'):
            warn(w, 'secret 对 type=%s 无意义' % t)
        if s.get('multiline') and t in ('switch', 'number', 'profiles'):
            warn(w, 'multiline 对 type=%s 无意义' % t)
    js = os.path.join(os.path.dirname(path), 'plugin.js')
    if not os.path.exists(js):
        warn(here, '没有 plugin.js'); return
    src = io.open(js, encoding='utf-8').read()
    host_reads = HOST_CONSUMED.get(pid, set())
    for k in sorted(seen):
        if refers(src, k) or concat_ref(src, k) or k in host_reads: continue
        warn(here, 'manifest 声明了 %r 但没人读（插件不读、宿主的 HOST_CONSUMED 也没列）' % k)
    # 反向：读了没声明的 key → 宿主不注入，读到 undefined
    allow = LEGACY_OK.get(pid, set())
    # 只认「独立的 st.xxx」：前面不能紧贴标识符字符或点号。
    # 之前的写法 \bst\. 会把 m.st.b、last.st.code 这类**命名空间访问**也算进来——
    # text-to-file 里的 st 是正则匹配出的样式对象（p.st / m.st），与 ctx.settings
    # 毫无关系，于是报了 4 条 st.b / st.i / st.s / st.code 的假警告。
    # 检查器的意义是「挡住真的 undefined」，噪声多了就没人看警告了。
    for mm in re.finditer(r'(?<![\w.$])st\.([A-Za-z_][A-Za-z0-9_]*)', src):
        n = mm.group(1)
        if n in JS_BUILTIN or n in seen or n in allow: continue
        warn('%s' % here, 'plugin.js 读 st.%s 但 manifest 未声明（读到 undefined）' % n)

def main():
    if not os.path.isdir(ROOT):
        print('找不到 src/: %s' % ROOT); return 1
    names = sorted(os.listdir(ROOT))
    for n in names:
        p = os.path.join(ROOT, n, 'plugin', 'manifest.json')
        if os.path.exists(p): check_manifest(p)
    # test/ 下的自检套件不进 zip，但设置声明同样要被审计
    test_mf = os.path.join(ROOT, '..', 'test', 'plugin-selftest', 'plugin', 'manifest.json')
    if os.path.exists(test_mf):
        check_manifest(test_mf); names.append('test/plugin-selftest')
    print('扫描 %d 个插件，%d 条设置声明' % (len(names), checked))
    if errors:
        print('\n=== 错误 %d ===' % len(errors))
        for e in sorted(set(errors)): print('  x', e)
    if warns:
        print('\n=== 警告 %d ===' % len(warns))
        for w in sorted(set(warns)): print('  !', w)
    if not errors and not warns:
        print('全部符合宿主契约')
    return 1 if errors else 0

if __name__ == '__main__':
    sys.exit(main())
