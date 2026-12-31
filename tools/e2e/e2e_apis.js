#!/usr/bin/env node
// 真实公开 API 巡检：天气三源（Open-Meteo / wttr / 和风无Key路径）+ 网页抓取打公开 JSON API
// + 币价 CoinGecko + 汇率 exchangerate.host。全走「门→点选→net→渲染」完整链路。
var fs = require('fs');
var https = require('https');
var path = require('path');
var SRC = path.join(__dirname, '..', '..', 'src', 'dreamworks', 'plugin', 'plugin.js');
// 宿主先注入公共库（插件源码里有 meng.invoke 等）
var js = require(path.join(__dirname, '..', 'check', 'librt')).libSource() + '\n' + fs.readFileSync(SRC, 'utf8');
var renderPanel = new Function(js + '\nreturn renderPanel;')();
var PASS = 0, FAIL = 0, results = [];

function httpSend(req, cb) {
  var u = new URL(req.url);
  var opts = {
    hostname: u.hostname, path: u.pathname + u.search, method: req.method || 'GET',
    headers: Object.assign({'User-Agent': 'Mozilla/5.0 (e2e_apis)', 'Accept-Encoding': 'identity'}, req.headers || {})
  };
  var r = https.request(opts, function (res) {
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () { cb({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }); });
  });
  r.on('error', function (e) { cb({ status: 0, body: String(e) }); });
  r.setTimeout(20000, function () { r.destroy(); cb({ status: 0, body: 'timeout' }); });
  r.end();
}

// 驱动完整链路：首轮（应出点选门）→ 模拟点选 action → net 请求真实发送 → 解析轮断言。
// multiRound=true 时支持 geo→forecast 这类多轮链：解析轮若再返回 net 就继续真发。
function drive(name, query, act, check, done, multiRound) {
  var gate;
  try { gate = renderPanel(query, {}); } catch (e) {
    FAIL++; results.push(['FAIL', name, '首轮异常: ' + e.message]); return done();
  }
  if (gate && gate.type === 'net') {
    FAIL++; results.push(['FAIL', name, '首轮直接发请求（违反点选门模型）']); return done();
  }
  var s1;
  try { s1 = renderPanel(query, { action: act }); } catch (e) {
    FAIL++; results.push(['FAIL', name, '点选轮异常: ' + e.message]); return done();
  }
  if (!s1 || s1.type !== 'net') {
    // 有的点选是纯本地响应（如无 Key 提示面板）——交给 check 判断是否合法
    var ok0 = false, note0 = '';
    try { note0 = check(s1, []) || ''; ok0 = true; } catch (e) { note0 = '点选未发请求且断言拒绝: ' + e.message; }
    if (ok0) { PASS++; results.push(['ok  ', name, note0]); }
    else { FAIL++; results.push(['FAIL', name, note0]); }
    return done();
  }
  var allNet = [];
  (function round(netCtx) {
    var pending = netCtx.requests.length, resultsNet = [];
    netCtx.requests.forEach(function (rq) {
      httpSend(rq, function (resp) {
        resultsNet.push({ id: rq.id, status: resp.status, body: resp.body });
        if (--pending === 0) afterRound();
      });
    });
    function afterRound() {
      allNet = allNet.concat(resultsNet);
      var fin;
      try { fin = renderPanel(query, { action: act, netResponses: allNet }); } catch (e) {
        FAIL++; results.push(['FAIL', name, '解析轮异常: ' + e.message]); return done();
      }
      if (multiRound && fin && fin.type === 'net') return round(fin);
      var ok = false, note = '';
      try { note = check(fin, allNet) || ''; ok = true; } catch (e) { note = '断言异常: ' + e.message; }
      if (ok) { PASS++; results.push(['ok  ', name, note]); }
      else { FAIL++; results.push(['FAIL', name, note]); }
      done();
    }
  })(s1);
}

function flatText(m) {
  if (!m) return '';
  if (m.text != null) return String(m.text);
  var s = '';
  (m.tabs || []).forEach(function (t) {
    if (t.label) s += t.label + ' ';
    var b = t.body || {};
    (b.cells || []).forEach(function (c) { s += flatText(c) + ' | '; });
  });
  return s;
}

var tests = [
  // 天气三源，城市各不相同；Open-Meteo 是 geo→forecast 两轮链
  ['天气 Open-Meteo·广州', '广州', { cmd: 'weather', search: 1, source: 'open-meteo' },
    function (f) { var s = flatText(f); if (s.indexOf('°C') < 0) throw new Error('无温度: ' + s.slice(0, 80)); return s.slice(0, 70); }, true],
  ['天气 wttr.in·深圳', '深圳', { cmd: 'weather', search: 1, source: 'wttr' },
    function (f) { var s = flatText(f); if (s.indexOf('°C') < 0 && s.indexOf('C') < 0) throw new Error('无温度'); return s.slice(0, 70); }],
  ['天气 和风·无Key应提示', '北京', { cmd: 'weather', search: 1, source: 'hefeng' },
    function (f) { var s = flatText(f); if (s.indexOf('Key') < 0) throw new Error('未提示需Key: ' + s.slice(0, 60)); return '正确提示需Key'; }],

  // 网页抓取打公开 JSON API（走抓取门 → fetch → net → 面板）
  ['抓取·IP查询 httpbin.org/ip', 'https://httpbin.org/ip', { cmd: 'web', fetch: 1 },
    function (f, rs) { if (rs[0].status !== 200) throw new Error('HTTP ' + rs[0].status); return 'HTTP 200 ' + rs[0].body.slice(0, 60); }],
  ['抓取·httpbin.org/get', 'https://httpbin.org/get', { cmd: 'web', fetch: 1 },
    function (f, rs) { if (rs[0].status !== 200 || rs[0].body.indexOf('url') < 0) throw new Error('HTTP ' + rs[0].status); return 'HTTP 200 JSON 正常'; }],
  ['抓取·GitHub API rate_limit', 'https://api.github.com/rate_limit', { cmd: 'web', fetch: 1 },
    function (f, rs) { if (rs[0].status !== 200 || rs[0].body.indexOf('rate') < 0) throw new Error('HTTP ' + rs[0].status); return 'HTTP 200 公开 JSON API 正常'; }],

  // 币价 / 汇率（fx 首轮出菜单是门，sub 点选后才发请求）
  ['币价 CoinGecko·crypto', '', { cmd: 'fx', sub: 'crypto' },
    function (f) { var s = flatText(f); if (/BTC|bitcoin|\\$/i.test(s) === false) throw new Error('无币价: ' + s.slice(0, 80)); return s.slice(0, 70); }],
  ['汇率 exchangerate·rate', '', { cmd: 'fx', sub: 'rate' },
    function (f) { var s = flatText(f); if (s.length < 5) throw new Error('空面板'); return '面板 ' + s.slice(0, 50); }],
];

var idx = 0;
function next() {
  if (idx >= tests.length) {
    results.forEach(function (r) { console.log(r[0] + ' ' + r[1] + '  [' + r[2] + ']'); });
    console.log('\n' + PASS + ' 通过, ' + FAIL + ' 失败');
    process.exit(FAIL ? 1 : 0);
  }
  var t = tests[idx++];
  drive(t[0], t[1], t[2], t[3], next, t[4]);
}
next();
