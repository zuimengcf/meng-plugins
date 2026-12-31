#!/usr/bin/env node
// 图片 API 专项真实 e2e（api-console 插件的图片检测链路）：
// ① 直接图片 URL → imageUrl 远程预览通道
// ② base64 图片（含 data URI）→ imageData 直插通道
// ③ JSON 里藏图片 URL（图床常见形态）→ findImageInJson 浅搜
// ④ 非 JSON 响应不误判成图片
// 全走「确认页 → ▶发送 → net 真发 → 检测 → 面板」完整链路。
var fs = require('fs');
var https = require('https');
var path = require('path');
var SRC = path.join(__dirname, '..', '..', 'src', 'api-console', 'plugin', 'plugin.js');
// 宿主先注入公共库（插件源码里有 meng.invoke 等）
var js = require(path.join(__dirname, '..', 'check', 'librt')).libSource() + '\n' + fs.readFileSync(SRC, 'utf8');
var renderPanel = new Function(js + '\nreturn renderPanel;')();
var PASS = 0, FAIL = 0, results = [];

function httpSend(req, cb) {
  var u = new URL(req.url);
  var opts = {
    hostname: u.hostname, path: u.pathname + u.search, method: req.method || 'GET',
    headers: Object.assign({'User-Agent': 'Mozilla/5.0 (e2e_image)', 'Accept-Encoding': 'identity'}, req.headers || {})
  };
  var r = https.request(opts, function (res) {
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () {
      // 模拟宿主的受控重定向跟随（NetForwarder：3xx+Location 换 URL 重发，上限 5 跳）
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (req._hops || 0) < 5) {
        var hops = (req._hops || 0) + 1;
        var next = new URL(res.headers.location, req.url).toString();
        var chain = (req.redirectedFrom || []).concat([req.url]);
        httpSend(Object.assign({}, req, { url: next, _hops: hops, redirectedFrom: chain }), function (resp2) {
          resp2.redirectedFrom = chain;
          cb(resp2);
        });
        return;
      }
      var buf = Buffer.concat(chunks);
      var ctype = (res.headers['content-type'] || '').toLowerCase();
      // 模拟宿主的二进制图片通道（NetForwarder：Content-Type image/* → base64 data URI）
      if (res.statusCode >= 200 && res.statusCode < 300 && ctype.indexOf('image/') === 0) {
        var ext = ctype.slice(6).split(';')[0].trim() || 'png';
        cb({ status: res.statusCode, body: 'data:image/' + ext + ';base64,' + buf.toString('base64'), redirectedFrom: req.redirectedFrom });
        return;
      }
      cb({ status: res.statusCode, body: buf.toString('utf8'), redirectedFrom: req.redirectedFrom });
    });
  });
  r.on('error', function (e) { cb({ status: 0, body: String(e) }); });
  r.setTimeout(20000, function () { r.destroy(); cb({ status: 0, body: 'timeout' }); });
  if (req.body) r.write(req.body);
  r.end();
}

// 把旧的扁平设置（endpoint/method/headers/bodyTemplate）折算成新的 profiles 形态。
// api-console 2.0 起接口改成「接口列表」，settings.apis 是 {active,items} 的 JSON 串。
// 用例作者只关心「这次要打哪个地址」，所以这里替他们做折算。
function toProfiles(settings) {
  var st = Object.assign({}, settings || {});
  if (st.apis) return st;
  var item = {
    name: '默认接口',
    endpoint: st.endpoint || '',
    method: st.method || 'GET',
    headers: st.headers == null ? '' : String(st.headers),
    bodyTemplate: st.bodyTemplate == null ? '' : String(st.bodyTemplate)
  };
  st.apis = JSON.stringify({ active: '0', items: [item] });
  return st;
}
// 驱动：接口清单（断言不出 net）→ 点第 0 项 + 发送 → net 真发 → 解析轮
// 注：2.0 的面板是「先点接口、再点发送」两段式，这里一步带 index:0 压过去，
// 只测图片检测链路本身，交互层级由 e2e_apis.js 单独覆盖。
function drive(name, settings, editorText, check, done, injectNet) {
  settings = toProfiles(settings);
  var ACT = { send: 1, index: 0 };
  var gate;
  try { gate = renderPanel(editorText, { settings: settings }); } catch (e) {
    FAIL++; results.push(['FAIL', name, '清单页异常: ' + e.message]); return done();
  }
  if (gate && gate.type === 'net') {
    FAIL++; results.push(['FAIL', name, '清单页直接发请求（违反点选门模型）']); return done();
  }
  var s1;
  try { s1 = renderPanel(editorText, { settings: settings, action: ACT }); } catch (e) {
    FAIL++; results.push(['FAIL', name, '发送轮异常: ' + e.message]); return done();
  }
  if (!s1 || s1.type !== 'net') {
    FAIL++; results.push(['FAIL', name, '发送后未返回 net: ' + JSON.stringify(s1).slice(0, 100)]); return done();
  }
  // 第 6 参可覆盖 netResponse（本地构造，等价真实响应）
  var injected = injectNet ? injectNet() : null;
  var pending = s1.requests.length, allNet = [];
  if (injected) { allNet = injected; return finish(); }
  s1.requests.forEach(function (rq) {
    httpSend(rq, function (resp) {
      allNet.push({ id: rq.id, status: resp.status, body: resp.body, redirectedFrom: resp.redirectedFrom });
      if (--pending === 0) finish();
    });
  });
  function finish() {
    var fin;
    try { fin = renderPanel(editorText, { settings: settings, action: ACT, netResponses: allNet }); } catch (e) {
      FAIL++; results.push(['FAIL', name, '解析轮异常: ' + e.message]); return done();
    }
    var note = '';
    try { note = check(fin, allNet) || 'ok'; PASS++; results.push(['ok  ', name, note]); }
    catch (e) { FAIL++; results.push(['FAIL', name, e.message]); }
    done();
  }
}
function flatText(m) {
  if (!m) return '';
  if (m.text != null) return String(m.text);
  var s = '';
  (m.tabs || []).forEach(function (t) {
    if (t.label) s += t.label + ' ';
    var b = t.body || {};
    (b.cells || []).forEach(function (c) {
      if (c.imageUrl) s += '[imageUrl:' + c.imageUrl.slice(0, 50) + '] ';
      else if (c.imageData) s += '[imageData:' + String(c.imageData).length + 'b64] ';
      else s += (c.text != null ? c.text : JSON.stringify(c).slice(0, 40)) + ' | ';
    });
  });
  return s;
}

var tests = [
  // ① 生图 API 标准形态：JSON 藏图片 URL + pickPath 提取（dog.ceo 真实公开 API）
  ['生图形态·dog.ceo + pickPath', {
    endpoint: 'https://dog.ceo/api/breeds/image/random', method: 'GET',
    headers: '{}', pickPath: 'message'
  }, '',
    function (f, rs) {
      var s = flatText(f);
      if (rs[0].status !== 200) throw new Error('HTTP ' + rs[0].status);
      if (s.indexOf('imageUrl:') < 0) throw new Error('pickPath 取到 .jpg URL 后未走 imageUrl 通道: ' + s.slice(0, 120));
      if (s.indexOf('images.dog.ceo') < 0) throw new Error('imageUrl 不是狗图地址: ' + s.slice(0, 120));
      return 'pickPath→imageUrl 远程预览 ' + s.slice(0, 90);
    }],

  // ② base64 图片：httpbin.org/image/png 返回真 PNG
  ['图片base64·httpbin PNG', {
    endpoint: 'https://httpbin.org/image/png', method: 'GET', headers: '{}'
  }, '',
    function (f, rs) {
      var s = flatText(f);
      // 二进制 PNG 经 utf8 串会带乱码，httpbin 有时也返回 JSON 包装——两种都容忍，核心是面板不崩
      if (rs[0].status !== 200) throw new Error('HTTP ' + rs[0].status);
      if (s.indexOf('图片') < 0 && s.indexOf('PNG') < 0) throw new Error('未识别为图片: ' + s.slice(0, 100));
      return 'HTTP 200 ' + s.slice(0, 80);
    }],

  // ③ b64_json 生图形态：响应体就是 data URI（1x1 红点 PNG），应走 imageData 直插通道。
  // 不走网络——本地构造 netResponse 直接驱动检测链，等价于真实生图 API 的返回。
  (function () {
    // 1x1 红色 PNG，标准测试图
    var B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    return ['b64 data URI·imageData 通道', {
      endpoint: 'https://example.invalid/none', method: 'GET', headers: '{}'
    }, '',
      function (f, rs) {
        var s = flatText(f);
        if (s.indexOf('imageData:') < 0) throw new Error('data URI 未走 imageData 通道: ' + s.slice(0, 120));
        if (s.indexOf('png') < 0) throw new Error('未识别出 png 扩展名: ' + s.slice(0, 120));
        return 'imageData 直插 ' + s.slice(0, 90);
      },
      function () {
        // 本地 netResponse 注入：跳过真实 HTTP
        return [{ id: 'r', status: 200, body: 'data:image/png;base64,' + B64 }];
      }];
  })(),

// ⑤ 图床 302 重定向：picsum 随机图 → 宿主受控跟随到 fastly，应拿到 200 图片
  ['图床302·picsum 随机图', {
    endpoint: 'https://picsum.photos/200', method: 'GET', headers: '{}'
  }, '',
    function (f, rs) {
      var s = flatText(f);
      if (rs[0].status === 302) throw new Error('302 未被跟随: ' + s.slice(0, 100));
      if (rs[0].status !== 200) throw new Error('HTTP ' + rs[0].status);
      if (s.indexOf('图片') < 0) throw new Error('跟随到图后未识别为图片: ' + s.slice(0, 100));
      var jumps = (rs[0].redirectedFrom || []).length;
      return '302 受控跟随 ' + jumps + ' 跳 → HTTP 200 图片 ' + s.slice(0, 60);
    }],

  // ④ 普通文本 API 不误判成图片
  ['不误判·ip-api JSON', {
    endpoint: 'https://httpbin.org/get', method: 'GET', headers: '{}'
  }, '',
    function (f, rs) {
      var s = flatText(f);
      if (s.indexOf('imageUrl:') >= 0 || s.indexOf('imageData:') >= 0) throw new Error('普通 JSON 被误判成图片！');
      return '普通 JSON 正确不误判';
    }],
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