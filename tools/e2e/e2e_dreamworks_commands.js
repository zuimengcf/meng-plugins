#!/usr/bin/env node
/**
 * 梦工厂命令入口的离线校验：命令名 → 面板动作 → 首屏 UI 树。
 *
 * 【为什么是离线】这条链路该验证的是「翻译对不对」，不是「接口通不通」。
 * 真发请求要指望腾讯/CoinGecko/Open-Meteo 都活着，一次跑挂一半是网络问题，
 * 看的人就会把「链路坏了」和「对面挂了」混起来。所以这里只检查第一轮
 * renderPanel 的返回值：要开哪一页、要不要发请求、请求的是哪个 URL。
 *
 * 三件事：
 *   1. manifest.commands 与代码里的 CMD_ALIAS **完全等价**（多一个少一个都算错）；
 *   2. 每个命令都能翻到对应面板，且首屏确实是那一页（不是兜底回菜单）；
 *   3. 面板里点一次格子之后（act.cmd 有值），命令不会再把人拽回首屏。
 *
 * 用法：node tools/e2e/e2e_dreamworks_commands.js
 */
var fs = require('fs');
var path = require('path');

var DIR = path.join(__dirname, '..', '..', 'src', 'dreamworks', 'plugin');
var js = fs.readFileSync(path.join(DIR, 'plugin.js'), 'utf8');
/* data.json 也读进来当 __DATA__：宿主 ScriptPlugin 就是把它的原文拼成
   `var __DATA__=...;` 放在脚本前面的。不带它 mapTags 拿不到词典，
   关键词用例就只会验到「原文进 URL」，验不出「换成目标站写法」——
   而后者才是这段最容易悄悄坏掉的地方。 */
var dataJs = fs.readFileSync(path.join(DIR, 'data.json'), 'utf8');
// CMD_ALIAS 在渲染函数外层，一起求值才能读到：把整个脚本当函数体跑一遍。
var api = new Function(
  'var meng={};var __DATA__=' + dataJs + ';\n' + js +
  '\nreturn { renderPanel: renderPanel, CMD_ALIAS: CMD_ALIAS, cmdTarget: cmdTarget };'
)();
var renderPanel = api.renderPanel;
var CMD_ALIAS = api.CMD_ALIAS;
var manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));

var PASS = 0, FAIL = 0;
function ok(name, cond, extra) {
  if (cond) { PASS++; console.log('PASS ' + name); }
  else { FAIL++; console.log('FAIL ' + name + (extra ? '  ← ' + extra : '')); }
}

/* ══════════ 1. 两份词表必须等价 ══════════
 *
 * 【为什么这条最重要】manifest 是宿主看的，CMD_ALIAS 是插件看的。
 * 两者差一条就会出两种「静默坏掉」：
 *   - manifest 多一条：宿主把 `.xx` 路由进来，插件翻不出动作，回落菜单
 *     ——用户敲了命令却看到首页，会以为命令没生效；
 *   - manifest 少一条：宿主根本不路由（Route.Unknown），「更多」照常弹面板
 *     ——用户连「命令存在」都不知道。
 * 两种都难从界面上看出来，所以必须机器查。
 */
/* 命令表已从 manifest.commands 迁到 commands.json；这里读它来比等价。 */
var commandsJson = JSON.parse(fs.readFileSync(path.join(DIR, 'commands.json'), 'utf8'));
var cmdList = commandsJson.commands || [];
(function () {
  var inManifest = [];
  cmdList.forEach(function (c) {
    [c.name].concat(c.aliases || []).forEach(function (s) {
      inManifest.push(String(s).trim().toLowerCase());
    });
  });
  var inCode = Object.keys(CMD_ALIAS).map(function (s) { return s.trim().toLowerCase(); });
  var onlyManifest = inManifest.filter(function (c) { return inCode.indexOf(c) < 0; });
  var onlyCode = inCode.filter(function (c) { return inManifest.indexOf(c) < 0; });
  ok('词表：commands.json 没有插件翻不出的命令', onlyManifest.length === 0, onlyManifest.join(','));
  ok('词表：代码没有宿主路由不到的别名', onlyCode.length === 0, onlyCode.join(','));
  ok('词表：commands.json 内部无重复',
    new Set(inManifest).size === inManifest.length,
    inManifest.filter(function (c, i) { return inManifest.indexOf(c) !== i; }).join(','));
})();

/* ══════════ 2. 每个命令都翻得到对应面板 ══════════ */

var SETTINGS = {
  weatherSource: 'open-meteo', weatherCity: '北京',
  stockSymbols: 'AAPL\nMSFT', cryptoSymbols: 'bitcoin',
  nsfwMode: 'mark'
};

/** 模拟宿主：剥掉前缀与命令名，把 ctx.cmd 交给插件，query = 参数 */
function openByCommand(name, arg) {
  return renderPanel(arg || '', { settings: SETTINGS, cmd: name, arg: arg || '', argv: arg ? [arg] : [] });
}
/** UI 树里的所有文字，用来判断「开的是哪一页」 */
function textsOf(model, out) {
  out = out || [];
  if (!model) return out;
  if (typeof model === 'string') { out.push(model); return out; }
  if (Array.isArray(model)) { model.forEach(function (m) { textsOf(m, out); }); return out; }
  if (model.text) out.push(String(model.text));
  if (model.label) out.push(String(model.label));
  if (model.body) textsOf(model.body, out);
  if (model.cells) textsOf(model.cells, out);
  if (model.tabs) textsOf(model.tabs, out);
  return out;
}
function labelOf(model) {
  var t = textsOf(model);
  return t.join(' | ');
}

/* 逐条命令断言「开的是哪一页」。期望值用首屏必定出现的一句提示/标题。 */
var CASES = [
  /* 主命令 → 七宫格菜单 */
  ['梦工厂', '', /金融行情/, 'menu'],
  ['dw', '', /金融行情/, 'menu'],
  ['dreamworks', '', /金融行情/, 'menu'],
  /* 一级面板 */
  ['金融', '', /汇率换算/, 'fxMenu'],
  ['fx', '', /汇率换算/, 'fxMenu'],
  ['行情', '', /汇率换算/, 'fxMenu'],
  ['单位', '', /长度/, 'unitMenu'],
  ['换算', '', /长度/, 'unitMenu'],
  ['网页', '', /抓取此页|粘贴网址/, 'web'],
  ['抓取', '', /抓取此页|粘贴网址/, 'web'],
  /* `.天气` 没有「选数据源」这一页了：命令入口下直接按设置里的源查
     （见 applyCmdArg 的 weather 分支），所以它落在第 3 组里验。 */
  /* 「万能解析」现在是统一入口：空输入时它给的是「粘链接，认出哪家走哪条」,
     而不是 Pixiv 那一页的单站提示（见 autoParsePanel）。 */
  ['解析', '', /粘贴链接，认出是哪家/, 'parse'],
  ['推文', '', /X \/ 推特|推文号/, 'x'],
  ['壁纸', '', /选源|定向抓取/, 'girl'],
  /* 金融二级：直接落页，不该停在「汇率/币价/股价」三选一 */
  ['汇率', '', /先选「从」哪个币种/, 'fx.rate'],
  ['币价', '', /点一个币/, 'fx.crypto'],
  ['股价', '', /点一只，直接看行情/, 'fx.stock']
];

(function () {
  for (var i = 0; i < CASES.length; i++) {
    var name = CASES[i][0], arg = CASES[i][1], re = CASES[i][2], tag = CASES[i][3];
    var model;
    try { model = openByCommand(name, arg); }
    catch (e) { ok('翻页 ' + name + '（' + tag + '）', false, '异常 ' + e.message); continue; }
    var all = labelOf(model);
    ok('翻页 ' + name + '（' + tag + '）', re.test(all), all.slice(0, 160));
  }
})();

/* ══════════ 3. 参数要接住，不要让人再点一次 ══════════ */

(function () {
  // `.股价 AAPL` → 首轮直接发 net（说明 sym 已经定好），且 URL 里是 usAAPL
  var m = openByCommand('股价', 'AAPL');
  ok('参数：.股价 AAPL 直接发请求', m && m.type === 'net', JSON.stringify(m).slice(0, 120));
  ok('参数：.股价 AAPL 请求 usAAPL',
    m && m.type === 'net' && /q=usAAPL/.test(m.requests[0].url),
    m && m.type === 'net' ? m.requests[0].url : '');

  // 中文名也要认（表里有「苹果」）
  var m2 = openByCommand('美股', '苹果');
  ok('参数：.美股 苹果 也认中文名',
    m2 && m2.type === 'net' && /q=usAAPL/.test(m2.requests[0].url),
    m2 && m2.type === 'net' ? m2.requests[0].url : JSON.stringify(m2).slice(0, 120));

  // A 股代码别被当成美股
  var m3 = openByCommand('股价', '600519');
  ok('参数：.股价 600519 走 A 股通道',
    m3 && m3.type === 'net' && /q=sh600519/.test(m3.requests[0].url),
    m3 && m3.type === 'net' ? m3.requests[0].url : JSON.stringify(m3).slice(0, 120));

  // 认不出来的参数：回列表页，不许瞎猜市场
  var m4 = openByCommand('股价', '不存在的票');
  ok('参数：认不出来就回选股页', m4 && m4.type === 'tabs', JSON.stringify(m4).slice(0, 120));

  // `.抓取 网址` 直接发请求
  var m5 = openByCommand('抓取', 'https://example.com/a');
  ok('参数：.抓取 网址 直接发请求',
    m5 && m5.type === 'net' && m5.requests[0].url === 'https://example.com/a',
    m5 && m5.type === 'net' ? m5.requests[0].url : JSON.stringify(m5).slice(0, 120));

  // 带空格的一句话不抓（那是正文不是网址）
  var m6 = openByCommand('抓取', '帮我看看这个 页面');
  ok('参数：带空格的句子不抓', m6 && m6.type === 'tabs', JSON.stringify(m6).slice(0, 120));

  // `.天气 上海` → 首轮发地理编码
  var m7 = openByCommand('天气', '上海');
  ok('参数：.天气 上海 直接查',
    m7 && m7.type === 'net' && /上海/.test(decodeURIComponent(m7.requests[0].url)),
    m7 && m7.type === 'net' ? m7.requests[0].url : JSON.stringify(m7).slice(0, 120));

  /* `.天气` 不带城市 → 用设置里的默认城市「北京」直接查，不停在选源页。
     这条是「命令入口比点按更省一步」的核心证据：用户敲完命令就该看到天气，
     而不是先看到一个问他「用哪个数据源」的菜单。 */
  var m7b = openByCommand('天气', '');
  ok('参数：.天气 空参用设置里的默认城市',
    m7b && m7b.type === 'net' && /北京/.test(decodeURIComponent(m7b.requests[0].url)),
    m7b && m7b.type === 'net' ? m7b.requests[0].url : JSON.stringify(m7b).slice(0, 160));

  // `.解析 <pixiv 链接>` 直接进解析
  var m8 = openByCommand('解析', 'https://www.pixiv.net/artworks/123456');
  ok('参数：.解析 链接 直接解析',
    m8 && m8.type === 'net', JSON.stringify(m8).slice(0, 140));

  // `.推文 <推文链接>` 直接进解析
  var m9 = openByCommand('推文', 'https://x.com/foo/status/1234567890123456789');
  ok('参数：.推文 链接 直接解析',
    m9 && m9.type === 'net', JSON.stringify(m9).slice(0, 140));

  // 币价：`.币价 btc` 要认简称
  var m10 = openByCommand('币价', 'btc');
  ok('参数：.币价 btc 认简称',
    m10 && m10.type === 'net' && /ids=bitcoin/.test(m10.requests[0].url),
    m10 && m10.type === 'net' ? m10.requests[0].url : JSON.stringify(m10).slice(0, 120));
})();

/* ══════════ 4. 点过格子以后，命令不许再抢方向盘 ══════════
 *
 * 用户从 `.股价` 进来，然后点「汇率」——面板必须去看汇率。若上一层的
 * ctx.cmd 每次都重新翻译一遍，他就会被永远锁在股价页，「面板点不动」。
 */
(function () {
  var model = renderPanel('', {
    settings: SETTINGS,
    cmd: '股价',            // 命令入口带进来的
    action: { cmd: 'fx', sub: 'rate' }  // 用户点了「汇率」
  });
  var all = labelOf(model);
  ok('重渲染：点「汇率」不被命令拽回股价', /先选「从」哪个币种/.test(all), all.slice(0, 160));

  var model2 = renderPanel('', {
    settings: SETTINGS, cmd: '梦工厂', action: { cmd: 'girl' }
  });
  ok('重渲染：点「定向抓取」不被命令拽回菜单', /选源|定向抓取/.test(labelOf(model2)),
    labelOf(model2).slice(0, 160));
})();

/* ══════════ 4b. 解析要自己认站，不许让用户先选是哪个站 ══════════
 *
 * 【这一组防的是什么】「万能解析」入口一旦退化成「只会进 Pixiv」，用户贴一条
 * 推文链接就会被 Pixiv 正则判成空、然后看到「认不出作品号」。这类退化在
 * 界面上看不出来（入口还在、点了也有反应），只有把请求 URL 抓出来看才认得出。
 */
(function () {
  var XURL = 'https://x.com/foo/status/1234567890123456789';
  var PXURL = 'https://www.pixiv.net/artworks/123456';

  var mx = openByCommand('解析', XURL);
  ok('认站：.解析 推文链接 走 fxtwitter',
    mx && mx.type === 'net' && /api\.fxtwitter\.com\/i\/status\/1234567890123456789/.test(mx.requests[0].url),
    mx && mx.type === 'net' ? mx.requests[0].url : JSON.stringify(mx).slice(0, 140));

  var mp = openByCommand('解析', PXURL);
  ok('认站：.解析 Pixiv 链接 走 pixiv ajax',
    mp && mp.type === 'net' && /pixiv\.net\/ajax\/illust\/123456/.test(mp.requests[0].url),
    mp && mp.type === 'net' ? mp.requests[0].url : JSON.stringify(mp).slice(0, 140));

  /* 镜像域名与 /i/status 短链是推文最常见的两种到手形态，也要认得出。 */
  var mirrors = [
    'https://fxtwitter.com/foo/status/1234567890123456789',
    'https://fixupx.com/foo/status/1234567890123456789',
    'https://vxtwitter.com/foo/status/1234567890123456789',
    'https://x.com/i/status/1234567890123456789'
  ];
  for (var i = 0; i < mirrors.length; i++) {
    var mm = openByCommand('解析', mirrors[i]);
    ok('认站：镜像 ' + mirrors[i].replace(/^https:\/\//, '').split('/')[0],
      mm && mm.type === 'net' && /fxtwitter/.test(mm.requests[0].url),
      mm && mm.type === 'net' ? mm.requests[0].url : JSON.stringify(mm).slice(0, 120));
  }

  /* 认不出来时不许瞎猜：给提示页，不替用户发一个必然 404 的请求。 */
  var mb = openByCommand('解析', 'https://example.com/whatever');
  ok('认站：认不出的链接给提示页', mb && mb.type === 'tabs', JSON.stringify(mb).slice(0, 120));

  /* 数字 ID 也要能只用位数分流：Pixiv 5–12 位、X 15–25 位。 */
  var m6 = openByCommand('解析', '123456');
  ok('认站：6 位数字当 Pixiv 作品号',
    m6 && m6.type === 'net' && /pixiv\.net\/ajax\/illust\/123456/.test(m6.requests[0].url),
    m6 && m6.type === 'net' ? m6.requests[0].url : JSON.stringify(m6).slice(0, 120));

  var m19 = openByCommand('解析', '1234567890123456789');
  ok('认站：19 位数字当推文号',
    m19 && m19.type === 'net' && /fxtwitter/.test(m19.requests[0].url),
    m19 && m19.type === 'net' ? m19.requests[0].url : JSON.stringify(m19).slice(0, 120));
})();

/* ══════════ 4c. 关键词必须真的拼进各源的请求 ══════════
 *
 * 【三套写法】同一个「泳装」，booru 要 swimsuit、wallhaven 也吃 swimsuit（全文检索）、
 * pixiv 要日文 水着。都写进 data.json 的映射里。这里逐源断言「URL 里带上了映射后的写法」，
 * 而不只是「带上了用户原话」——原话进 URL 只会搜出零结果。
 */
(function () {
  var KW = '泳装';
  var EXPECT = {
    danbooru: 'swimsuit',
    yandere: 'swimsuit',
    safebooru: 'swimsuit',
    wallhaven: 'swimsuit',
    pixiv: '水着'
  };
  Object.keys(EXPECT).forEach(function (k) {
    var m = renderPanel('', { settings: SETTINGS, action: { cmd: 'girl', src: k, cat: '@kw', step: 1, kw: KW } });
    var u = m && m.type === 'net' ? decodeURIComponent(m.requests[0].url) : '';
    ok('关键词：' + k + ' 用 ' + EXPECT[k] + ' 搜', u.indexOf(EXPECT[k]) >= 0, u || JSON.stringify(m).slice(0, 140));
  });

  /* 写真站没有标签体系，只有路径分类。硬喂 @kw 会拼出 `…comundefined` 死链，
     再拿一个 404 回来报「结构可能变了」——错在我们自己。这里要能拦住。 */
  ['4khd', 'lovecutes', 'knitbid'].forEach(function (k) {
    var m = renderPanel('', { settings: SETTINGS, action: { cmd: 'girl', src: k, cat: '@kw', step: 1, kw: KW } });
    var isNet = m && m.type === 'net';
    ok('关键词：' + k + ' 不支持就明说，不拼死链',
      !isNet && /没有标签体系/.test(labelOf(m)),
      isNet ? m.requests[0].url : labelOf(m).slice(0, 140));
  });

  /* 关键词要能跟着「再随机」走：否则第二次点进来 act.kw 空掉，直接报「没给要搜的词」。 */
  var m2 = renderPanel('', {
    settings: SETTINGS,
    action: { cmd: 'girl', src: 'danbooru', cat: '@kw', step: 1, kw: KW, tk: '1', page: 2 }
  });
  ok('关键词：翻页/再随机仍带着词',
    m2 && m2.type === 'net' && decodeURIComponent(m2.requests[0].url).indexOf('swimsuit') >= 0,
    m2 && m2.type === 'net' ? decodeURIComponent(m2.requests[0].url) : JSON.stringify(m2).slice(0, 140));
})();

/* ══════════ 5. 表外命令要能安全回落 ══════════ */
(function () {
  var model = renderPanel('', { settings: SETTINGS, cmd: '不存在的命令' });
  ok('表外命令回落菜单', /金融行情/.test(labelOf(model)), labelOf(model).slice(0, 160));
})();

console.log('\n' + PASS + ' passed, ' + FAIL + ' failed');
process.exit(FAIL ? 1 : 0);
