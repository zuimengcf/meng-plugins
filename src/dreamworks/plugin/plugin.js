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
function msgPanel(text, retryAction, tabLabel) {
  var cells = [{ text: text, commit: "" }];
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
  var st = ctx.settings || {};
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
  if (!ctx.netResponses) {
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
      cells.push({ text: "═ " + line + " ═", commit: commitResult(line, query, false) });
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
  var st = ctx.settings || {};
  act = act || {};
  // 进面板先停在选币页，点「看这些币的行情」才发请求。
  // 【为什么不在进面板时就取】用户还没说要查哪些币，面板先替他用默认清单跑一趟，
  // 拿到的是一份他没选过的价格；而且这次请求占掉联网通道后，他改成自己想要的
  // 币种还得再跑一趟。网页抓取、全球天气都是「先选再查」，这里没有理由不一样。
  var browsing = !act.go || act.pick === "coin";
  var ids = coinIds(st, act);
  // 输入框是"加一个币"的入口：打了字就把它当搜索词。
  // 【只在看行情页自动加，选币页不加】否则选币页里用户点「●」想减掉这个币，
  // 面板一重渲染又从输入框把它加回来——看起来就是「点了没反应」，永远减不掉。
  var found = coinSearch(query);
  if (found && !browsing && ids.indexOf(found) < 0) ids = ids.concat([found]);
  // 这里不急着截到 6 个：选币页要能如实显示「已选 7 个」，
  // 否则用户刚点的第 7 个会无声无息地不见。真正发请求前才截断。
  var MAXPICK = 6;
  var picked = ids.length > MAXPICK ? ids.slice(0, MAXPICK) : ids;
  var self = { cmd: "fx", sub: "crypto", ids: picked.join(","), go: 1 };

  // 选币页（不联网）
  if (browsing) {
    var pc = [{
      text: "点一下加/减币种（已选 " + ids.length + " 个" +
        (ids.length > MAXPICK ? "，只会取前 " + MAXPICK + " 个" : "，最多 " + MAXPICK + " 个") +
        "），选好再点最下面一行取行情",
      commit: ""
    }];
    if (found) {
      var known = null;
      for (var ci = 0; ci < COINS.length; ci++) if (COINS[ci][0] === found) known = COINS[ci];
      pc.push({
        text: (ids.indexOf(found) >= 0 ? "● 输入框匹配： " : "○ 输入框匹配： ") +
          (known ? known[1] + " " + known[2] + "（" + found + "）" : found),
        commit: ACTION + JSON.stringify({
          cmd: "fx", sub: "crypto", pick: "coin",
          ids: ids.indexOf(found) >= 0
            ? ids.filter(function (x) { return x !== found; }).join(",")
            : ids.concat([found]).join(",")
        })
      });
    } else if (trim(query)) {
      pc.push({ text: "输入框「" + trim(query).slice(0, 20) + "」没匹配到币种，试试英文简称或 id。", commit: "" });
    }
    for (var i = 0; i < COINS.length; i++) {
      var cid = COINS[i][0];
      var on = ids.indexOf(cid) >= 0;
      pc.push({
        text: (on ? "● " : "○ ") + COINS[i][1] + " " + COINS[i][2],
        // 与选标的同理：加减留在本页，否则加一个就跳去行情页，连选几个要来回退。
        commit: ACTION + JSON.stringify({
          cmd: "fx", sub: "crypto", pick: "coin",
          ids: on
            ? ids.filter(function (x) { return x !== cid; }).join(",")
            : ids.concat([cid]).join(",")
        })
      });
    }
    pc.push({
      text: ids.length ? "⤓ 看这 " + Math.min(ids.length, MAXPICK) + " 个币的行情" : "先至少选一个币",
      commit: ids.length ? ACTION + JSON.stringify(self) : ""
    });
    pc.push(backCell());
    return { type: "tabs", tabs: [{ label: "选币", body: { type: "grid", cols: 2, cells: pc } }] };
  }

  var url = "https://api.coingecko.com/api/v3/simple/price?ids=" +
    encodeURIComponent(ids.join(",")) + "&vs_currencies=usd,cny&include_24hr_change=true";

  if (!ctx.netResponses) {
    return {
      type: "net",
      waiting: "正在取 " + ids.length + " 个币的行情…",
      requests: [{ id: "coin", url: url, method: "GET", headers: { "Accept": "application/json" } }]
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
  var cells = [];
  var shown = 0;
  for (var k = 0; k < ids.length; k++) {
    var id = ids[k];
    var v = o[id];
    var cnName = "", sym = "";
    for (var m = 0; m < COINS.length; m++) {
      if (COINS[m][0] === id) { sym = COINS[m][1]; cnName = COINS[m][2]; }
    }
    if (!v) {
      cells.push({ text: (sym || id) + "  没有报价（id 可能拼错或已下架）", commit: "" });
      continue;
    }
    shown++;
    var usd = v.usd != null ? "$" + fmtNum(v.usd) : "—";
    var cny = v.cny != null ? "¥" + fmtNum(v.cny) : "—";
    var chg = v.usd_24h_change != null ? v.usd_24h_change : v.cny_24h_change;
    var arrow = chg == null ? "" : (chg >= 0 ? " ▲" : " ▼");
    var chgTxt = chg == null ? "" : "  " + arrow + Math.abs(chg).toFixed(2) + "%";
    var line = (sym ? sym + " " : "") + (cnName || id) + "  " + usd + " / " + cny + chgTxt;
    // 输入框是币名/代码搜索词：点价格就是想上屏这个价，替换掉搜索词
    cells.push({ text: line, commit: commitResult(line, query, true) });
  }
  if (shown === 0) cells.push({ text: "一个都没查到。点下面「选币」换几个热门的试试。", commit: "" });
  cells.push({ text: "＋ 换/加币种（热门列表）", commit: ACTION + JSON.stringify({ cmd: "fx", sub: "crypto", ids: ids.join(","), pick: "coin" }) });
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
  // ── 美股 ──
  ["AAPL", "苹果", "US"],
  ["MSFT", "微软", "US"],
  ["NVDA", "英伟达", "US"],
  ["GOOGL", "谷歌", "US"],
  ["AMZN", "亚马逊", "US"],
  ["META", "Meta", "US"],
  ["TSLA", "特斯拉", "US"],
  ["AVGO", "博通", "US"],
  ["BRK-B", "伯克希尔", "US"],
  ["TSM", "台积电 ADR", "US"],
  ["BABA", "阿里 ADR", "US"],
  ["NFLX", "奈飞", "US"],
  ["AMD", "超威半导体", "US"],
  ["INTC", "英特尔", "US"],
  ["ORCL", "甲骨文", "US"],
  ["CRM", "赛富时", "US"],
  ["ADBE", "奥多比", "US"],
  ["QCOM", "高通", "US"],
  ["TXN", "德州仪器", "US"],
  ["MU", "美光科技", "US"],
  ["AMAT", "应用材料", "US"],
  ["ASML", "阿斯麦", "US"],
  ["PLTR", "Palantir", "US"],
  ["UBER", "优步", "US"],
  ["SHOP", "Shopify", "US"],
  ["KO", "可口可乐", "US"],
  ["PEP", "百事", "US"],
  ["MCD", "麦当劳", "US"],
  ["SBUX", "星巴克", "US"],
  ["NKE", "耐克", "US"],
  ["DIS", "迪士尼", "US"],
  ["WMT", "沃尔玛", "US"],
  ["COST", "好市多", "US"],
  ["PG", "宝洁", "US"],
  ["JPM", "摩根大通", "US"],
  ["BAC", "美国银行", "US"],
  ["GS", "高盛", "US"],
  ["V", "维萨", "US"],
  ["MA", "万事达", "US"],
  ["XOM", "埃克森美孚", "US"],
  ["CVX", "雪佛龙", "US"],
  ["JNJ", "强生", "US"],
  ["PFE", "辉瑞", "US"],
  ["LLY", "礼来", "US"],
  ["UNH", "联合健康", "US"],
  ["BA", "波音", "US"],
  ["CAT", "卡特彼勒", "US"],
  ["GE", "通用电气", "US"],
  ["F", "福特", "US"],
  ["T", "AT&T", "US"],
  // ── A 股 ──
  ["600519.SS", "贵州茅台", "CN"],
  ["601318.SS", "中国平安", "CN"],
  ["600036.SS", "招商银行", "CN"],
  ["601398.SS", "工商银行", "CN"],
  ["601288.SS", "农业银行", "CN"],
  ["601988.SS", "中国银行", "CN"],
  ["600030.SS", "中信证券", "CN"],
  ["600276.SS", "恒瑞医药", "CN"],
  ["601888.SS", "中国中免", "CN"],
  ["600900.SS", "长江电力", "CN"],
  ["601899.SS", "紫金矿业", "CN"],
  ["600887.SS", "伊利股份", "CN"],
  ["600309.SS", "万华化学", "CN"],
  ["600028.SS", "中国石化", "CN"],
  ["601857.SS", "中国石油", "CN"],
  ["000001.SZ", "平安银行", "CN"],
  ["000858.SZ", "五粮液", "CN"],
  ["000333.SZ", "美的集团", "CN"],
  ["000651.SZ", "格力电器", "CN"],
  ["002594.SZ", "比亚迪", "CN"],
  ["300750.SZ", "宁德时代", "CN"],
  ["300059.SZ", "东方财富", "CN"],
  ["002415.SZ", "海康威视", "CN"],
  ["000725.SZ", "京东方A", "CN"],
  // ── 港股 ──
  ["0700.HK", "腾讯控股", "HK"],
  ["9988.HK", "阿里巴巴", "HK"],
  ["3690.HK", "美团", "HK"],
  ["1810.HK", "小米集团", "HK"],
  ["0941.HK", "中国移动", "HK"],
  ["0939.HK", "建设银行", "HK"],
  ["1398.HK", "工商银行 H", "HK"],
  ["0005.HK", "汇丰控股", "HK"],
  ["2318.HK", "中国平安 H", "HK"],
  ["1211.HK", "比亚迪股份", "HK"],
  ["9618.HK", "京东集团", "HK"],
  ["0992.HK", "联想集团", "HK"],
  ["2020.HK", "安踏体育", "HK"],
  ["0388.HK", "香港交易所", "HK"],
  ["0386.HK", "中国石化 H", "HK"],
  ["0883.HK", "中国海洋石油", "HK"],
  // ── 指数 / ETF ──
  ["^GSPC", "标普 500", "IDX"],
  ["^IXIC", "纳斯达克综合", "IDX"],
  ["^DJI", "道琼斯工业", "IDX"],
  ["^HSI", "恒生指数", "IDX"],
  ["^N225", "日经 225", "IDX"],
  ["000300.SS", "沪深 300", "IDX"],
  ["000001.SS", "上证指数", "IDX"],
  ["SPY", "标普 500 ETF", "IDX"],
  ["QQQ", "纳指 100 ETF", "IDX"]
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

function stockPanel(ctx, act, query) {
  var st = ctx.settings || {};
  act = act || {};
  // 与虚拟币同理：进面板先停在选标的页，点「看这些标的的行情」才发请求。
  var browsing = !act.go || act.pick === "stock";
  var syms = stockSyms(st, act);
  // 选标的页里不自动把输入框匹配的标的加回来，
  // 否则点「●」减掉它之后重新渲染又被加回，永远减不掉。
  var found = stockSearch(query);
  if (found && !browsing && syms.indexOf(found) < 0) syms = syms.concat([found]);
  // 一次最多取 6 个：net 单轮上限是 8，留余量给其他请求
  if (syms.length > 6) syms = syms.slice(0, 6);
  var self = { cmd: "fx", sub: "stock", syms: syms.join(","), go: 1 };

  // 选标的页（不联网）
  if (browsing) {
    var pc = [{ text: "点一下加/减标的（已选 " + syms.length + " 个，最多 6 个），选好再点最下面一行取行情", commit: "" }];

    if (found) {
      var knownName = STOCK_NAMES[found] || "";
      var inList = syms.indexOf(found) >= 0;
      pc.push({
        text: (inList ? "● 输入框匹配： " : "○ 输入框匹配： ") + found + (knownName ? " " + knownName : ""),
        commit: ACTION + JSON.stringify({
          cmd: "fx", sub: "stock", pick: "stock",
          syms: inList
            ? syms.filter(function (x) { return x !== found; }).join(",")
            : syms.concat([found]).join(",")
        })
      });
    } else if (trim(query)) {
      pc.push({ text: "输入框「" + trim(query).slice(0, 20) + "」没认出来，试试代码或中文名。", commit: "" });
    }

    // 一整张表平铺，靠小节标题分区，不切页。
    // 切页（按市场分屏）看着整齐，但用户找一只票时得先判断它在哪个市场、
    // 点对了才有得看；滚动只需往下滑，滑过头再滑回来，代价比猜小。
    for (var m2 = 0; m2 < MKTS.length; m2++) {
      var mk = MKTS[m2][0];
      var rows = 0;
      for (var mi = 0; mi < STOCKS.length; mi++) if (STOCKS[mi][2] === mk) rows++;
      if (!rows) continue;
      pc.push({ text: "────── " + MKTS[m2][1] + " ──────", commit: "" });
      for (var i = 0; i < STOCKS.length; i++) {
        if (STOCKS[i][2] !== mk) continue;
        var code = STOCKS[i][0];
        var on = syms.indexOf(code) >= 0;
        pc.push({
          text: (on ? "● " : "○ ") + code + " " + STOCKS[i][1],
          // 加减留在本页（带 pick）：否则加一个就跳去行情页，想加第二个还得退回来。
          commit: ACTION + JSON.stringify({
            cmd: "fx", sub: "stock", pick: "stock",
            syms: on
              ? syms.filter(function (x) { return x !== code; }).join(",")
              : syms.concat([code]).join(",")
          })
        });
      }
    }

    pc.push({
      text: syms.length ? "⤓ 看这 " + syms.length + " 个标的的行情" : "先至少选一个标的",
      commit: syms.length ? ACTION + JSON.stringify(self) : ""
    });
    pc.push(backCell());
    return { type: "tabs", tabs: [{ label: "选标的", body: { type: "grid", cols: 1, cells: pc } }] };
  }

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
    return { type: "net", waiting: "正在取 " + syms.length + " 个标的的行情…", requests: reqs };
  }

  var cells = [];
  var ok = 0;
  for (var k = 0; k < syms.length; k++) {
    var r = findResp(ctx, "s" + k);
    var sym = syms[k];
    var nm = STOCK_NAMES[sym] || "";
    if (!r) {
      cells.push({ text: sym + (nm ? " " + nm : "") + "  请求未发出", commit: "" });
      continue;
    }
    if (r.status !== 200) {
      // 单个标的失败不该吞掉其他标的的结果，所以逐条显示
      cells.push({ text: sym + (nm ? " " + nm : "") + "  " + statusWhy(r), commit: "" });
      continue;
    }
    try {
      var o = JSON.parse(r.body);
      var res = o.chart && o.chart.result && o.chart.result[0];
      if (!res || !res.meta) { cells.push({ text: sym + "  无数据", commit: "" }); continue; }
      var m = res.meta;
      var price = m.regularMarketPrice;
      var pct = m.regularMarketChangePercent;
      var cur = m.currency || "";
      var arrow = pct == null ? "" : (pct >= 0 ? "▲" : "▼");
      var line = sym + (nm ? " " + nm : "") + "  " + (price == null ? "—" : fmtNum(price) + " " + cur) +
        (pct == null ? "" : "  " + arrow + Math.abs(pct).toFixed(2) + "%");
      // 输入框是代码/名称搜索词，点价格即上屏，替换掉搜索词
      cells.push({ text: line, commit: commitResult(line, query, true) });
      ok++;
    } catch (e) {
      cells.push({ text: sym + "  解析失败", commit: "" });
    }
  }
  if (ok === 0 && cells.length > 0) {
    cells.unshift({ text: "一个都没取到。若全是同一类失败，多半是网络或限额问题，可点下面重试。", commit: "" });
  }
  cells.push({ text: "＋ 换/加标的（热门列表 " + STOCKS.length + " 个）", commit: ACTION + JSON.stringify({ cmd: "fx", sub: "stock", syms: syms.join(","), pick: "stock" }) });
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
    // 输入框里的那个数字就是这次换算的数值，上屏时替换掉它（q 与取数同源）。
    // 顺带把本类单位名与符号交给它剥掉，这样「100米」也算算式而不是正文。
    cells.push({ text: "═ " + line + " ═", commit: commitResult(line, q, false, unitWords(names)) });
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
    // 抓取页同样不能显示「HTTP 0」：那表示请求在网络层就没走完，
    // 用户需要知道是权限、网络还是站点在拒绝，而不是一个假状态码。
    if (r.status === 0) {
      return netFail(r, "网页抓取", { cmd: "web", fetch: 1 });
    }
    return {
      type: "tabs", tabs: [{
        label: "网页抓取",
        body: { type: "grid", cols: 1, cells: [
          { text: "HTTP " + r.status + "（站点拒绝了这次请求）", commit: "" },
          { text: String(r.body || "").slice(0, 200), commit: "" },
          { text: "↻ 重试", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
          backCell()
        ] }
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
  // status=0 不是状态码：宿主在网络层失败时用它表示「请求没走完」。
  // 直接拼成「天气接口 HTTP 0」等于什么都没说，这里按宿主给的 hint 说清原因。
  if (!r || r.status === 0) {
    var why = (r && r.hint) ? r.hint : ((r && r.error) ? "错误：" + r.error : "网络层失败，请求没发出去。");
    return msgPanel("天气查询没有成功：" + why,
      { cmd: "weather", search: 1, source: "open-meteo" }, "天气");
  }
  return {
    type: "tabs", tabs: [{
      label: "天气",
      body: { type: "grid", cols: 1, cells: [
        { text: "天气接口 HTTP " + r.status, commit: "" },
        { text: String(r.body || "").slice(0, 300), commit: "" },
        { text: "↻ 重试", commit: ACTION + JSON.stringify({ cmd: "weather", search: 1, source: "open-meteo" }) },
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
      if (act.sub === "rate") return fxPanel(ctx, act, query);
      if (act.sub === "crypto") return cryptoPanel(ctx, act, query);
      if (act.sub === "stock") return stockPanel(ctx, act, query);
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
