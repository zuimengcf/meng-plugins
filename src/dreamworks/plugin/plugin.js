// 梦工厂：不依赖第三方 API 契约的工具箱，第一批四个命令。
//
//   1. 金融行情   汇率（open.er-api.com）+ 虚拟货币（CoinGecko）+ 股价（Yahoo Finance）
//   2. 单位换算   纯本地计算，8 大类（长度/重量/温度/体积/面积/速度/数据/时间）
//   3. 网页抓取   拉 HTML，剥标签取正文（纯 JS，不依赖 readability 库）
//   4. 全球天气   Open-Meteo / wttr.in / 和风，三源都在设置里可切换
//
// 【为什么要 ctx.action 做菜单】net 通道是「发一次回喂一次」的模型，
// 点按入口要同时表达「进哪个命令」，所以每个入口都带 ACTION 参数。
// 面板首屏不动网络：用户先选命令，选完才发请求。

var ACTION = "\uE002ACTION\uE002";

function trim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }

/** 面板首屏：四个命令入口 */
function menuPanel() {
  return {
    type: "tabs",
    tabs: [{
      label: "梦工厂",
      body: {
        type: "grid", cols: 2, cells: [
          { text: "金融行情", commit: ACTION + JSON.stringify({ cmd: "fx" }) },
          { text: "单位换算", commit: ACTION + JSON.stringify({ cmd: "unit" }) },
          { text: "网页抓取", commit: ACTION + JSON.stringify({ cmd: "web" }) },
          { text: "全球天气", commit: ACTION + JSON.stringify({ cmd: "weather" }) }
        ]
      }
    }]
  };
}

/** 返回按钮格子 */
function backCell() {
  return { text: "‹ 返回", commit: ACTION + JSON.stringify({ cmd: "menu" }) };
}

/* ============================ 1. 金融行情 ============================ */

function fxPanel(ctx) {
  var st = ctx.settings || {};
  var base = trim(st.currencyBase || "CNY").toUpperCase();
  if (!/^[A-Z]{3}$/.test(base)) base = "CNY";
  if (!ctx.netResponses) {
    return {
      type: "net",
      requests: [{
        id: "fx",
        url: "https://open.er-api.com/v6/latest/" + base,
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }
  var r = findResp(ctx, "fx");
  if (!r) return { type: "label", text: "汇率请求未发出" };
  if (r.status !== 200) {
    return { type: "label", text: "汇率接口 HTTP " + r.status };
  }
  var out = [];
  try {
    var o = JSON.parse(r.body);
    if (o.result !== "success" || !o.rates) {
      return { type: "label", text: "汇率接口返回异常：" + String(r.body).slice(0, 160) };
    }
    var want = ["USD", "CNY", "EUR", "JPY", "GBP", "HKD", "KRW", "AUD", "CAD", "CHF", "SGD", "RUB"];
    out.push("基准 " + base + " · 更新时间 " + (o.time_last_update_utc || "—"));
    for (var i = 0; i < want.length; i++) {
      var cur = want[i];
      if (cur === base) continue;
      if (o.rates[cur] == null) continue;
      var v = o.rates[cur];
      // 小额货币给 4 位，大额汇率给 2 位，读数不丢精度也不啰嗦
      var s = v >= 1 ? v.toFixed(2) : v.toFixed(4);
      out.push("1 " + base + " = " + s + " " + cur);
    }
  } catch (e) {
    return { type: "label", text: "汇率解析失败：" + e.message };
  }
  var cells = [];
  for (var j = 0; j < out.length; j++) cells.push({ text: out[j], commit: out[j] });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "汇率", body: { type: "grid", cols: 1, cells: cells } }] };
}

function cryptoPanel(ctx) {
  var st = ctx.settings || {};
  var ids = trim(st.cryptoSymbols || "bitcoin,ethereum").replace(/\s+/g, "");
  if (!ids) ids = "bitcoin,ethereum";
  if (!ctx.netResponses) {
    return {
      type: "net",
      requests: [{
        id: "coin",
        url: "https://api.coingecko.com/api/v3/simple/price?ids=" +
          encodeURIComponent(ids) + "&vs_currencies=usd,cny&include_24hr_change=true",
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }
  var r = findResp(ctx, "coin");
  if (!r) return { type: "label", text: "币价请求未发出" };
  if (r.status !== 200) return { type: "label", text: "CoinGecko HTTP " + r.status + "（可能触发限流，稍后再试）" };
  var cells = [];
  try {
    var o = JSON.parse(r.body);
    var keys = Object.keys(o);
    if (keys.length === 0) return { type: "label", text: "没有查到币价，检查币种 id 是否拼对。" };
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var v = o[k] || {};
      var usd = v.usd != null ? "$" + fmtNum(v.usd) : "—";
      var cny = v.cny != null ? "¥" + fmtNum(v.cny) : "—";
      var chg = v.usd_24h_change != null ? v.usd_24h_change : v.cny_24h_change;
      var chgTxt = chg == null ? "" : "  " + (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%";
      var line = k + "  " + usd + " / " + cny + chgTxt;
      cells.push({ text: line, commit: line });
    }
  } catch (e) {
    return { type: "label", text: "币价解析失败：" + e.message };
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "虚拟货币", body: { type: "grid", cols: 1, cells: cells } }] };
}

/** 大数字加千分位；小于 0.01 的用更多小数位 */
function fmtNum(n) {
  if (n == null || isNaN(n)) return "—";
  if (n !== 0 && Math.abs(n) < 0.01) return n.toPrecision(4);
  var s = Math.abs(n) >= 1000 ? n.toFixed(2) : n.toFixed(n >= 100 ? 2 : 4);
  var parts = s.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return parts.join(".");
}

function stockPanel(ctx) {
  var st = ctx.settings || {};
  var lines = String(st.stockSymbols || "").split("\n");
  var syms = [];
  for (var i = 0; i < lines.length; i++) {
    var t = trim(lines[i]);
    if (t) syms.push(t);
  }
  if (syms.length === 0) syms = ["AAPL"];
  // 一次最多取 6 个：net 单轮上限是 8，留余量给其他请求
  syms = syms.slice(0, 6);

  if (!ctx.netResponses) {
    var reqs = [];
    for (var j = 0; j < syms.length; j++) {
      reqs.push({
        id: "s" + j,
        url: "https://query1.finance.yahoo.com/v8/finance/chart/" +
          encodeURIComponent(syms[j]) + "?interval=1d&range=1d",
        method: "GET",
        headers: {
          "Accept": "application/json",
          // Yahoo 对没有 UA 的请求会 429/403，必须带
          "User-Agent": "Mozilla/5.0 (Linux; Android 13)"
        }
      });
    }
    return { type: "net", requests: reqs };
  }

  var cells = [];
  for (var k = 0; k < syms.length; k++) {
    var r = findResp(ctx, "s" + k);
    var sym = syms[k];
    if (!r) { cells.push({ text: sym + "  未发出", commit: "" }); continue; }
    if (r.status !== 200) { cells.push({ text: sym + "  HTTP " + r.status, commit: "" }); continue; }
    try {
      var o = JSON.parse(r.body);
      var res = o.chart && o.chart.result && o.chart.result[0];
      if (!res || !res.meta) { cells.push({ text: sym + "  无数据", commit: "" }); continue; }
      var m = res.meta;
      var price = m.regularMarketPrice;
      var pct = m.regularMarketChangePercent;
      var cur = m.currency || "";
      var arrow = pct == null ? "" : (pct >= 0 ? "▲" : "▼");
      var line = sym + "  " + (price == null ? "—" : fmtNum(price) + " " + cur) +
        (pct == null ? "" : "  " + arrow + Math.abs(pct).toFixed(2) + "%");
      cells.push({ text: line, commit: line });
    } catch (e) {
      cells.push({ text: sym + "  解析失败", commit: "" });
    }
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "股价", body: { type: "grid", cols: 1, cells: cells } }] };
}

function fxMenuPanel() {
  return {
    type: "tabs",
    activeTab: "金融行情",
    tabs: [{
      label: "金融行情",
      body: {
        type: "grid", cols: 1, cells: [
          { text: "汇率换算", commit: ACTION + JSON.stringify({ cmd: "fx", sub: "rate" }) },
          { text: "虚拟货币", commit: ACTION + JSON.stringify({ cmd: "fx", sub: "crypto" }) },
          { text: "常用股价", commit: ACTION + JSON.stringify({ cmd: "fx", sub: "stock" }) },
          backCell()
        ]
      }
    }]
  };
}

/* ============================ 2. 单位换算 ============================ */

// 每类：单位名 → 换算到基准单位的系数
var UNITS = {
  "长度": {
    base: "m",
    map: {
      "毫米 mm": 0.001, "厘米 cm": 0.01, "分米 dm": 0.1, "米 m": 1,
      "千米 km": 1000, "英寸 in": 0.0254, "英尺 ft": 0.3048,
      "码 yd": 0.9144, "英里 mi": 1609.344, "海里 nmi": 1852,
      "里": 500, "尺": 0.3333333333, "寸": 0.03333333333
    }
  },
  "重量": {
    base: "kg",
    map: {
      "毫克 mg": 1e-6, "克 g": 0.001, "千克 kg": 1, "吨 t": 1000,
      "斤": 0.5, "两": 0.05, "磅 lb": 0.45359237, "盎司 oz": 0.028349523125,
      "英石 st": 6.35029318
    }
  },
  "体积": {
    base: "L",
    map: {
      "毫升 mL": 0.001, "升 L": 1, "立方米 m³": 1000,
      "立方厘米 cm³": 0.001, "加仑(美) gal": 3.785411784,
      "加仑(英) gal": 4.54609, "品脱(美) pt": 0.473176473,
      "液量盎司(美) fl oz": 0.0295735295625, "杯(美) cup": 0.2365882365
    }
  },
  "面积": {
    base: "m²",
    map: {
      "平方厘米 cm²": 1e-4, "平方米 m²": 1, "平方千米 km²": 1e6,
      "公顷 ha": 10000, "亩": 666.6666667, "平方英尺 ft²": 0.09290304,
      "平方英寸 in²": 0.00064516, "英亩 acre": 4046.8564224
    }
  },
  "速度": {
    base: "m/s",
    map: {
      "米每秒 m/s": 1, "千米每小时 km/h": 0.2777777778, "英里每小时 mph": 0.44704,
      "节 kn": 0.5144444444, "英尺每秒 ft/s": 0.3048
    }
  },
  "数据": {
    base: "B",
    map: {
      "比特 bit": 0.125, "字节 B": 1, "千字节 KB": 1024, "兆字节 MB": 1048576,
      "吉字节 GB": 1073741824, "太字节 TB": 1099511627776,
      // 厂商口径（1000 进制）另列，避免「买的 1TB 只有 931GB」的困惑
      "千字节 KB(1000)": 1000, "兆字节 MB(1000)": 1e6, "吉字节 GB(1000)": 1e9
    }
  },
  "时间": {
    base: "s",
    map: {
      "毫秒 ms": 0.001, "秒 s": 1, "分钟 min": 60, "小时 h": 3600,
      "天 d": 86400, "周 wk": 604800, "年(365天) yr": 31536000
    }
  },
  // 温度是仿射变换（有零点偏移），不能靠系数乘，值只用来占位让分类出现在菜单里，
  // 实际换算走 [tempConvert]。
  "温度": {
    base: "°C",
    affine: true,
    map: { "摄氏度 °C": 1, "华氏度 °F": 1, "开尔文 K": 1 }
  }
};

function unitMenuPanel() {
  var cats = Object.keys(UNITS);
  var cells = [];
  for (var i = 0; i < cats.length; i++) {
    cells.push({ text: cats[i], commit: ACTION + JSON.stringify({ cmd: "unit", cat: cats[i] }) });
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "单位换算", body: { type: "grid", cols: 2, cells: cells } }] };
}

/** 温度是仿射变换，不能靠系数乘，单独处理 */
function tempConvert(v, from, to) {
  var c;
  if (from === "摄氏度 °C") c = v;
  else if (from === "华氏度 °F") c = (v - 32) * 5 / 9;
  else if (from === "开尔文 K") c = v - 273.15;
  else return NaN;
  if (to === "摄氏度 °C") return c;
  if (to === "华氏度 °F") return c * 9 / 5 + 32;
  if (to === "开尔文 K") return c + 273.15;
  return NaN;
}

/**
 * 单位换算：用户只在输入框放数字，单位全部面板点选。
 *
 * 【交互流】输入 100 → 点「千米 km」（定为源）→ 点「英里 mi」（定为目标）→ 出结果。
 * 状态经 ACTION 通道回喂（from/to 记在 act 里），三次点按各自重渲染面板。
 * 已选源之后，源单位在列表里高亮标记；再点另一个单位即出换算结果。
 * 点「重选」清空状态回到第一步。
 */
function unitPanel(cat, ctx, act, query) {
  var data = UNITS[cat];
  if (!data) return unitMenuPanel();
  // 输入框只取数字（容错：全角、带空格、带旧单位残留都剥掉，只留数值）
  var q = ctx.query == null ? query : ctx.query;
  var num = parseFloat(String(q == null ? "" : q).replace(/[^\d.\-eE+]/g, ""));
  var hasNum = !isNaN(num);

  // 温度单独一类（仿射变换，不走线性 map）
  var names, values;
  if (cat === "温度") {
    names = ["摄氏度 °C", "华氏度 °F", "开尔文 K"];
    values = null; // 用 tempConvert
  } else {
    names = Object.keys(data.map);
  }

  var from = act && act.from;
  var to = act && act.to;
  // 状态合法性：from/to 必须还在本类单位表里（切类后旧状态作废）
  if (from && names.indexOf(from) < 0) from = null;
  if (to && names.indexOf(to) < 0) to = null;

  var cells = [];

  // 步骤提示条
  if (!hasNum) {
    cells.push({ text: "① 在输入框输入数字（如 100），再点单位", commit: "" });
  } else if (!from) {
    cells.push({ text: "② 点选「从」哪个单位：", commit: "" });
  } else if (!to) {
    cells.push({ text: "③ 点选「换到」哪个单位（当前从 " + from + "）：", commit: "" });
  } else {
    cells.push({ text: "已选 " + from + " → " + to + "，点其它单位可再换：", commit: "" });
  }

  // 结果条（from+to+数字齐了才算）
  if (hasNum && from && to && from !== to) {
    var out;
    if (cat === "温度") {
      out = tempConvert(num, from, to);
    } else {
      out = num * data.map[from] / data.map[to];
    }
    var line = fmtNum(num) + " " + from + " = " + fmtNum(out) + " " + to;
    cells.push({ text: "═ " + line + " ═", commit: line });
  }

  // 单位列表：每个单位一行，点按即「设为源」或「设为目标」
  for (var i = 0; i < names.length; i++) {
    var n = names[i];
    var mark = n === from ? "〔从〕" : (n === to ? "〔到〕" : "");
    var hint;
    if (cat === "温度") {
      hint = n === "摄氏度 °C" ? "" : "（=" + tempConvert(0, "摄氏度 °C", n).toFixed(1) + " 于 0°C）";
    } else {
      var f = data.map[n];
      hint = f >= 1 ? "（1 = " + fmtNum(f) + " " + data.base + "）" : "（" + fmtNum(1 / f) + " = 1 " + data.base + "）";
    }
    cells.push({
      text: mark + n + " " + hint,
      // 未选源：这次点按设为源；已选源：设为目标（点同一个源则取消）
      commit: ACTION + JSON.stringify({
        cmd: "unit", cat: cat,
        from: !from ? n : (n === from ? null : from),
        to: !from ? null : (n === from ? null : n)
      })
    });
  }

  // 重选 + 返回
  if (from || to) {
    cells.push({ text: "↻ 重选单位", commit: ACTION + JSON.stringify({ cmd: "unit", cat: cat }) });
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: cat + (hasNum ? " · " + fmtNum(num) : ""), body: { type: "grid", cols: 1, cells: cells } }] };
}

/* ============================ 3. 网页抓取 ============================ */

/** 从 HTML 里剥出正文：去脚本/样式/标签，压空白 */
function htmlToText(html) {
  var s = String(html || "");
  // 先整体去掉 head（title/meta/里面残留的 style script 一锅端），正文只留 body
  var mBody = s.match(/<body[^>]*>[\s\S]*<\/body>/i);
  if (mBody) s = mBody[0];
  // 去 script/style/noscript/svg 整块
  s = s.replace(/<script[\s\S]*?<\/script>/gi, " ");
  s = s.replace(/<style[\s\S]*?<\/style>/gi, " ");
  s = s.replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
  s = s.replace(/<svg[\s\S]*?<\/svg>/gi, " ");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  // 块级标签转换行，行内标签去掉
  s = s.replace(/<\/(p|div|section|article|li|h[1-6]|tr|br|blockquote)>/gi, "\n");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<[^>]+>/g, "");
  // 头部页面元信息也剥掉（head 里只剩 title，避免正文开头混入噪音）
  s = s.replace(/<head[\s\S]*?<\/head>/gi, " ");
  // 实体
  s = s.replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"").replace(/&#39;/gi, "'").replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–").replace(/&hellip;/gi, "…");
  s = s.replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); });
  // 压空白：行内多空白合一，连续空行合一
  s = s.replace(/[ \t\u00a0]+/g, " ");
  s = s.replace(/\n\s*\n+/g, "\n\n");
  return trim(s);
}

function webPanel(query, ctx, act) {
  var st = ctx.settings || {};
  var url = trim(query);
  // 抓取门：输入框只放链接，点面板按钮才真正发请求
  if (!ctx.netResponses && (!act || !act.fetch)) {
    var cells0 = [
      { text: url ? "输入框链接：" + url : "在输入框里粘贴网址，再点「抓取」。", commit: "" },
      { text: "⤓ 抓取此页", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
      backCell()
    ];
    return { type: "tabs", tabs: [{ label: "网页抓取", body: { type: "grid", cols: 1, cells: cells0 } }] };
  }
  if (!ctx.netResponses) {
    if (!url) {
      var cells1 = [
        { text: "先在输入框粘贴网址，再点「抓取」。", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
        backCell()
      ];
      return { type: "tabs", tabs: [{ label: "网页抓取", body: { type: "grid", cols: 1, cells: cells1 } }] };
    }
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    return {
      type: "net",
      requests: [{
        id: "web",
        url: url,
        method: "GET",
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          // 不少站点对无 UA 请求直接 403
          "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
          // 宿主 net 通道按 UTF-8 字符串读响应体，gzip 会让它拿到乱码——明确要求不压缩
          "Accept-Encoding": "identity"
        }
      }]
    };
  }
  var r = findResp(ctx, "web");
  if (!r) return { type: "label", text: "抓取请求未发出" };
  // 人机验证检测（CF Turnstile / reCAPTCHA / 硬盾 403）：这些页面只有真浏览器
  // 环境能通过——切 webviewUrl 格子，把挑战页本身渲染进面板，用户点一下勾选框，
  // WebView 的 Cookie 由宿主代收，页面就绪即回喂重渲染，本函数下一轮自动重抓。
  var bodyHead = String(r.body || "").slice(0, 4000);
  var isChallenge = r.status === 403 || r.status === 503 ||
    /cf-turnstile|challenges\.cloudflare\.com|Just a moment|Attention Required|recaptcha\/api\.js/i.test(bodyHead);
  if (isChallenge) {
    var passed = ctx.cookie && String(ctx.cookie).indexOf("cf_clearance") >= 0;
    var wvCells = [
      { text: passed ? "已通过验证，正在重新抓取…" : "该站有人机验证，请在下方勾选通过：", commit: "" },
      { text: "⤓ 验证后重试抓取", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
      backCell()
    ];
    if (!passed) {
      wvCells.splice(1, 0, { webviewUrl: url || (trim(query) ? "https://" + trim(query).replace(/^https?:\/\//i, "") : "https://www.google.com"), webviewHeight: 300 });
    }
    return { type: "tabs", tabs: [{ label: "网页抓取", body: { type: "grid", cols: 1, cells: wvCells } }] };
  }
  if (r.status !== 200) {
    return {
      type: "tabs", tabs: [{
        label: "网页抓取",
        body: { type: "grid", cols: 1, cells: [{ text: "HTTP " + r.status, commit: "" }, backCell()] }
      }]
    };
  }
  var body = String(r.body || "");
  // 页面是 JSON 时直接格式化，别把 JSON 当 HTML 剥成一行
  var isJson = /^\s*[\[{]/.test(body);
  var text = isJson ? (function () {
    try { return JSON.stringify(JSON.parse(body), null, 2); } catch (e) { return body; }
  })() : htmlToText(body);

  if (!text) {
    return {
      type: "tabs", tabs: [{
        label: "网页抓取",
        body: { type: "grid", cols: 1, cells: [{ text: "抓到的页面没有可读正文（可能是纯前端渲染）。", commit: "" }, backCell()] }
      }]
    };
  }
  var MAX = 4000;
  var truncated = text.length > MAX;
  var shown = truncated ? text.slice(0, MAX) + "\n…（共 " + text.length + " 字符）" : text;
  return {
    type: "tabs", tabs: [{
      label: "网页抓取",
      body: {
        type: "grid", cols: 1, cells: [
          { text: "正文 " + text.length + " 字符" + (truncated ? "（显示前 " + MAX + "）" : ""), commit: "" },
          { text: shown, commit: text, span: 1 },
          { text: truncated ? "↑ 点按上屏全文" : "↑ 点按上屏", commit: "" },
          backCell()
        ]
      }
    }]
  };
}

/* ============================ 4. 全球天气 ============================ */

// WMO 天气代码 → 中文
var WMO = {
  0: "晴", 1: "晴间多云", 2: "多云", 3: "阴",
  45: "雾", 48: "冻雾",
  51: "小毛毛雨", 53: "毛毛雨", 55: "大毛毛雨",
  56: "冻毛毛雨", 57: "强冻毛毛雨",
  61: "小雨", 63: "中雨", 65: "大雨",
  66: "冻雨", 67: "强冻雨",
  71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
  80: "阵雨", 81: "强阵雨", 82: "暴雨",
  85: "阵雪", 86: "强阵雪",
  95: "雷阵雨", 96: "雷阵雨伴冰雹", 99: "强雷阵雨伴冰雹"
};

function wmoText(code) {
  var t = WMO[code];
  return t == null ? ("天气码 " + code) : t;
}

function weatherPanel(query, ctx, act) {
  var st = ctx.settings || {};
  // 输入框优先，空则回落到设置里的「默认城市」。
  // 【为什么要有回落】设置页让用户填了默认城市，如果面板只认输入框，
  // 那一栏就是个假旋钮：填了不生效，每次查天气还得手打一遍城市名。
  var city = trim(query) || trim(st.weatherCity);
  var source = (act && act.source) || st.weatherSource || "open-meteo";
  // 搜索门：输入框只放城市名，点面板上的源才真正发请求
  if (!act || !act.search) {
    return {
      type: "tabs", tabs: [{
        label: "天气", body: { type: "grid", cols: 1, cells: [
          { text: city
            ? ("将查「" + city + "」" + (trim(query) ? "" : "（来自设置里的默认城市）") + "，点下面任一源查询：")
            : "在输入框输入城市名，再点下面任一源查询：", commit: "" },
          { text: "Open-Meteo（免钥·3日预报）", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "open-meteo" }) },
          { text: "wttr.in（免钥·3日预报）", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "wttr" }) },
          { text: "和风天气（需 Key）", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "hefeng" }) },
          backCell()
        ] }
      }]
    };
  }
  if (!city) {
    return {
      type: "tabs", tabs: [{
        label: "天气", body: { type: "grid", cols: 1, cells: [
          { text: "先在输入框输入城市名，再点这里查询。", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: source }) },
          backCell()
        ] }
      }]
    };
  }
  if (!ctx.netResponses) {
    if (source === "wttr") {
      return {
        type: "net",
        requests: [{
          id: "wthr",
          url: "https://wttr.in/" + encodeURIComponent(city) + "?format=j1&lang=zh",
          method: "GET",
          headers: { "Accept": "application/json", "User-Agent": "curl/8" }
        }]
      };
    }
    if (source === "hefeng") {
      var key = trim(st.hefengKey);
      if (!key) {
        return {
          type: "tabs", tabs: [{
            label: "天气",
            body: { type: "grid", cols: 1, cells: [
              { text: "选了和风天气但没填 Key。", commit: "" },
              { text: "去 dev.qweather.com 申请后填进插件设置的「和风天气 Key」。", commit: "" },
              backCell()
            ] }
          }]
        };
      }
      // 和风的城市查询与天气是两次请求，这里用 geo 查询拿 LocationID
      return {
        type: "net",
        requests: [{
          id: "hfgeo",
          url: "https://geoapi.qweather.com/v2/city/lookup?location=" +
            encodeURIComponent(city) + "&key=" + encodeURIComponent(key),
          method: "GET",
          headers: { "Accept": "application/json" }
        }]
      };
    }
    // open-meteo：先地理编码
    return {
      type: "net",
      requests: [{
        id: "geo",
        url: "https://geocoding-api.open-meteo.com/v1/search?name=" +
          encodeURIComponent(city) + "&count=1&language=zh",
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }

  // ---- wttr.in 分支 ----
  if (source === "wttr") {
    var rw = findResp(ctx, "wthr");
    if (!rw) return { type: "label", text: "天气请求未发出" };
    if (rw.status !== 200) return weatherError(rw);
    try {
      var ow = JSON.parse(rw.body);
      var cur = ow.current_condition && ow.current_condition[0];
      var near = ow.nearest_area && ow.nearest_area[0];
      if (!cur) return weatherError(rw);
      var place = near ? (near.areaName[0].value + " " + (near.country[0].value || "")) : city;
      var cells = [];
      cells.push({ text: place, commit: "" });
      cells.push({ text: cur.temp_C + "°C  体感 " + cur.FeelsLikeC + "°C", commit: cur.temp_C + "°C" });
      cells.push({ text: cur.weatherDesc[0].value + "  湿度 " + cur.humidity + "%  风 " + cur.windspeedKmph + " km/h", commit: "" });
      var days = ow.weather || [];
      for (var i = 0; i < Math.min(3, days.length); i++) {
        var d = days[i];
        cells.push({
          text: d.date + "  " + d.mintempC + "~" + d.maxtempC + "°C",
          commit: d.date + " " + d.mintempC + "~" + d.maxtempC + "°C"
        });
      }
      cells.push(backCell());
      return { type: "tabs", tabs: [{ label: "天气", body: { type: "grid", cols: 1, cells: cells } }] };
    } catch (e) {
      return { type: "label", text: "wttr.in 解析失败：" + e.message };
    }
  }

  // ---- 和风分支（两轮：geo → weather）----
  if (source === "hefeng") {
    var key2 = trim(ctx.settings && ctx.settings.hefengKey);
    var geo = findResp(ctx, "hfgeo");
    if (geo && !findResp(ctx, "hfnow")) {
      if (geo.status !== 200) return weatherError(geo);
      var locId;
      try {
        var og = JSON.parse(geo.body);
        if (!og.location || og.location.length === 0) {
          return { type: "label", text: "和风没找到这个城市：" + city };
        }
        locId = og.location[0].id;
        city = og.location[0].name;
      } catch (e) {
        return { type: "label", text: "和风城市解析失败：" + e.message };
      }
      return {
        type: "net",
        requests: [{
          id: "hfnow",
          url: "https://devapi.qweather.com/v7/weather/now?location=" + encodeURIComponent(locId) +
            "&key=" + encodeURIComponent(key2),
          method: "GET",
          headers: { "Accept": "application/json" }
        }]
      };
    }
    var now = findResp(ctx, "hfnow");
    if (!now) return { type: "label", text: "和风天气请求未发出" };
    if (now.status !== 200) return weatherError(now);
    try {
      var oNow = JSON.parse(now.body);
      if (oNow.code !== "200" || !oNow.now) {
        return { type: "label", text: "和风返回码 " + (oNow.code || "?") + "（常见：401 Key 无效，402 超额）" };
      }
      var n = oNow.now;
      var cells2 = [];
      cells2.push({ text: city, commit: "" });
      cells2.push({ text: n.temp + "°C  体感 " + n.feelsLike + "°C", commit: n.temp + "°C" });
      cells2.push({ text: n.text + "  湿度 " + n.humidity + "%  风 " + n.windDir + n.windScale + "级", commit: "" });
      cells2.push({ text: "观测时间 " + n.obsTime, commit: "" });
      cells2.push(backCell());
      return { type: "tabs", tabs: [{ label: "天气", body: { type: "grid", cols: 1, cells: cells2 } }] };
    } catch (e) {
      return { type: "label", text: "和风天气解析失败：" + e.message };
    }
  }

  // ---- open-meteo 分支（两轮：geo → forecast）----
  var geoR = findResp(ctx, "geo");
  var fc = findResp(ctx, "fc");
  if (geoR && !fc) {
    if (geoR.status !== 200) return weatherError(geoR);
    var lat, lon, label;
    try {
      var ogm = JSON.parse(geoR.body);
      if (!ogm.results || ogm.results.length === 0) {
        return { type: "label", text: "没找到这个城市：" + city + "（试试英文名或加省份）" };
      }
      var g = ogm.results[0];
      lat = g.latitude;
      lon = g.longitude;
      label = (g.name || city) + (g.admin1 ? " " + g.admin1 : "") + (g.country ? " " + g.country : "");
    } catch (e) {
      return { type: "label", text: "地理编码解析失败：" + e.message };
    }
    return {
      type: "net",
      requests: [{
        id: "fc",
        url: "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
          "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m" +
          "&daily=weather_code,temperature_2m_max,temperature_2m_min" +
          "&timezone=auto&forecast_days=3",
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }
  if (!fc) return { type: "label", text: "天气请求未发出" };
  if (fc.status !== 200) return weatherError(fc);
  try {
    var o = JSON.parse(fc.body);
    var c = o.current || {};
    var cells3 = [];
    cells3.push({ text: city + (o.timezone ? "（" + o.timezone + "）" : ""), commit: "" });
    cells3.push({
      text: c.temperature_2m + "°C  体感 " + c.apparent_temperature + "°C  " + wmoText(c.weather_code),
      commit: c.temperature_2m + "°C " + wmoText(c.weather_code)
    });
    cells3.push({
      text: "湿度 " + c.relative_humidity_2m + "%  风 " + c.wind_speed_10m + " km/h",
      commit: ""
    });
    var d = o.daily || {};
    var dates = d.time || [];
    for (var j = 0; j < Math.min(3, dates.length); j++) {
      var line = dates[j] + "  " + wmoText(d.weather_code[j]) + "  " +
        Math.round(d.temperature_2m_min[j]) + "~" + Math.round(d.temperature_2m_max[j]) + "°C";
      cells3.push({ text: line, commit: line });
    }
    cells3.push(backCell());
    return { type: "tabs", tabs: [{ label: "天气", body: { type: "grid", cols: 1, cells: cells3 } }] };
  } catch (e) {
    return { type: "label", text: "天气解析失败：" + e.message };
  }
}

function weatherError(r) {
  return {
    type: "tabs", tabs: [{
      label: "天气",
      body: { type: "grid", cols: 1, cells: [
        { text: "天气接口 HTTP " + r.status, commit: "" },
        { text: String(r.body || "").slice(0, 300), commit: "" },
        backCell()
      ] }
    }]
  };
}

/* ============================ 公共 ============================ */

function findResp(ctx, id) {
  var arr = ctx.netResponses || [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] && arr[i].id === id) return arr[i];
  }
  return null;
}

function renderPanel(query, ctx) {
  try {
    var act = ctx.action || {};
    var cmd = act.cmd || "menu";

    if (cmd === "menu") return menuPanel();

    if (cmd === "fx") {
      // 二级：汇率 / 虚拟货币 / 股价
      if (!act.sub) return fxMenuPanel();
      if (act.sub === "rate") return fxPanel(ctx);
      if (act.sub === "crypto") return cryptoPanel(ctx);
      if (act.sub === "stock") return stockPanel(ctx);
      return fxMenuPanel();
    }

    if (cmd === "unit") {
      if (!act.cat) return unitMenuPanel();
      return unitPanel(act.cat, ctx, act, query);
    }

    if (cmd === "web") return webPanel(query, ctx, act);
    if (cmd === "weather") return weatherPanel(query, ctx, act);

    return menuPanel();
  } catch (e) {
    return { type: "label", text: "面板错误: " + (e && e.message ? e.message : e) };
  }
}
