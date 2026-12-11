#!/usr/bin/env node
// 网页抓取专项真实 e2e：走新的「点选门」交互（query=URL + action.fetch=1）
var fs = require('fs');
var https = require('https');
var SRC = '/data/data/com.ai.assistance.operit/files/workspace/输入法/plugin-packages/src/dreamworks/plugin/plugin.js';
var renderPanel = new Function(fs.readFileSync(SRC, 'utf8') + '\nreturn renderPanel;')();
var PASS = 0, FAIL = 0;

function httpSend(rq, cb) {
  var u = new URL(rq.url);
  var r = https.request({
    hostname: u.hostname, path: u.pathname + u.search, method: rq.method || 'GET',
    headers: Object.assign({'User-Agent': 'Mozilla/5.0 (e2e web)'}, rq.headers || {})
  }, function (res) {
    var cs = []; res.on('data', function (c) { cs.push(c); });
    res.on('end', function () { cb({ status: res.statusCode, body: Buffer.concat(cs).toString('utf8') }); });
  });
  r.on('error', function (e) { cb({ status: 0, body: String(e) }); });
  r.setTimeout(15000, function () { r.destroy(); cb({ status: 0, body: 'timeout' }); });
  r.end();
}

function run(name, query, ctx, check) {
  var done = function (ok, detail) {
    if (ok) { PASS++; console.log('ok   ' + name + '  [' + String(detail).slice(0, 90) + ']'); }
    else { FAIL++; console.log('FAIL ' + name + '  [' + String(detail).slice(0, 160) + ']'); }
    next();
  };
  // 1. 首轮（无 fetch 门）应不出 net，显示抓取按钮
  var gate = renderPanel(query, { settings: ctx.settings || {}, action: { cmd: 'web' } });
  var gateOk = gate && gate.type === 'tabs' && JSON.stringify(gate).indexOf('抓取此页') >= 0;
  // 2. 点抓取 → net 指令
  var first = renderPanel(query, { settings: ctx.settings || {}, action: { cmd: 'web', fetch: 1 } });
  if (!gateOk) return done(false, '门未显示抓取按钮: ' + JSON.stringify(gate).slice(0, 100));
  if (!first || first.type !== 'net') return done(false, '点抓取未发请求');
  first.requests.forEach(function (rq) {
    httpSend(rq, function (resp) {
      var fin = renderPanel(query, { settings: ctx.settings || {}, action: { cmd: 'web', fetch: 1 },
        netResponses: [{ id: rq.id, status: resp.status, body: resp.body }] });
      try { check(fin, resp, done); } catch (e) { done(false, '异常: ' + e.message); }
    });
  });
}

var cases = [
  ['example.com 纯 HTML', 'https://example.com', {},
    function (fin, resp, done) {
      var s = JSON.stringify(fin);
      // 该站已删掉 h1 标题，正文只剩说明句
      done(resp.status === 200 && s.indexOf('documentation examples') >= 0, s.slice(0, 120));
    }],
  ['中文站点（baidu.com）', 'https://www.baidu.com', {},
    function (fin, resp, done) {
      var s = JSON.stringify(fin);
      done(resp.status === 200 && fin && fin.tabs && s.length > 100, 'HTTP ' + resp.status + ' ' + s.slice(0, 100));
    }],
  ['JSON 接口（httpbin）', 'https://httpbin.org/json', {},
    function (fin, resp, done) {
      var s = JSON.stringify(fin);
      done(resp.status === 200 && s.indexOf('{') >= 0 && s.indexOf('slideshow') >= 0, s.slice(0, 120));
    }],
  ['404 错误处理', 'https://example.com/nonexistent-page-xyz', {},
    function (fin, resp, done) {
      var s = JSON.stringify(fin);
      done(resp.status === 404 && s.indexOf('404') >= 0, s.slice(0, 120));
    }],
  ['自动补 https://（输入裸域名）', 'example.org', {},
    function (fin, resp, done) {
      var s = JSON.stringify(fin);
      done(resp.status === 200 && s.indexOf('example') >= 0, s.slice(0, 120));
    }],
  ['无输入点抓取（应提示不发请求）', '', {},
    function (fin, resp, done) {
      // 无输入+fetch=1 时应返回提示面板而非发请求/崩溃（在 run 内 first.type!=='net' 会被拦）
      // 所以单独驱动：直接 renderPanel 检查提示面板
      var tip = renderPanel('', { settings: {}, action: { cmd: 'web', fetch: 1 } });
      var s = JSON.stringify(tip);
      done(tip && tip.type === 'tabs' && s.indexOf('输入框') >= 0, s.slice(0, 120));
    }]
];

// 覆写 runner：最后一个「无输入」用例不发 HTTP，直接断言提示面板
var origRun = run;
run = function (name, query, ctx, check) {
  if (query === '') {
    var tip = renderPanel('', { settings: {}, action: { cmd: 'web', fetch: 1 } });
    var s = JSON.stringify(tip);
    if (tip && tip.type === 'tabs' && s.indexOf('输入框') >= 0) { PASS++; console.log('ok   ' + name + '  [' + s.slice(0, 90) + ']'); }
    else { FAIL++; console.log('FAIL ' + name + '  [' + s.slice(0, 120) + ']'); }
    return next();
  }
  origRun(name, query, ctx, check);
};

var idx = 0;
function next() { if (idx < cases.length) { var c = cases[idx++]; run(c[0], c[1], c[2], c[3]); } else { console.log('\n' + PASS + ' 通过, ' + FAIL + ' 失败'); process.exit(FAIL ? 1 : 0); } }
next();
