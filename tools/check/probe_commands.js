#!/usr/bin/env node
/**
 * 命令行为探针：把每条命令真跑一遍，抓出「敲下去之后用户看到什么」。
 *
 * 【为什么需要这个】查命令表只能回答「有哪些名字」，回答不了用户真正想知道的事：
 *   - 敲 `.汇率` 是直接出结果，还是先进一个菜单让你选？
 *   - 这条命令需要参数吗？不给参数会怎样？
 *   - 结果是一个数、一段文本、还是一张图？
 *   - 它到底打不打得开（有些命令只是声明了，面板里其实没这一页）。
 * 这些问题只能靠真跑一遍来答。所以本脚本对每条命令跑「空参」与「示例参」两种
 * 输入，把渲染出的面板摊平成「标题 + 前几行文字」，据此归类行为。
 *
 * 输出 JSON 给 gen_command_list.py 用，不直接生成文档 —— 文档格式归文档脚本管。
 *
 * 用法：node tools/check/probe_commands.js [--json]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const { libSource } = require('./librt');

// 宿主 ScriptPlugin.buildSource 里那段 wrapper：panel/probe 的返回值要 stringify
const WRAP = "\nif (typeof __meng_panel_wrap__ === 'undefined') {\n" +
  "  __meng_panel_wrap__ = 1;\n" +
  "  if (meng && typeof meng.invoke === 'function') {\n" +
  "    var __meng_orig_invoke__ = meng.invoke;\n" +
  "    meng.invoke = function(payload) {\n" +
  "      var r = __meng_orig_invoke__(payload);\n" +
  "      if (payload && (payload.action === 'panel' || payload.action === 'probe') &&\n" +
  "          r !== null && typeof r === 'object') return JSON.stringify(r);\n" +
  "      return r;\n" +
  "    };\n" +
  "  }\n" +
  "}";

const REPLACE = '\uE000REPLACE\uE000';
const ACTION = '\uE002ACTION\uE002';
const SETTING = '\uE003SETTING\uE003';
const IMG = '\uE001IMAGE\uE001';
const FILE = '\uE005FILE\uE005';
// 宿主认的指令名（插件返回 {type:'net',...} 之类，由宿主执行后重渲染）。
// 只列这些，不能拿「有没有 type 字段」当判据——面板节点也有 type。
const DIRECTIVES = new Set(['net', 'export', 'store', 'settings', 'openurl']);

// 每条命令的示例参数：用来探「带着真内容时落到哪一页」。
// 只给明显需要输入的命令填，填空面板的命令（贴纸、艺术字）不给，否则会误判。
const SAMPLES = {
  // telebox
  calc: '1+1', pangu: '用iPhone拍照', b64encode: '你好', b64decode: '5L2g5aW9',
  urlencode: '你好世界', urldecode: '%E4%BD%A0', rev: '你好世界', mode: 'b 文本',
  yinglish: '今天真高兴', httpcat: '404', jupai: '你好世界',
  bizhi: '风景', zpr: '原神', javdb: 'ABP-123', bin: '622202',
  rate: 'USD CNY 100', ip: '8.8.8.8', quote: '小王', weather: '北京',
  // 【这些命令不读参数，就别塞示例】cosplay / epic / news / moyu 的首帧
  // 无论带什么都发同一个请求（随机页 / 固定接口）。给它们填示例参，探针会
  // 制造出一个「带参和不带参不一样」的假象——尤其 cosplay 的首帧本来就随机
  // 取页码，连跑两次 URL 都不同，会被误读成「参数生效了」。
  // hitokoto 的 a 是分类码，属于真参数，保留在下面单独说明。
  hitokoto: 'a',
  // dreamworks
  '梦工厂': '', '金融': '', '单位': '', '网页': 'https://example.com',
  '天气预报': '北京', '解析': 'https://www.pixiv.net/artworks/123456',
  '推文': '1234567890', '梦工厂壁纸': '', '汇率换算': '', '币价': '', '股价': '',
  // ai-assistant
  '问': '杭州天气', '搜': '杭州天气',
  // 其它需要输入的单命令插件
  '接口': '你好', '码': '你好', '符号': '你好', '词典': '静夜思',
  '短语': '你好', '导出': '你好', '待办': '开会 30分钟', '翻译': '你好',
  '万象': '', '橘雪莉': '', '表情': '',
};

/** 把面板树摊平成「这段文字」，用于判断用户看到了什么 */
function flatten(node, acc) {
  acc = acc || [];
  if (!node || typeof node !== 'object') return acc;
  if (typeof node.text === 'string' && node.text.trim()) acc.push(node.text.trim());
  if (typeof node.title === 'string' && node.title.trim()) acc.push('[' + node.title.trim() + ']');
  if (Array.isArray(node.tabs)) {
    for (const t of node.tabs) {
      if (t && t.title) acc.push('<' + t.title + '>');
      flatten(t && t.body, acc);
    }
  }
  if (Array.isArray(node.cells)) {
    for (const c of node.cells) {
      // 图片格子没有 text，但用户明明看到了东西。
      // 不把「有图」算成内容，贴纸类面板会被报成「0 行空面板」，
      // 与实际（一屏 93 张缩略图）完全相反。
      if (c && c.image) acc.push('[图 ' + c.image + ']');
      flatten(c, acc);
    }
  }
  if (Array.isArray(node.rows)) for (const r of node.rows) flatten(r, acc);
  return acc;
}

/** 统计格子的提交方式分布 —— 说明「点一下会发生什么」 */
function commitKinds(node, acc) {
  acc = acc || { replace: 0, action: 0, setting: 0, image: 0, file: 0, other: 0 };
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node.tabs)) for (const t of node.tabs) commitKinds(t && t.body, acc);
  if (Array.isArray(node.cells)) {
    for (const c of node.cells) {
      if (!c) continue;
      // 图片格子不需要 commit 就是可点的：渲染器对 image 格子直接挂
      // 「点按 → 提交图片」的点击器（见 PluginPanelRenderer 的图片分支）。
      // 只看 commit 会把整屏贴纸报成「不可点」，与实际相反。
      if (c.image) acc.image++;
      const cm = String(c.commit || '');
      if (!cm) continue;
      if (cm.startsWith(REPLACE)) acc.replace++;
      else if (cm.startsWith(ACTION)) acc.action++;
      else if (cm.startsWith(SETTING)) acc.setting++;
      else if (cm.startsWith(IMG)) acc.image++;
      else if (cm.startsWith(FILE)) acc.file++;
      else acc.other++;
    }
  }
  return acc;
}

function loadPlugin(dirName) {
  const dir = path.join(SRC, dirName, 'plugin');
  const mfPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(mfPath)) return null;
  const man = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  const jsPath = path.join(dir, 'plugin.js');
  if (!fs.existsSync(jsPath)) return null;

  let head = '';
  for (const [file, gv] of [['rules.json', '__RULES__'], ['pinyin.json', '__PINYIN__'],
    ['data.json', '__DATA__']]) {
    const p = path.join(dir, file);
    if (fs.existsSync(p)) head += 'var ' + gv + '=' + fs.readFileSync(p, 'utf8') + ';\n';
  }
  const ctx = vm.createContext({});
  try {
    vm.runInContext(libSource(), ctx, { filename: dirName + '/lib' });
    vm.runInContext(head + fs.readFileSync(jsPath, 'utf8'), ctx, { filename: dirName + '/plugin.js' });
    vm.runInContext(WRAP, ctx, { filename: dirName + '/wrap' });
  } catch (e) {
    return { manifest: man, error: e.message };
  }
  // 宿主每次渲染都会把插件目录里的图片名喂进 ctx.images（见 ScriptPlugin 的
  // injectImages）。不注入的话，贴纸类插件画出来就是 0 格空面板，
  // 我们会把「探针环境缺数据」误判成「命令坏了」。
  const images = fs.readdirSync(dir)
    .filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f))
    .sort();

  return { manifest: man, ctx, dir, images };
}


function render(plugin, cmdAction, cmd, typed, arg) {
  // 走宿主真实的桥接函数，而不是直接 call meng.invoke。
  // 【为什么】宿主引擎 call(name) 只取全局同名属性、不解析点路径，所以它调的
  // 一直是 __meng_dispatch__(firstArg, ctxObj)。这里仿它同一套参数，探出来的
  // 行为才和用户真的敲下去一致；直接调 meng.invoke 会绕过 action 默认值与
  // ctx 归一化，探到的就是另一条路。
  plugin.ctx.__first__ = arg || '';
  plugin.ctx.__ctxobj__ = {
    __action__: 'panel',
    settings: {},
    env: { pkg: 'com.test' },
    // 素材清单：不注入的话贴纸类插件渲染为空
    images: plugin.images || [],
    cmd: cmd || '',
    cmdAction: cmdAction || '',
    cmdTyped: typed || '',
    arg: arg || '',
    argv: (arg || '').split(/\s+/).filter(Boolean),
  };
  let out;
  try {
    out = vm.runInContext('__meng_dispatch__(__first__, __ctxobj__)', plugin.ctx);
  } catch (e) {
    return { error: e.message };
  }
  if (typeof out === 'string') {
    try { out = JSON.parse(out); } catch (e) { return { raw: out }; }
  }
  // 【指令型返回】插件首帧常常不画面板，而是给宿主一条指令，由宿主执行后
  // 带着结果重新调一次。把它当「空面板」是误判：用户敲下去其实是有反应的，
  // 只是那一步要走网络 / 要落盘，探针环境里做不到。
  //
  // 【判据必须限定在已知指令名上】面板节点本身也有 type 字段
  // （label / grid / tabs / image）。早先这里写成「有 type 就算指令」，
  // 于是正常的 grid 面板被当成指令，贴纸包的 93 张图被报成「0 行空面板」——
  // 正好把要修的问题反向制造了一遍。
  if (out && typeof out === 'object' && DIRECTIVES.has(out.type)) {
    return { directive: out.type, detail: out };
  }
  return { tree: out };
}

const out = [];
for (const dirName of fs.readdirSync(SRC).sort()) {
  const plugin = loadPlugin(dirName);
  if (!plugin) continue;
  const man = plugin.manifest;
  const entry = {
    id: man.id, name: man.name, action: man.action, version: man.version,
    commands: [], error: plugin.error || null,
  };
  if (plugin.error) { out.push(entry); continue; }

  const cmdPath = path.join(plugin.dir, 'commands.json');
  if (!fs.existsSync(cmdPath)) { out.push(entry); continue; }
  const raw = JSON.parse(fs.readFileSync(cmdPath, 'utf8'));
  const cmds = raw.commands || raw;

  for (const c of cmds) {
    const main = c.name;
    // 示例参优先取 hint 里写明的；没写则按动作名查表。
    // 【为什么必须有这张表】空参渲染只能看到「首屏」，看不出两条命令
    // 是不是真的分叉。只有带着真内容进去，才能验证 action 有没有被插件用上。
    // 表里没有的命令就不猜（宁可标「未测」也不编一个假输入）。
    const hintSample = (c.hint && c.hint.match(/示例[:：]\s*(\S+)/)) ? RegExp.$1 : '';
    const sample = hintSample || SAMPLES[main] || '';
    const probes = [{ arg: '', label: '空参' }];
    // 有 hint 里带示例就用它，否则不给示例参（宁可说「未测」也不编）
    if (sample) probes.push({ arg: sample, label: '示例 ' + sample });

    const results = [];
    for (const p of probes) {
      const r = render(plugin, c.action || '', main, main, p.arg);
      if (r.error) { results.push({ probe: p.label, error: r.error }); continue; }
      if (r.raw !== undefined) { results.push({ probe: p.label, nonJson: String(r.raw).slice(0, 80) }); continue; }
      if (r.directive !== undefined) {
        // 指令型：不是空面板，是「要先让宿主跑一步」
        var urls = [];
        try {
          var reqs = (r.detail && r.detail.requests) || [];
          urls = reqs.map(function (x) { return x && x.url; }).filter(Boolean);
        } catch (e) {}
        // 【必须连请求体一起记】只记 url 不够：`.问` 与 `.搜` 打的是同一个
        // api.deepseek.com，区别全在 body 的 system prompt 里。只比 url 会把
        // 「真的分叉了」判成「没分叉」，正好反过来。
        var sigs2 = [];
        try {
          var reqs2 = (r.detail && r.detail.requests) || [];
          sigs2 = reqs2.map(function (x) {
            var b = x && x.body;
            if (b && typeof b === 'object') b = JSON.stringify(b);
            b = b ? String(b) : '';
            return (x && x.method || 'GET') + ' ' + (x && x.url || '') + ' ' + b.slice(0, 400);
          });
        } catch (e) {}
        results.push({ probe: p.label, directive: r.directive, urls: urls, reqs: sigs2 });
        continue;
      }
      const texts = flatten(r.tree);
      const kinds = commitKinds(r.tree);
      // 【同一命令再跑一次，看内容稳不稳】`crazy4` / `diss` / `hitokoto` 这类
      // 每次渲染随机抽一条文案。它们的首行天然每次都不同，于是文档里那一列
      // 「空参会看到」就成了随机值——`gen_command_list.py --check` 会永远报
      // 「文档过期」，而实际上文档与代码完全一致，只是探针自己不稳定。
      // 稳定下来才有意义：把 volatile 标出来，生成器就能用占位代替具体文案。
      const r2 = render(plugin, c.action || '', main, main, p.arg);
      const volatileContent = !r2.error && r2.raw === undefined && r2.tree !== undefined &&
        JSON.stringify(flatten(r2.tree)) !== JSON.stringify(texts);
      results.push({
        probe: p.label,
        arg: p.arg,
        lineCount: texts.length,
        volatile: volatileContent,
        head: texts.slice(0, 4),
        tail: texts.slice(-2),
        clickable: kinds.replace + kinds.action + kinds.setting + kinds.image + kinds.file + kinds.other,
        kinds: kinds,
      });
    }
    entry.commands.push({
      name: main, aliases: c.aliases || [], action: c.action || '',
      label: c.label || main, hint: c.hint || '', probes: results,
    });
  }
  out.push(entry);
}

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(out, null, 2));
} else {
  for (const p of out) {
    console.log('\n== ' + p.id + ' (' + p.name + ') action=' + p.action + (p.error ? ' ERROR ' + p.error : ''));
    for (const c of p.commands) {
      console.log('  .' + c.name + ' [' + c.action + '] ' + c.label);
      for (const r of c.probes) {
        if (r.error) { console.log('    ' + r.probe + ': 抛错 ' + r.error); continue; }
        if (r.nonJson) { console.log('    ' + r.probe + ': 非 JSON ' + r.nonJson); continue; }
        if (r.directive) { console.log('    ' + r.probe + ': 指令 ' + r.directive + ' ' + (r.urls || []).join(',')); continue; }
        console.log('    ' + r.probe + ': ' + r.lineCount + ' 行 · ' +
          r.clickable + ' 可点 · 首行=' + JSON.stringify((r.head || [])[0] || ''));
      }
    }
  }
}