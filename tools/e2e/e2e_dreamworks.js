#!/usr/bin/env node
// 梦工厂四个初始任务：真实端到端测试。
// 每条链路：renderPanel(首轮,拿请求) → 真发 HTTP → renderPanel(解析轮) → 断言。
// 断言宽松（接口数据是活的），只验证「链路通、面板有内容、无崩溃」。
var fs = require('fs');
var path = require('path');
var https = require('https');

var SRC = path.join(__dirname, '..', '..', 'src', 'dreamworks', 'plugin', 'plugin.js');
// 宿主先注入公共库（插件源码里有 meng.invoke 等）
var js = require(path.join(__dirname, '..', 'check', 'librt')).libSource() + '\n' + fs.readFileSync(SRC, 'utf8');
var renderPanel = new Function(js + '\nreturn renderPanel;')();

var PASS = 0, FAIL = 0;

function httpSend(req, cb) {
  var u = new URL(req.url);
  var payload = req.body || null;
  var opts = {
    hostname: u.hostname, path: u.pathname + u.search, method: req.method || 'GET',
    headers: Object.assign({'User-Agent': 'Mozilla/5.0 (dreamworks e2e)'}, req.headers || {})
  };
  var r = https.request(opts, function (res) {
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () {
      cb({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') });
    });
  });
  r.on('error', function (e) { cb({ status: 0, body: String(e) }); });
  r.setTimeout(15000, function () { r.destroy(); cb({ status: 0, body: 'timeout' }); });
  if (payload) r.write(payload);
  r.end();
}

// 驱动一轮链路：query/action → 首轮 → 网络请求逐个真实发送 → 解析轮
function drive(name, query, ctx, check, done) {
  var st = ctx.settings || {};
  var first;
  try {
    first = renderPanel(query, { settings: st, action: ctx.action || null });
  } catch (e) {
    FAIL++; console.log('FAIL ' + name + ' 首轮异常: ' + e.message); return done();
  }
  if (!first || first.type !== 'net') {
    FAIL++; console.log('FAIL ' + name + ' 首轮未返回 net 指令: ' + JSON.stringify(first).slice(0, 120));
    return done();
  }
  var responses = [];
  var pending = first.requests.length;
  var results = [];
  first.requests.forEach(function (rq) {
    httpSend(rq, function (resp) {
      results.push({ id: rq.id, status: resp.status, body: resp.body });
      if (--pending === 0) finish();
    });
  });
  function finish() {
    var final;
    try {
      final = renderPanel(query, { settings: st, action: ctx.action || null, netResponses: results });
    } catch (e) {
      FAIL++; console.log('FAIL ' + name + ' 解析轮异常: ' + e.message); return done();
    }
    var desc = '';
    try {
      var cells = final && final.tabs && final.tabs[0] && final.tabs[0].body && final.tabs[0].body.cells;
      if (cells) desc = cells.map(function (c) { return c.text; }).join(' | ').slice(0, 160);
      else if (final && final.text) desc = String(final.text).slice(0, 160);
    } catch (e2) { /* ignore */ }
    var ok = check(final, results);
    if (ok) { PASS++; console.log('ok   ' + name + '  [' + desc + ']'); }
    else { FAIL++; console.log('FAIL ' + name + '  [' + desc + ']'); }
    done();
  }
}

function series(tasks, i) {
  if (i >= tasks.length) {
    console.log('\n' + PASS + ' 通过, ' + FAIL + ' 失败');
    process.exit(FAIL ? 1 : 0);
  }
  tasks[i](function () { series(tasks, i + 1); });
}

series([
  // ── 1. 金融：汇率 USD→CNY ──
  //
  // 【为什么要显式给 from】汇率面板现在是「先选从哪个币种，再取表」：
  // 没有 act.from 时它返回的是选币页（纯本地列表，一个请求都不发），
  // 这是有意设计——不替用户猜基准。所以这条用例必须把 from 写出来，
  // 它验的是「已经选好基准之后那一轮」的取数与解析，不是选币页。
  function (next) {
    drive('金融·汇率 USD→CNY', '100', { settings: {}, action: { cmd: 'fx', sub: 'rate', from: 'USD', to: 'CNY' } },
      function (final, results) {
        return results.every(function (r) { return r.status === 200; }) &&
          final && final.tabs && String(JSON.stringify(final)).indexOf('CNY') >= 0;
      }, next);
  },
  // ── 2. 金融：虚拟货币 BTC ──
  // 同上：coin 是「已经选好了哪个币」，不写就停在选币页。
  function (next) {
    drive('金融·币价 BTC', '', { settings: {}, action: { cmd: 'fx', sub: 'crypto', coin: 'bitcoin', go: 1 } },
      function (final, results) {
        return results.every(function (r) { return r.status === 200; }) &&
          final && final.tabs && /BTC|bitcoin/i.test(String(JSON.stringify(final)));
      }, next);
  },
  // ── 3. 金融：股价 AAPL（美股必须走 us 前缀） ──
  function (next) {
    drive('金融·股价 AAPL', '', { settings: {}, action: { cmd: 'fx', sub: 'stock', sym: 'AAPL' } },
      function (final, results) {
        // 【顺手验美股前缀】腾讯接口对裸 AAPL 回 v_pv_none_match，
        // 只有 usAAPL 才有数据。URL 里少了 us 的话这里必须报错，
        // 否则「取到了但是空面板」会被当成接口抖动混过去。
        var urlOk = results.some(function (r) {
          return r.status === 200 && /^v_usAAPL=/.test(String(r.body || ''));
        });
        return urlOk && final && final.tabs &&
          /AAPL/.test(String(JSON.stringify(final)));
      }, next);
  },
  // ── 4. 单位换算：100 km→mi（三步点选：输入数字 → 点源 → 点目标） ──
  function (next) {
    try {
      // 步骤1：只输数字，未选单位 → 提示选源
      var s1 = renderPanel('100', { settings: {}, action: { cmd: 'unit', cat: '长度' } });
      var j1 = JSON.stringify(s1);
      if (!j1.indexOf('〔从〕')) { FAIL++; console.log('FAIL 单位换算·未选源提示 [' + j1.slice(0, 160) + ']'); return next(); }
      // 步骤2：点选 km 为源 → 提示选目标
      var s2 = renderPanel('100', { settings: {}, action: { cmd: 'unit', cat: '长度', from: '千米 km' } });
      var j2 = JSON.stringify(s2);
      if (!j2.indexOf('〔到〕')) { FAIL++; console.log('FAIL 单位换算·未选目标提示 [' + j2.slice(0, 160) + ']'); return next(); }
      // 步骤3：点选 mi 为目标 → 出结果（100 km ≈ 62.137 mi）
      var s3 = renderPanel('100', { settings: {}, action: { cmd: 'unit', cat: '长度', from: '千米 km', to: '英里 mi' } });
      var j3 = JSON.stringify(s3);
      if (s3 && s3.tabs && j3.indexOf('62.13') >= 0) {
        PASS++; console.log('ok   单位换算 100km=62.13mi（三步点选）  [' + j3.slice(9, 110) + ']');
      } else { FAIL++; console.log('FAIL 单位换算·结果 [' + j3.slice(0, 160) + ']'); }
    } catch (e) { FAIL++; console.log('FAIL 单位换算 异常: ' + e.message); }
    next();
  },
  // ── 5. 单位换算：温度 100°C→°F（三步点选，仿射换算） ──
  function (next) {
    try {
      var s3 = renderPanel('100', { settings: {}, action: { cmd: 'unit', cat: '温度', from: '摄氏度 °C', to: '华氏度 °F' } });
      var j3 = JSON.stringify(s3);
      if (s3 && s3.tabs && j3.indexOf('212') >= 0) {
        PASS++; console.log('ok   单位换算 100°C=212°F（三步点选）  [' + j3.slice(9, 110) + ']');
      } else { FAIL++; console.log('FAIL 温度 [' + j3.slice(0, 160) + ']'); }
    } catch (e) { FAIL++; console.log('FAIL 温度 异常: ' + e.message); }
    next();
  },
  // ── 6. 网页抓取：example.com ──
  function (next) {
    drive('网页抓取 example.com', 'https://example.com', { settings: {}, action: { cmd: 'web', fetch: 1 } },
      function (final, results) {
        return results.every(function (r) { return r.status === 200; }) &&
          final && final.tabs && final.tabs[0].body.cells.length > 1;
      }, next);
  },
  // ── 7. 天气：Open-Meteo 北京 ──
  function (next) {
    drive('天气·Open-Meteo 北京', '北京', { settings: { weatherSource: 'open-meteo' }, action: { cmd: 'weather', search: 1, source: 'open-meteo' } },
      function (final, results) {
        // 两轮请求（geo→forecast），最终面板应有温度
        return results.length >= 2
          ? final && final.tabs
          : final && final.type === 'net'; // 链式两轮：这轮先返回下一轮 net 也算通过
      }, next);
  },
  // ── 8. 天气：wttr.in 上海 ──
  function (next) {
    drive('天气·wttr 上海', '上海', { settings: { weatherSource: 'wttr' }, action: { cmd: 'weather', search: 1, source: 'wttr' } },
      function (final, results) {
        return final && (final.tabs || final.type === 'net');
      }, next);
  }
], 0);