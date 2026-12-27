/* ============================ 1. 金融行情 ============================ */
/* ---- 金融：公共小工具 ---- */

/** 常用币种：顺序即展示顺序。名称只用于显示，接口只要三字母码。 */
var CCY = [
  ["USD", "美元"], ["CNY", "人民币"], ["EUR", "欧元"], ["JPY", "日元"],
  ["GBP", "英镑"], ["HKD", "港币"], ["KRW", "韩元"], ["TWD", "新台币"],
  ["SGD", "新加坡元"], ["AUD", "澳元"], ["CAD", "加元"], ["CHF", "瑞郎"],
  ["THB", "泰铢"], ["MYR", "马币"], ["RUB", "卢布"], ["INR", "卢比"]
];
var CCY_NAMES = {};
for (var _ci = 0; _ci < CCY.length; _ci++) CCY_NAMES[CCY[_ci][0]] = CCY[_ci][1];

/** 三字母币种码校验；非法返回空串（避免把用户乱打的字拼进 URL） */
function ccyCode(v) {
  var s = trim(v).toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : "";
}

/**
 * 从输入框取数字。
 *
 * 用户常带着符号和千分位打进来（"$1,200" "100元" "3.5万"），这里只剥符号不猜单位：
 * 「万」这类中文量词留给用户自己换成 10000，猜错一次比不猜更麻烦。
 */
function numberIn(q) {
  var s = String(q == null ? "" : q)
    .replace(/[,，\s]/g, "")
    .replace(/[^\d.\-+eE]/g, "");
  var n = parseFloat(s);
  return isNaN(n) || !isFinite(n) ? null : n;
}

/**
 * 网络失败的可读面板。
 *
 * 【为什么不能直接拼 "HTTP " + status】宿主在网络层失败时回的是 status=0，
 * 而 0 不是 HTTP 状态码——拼出来就是「HTTP 0」，用户没有可依据的判断。
 * 新宿主会带 code（no_permission / net_disabled_plugin / read_timeout …）
 * 与 hint（一句能照着做的话），直接显示 hint 即可；老宿主缺这两个字段时
 * 退回 error 原文，至少不是假的状态码。
 */
function netFail(resp, what, retryAction) {
  var cells = [];
  var why;
  if (resp && resp.hint) why = resp.hint;
  else if (resp && resp.error) why = "错误：" + resp.error;
  else why = "请求没有发出去：面板没拿到通道，或插件联网开关是关的。";
  cells.push({ text: "⚠ " + (what || "请求") + "没有成功", commit: "" });
  cells.push({ text: why, commit: "" });
  if (resp && resp.attempts > 1) {
    cells.push({ text: "已自动重试，共 " + resp.attempts + " 次。", commit: "" });
  }
  if (retryAction) {
    cells.push({ text: "↻ 重试", commit: ACTION + JSON.stringify(retryAction) });
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: (what || "网络"), body: { type: "grid", cols: 1, cells: cells } }] };
}

/** 一句话 + 可选重试的提示面板（解析失败、数据为空这类本地错误用） */
function msgPanel(text, retryAction, tabLabel, extra) {
  var cells = [{ text: text, commit: "" }];
  if (extra && extra.webviewUrl) {
    cells.push({ webviewUrl: extra.webviewUrl, webviewHeight: extra.webviewHeight || 300 });
  }
  if (retryAction) cells.push({ text: "↻ 重试", commit: ACTION + JSON.stringify(retryAction) });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: tabLabel || "提示", body: { type: "grid", cols: 1, cells: cells } }] };
}

/**
 * 结果格子的 commit：什么时候「替换输入框」，什么时候「插到光标处」。
 *
 * 【为什么要替换】用户输入 100 查汇率，若结果只是插入，上屏后就成了
 * `100100 CNY = 14 USD`——原来那个 100 还赖在前面，得自己删四个字符。
 * 这跟「点结果就是拿走结果」的直觉相反。
 *
 * 【为什么不能无条件替换】REPLACE 通道是**整段替换输入框全文**。用户在写正文、
 * 顺手查一下换算，结果把整篇文章抹掉，代价远大于多删几个字符。
 * 所以只在「输入框里那个东西本来就是这次计算的输入」时才替换：
 *   · 汇率/单位：把数字、金额符号、千分位、常见单位词剥掉之后什么都不剩；
 *   · 币价/股价：输入框那串是搜索词（短、无换行），点结果就是要那个价。
 * 空输入框不走 REPLACE——宿主会替换失败并降级成插入，没必要先试一遍。
 *
 * @param asSearch true = 输入框是搜索词（币名/代码），不是算式
 * @param unitWords 单位换算时额外要剥掉的词（本类所有单位名与其符号）
 */
function commitResult(text, query, asSearch, unitWords) {
  var REPLACE = "\uE000REPLACE\uE000";
  var s = trim(query);
  if (!s) return text;
  if (asSearch) {
    // 搜索词一定短且单行；写正文时顺手点个价格，不该把正文抹掉
    return (s.length <= 24 && s.indexOf("\n") < 0) ? REPLACE + text : text;
  }
  var rest = s.replace(/[0-9\s.,+\-*/()%$¥€£]|元|人民币|美元|块|角|分|万|千/g, "");
  // 单位换算的输入常带着旧单位（「100米」「100 kg」），不剥掉就会把「米」
  // 当正文，于是不该替换的替换了、该替换的没替换。这里只剥本类单位词。
  if (unitWords) {
    for (var i = 0; i < unitWords.length; i++) {
      var w = unitWords[i];
      if (w) rest = rest.split(w).join("");
    }
  }
  return rest ? text : REPLACE + text;
}
/**
 * 单位表里的名字拆成「要剥掉的词」。
 *
 * 名字是「毫米 mm」这种，中文名和符号都得算进去——用户可能从输入框残留
 * 「100 mm」，也可能写「100毫米」。按长度从长到短剥，否则「毫米」会先被
 * 「米」咬掉一半，剩下「毫」又成了正文。
 */
function unitWords(names) {
  var out = [];
  for (var i = 0; i < names.length; i++) {
    var parts = String(names[i]).split(/\s+/);
    for (var j = 0; j < parts.length; j++) {
      if (parts[j]) out.push(parts[j]);
    }
  }
  out.sort(function (a, b) { return b.length - a.length; });
  return out;
}

/**
 * 汇率换算。
 *
 * 【三件事必须同时成立，缺一件用户就会觉得"不能用"】
 *  1. 输入框里的数字就是金额，不再永远只算 1；
 *  2. 「从」「到」两个币种都能指定，结果直接给出 A→B，不用自己在表里除来除去；
 *  3. 换了「到」是本地重算（同一份 rates 里换一列），不该再打一次网络。
 *
 * 【为什么「从」变了必须重新请求】open.er-api 只给「基准 → 其他」一张表。
 * 换「从」等于换基准，只能重新取；换「到」只是换一列。这个边界做进交互里，
 * 用户切换目标币种时才感觉不到等待。
 */
function fxPanel(ctx, act, query) {
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  act = act || {};
  var from = ccyCode(act.from);
  var to = ccyCode(act.to);
  if (to && to === from) to = "";
  var amount = numberIn(query);
  var base = amount == null ? 1 : amount;
  // 设置里的默认币种只当建议，不替用户开局——理由写在下面的第一步里
  var dft = ccyCode(st.currencyBase);

  // ---- 第一步：选「从」哪个币种（纯本地列表，一个请求都不发） ----
  //
  // 【为什么不自动拿设置里的默认币种开局】换基准等于换整张汇率表，
  // 一进面板就按某个币种发请求，用户拿到的是一份他没选过的牌价；
  // 而且那次请求已经占掉了联网通道，等他换成真正想查的币种又得再跑一趟。
  // 默认币种只用 ★ 标出来当建议，点哪一个是用户的事。
  //
  // 【为什么「换从」也回到这一页】换基准必须重新取，跟第一步是同一件事，
  // 维护两套选币列表只会让两边的币种表慢慢不一致。
  if (!from || act.pick === "from") {
    var pcells = [{
      text: from
        ? "「从」换成哪个币种？（换基准要重新取一次汇率，当前 " + from + "）"
        : "先选「从」哪个币种" + (dft ? "（设置里的默认是 " + dft + "）" : "") + "：",
      commit: ""
    }];
    for (var i = 0; i < CCY.length; i++) {
      var c = CCY[i][0];
      pcells.push({
        text: (c === from ? "● " : (c === dft && !from ? "★ " : "○ ")) + c + " " + CCY[i][1],
        commit: ACTION + JSON.stringify({ cmd: "fx", sub: "rate", from: c, to: to })
      });
    }
    // 已经在汇率页时给一条退路，第一次进来（还没选过）就没有可返回的地方
    if (from) {
      pcells.push({
        text: "‹ 返回汇率",
        commit: ACTION + JSON.stringify({ cmd: "fx", sub: "rate", from: from, to: to })
      });
    }
    pcells.push(backCell());
    return { type: "tabs", tabs: [{ label: "汇率 · 选「从」", body: { type: "grid", cols: 2, cells: pcells } }] };
  }

  var self = { cmd: "fx", sub: "rate", from: from, to: to };
  // ---- 汇率页：到这一步用户已经选过「从」，才真正发请求 ----
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
    return {
      type: "net",
      waiting: "正在取 " + from + " 汇率…",
      requests: [{
        id: "fx",
        url: "https://open.er-api.com/v6/latest/" + from,
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }
  var r = findResp(ctx, "fx");
  if (!r) return netFail(null, "汇率接口", self);
  if (r.status !== 200) return netFail(r, "汇率接口", self);
  var o;
  try { o = JSON.parse(r.body); } catch (e) {
    return msgPanel("汇率解析失败：" + e.message, self, "汇率");
  }
  if (o.result !== "success" || !o.rates) {
    return msgPanel("汇率接口返回异常：" + String(r.body || "").slice(0, 160), self, "汇率");
  }
  var rates = o.rates;
  var cells = [];
  // 结果行：只有「到」定了才出换算结果
  if (to) {
    if (rates[to] == null) {
      cells.push({ text: "接口里没有 " + to + " 的报价，换个目标币种。", commit: "" });
    } else {
      var line = fmtMoney(base) + " " + from + " = " + fmtCash(base * rates[to]) + " " + to;
      // 输入框里的 100 就是这次换算的金额，上屏时要把它换掉，否则成了 100100 CNY = ...
      cells.push({ text: "💱 " + line, commit: commitResult(line, query, false) });
    }
  }
  // 金额来源说明：让用户知道那个数字是从输入框取的，而不是写死 1
  cells.push({
    text: amount == null
      ? "在输入框打数字可换金额（现在按 1 " + from + " 算）"
      : "金额取自输入框：" + fmtMoney(amount) + " " + from,
    commit: ""
  });
  // 改「从」
  cells.push({
    text: "⇄ 把「从」改成别的币种（当前 " + from + "）",
    commit: ACTION + JSON.stringify({ cmd: "fx", sub: "rate", from: from, to: to, pick: "from" })
  });
  // 币种表：点按 = 设为目标「到」，本地重算，不发新请求
  for (var j = 0; j < CCY.length; j++) {
    var cur = CCY[j][0];
    if (cur === from) continue;
    var v = rates[cur];
    if (v == null) continue;
    var one = "1 " + from + " = " + (v >= 1 ? v.toFixed(2) : v.toFixed(4)) + " " + cur;
    cells.push({
      text: (cur === to ? "● " : "○ ") + cur + " " + CCY_NAMES[cur] + "　" + one +
        (amount == null ? "" : "　→ " + fmtCash(base * v)),
      commit: ACTION + JSON.stringify({ cmd: "fx", sub: "rate", from: from, to: cur })
    });
  }
  cells.push({ text: "更新时间 " + (o.time_last_update_utc || "—"), commit: "" });
  cells.push(backCell());
  return {
    type: "tabs",
    tabs: [{ label: "汇率 " + from + (to ? "→" + to : ""), body: { type: "grid", cols: 1, cells: cells } }]
  };
}


/* ---- 虚拟货币 ---- */

/**
 * 热门币种：id（CoinGecko 唯一键）+ 显示用简称。
 *
 * 【为什么要这张表】CoinGecko 只认 id（bitcoin / ethereum），而这些 id 拼法
 * 并不直观（币安币是 binancecoin 不是 bnb，瑞波是 ripple 不是 xrp）。
 * 让用户在设置里背 id 才能用，等于把插件门槛抬到"查文档"级别。
 * 表里的条目点一下就能加/减，输入框也可以直接打简称或中文名来筛。
 */
var COINS = [
  // 主流
  ["bitcoin", "BTC", "比特币"],
  ["ethereum", "ETH", "以太坊"],
  ["tether", "USDT", "泰达币"],
  ["binancecoin", "BNB", "币安币"],
  ["solana", "SOL", "Solana"],
  ["ripple", "XRP", "瑞波"],
  ["usd-coin", "USDC", "USD Coin"],
  ["cardano", "ADA", "艾达币"],
  ["dogecoin", "DOGE", "狗狗币"],
  ["tron", "TRX", "波场"],
  // 公链 / 平台币
  ["avalanche-2", "AVAX", "雪崩"],
  ["chainlink", "LINK", "Chainlink"],
  ["polkadot", "DOT", "波卡"],
  ["sui", "SUI", "Sui"],
  ["toncoin", "TON", "Toncoin"],
  ["near", "NEAR", "NEAR"],
  ["aptos", "APT", "Aptos"],
  ["arbitrum", "ARB", "Arbitrum"],
  ["optimism", "OP", "Optimism"],
  ["polygon-ecosystem-token", "POL", "Polygon"],
  ["cosmos", "ATOM", "Cosmos"],
  ["algorand", "ALGO", "Algorand"],
  ["stellar", "XLM", "恒星币"],
  ["hedera-hashgraph", "HBAR", "Hedera"],
  ["internet-computer", "ICP", "互联网计算机"],
  ["filecoin", "FIL", "Filecoin"],
  ["ethereum-classic", "ETC", "以太经典"],
  ["litecoin", "LTC", "莱特币"],
  ["bitcoin-cash", "BCH", "比特现金"],
  ["uniswap", "UNI", "Uniswap"],
  ["aave", "AAVE", "Aave"],
  ["maker", "MKR", "Maker"],
  ["injective-protocol", "INJ", "Injective"],
  ["sei-network", "SEI", "Sei"],
  // 迷因 / 社区
  ["shiba-inu", "SHIB", "柴犬币"],
  ["pepe", "PEPE", "Pepe"],
  ["dogwifcoin", "WIF", "dogwifhat"],
  ["bonk", "BONK", "Bonk"],
  ["floki", "FLOKI", "Floki"],
  // 老牌 / 特殊
  ["monero", "XMR", "门罗币"],
  ["eos", "EOS", "EOS"],
  ["vechain", "VET", "唯链"],
  ["the-graph", "GRT", "The Graph"],
  ["render-token", "RENDER", "Render"],
  ["fetch-ai", "FET", "Fetch.ai"]
];

/** 当前要展示的币种 id 列表：action 覆盖设置，设置覆盖默认 */
function coinIds(st, act) {
  var raw = (act && act.ids) || st.cryptoSymbols || "bitcoin,ethereum";
  var parts = String(raw).split(",");
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var t = trim(parts[i]).toLowerCase();
    // id 只允许小写字母数字与连字符，别把用户乱打的东西拼进 URL
    if (t && /^[a-z0-9\-]+$/.test(t) && out.indexOf(t) < 0) out.push(t);
  }
  return out.length ? out : ["bitcoin", "ethereum"];
}

/** 输入框里的词 → 匹配到的币种 id（输入框拿来当搜索词时用） */
function coinSearch(q) {
  var s = trim(q).toLowerCase();
  if (!s) return null;
  for (var i = 0; i < COINS.length; i++) {
    var id = COINS[i][0], sym = COINS[i][1].toLowerCase(), cn = COINS[i][2];
    if (id === s || sym === s || cn === s) return id;
    if (id.indexOf(s) === 0 || cn.indexOf(s) >= 0) return id;
  }
  // 表里没有但长得像 id 的，直接用它查（新币种不必等插件更新）
  if (/^[a-z0-9\-]{2,40}$/.test(s)) return s;
  return null;
}

function cryptoPanel(ctx, act, query) {
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  act = act || {};
  // 【单选】一次只查一个币：点列表里的某一行就立刻发请求，不再攒一批。
  var cid = act.coin || "";
  if (!cid) {
    var pc = [{ text: "点一个币，直接看行情", commit: "" }];
    var found = coinSearch(query);
    if (found) {
      var kf = null;
      for (var fi = 0; fi < COINS.length; fi++) if (COINS[fi][0] === found) kf = COINS[fi];
      pc.push({
        text: "输入框匹配：" + (kf ? kf[1] + " " + kf[2] : found),
        commit: ACTION + JSON.stringify({ cmd: "fx", sub: "crypto", coin: found, go: 1 })
      });
    } else if (trim(query)) {
      pc.push({ text: "输入框「" + trim(query).slice(0, 20) + "」没匹配到币种，试试英文简称或中文名。", commit: "" });
    }
    for (var i = 0; i < COINS.length; i++) {
      pc.push({
        text: COINS[i][1] + " " + COINS[i][2],
        commit: ACTION + JSON.stringify({ cmd: "fx", sub: "crypto", coin: COINS[i][0], go: 1 })
      });
    }
    pc.push(backCell());
    return { type: "tabs", tabs: [{ label: "选币", body: { type: "grid", cols: 2, cells: pc } }] };
  }
  var self = { cmd: "fx", sub: "crypto", coin: cid, go: 1 };
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
    return {
      type: "net",
      waiting: "正在取币价…",
      requests: [{
        id: "coin",
        url: "https://api.coingecko.com/api/v3/simple/price?ids=" +
          encodeURIComponent(cid) + "&vs_currencies=usd,cny&include_24hr_change=true",
        method: "GET",
        headers: { "Accept": "application/json" }
      }]
    };
  }
  var r = findResp(ctx, "coin");
  if (!r) return netFail(null, "币价接口", self);
  // 429 是 CoinGecko 最常见的失败，单独说一句，别让用户以为币种拼错了
  if (r.status === 429) {
    return msgPanel("CoinGecko 限流了（免费接口约每分钟 10–30 次），等半分钟再点重试。", self, "虚拟货币");
  }
  if (r.status !== 200) return netFail(r, "币价接口", self);
  var o;
  try { o = JSON.parse(r.body); } catch (e) {
    return msgPanel("币价解析失败：" + e.message, self, "虚拟货币");
  }
  var v = o[cid];
  var cells = [];
  var cn = "", cs = "";
  for (var ci = 0; ci < COINS.length; ci++) if (COINS[ci][0] === cid) { cn = COINS[ci][2]; cs = COINS[ci][1]; }
  if (!v || v.usd == null) {
    cells.push({ text: (cn || cs || cid) + " 没取到报价。", commit: "" });
  } else {
    var chg = v.usd_24h_change;
    var arrow = chg == null ? "" : (chg >= 0 ? "▲" : "▼");
    var line = (cn ? cn + " " : "") + (cs ? cs + " " : "") + fmtNum(v.usd) + " USD" +
      (v.cny != null ? "（" + fmtNum(v.cny) + " CNY）" : "") +
      (chg == null ? "" : "  " + arrow + Math.abs(chg).toFixed(2) + "%");
    cells.push({ text: "🪙 " + line, commit: commitResult(line, query, true) });
  }
  cells.push({ text: "⇄ 换一个币", commit: ACTION + JSON.stringify({ cmd: "fx", sub: "crypto" }) });
  cells.push({ text: "↻ 刷新", commit: ACTION + JSON.stringify(self) });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "虚拟货币", body: { type: "grid", cols: 1, cells: cells } }] };
}

/**
 * 金额格式化：整数不带小数尾巴，小额保精度，千位加逗号。
 *
 * 【为什么不能复用 fmtNum】fmtNum 是为汇率/价格这类「读数」调的，它会把 100
 * 显示成 "100.00"、把 1 显示成 "1.0000"——用在「你输入的 100 元」上，
 * 用户会以为面板在他打字的数字后面自作主张加了东西。金额该原样出现。
 */
function fmtMoney(n) {
  if (n == null || isNaN(n) || !isFinite(n)) return "—";
  var a = Math.abs(n);
  var digits = a >= 1 ? 2 : (a >= 0.01 ? 4 : 6);
  var s = n.toFixed(digits);
  if (s.indexOf(".") >= 0) s = s.replace(/0+$/, "").replace(/\.$/, "");
  var neg = s.charAt(0) === "-";
  if (neg) s = s.slice(1);
  var parts = s.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + parts.join(".");
}

/**
 * 换算结果用的金额格式：整数位保两位小数（14.00），小额保精度但不拖零（0.14）。
 *
 * 与 [fmtMoney]（回显用户输入）分开，是因为两者诉求相反：
 * 回显要「原样」——用户打 100 就该看到 100；结果显示要「像个价格」——
 * 14 后面跟 .00 才读得出这是金额，而 0.1400 又显得啰嗦。
 */
function fmtCash(n) {
  if (n == null || isNaN(n) || !isFinite(n)) return "—";
  var a = Math.abs(n);
  var s;
  if (a >= 0.01) {
    s = n.toFixed(2);
  } else if (a > 0) {
    s = n.toPrecision(4);
    if (s.indexOf("e") >= 0) return s;
  } else {
    s = "0";
  }
  if (s.indexOf(".") >= 0 && a < 1) s = s.replace(/0+$/, "").replace(/\.$/, "");
  var neg = s.charAt(0) === "-";
  if (neg) s = s.slice(1);
  var parts = s.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (neg ? "-" : "") + parts.join(".");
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

/* ---- 股价 ---- */

/**
 * 热门标的：代码 + 中文名 + 市场。
 *
 * 【为什么需要这张表】Yahoo 的代码规则不统一：A 股是 600519.SS / 000001.SZ，
 * 港股是补零的四位数 0700.HK，指数要带 ^，美股才是裸代码。让用户自己记这些
 * 后缀等于要求他先懂交易所缩写——热门表把后缀都编好了，点一下就查。
 *
 * 【为什么带第三列市场】表小的时候混排没问题；上百个标的平铺成一列，
 * 用户找茅台要滑过几十行美股。分市场后默认落在一个市场里，切换是一次点按。
 * 第三列只用于筛选，不参与查价。
 */
var STOCKS = [
  ["AAPL", "苹果", "US"],  // 4.92 万亿
  ["GOOGL", "谷歌A", "US"],  // 3.31 万亿
  ["MSFT", "微软", "US"],  // 3.27 万亿
  ["GOOG", "谷歌C", "US"],  // 3.26 万亿
  ["NVDA", "英伟达", "US"],  // 3.06 万亿
  ["AMZN", "亚马逊", "US"],  // 2.73 万亿
  ["META", "Meta", "US"],  // 1.76 万亿
  ["AVGO", "博通", "US"],  // 1.67 万亿
  ["ANT", "Anthropic", "US"],  // 1.63 万亿
  ["TSLA", "特斯拉", "US"],  // 1.38 万亿
  ["LLY", "礼来", "US"],  // 1.22 万亿
  ["BRK.B", "BRK.B", "US"],  // 1.19 万亿
  ["WMT", "沃尔玛", "US"],  // 9832 亿
  ["MU", "美光", "US"],  // 8589 亿
  ["JPM", "摩根大通", "US"],  // 8044 亿
  ["V", "Visa", "US"],  // 8005 亿
  ["AMD", "超威半导体", "US"],  // 6956 亿
  ["XOM", "埃克森美孚", "US"],  // 6222 亿
  ["JNJ", "强生", "US"],  // 6222 亿
  ["MA", "万事达", "US"],  // 5761 亿
  ["ABBV", "艾伯维", "US"],  // 5140 亿
  ["COST", "好市多", "US"],  // 4655 亿
  ["CSCO", "思科", "US"],  // 4636 亿
  ["PLTR", "Palantir", "US"],  // 4333 亿
  ["KO", "可口可乐", "US"],  // 4052 亿
  ["PG", "宝洁", "US"],  // 4011 亿
  ["CVX", "雪佛龙", "US"],  // 3873 亿
  ["PANW", "Palo Alto", "US"],  // 3611 亿
  ["GE", "通用电气", "US"],  // 3577 亿
  ["HD", "家得宝", "US"],  // 3453 亿
  ["MRK", "默沙东", "US"],  // 3431 亿
  ["BAC", "美国银行", "US"],  // 3128 亿
  ["UNH", "联合健康", "US"],  // 3062 亿
  ["ORCL", "甲骨文", "US"],  // 3030 亿
  ["INTC", "英特尔", "US"],  // 2905 亿
  ["PM", "PM", "US"],  // 2797 亿
  ["RTX", "雷神", "US"],  // 2780 亿
  ["IBM", "IBM", "US"],  // 2602 亿
  ["AMGN", "安进", "US"],  // 2555 亿
  ["NFLX", "奈飞", "US"],  // 2541 亿
  ["MS", "MS", "US"],  // 2535 亿
  ["TXN", "德州仪器", "US"],  // 2521 亿
  ["TMO", "TMO", "US"],  // 2487 亿
  ["AMAT", "应用材料", "US"],  // 2459 亿
  ["CAT", "卡特彼勒", "US"],  // 2425 亿
  ["ANET", "ANET", "US"],  // 2395 亿
  ["CRWD", "CrowdStrike", "US"],  // 2385 亿
  ["LIN", "林德", "US"],  // 2316 亿
  ["GS", "高盛", "US"],  // 2286 亿
  ["LRCX", "拉姆研究", "US"],  // 2275 亿
  ["WFC", "富国银行", "US"],  // 2270 亿
  ["DIS", "迪士尼", "US"],  // 2249 亿
  ["GILD", "吉利德", "US"],  // 2062 亿
  ["AXP", "美国运通", "US"],  // 2015 亿
  ["MCD", "麦当劳", "US"],  // 2003 亿
  ["VZ", "威瑞森", "US"],  // 1987 亿
  ["DELL", "DELL", "US"],  // 1876 亿
  ["KLAC", "KLAC", "US"],  // 1852 亿
  ["WELL", "WELL", "US"],  // 1844 亿
  ["APH", "APH", "US"],  // 1841 亿
  ["PEP", "百事", "US"],  // 1826 亿
  ["GEV", "GEV", "US"],  // 1813 亿
  ["ABT", "ABT", "US"],  // 1803 亿
  ["C", "花旗", "US"],  // 1782 亿
  ["UNP", "UNP", "US"],  // 1703 亿
  ["DE", "迪尔", "US"],  // 1697 亿
  ["BLK", "贝莱德", "US"],  // 1679 亿
  ["NEE", "NEE", "US"],  // 1679 亿
  ["TMUS", "T-Mobile", "US"],  // 1677 亿
  ["QCOM", "高通", "US"],  // 1665 亿
  ["ADI", "ADI", "US"],  // 1634 亿
  ["PFE", "辉瑞", "US"],  // 1586 亿
  ["DHR", "DHR", "US"],  // 1564 亿
  ["SCHW", "SCHW", "US"],  // 1560 亿
  ["COP", "COP", "US"],  // 1518 亿
  ["T", "AT&T", "US"],  // 1518 亿
  ["APP", "AppLovin", "US"],  // 1486 亿
  ["TJX", "TJX", "US"],  // 1479 亿
  ["ACN", "埃森哲", "US"],  // 1411 亿
  ["LMT", "洛克希德马丁", "US"],  // 1410 亿
  ["ISRG", "直觉外科", "US"],  // 1396 亿
  ["CB", "CB", "US"],  // 1361 亿
  ["MRVL", "MRVL", "US"],  // 1340 亿
  ["SPGI", "SPGI", "US"],  // 1333 亿
  ["VRTX", "福泰制药", "US"],  // 1322 亿
  ["CRM", "赛富时", "US"],  // 1310 亿
  ["PGR", "PGR", "US"],  // 1290 亿
  ["LOW", "LOW", "US"],  // 1283 亿
  ["FTNT", "飞塔", "US"],  // 1272 亿
  ["BA", "波音", "US"],  // 1267 亿
  ["MO", "MO", "US"],  // 1254 亿
  ["ETN", "伊顿", "US"],  // 1245 亿
  ["MCK", "MCK", "US"],  // 1237 亿
  ["UBER", "优步", "US"],  // 1233 亿
  ["ADP", "ADP", "US"],  // 1229 亿
  ["BMY", "BMY", "US"],  // 1224 亿
  ["PLD", "安博", "US"],  // 1191 亿
  ["PH", "PH", "US"],  // 1180 亿
  ["SBUX", "星巴克", "US"],  // 1172 亿
  ["STX", "STX", "US"],  // 1170 亿
  ["BKNG", "Booking", "US"],  // 1156 亿
  ["SYK", "SYK", "US"],  // 1144 亿
  ["WDC", "WDC", "US"],  // 1138 亿
  ["CME", "CME", "US"],  // 1126 亿
  ["NEM", "NEM", "US"],  // 1124 亿
  ["MDT", "MDT", "US"],  // 1120 亿
  ["ABNB", "爱彼迎", "US"],  // 1114 亿
  ["REGN", "再生元", "US"],  // 1077 亿
  ["SO", "SO", "US"],  // 1077 亿
  ["MAR", "MAR", "US"],  // 1076 亿
  ["CVS", "CVS", "US"],  // 1026 亿
  ["COF", "COF", "US"],  // 1021 亿
  ["ICE", "ICE", "US"],  // 1006 亿
  ["GD", "GD", "US"],  // 1006 亿
  ["HCA", "HCA", "US"],  // 1005 亿
  ["MRSH", "MRSH", "US"],  // 1002 亿
  ["DUK", "DUK", "US"],  // 989 亿
  ["EQIX", "EQIX", "US"],  // 976 亿
  ["SNDK", "SNDK", "US"],  // 974 亿
  ["MMM", "3M", "US"],  // 964 亿
  ["WM", "WM", "US"],  // 956 亿
  ["MRNA", "MRNA", "US"],  // 951 亿
  ["MPC", "MPC", "US"],  // 947 亿
  ["CMCSA", "康卡斯特", "US"],  // 937 亿
  ["UPS", "UPS", "US"],  // 933 亿
  ["HWM", "HWM", "US"],  // 932 亿
  ["BNY", "BNY", "US"],  // 930 亿
  ["VLO", "VLO", "US"],  // 927 亿
  ["PSX", "PSX", "US"],  // 922 亿
  ["MSI", "MSI", "US"],  // 908 亿
  ["PWR", "PWR", "US"],  // 898 亿
  ["BX", "BX", "US"],  // 895 亿
  ["CSX", "CSX", "US"],  // 892 亿
  ["CTAS", "CTAS", "US"],  // 886 亿
  ["RCL", "RCL", "US"],  // 885 亿
  ["GLW", "GLW", "US"],  // 878 亿
  ["AMT", "美国电塔", "US"],  // 877 亿
  ["TT", "TT", "US"],  // 876 亿
  ["WMB", "WMB", "US"],  // 858 亿
  ["SHW", "宣伟", "US"],  // 850 亿
  ["ECL", "ECL", "US"],  // 850 亿
  ["EMR", "EMR", "US"],  // 847 亿
  ["MNST", "MNST", "US"],  // 837 亿
  ["SNPS", "SNPS", "US"],  // 829 亿
  ["CDNS", "CDNS", "US"],  // 824 亿
  ["MCO", "MCO", "US"],  // 819 亿
  ["USB", "USB", "US"],  // 818 亿
  ["MDLZ", "MDLZ", "US"],  // 818 亿
  ["HLT", "HLT", "US"],  // 813 亿
  ["ADBE", "奥多比", "US"],  // 809 亿
  ["NOC", "诺格", "US"],  // 808 亿
  ["JCI", "JCI", "US"],  // 805 亿
  ["KKR", "KKR", "US"],  // 804 亿
  ["ELV", "ELV", "US"],  // 799 亿
  ["CEG", "星座能源", "US"],  // 794 亿
  ["NOW", "ServiceNow", "US"],  // 784 亿
  ["PNC", "PNC", "US"],  // 783 亿
  ["ITW", "ITW", "US"],  // 780 亿
  ["TRV", "旅行者保险", "US"],  // 778 亿
  ["CL", "CL", "US"],  // 768 亿
  ["DASH", "DoorDash", "US"],  // 751 亿
  ["RSG", "RSG", "US"],  // 749 亿
  ["TGT", "TGT", "US"],  // 744 亿
  ["SPG", "SPG", "US"],  // 735 亿
  ["FCX", "FCX", "US"],  // 732 亿
  ["INTU", "INTU", "US"],  // 731 亿
  ["ORLY", "ORLY", "US"],  // 727 亿
  ["EOG", "EOG", "US"],  // 726 亿
  ["HON", "霍尼韦尔", "US"],  // 723 亿
  ["NSC", "NSC", "US"],  // 720 亿
  ["GM", "GM", "US"],  // 710 亿
  ["AJG", "AJG", "US"],  // 708 亿
  ["TDG", "TDG", "US"],  // 702 亿
  ["FDX", "联邦快递", "US"],  // 697 亿
  ["KMI", "KMI", "US"],  // 691 亿
  ["COR", "COR", "US"],  // 689 亿
  ["CI", "CI", "US"],  // 682 亿
  ["AON", "AON", "US"],  // 682 亿
  ["GWW", "GWW", "US"],  // 667 亿
  ["MPWR", "MPWR", "US"],  // 664 亿
  ["VRT", "VRT", "US"],  // 663 亿
  ["AEP", "AEP", "US"],  // 660 亿
  ["APD", "APD", "US"],  // 655 亿
  ["APO", "APO", "US"],  // 654 亿
  ["URI", "URI", "US"],  // 654 亿
  ["SLB", "SLB", "US"],  // 651 亿
  ["KMB", "KMB", "US"],  // 642 亿
  ["BSX", "BSX", "US"],  // 637 亿
  ["NXPI", "NXPI", "US"],  // 635 亿
  ["TRGP", "TRGP", "US"],  // 624 亿
  ["ALL", "ALL", "US"],  // 621 亿
  ["NDAQ", "NDAQ", "US"],  // 618 亿
  ["CAH", "CAH", "US"],  // 618 亿
  ["PSA", "PSA", "US"],  // 618 亿
  ["DLR", "DLR", "US"],  // 615 亿
  ["EW", "EW", "US"],  // 609 亿
  ["ROST", "ROST", "US"],  // 605 亿
  ["HOOD", "HOOD", "US"],  // 604 亿
  ["CRH", "CRH", "US"],  // 602 亿
  ["FAST", "FAST", "US"],  // 601 亿
  ["DDOG", "Datadog", "US"],  // 597 亿
  ["TEL", "TEL", "US"],  // 591 亿
  ["CMI", "CMI", "US"],  // 583 亿
  ["AFL", "AFL", "US"],  // 579 亿
  ["BDX", "BDX", "US"],  // 569 亿
  ["NUE", "NUE", "US"],  // 566 亿
  ["PCAR", "PCAR", "US"],  // 564 亿
  ["CVNA", "CVNA", "US"],  // 563 亿
  ["DAL", "DAL", "US"],  // 563 亿
  ["D", "D", "US"],  // 560 亿
  ["IDXX", "IDXX", "US"],  // 560 亿
  ["O", "O", "US"],  // 559 亿
  ["MET", "MET", "US"],  // 558 亿
  ["HPE", "HPE", "US"],  // 555 亿
  ["OKE", "OKE", "US"],  // 550 亿
  ["GRMN", "GRMN", "US"],  // 531 亿
  ["AME", "AME", "US"],  // 525 亿
  ["LITE", "LITE", "US"],  // 521 亿
  ["BE", "BE", "US"],  // 520 亿
  ["HONA", "HONA", "US"],  // 514 亿
  ["VMRK", "VMRK", "US"],  // 513 亿
  ["NKE", "耐克", "US"],  // 507 亿
  ["CMG", "CMG", "US"],  // 506 亿
  ["TFC", "TFC", "US"],  // 505 亿
  ["AZO", "AZO", "US"],  // 504 亿
  ["COHR", "COHR", "US"],  // 504 亿
  ["KEYS", "KEYS", "US"],  // 503 亿
  ["SRE", "SRE", "US"],  // 501 亿
  ["OXY", "OXY", "US"],  // 501 亿
  ["HUM", "HUM", "US"],  // 498 亿
  ["A", "A", "US"],  // 496 亿
  ["LHX", "LHX", "US"],  // 495 亿
  ["XEL", "XEL", "US"],  // 485 亿
  ["FERG", "FERG", "US"],  // 481 亿
  ["ETR", "ETR", "US"],  // 480 亿
  ["WAB", "WAB", "US"],  // 480 亿
  ["ADSK", "ADSK", "US"],  // 477 亿
  ["FANG", "FANG", "US"],  // 475 亿
  ["KDP", "KDP", "US"],  // 470 亿
  ["VTR", "VTR", "US"],  // 469 亿
  ["DVN", "DVN", "US"],  // 466 亿
  ["F", "福特", "US"],  // 466 亿
  ["EBAY", "EBAY", "US"],  // 464 亿
  ["ROP", "ROP", "US"],  // 463 亿
  ["LYV", "LYV", "US"],  // 462 亿
  ["PYPL", "PayPal", "US"],  // 461 亿
  ["BKR", "BKR", "US"],  // 461 亿
  ["MSCI", "MSCI", "US"],  // 458 亿
  ["YUM", "YUM", "US"],  // 454 亿
  ["WAT", "WAT", "US"],  // 453 亿
  ["EXC", "EXC", "US"],  // 451 亿
  ["XYZ", "XYZ", "US"],  // 451 亿
  ["VYLR", "VYLR", "US"],  // 447 亿
  ["BIIB", "BIIB", "US"],  // 446 亿
  ["RKT", "RKT", "US"],  // 441 亿
  ["TTWO", "TTWO", "US"],  // 434 亿
  ["VEEV", "VEEV", "US"],  // 433 亿
  ["ED", "ED", "US"],  // 433 亿
  ["VST", "VST", "US"],  // 426 亿
  ["ROK", "ROK", "US"],  // 424 亿
  ["STT", "STT", "US"],  // 422 亿
  ["IQV", "IQV", "US"],  // 421 亿
  ["FITB", "FITB", "US"],  // 419 亿
  ["CARR", "CARR", "US"],  // 410 亿
  ["AMP", "AMP", "US"],  // 405 亿
  ["FOXA", "FOXA", "US"],  // 400 亿
  ["MLM", "MLM", "US"],  // 399 亿
  ["CCL", "CCL", "US"],  // 396 亿
  ["EL", "EL", "US"],  // 396 亿
  ["PAYX", "PAYX", "US"],  // 394 亿
  ["CBOE", "CBOE", "US"],  // 391 亿
  ["WDAY", "WDAY", "US"],  // 390 亿
  ["KR", "KR", "US"],  // 390 亿
  ["CBRE", "CBRE", "US"],  // 389 亿
  ["AIG", "AIG", "US"],  // 386 亿
  ["SYY", "SYY", "US"],  // 385 亿
  ["DHI", "DHI", "US"],  // 384 亿
  ["FIX", "FIX", "US"],  // 384 亿
  ["WEC", "WEC", "US"],  // 379 亿
  ["VMC", "VMC", "US"],  // 370 亿
  ["UAL", "UAL", "US"],  // 368 亿
  ["CCI", "CCI", "US"],  // 364 亿
  ["PRU", "PRU", "US"],  // 363 亿
  ["HSY", "HSY", "US"],  // 361 亿
  ["FOX", "FOX", "US"],  // 359 亿
  ["PEG", "PEG", "US"],  // 359 亿
  ["SKYD", "SKYD", "US"],  // 356 亿
  ["GEHC", "GEHC", "US"],  // 355 亿
  ["TER", "TER", "US"],  // 352 亿
  ["P", "P", "US"],  // 352 亿
  ["IBKR", "IBKR", "US"],  // 349 亿
  ["ODFL", "ODFL", "US"],  // 348 亿
  ["CIEN", "CIEN", "US"],  // 345 亿
  ["OKTA", "OKTA", "US"],  // 342 亿
  ["SN", "SN", "US"],  // 340 亿
  ["HIG", "HIG", "US"],  // 337 亿
  ["RMD", "RMD", "US"],  // 334 亿
  ["MTD", "MTD", "US"],  // 332 亿
  ["ZTS", "ZTS", "US"],  // 331 亿
  ["EXR", "EXR", "US"],  // 329 亿
  ["IR", "IR", "US"],  // 327 亿
  ["ACGL", "ACGL", "US"],  // 326 亿
  ["MCHP", "MCHP", "US"],  // 324 亿
  ["WTW", "WTW", "US"],  // 323 亿
  ["AXON", "Axon", "US"],  // 321 亿
  ["NTAP", "NTAP", "US"],  // 321 亿
  ["AWK", "AWK", "US"],  // 314 亿
  ["EQT", "EQT", "US"],  // 308 亿
  ["LH", "LH", "US"],  // 307 亿
  ["IRM", "IRM", "US"],  // 305 亿
  ["EXPE", "EXPE", "US"],  // 304 亿
  ["TDY", "TDY", "US"],  // 302 亿
  ["DG", "DG", "US"],  // 302 亿
  ["CNC", "CNC", "US"],  // 301 亿
  ["ILMN", "ILMN", "US"],  // 300 亿
  ["PCG", "PCG", "US"],  // 299 亿
  ["STLD", "STLD", "US"],  // 297 亿
  ["ARES", "ARES", "US"],  // 295 亿
  ["ADM", "ADM", "US"],  // 294 亿
  ["AEE", "AEE", "US"],  // 291 亿
  ["VRSN", "VRSN", "US"],  // 291 亿
  ["DGX", "DGX", "US"],  // 291 亿
  ["KHC", "KHC", "US"],  // 291 亿
  ["RJF", "RJF", "US"],  // 290 亿
  ["DXCM", "DXCM", "US"],  // 290 亿
  ["VLTO", "VLTO", "US"],  // 281 亿
  ["ATO", "ATO", "US"],  // 280 亿
  ["EME", "EME", "US"],  // 280 亿
  ["NTRS", "NTRS", "US"],  // 280 亿
  ["CPRT", "CPRT", "US"],  // 279 亿
  ["CPAY", "CPAY", "US"],  // 279 亿
  ["DTE", "DTE", "US"],  // 275 亿
  ["DLTR", "DLTR", "US"],  // 275 亿
  ["CTSH", "CTSH", "US"],  // 275 亿
  ["ECHO", "ECHO", "US"],  // 274 亿
  ["MTB", "MTB", "US"],  // 274 亿
  ["CASY", "CASY", "US"],  // 273 亿
  ["WRB", "WRB", "US"],  // 272 亿
  ["CINF", "CINF", "US"],  // 271 亿
  ["VRSK", "VRSK", "US"],  // 271 亿
  ["OTIS", "OTIS", "US"],  // 270 亿
  ["ULTA", "ULTA", "US"],  // 267 亿
  ["PPG", "PPG", "US"],  // 266 亿
  ["CHD", "CHD", "US"],  // 263 亿
  ["VICI", "VICI", "US"],  // 262 亿
  ["DRI", "DRI", "US"],  // 262 亿
  ["CNP", "CNP", "US"],  // 262 亿
  ["FLEX", "FLEX", "US"],  // 262 亿
  ["FE", "FE", "US"],  // 261 亿
  ["DOV", "DOV", "US"],  // 260 亿
  ["ES", "ES", "US"],  // 260 亿
  ["EXPD", "EXPD", "US"],  // 260 亿
  ["FISV", "FISV", "US"],  // 259 亿
  ["COIN", "Coinbase", "US"],  // 258 亿
  ["TWLO", "TWLO", "US"],  // 256 亿
  ["WST", "WST", "US"],  // 255 亿
  ["HBAN", "HBAN", "US"],  // 255 亿
  ["HPQ", "HPQ", "US"],  // 251 亿
  ["ON", "ON", "US"],  // 248 亿
  ["PPL", "PPL", "US"],  // 247 亿
  ["OMC", "OMC", "US"],  // 245 亿
  ["STE", "STE", "US"],  // 244 亿
  ["STZ", "STZ", "US"],  // 243 亿
  ["BRO", "BRO", "US"],  // 242 亿
  ["JBL", "JBL", "US"],  // 239 亿
  ["INCY", "INCY", "US"],  // 238 亿
  ["TPR", "TPR", "US"],  // 238 亿
  ["LVS", "LVS", "US"],  // 237 亿
  ["EIX", "EIX", "US"],  // 233 亿
  ["RL", "RL", "US"],  // 231 亿
  ["HAL", "HAL", "US"],  // 230 亿
  ["GPN", "GPN", "US"],  // 230 亿
  ["CFG", "CFG", "US"],  // 230 亿
  ["PHM", "PHM", "US"],  // 228 亿
  ["FFIV", "FFIV", "US"],  // 227 亿
  ["HUBB", "HUBB", "US"],  // 227 亿
  ["BR", "BR", "US"],  // 223 亿
  ["Q", "Q", "US"],  // 222 亿
  ["XYL", "XYL", "US"],  // 220 亿
  ["VTRS", "VTRS", "US"],  // 220 亿
  ["CMS", "CMS", "US"],  // 217 亿
  ["TSN", "TSN", "US"],  // 216 亿
  ["PKG", "PKG", "US"],  // 215 亿
  ["LUV", "LUV", "US"],  // 214 亿
  ["PTC", "PTC", "US"],  // 214 亿
  ["WSM", "WSM", "US"],  // 214 亿
  ["L", "L", "US"],  // 213 亿
  ["CDW", "CDW", "US"],  // 209 亿
  ["SW", "SW", "US"],  // 207 亿
  ["RF", "RF", "US"],  // 207 亿
  ["JBHT", "JBHT", "US"],  // 207 亿
  ["EFX", "EFX", "US"],  // 206 亿
  ["TROW", "TROW", "US"],  // 205 亿
  ["DD", "DD", "US"],  // 205 亿
  ["IFF", "IFF", "US"],  // 205 亿
  ["BBY", "BBY", "US"],  // 204 亿
  ["NRG", "NRG", "US"],  // 203 亿
  ["ZBH", "ZBH", "US"],  // 202 亿
  ["NI", "NI", "US"],  // 202 亿
  ["CHTR", "CHTR", "US"],  // 201 亿
  ["AMCR", "AMCR", "US"],  // 197 亿
  ["SYF", "SYF", "US"],  // 195 亿
  ["EVRG", "EVRG", "US"],  // 191 亿
  ["PFG", "PFG", "US"],  // 190 亿
  ["FTV", "FTV", "US"],  // 190 亿
  ["KEY", "KEY", "US"],  // 189 亿
  ["EXE", "EXE", "US"],  // 188 亿
  ["SBAC", "SBA通信", "US"],  // 188 亿
  ["GEN", "GEN", "US"],  // 186 亿
  ["DOW", "DOW", "US"],  // 185 亿
  ["SWKS", "SWKS", "US"],  // 184 亿
  ["TSCO", "TSCO", "US"],  // 184 亿
  ["RDDT", "RDDT", "US"],  // 183 亿
  ["NDSN", "NDSN", "US"],  // 182 亿
  ["FDXF", "FDXF", "US"],  // 181 亿
  ["LNT", "LNT", "US"],  // 181 亿
  ["LEN", "LEN", "US"],  // 181 亿
  ["ROL", "ROL", "US"],  // 178 亿
  ["SNA", "SNA", "US"],  // 178 亿
  ["TPL", "TPL", "US"],  // 176 亿
  ["J", "J", "US"],  // 174 亿
  ["LDOS", "LDOS", "US"],  // 173 亿
  ["ESS", "ESS", "US"],  // 173 亿
  ["HST", "HST", "US"],  // 172 亿
  ["BG", "BG", "US"],  // 169 亿
  ["GIS", "GIS", "US"],  // 169 亿
  ["BALL", "BALL", "US"],  // 169 亿
  ["GPC", "GPC", "US"],  // 168 亿
  ["HAS", "HAS", "US"],  // 166 亿
  ["IEX", "IEX", "US"],  // 166 亿
  ["CHRW", "CHRW", "US"],  // 166 亿
  ["KIM", "KIM", "US"],  // 166 亿
  ["RVTY", "RVTY", "US"],  // 165 亿
  ["TYL", "TYL", "US"],  // 164 亿
  ["BEN", "BEN", "US"],  // 163 亿
  ["IP", "IP", "US"],  // 161 亿
  ["MAS", "MAS", "US"],  // 160 亿
  ["AKAM", "AKAM", "US"],  // 158 亿
  ["NWS", "NWS", "US"],  // 157 亿
  ["ALLE", "ALLE", "US"],  // 157 亿
  ["INVH", "INVH", "US"],  // 157 亿
  ["CF", "CF", "US"],  // 157 亿
  ["CRL", "CRL", "US"],  // 157 亿
  ["TKO", "TKO", "US"],  // 155 亿
  ["FSLR", "FSLR", "US"],  // 155 亿
  ["LYB", "LYB", "US"],  // 153 亿
  ["SWK", "SWK", "US"],  // 151 亿
  ["AIZ", "AIZ", "US"],  // 147 亿
  ["WY", "WY", "US"],  // 146 亿
  ["ZBRA", "ZBRA", "US"],  // 145 亿
  ["EG", "EG", "US"],  // 144 亿
  ["SMCI", "SMCI", "US"],  // 142 亿
  ["SOLV", "SOLV", "US"],  // 142 亿
  ["NVR", "NVR", "US"],  // 141 亿
  ["ERIE", "ERIE", "US"],  // 140 亿
  ["NWSA", "NWSA", "US"],  // 140 亿
  ["SJM", "SJM", "US"],  // 139 亿
  ["DOC", "DOC", "US"],  // 138 亿
  ["CLX", "CLX", "US"],  // 137 亿
  ["TXT", "TXT", "US"],  // 137 亿
  ["AVY", "AVY", "US"],  // 137 亿
  ["REG", "REG", "US"],  // 136 亿
  ["APA", "APA", "US"],  // 134 亿
  ["MAA", "MAA", "US"],  // 134 亿
  ["BAX", "BAX", "US"],  // 132 亿
  ["BF.B", "BF.B", "US"],  // 132 亿
  ["CSGP", "CSGP", "US"],  // 131 亿
  ["FICO", "FICO", "US"],  // 131 亿
  ["MKC", "MKC", "US"],  // 130 亿
  ["LII", "LII", "US"],  // 123 亿
  ["IVZ", "IVZ", "US"],  // 122 亿
  ["HII", "HII", "US"],  // 122 亿
  ["DPZ", "DPZ", "US"],  // 121 亿
  ["TRMB", "TRMB", "US"],  // 121 亿
  ["GNRC", "GNRC", "US"],  // 121 亿
  ["FIS", "FIS", "US"],  // 118 亿
  ["PNW", "PNW", "US"],  // 118 亿
  ["GDDY", "GDDY", "US"],  // 117 亿
  ["UDR", "UDR", "US"],  // 116 亿
  ["COO", "COO", "US"],  // 114 亿
  ["IT", "IT", "US"],  // 113 亿
  ["GL", "GL", "US"],  // 111 亿
  ["PNR", "PNR", "US"],  // 110 亿
  ["FDS", "FDS", "US"],  // 109 亿
  ["JKHY", "JKHY", "US"],  // 107 亿
  ["ALGN", "ALGN", "US"],  // 104 亿
  ["LULU", "LULU", "US"],  // 103 亿
  ["UHS", "UHS", "US"],  // 103 亿
  ["HRL", "HRL", "US"],  // 102 亿
  ["DECK", "DECK", "US"],  // 101 亿
  ["DVA", "DVA", "US"],  // 101 亿
  ["BXP", "BXP", "US"],  // 101 亿
  ["CPT", "CPT", "US"],  // 97 亿
  ["HSIC", "HSIC", "US"],  // 96 亿
  ["FRT", "FRT", "US"],  // 94 亿
  ["PODD", "PODD", "US"],  // 94 亿
  ["ALB", "ALB", "US"],  // 93 亿
  ["NCLH", "NCLH", "US"],  // 88 亿
  ["WYNN", "WYNN", "US"],  // 87 亿
  ["AOS", "AOS", "US"],  // 86 亿
  ["MGM", "MGM", "US"],  // 84 亿
  ["APTV", "APTV", "US"],  // 74 亿
  ["MOS", "MOS", "US"],  // 66 亿
  ["ARE", "ARE", "US"],  // 66 亿
  ["601398.SS", "工商银行", "CN"],  // 3.13 万亿
  ["601939.SS", "建设银行", "CN"],  // 3.03 万亿
  ["688825.SS", "长鑫科技", "CN"],  // 2.72 万亿
  ["601288.SS", "农业银行", "CN"],  // 2.58 万亿
  ["600941.SS", "中国移动", "CN"],  // 2.27 万亿
  ["601988.SS", "中国银", "CN"],  // 2.22 万亿
  ["601857.SS", "中国石油", "CN"],  // 2.18 万亿
  ["600519.SS", "贵州茅台", "CN"],  // 1.94 万亿
  ["600938.SS", "中国海油", "CN"],  // 1.39 万亿
  ["601088.SS", "中国神华", "CN"],  // 1.09 万亿
  ["600036.SS", "招商银行", "CN"],  // 1.07 万亿
  ["688981.SS", "中芯国际", "CN"],  // 1.02 万亿
  ["601628.SS", "中国人寿", "CN"],  // 1.01 万亿
  ["601318.SS", "中国平安", "CN"],  // 9974 亿
  ["300750.SZ", "宁德时代", "CN"],  // 9618 亿
  ["601328.SS", "交通银", "CN"],  // 7476 亿
  ["600900.SS", "长江电力", "CN"],  // 7468 亿
  ["601138.SS", "工业富联", "CN"],  // 7384 亿
  ["002594.SZ", "比亚迪", "CN"],  // 7117 亿
  ["000333.SZ", "美的集团", "CN"],  // 7014 亿
  ["600028.SS", "中国石化", "CN"],  // 6845 亿
  ["601899.SS", "紫金矿业", "CN"],  // 6689 亿
  ["601658.SS", "邮储银", "CN"],  // 6629 亿
  ["601728.SS", "中国电信", "CN"],  // 6241 亿
  ["688256.SS", "寒武纪", "CN"],  // 6189 亿
  ["601998.SS", "中信银行", "CN"],  // 5092 亿
  ["300308.SZ", "中际旭创", "CN"],  // 4906 亿
  ["688041.SS", "海光信息", "CN"],  // 4586 亿
  ["688235.SS", "百济神州", "CN"],  // 4561 亿
  ["603259.SS", "药明康德", "CN"],  // 4471 亿
  ["601166.SS", "兴业银行", "CN"],  // 4084 亿
  ["600030.SS", "中信证券", "CN"],  // 3983 亿
  ["688347.SS", "华虹宏力", "CN"],  // 3836 亿
  ["002371.SZ", "北方华创", "CN"],  // 3802 亿
  ["002475.SZ", "立讯精密", "CN"],  // 3544 亿
  ["600000.SS", "浦发银行", "CN"],  // 3391 亿
  ["600276.SS", "恒瑞医药", "CN"],  // 3287 亿
  ["002415.SZ", "海康威视", "CN"],  // 3262 亿
  ["601319.SS", "中国人保", "CN"],  // 3202 亿
  ["601601.SS", "中国太保", "CN"],  // 3184 亿
  ["000858.SZ", "五 粮 液", "CN"],  // 3080 亿
  ["688836.SS", "宇树科技", "CN"],  // 2989 亿
  ["300059.SZ", "东方财富", "CN"],  // 2894 亿
  ["688820.SS", "盛合晶微", "CN"],  // 2891 亿
  ["601225.SS", "陕西煤业", "CN"],  // 2822 亿
  ["600150.SS", "中国船舶", "CN"],  // 2778 亿
  ["603993.SS", "洛阳钼业", "CN"],  // 2694 亿
  ["601211.SS", "国泰海通", "CN"],  // 2688 亿
  ["601919.SS", "中远海控", "CN"],  // 2648 亿
  ["601816.SS", "京沪高铁", "CN"],  // 2598 亿
  ["002714.SZ", "牧原股份", "CN"],  // 2572 亿
  ["300502.SZ", "新易盛", "CN"],  // 2570 亿
  ["688012.SS", "中微公司", "CN"],  // 2526 亿
  ["600919.SS", "江苏银行", "CN"],  // 2479 亿
  ["003816.SZ", "中国广核", "CN"],  // 2464 亿
  ["002142.SZ", "宁波银行", "CN"],  // 2314 亿
  ["000001.SZ", "平安银行", "CN"],  // 2309 亿
  ["300760.SZ", "迈瑞医疗", "CN"],  // 2278 亿
  ["000651.SZ", "格力电器", "CN"],  // 2231 亿
  ["600309.SS", "万华化学", "CN"],  // 2221 亿
  ["600690.SS", "海尔智家", "CN"],  // 2207 亿
  ["603288.SS", "海天味业", "CN"],  // 2188 亿
  ["600887.SS", "伊利股份", "CN"],  // 2185 亿
  ["600025.SS", "华能水电", "CN"],  // 2150 亿
  ["601869.SS", "长飞光纤", "CN"],  // 2072 亿
  ["601995.SS", "中金公司", "CN"],  // 2067 亿
  ["600406.SS", "国电南瑞", "CN"],  // 2027 亿
  ["601985.SS", "中国核电", "CN"],  // 1991 亿
  ["601668.SS", "中国建筑", "CN"],  // 1979 亿
  ["601766.SS", "中国中车", "CN"],  // 1969 亿
  ["603268.SS", "恒力重工", "CN"],  // 1947 亿
  ["601818.SS", "光大银行", "CN"],  // 1903 亿
  ["600809.SS", "山西汾酒", "CN"],  // 1890 亿
  ["688072.SS", "拓荆科技", "CN"],  // 1871 亿
  ["601898.SS", "中煤能源", "CN"],  // 1824 亿
  ["600930.SS", "华电新能", "CN"],  // 1781 亿
  ["688801.SS", "燧原科技", "CN"],  // 1773 亿
  ["600188.SS", "兖矿能源", "CN"],  // 1757 亿
  ["002352.SZ", "顺丰控股", "CN"],  // 1752 亿
  ["688802.SS", "沐曦股份", "CN"],  // 1744 亿
  ["600031.SS", "三一重工", "CN"],  // 1736 亿
  ["688008.SS", "澜起科技", "CN"],  // 1734 亿
  ["002379.SZ", "宏桥控股", "CN"],  // 1718 亿
  ["601066.SS", "中信建投", "CN"],  // 1668 亿
  ["000338.SZ", "潍柴动力", "CN"],  // 1636 亿
  ["601336.SS", "新华保险", "CN"],  // 1632 亿
  ["601009.SS", "南京银行", "CN"],  // 1623 亿
  ["000725.SZ", "京东方Ａ", "CN"],  // 1612 亿
  ["600989.SS", "宝丰能源", "CN"],  // 1566 亿
  ["600183.SS", "生益科技", "CN"],  // 1565 亿
  ["300124.SZ", "汇川技术", "CN"],  // 1548 亿
  ["601688.SS", "华泰证券", "CN"],  // 1544 亿
  ["603986.SS", "兆易创新", "CN"],  // 1543 亿
  ["688795.SS", "摩尔线程", "CN"],  // 1534 亿
  ["300394.SZ", "天孚通信", "CN"],  // 1533 亿
  ["002916.SZ", "深南电路", "CN"],  // 1528 亿
  ["600016.SS", "民生银行", "CN"],  // 1519 亿
  ["000776.SZ", "广发证券", "CN"],  // 1512 亿
  ["002463.SZ", "沪电股份", "CN"],  // 1504 亿
  ["300033.SZ", "同花顺", "CN"],  // 1498 亿
  ["600660.SS", "福耀玻璃", "CN"],  // 1486 亿
  ["300604.SZ", "长川科技", "CN"],  // 1456 亿
  ["002384.SZ", "东山精密", "CN"],  // 1435 亿
  ["002050.SZ", "三花智控", "CN"],  // 1429 亿
  ["601100.SS", "恒立液压", "CN"],  // 1420 亿
  ["300274.SZ", "阳光电源", "CN"],  // 1411 亿
  ["300999.SZ", "金龙鱼", "CN"],  // 1395 亿
  ["001248.SZ", "华润新能", "CN"],  // 1379 亿
  ["600018.SS", "上港集团", "CN"],  // 1378 亿
  ["000568.SZ", "泸州老窖", "CN"],  // 1369 亿
  ["601600.SS", "中国铝业", "CN"],  // 1357 亿
  ["302132.SZ", "中航成飞", "CN"],  // 1350 亿
  ["600999.SS", "招商证券", "CN"],  // 1345 亿
  ["600019.SS", "宝钢股份", "CN"],  // 1337 亿
  ["300408.SZ", "三环集团", "CN"],  // 1336 亿
  ["301666.SZ", "大普微", "CN"],  // 1326 亿
  ["600050.SS", "中国联通", "CN"],  // 1313 亿
  ["601111.SS", "中国国航", "CN"],  // 1305 亿
  ["601169.SS", "北京银行", "CN"],  // 1300 亿
  ["000063.SZ", "中兴通讯", "CN"],  // 1299 亿
  ["600926.SS", "杭州银行", "CN"],  // 1285 亿
  ["000792.SZ", "盐湖股份", "CN"],  // 1284 亿
  ["600886.SS", "国投电力", "CN"],  // 1270 亿
  ["300476.SZ", "胜宏科技", "CN"],  // 1255 亿
  ["688082.SS", "盛美上海", "CN"],  // 1237 亿
  ["601872.SS", "招商轮船", "CN"],  // 1234 亿
  ["300433.SZ", "蓝思科技", "CN"],  // 1230 亿
  ["600111.SS", "北方稀土", "CN"],  // 1225 亿
  ["601229.SS", "上海银行", "CN"],  // 1208 亿
  ["601881.SS", "中国银河", "CN"],  // 1203 亿
  ["603019.SS", "中科曙光", "CN"],  // 1195 亿
  ["600760.SS", "中航沈飞", "CN"],  // 1194 亿
  ["001289.SZ", "龙源电力", "CN"],  // 1190 亿
  ["600011.SS", "华能国际", "CN"],  // 1185 亿
  ["300498.SZ", "温氏股份", "CN"],  // 1160 亿
  ["601888.SS", "中国中免", "CN"],  // 1154 亿
  ["600176.SS", "中国巨石", "CN"],  // 1153 亿
  ["600547.SS", "山东黄金", "CN"],  // 1152 亿
  ["688361.SS", "中科飞测", "CN"],  // 1129 亿
  ["001399.SZ", "惠科股份", "CN"],  // 1124 亿
  ["600346.SS", "恒力石化", "CN"],  // 1109 亿
  ["601633.SS", "长城汽车", "CN"],  // 1096 亿
  ["601390.SS", "中国中铁", "CN"],  // 1089 亿
  ["688120.SS", "华海清科", "CN"],  // 1088 亿
  ["600104.SS", "上汽集团", "CN"],  // 1081 亿
  ["600015.SS", "华夏银行", "CN"],  // 1079 亿
  ["002493.SZ", "荣盛石化", "CN"],  // 1079 亿
  ["000100.SZ", "TCL科技", "CN"],  // 1073 亿
  ["688808.SS", "联讯仪器", "CN"],  // 1073 亿
  ["000166.SZ", "申万宏源", "CN"],  // 1072 亿
  ["688506.SS", "百利天恒", "CN"],  // 1067 亿
  ["001280.SZ", "中国铀业", "CN"],  // 1049 亿
  ["001232.SZ", "嘉立创", "CN"],  // 1047 亿
  ["601868.SS", "中国能建", "CN"],  // 1044 亿
  ["000538.SZ", "云南白药", "CN"],  // 1041 亿
  ["601800.SS", "中国交建", "CN"],  // 1040 亿
  ["600362.SS", "江西铜业", "CN"],  // 1037 亿
  ["002938.SZ", "鹏鼎控股", "CN"],  // 1027 亿
  ["603296.SS", "华勤技术", "CN"],  // 1006 亿
  ["600584.SS", "长电科技", "CN"],  // 999 亿
  ["000408.SZ", "藏格矿业", "CN"],  // 989 亿
  ["688271.SS", "联影医疗", "CN"],  // 980 亿
  ["601727.SS", "上海电气", "CN"],  // 979 亿
  ["688111.SS", "金山办公", "CN"],  // 975 亿
  ["000895.SZ", "双汇发展", "CN"],  // 968 亿
  ["600585.SS", "海螺水泥", "CN"],  // 964 亿
  ["600487.SS", "亨通光电", "CN"],  // 954 亿
  ["605499.SS", "东鹏饮料", "CN"],  // 949 亿
  ["600795.SS", "国电电力", "CN"],  // 947 亿
  ["601006.SS", "大秦铁路", "CN"],  // 941 亿
  ["600029.SS", "南方航空", "CN"],  // 940 亿
  ["601825.SS", "沪农商行", "CN"],  // 938 亿
  ["002736.SZ", "国信证券", "CN"],  // 933 亿
  ["600089.SS", "特变电工", "CN"],  // 930 亿
  ["603501.SS", "豪威集团", "CN"],  // 925 亿
  ["688702.SS", "盛科通信", "CN"],  // 917 亿
  ["600489.SS", "中金黄金", "CN"],  // 915 亿
  ["301308.SZ", "江波龙", "CN"],  // 913 亿
  ["000958.SZ", "电投产融", "CN"],  // 912 亿
  ["300014.SZ", "亿纬锂能", "CN"],  // 909 亿
  ["603893.SS", "瑞芯微", "CN"],  // 908 亿
  ["002600.SZ", "领益智造", "CN"],  // 906 亿
  ["688498.SS", "源杰科技", "CN"],  // 897 亿
  ["600905.SS", "三峡能源", "CN"],  // 892 亿
  ["600674.SS", "川投能源", "CN"],  // 890 亿
  ["600026.SS", "中远海能", "CN"],  // 889 亿
  ["601838.SS", "成都银行", "CN"],  // 888 亿
  ["600436.SS", "片仔癀", "CN"],  // 884 亿
  ["600893.SS", "航发动力", "CN"],  // 880 亿
  ["601698.SS", "中国卫通", "CN"],  // 863 亿
  ["300015.SZ", "爱尔眼科", "CN"],  // 861 亿
  ["002648.SZ", "卫星化学", "CN"],  // 860 亿
  ["600988.SS", "赤峰黄金", "CN"],  // 860 亿
  ["601689.SS", "拓普集团", "CN"],  // 857 亿
  ["600010.SS", "包钢股份", "CN"],  // 855 亿
  ["002230.SZ", "科大讯飞", "CN"],  // 854 亿
  ["002281.SZ", "光迅科技", "CN"],  // 849 亿
  ["301165.SZ", "锐捷网络", "CN"],  // 845 亿
  ["688729.SS", "屹唐股份", "CN"],  // 838 亿
  ["605117.SS", "德业股份", "CN"],  // 816 亿
  ["0700.HK", "腾讯控股", "HK"],  // 3.20 万亿
  ["1398.HK", "工商银行", "HK"],  // 2.64 万亿
  ["0939.HK", "建设银行", "HK"],  // 2.49 万亿
  ["0005.HK", "汇丰控股", "HK"],  // 2.10 万亿
  ["3988.HK", "中国银行", "HK"],  // 1.81 万亿
  ["9988.HK", "阿里巴巴", "HK"],  // 1.71 万亿
  ["0941.HK", "中国移动", "HK"],  // 1.69 万亿
  ["0857.HK", "中国石油", "HK"],  // 1.65 万亿
  ["3968.HK", "招商银行", "HK"],  // 1.28 万亿
  ["0883.HK", "中国海洋石油", "HK"],  // 1.00 万亿
  ["2318.HK", "中国平安", "HK"],  // 9271 亿
  ["1088.HK", "中国神华", "HK"],  // 8594 亿
  ["0300.HK", "Midea Group", "HK"],  // 7782 亿
  ["1299.HK", "友邦保险", "HK"],  // 7403 亿
  ["2899.HK", "紫金矿业", "HK"],  // 6750 亿
  ["1810.HK", "小米集团", "HK"],  // 6487 亿
  ["2628.HK", "中国人寿", "HK"],  // 6399 亿
  ["2359.HK", "WuXi AppTec", "HK"],  // 5559 亿
  ["9999.HK", "网易", "HK"],  // 5557 亿
  ["9633.HK", "农夫山泉", "HK"],  // 5500 亿
  ["1211.HK", "比亚迪股份", "HK"],  // 5429 亿
  ["0386.HK", "中国石化", "HK"],  // 5245 亿
  ["2388.HK", "中银香港", "HK"],  // 4631 亿
  ["0388.HK", "香港交易所", "HK"],  // 4524 亿
  ["3690.HK", "美团", "HK"],  // 4483 亿
  ["0981.HK", "中芯国际 H", "HK"],  // 4324 亿
  ["0267.HK", "中信股份", "HK"],  // 3601 亿
  ["0016.HK", "新鸿基地产", "HK"],  // 3075 亿
  ["9618.HK", "京东集团", "HK"],  // 2901 亿
  ["0001.HK", "长和", "HK"],  // 2472 亿
  ["0669.HK", "创科实业", "HK"],  // 2454 亿
  ["2020.HK", "安踏体育", "HK"],  // 2331 亿
  ["0992.HK", "联想集团", "HK"],  // 2184 亿
  ["9961.HK", "携程集团", "HK"],  // 2180 亿
  ["3692.HK", "Hansoh Pharmaceutical Group", "HK"],  // 2176 亿
  ["6690.HK", "海尔智家", "HK"],  // 2087 亿
  ["0002.HK", "中电控股", "HK"],  // 1993 亿
  ["1109.HK", "华润置地", "HK"],  // 1988 亿
  ["0066.HK", "港铁公司", "HK"],  // 1905 亿
  ["9992.HK", "泡泡玛特", "HK"],  // 1884 亿
  ["2269.HK", "药明生物", "HK"],  // 1836 亿
  ["1038.HK", "Cheung Kong Infrastructure Holdings Limited", "HK"],  // 1799 亿
  ["9888.HK", "百度集团", "HK"],  // 1754 亿
  ["1113.HK", "长实集团", "HK"],  // 1739 亿
  ["1378.HK", "中国宏桥", "HK"],  // 1648 亿
  ["0175.HK", "吉利汽车", "HK"],  // 1576 亿
  ["0762.HK", "中国联通", "HK"],  // 1533 亿
  ["0027.HK", "银河娱乐", "HK"],  // 1433 亿
  ["0006.HK", "电能实业", "HK"],  // 1395 亿
  ["0012.HK", "恒基地产", "HK"],  // 1389 亿
  ["0003.HK", "香港中华煤气", "HK"],  // 1323 亿
  ["2057.HK", "ZTO Express", "HK"],  // 1246 亿
  ["0688.HK", "中国海外发展", "HK"],  // 1229 亿
  ["6618.HK", "JD Health", "HK"],  // 1183 亿
  ["1929.HK", "周大福", "HK"],  // 1182 亿
  ["1177.HK", "中国生物制药", "HK"],  // 1122 亿
  ["0823.HK", "领展房产基金", "HK"],  // 1008 亿
  ["0836.HK", "华润电力", "HK"],  // 992 亿
  ["1997.HK", "Wharf Real Estate Investment Company Limited", "HK"],  // 975 亿
  ["1093.HK", "石药集团", "HK"],  // 974 亿
  ["1024.HK", "快手", "HK"],  // 935 亿
  ["0316.HK", "东方海外", "HK"],  // 933 亿
  ["1209.HK", "华润万象生活", "HK"],  // 892 亿
  ["2015.HK", "理想汽车", "HK"],  // 888 亿
  ["2319.HK", "Mengniu Dairy", "HK"],  // 869 亿
  ["0288.HK", "万洲国际", "HK"],  // 866 亿
  ["1876.HK", "百威亚太", "HK"],  // 849 亿
  ["1928.HK", "金沙中国", "HK"],  // 813 亿
  ["0291.HK", "华润啤酒", "HK"],  // 775 亿
  ["0322.HK", "康师傅", "HK"],  // 756 亿
  ["2382.HK", "舜宇光学", "HK"],  // 691 亿
  ["2313.HK", "申洲国际", "HK"],  // 666 亿
  ["2618.HK", "JD Logistics", "HK"],  // 625 亿
  ["6862.HK", "海底捞", "HK"],  // 569 亿
  ["2688.HK", "ENN Energy", "HK"],  // 561 亿
  ["1099.HK", "Sinopharm Group", "HK"],  // 554 亿
  ["0241.HK", "Alibaba Health", "HK"],  // 446 亿
  ["0285.HK", "BYD Electronics", "HK"],  // 405 亿
  ["2331.HK", "李宁", "HK"],  // 355 亿
  ["0868.HK", "信义玻璃", "HK"],  // 327 亿
  ["0101.HK", "恒隆地产", "HK"],  // 318 亿
  ["0960.HK", "龙湖集团", "HK"],  // 276 亿
  ["1044.HK", "恒安国际", "HK"],  // 253 亿
  ["0968.HK", "信义光能", "HK"],  // 158 亿
  ["0881.HK", "Zhongsheng Group", "HK"],  // 38 亿
  ["hkHSCEI", "国企指数", "IDX"],
  ["hkHSI", "恒生指数", "IDX"],
  ["hkHSTECH", "恒生科技", "IDX"],
  ["sh000001", "上证指数", "IDX"],
  ["sh000016", "上证 50", "IDX"],
  ["sh000300", "沪深 300", "IDX"],
  ["sh000688", "科创 50", "IDX"],
  ["sh000852", "中证 1000", "IDX"],
  ["sh000905", "中证 500", "IDX"],
  ["sz399001", "深证成指", "IDX"],
  ["sz399005", "中小 100", "IDX"],
  ["sz399006", "创业板指", "IDX"],
  ["sz399673", "创业板 50", "IDX"],
  ["us.INX", "标普 500", "IDX"],
  ["us.IXIC", "纳斯达克综合", "IDX"],
  ["usDJI", "道琼斯工业", "IDX"],
  ["usNDX", "纳斯达克 100", "IDX"],
  ["usVIX", "VIX 恐慌指数", "IDX"],
];
var STOCK_NAMES = {};
for (var _si = 0; _si < STOCKS.length; _si++) STOCK_NAMES[STOCKS[_si][0]] = STOCKS[_si][1];

/** 市场标签与顺序：筛选行按这个顺序出，不随 STOCKS 排序变化 */
var MKTS = [
  ["US", "美股"],
  ["CN", "A 股"],
  ["HK", "港股"],
  ["IDX", "指数"]
];
function mktOf(code) {
  for (var i = 0; i < STOCKS.length; i++) if (STOCKS[i][0] === code) return STOCKS[i][2];
  return "";
}
function mktName(k) {
  for (var i = 0; i < MKTS.length; i++) if (MKTS[i][0] === k) return MKTS[i][1];
  return k;
}

/**
 * 每个市场在「换标的」页里默认铺多少只。
 *
 * 【为什么要截】美股 504 只铺满一屏要滑很久，而用户来这个页面
 * 十有八九是想看「那只最有名的」——苹果、微软、英伟达。
 * 按市值降序排完再截前 N 只，铺出来的就是「知名度最高的那些」。
 * 想找冷门标的仍可走输入框（stockSearch 匹配全表，不受这个上限影响）。
 * 指数只有 18 个，全铺。
 */
var STOCK_LIST_MAX = 40;

/**
 * 用户输入的标的 → Yahoo 可用的代码。
 *
 * 只做两件"显然"的事：大写化、给纯数字补 A 股后缀。别的都不猜——
 * 猜错市场会返回一个别家公司的价格，比查不到更糟。
 */
function stockCode(v) {
  var s = trim(v).toUpperCase().replace(/\s/g, "");
  if (!s) return "";
  // 6 位纯数字：沪市 6/9 开头（900 是 B 股），深市 0/2/3 开头
  if (/^\d{6}$/.test(s)) return s.charAt(0) === "6" || s.charAt(0) === "9" ? s + ".SS" : s + ".SZ";
  // 3–5 位纯数字：港股（港交所代码是 4 位数，700 要补成 0700）
  if (/^\d{3,5}$/.test(s)) return ("0000" + s).slice(-4) + ".HK";
  // 指数是 Yahoo 的 ^ 前缀（^GSPC / ^HSI），用户不一定知道要打这个符号，
  // 但打到表里的指数代码时必须原样放过，不能被下面的白名单拦掉。
  if (/^\^[A-Z0-9.\-]{1,12}$/.test(s)) return s;
  if (!/^[A-Z0-9.\-]{1,12}$/.test(s)) return "";
  return s;
}

/** 当前要展示的代码列表：action 覆盖设置，设置覆盖默认 */
function stockSyms(st, act) {
  var raw = (act && act.syms) || st.stockSymbols || "AAPL\nMSFT\nNVDA\nTSLA";
  var parts = String(raw).split(/[\n,]/);
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var c = stockCode(parts[i]);
    if (c && out.indexOf(c) < 0) out.push(c);
  }
  return out.length ? out : ["AAPL"];
}

/** 输入框里的词 → 代码（支持代码、中文名、前缀模糊） */
function stockSearch(q) {
  var s = trim(q);
  if (!s) return "";
  var up = s.toUpperCase();
  for (var i = 0; i < STOCKS.length; i++) {
    if (STOCKS[i][0] === up || STOCKS[i][1] === s) return STOCKS[i][0];
  }
  // 先精确后模糊：否则「阿里」会先撞上「阿里 ADR」而漏掉港股「阿里巴巴」这种更精确的。
  for (var j = 0; j < STOCKS.length; j++) {
    if (STOCKS[j][1].indexOf(s) >= 0) return STOCKS[j][0];
  }
  return stockCode(s);
}

/** 股票代码 → 腾讯行情接口代码（qt.gtimg.cn）。
 * A 股 600519.SS → sh600519；港股 0700.HK → hk00700（5 位补零）；
 * 美股**必须**加 us 前缀（AAPL → usAAPL），否则接口回 v_pv_none_match；
 * 表里的指数本来就是腾讯格式（sh000001 / usDJI / us.INX），原样放过。 */
function tencentCode(code) {
  var c = String(code);
  if (/\.SS$/i.test(c)) return "sh" + c.slice(0, 6);
  if (/\.SZ$/i.test(c)) return "sz" + c.slice(0, 6);
  if (/\.HK$/i.test(c)) return "hk" + ("00000" + c.slice(0, c.indexOf("."))).slice(-5);
  // 指数：表里存的就是腾讯格式（sh000001 / hkHSI / usDJI / us.INX），
  // 带上它原本的前缀原样发，不要再补 us 变成 ususDJI。
  if (mktOf(c) === "IDX") return c;
  // 已经是腾讯前缀形态的（用户直接打 sh600519 / hk00700）
  if (/^(sh|sz)\d{6}$/i.test(c)) return c;
  if (/^hk\d{5}$/i.test(c)) return c;
// 【为什么不能按「是否 us 开头」剥前缀】`stockCode()` 会把输入统一转大写，
  // 到这里已经分不出「us 是前缀」还是「代码本身以 US 开头」：
  //   USB（美国合众银行）、USM、USA、USFD（美国食品）都是真代码。
  // 剥错了就发 q=usB / usFD，接口回 none_match，用户看到「这只股票查不到」。
  //
  // 【判据】只有「剥掉 us 之后剩下的部分确实在热门表里」才认定那是前缀：
  //   usAAPL → AAPL 在表里 → 剥 → usAAPL ✓
  //   USB    → B 不在表里   → 不剥 → usUSB  ✓
  // 表外的带前缀写法（usAAOI）会被当成裸代码，多打两个字母就查不到——
  // 这种情况用户直接写裸代码 AAOI 即可。
  var body = c;
  if (/^us/i.test(c) && c.length > 4 && STOCK_NAMES[c.slice(2).toUpperCase()]) {
    body = c.slice(2);
  }
  // 其余一律当美股裸代码：腾讯要求 us 前缀，大小写要对上。
  return "us" + body.toUpperCase();
}

function stockPanel(ctx, act, query) {
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  act = act || {};
  // 【单选】一次只查一只：点列表里的某一行就立刻发请求，不再攒一批。
  // 【换腾讯接口】Yahoo 的 chart 接口 meta 里没有市值，且 v7 quote 已 401；
  // 腾讯行情一次请求同时拿现价、涨跌幅和总市值。
  var sym = act.sym || "";
  if (!sym) {
    var mkt = act.mkt || "US";
    var tabs = [];
    for (var t = 0; t < MKTS.length; t++) {
      var mk = MKTS[t][0];
      var pc = [{ text: "点一只，直接看行情", commit: "" }];
      var found = stockSearch(query);
      if (found) {
        pc.push({
          text: "输入框匹配：" + found + " " + (STOCK_NAMES[found] || ""),
          commit: ACTION + JSON.stringify({ cmd: "fx", sub: "stock", sym: found })
        });
      } else if (trim(query)) {
        pc.push({ text: "输入框「" + trim(query).slice(0, 20) + "」没认出来，试试代码或中文名。", commit: "" });
      }
      // 【表本身就是按市值降序排的】STOCKS 的注释里标了每只的市值，
      // 顺序即知名度顺序（苹果→谷歌→微软→英伟达→亚马逊…）。
      // 这里直接按表序截前 N 只，不重新排序：排序依据写在表里，
      // 是人工核对过的事实（腾讯行情 f[45] 总市值），运行时不必再算一遍。
      var shown = 0;
      for (var i = 0; i < STOCKS.length; i++) {
        if (STOCKS[i][2] !== mk) continue;
        if (mk !== "IDX" && shown >= STOCK_LIST_MAX) break;
        pc.push({
          text: STOCKS[i][0] + " " + STOCKS[i][1],
          commit: ACTION + JSON.stringify({ cmd: "fx", sub: "stock", sym: STOCKS[i][0] })
        });
        shown++;
      }
      // 截断后告诉用户「还有多少个、怎么找」——否则会以为表里就这 40 只
      var restCount = 0;
      for (var j = 0; j < STOCKS.length; j++) if (STOCKS[j][2] === mk) restCount++;
      if (mk !== "IDX" && restCount > shown) {
        pc.push({
          text: "（" + MKTS[t][1] + " 共 " + restCount + " 只，此处按市值列前 " + shown +
            " 只；找其它的在输入框打代码或名称）",
          commit: ""
        });
      }
      pc.push(backCell());
      tabs.push({ label: MKTS[t][1], body: { type: "grid", cols: 2, cells: pc } });
    }
    return { type: "tabs", activeTab: mktName(mkt), tabs: tabs };
  }
  var self = { cmd: "fx", sub: "stock", sym: sym };
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
    return {
      type: "net",
      waiting: "正在取 " + sym + " 的行情…",
      requests: [{
        id: "stk",
        url: "https://qt.gtimg.cn/q=" + encodeURIComponent(tencentCode(sym)),
        method: "GET",
        headers: { "Referer": "https://finance.qq.com" }
      }]
    };
  }
  var r = findResp(ctx, "stk");
  if (!r) return netFail(null, "行情接口", self);
  if (r.status !== 200) return netFail(r, "行情接口", self);
  var m = String(r.body || "").match(/="([^"]*)"/);
  if (!m) return msgPanel("行情数据解析失败：" + String(r.body || "").slice(0, 120), self, "股价");
  // 接口返回 GBK，中文名在宿主这边解码是乱码，名称一律用本地热门表里的
  var f = m[1].split("~");
  var price = parseFloat(f[3]);
  var pct = parseFloat(f[32]);
  var cap = parseFloat(f[45]);
  var nm = STOCK_NAMES[sym] || "";
  var mk2 = mktOf(sym);
  var cur = mk2 === "US" ? "USD" : mk2 === "HK" ? "HKD" : "CNY";
  var cells = [];
  if (!isFinite(price)) {
    cells.push({ text: sym + (nm ? " " + nm : "") + "  没取到报价（代码可能不对或已退市）", commit: "" });
  } else {
    var arrow = isFinite(pct) ? (pct >= 0 ? "▲" : "▼") : "";
    var line = sym + (nm ? " " + nm : "") + "  " + fmtNum(price) + " " + cur +
      (isFinite(pct) ? "  " + arrow + Math.abs(pct).toFixed(2) + "%" : "");
    /* 【市值必须能一起发走】市值以前是独立一格、commit 为空——展示格点了
     * 没有任何动作，用户看到「显示得出来、发不出去」。现在把市值并进同一行，
     * 整行一次上屏；市值取不到时行尾自然没有那段，不会发个空尾巴。
     * 【去掉 ══ 装饰】那两条线只是面板里的视觉强调，REPLACE 上屏后就是
     * 正文的一部分，发出去就是一行等号。装饰留在 text 里、不进 commit。 */
    if (isFinite(cap) && cap > 0) {
      var capS = cap >= 10000
        ? parseFloat((cap / 10000).toFixed(2)) + " 万亿"
        : parseFloat(cap.toFixed(2)) + " 亿";
      line += " · 总市值 " + capS + " " + cur;
    }
    cells.push({
      text: "💹 " + line,
      commit: commitResult(line, query, true)
    });
  }
  cells.push({
    text: "⇄ 换标的（热门列表 " + STOCKS.length + " 只）",
    commit: ACTION + JSON.stringify({ cmd: "fx", sub: "stock", mkt: mk2 || "US" })
  });
  cells.push({ text: "↻ 刷新", commit: ACTION + JSON.stringify(self) });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "股价", body: { type: "grid", cols: 1, cells: cells } }] };
}

/** 单条失败的一行说明：优先用宿主给的 hint，没有就退回状态码 */
function statusWhy(r) {
  if (r.status === 0) {
    return "✕ " + (r.hint ? r.hint.slice(0, 40) : (r.error ? "网络失败" : "网络层失败"));
  }
  if (r.status === 404) return "HTTP 404（代码可能不对，或该市场 Yahoo 不覆盖）";
  if (r.status === 429) return "HTTP 429（限流，稍后再试）";
  return "HTTP " + r.status;
}

/* ---- 商品行情（金 银 铜 铁 油 等大宗贸易价） ---- */

/**
 * 常用大宗商品表：[新浪代码, 本地名, 分组, 单位]。
 *
 * 【为什么代码前缀是 hf_ / nf_】新浪行情把「国际期货」和「国内期货」分成两组，
 * 前缀不同、字段布局也不同：
 *   hf_（国际，美元计价）：[0] 最新价，[4] 最高，[5] 最低，[6] 时间，[7] 昨收，[12] 日期
 *   nf_（国内，人民币计价）：[2] 开盘，[3] 最高，[4] 最低，[8] 最新，[10] 昨结算，
 *                            [1] 时间，[17] 日期
 * 两套字段位是实测对出来的，别混着读——例如 hf_ 的 [1] 有时是空串，
 * 而 nf_ 的 [8] 才是最新价（[0] 是中文品种名）。
 *
 * 【为什么名称要用本地表】接口返回 GBK，宿主按 UTF-8 解码会得到乱码，
 * 中文名一律从这张表取，不读接口里的那一列。
 */
var COMMOD = [
  // 金属
  ["hf_GC", "纽约黄金", "金属", "美元/盎司"],
  ["hf_XAU", "伦敦金", "金属", "美元/盎司"],
  ["nf_AU0", "沪金", "金属", "元/克"],
  ["hf_SI", "纽约白银", "金属", "美元/盎司"],
  ["hf_XAG", "伦敦银", "金属", "美元/盎司"],
  ["nf_AG0", "沪银", "金属", "元/千克"],
  ["hf_HG", "美铜", "金属", "美分/磅"],
  ["nf_CU0", "沪铜", "金属", "元/吨"],
  ["nf_AL0", "沪铝", "金属", "元/吨"],
  ["nf_ZN0", "沪锌", "金属", "元/吨"],
  ["nf_NI0", "沪镍", "金属", "元/吨"],
  ["nf_SN0", "沪锡", "金属", "元/吨"],
  ["nf_PB0", "沪铅", "金属", "元/吨"],
  ["nf_AO0", "氧化铝", "金属", "元/吨"],
  ["nf_I0", "铁矿石", "金属", "元/吨"],
  ["nf_RB0", "螺纹钢", "金属", "元/吨"],
  ["nf_HC0", "热轧卷板", "金属", "元/吨"],
  // 能源
  ["hf_CL", "纽约原油", "能源", "美元/桶"],
  ["hf_OIL", "布伦特原油", "能源", "美元/桶"],
  ["nf_SC0", "上海原油", "能源", "元/桶"],
  ["hf_NG", "美国天然气", "能源", "美元/百万英热"],
  ["nf_FU0", "燃料油", "能源", "元/吨"],
  ["nf_BU0", "沥青", "能源", "元/吨"],
  ["nf_J0", "焦炭", "能源", "元/吨"],
  ["nf_JM0", "焦煤", "能源", "元/吨"],
  ["nf_MA0", "甲醇", "能源", "元/吨"],
  ["nf_TA0", "PTA", "能源", "元/吨"],
  // 农产品
  ["hf_S", "美国大豆", "农产品", "美分/蒲式耳"],
  ["nf_M0", "豆粕", "农产品", "元/吨"],
  ["nf_Y0", "豆油", "农产品", "元/吨"],
  ["nf_P0", "棕榈油", "农产品", "元/吨"],
  ["nf_C0", "玉米", "农产品", "元/吨"],
  ["nf_SR0", "白糖", "农产品", "元/吨"],
  ["nf_CF0", "棉花", "农产品", "元/吨"]
];
var CMDTY_GROUPS = ["金属", "能源", "农产品"];
var CMDTY_ALL_CODES = (function () {
  var out = [];
  for (var i = 0; i < COMMOD.length; i++) out.push(COMMOD[i][0]);
  return out.join(",");
})();
/** 代码 → 表项 */
function cmdtyOf(code) {
  for (var i = 0; i < COMMOD.length; i++) if (COMMOD[i][0] === code) return COMMOD[i];
  return null;
}
/** 输入框里的词 → 代码（代码、中文名精确或包含） */
function cmdtySearch(q) {
  var s = trim(q);
  if (!s) return "";
  var up = s.toUpperCase();
  for (var i = 0; i < COMMOD.length; i++) {
    if (COMMOD[i][0].toUpperCase() === up || COMMOD[i][1] === s) return COMMOD[i][0];
  }
  for (var j = 0; j < COMMOD.length; j++) {
    if (COMMOD[j][1].indexOf(s) >= 0) return COMMOD[j][0];
  }
  return "";
}
/** 解析新浪行情响应：var hq_str_xxx="a,b,c"; → { xxx: [a,b,c] } */
function parseCmdtyBody(body) {
  var out = {};
  var re = /hq_str_([A-Za-z0-9_]+)="([^"]*)"/g;
  var m;
  while ((m = re.exec(body))) {
    if (m[2]) out[m[1]] = m[2].split(",");
  }
  return out;
}
/**
 * 一行字段 → 统一报价对象。取不到返回 null。
 *
 * 【涨跌用「昨收/昨结算」算】商品不像股票那样有固定「昨收」列名，
 * 国际盘是 [7] 昨收、国内盘是 [10] 昨结算，各自的含义不同但都是「昨天的基准」。
 * 拿错列算出来的涨跌幅会骗人，所以这里分开取，不共用下标。
 */
function cmdtyQuote(code, arr) {
  if (!arr || !arr.length) return null;
  var price, prev, high, low, time, date, open;
  if (code.indexOf("hf_") === 0) {
    price = parseFloat(arr[0]);
    prev = parseFloat(arr[7]);
    high = parseFloat(arr[4]);
    low = parseFloat(arr[5]);
    time = arr[6] || "";
    date = arr[12] || "";
  } else {
    price = parseFloat(arr[8]);
    prev = parseFloat(arr[10]);
    open = parseFloat(arr[2]);
    high = parseFloat(arr[3]);
    low = parseFloat(arr[4]);
    time = arr[1] || "";
    date = arr[17] || "";
  }
  if (!isFinite(price) || price <= 0) return null;
  var pct = (isFinite(prev) && prev > 0) ? (price - prev) / prev * 100 : NaN;
  return { price: price, prev: prev, open: open, high: high, low: low, pct: pct, time: time, date: date };
}

/**
 * 商品行情面板。
 *
 * 一屏铺「金属 / 能源 / 农产品」三组，点一行看单品种详情。
 * 【为什么一次把所有代码都取回来】新浪接口支持一条 URL 多代码（逗号分隔），
 * 一次请求就能把三组填满；翻分组、点详情都不该再打网络。单品种详情也从这份
 * 数据里取，不再发第二个请求。
 */
function commodityPanel(ctx, act, query) {
  act = act || {};
  var code = act.code || "";
  var self = { cmd: "fx", sub: "cmdty", code: code };
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
    return {
      type: "net",
      waiting: "正在取商品行情…",
      requests: [{
        id: "cmdty",
        url: "https://hq.sinajs.cn/list=" + CMDTY_ALL_CODES,
        method: "GET",
        headers: { "Referer": "https://finance.sina.com.cn" }
      }]
    };
  }
  var r = findResp(ctx, "cmdty");
  if (!r) return netFail(null, "商品行情接口", self);
  if (r.status !== 200) return netFail(r, "商品行情接口", self);
  var body = String(r.body || "");
  var quotes = parseCmdtyBody(body);
  if (!Object.keys(quotes).length) {
    return msgPanel("商品行情返回为空或解析失败：" + body.slice(0, 80), self, "商品");
  }

  // ---- 单品种详情 ----
  if (code) {
    var it = cmdtyOf(code);
    if (!it) return msgPanel("没有这个品种：" + code, { cmd: "fx", sub: "cmdty" }, "商品");
    var q = cmdtyQuote(code, quotes[code]);
    var cells = [];
    if (!q) {
      cells.push({ text: it[1] + "  没取到报价（该品种可能休市）", commit: "" });
    } else {
      // 涨幅小到显示成 0.00% 时不画箭头：▲0.00% 会让人以为「在涨」，其实没动
      var pabs = isFinite(q.pct) ? Math.abs(q.pct).toFixed(2) : "";
      var arrow = isFinite(q.pct) && pabs !== "0.00" ? (q.pct >= 0 ? "▲" : "▼") : "";
      var line = it[1] + "  " + fmtNum(q.price) + " " + it[3] +
        (isFinite(q.pct) ? "  " + arrow + pabs + "%" : "");
      cells.push({ text: "💹 " + line, commit: commitResult(line, query, true) });
      var detail = [];
      if (isFinite(q.prev)) detail.push("昨收 " + fmtNum(q.prev));
      if (isFinite(q.open)) detail.push("开盘 " + fmtNum(q.open));
      if (isFinite(q.high)) detail.push("最高 " + fmtNum(q.high));
      if (isFinite(q.low)) detail.push("最低 " + fmtNum(q.low));
      if (detail.length) cells.push({ text: detail.join("　"), commit: "" });
      cells.push({ text: "时间 " + (q.time || "—") + (q.date ? "　" + q.date : ""), commit: "" });
    }
    cells.push({
      text: "⇄ 看别的商品",
      commit: ACTION + JSON.stringify({ cmd: "fx", sub: "cmdty" })
    });
    cells.push({ text: "↻ 刷新", commit: ACTION + JSON.stringify(self) });
    cells.push(backCell({ cmd: "fx" }));
    return { type: "tabs", tabs: [{ label: it[1], body: { type: "grid", cols: 1, cells: cells } }] };
  }

  // ---- 总览：三组平铺 ----
  var tabs = [];
  for (var g = 0; g < CMDTY_GROUPS.length; g++) {
    var gname = CMDTY_GROUPS[g];
    var gc = [];
    var hit = trim(query) ? cmdtySearch(query) : "";
    if (hit && cmdtyOf(hit)[2] === gname) {
      gc.push({
        text: "输入框匹配：" + cmdtyOf(hit)[1],
        commit: ACTION + JSON.stringify({ cmd: "fx", sub: "cmdty", code: hit })
      });
    }
    for (var i = 0; i < COMMOD.length; i++) {
      if (COMMOD[i][2] !== gname) continue;
      var qq = cmdtyQuote(COMMOD[i][0], quotes[COMMOD[i][0]]);
      var txt;
      if (!qq) {
        txt = COMMOD[i][1] + "　—　休市";
      } else {
        var pa = isFinite(qq.pct) ? Math.abs(qq.pct).toFixed(2) : "";
        var ar = isFinite(qq.pct) && pa !== "0.00" ? (qq.pct >= 0 ? "▲" : "▼") : "";
        txt = COMMOD[i][1] + "　" + fmtNum(qq.price) + "　" +
          (isFinite(qq.pct) ? ar + pa + "%" : "");
      }
      gc.push({
        text: txt,
        commit: ACTION + JSON.stringify({ cmd: "fx", sub: "cmdty", code: COMMOD[i][0] })
      });
    }
    gc.push(backCell({ cmd: "fx" }));
    tabs.push({ label: gname, body: { type: "grid", cols: 1, cells: gc } });
  }
  return { type: "tabs", activeTab: "金属", tabs: tabs };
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
          { text: "商品行情（金银铜铁·油价）", commit: ACTION + JSON.stringify({ cmd: "fx", sub: "cmdty" }) },
          backCell()
        ]
      }
    }]
  };
}

