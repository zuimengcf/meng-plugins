// 翻译插件专项：语言对 / 三语 / 显示样式 / 面板控制
//
// 只验证插件自身逻辑（不发真实网络）：net 请求形状 + 给定响应下的结果面板。
// 真实接口连通性归 e2e_apis.js 那边的联网用例，两者分工不同。
var fs = require('fs');
var path = require('path');
var SRC = path.join(__dirname, '..', '..', 'src', 'translate', 'plugin', 'plugin.js');
var src = require(path.join(__dirname, '..', 'check', 'librt')).libSource() + '\n' + fs.readFileSync(SRC, 'utf8');
var box = {};
new Function('exports', src +
  '\nexports.renderPanel=renderPanel;exports.resolveTargets=resolveTargets;' +
  '\nexports.tgtFor=tgtFor;exports.buildRequests=buildRequests;')(box);

var PASS = 0, FAIL = 0, out = [];
function ok(name, note) { PASS++; out.push(['ok  ', name, note || 'ok']); }
function bad(name, why) { FAIL++; out.push(['FAIL', name, why]); }
function t(name, fn) {
  try { fn(); } catch (e) { bad(name, e.message); }
}

function panel(st, q, nets) {
  return box.renderPanel(q || '', { settings: st, netResponses: nets });
}
function cells(p) {
  var r = [];
  (p.tabs || []).forEach(function (tab) {
    ((tab.body && tab.body.cells) || []).forEach(function (c) { r.push({ tab: tab.label, c: c }); });
  });
  if (p.text != null) r.push({ tab: '-', c: { text: p.text } });
  return r;
}
function flat(p) { return cells(p).map(function (x) { return String(x.c.text); }).join('\n'); }
function googleBody(txt) { return JSON.stringify({ sentences: [{ trans: txt }] }); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ── 1. 语言对解析 ─────────────────────────────────────
t('resolveTargets 单目标', function () {
  var r = box.resolveTargets({ target: 'en' });
  assert(r.length === 1 && r[0].code === 'en', '应只一种目标');
  ok('resolveTargets 单目标', r[0].name);
});
t('resolveTargets 双目标', function () {
  var r = box.resolveTargets({ target: 'en', target2: 'ja' });
  assert(r.length === 2, '应两种目标');
  ok('resolveTargets 双目标', r.map(function (x) { return x.name; }).join('+'));
});
t('resolveTargets 第二语言重复', function () {
  var r = box.resolveTargets({ target: 'en', target2: 'en' });
  assert(r.length === 1, '重复目标应被去掉');
  ok('resolveTargets 第二语言重复', '去重生效');
});
t('resolveTargets 源=目标剔除', function () {
  var r = box.resolveTargets({ source: 'en', target: 'en', target2: 'ja' });
  assert(r.length === 1 && r[0].code === 'ja', '与源语言相同的目标应剔除');
  ok('resolveTargets 源=目标剔除', '只留 ja');
});
t('resolveTargets 目标全被剔除', function () {
  var r = box.resolveTargets({ source: 'en', target: 'en' });
  assert(r.length === 0, '应为空');
  var p = panel({ provider: 'google', source: 'en', target: 'en' }, 'hello');
  assert(p.type === 'tabs', '应给说明页而不是发请求');
  assert(flat(p).indexOf('相同') >= 0, '应说清源与目标相同');
  ok('resolveTargets 目标全被剔除', '给说明页');
});

// ── 2. 引擎语种码 ─────────────────────────────────────
t('tgtFor 各家写法', function () {
  assert(box.tgtFor('deepl', 'zh-CN') === 'ZH', 'deepl 简体');
  assert(box.tgtFor('deepl', 'zh-TW') === 'ZH-HANT', 'deepl 繁体');
  assert(box.tgtFor('deepl', 'en') === 'EN-US', 'deepl 英语');
  assert(box.tgtFor('azure', 'zh-CN') === 'zh-Hans', 'azure 简体');
  assert(box.tgtFor('azure', 'zh-TW') === 'zh-Hant', 'azure 繁体');
  assert(box.tgtFor('edge', 'zh-TW') === 'zh-Hans', 'edge 中文');
  assert(box.tgtFor('google', 'ja') === 'ja', 'google 直通');
  ok('tgtFor 各家写法', 'deepl/azure/edge/google 全部正确');
});

// ── 3. 请求组装 ───────────────────────────────────────
t('双语只发一个请求', function () {
  var reqs = box.buildRequests('google', 'hi', { source: 'auto', target: 'ja' },
    box.resolveTargets({ target: 'ja' }));
  assert(reqs.length === 1, '单目标应一个请求');
  assert(reqs[0].url.indexOf('tl=ja') > 0, 'URL 应带 tl=ja');
  ok('双语只发一个请求', 'tl=ja');
});
t('三语发两个请求', function () {
  var tg = box.resolveTargets({ target: 'ja', target2: 'ko' });
  var reqs = box.buildRequests('google', 'hi', { source: 'auto', target: 'ja', target2: 'ko' }, tg);
  assert(reqs.length === 2, '两目标应两个请求');
  assert(reqs[0].id === 't0' && reqs[1].id === 't1', 'id 应按目标序号');
  assert(reqs[0].url.indexOf('tl=ja') > 0 && reqs[1].url.indexOf('tl=ko') > 0, '两个请求目标不同');
  ok('三语发两个请求', 't0=ja t1=ko');
});
t('bilibili 分段 id', function () {
  var tg = box.resolveTargets({ target: 'ja', target2: 'ko' });
  var long = new Array(900).join('字');
  var reqs = box.buildRequests('bilibili', long, { source: 'auto', target: 'ja', target2: 'ko' }, tg);
  assert(reqs.length >= 2, '长文应分段');
  assert(reqs[0].id.indexOf('t0_') === 0, 'id 应带目标号与段号: ' + reqs[0].id);
  assert(reqs.length <= 8, 'net 单轮上限 8');
  ok('bilibili 分段 id', reqs.length + ' 段');
});

// ── 4. 结果面板：三语 ─────────────────────────────────
t('三语结果·三页', function () {
  var st = { provider: 'google', target: 'en', target2: 'ja', mode: 'trilingual' };
  var p = panel(st, '你好世界', [
    { id: 't0', status: 200, body: googleBody('Hello world') },
    { id: 't1', status: 200, body: googleBody('こんにちは世界') }
  ]);
  var labels = (p.tabs || []).map(function (x) { return x.label; });
  assert(labels.indexOf('译文') >= 0 && labels.indexOf('对照') >= 0 && labels.indexOf('三语') >= 0,
    '三语模式应有三页: ' + labels.join(','));
  assert(labels.indexOf('设置') >= 0, '必须有设置页');
  ok('三语结果·三页', labels.join(' / '));
});
t('三语结果·每段可上屏', function () {
  var st = { provider: 'google', target: 'en', target2: 'ja', mode: 'trilingual' };
  var p = panel(st, '你好世界', [
    { id: 't0', status: 200, body: googleBody('Hello world') },
    { id: 't1', status: 200, body: googleBody('こんにちは世界') }
  ]);
  var commits = cells(p).map(function (x) { return x.c.commit; }).filter(Boolean);
  assert(commits.indexOf('Hello world') >= 0, '英语译文应可单独上屏');
  assert(commits.indexOf('こんにちは世界') >= 0, '日语译文应可单独上屏');
  ok('三语结果·每段可上屏', commits.length + ' 个可上屏格');
});
t('三语模式但只设一种目标', function () {
  var st = { provider: 'google', target: 'en', mode: 'trilingual' };
  panel(st, '你好', [{ id: 't0', status: 200, body: googleBody('Hello') }]);
  // 先断首轮，看控制页是否提示
  var p0 = panel(st, '你好');
  var s = flat(p0);
  assert(p0.type === 'net', '首轮应是 net');
  // 控制页在空输入时可看到
  var pc = panel(st, '');
  assert(flat(pc).indexOf('只设了一种目标语言') >= 0, '控制页应提示缺第二语言');
  ok('三语模式但只设一种目标', '提示到位');
});

// ── 5. 结果面板：双语 / 纯翻译 ─────────────────────────
t('双语对照页', function () {
  var st = { provider: 'google', target: 'ja', mode: 'bilingual' };
  var p = panel(st, '你好', [{ id: 't0', status: 200, body: googleBody('こんにちは') }]);
  var labels = (p.tabs || []).map(function (x) { return x.label; });
  assert(labels.indexOf('对照') >= 0, '双语应给对照页: ' + labels.join(','));
  assert(labels.indexOf('三语') < 0, '双语不该有三语页');
  assert(flat(p).indexOf('【原文】') >= 0, '对照页应有原文');
  ok('双语对照页', labels.join(' / '));
});
t('纯翻译无对照页', function () {
  var st = { provider: 'google', target: 'ko', mode: 'pure' };
  var p = panel(st, '你好', [{ id: 't0', status: 200, body: googleBody('안녕') }]);
  var labels = (p.tabs || []).map(function (x) { return x.label; });
  assert(labels.indexOf('对照') < 0, '纯翻译不该有对照页');
  assert(cells(p).some(function (x) { return x.c.commit === '안녕'; }), '译文应可上屏');
  ok('纯翻译无对照页', labels.join(' / '));
});

// ── 6. 面板控制 ───────────────────────────────────────
t('控制页含四组选择', function () {
  var p = panel({ provider: 'google', target: 'zh-CN', mode: 'pure' }, '');
  var s = flat(p);
  ['引擎', '翻成（第一语言）', '再翻成（第二语言', '显示样式', '源语言'].forEach(function (k) {
    assert(s.indexOf(k) >= 0, '控制页缺「' + k + '」');
  });
  ok('控制页含四组选择', '引擎/第一语言/第二语言/样式/源语言');
});
t('控制页选项走 SETTINGS 通道', function () {
  var p = panel({ provider: 'google', target: 'zh-CN', mode: 'pure' }, '');
  var cs = cells(p).map(function (x) { return x.c; }).filter(function (c) { return c.commit; });
  assert(cs.length >= 10, '控制项应有十来个，实际 ' + cs.length);
  var withPrefix = cs.filter(function (c) { return c.commit.indexOf('\uE003SETTING\uE003') === 0; });
  assert(withPrefix.length === cs.length, '控制项必须全部走 SETTINGS 前缀');
  // 抽查一条：切目标语言
  var one = withPrefix.filter(function (c) { return c.commit.indexOf('"target"') > 0; })[0];
  assert(!!one, '应有写 target 的格子');
  var payload = JSON.parse(one.commit.slice('\uE003SETTING\uE003'.length));
  assert(payload.set && payload.set.length === 1 && payload.set[0].key === 'target', '载荷形状应正确');
  ok('控制页选项走 SETTINGS 通道', cs.length + ' 个可点项');
});
t('控制页当前值标 ●', function () {
  var p = panel({ provider: 'edge', target: 'ja', target2: 'ko', mode: 'bilingual' }, '');
  var s = flat(p);
  assert(s.indexOf('● 必应') >= 0, '引擎当前项应标 ●');
  assert(s.indexOf('● 日语') >= 0, '第一语言当前项应标 ●');
  assert(s.indexOf('● 双语对照') >= 0, '样式当前项应标 ●');
  ok('控制页当前值标 ●', '引擎/语言/样式均标出');
});
t('结果页带设置页', function () {
  var st = { provider: 'google', target: 'en', mode: 'pure' };
  var p = panel(st, '你好', [{ id: 't0', status: 200, body: googleBody('Hello') }]);
  var setTab = (p.tabs || []).filter(function (x) { return x.label === '设置'; })[0];
  assert(!!setTab, '结果页必须带设置页');
  assert(((setTab.body.cells) || []).length > 10, '设置页应有完整控制项');
  ok('结果页带设置页', (setTab.body.cells || []).length + ' 格');
});

// ── 7. 失败与容错 ─────────────────────────────────────
t('部分语言失败不影响其他', function () {
  var st = { provider: 'google', target: 'en', target2: 'ja', mode: 'trilingual' };
  var p = panel(st, '你好', [
    { id: 't0', status: 200, body: googleBody('Hello') },
    { id: 't1', status: 500, body: 'boom' }
  ]);
  var s = flat(p);
  assert(s.indexOf('Hello') >= 0, '成功的语言应照常显示');
  assert(s.indexOf('失败') >= 0, '失败的语言应有提示');
  ok('部分语言失败不影响其他', '英语成功 + 日语失败提示');
});
t('全部失败给人话', function () {
  var st = { provider: 'google', target: 'en' };
  var p = panel(st, '你好', [{ id: 't0', status: 429, body: '{"error":{"message":"quota"}}' }]);
  var s = flat(p);
  assert(s.indexOf('429') >= 0, '应显示 HTTP 429');
  ok('全部失败给人话', s.split('\n')[0].slice(0, 40));
});
t('DeepL 无 Key 拦截', function () {
  var p = panel({ provider: 'deepl', target: 'en' }, 'hi');
  assert(p.type !== 'net', '没 Key 不该发请求');
  assert(flat(p).indexOf('没填 Key') >= 0, '应提示没填 Key');
  ok('DeepL 无 Key 拦截', '未发请求');
});
t('DeepL 有 Key 发请求', function () {
  var p = panel({ provider: 'deepl', deeplKey: 'x:fx', target: 'ja' }, 'hi');
  assert(p.type === 'net', '有 Key 应发请求');
  assert(p.requests[0].url.indexOf('api-free.deepl.com') > 0, '应打 DeepL');
  var body = JSON.parse(p.requests[0].body);
  assert(body.target_lang === 'JA', 'DeepL 目标码应大写: ' + body.target_lang);
  ok('DeepL 有 Key 发请求', 'target_lang=' + body.target_lang);
});
nt = null;

out.forEach(function (r) { console.log(r[0] + ' ' + r[1] + '  [' + r[2] + ']'); });
console.log('\n' + PASS + ' 通过, ' + FAIL + ' 失败');
process.exit(FAIL ? 1 : 0);
