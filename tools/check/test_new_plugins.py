#!/usr/bin/env python3
# 插件冒烟测试：用 node 加载 plugin.js，模拟宿主调用 renderPanel，
# 校验返回结构合法、无异常。net 指令只检查形状，不真的联网。
import io
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(os.path.dirname(HERE))
ROOT = os.path.join(REPO_ROOT, 'src')

CASES = [
    ('music-keyboard', '默认26键', '', {'settings': {}}),
    ('music-keyboard', '9键电钢', '', {'settings': {'instrument': 'epiano', 'layout': '9', 'volume': '0.5'}}),
    ('music-keyboard', '非法音色回落', '', {'settings': {'instrument': 'bogus'}}),
    ('translate', '无输入', '', {'settings': {}, 'action': None}),
    ('translate', '谷歌首轮', 'hello world', {'settings': {'provider': 'google', 'target': 'zh-CN'}, 'action': None}),
    ('translate', '谷歌解析', 'hello', {'settings': {'provider': 'google', 'target': 'zh-CN'}, 'netResponses': [
        {'id': 't0', 'status': 200, 'body':
         '{"sentences":[{"trans":"\\u4f60\\u597d\\u4e16\\u754c","orig":"hello world"}],"src":"en"}'}]}),
    ('translate', '必应首轮', 'hello', {'settings': {'provider': 'edge', 'target': 'zh-CN'}, 'action': None}),
    ('translate', '必应解析', 'hello', {'settings': {'provider': 'edge', 'target': 'zh-CN'}, 'netResponses': [
        {'id': 't0', 'status': 200, 'body':
         '[{"detectedLanguage":{"language":"en","score":0.9},"translations":[{"text":"\\u4f60\\u597d","to":"zh-Hans"}]}]'}]}),
    ('translate', 'bilibili首轮', 'hello', {'settings': {'provider': 'bilibili', 'target': 'zh-CN'}, 'action': None}),
    ('translate', 'bilibili解析', 'hello', {'settings': {'provider': 'bilibili', 'target': 'zh-CN'}, 'netResponses': [
        {'id': 't0', 'status': 200, 'body':
         'data: {"choices":[{"delta":{"content":"\\u4f60"}}]}\n\n'
         'data: {"choices":[{"delta":{"content":"\\u597d"}}]}\n\n'
         'data: [DONE]\n'}]}),
    ('translate', '双语', 'hello', {'settings': {'provider': 'google', 'target': 'zh-CN', 'mode': 'bilingual'}, 'netResponses': [
        {'id': 't0', 'status': 200, 'body': '{"sentences":[{"trans":"\\u4f60\\u597d"}]}'}]}),
    ('translate', '报错429', 'hi', {'settings': {'provider': 'google'}, 'netResponses': [
        {'id': 't0', 'status': 429, 'body': '{"error":{"message":"rate limit"}}'}]}),
    ('translate', '非法引擎回落', 'hi', {'settings': {'provider': 'bogus'}, 'netResponses': [
        {'id': 't0', 'status': 200, 'body': '{"sentences":[{"trans":"ok"}]}'}]}),
    ('translate', 'DeepL无Key', 'hi', {'settings': {'provider': 'deepl'}, 'action': None}),
    ('translate', 'DeepL首轮', 'hi', {'settings': {'provider': 'deepl', 'deeplKey': 'fx123', 'target': 'zh-CN'}, 'action': None}),
    ('translate', 'DeepL解析', 'hi', {'settings': {'provider': 'deepl', 'deeplKey': 'fx123'}, 'netResponses': [
        {'id': 't0', 'status': 200, 'body': '{"translations":[{"text":"\\u4f60\\u597d"}]}'}]}),
    ('translate', 'DeepL额度尽', 'hi', {'settings': {'provider': 'deepl', 'deeplKey': 'fx123'}, 'netResponses': [
        {'id': 't0', 'status': 456, 'body': ''}]}),
    ('translate', 'Azure无Key', 'hi', {'settings': {'provider': 'azure'}, 'action': None}),
    ('translate', 'Azure解析', 'hi', {'settings': {'provider': 'azure', 'azureKey': 'k1'}, 'netResponses': [
        {'id': 't0', 'status': 200, 'body': '[{"translations":[{"text":"\\u4f60\\u597d","to":"zh-Hans"}]}]'}]}),
    ('translate', 'Azure区域错', 'hi', {'settings': {'provider': 'azure', 'azureKey': 'k1'}, 'netResponses': [
        {'id': 't0', 'status': 403, 'body': '{"error":{"code":401070}}'}]}),
    ('api-console', 'RSS解析', '', {'settings': {'endpoint': 'https://example.com/feed.xml'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': '<?xml version="1.0"?><rss version="2.0"><channel><title>测试订阅</title><item><title>第一篇</title><link>https://example.com/1</link><pubDate>Thu, 01 Jan 2026 00:00:00 GMT</pubDate><description><![CDATA[<p>这是<b>摘要</b>内容 &amp; 更多</p>]]></description></item><item><title>第二篇</title><link>https://example.com/2</link></item></channel></rss>'}]}),
    ('api-console', 'Atom解析', '', {'settings': {'endpoint': 'https://example.com/atom'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Atom源</title><entry><title>条目A</title><link href="https://example.com/a" rel="alternate"/><updated>2026-01-02T00:00:00Z</updated><summary>概要文本</summary></entry></feed>'}]}),
    ('api-console', '非feed回落JSON', '', {'settings': {'endpoint': 'https://api.example.com', 'pretty': 'true'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': '{"ok":true}'}]}),
    ('api-console', '空feed', '', {'settings': {'endpoint': 'https://example.com/f'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': '<rss version="2.0"><channel><title>空</title></channel></rss>'}]}),
    ('api-console', '图片URL', '', {'settings': {'endpoint': 'https://api.example.com/img'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': 'https://pics.example.com/photo.jpg'}]}),
    ('api-console', '图片base64', '', {'settings': {'endpoint': 'https://api.example.com/gen'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': 'iVBORw0KGgo' + 'A' * 300 + '=='}]}),
    ('api-console', '图片在JSON字段', '', {'settings': {'endpoint': 'https://api.example.com/draw'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': '{"created":1,"data":[{"url":"https://cdn.example.com/out.png"}]}'}]}),
    ('api-console', '视频链接', '', {'settings': {'endpoint': 'https://api.example.com/v'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': 'https://media.example.com/clip.mp4'}]}),
    ('api-console', '普通JSON不受影响', '', {'settings': {'endpoint': 'https://api.example.com/x', 'pretty': 'true'},
        'action': {'send': 1}, 'netResponses': [
        {'id': 'r', 'status': 200, 'body': '{"url":"https://example.com/page","text":"hi"}'}]}),
    ('api-console', '确认页', 'q', {'settings': {'endpoint': 'https://api.example.com/x', 'method': 'GET',
        'headers': '{"Content-Type":"application/json"}', 'queryFromEditor': 'true'}, 'action': None}),
    ('api-console', '响应JSON', 'q', {'settings': {'endpoint': 'https://a.b/c', 'method': 'GET', 'pretty': 'true'},
        'action': {'send': 1}, 'netResponses': [{'id': 'r', 'status': 200, 'body': '{"a":1,"b":[2,3]}'}]}),
    ('api-console', 'pickPath', 'q', {'settings': {'endpoint': 'https://a.b/c', 'method': 'GET',
        'pickPath': 'choices.0.message.content'}, 'action': {'send': 1},
        'netResponses': [{'id': 'r', 'status': 200, 'body': '{"choices":[{"message":{"content":"hi"}}]}'}]}),
    ('api-console', '坏headers', '', {'settings': {'endpoint': 'https://a.b/c', 'headers': '{bad'}, 'action': None}),
    ('dreamworks', '主菜单', '', {'settings': {}, 'action': None}),
    ('dreamworks', '金融子菜单', '', {'settings': {}, 'action': {'cmd': 'fx'}}),
    ('dreamworks', '汇率首轮', '', {'settings': {'currencyBase': 'CNY'}, 'action': {'cmd': 'fx', 'sub': 'rate'}}),
    ('dreamworks', '汇率结果', '', {'settings': {'currencyBase': 'CNY'}, 'action': {'cmd': 'fx', 'sub': 'rate'},
        'netResponses': [{'id': 'fx', 'status': 200, 'body':
            '{"result":"success","time_last_update_utc":"now","rates":{"USD":0.14,"EUR":0.13,"JPY":21.5}}'}]}),
    ('dreamworks', '币价结果', '', {'settings': {}, 'action': {'cmd': 'fx', 'sub': 'crypto'},
        'netResponses': [{'id': 'coin', 'status': 200, 'body':
            '{"bitcoin":{"usd":46913,"cny":313320,"usd_24h_change":1.234}}'}]}),
    ('dreamworks', '股价结果', '', {'settings': {'stockSymbols': 'AAPL'}, 'action': {'cmd': 'fx', 'sub': 'stock'},
        'netResponses': [{'id': 's0', 'status': 200, 'body':
            '{"chart":{"result":[{"meta":{"currency":"USD","symbol":"AAPL",'
            '"regularMarketPrice":341.43,"regularMarketChangePercent":-3.077}}]}}'}]}),
    ('dreamworks', '单位菜单', '', {'settings': {}, 'action': {'cmd': 'unit'}}),
    ('dreamworks', '长度', '', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '长度'}}),
    ('dreamworks', '温度', '', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '温度'}}),
    ('dreamworks', '数据', '', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '数据'}}),
    ('dreamworks', '天气单位', '', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '体积'}}),
    ('dreamworks', '单位点选·未选源', '100', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '长度'}}),
    ('dreamworks', '单位点选·已选源', '100', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '长度', 'from': '千米 km'}}),
    ('dreamworks', '单位点选·出结果', '100', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '长度', 'from': '千米 km', 'to': '英里 mi'}}),
    ('dreamworks', '单位点选·温度仿射', '100', {'settings': {}, 'action': {'cmd': 'unit', 'cat': '温度', 'from': '摄氏度 °C', 'to': '华氏度 °F'}}),
    ('dreamworks', '网页无URL', '', {'settings': {}, 'action': {'cmd': 'web'}}),
    ('dreamworks', '网页抓取门', 'https://example.com', {'settings': {}, 'action': {'cmd': 'web'}}),
    ('dreamworks', '天气搜索门', '北京', {'settings': {}, 'action': {'cmd': 'weather'}}),
    ('dreamworks', '网页抓取', '', {'settings': {}, 'action': {'cmd': 'web'}, 'netResponses': [
        {'id': 'web', 'status': 200, 'body':
         '<html><head><style>x{}</style></head><body><h1>Title</h1>'
         '<p>Hello&nbsp;world &amp; more</p><script>bad()</script></body></html>'}]}),
    ('dreamworks', '天气首轮', '北京', {'settings': {'weatherSource': 'open-meteo'}, 'action': {'cmd': 'weather', 'search': 1, 'source': 'open-meteo'}}),
    ('dreamworks', '天气结果', '北京', {'settings': {'weatherSource': 'open-meteo'}, 'action': {'cmd': 'weather', 'search': 1, 'source': 'open-meteo'},
        'netResponses': [
            {'id': 'geo', 'status': 200, 'body': '{"results":[{"name":"北京","latitude":39.9,"longitude":116.4}]}'},
            {'id': 'fc', 'status': 200, 'body':
             '{"timezone":"Asia/Shanghai","current":{"temperature_2m":5,'
             '"apparent_temperature":3,"relative_humidity_2m":40,'
             '"weather_code":0,"wind_speed_10m":10},'
             '"daily":{"time":["2026-12-11","2026-12-12"],'
             '"weather_code":[0,3],"temperature_2m_max":[7,6],'
             '"temperature_2m_min":[-2,-3]}}'}]}),
    ('dreamworks', '和风无Key', '北京', {'settings': {'weatherSource': 'hefeng'}, 'action': {'cmd': 'weather', 'search': 1, 'source': 'hefeng'}}),
    ('dreamworks', 'wttr结果', '上海', {'settings': {'weatherSource': 'wttr'}, 'action': {'cmd': 'weather', 'search': 1, 'source': 'wttr'},
        'netResponses': [{'id': 'wthr', 'status': 200, 'body':
            '{"current_condition":[{"temp_C":"5","FeelsLikeC":"3","weatherDesc":[{"value":"晴"}],'
            '"humidity":"40","windspeedKmph":"10"}],'
            '"nearest_area":[{"areaName":[{"value":"北京"}],"country":[{"value":"中国"}]}],'
            '"weather":[{"date":"2026-12-11","mintempC":"-2","maxtempC":"7"}]}'}]}),
    ('dreamworks', '未知命令', '', {'settings': {}, 'action': {'cmd': 'zzz'}}),
]

HARNESS = r'''
const fs = require('fs');
const pathMod = require('path');
const src = fs.readFileSync(process.argv[2], 'utf8');
const ctx = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const query = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
// 与宿主 ScriptPlugin.buildSource 一致：先把插件公共库拼在前面，再拼插件源码。
// 缺了这一步，插件里第一句 meng.invoke = ... 就直接 ReferenceError（meng is not defined）——
// 不是插件坏了，是 harness 少做了宿主那一半。公共库从 Kotlin 源码现抽，不抄副本。
let LIB = '';
try {
    LIB = require(pathMod.join(process.argv[5], 'tools', 'check', 'librt.js')).libSource();
} catch (e) {
    console.log(JSON.stringify({ok:false, err:'取不到插件公共库: '+e.message}));
    process.exit(0);
}
// 数据头：与宿主一致（rules.json / pinyin.json / data.json）
const dir0 = pathMod.dirname(process.argv[2]);
let dataHead = '';
['rules.json','pinyin.json','data.json'].forEach(function (f, i) {
    var gv = ['__RULES__','__PINYIN__','__DATA__'][i];
    var fp = pathMod.join(dir0, f);
    if (fs.existsSync(fp)) dataHead += 'var ' + gv + '=' + fs.readFileSync(fp, 'utf8') + ';\n';
});
let mod;
try {
    mod = new Function(LIB + '\n' + dataHead + src +
        '\n;return {invoke: (typeof meng!=="undefined" && meng && typeof meng.invoke==="function") ? meng.invoke : null,' +
        'ks: typeof keySounds!=="undefined"?keySounds:null};')();
} catch (e) {
    console.log(JSON.stringify({ok:false, err:'语法错误: '+e.message}));
    process.exit(0);
}
// 非面板插件（音乐键盘等）：宿主只调 keySounds 取映射表，没有面板入口，
// 所以验收点也不一样——要有映射、且每个键指向的文件真的在插件目录里。
if (!mod.invoke) {
    if (!mod.ks) { console.log(JSON.stringify({ok:false, err:'无 meng.invoke 也无 keySounds'})); process.exit(0); }
    try {
        let out = mod.ks(ctx);
        // 宿主契约：keySounds 返回 JSON 字符串（沙箱 call 只认字符串返回值）。
        // node 里直接拿对象也能测，这里两种形态都归一。
        if (typeof out === "string") { try { out = JSON.parse(out); } catch (e) { out = null; } }
        if (!out || !out.map) { console.log(JSON.stringify({ok:false, err:'keySounds 未返回 map（或返回的不是 JSON 字符串）'})); process.exit(0); }
        const keys = Object.keys(out.map);
        if (keys.length === 0) { console.log(JSON.stringify({ok:false, err:'map 为空'})); process.exit(0); }
        const path = require('path');
        const dir = path.dirname(process.argv[2]);
        const missing = [];
        for (const k of keys) {
            const f = out.map[k] && out.map[k].file;
            if (!f) { missing.push(k + ':无file'); continue; }
            if (!fs.existsSync(path.join(dir, f))) missing.push(k + ':' + f);
        }
        if (missing.length) { console.log(JSON.stringify({ok:false, err:'采样缺文件 '+missing.slice(0,3).join(',')})); process.exit(0); }
        console.log(JSON.stringify({ok:true, type:'keysound', len:keys.length}));
    } catch (e) {
        console.log(JSON.stringify({ok:false, err:'keySounds 异常: '+e.message}));
    }
    process.exit(0);
}
try {
    // 统一入口（插件接口 v5）：宿主只调 meng.invoke(payload)
    const out = mod.invoke({ action: 'panel', query: query, text: query, ctx: ctx });
    if (out === undefined || out === null) { console.log(JSON.stringify({ok:false, err:'返回空'})); process.exit(0); }
    var o = out;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { /* 保持字符串 */ } }
    if (o && typeof o === 'object') {
        const t = o.type || 'label';
        if (['label','grid','tabs','net'].indexOf(t) < 0) {
            console.log(JSON.stringify({ok:false, err:'未知节点类型 '+t}));
            process.exit(0);
        }
        if ((o.text || '').indexOf('面板错误') === 0) {
            console.log(JSON.stringify({ok:false, err:'插件自报: '+o.text}));
            process.exit(0);
        }
        console.log(JSON.stringify({ok:true, type:t, len:JSON.stringify(o).length}));
    } else {
        console.log(JSON.stringify({ok:true, type:'label', len:String(out).length}));
    }
} catch (e) {
    console.log(JSON.stringify({ok:false, err:'运行时异常: '+e.message}));
}
'''


def run_case(plugin_dir, name, query, ctx):
    path = os.path.join(ROOT, plugin_dir, 'plugin', 'plugin.js')
    if not os.path.isfile(path):
        return False, 'plugin.js 不存在'
    hp = '/tmp/_h.js'
    cp = '/tmp/_c.json'
    qp = '/tmp/_q.json'
    io.open(hp, 'w', encoding='utf-8').write(HARNESS)
    io.open(cp, 'w', encoding='utf-8').write(json.dumps(ctx))
    io.open(qp, 'w', encoding='utf-8').write(json.dumps(query))
    r = subprocess.run(['node', hp, path, cp, qp, REPO_ROOT], capture_output=True, text=True, timeout=60)
    lines = (r.stdout or '').strip().splitlines()
    if not lines:
        return False, 'node 无输出: ' + (r.stderr or '')[:200]
    try:
        return True, json.loads(lines[-1])
    except Exception:
        return False, '解析失败: ' + lines[-1][:200]


def main():
    total = 0
    failed = 0
    for plugin_dir, name, query, ctx in CASES:
        total += 1
        ok, res = run_case(plugin_dir, name, query, ctx)
        if not ok:
            failed += 1
            print('FAIL %-15s %-12s %s' % (plugin_dir, name, res))
        elif not res.get('ok'):
            failed += 1
            print('FAIL %-15s %-12s %s' % (plugin_dir, name, res.get('err')))
        else:
            print('  ok %-15s %-12s type=%-5s len=%s' % (
                plugin_dir, name, res.get('type'), res.get('len')))
    print('\n%d/%d 通过' % (total - failed, total))
    return 0 if failed == 0 else 1


if __name__ == '__main__':
    sys.exit(main())