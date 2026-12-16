#!/usr/bin/env node
/**
 * 面板交互审计：把每个插件 renderPanel 真跑起来，遍历它给出的所有可点格子。
 *
 * 【为什么需要这个】设置能不能改，不看 manifest 写得漂亮，而看用户点下去之后：
 *   1. 这一轮的 commit 是不是合法的面板格子字段（写错字段名 → 宿主不渲染点击区域）；
 *   2. commit 里写的设置键在不在这插件的白名单里（不在 → 宿主播 Toast 拒掉，
 *      用户看到的就是「点了没反应」）；
 *   3. 把 commit 当下一轮 action 送回来，会不会抛出异常或返回空面板；
 *   4. 面板结构是否踩了渲染器范围（cols 1~12、span ≤ cols、type 只认 label/grid/tabs）。
 * 这四项都是「静态读代码看不出来、上手一点就露馅」的那类问题。
 */
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..', '..', 'src');
var SETTINGS = '\uE003SETTING\uE003';
var ACTION = '\uE002ACTION\uE002';
// 宿主认的 commit 前缀全集（PluginPanelWindow.Companion + PluginPanelRenderer）。
// 增删必须同步那边，否则这里会把合法前缀当拼错。
var PREFIXES = [
  '\uE000REPLACE\uE000',  // 整段替换输入框
  '\uE000EXPORT\uE000',   // 通用导出
  '\uE001',                // 旧图前缀（保留）
  '\uE002ACTION\uE002',   // 重渲染
  '\uE003SETTING\uE003',  // 写设置
  '\uE004KEYS\uE004',     // 按键注入
  '\uE006IMGDATA\uE006',  // 图片直插
  '\uE007IMPORT\uE007',   // 拉图选择器（识图用）
  '\uE008STORE\uE008',    // 插件存储
  '\uE009LUADICT\uE009',  // Rime lua 搬运
  '\uE00AACT\uE00A',      // fcitx action
  '\uE00BCODE\uE00B',     // 码制
  '\uE00CRAW\uE00C',      // 原字节回填
  '\uE00DASSET\uE00D',    // 素材导入
  '\uE00ESOUND\uE00E',    // 音效
  '\uE00FOPENURL\uE00F',  // 外链
  '\uE011TODOFORM\uE011'  // 表单小窗
];
// 插件内部附加字段：宿主忽略未知字段，所以这些不会出毛病，列出以免误报。
// sig = art-symbols 用来判断「同一个模板套不同名字」，只在插件自己内部传。
var PLUGIN_EXTRA_FIELDS = new Set(['sig']);
var MAX_STATES = 120;      // 每个插件最多探多少个状态（防爆炸）
var MAX_DEPTH = 3;         // BFS 深度

var errs = [], warns = [], stats = { plugins: 0, states: 0, cells: 0, clickable: 0, writes: 0 };

function err(w, m) { errs.push(w + ': ' + m); }
function warn(w, m) { warns.push(w + ': ' + m); }

var CELL_FIELDS = new Set(['text', 'commit', 'span', 'color', 'image', 'imageHeight',
  'imageUrl', 'imageData', 'imageExt', 'webviewUrl', 'webviewHeight']);

function settingKeys(manifest) {
  var s = new Set();
  (manifest.settings || []).forEach(function (x) { if (x && x.key) s.add(x.key); });
  return s;
}

function auditPanel(panel, where, allowedKeys) {
  if (!panel || typeof panel !== 'object') { err(where, 'renderPanel 返回非对象'); return; }
  var t = panel.type;
  if (panel.text != null) {
    // 纯文本面板
  } else if (t === 'tabs') {
    if (!Array.isArray(panel.tabs) || !panel.tabs.length) { err(where, 'type=tabs 但 tabs 为空'); return; }
    panel.tabs.forEach(function (tab, i) {
      if (!tab || typeof tab !== 'object') { err(where, 'tabs[' + i + '] 不是对象'); return; }
      if (!tab.label) err(where, 'tabs[' + i + '] 缺 label（标签页会是空白）');
      if (!tab.body) err(where, 'tabs[' + i + '] 缺 body');
      else auditBody(tab.body, where + ' tabs[' + i + ']', allowedKeys);
    });
    if (panel.activeTab != null && typeof panel.activeTab !== 'string') {
      err(where, 'activeTab 应为字符串（渲染器按 label 匹配）');
    }
  } else if (t === 'grid') {
    auditBody(panel, where, allowedKeys);
  } else if (t === 'net') {
    if (!Array.isArray(panel.requests) || !panel.requests.length) err(where, 'type=net 但 requests 为空');
    if (panel.tabs) auditPanel({ type: 'tabs', tabs: panel.tabs }, where + ' net.tabs', allowedKeys);
  } else {
    err(where, '顶层 type=' + JSON.stringify(t) + ' 渲染器不认识（会让面板空白）');
  }
}

function auditBody(body, where, allowedKeys) {
  if (!body || typeof body !== 'object') { err(where, 'body 不是对象'); return; }
  var t = body.type || 'label';
  if (t === 'label') { if (body.text == null) err(where, 'label 缺 text'); return; }
  if (t === 'tabs') { auditPanel({ type: 'tabs', tabs: body.tabs }, where, allowedKeys); return; }
  if (t !== 'grid') { err(where, 'body type=' + JSON.stringify(t) + ' 渲染器不认识'); return; }
  var cols = body.cols == null ? 6 : Number(body.cols);
  if (!(cols >= 1 && cols <= 12)) err(where, 'grid.cols=' + body.cols + ' 超出渲染器范围 1~12');
  var cells = body.cells;
  if (!Array.isArray(cells)) { err(where, 'grid 缺 cells 数组'); return; }
  stats.cells += cells.length;
  cells.forEach(function (c, i) {
    var cw = where + ' cells[' + i + ']';
    if (!c || typeof c !== 'object') { err(cw, '不是对象'); return; }
    Object.keys(c).forEach(function (k) {
      if (CELL_FIELDS.has(k) || PLUGIN_EXTRA_FIELDS.has(k)) return;
      // 未知字段宿主会直接忽略，不会报错，只会让「作者以为设了、实际没生效」。
      warn(cw, '字段 ' + JSON.stringify(k) + ' 渲染器不读，会被忽略');
    });
    var span = c.span == null ? 1 : Number(c.span);
    if (!(span >= 1 && span <= cols)) err(cw, 'span=' + c.span + ' 超出 1~' + cols);
    if (c.text == null && c.imageUrl == null && c.imageData == null && c.image == null && c.webviewUrl == null) {
      err(cw, '格子没有任何内容（text/image/imageUrl/imageData/webviewUrl 全空）');
    }
    if (typeof c.text === 'string' && c.text === '') warns.push(cw + ': 空格子 text=""（占位可以，但确认是有意的）');
    if (c.color != null && !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(String(c.color))) {
      err(cw, 'color=' + JSON.stringify(c.color) + ' 不是 #RRGGBB，渲染器会退化成文字格');
    }
    if (c.commit != null && typeof c.commit !== 'string') err(cw, 'commit 不是字符串');
    if (typeof c.commit === 'string' && c.commit) {
      stats.clickable++;
      auditCommit(c.commit, cw, allowedKeys);
    }
  });
}

function auditCommit(commit, where, allowedKeys) {
  if (commit.indexOf(SETTINGS) === 0) {
    var body = commit.slice(SETTINGS.length);
    var o;
    try { o = JSON.parse(body); } catch (e) { err(where, 'SETTINGS 载荷不是 JSON: ' + body.slice(0, 80)); return; }
    if (!o || !Array.isArray(o.set) || !o.set.length) { err(where, 'SETTINGS 载荷缺 set 数组'); return; }
    o.set.forEach(function (it) {
      stats.writes++;
      if (!it || !it.key) { err(where, 'SETTINGS set 项缺 key'); return; }
      if (it.value === undefined || it.value === null) { err(where, 'SETTINGS ' + it.key + ' 的 value 为空'); return; }
      if (!allowedKeys.has(it.key)) {
        err(where, 'SETTINGS 写 ' + JSON.stringify(it.key) + ' 但 manifest 未声明 → 宿主播「设置被拒」，用户点了没反应');
      }
      if (typeof it.value === 'object') err(where, 'SETTINGS ' + it.key + ' 的 value 是对象（宿主只存字符串）');
    });
    return;
  }
  if (commit.indexOf(ACTION) === 0) {
    var b2 = commit.slice(ACTION.length);
    try { JSON.parse(b2); } catch (e) { err(where, 'ACTION 载荷不是 JSON: ' + b2.slice(0, 80)); }
    return;
  }
  for (var i = 0; i < PREFIXES.length; i++) {
    if (commit.indexOf(PREFIXES[i]) === 0) return;
  }
  // 普通 commit = 直接上屏的文本。含私有区字符基本是拼错了前缀。
  if (/[\uE000-\uF8FF]/.test(commit)) {
    var codes = [];
    for (var j = 0; j < Math.min(commit.length, 4); j++) {
      var ch = commit.charCodeAt(j);
      if (ch >= 0xE000 && ch <= 0xF8FF) codes.push('U+' + ch.toString(16).toUpperCase());
    }
    err(where, 'commit 含私有区字符 ' + codes.join(',') + ' 但不是已知前缀（前缀拼错？）: ' +
      JSON.stringify(commit.slice(0, 20)));
  }
}

function loadPlugin(dir) {
  var pdir = path.join(ROOT, dir, 'plugin');
  var mp = path.join(pdir, 'manifest.json');
  var jp = path.join(pdir, 'plugin.js');
  if (!fs.existsSync(mp)) return null;
  var manifest = JSON.parse(fs.readFileSync(mp, 'utf8'));
  var out = { id: manifest.id || dir, dir: dir, manifest: manifest, rp: null, ks: null };
  if (!fs.existsSync(jp)) return out;
  var js = fs.readFileSync(jp, 'utf8');
  try {
    out.mod = new Function(js + '\nreturn {renderPanel: typeof renderPanel === "function" ? renderPanel : null,' +
      ' keySounds: typeof keySounds === "function" ? keySounds : null};')();
  } catch (e) {
    err('src/' + dir, 'plugin.js 语法错误: ' + e.message);
    return out;
  }
  out.rp = out.mod.renderPanel;
  out.ks = out.mod.keySounds;
  return out;
}

function walk(pl) {
  var allowed = settingKeys(pl.manifest);
  var where0 = 'src/' + pl.dir;
  var stEmpty = {};
  var stDefault = {};
  (pl.manifest.settings || []).forEach(function (x) {
    if (x && x.key) stDefault[x.key] = x.defaultValue != null ? String(x.defaultValue) : '';
  });
  // 两套设置 × 两种输入：空输入（首屏菜单）与有输入（真正的翻译/查询形态）。
  var SEEDS = [
    { settings: stEmpty,   query: '', tag: '空设置/空输入' },
    { settings: stDefault, query: '', tag: '默认设置/空输入' },
    { settings: stDefault, query: 'hello 世界', tag: '默认设置/有输入' }
  ];
  var queue = [];
  SEEDS.forEach(function (sd) {
    queue.push({ settings: sd.settings, query: sd.query, action: null, depth: 0, tag: sd.tag });
  });
  var seen = new Set();
  var states = 0;
  while (queue.length && states < MAX_STATES) {
    var cur = queue.shift();
    var sig = JSON.stringify(cur.settings) + '|' + cur.query + '|' + JSON.stringify(cur.action);
    if (seen.has(sig)) continue;
    seen.add(sig);
    var ctx = { settings: cur.settings };
    if (cur.action) ctx.action = cur.action;
    var panel;
    try {
      panel = pl.rp(cur.query, ctx);
    } catch (e) {
      // net 阶段的面板可能要求 netResponses 才继续，补一个空再试一次
      try { panel = pl.rp(cur.query, Object.assign({}, ctx, { netResponses: [] })); }
      catch (e2) { err(where0, '[' + cur.tag + '] renderPanel 抛异常: ' + e2.message); continue; }
    }
    states++;
    stats.states++;
    // 【字符串要 parse】renderPanel 可以返回字符串，宿主 __meng_panel_wrap__ 会 parse。
    // net 首帧正是 JSON.stringify({type:"net",...})。直接拿字符串去审计，
    // 会被判成「返回非对象」——那是审计器的问题，不是插件的。
    if (typeof panel === 'string') {
      try { panel = JSON.parse(panel); }
      catch (e) { err(where0, '[' + cur.tag + '] 返回的字符串不是 JSON: ' + panel.slice(0, 80)); continue; }
    }
    auditPanel(panel, where0 + ' [' + cur.tag + ']', allowed);
    if (cur.depth >= MAX_DEPTH) continue;
    transitions(panel, cur.settings).forEach(function (tr) {
      var tag = cur.tag + ' > ' + (tr.kind === 'SETTINGS'
        ? 'SETTINGS(' + Object.keys(tr.settings).filter(function (k) { return tr.settings[k] !== cur.settings[k]; }).join(',') + ')'
        : JSON.stringify(tr.action).slice(0, 30));
      queue.push({ settings: tr.settings, query: cur.query, action: tr.action,
        depth: cur.depth + 1, tag: tag });
    });
  }
  if (states === 0) warn(where0, '一次都没能渲染出面板');
}

/**
 * 把一个面板里所有可点格子翻译成「下一轮会发生什么」。
 *
 * 【两种转移的语义完全不同，必须分开】
 *   - ACTION 派：宿主把 JSON 原样回喂插件重新渲染（设置不变）；
 *   - SETTINGS 派：宿主写盘后**用新设置、无 action** 重渲染首屏。
 * 只按「action 重发」一种方式探，就永远看不到「点了英文之后面板变成什么」——
 * 而这正是面板内控件的全部意义。
 */
function transitions(panel, settings) {
  var out = [];
  function handle(commit) {
    if (typeof commit !== 'string' || !commit) return;
    if (commit.indexOf(SETTINGS) === 0) {
      var o;
      try { o = JSON.parse(commit.slice(SETTINGS.length)); } catch (e) { return; }
      var next = Object.assign({}, settings);
      (o.set || []).forEach(function (it) {
        if (it && it.key) next[it.key] = it.value == null ? '' : String(it.value);
      });
      out.push({ action: null, settings: next, kind: 'SETTINGS' });
      return;
    }
    if (commit.indexOf(ACTION) === 0) {
      try { out.push({ action: JSON.parse(commit.slice(ACTION.length)), settings: settings, kind: 'ACTION' }); }
      catch (e) { /* 载荷不是 JSON 已由 auditCommit 报错 */ }
    }
  }
  function fromBody(b) {
    if (!b) return;
    (b.cells || []).forEach(function (c) { if (c) handle(c.commit); });
    (b.tabs || []).forEach(function (t) { fromBody(t.body); });
  }
  if (panel.tabs) (panel.tabs || []).forEach(function (t) { fromBody(t.body); });
  else if (panel.cells) (panel.cells || []).forEach(function (c) { if (c) handle(c.commit); });
  return out;
}

function checkKeySounds(pl) {
  if (!pl.ks) return;
  var r;
  try { r = pl.ks({}); } catch (e) { err('src/' + pl.dir, 'keySounds 抛异常: ' + e.message); return; }
  if (!r) { err('src/' + pl.dir, 'keySounds 返回空'); return; }
  var o;
  try { o = typeof r === 'string' ? JSON.parse(r) : r; } catch (e) { err('src/' + pl.dir, 'keySounds 返回非 JSON'); return; }
  var map = o.map;
  if (!map || typeof map !== 'object' || !Object.keys(map).length) { err('src/' + pl.dir, 'keySounds 没有 map'); return; }
  Object.keys(map).forEach(function (k) {
    var v = map[k];
    if (!v || !v.file) { err('src/' + pl.dir, '键 ' + k + ' 没有 file'); return; }
    if (k.length !== 1) err('src/' + pl.dir, '键 ' + JSON.stringify(k) + ' 不是单字符（宿主按单键查表）');
    if (/[\/\\]|\.\./.test(v.file)) err('src/' + pl.dir, '键 ' + k + ' 的 file 含路径穿越');
    if (v.rate != null && !(v.rate >= 0.5 && v.rate <= 2.0)) err('src/' + pl.dir, '键 ' + k + ' rate=' + v.rate + ' 超出宿主夹取值 0.5~2.0');
    if (v.volume != null && !(v.volume >= 0 && v.volume <= 1)) err('src/' + pl.dir, '键 ' + k + ' volume=' + v.volume + ' 超出 0~1');
  });
}

function main() {
  fs.readdirSync(ROOT).sort().forEach(function (dir) {
    var pl = loadPlugin(dir);
    if (!pl) return;
    stats.plugins++;
    if (pl.rp) walk(pl);
    if (pl.ks) checkKeySounds(pl);
    if (!pl.rp && !pl.ks) {
      var act = pl.manifest.action || '';
      if (act === 'panel') warn('src/' + dir, 'action=panel 但没有 renderPanel');
    }
  });
  console.log('审计 ' + stats.plugins + ' 个插件 / ' + stats.states + ' 个面板状态 / ' +
    stats.cells + ' 个格子（其中 ' + stats.clickable + ' 可点）/ ' + stats.writes + ' 次设置写入');
  if (errs.length) {
    console.log('\n=== 错误 ' + errs.length + ' ===');
    var uniq = Array.from(new Set(errs));
    uniq.slice(0, 80).forEach(function (e) { console.log('  x ' + e); });
    if (uniq.length > 80) console.log('  ... 还有 ' + (uniq.length - 80) + ' 条');
  }
  if (warns.length) {
    console.log('\n=== 警告 ' + warns.length + ' ===');
    Array.from(new Set(warns)).slice(0, 30).forEach(function (w) { console.log('  ! ' + w); });
  }
  if (!errs.length && !warns.length) console.log('全部面板符合渲染器契约');
  process.exit(errs.length ? 1 : 0);
}
main();
