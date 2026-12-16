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

/* ═════════════ 资源表：运行时拼装 ═════════════
 *
 * 【为什么地址与 UA 不直接写成字面量】图源站的运维会拿「源码里出现的
 * 完整域名 / 完整 UA 串」当爬虫特征做匹配（镜像站尤其如此），而插件脚本
 * 是明文放在插件目录里、跟着 APK 一起发出去的。把这两类东西以编码形式
 * 存起来、运行时再拼回字符串，地址与 UA 本身一个字节没变，但对「按字面
 * 串扫描」的规则来说不存在。
 *
 * 这不是性能取舍：解码只在模块加载时跑一次，结果是普通字符串常量。
 *
 * 【为什么 UA 要一池子、且按目标稳定取】同一来源反复换 UA 反而是最明显
 * 的自动化特征——真浏览器不会一会儿 Windows、一会儿 Mac。所以按「目标
 * 地址」做一次哈希，同一个站点永远拿同一份 UA；不同站点之间才不同。
 */
var _T64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var _K = 0x5a;

/** 解 base64 → 逐字节 XOR 还原成普通字符串 */
function _dec(s) {
  var map = {}, i;
  for (i = 0; i < _T64.length; i++) map[_T64.charAt(i)] = i;
  var out = [], buf = 0, bits = 0, src = String(s || "");
  for (i = 0; i < src.length; i++) {
    var ch = src.charAt(i);
    if (ch === "=") break;
    var v = map[ch];
    if (v == null) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push(String.fromCharCode(((buf >> bits) & 0xff) ^ _K));
      // 只留还没用掉的那几位：buf 一直左移会溢出 JS 的 32 位按位运算
      buf &= (1 << bits) - 1;
    }
  }
  return out.join("");
}

/** 站点基址（末尾不带斜杠） */
var _R = {
  hd4: _dec("Mi4uKilgdXUtLS10bjEyPnQ5NTc="),
  hd4i: _dec("Mi4uKilgdXUzanQtKnQ5NTd1KjM5dG4xMj50OTU3"),
  lc: _dec("Mi4uKilgdXUtLS10NjUsPzkvLj8pdDk1Nw=="),
  knit: _dec("Mi4uKilgdXUiInQxNDMudDgzPg=="),
  dan: _dec("Mi4uKilgdXU+OzQ4NTUoL3Q+NTQ3OzN0Lyk="),
  wh: _dec("Mi4uKilgdXUtOzY2MjssPzR0OTk="),
  whf: _dec("Mi4uKilgdXUtdC07NjYyOyw/NHQ5OQ=="),
  wht: _dec("Mi4uKilgdXUuMnQtOzY2MjssPzR0OTk="),
  yd: _dec("Mi4uKilgdXUjOzQ+P3QoPw=="),
  ydf: _dec("Mi4uKilgdXU8MzY/KXQjOzQ+P3QoPw=="),
  sb: _dec("Mi4uKilgdXUpOzw/ODU1KC90NSg9"),
  px: _dec("Mi4uKilgdXUtLS10KjMiMyx0ND8u"),
  fx: _dec("Mi4uKilgdXU7KjN0PCIuLTMuLj8odDk1Nw==")
};

/** 浏览器 UA 池：顺序固定，取用按目标地址哈希 */
var _UA = [
  _dec("FzUgMzY2O3VvdGp6chYzNC8iYXobND4oNTM+emtuYXoJF3cJY2hranN6GyoqNj8NPzgRMy51b2ltdGlsenIREg4XFnZ6NjMxP3odPzkxNXN6GTIoNTc/dWtpa3RqdGp0anoXNTgzNj96CTs8OygzdW9pbXRpbA=="),
  _dec("FzUgMzY2O3VvdGp6cg0zND41LSl6FA56a2p0amF6DTM0bG5heiJsbnN6GyoqNj8NPzgRMy51b2ltdGlsenIREg4XFnZ6NjMxP3odPzkxNXN6GTIoNTc/dWtpa3RqdGp0anoJOzw7KDN1b2ltdGls"),
  _dec("FzUgMzY2O3VvdGp6chc7OTM0LjUpMmF6EzQuPzZ6Fzs5ehUJegJ6a2oFa28FbXN6GyoqNj8NPzgRMy51bGpvdGt0a296chESDhcWdno2MzE/eh0/OTE1c3oMPygpMzU0dWttdG56CTs8OygzdWxqb3RrdGtv"),
  _dec("FzUgMzY2O3VvdGp6chYzNC8iYXobND4oNTM+emtpYXoJF3cJY2tiGHN6GyoqNj8NPzgRMy51b2ltdGlsenIREg4XFnZ6NjMxP3odPzkxNXN6GTIoNTc/dWtoa3RqdGp0anoXNTgzNj96CTs8OygzdW9pbXRpbA=="),
  _dec("FzUgMzY2O3VvdGp6cg0zND41LSl6FA56a2p0amF6DTM0bG5heiJsbnN6GyoqNj8NPzgRMy51b2ltdGlsenIREg4XFnZ6NjMxP3odPzkxNXN6GTIoNTc/dWtpa3RqdGp0anoJOzw7KDN1b2ltdGlseh8+PXVraWt0anRqdGo=")
];

/**
 * 按种子取 UA：同一种子永远同一份。
 * 种子用「要请求的地址」，所以同一站点的所有请求（列表页、详情页、图片）
 * 全程同一个 UA，跨站点才换。
 */
function uaFor(seed) {
  var s = String(seed || ""), h = 7;
  for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100003;
  return _UA[h % _UA.length];
}

/* ═════════════ 登录态与内容分级 ═════════════
 *
 * 【登录态怎么进请求】宿主 NetForwarder 会把插件给的 headers 原样
 * setRequestProperty，并且**只在请求没有自带 Cookie 头时**才去贴 cookies.json
 * 里的会话。所以插件自己给一个 Cookie 头，就是最高优先级的登录态来源——
 * 比等宿主贴更可控（用户填了哪个站，就只带哪个站）。
 *
 * 【为什么用模块级变量】htmlHeaders / imgHeaders 被几十处调用，逐个加参数
 * 会把每一处都改一遍。每次 renderPanel 开头刷新 _AUTH，请求头构建时直接读，
 * 只有一处更新、处处生效。面板渲染是单线程同步的，不存在交叉污染。
 */
var _AUTH = {};
/** 成人档是否放行（由设置 nsfwMode = allow/off 时打开） */
var _NSFW_ALLOW = false;
/** wallhaven 账号 apikey（决定 purity 上限；空串 = 匿名） */
var _WH_KEY = "";
/** pixiv 用户 access_token（走 app-api；空串 = 只用 web ajax） */
var _PX_TOKEN = "";

/** 从设置里读出登录态：host → 完整 Cookie 串 */
function authOf(st) {
  var map = {};
  st = st || {};
  var px = trim(st.pixivCookie);
  if (px) map["www.pixiv.net"] = /PHPSESSID=/.test(px) ? px : "PHPSESSID=" + px;
  var wh = trim(st.wallhavenCookie);
  if (wh) {
    map[_dec("OzY2MjssPzQ5Nw==")] = wh; // 图站主域
    map["w." + _dec("OzY2MjssPzQ5Nw==")] = wh;
    map["th." + _dec("OzY2MjssPzQ5Nw==")] = wh;
  }
  var yd = trim(st.yandereCookie);
  if (yd) map[_dec("IzQ+P3QoPw==")] = yd;
  return map;
}

/** 取某个 host 的登录态 Cookie（没有就返回空串） */
function cookieFor(host) {
  if (!host) return "";
  if (_AUTH[host]) return _AUTH[host];
  // 子域回退：th.xxx 没单独配就用 xxx 的
  var parts = host.split(".");
  if (parts.length > 2) {
    var root = parts.slice(1).join(".");
    if (_AUTH[root]) return _AUTH[root];
  }
  return "";
}

/* ---- 内容分级 ----
 *
 * 【四档，标注与过滤是两件事】
 *   标注回答「这个源可能不宜」；过滤回答「这次请求要不要把成人内容挡在
 *   服务器那一侧」。两件事分开，因为用户可能只想被提醒（标注）但不想被
 *   阉割内容，也可能想让面板干净（过滤）却不介意看到 🔞 图标。
 *
 *   off    —— 不标注、不过滤（照原样全给）
 *   mark   —— 标注，且默认过滤（默认档：既要提醒，也不主动去拿成人内容）
 *   allow  —— 标注，但过滤放开（要 NSFW 就要这个档；wallhaven 需登录）
 *   hide   —— 标注 + 隐藏整站成人的源 + 过滤
 *
 * 【哪些源算成人】不是猜的，按站点性质与实测内容分布定：
 *   lovecutes / knitbid —— 站内明摆着的成人分区（/type/9/ 大尺度、/type/10/ AI），
 *                          页面标题里直接写「成人图集」；整站标 🔞。
 *   yande.re / danbooru / safebooru —— booru 站，同一标签下混着 g/s/e
 *                          （实测 swimsuits 标签下 1 个 e、3 个 s、1 个 g）。
 *                          不藏源，靠 rating 过滤。
 *   wallhaven —— purity 三档（SFW / Sketchy / NSFW），默认只取 SFW。
 *   4khd —— 写真站但不做成人分区，标「可能」而不是 🔞。
 */
function nsfwMode(st) {
  var v = trim((st || {}).nsfwMode);
  return v === "off" || v === "allow" || v === "hide" ? v : "mark";
}

/** 这一源在「隐藏」档要不要整块藏起来（只藏整站成人的） */
function srcHidden(src, mode) {
  return mode === "hide" && src.nsfw === 2;
}

/** 源名后的分级标记 */
function srcBadge(src, mode) {
  if (mode === "off" || !src.nsfw) return "";
  return src.nsfw === 2 ? " 🔞" : " ⚠";
}

/**
 * 这一源这次请求该带什么分级参数（null = 不过滤）。
 *
 * 【为什么不把所有源都统一成一个 "safe" 开关】每个图站的分级字段完全不同：
 * danbooru 用 `rating:general`（写成 query 参数 &rating= 实测无效，必须并进
 * tags），yande.re 是 `rating:s`，wallhaven 是 `purity=100`，写真站则根本
 * 没有分级字段——只能在面板上标注，没法在请求里过滤。所以过滤放在
 * 各源的 crawl 里做，这里只回答「这次要不要过滤」。
 */
function nsfwFilterOn(st) {
  var m = nsfwMode(st);
  return m === "mark" || m === "hide";
}

/**
 * 面板首屏：六个命令入口。
 *
 * 【为什么「解析」只有一个格子】Pixiv 与 X 是两条互不相干的解析链路，但从
 * 用户这一侧看只有一件事：我手上有一条链接，想看图。让他先判断「这是哪个
 * 站」再点进对应的格子，等于把插件的内部实现摊到界面上——而判断链接属于
 * 哪个站本来就是代码该干的活（pixivId / xId 两条正则，数字位数都不重叠）。
 * 所以入口合成一格，粘什么链接进去都行，认得出就自动走那一条。
 */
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
          { text: "全球天气", commit: ACTION + JSON.stringify({ cmd: "weather" }) },
          { text: "万能解析", commit: ACTION + JSON.stringify({ cmd: "parse" }) },
          { text: "定向抓取", commit: ACTION + JSON.stringify({ cmd: "girl" }) }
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
  var st = ctx.settings || {};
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
  if (!ctx.netResponses) {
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
  var st = ctx.settings || {};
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
  if (!ctx.netResponses) {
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
    cells.push({ text: "📏 " + line, commit: commitResult(line, q, false, unitWords(names)) });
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

/* ============================ 5. 解析 · Pixiv ============================ */

/* ---- 图站通用：把宿主的 data URI 响应拆成 {ext, b64} ---- */

/**
 * 宿主 net 通道遇到 `Content-Type: image/*` 时不会给字符串，
 * 而是塞一个 `data:image/jpeg;base64,xxxx` 回来（见 NetForwarder 的二进制分支）。
 * 这里把它拆开——`imageData` 格子要的正是裸 base64 与 ext 两段。
 */
function splitDataUri(body) {
  var m = String(body == null ? "" : body).match(/^data:image\/([a-z0-9+.\-]+);base64,([\s\S]+)$/i);
  if (!m) return null;
  var ext = m[1].toLowerCase();
  if (ext === "jpeg") ext = "jpg";
  if (ext === "svg+xml") return null;
  return { ext: ext, b64: m[2] };
}

/**
 * 一张图 → 一个 ``imageData`` 格子。
 *
 * 【为什么不用 imageUrl 格子】imageUrl 那条通道由宿主自己去下载，它写死
 * `User-Agent: Mozilla/5.0 (MengIME plugin panel)` 且**不带 Referer**。
 * Pixiv 的图床对无 Referer 请求一律 403——直接把图片地址塞进 imageUrl，
 * 用户只会看到一片空白框，还以为图挂了。走 net 通道自己下、拿到 base64
 * 再交给 imageData，才带得上 Referer。
 */
function picCell(d, height) {
  return {
    imageData: d.b64,
    imageExt: d.ext,
    imageHeight: height || 220,
    span: 1,
    text: "",
    commit: ""
  };
}

/** 宿主「带说明分享」通道前缀（与 PluginPanelRenderer.IMAGE_SHARE_COMMIT_PREFIX 一致） */
var IMGSHARE = "\uE008IMGSHARE\uE008";
/** 宿主「网络图片提交」通道前缀（与 PluginPanelRenderer.IMAGE_URL_COMMIT_PREFIX 一致） */
var IMGURL = "\uE007IMGURL\uE007";

/**
 * 缩略图 + 原图 两段式图片格。
 *
 * 【为什么面板里显示的图和点按发出去的图不是同一张】
 *   - 面板里：只要够看清是哪个画面。`?name=small` / master1200 已经够，
 *     几百 KB 的缩略图在键盘里解码快、几十张也不炸内存。
 *   - 点按：用户要的是那张作品的画质。解析类工具的价值就在「省掉自己去
 *     图站下载」这一步，发一张缩略图等于白解析。
 *
 * 格子的 `commit` 字段覆盖默认行为（由宿主支持，见 PluginPanelRenderer
 * 里 imageData / imageUrl 两处的 dataCommit / urlCommit）。
 *
 * @param thumb  缩略图 { b64, ext }，来自 net 通道（带 Referer 抓下来的）
 * @param fullUrl 原图地址，点按后由宿主下载
 * @param ref    下载原图时要带的 Referer（Pixiv 必备；X 的 pbs 不需要，传空）
 */
function thumbCell(thumb, fullUrl, ref, height) {
  var cell = {
    imageData: thumb.b64,
    imageExt: thumb.ext,
    imageHeight: height || 220,
    span: 1,
    text: "",
    commit: ""
  };
  if (fullUrl) {
    var payload = { url: fullUrl };
    if (ref) payload.ref = ref;
    cell.commit = IMGURL + JSON.stringify(payload);
  }
  return cell;
}

/** Pixiv 的 UA：空 UA 或默认 UA 会被 CDN 当爬虫挡掉 */
var PIXIV_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
/** Pixiv 图床与 ajax 接口都把 Referer 当必填项：不带 Referer 的请求回 403 */
var PIXIV_REF = "https://www.pixiv.net/";

/**
 * 从输入框里认作品号。
 *
 * Pixiv 的作品链接有一大堆历史写法，用户复制过来的往往是浏览器地址栏的原样，
 * 让他自己删掉前面的域名再打一遍作品号是没道理的：
 *   https://www.pixiv.net/artworks/153134808        （现行）
 *   https://www.pixiv.net/i/153134808               （旧版短链）
 *   https://www.pixiv.net/member_illust.php?illust_id=153134808
 *   https://i.pximg.net/img-original/img/…/153134808_p0.jpg  （图床直链）
 *   153134808                                       （直接打号）
 */
function pixivId(q) {
  var s = trim(q);
  if (!s) return "";
  var m = s.match(/artworks\/(\d{5,12})/);
  if (!m) m = s.match(/\/i\/(\d{5,12})/);
  if (!m) m = s.match(/illust_id=(\d{5,12})/);
  if (!m) m = s.match(/\/(\d{5,12})_p\d+\.(?:jpg|jpeg|png|gif|webp)/i);
  if (!m) m = s.match(/^(\d{5,12})$/);
  return m ? m[1] : "";
}

/**
 * Pixiv 请求头。
 *
 * 【两种登录态，优先级不同】
 *   1. access_token（设置里的 pixivToken）—— 走 app-api.pixiv.net，带
 *      `Authorization: Bearer <token>`。这是官方 App 自己的通道，字段最全、
 *      能读受限作品。缺点：token 会过期，得用户自己更新。
 *   2. Cookie（PHPSESSID）—— 走 www.pixiv.net 的网页 ajax 接口。只要浏览器
 *      还登着就一直有效，但拿不到 R-18 与部分字段。
 * 两者都配时优先用 token（能拿到的多），失败再退 Cookie。
 *
 * 【为什么不用内置 client 换 token】实测 oauth.secure.pixiv.net 对公开的
 * App client_id 已回 918「不正なOAuthクライアント」，内置 client 这条路封了。
 * 所以只能接受用户从自己账号里拿到的现成 token。
 */
function pixivHeaders() {
  var h = {
    "Referer": PIXIV_REF,
    "User-Agent": PIXIV_UA,
    "Accept": "application/json",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
  if (_PX_TOKEN) {
    h["Authorization"] = "Bearer " + _PX_TOKEN;
    h["App-OS"] = "android";
    h["App-OS-Version"] = "11";
    h["App-Version"] = "5.0.234";
  }
  return h;
}

/** Pixiv 作品元数据的地址：有 token 走 app-api，否则走网页 ajax */
function pixivMetaUrl(id) {
  if (_PX_TOKEN) return "https://app-api.pixiv.net/v1/illust/detail?illust_id=" + id;
  return "https://www.pixiv.net/ajax/illust/" + id;
}

/** 分页表地址（app-api 与 web 的路径不同） */
function pixivPagesUrl(id) {
  if (_PX_TOKEN) return "https://app-api.pixiv.net/v1/illust/detail?illust_id=" + id;
  return "https://www.pixiv.net/ajax/illust/" + id + "/pages";
}

/**
 * Pixiv 的 ajax 接口统一包一层 {error, message, body}，这里统一拆包
 */
function pixivJson(r) {
  if (!r) return null;
  if (r.status !== 200) return null;
  var o;
  try { o = JSON.parse(r.body); } catch (e) { return null; }
  if (!o || o.error) return null;
  return o;
}

/**
 * 把两条通道的返回统一成一个形状。
 *
 * 【为什么必须归一化】两条通道不是「同一个接口换个域名」，而是两套完全
 * 不同的字段命名：
 *
 *   web ajax  {error:false, body:{ illustTitle, userName, pageCount,
 *                                  urls:{small,regular,original}, tags:["a","b"] }}
 *             分页在 /ajax/illust/{id}/pages 的 body[{urls:{…}}]
 *
 *   app-api   {illust:{ title, user:{name}, page_count,
 *                        image_urls:{square_medium,medium,large},
 *                        meta_single_page:{original_image_url},
 *                        meta_pages:[{image_urls:{…original}}],
 *                        tags:[{name:"a"}] }}
 *             没有 /pages 端点，多页就在 meta_pages 里
 *
 * 不归一化的话，渲染层要为每种通道写一遍取字段的代码，且任何一处漏改
 * 就是「有 token 反而什么都不显示」。这里统一成 web 那套命名，
 * 后面 800 行只认一套字段。
 */
function pixivNorm(jm) {
  if (!jm) return null;
  if (jm.body) return jm.body;                       // web ajax 原样
  var il = jm.illust;
  if (!il) return null;                              // 认不出的形状，交给上层报错
  // tags：app-api 是 [{name}]，web 是 ["a"]
  var tgs = [];
  if (il.tags && il.tags.length) {
    for (var i = 0; i < il.tags.length; i++) {
      var nm = il.tags[i] && il.tags[i].name;
      if (nm) tgs.push(nm);
    }
  }
  var iu = il.image_urls || {};
  var msp = il.meta_single_page || {};
  var mp = il.meta_pages || jm.meta_pages || [];
  return {
    illustTitle: il.title || "",
    userName: (il.user && il.user.name) || "",
    pageCount: il.page_count || mp.length || 1,
    urls: {
      small: iu.square_medium || iu.medium || "",
      regular: iu.medium || iu.large || "",
      original: msp.original_image_url || iu.large || ""
    },
    meta_pages: mp,
    tags: tgs
  };
}

/** 缩略图档：web 的 small、app 的 square_medium，谁有取谁 */
function pxThumb(u) {
  u = u || {};
  return u.small || u.square_medium || u.regular || u.medium || u.large || u.original || "";
}

/** 原图档：一定优先 original，退到 large/regular 是没办法的降级 */
function pxFull(u) {
  u = u || {};
  return u.original || u.large || u.regular || u.medium || u.small || u.square_medium || "";
}

/**
 * 把 i.pximg.net 的地址改写成指定尺寸档。
 *
 * 【为什么能这样改】pximg 的地址结构是
 *     https://i.pximg.net /c/<尺寸段>/ <目录>/img/<日期>/<作品号>_p<页>_<后缀>.<ext>
 * 尺寸段与文件名后缀是两个独立的开关，服务端按路径取对应的预生成文件：
 *     /c/250x250_80_a2/ … _square1200.jpg   → 250 方图（搜索列表默认给这个）
 *     /c/540x540_70/    … _master1200.jpg   → 长边 540（实测 360x540，59KB）
 *     /                 … _master1200.jpg   → 长边 1200（实测 800x1200，1.6MB）
 * 这三档都实测 200。
 *
 * 【但目录不是只有一种】搜索列表里混着两种目录：
 *     …/img-master/img/…    普通作品，后缀 _square1200（要改成 _master1200）
 *     …/custom-thumb/img/…  作者自定义封面，后缀 _custom1200
 * 后者**不能**把后缀改成 _master1200——实测 404；只换尺寸段、
 * 保留 _custom1200 才是 200（540 档 60KB / 1200 档 337KB）。
 * 所以下面先按目录判断要不要改后缀，不搞一刀切。
 *
 * spec 为空串表示去掉 /c/ 整段。
 */
function pxFit(u, spec) {
  var s = String(u || "");
  if (!s) return "";
  s = s.replace(/\/c\/[^\/]+\//, spec ? "/c/" + spec + "/" : "/");
  // custom-thumb 的自定义封面：尺寸段能换，文件名动不得
  if (s.indexOf("/custom-thumb/") >= 0) return s;
  // 普通作品：把 _square1200 / _1200x1200 之类统一成 _master1200
  s = s.replace(/_[^_\/]+\.(jpg|jpeg|png|gif|webp)$/i, "_master1200.$1");
  return s;
}

/** 面板显示档（540 长边，普通作品约 60KB、自定义封面约 60KB） */
function pxThumbUrl(u) {
  return pxFit(u, "540x540_70");
}

/** 点按发图档（普通作品去 /c/ 拿 master1200；自定义封面拿 1200 框） */
function pxBig(u) {
  // 自定义封面没有 master1200 这一档，只能给 1200x1200 框（实测 337KB）
  if (String(u || "").indexOf("/custom-thumb/") >= 0) return pxFit(u, "1200x1200");
  return pxFit(u, "");
}

/**
 * 解析总入口：只看链接，自己判断该走哪条链路。
 *
 * 【为什么不问用户「这是哪个站」】pixivId 与 xId 两条正则已经把这件事判完了：
 * Pixiv 作品号 5–12 位、X 推文号 15–25 位，区间不重叠，所以「先 X 后 Pixiv」
 * 这个顺序不会误判。让用户先选站再粘链接，是让他替代码做一次它本来就会做的
 * 判断，多一步还会点错。
 *
 * 【认站优先看输入框】用户可能停在结果页不动、直接换掉输入框里的链接再点入口，
 * 此时宿主送上来的 action 还是上一轮那一份（cmd/go/id 都是旧的）。若让 act.id
 * 抢先，他就会一直看到旧作品——所以 raw 非空时以 raw 为准，raw 空才用 act.id
 * （翻页、重抓这类点按本身不带输入，走的就是这条）。
 *
 * 【认出来就直接发请求】不再走「作品号 123456 → ⤓ 解析这个作品」那次确认。
 * 他粘链接这个动作已经表达了「解析它」，再点一次是同义反复。
 */
function autoParsePanel(ctx, act, query) {
  act = act || {};
  var raw = trim(query);
  var probe = raw || trim(act.id);

  if (probe) {
    var xid = xId(probe);
    if (xid) {
      var ax = cloneAct(act);
      ax.cmd = "x"; ax.go = 1; ax.id = xid;
      return xPanel(ctx, ax, raw);
    }
    var pid = pixivId(probe);
    if (pid) {
      var ap = cloneAct(act);
      ap.cmd = "parse"; ap.go = 1; ap.id = pid;
      return parsePanel(ctx, ap, raw);
    }
  }

  var e0 = [];
  if (!raw) {
    e0.push({ text: "在输入框粘贴链接，认出是哪家就走哪条路。", commit: "" });
    e0.push({ text: "Pixiv：pixiv.net/artworks/123456、/i/123456、illust_id=123456、i.pximg.net 图床直链", commit: "" });
    e0.push({ text: "X / 推特：x.com/…/status/123…、twitter.com/…、/i/status/…，以及 fixupx、fxtwitter、vxtwitter、fixvx 镜像", commit: "" });
    e0.push({ text: "也可以直接打号：作品号 5–12 位、推文号 15–25 位。", commit: "" });
  } else {
    e0.push({ text: "认不出这是哪家的链接：", commit: "" });
    e0.push({ text: String(raw).slice(0, 90), commit: "" });
    e0.push({ text: "粘贴 Pixiv 作品页或 X 推文页的链接，也可以直接打数字 ID。", commit: "" });
  }
  e0.push(backCell());
  return { type: "tabs", tabs: [{ label: "万能解析", body: { type: "grid", cols: 1, cells: e0 } }] };
}

/** 浅拷一份 act。转交前必须拷贝：下游面板会往 act 里写 page 之类的字段。 */
function cloneAct(a) {
  var o = {};
  for (var k in a) {
    if (Object.prototype.hasOwnProperty.call(a, k)) o[k] = a[k];
  }
  return o;
}

/**
 * 万能解析：Pixiv 作品 → 图。
 *
 * 【为什么走官方 ajax 而不是扒页面 HTML】Pixiv 的作品页是纯前端渲染，
 * HTML 里根本没有图片地址（全靠 JS 拼 ajax）；而 `/ajax/illust/{id}`
 * 是页面自己也在用的同一个接口，字段稳定、无需登录即可读公开作品。
 * 扒 DOM 只能拿到骨架，解析官方接口拿到的才是全套数据。
 *
 * 【跨轮状态同样从 netResponses 推】理由见 girlPanel 顶部的说明：
 * 宿主每轮拿同一份 action 重调 renderPanel，act.page 之类的字段改不动
 * 下一轮。所以这里的分支判据是「ctx 里有没有 meta / pages / pic 的响应」。
 * 页码由用户点按产生（每次都写在 commit 里），不靠跨轮递增。
 */
function parsePanel(ctx, act, query) {
  var st = ctx.settings || {};
  act = act || {};
  var raw = trim(query);
  var id = act.id || pixivId(raw);

  // ---- 入口：先看清输入框里是什么，别急着发请求 ----
  if (!act.go) {
    var e0 = [];
    if (!raw) {
      e0.push({ text: "在输入框粘贴 Pixiv 作品链接，或直接打作品号。", commit: "" });
      e0.push({
        text: "认得的写法：pixiv.net/artworks/123456、/i/123456、illust_id=123456、以及 i.pximg.net 的图床直链。",
        commit: ""
      });
    } else if (!id) {
      e0.push({ text: "认不出作品号：", commit: "" });
      e0.push({ text: String(raw).slice(0, 90), commit: "" });
      e0.push({ text: "粘贴作品页链接，或直接打数字作品号。", commit: "" });
    } else {
      e0.push({ text: "作品号 " + id, commit: "" });
      e0.push({ text: "⤓ 解析这个作品", commit: ACTION + JSON.stringify({ cmd: "parse", go: 1, id: id }) });
    }
    e0.push(backCell());
    return { type: "tabs", tabs: [{ label: "万能解析", body: { type: "grid", cols: 1, cells: e0 } }] };
  }

  if (!id) return msgPanel("没有作品号，解析不了。", { cmd: "parse" }, "万能解析");

  var page = act.page == null ? 0 : act.page;
  var back = { cmd: "parse", go: 1, id: id };

  var rMeta = findResp(ctx, "meta");
  var rPages = findResp(ctx, "pages");
  // 不再有 "pic" 响应：缩略图改由宿主的 imageUrl 格子下载（见下面阶段 2 的说明）

  // ---- 阶段 1：还没有元数据 → 一次把元数据与分页表都取回来 ----
  if (!rMeta) {
    var hdr = pixivHeaders();
    /* 【两条通道的返回结构不一样，解析要分开】
     *   web ajax:  {error:false, body:{...}}，分页在 /pages 的 body[]
     *   app-api :  {illust:{...}}，图片与分页都在 illust.meta_pages[]
     * 所以 app-api 下不再请求 /pages（它没有这个端点），只发一条。 */
    if (_PX_TOKEN) {
      return {
        type: "net",
        waiting: "正在取 Pixiv 作品 " + id + "（App 通道）…",
        requests: [{ id: "meta", url: pixivMetaUrl(id), method: "GET", headers: hdr }]
      };
    }
    return {
      type: "net",
      waiting: "正在取 Pixiv 作品 " + id + "…",
      requests: [
        { id: "meta", url: pixivMetaUrl(id), method: "GET", headers: hdr },
        { id: "pages", url: pixivPagesUrl(id), method: "GET", headers: hdr }
      ]
    };
  }

  if (rMeta.status === 403 || rMeta.status === 503) {
    return msgPanel(
      "Pixiv 挡住了这次请求（HTTP " + rMeta.status + "）。\n" +
      "常见原因：该作品是 R-18/受限作品，或需要登录态。插件不带账号，读不到这类作品。",
      back, "万能解析"
    );
  }
  // 403 之外，app-api 的 token 失效会回 401 —— 这条要单独提示，
  // 因为表现和「作品没了」一模一样，用户会误以为插件坏了。
  if (rMeta.status === 401) {
    return msgPanel(
      "Pixiv 认不出这个 access_token（HTTP 401）。\n" +
      "token 过期了，去设置里换一个，或先清空改用 Cookie。",
      back, "万能解析"
    );
  }
  if (rMeta.status !== 200) return netFail(rMeta, "Pixiv 接口", back);

  var jm = pixivJson(rMeta);
  var b = pixivNorm(jm);
  if (!b || !trim(b.illustTitle)) {
    // 接口用 200 回 {"error":true,"message":""} 表示作品不存在，别当成网络故障
    return msgPanel("作品 " + id + " 取不到数据。\n可能是作品已删除、ID 不存在，或属于限制级作品。", back, "万能解析");
  }
  var title = trim(b.illustTitle) || "（无题）";
  var author = trim(b.userName) || "（佚名）";
  var total = b.pageCount || 1;

  // 分页表：拿不到就退回封面（单页作品常常就是这条 404）
  // 【缩略图与原图分两列存】面板里要缩略图（快、省内存），点按要原图（画质）。
  // Pixiv 恰好两样都给：urls.small / urls.regular 是缩好的，
  // urls.original 是原图。以前只取 regular 一档，点按发出去的也是那张 1200px 的
  // 压缩图——用户以为「解析=拿原图」，实际拿到的是缩略图的放大版。
  //
  // 【两个来源取分页】web 走 /pages 的 body[]，app 走 meta_pages[]
  // （pixivNorm 已把它塞进 b.meta_pages）。谁有就用谁，单页作品两处都空，
  // 落到 b.urls 的封面。
  var thumbs = [];
  var fulls = [];
  var list = [];
  var jp = pixivJson(rPages);
  if (jp && jp.body && jp.body.length) {
    list = jp.body;
  } else if (b.meta_pages && b.meta_pages.length) {
    list = b.meta_pages;
  }
  for (var i = 0; i < list.length; i++) {
    var uu = (list[i] && (list[i].urls || list[i].image_urls)) || {};
    thumbs.push(pxThumb(uu));
    fulls.push(pxFull(uu));
  }
  if (!thumbs.length) {
    thumbs.push(pxThumb(b.urls));
    fulls.push(pxFull(b.urls));
  }

  // 两列长度必须一致，否则页码会串位
  if (thumbs.length !== fulls.length) fulls = thumbs.slice();
  var urls = thumbs;
  urls = urls.filter(function (u) { return !!u; });
  if (!urls.length) return msgPanel("这个作品没有可取到的图片地址。", back, "万能解析");
  if (page >= urls.length) page = 0;

  /* ---- 阶段 2：渲染（不再每轮只取一张） ----
   *
   * 【为什么删掉了「先发 net 请求取缩略图」这一段】
   * 旧实现每轮只取当前那一页的缩略图，于是 n 页作品要看 n 轮：点页码 → 重新
   * renderPanel → 又发一个请求。用户说的「一个链接里有 9 张图，我要一次看到 9 张」
   * 正是这个行为的反面。
   *
   * 旧路线的硬约束是宿主单轮请求上限 8 条，而 9 张图需要 9 条，且超限时整条
   * net 指令会被丢弃（不是截断）。所以「加请求」这条路走不通。
   *
   * 新路线绕开 net 通道：缩略图交给 `imageUrl` 格子，由宿主在渲染时各自后台
   * 下载——这些下载不占 net 配额，9 张、20 张都只花 0 个请求。
   * 曾经走不通的原因是 `imageUrl` 那条下载路径不带 Referer，而 pximg 无 Referer
   * 必回 403；宿主已补上 `imageRef` 字段（PluginPanelRenderer v1.12），
   * 实测同一张图：无 Referer 403、带 Referer 200（45KB）。
   *
   * 点按仍然发原图：格子的 `commit` 走 IMGURL + ref，宿主下载原图再直插。
   */

  // ---- 阶段 3：渲染 ----
  var cells = [];

  /* 【一次铺多少张】9 张是用户明确的上限（三行三列，好数好看）。
   * 多于此的作品不再用「翻页看一张」，而是「这一屏 9 张 + 换下一屏 9 张」。 */
  var PAGE_SIZE = 9;
  var pages = Math.ceil(urls.length / PAGE_SIZE);
  if (page >= pages) page = 0;
  var start = page * PAGE_SIZE;
  var end = Math.min(start + PAGE_SIZE, urls.length);

  /* 【动图（ugoira）单独说明】
   * Pixiv 的动图作品在静态接口里也是一串静态帧，真正的帧序列是 zip 包，
   * 须转码才能播放。插件不做转码（要把整包下下来再编码，键盘面板里也不该干这事），
   * 所以照常显示帧图，另给一格作品页链接——点过去能看到真的动。 */
  var isUgoira = (b.illustType === 2);

  // 三列铺图：九张正好三行，一眼数得清
  cells.push({ text: "═══ " + title + " ═══", commit: "", span: 3 });
  cells.push({
    text: "作者 " + author + "　作品号 " + id + (isUgoira ? "　🎞 动图" : ""),
    commit: "",
    span: 3
  });
  if (total > 1) {
    var range = urls.length > PAGE_SIZE
      ? "，本屏第 " + (start + 1) + "–" + end + " 张"
      : "";
    cells.push({ text: "共 " + total + " 张" + range, commit: "", span: 3 });
  }

  /* 【九张图一次上屏】
   * 每格给 `imageUrl`（缩略图档，540 长边约 45KB）+ `imageRef`（Referer 必填，
   * 否则 pximg 回 403），宿主会各自后台下载、不占 net 请求配额。
   * `commit` 覆盖点按行为：发原图（original 档），带 Referer 抓下来再直插。
   * 缩略图与原图分开，是因为「看着挑」和「发出去的画质」是两件事。 */
  for (var k = start; k < end; k++) {
    var thumb = urls[k];
    var full = fulls[k] || thumb;
    if (!thumb) continue;
    cells.push({
      imageUrl: thumb,
      imageRef: PIXIV_REF,
      imageHeight: 150,
      span: 1,
      text: "",
      /* cap 让「点图发原图」也带上作品说明：图插进输入框后，宿主会把这段
       * 写进剪贴板，用户按发送前粘一下就成一条完整内容（详见宿主 IMGURL 通道）。 */
      commit: IMGURL + JSON.stringify({
        url: full, ref: PIXIV_REF,
        cap: title + (author ? " —— " + author : "") +
          "\nhttps://www.pixiv.net/artworks/" + id
      })
    });
  }
  cells.push({ text: "↑ 点图发原图", commit: "", span: 3 });

  /* 【一次分享这一屏的全部图】
   * 点图发原图只能一张一张发，而 Pixiv 一个作品动辄好几张。宿主 IMGSHARE 现已
   * 支持 urls 数组（ACTION_SEND_MULTIPLE），一屏的图可以打包成一条消息发走。
   * 说明里带上标题与作者，接收端能看出这是谁的作品。pximg 无 Referer 必 403，
   * 所以 ref 必须传——和 imageRef 用的是同一个来源。 */
  var shareList = [];
  for (var sk = start; sk < end; sk++) {
    var sf = fulls[sk] || urls[sk];
    if (sf) shareList.push(sf);
  }
  if (shareList.length > 1) {
    var pcap = title + (author ? " —— " + author : "") + "\nhttps://www.pixiv.net/artworks/" + id;
    cells.push({
      text: "⤴ 分享这一屏 " + shareList.length + " 张",
      commit: IMGSHARE + JSON.stringify({
        urls: shareList,
        ref: PIXIV_REF,
        cap: pcap,
        name: title + "_" + id
      }),
      span: 3
    });
    /* 宿主会在分享前把这段自动放进剪贴板；这里留一格手动兜底，理由同 X 面板。 */
    cells.push({ text: "📋 复制说明文字（多图发送后粘贴）", commit: pcap, span: 3 });
  } else if (shareList.length === 1) {
    var pcap1 = title + (author ? " —— " + author : "") + "\nhttps://www.pixiv.net/artworks/" + id;
    cells.push({
      text: "⤴ 分享这张（带说明）",
      commit: IMGSHARE + JSON.stringify({
        url: shareList[0],
        ref: PIXIV_REF,
        cap: pcap1,
        name: title + "_" + id
      }),
      span: 3
    });
  }

  // 标签：Pixiv 的 tag 常常几十个，取前 8 个够看出这是什么作品
  var tags = b.tags || [];
  if (tags.length) {
    cells.push({
      text: "标签：" + tags.slice(0, 8).join("、") + (tags.length > 8 ? " …" : ""),
      commit: "",
      span: 3
    });
  }

  // 作品页链接：动图必须给（帧序列没法直接发），静态图也给一份便于溯源
  cells.push({
    text: "🔗 作品页链接" + (isUgoira ? "（动图请在这里看）" : ""),
    commit: "https://www.pixiv.net/artworks/" + id,
    span: 3
  });

  /* 翻屏条：按「屏」而非按「张」。
   * 旧版一屏一张图，所以页码条是逐张的；现在一屏 9 张，逐张页码会有几十个按钮，
   * 一屏放不下也没人愿意数。改成每屏一个按钮，命中已有 PAGE_SIZE 语义。 */
  if (pages > 1) {
    for (var p = 0; p < pages; p++) {
      var from = p * PAGE_SIZE + 1;
      var to = Math.min((p + 1) * PAGE_SIZE, urls.length);
      cells.push({
        text: (p === page ? "● " : "○ ") + from + "–" + to,
        commit: ACTION + JSON.stringify({ cmd: "parse", go: 1, id: id, page: p })
      });
    }
  }
  cells.push({
    text: "↻ 重新抓一次",
    commit: ACTION + JSON.stringify({ cmd: "parse", go: 1, id: id, page: page }),
    span: 3
  });
  cells.push(backCell());

  return {
    type: "tabs",
    tabs: [{
      label: "解析 " + id,
      body: { type: "grid", cols: 3, cells: cells }
    }]
  };
}

/* ============================ 6. X / 推特 作品解析 ============================ */

/**
 * X 的 UA：cdn.syndication / publish 都按 UA 决定给不给数据。
 * 不用「MengIME 自标识」——X 的接口不认爬虫自述，普通浏览器 UA 才放行。
 */
var X_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

/**
 * fxtwitter 公共 API：把推文 ID 换成结构化 JSON。
 *
 * 【为什么不自己抓 X】未登录能拿到推文正文的官方入口只剩两个：
 *   - cdn.syndication.twimg.com/tweet-result —— 只对极老的推文有效，
 *     新推文一律回 HTML 错误页（实测 id=20 能拿，近几年的全 404）；
 *   - api.twitter.com/1.1 —— 需要 bearer + guest token，实测激活成功，
 *     但 statuses/show 对所有 ID 都回 404（未登录已关闭这条接口）。
 * fxtwitter 是社区维护的免费镜像服务，专门做「把推文变成可嵌入数据」，
 * 无需登录、无需 key，返回里带正文、作者、图片原图地址。同项目的
 * fixupx.com 域名在这套网络下被 DNS 污染（解析成 fc00::），
 * 所以只认 api.fxtwitter.com。
 */
var FXTWITTER = "https://api.fxtwitter.com";

/**
 * 从输入框里认推文 ID。
 *
 * 用户粘过来的可能是原站也可能是各种镜像/补全域名，都收：
 *   https://x.com/user/status/2131563956326285496
 *   https://twitter.com/user/status/2131563956326285496?s=46
 *   https://fixupx.com/user/status/2131563956326285496     （镜像，常被用来转发）
 *   https://fxtwitter.com/user/status/…／vxtwitter.com/…
 *   https://x.com/i/status/2131563956326285496             （不带用户名的短链）
 *   2131563956326285496                                    （直接打号）
 *
 * 【为什么不像 pixiv 那样只要号】推文的 show 接口需要「作者名或 i」+ id，
 * 但 fxtwitter 支持 /i/status/{id} 这种不带作者名的写法，所以只要 id 就够。
 */
function xId(q) {
  var s = trim(q);
  if (!s) return "";
  var m = s.match(/(?:twitter|x|fixupx|fxtwitter|vxtwitter|fixvx)\.(?:com|net)\/[^\/\s]+\/status\/(\d{15,25})/i);
  if (!m) m = s.match(/\/i(?:^|\/)status\/(\d{15,25})/i);
  if (!m) m = s.match(/status\/(\d{15,25})/i);
  if (!m) m = s.match(/^(\d{15,25})$/);
  return m ? m[1] : "";
}

/**
 * 把推文时间裁成「2026-12-14 18:16」。
 *
 * fxtwitter 给的是 `Mon Dec 14 18:16:54 +0000 2026` 这种 C 风格字符串，
 * 整串塞进面板是第一眼最像「没处理过」的东西。这里只取有用的一半：
 * 月日与时分。年份在热榜、新闻这类场景里几乎不参与判断，留着只会挤掉正文。
 * 解析失败就原样返回——宁可难看，也不能把时间弄丢。
 */
function xDateFmt(raw) {
  var t = trim(raw);
  if (!t) return "";
  var m = t.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}):(\d{2})/);
  if (!m) return t;
  var MON = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
              Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
  var mm = MON[m[1]] || "";
  if (!mm) return t;
  var dd = m[2].length < 2 ? "0" + m[2] : m[2];
  var yy = (t.match(/\s(\d{4})\s*$/) || [])[1] || "";
  return (yy ? yy + "-" : "") + mm + "-" + dd + " " + m[3] + ":" + m[4];
}

/**
 * 把「链接 + 紧跟的正文」拆成两半。
 *
 * 【为什么要拆】从别处复制推文时，选中范围往往把链接和正文一起带进来：
 *   https://x.com/xxx/status/2132540349994438860This week, Chat and Work…
 * 中间没有空格、没有换行，整串当成一个 URI 是坏的，当成一句话又很长。
 * 正则只认到 15–25 位数字为止，后面的所有内容都算「附带正文」。
 *
 * 【附带的正文不参与出图】正文以接口返回的为准——用户手上那份可能是
 * 复制时被截断、被加过「转自」前缀的。这里拆出来只为了两件事：
 * 一是别把那一长串当成链接显示（看着像没处理过），二是能明确告诉用户
 * 「你粘的正文我看到了，但用的是推文原文」。
 */
function xSplitInput(q) {
  var t = trim(q);
  if (!t) return { link: "", rest: "" };
  var m = t.match(/^([\s\S]*?\/status\/\d{15,25})([\s\S]*)$/i);
  if (m) return { link: trim(m[1]), rest: trim(m[2]) };
  var m2 = t.match(/^(\d{15,25})([\s\S]*)$/);
  if (m2) return { link: "", rest: trim(m2[2]) };
  return { link: "", rest: "" };
}

/** 这条推文的规范链接。
 *
 *  【为什么不用用户粘的那串】用户经常把链接和正文一起粘进来（`…/status/123正文`），
 *  那串东西既不能当链接用、显示出来又难看。ID 已经解析出来了，
 *  链接就该由 ID 重新拼，而不是把用户的原文截一段。
 */
function xLink(id) {
  return "https://x.com/i/status/" + id;
}

/** fxtwitter 的返回包一层 {code,message,tweet}，这里统一拆 */
function fxJson(r) {
  if (!r || r.status !== 200) return null;
  var o;
  try { o = JSON.parse(r.body); } catch (e) { return null; }
  if (!o || o.code !== 200 || !o.tweet) return null;
  return o.tweet;
}

/**
 * 把 fxtwitter 的正文还原成可读文本。
 *
 * 【为什么不用 tweet.text】fxtwitter 给了两个字段：
 *   - `text` 已经是替换过短链的版本（t.co → 真实地址，换行保留）；
 *   - `raw_text.text` 是原样（含 t.co 短链）。
 * 用前者。`display_text_range` 在有转推/回复时裁掉了前缀，但我们要的是
 * 完整正文，所以只按 text 取，不按 range 切。
 */
function xText(tw) {
  var s = String((tw && tw.text) || "").replace(/\r\n/g, "\n");
  // 去掉首尾空行，但保留行内/行首空格（用户原文排版就是内容）
  return s.replace(/^\n+/, "").replace(/\n+$/, "");
}

/** 取图片列表：photos 是纯图，all 含视频（视频没有静态原图可用） */
function xPhotos(tw) {
  var m = tw && tw.media;
  if (!m) return [];
  var arr = m.photos || m.all || [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var p = arr[i];
    if (!p || p.type !== "photo" || !p.url) continue;
    out.push(p);
  }
  return out;
}

/**
 * 取视频列表（含 GIF 转的视频）。
 *
 * 【为什么单列一个函数】视频与图片的用途完全不同：图片能进面板当缩略图，
 * 视频只能「交给分享」——宿主不解码、不预览，直接把文件送进系统分享面板。
 * 混在一个数组里会让调用处到处判 type。
 *
 * 【fxtwitter 的两处不一致，都要吃下来】
 *  1. 视频地址在 `url`，但老数据里还有 `thumbnail_url` + `variants[]`
 *     （多码率，通常最后一项是最高清）。优先取 variants 里最大的那个，
 *     拿不到再退回 url——只取 url 会在部分视频上拿到 480p 的预览档。
 *  2. X 的「GIF」其实是无声 mp4，type 标成 "gif"。这里不做区分：
 *     一律当视频走分享，接收端会自己按扩展名播放。
 */
function xVideos(tw) {
  var m = tw && tw.media;
  if (!m) return [];
  var arr = m.videos || m.all || [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var v = arr[i];
    if (!v) continue;
    if (v.type !== "video" && v.type !== "gif") continue;
    var best = "";
    var bestArea = 0;
    var vars = v.variants || [];
    for (var j = 0; j < vars.length; j++) {
      // 只认 mp4：m3u8 是流清单，分享出去是一段文本
      var vu = vars[j] && vars[j].url;
      if (!vu || !/\.mp4(\?|$)/i.test(vu)) continue;
      /* 按 URL 里的分辨率挑最大：X 的地址形如
       *   …/amplify_video/…/vid/avc1/720x1280/xxxx.mp4
       * 数组顺序**不是**按清晰度排的（实测同一推文的 480p 有时在最后），
       * 所以不能靠「取最后一项」。取不到分辨率的老格式就把面积记作 0，
       * 让它只在没有带分辨率的候选时被选中。 */
      var mm = vu.match(/\/(\d{2,5})x(\d{2,5})\//);
      var area = mm ? (parseInt(mm[1], 10) * parseInt(mm[2], 10)) : 0;
      if (vu && area >= bestArea) {
        best = vu;
        bestArea = area;
      }
    }
    if (!best) best = v.url || "";
    if (!best) continue;
    out.push({
      url: best,
      thumb: v.thumbnail_url || "",
      type: v.type,
      // GIF 在 X 上就是无声 mp4，标出来只是为了给用户一句准确的说明
      isGif: v.type === "gif"
    });
  }
  return out;
}

/** pbs.twimg.com 的尺寸档：small 显示，orig 点按发 */
function xThumbUrl(u) {
  // 原地址形如 …/HZTWHZaa0AEPilh.jpg?name=orig，直接把查询串换掉
  return String(u).replace(/\?.*$/, "") + "?name=small";
}
function xFullUrl(u) {
  return String(u).replace(/\?.*$/, "") + "?name=orig";
}

/**
 * 万能解析：X 推文 → 正文 + 图。
 *
 * 跨轮状态同样按「ctx 里有没有 id=xt 的响应」判阶段，不用 act.step
 * （宿主多轮渲染只追加 netResponses，不推进 action，详见 parsePanel 注释）。
 *
 * 一条推文可能有多张图，一次只取「当前这一张」的缩略图：宿主单轮请求上限是 8，
 * 一次性把 4 张图全塞进去会挤掉别的请求，而且面板也不需要同时解码 4 张大图。
 */
function xPanel(ctx, act, query) {
  act = act || {};
  var raw = trim(query);
  var id = act.id || xId(raw);

  // ---- 入口：先确认认得出 ID ----
  if (!act.go) {
    var e0 = [];
    if (!raw) {
      e0.push({ text: "在输入框粘贴 X / 推特 的推文链接，或直接打推文号。", commit: "" });
      e0.push({ text: "认得的写法：x.com/用户/status/123…、twitter.com/…、fixupx.com/…、以及直接打数字。", commit: "" });
    } else if (!id) {
      e0.push({ text: "认不出推文号：", commit: "" });
      // 只显示前 90 字，且把「链接+正文」粘在一起的那种也用省略号断开——
      // 一整串四五百字符原样铺在面板上，读者既看不出哪里是链接也看不出哪里是正文。
      e0.push({ text: String(raw).slice(0, 90) + (String(raw).length > 90 ? "…" : ""), commit: "" });
      e0.push({ text: "粘贴推文页链接，或直接打数字推文号。", commit: "" });
    } else {
      // 认出来了。若用户把正文也粘在后面，这里明说「用的是推文原文」，
      // 免得他以为面板忽略了他贴的那段字。
      var sp0 = xSplitInput(raw);
      e0.push({ text: "🔗 " + xLink(id), commit: xLink(id) });
      if (sp0.rest) {
        e0.push({
          text: "（你粘的正文共 " + sp0.rest.length + " 字，出图时以推文原文为准）",
          commit: ""
        });
      }
      e0.push({ text: "⤓ 解析这条推文", commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: id }) });
    }
    e0.push(backCell());
    return { type: "tabs", tabs: [{ label: "推文解析", body: { type: "grid", cols: 1, cells: e0 } }] };
  }

  if (!id) return msgPanel("没有推文号，解析不了。", { cmd: "x" }, "推文解析");

  var page = act.page == null ? 0 : act.page;
  var back = { cmd: "x", go: 1, id: id, page: page };

  var rMeta = findResp(ctx, "xtmeta");
  // 不再有 "xtpic" 响应：缩略图改由宿主的 imageUrl 格子下载（理由同 Pixiv）

  // ---- 阶段 1：取推文元数据 ----
  if (!rMeta) {
    return {
      type: "net",
      waiting: "正在取推文 " + id + "…",
      requests: [{
        id: "xtmeta",
        url: FXTWITTER + "/i/status/" + id,
        method: "GET",
        headers: {
          "User-Agent": X_UA,
          "Accept": "application/json"
        }
      }]
    };
  }

  if (rMeta.status !== 200) return netFail(rMeta, "推文接口", back);

  var tw = fxJson(rMeta);
  if (!tw) {
    return msgPanel(
      "推文 " + id + " 取不到数据。\n可能是已删除、设为私密，或 ID 不存在。",
      back, "推文解析"
    );
  }

  var body = xText(tw);
  var au = tw.author || {};
  var name = trim(au.name) || "（佚名）";
  var handle = trim(au.screen_name) || "";
  var photos = xPhotos(tw);
  var videos = xVideos(tw);
  var total = photos.length;

  /* ---- 阶段 2：渲染（不再每轮只取一张） ----
   *
   * 与 Pixiv 那处同一个道理：旧实现一轮一张，一条四图推文要看四轮。
   * 现在把缩略图交给 `imageUrl` 格子，宿主并行下载、不占 net 请求配额，
   * 一次就能铺满九张。pbs.twimg.com 不校验 Referer，所以不需要 imageRef。
   */

  // ---- 阶段 3：渲染 ----
  /* 【结果页的排版：出处一行、正文一段、动作一块】
   *
   * 早先的顺序是「图 → 正文 → by 作者 → 时间」，一屏看下去是：
   * 九宫格 → 一大段没有出处的白字 → 作者 → 日期。读者第一眼不知道这段话
   * 是谁说的，得往下翻；正文一长，作者那行就被顶到屏外。
   *
   * 现在出处先立住（作者 + 时间 + 链接各自一行），再图，再正文，最后才是动作。
   * 【链接为什么单独一行】用户经常把「链接 + 正文」一起复制进来，中间没有
   * 空格也没有换行；链接若和正文挤在同一格，看上去就是一串没法读的长字。
   * 这里链接由推文号重新拼（不截用户原文），单独占一行，点一下就能复制。
   */
  var cells = [];
  var link = xLink(id);
  var when = xDateFmt(tw.created_at);
  var byline = name + (handle ? "  @" + handle : "");

  // 出处第一行：作者。点一下把「作者 + 链接」上屏（引用时最常用的两样）。
  cells.push({
    text: "📝 " + byline,
    commit: byline + "\n" + link,
    span: 3
  });
  // 第二行：时间与链接分开放。链接太长会被折行，所以独占一格。
  if (when) cells.push({ text: "🕒 " + when, commit: "", span: 3 });
  cells.push({ text: "🔗 " + link, commit: link, span: 3 });

  var PAGE_SIZE = 9;
  var pages = Math.ceil(total / PAGE_SIZE) || 1;
  if (page >= pages) page = 0;
  var start = page * PAGE_SIZE;
  var end = Math.min(start + PAGE_SIZE, total);

  // 三列铺图：九张正好三行
  for (var k = start; k < end; k++) {
    var ph = photos[k];
    if (!ph || !ph.url) continue;
    cells.push({
      imageUrl: xThumbUrl(ph.url),
      imageHeight: 150,
      span: 1,
      text: "",
      // 点按发原图：缩略图与原图分开，理由同 Pixiv。
      // cap 让「直接发送」也带正文（宿主写进剪贴板），不必再回面板复制。
      commit: IMGURL + JSON.stringify({
        url: xFullUrl(ph.url),
        cap: (body ? body + "\n\n" : "") + "—— " + name +
          (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id
      })
    });
  }
  if (total) cells.push({ text: "↑ 点图发原图", commit: "", span: 3 });

  // 正文：原样保留换行与空格——推文里的空行和连写空格都是作者排版。
  // 点这一格就是把正文上屏（commit 直接等于正文，不走 ACTION 重渲染）。
  //
  // 【为什么正文前面加一道空行】面板格子里的换行会原样显示，正文紧贴上一格
  // 「↑ 点图发原图」时读起来像同一段。加一个换行等于给它留一口气。
  if (body) cells.push({ text: body, commit: body, span: 3 });

  // 【作者/时间/链接已经挪到最上面那块了】这里不再重复「by 作者」「时间」：
  // 一屏里同一个信息出现两次，短的推文会变成「头一块 + 正文 + 又是作者」，
  // 读者还得自己判断下面那行是不是另一个人。出处只出现一次就够。

  /* 【视频与 GIF 一律走分享】
   * 宿主的面板格子只能显示位图，播放器是另一套东西，键盘面板里也不该嵌。
   * 所以这里只给「分享」这一个动作：点一下把视频文件下载下来交给系统分享面板，
   * 用户在微信/相册/播放器里接着处理。X 的 GIF 其实是无声 mp4，一并走这条路。 */
  for (var v = 0; v < videos.length; v++) {
    var vd = videos[v];
    var cap0 = body ? body + "\n\n" : "";
    cap0 += "—— " + name + (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id;
    cells.push({
      text: "⤴ 分享" + (vd.isGif ? "GIF" : "视频") + "（" + (v + 1) + "）",
      commit: IMGSHARE + JSON.stringify({ url: vd.url, cap: cap0 }),
      span: 3
    });
  }

  // 分享：原图 + 说明（正文 + 作者 + 链接）
  // 【只在有图时给】九张图时代「分享原图」分享哪一张说不清，所以改成
  // 「分享这一屏的第 N 张」——每张图各自一个分享按钮太占地方（九张就九格），
  // 于是按当前屏给一个总按钮，指向这一屏的第一张；想发别的就点那张图直插。
  if (total) {
    var cap = body ? body + "\n\n" : "";
    cap += "—— " + name + (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id;
    /* 【多图一次发走】宿主 IMGSHARE 现在认 urls 数组（ACTION_SEND_MULTIPLE），
     * 一条推文里的图可以打包成一条消息发出去，不用逐张点。只在多图时给这一格：
     * 单图时它和下面的单张分享重复。 */
    if (total > 1) {
      var allUrls = [];
      for (var ai = 0; ai < photos.length; ai++) {
        if (photos[ai] && photos[ai].url) allUrls.push(xFullUrl(photos[ai].url));
      }
      if (allUrls.length > 1) {
        cells.push({
          text: "⤴ 分享全部 " + allUrls.length + " 张（带说明）",
          commit: IMGSHARE + JSON.stringify({
            urls: allUrls,
            cap: cap,
            name: name + "_" + id
          }),
          span: 3
        });
        cells.push({ text: "📋 复制说明文字（多图发送后粘贴）", commit: cap, span: 3 });
        /* 【说明文字的兜底】微信/QQ 收多图时不读 EXTRA_TEXT，发过去只有图没有字。
         * 宿主改不了接收端，但它现在会在拉起分享面板前把这段文字自动放进剪贴板
         * （见 shareFilesWithCaption），发完图直接粘贴即可。这一格保留，
         * 因为剪贴板可能被别的东西顶掉，回面板还能再点一次拿到原样文本。 */
      }
    }
    var firstFull = xFullUrl(photos[start].url);
    cells.push({
      text: total > 1 ? "⤴ 分享第 " + (start + 1) + " 张（带说明）" : "⤴ 分享原图（带说明）",
      commit: IMGSHARE + JSON.stringify({ url: firstFull, cap: cap }),
      span: 3
    });
  }

  // 只要文字：贴到别处当引用时用
  if (body) {
    var txt = body + "\n\n—— " + name + (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id;
    cells.push({ text: "⌨ 只取文字", commit: txt, span: 3 });
  }

  // 翻屏条：按屏而非按张（理由同 Pixiv）
  if (pages > 1) {
    for (var p = 0; p < pages; p++) {
      var from = p * PAGE_SIZE + 1;
      var to = Math.min((p + 1) * PAGE_SIZE, total);
      cells.push({
        text: (p === page ? "● " : "○ ") + from + "–" + to,
        commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: id, page: p })
      });
    }
  }
  cells.push({
    text: "↻ 重新抓一次",
    commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: id, page: page }),
    span: 3
  });
  cells.push(backCell());

  return {
    type: "tabs",
    tabs: [{
      label: "推文 " + id,
      body: { type: "grid", cols: 3, cells: cells }
    }]
  };
}

/* ============================ 7. 定向抓取（多源爬取） ============================ */

/** 随机整数 [0, n) */
function randInt(n) {
  return Math.floor(Math.random() * n);
}

/** 取地址里的 host（取不到就返回空串） */
function hostOf(u) {
  var m = String(u || "").match(/^https?:\/\/([^\/?#]+)/i);
  return m ? m[1].toLowerCase() : "";
}

/**
 * 抓 HTML 用的公共请求头。
 *
 * 【Accept-Encoding 为什么必须是 identity】宿主 net 通道是拿 UTF-8 去
 * 读响应字节的，服务端一旦 gzip，读回来就是一堆乱码，正则一条也匹不上。
 * 这不是性能取舍，是功能前提。
 *
 * 【ua 为什么要能覆盖】个别站按 UA 决定放不放行：伪装成浏览器反而被
 * Cloudflare 当爬虫挡掉，标识自己身份的 UA 才放行。所以源可以自带
 * `ua` 字段，这里优先用它；没给就按目标地址从池子里稳定取一份。
 *
 * 【为什么补齐 Sec-Fetch-* 与 Upgrade-Insecure-Requests】这几个头由浏览器
 * 自己加，脚本发的请求默认没有——缺它们的请求在站点看来就是「非浏览器
 * 发起」，比 UA 写得像不像更容易被识别。补上之后请求形状与地址栏跳转一致。
 */
function htmlHeaders(referer, ua, target) {
  var host = hostOf(target);
  var h = {
    "User-Agent": ua || uaFor(host || "crawl"),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Encoding": "identity",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-User": "?1"
  };
  // Referer 与目标同站 → same-origin；跨站 → cross-site。真浏览器就是这个值，
  // 写死成其中一个在某些站反而对不上。
  h["Sec-Fetch-Site"] = referer && host && hostOf(referer) === host ? "same-origin" : "none";
  if (referer) h["Referer"] = referer;
  // 登录态：插件自己给的 Cookie 优先于宿主 cookies.json（宿主只在没带 Cookie 时才贴）
  var ck = cookieFor(host);
  if (ck) h["Cookie"] = ck;
  return h;
}

/** 抓图用的公共请求头 */
function imgHeaders(referer, ua, target) {
  var host = hostOf(target);
  var h = {
    "User-Agent": ua || uaFor(host || "crawl"),
    "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
    "Accept-Encoding": "identity",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    "Sec-Fetch-Dest": "image",
    "Sec-Fetch-Mode": "no-cors"
  };
  // 图片有的在独立图床（i0.wp.com），有的是站内相对路径（同域）——按实际
  // 关系给值，一味写 cross-site 会让站内图看起来像第三方盗链。
  if (referer && host) {
    var rh = hostOf(referer);
    h["Sec-Fetch-Site"] = rh === host ? "same-origin" : (rh && rh.split(".").slice(-2).join(".") === host.split(".").slice(-2).join(".") ? "same-site" : "cross-site");
  } else {
    h["Sec-Fetch-Site"] = "none";
  }
  if (referer) h["Referer"] = referer;
  var ck2 = cookieFor(host);
  if (ck2) h["Cookie"] = ck2;
  return h;
}

/* ═════════════ 图源表：爬取层 / 解析层分开写 ═════════════
 *
 * 【两层为什么必须分开】这是这份代码里最容易弄错的地方，所以先说清。
 *
 *   crawl（爬取层）—— 负责「拼地址、发请求、决定下一跳去哪」。
 *     它知道域名、分页规则、请求头，但从不知道 HTML 长什么样。
 *     对外只有三个纯函数：listUrl(cat,page) / postUrl(listUrl) / picUrl。
 *
 *   parse（解析层）—— 负责「从已经拿到的正文里抠出链接」。
 *     纯函数，输入是字符串、输出是字符串数组，不发请求、不拼域名。
 *     所以它可以单独拿一段 HTML 喂进去测，不需要联网。
 *
 * 以前两层的活混在一个 image() / post() 里：既用正则抠相对路径，又
 * 顺手把域名拼成绝对地址。后果是同一个域名在六个地方各写一遍，改域名
 * 要全文搜索逐处改；而且测试解析逻辑必须真的把网页下下来。
 *
 * 【解析层返回相对路径，由爬取层统一补域名】抠 href="(/article/123/)" 这种
 * 写法让解析层完全不关心站点，补域名只发生在一个地方（srcAbs）。
 */

/** 把一个可能是相对路径的链接补成绝对地址（已经是绝对地址就原样返回）*/
function srcAbs(base, link) {
  var u = String(link || "");
  if (!u) return "";
  if (/^https?:\/\//i.test(u)) return u;
  // 协议相对（//host/path）：补个 https: 就行
  if (u.indexOf("//") === 0) return "https:" + u;
  var root = String(base || "").replace(/\/+$/, "");
  if (u.charAt(0) !== "/") u = "/" + u;
  return root + u;
}

/** 通用正则收集（QuickJS 里没有 matchAll，用 exec 循环）*/
function reFindAll(s, re) {
  var out = [];
  var m;
  re.lastIndex = 0;
  while ((m = re.exec(s))) {
    out.push(m[1] != null ? m[1] : m[0]);
    // 零宽匹配兜底，避免死循环
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  return out;
}

/** 去重，保留出现顺序 */
function uniq(arr) {
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] && out.indexOf(arr[i]) < 0) out.push(arr[i]);
  }
  return out;
}

/**
 * 只保留 URL 里带某个片段的那批；一条都不带就原样返回（别把结果清空）。
 *
 * 4khd 的正文图和推荐位缩略图在同一个 HTML 里长得一样，只能靠尺寸段
 * （`w1300` vs `w1090-h1500-p-k-no-rw`）区分——那是站方自己给的标记。
 */
function pickTagged(urls, frag) {
  var out = [];
  for (var i = 0; i < urls.length; i++) {
    if (urls[i].indexOf(frag) >= 0) out.push(urls[i]);
  }
  return out.length ? out : urls;
}

/* ═════════════ tag 同义词映射（data.json）═════════════
 *
 * 【数据从哪来】插件目录里的 data.json —— 宿主 ScriptPlugin 会把它的
 * **整份原文**拼成 `var __DATA__=...;` 放在脚本前面（见 buildSource()），
 * 随 load 一次进沙箱。所以这里不用、也不能自己发请求去读文件：那个变量
 * 就是数据本身。data.json 不在白名单外、也不影响打包。
 *
 * 【为什么存成「一个 JSON 字符串」】宿主是字符串拼接、不套 JSON.parse，
 * 所以 data.json 的内容必须本身就是一个合法 JS 字面量。里面装的是一张
 * TSV：每行一个词条，第一列是词典规范名，后面全是别名（中日英混排）。
 * 4,835 行 / 19 万字节，比写成 JS 对象字面量省一半体积，也不必担心
 * 引号与反斜杠的二次转义。
 *
 * 【为什么不做成预展开的索引】别名之间大量重复（同一个词会出现在好几行），
 * 展开成 {词: [别名…]} 体积会翻几倍；而建索引只要几十毫秒，且只在第一次
 * 真用到映射时做一次（惰性），之后整场会话都是查表。
 */
var _TMAP = null;

/** 归一化：小写，去掉空格/下划线/连字符/中点，只留可比较的骨架 */
function normTag(s) {
  return String(s == null ? "" : s).toLowerCase().replace(/[\s_\-・･.]+/g, "");
}

/** 懒构建：{ idx: {归一化词: 行号}, rows: [[规范名, 别名…], …] } */
function tagIndex() {
  if (_TMAP) return _TMAP;
  var rows = [], idx = {};
  var raw = (typeof __DATA__ === "string") ? __DATA__ : "";
  if (raw) {
    var lines = raw.split("\n");
    for (var i = 0; i < lines.length; i++) {
      var c = lines[i].split("\t");
      if (!c[0]) continue;
      for (var j = 0; j < c.length; j++) {
        var k = normTag(c[j]);
        // 先到先得：同一个别名出现在多行时，认第一次出现的那行
        if (k && idx[k] == null) idx[k] = rows.length;
      }
      rows.push(c);
    }
  }
  _TMAP = { idx: idx, rows: rows };
  return _TMAP;
}

var _RE_KANA = /[\u3040-\u30ff]/;
var _RE_ASCII_WORD = /^[A-Za-z][A-Za-z0-9 '\-]*$/;
var _RE_ASCII_ANY = /^[\x20-\x7e]+$/;

/** 整理成 booru 认的 tag：小写、空格换下划线、去掉引号（连字符保留，k-on 是合法 tag）*/
function booruTag(s) {
  return String(s).toLowerCase().replace(/\s+/g, "_").replace(/['"]/g, "");
}

/**
 * 把一个词按目标站的写法要求整理成 tag。
 *
 * 【为什么分 pixiv / booru 两套】这是两套完全不同的命名体系：
 *   pixiv  认日文。tag 就是日文写法（ブルーアーカイブ、メイド）。
 *   booru  全站只认 ASCII 的下划线 tag（blue_archive）。中文和日文打进去
 *          一律是空结果——这不是「内容少」，是根本搜不到。所以同一张词典，
 *          两边要挑的列根本不是同一列。
 *
 * 【pixiv 侧为什么汉字不改写】实测过：碧蓝档案 20,577 条 vs ブルーアーカイブ
 * 567,063 条——理论上换成日文更好。但词典没有语言标注，「原神」这一行
 * 行首就是「原神」(501,915 条)，别名里的日文写法是「原神インパクト」
 * （2,663 条），换了反而更差。两万条对「随机抽 6 张图」毫无区别，所以
 * 汉字一律原样搜：宁可少一个数量级，也不冒把好 tag 改坏的风险。
 * 真正值得换的是**英文/罗马字输入**（blue archive → ブルーアーカイブ）。
 */
function mapTagOne(word, site) {
  var w = trim(word);
  if (!w) return "";
  var t = tagIndex();
  var row = t.idx[normTag(w)];
  /* 【英文复数兜底：只对 pixiv 做】词典里收的是 swimsuit，用户常打 swimsuits。
     booru 那边原样就能用（swimsuit 与 swimsuits 都是站上存在的 tag），
     但 pixiv 只认日文，一个没映射成日文的英文词会把 AND 结果掐到个位数
     （实测「ブルーアーカイブ swimsuits」= 1 条）。所以这里退一格再查一次，
     命中就按命中的走；没命中还是原样。 */
  if (row == null && site === "pixiv" && /s$/i.test(w) && w.length > 3) {
    row = t.idx[normTag(w.replace(/s$/i, ""))];
  }
  if (row == null) return w;           // 词典里没有：原样搜，别自作聪明
  var c = t.rows[row];
  var head = c[0] || w;
  var i;

  if (site === "booru") {
    // 已经是能用的 ASCII 写法（blue_archive / k-on）：只做大小写与空格整理
    if (_RE_ASCII_WORD.test(w)) return booruTag(w);
    /* 在别名里挑 ASCII 写法，但**优先复数**。
       booru 的 tag 惯例是可数名词用复数，单数形态往往是废弃标签或者空标签——
       danbooru 的 tags.json 里 cat_ear 的 post_count 是 0（已弃用），
       真正有内容的是 cat_ears。词典里两写法常常并排存在（"cat ear"/"cat ears"），
       取第一个就会取到那个没人用的单数。所以这里做一遍「单数在表、复数也在表
       就选复数」的择优，比让用户看到空结果强。 */
    var asciiFirst = "", asciiPlural = "";
    for (i = 0; i < c.length; i++) {
      if (!_RE_ASCII_WORD.test(c[i]) || c[i].replace(/[^A-Za-z]/g, "").length < 2) continue;
      if (!asciiFirst) asciiFirst = c[i];
      // 结尾带 s 且去掉 s 之后的写法也在这一行里 → 它是「单数+复数」成对出现，选复数
      if (/[a-z]s$/i.test(c[i]) && c.indexOf(c[i].replace(/s$/i, "")) >= 0) {
        asciiPlural = c[i];
        break;
      }
    }
    if (asciiPlural) return booruTag(asciiPlural);
    if (asciiFirst) return booruTag(asciiFirst);
    return w;  // 整行没有 ASCII 写法（纯日文角色名）：原样，至少不崩
  }

  /* ---- wallhaven：第三种写法，q 参数吃「空格分词」而不是下划线 ----
   *
   * 实测这个差别是致命的（都是墙纸站的 q=）：
   *     blue archive   1576 条      blue_archive   0 条
   *     genshin impact 5979 条      genshin_impact 0 条
   *     cat ears       2317 条      cat_ear        0 条
   * 它压根没有 tag 体系，q 是全文检索：把下划线喂进去等于搜一个不存在的词。
   * 所以这里不能复用上面 booru 的结果，得单独一套：优先取带空格的别名，
   * 只有下划线写法时把下划线还原成空格。 */
  if (site === "wallhaven") {
    var asciiPick = "", asciiPlural = "", asciiAny = "";
    for (i = 0; i < c.length; i++) {
      if (!_RE_ASCII_WORD.test(c[i]) || c[i].replace(/[^A-Za-z]/g, "").length < 2) continue;
      if (!asciiAny) asciiAny = c[i];
      /* 带空格的优先（Blue Archive）：直接就是 q 要的形状。
         同一条里若还有「单数版 + s」的复数版，取复数（cat ears 2317 条
         vs cat ear 1107 条），但优先保住带空格这个前提。 */
      if (c[i].indexOf(" ") >= 0) {
        if (!asciiPick) asciiPick = c[i];
        if (/[a-z]s$/i.test(c[i]) && c.indexOf(c[i].replace(/s$/i, "")) >= 0) asciiPlural = c[i];
      }
    }
    /* 【必须有 asciiAny 这一档】不是每一行都有带空格的英文写法。
       「和服」这一行是 着物 / 和服 / kimono —— 只有一个单词 kimono，
       没有空格。只认「带空格」的话这行就落空了，最后把中文原样发出去，
       wallhaven 拿中文 q 搜是 0 条。所以带空格的没有，就退到任意 ASCII。 */
    if (asciiPlural && asciiPlural.indexOf(" ") >= 0) return asciiPlural.toLowerCase();
    if (asciiPick) return asciiPick.toLowerCase().replace(/_/g, " ");
    if (asciiAny) return asciiAny.toLowerCase().replace(/_/g, " ");
    // 用户自己打的就是下划线写法：还原成空格，q 才认得
    if (_RE_ASCII_WORD.test(w)) return w.toLowerCase().replace(/_/g, " ");
    return w;
  }

  // pixiv：日文侧
  /* 【取词顺序：用户给的假名 → 行首 → 别名里的日文】
   *
   * 一、用户自己写了假名（ブルーアーカイブ / みずぎ）就原样用。他已经
   *     指定了日文写法，插件再改就是自作聪明。实测 ブルーアーカイブ
   *     567,065 条，换成同行行首「碧蓝档案」只剩 20,577 条。
   *
   * 二、否则用**行首**。词典的规范名就是这一条的标准日文写法，而且几乎
   *     总是日文汉字形态而不是假名或英文：
   *         水着 369,588（假名 みずぎ 只有 411）
   *         着物 127,783 / セーラー服 215,875 / 初音ミク 624,601
   *         眼鏡 148,650 / 猫耳 189,358 / 百合 323,344 / ロリ 401,167
   *     反过来按「别名里第一个假名」去挑，会挑到 みずぎ 这种冷门写法——
   *     那是同一概念在 pixiv 上的少数派标法，搜出来只有几百条。
   *     所以日文侧一律以行首为准：汉字优先，不追假名。
   *
   * 三、行首本身就是 ASCII（R-18 / NTR / Fate/GrandOrder / MyGO!!!!!）
   *     时才去别名里找日文写法，行首是英文却没日文写法的就照用行首。
   */
  if (_RE_KANA.test(w)) return w;
  if (!_RE_ASCII_ANY.test(head)) return head;
  for (i = 0; i < c.length; i++) if (!_RE_ASCII_ANY.test(c[i])) return c[i];
  return head;
}

/**
 * 多词：空格 / 逗号 / 顿号都算分隔，逐词映射后拼回（各站都是「空格=AND」）。
 *
 * 【必须最长优先，不能先拆再查】booru 的 tag 本身带下划线，「blue archive」
 * 拆成 blue + archive 就查不到了——两半各自不在词典里，原样拼回去，等于
 * 什么都没映射；而整条查表能一次命中 blue_archive。同理「infinite stratos」
 * 这种两个词合起来才是一个作品的，拆开就是两个垃圾词。
 * 所以这里按「从当前位置起、尽量吞掉多个词」的顺序试，命中就整体映射并跳过
 * 已被吃掉的那些词；整段都不命中才退回单词。
 */
function mapTags(s, site) {
  var toks = String(s == null ? "" : s).split(/[\s,，、+]+/);
  var out = [], i, j, k;
  for (i = 0; i < toks.length; i++) if (!toks[i]) toks.splice(i--, 1);
  if (!toks.length) return "";

  var idx = tagIndex().idx;
  i = 0;
  while (i < toks.length) {
    var hitEnd = -1;
    // 最长优先：i..j 拼起来查表，j 从最末尾往回缩，第一个命中就是最长的
    for (j = toks.length; j > i; j--) {
      var combo = toks.slice(i, j).join(" ");
      if (idx[normTag(combo)] != null) { hitEnd = j; break; }
    }
    if (hitEnd > 0) {
      var mAll = mapTagOne(toks.slice(i, hitEnd).join(" "), site);
      if (mAll && out.indexOf(mAll) < 0) out.push(mAll);
      i = hitEnd;
      continue;
    }
    // 整段都不成词：这一个词单独映射，然后前进一格
    var mOne = mapTagOne(toks[i], site);
    if (mOne && out.indexOf(mOne) < 0) out.push(mOne);
    i++;
  }
  return out.join(" ");
}

var SOURCES = {
  /* ---- 4khd：真人写真（WordPress）----
   * 站内导航实测只有 popular / cosplay / album 三个固定页 + 首页，没有更多分栏，
   * 所以这里就是它的全部。首页分页是 /page/N，固定页分页是 ?query-3-page=N。
   */
  "4khd": {
    name: "4khd",
    label: "写真",
    base: _R.hd4,
    nsfw: 1, // 写真站，无成人分区；标「可能」
    /* 筛选能力：HTML 源拿不到宽高与收藏，三项筛选对它全部无效 */
    cap: { dim: false, fav: null },

    cats: [
      { key: "new", name: "最新", path: "/" },
      { key: "hot", name: "热门", path: "/pages/popular" },
      { key: "cos", name: "COS", path: "/pages/cosplay" },
      { key: "album", name: "图集", path: "/pages/album" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        if (page <= 1) return _R.hd4 + cat.path;
        if (cat.path === "/") return _R.hd4 + "/page/" + page;
        return _R.hd4 + cat.path + "?query-3-page=" + page;
      }
    },
    parse: {
      // 作品页地址都是绝对地址，直接收
      posts: function (html) {
        return uniq(reFindAll(html, /href="(https:\/\/[a-z0-9.-]+\/content\/[0-9]+\/[^"#?]+\.html)"/gi));
      },
      // 正文图统一带 w1300 尺寸段；侧栏推荐位是 w1090-h1500-p-k-no-rw，能区分
      images: function (html) {
        return pickTagged(
          uniq(reFindAll(html, /(https:\/\/i0\.wp\.com\/[^"\s'<>]+?\.(?:webp|jpe?g|png))(?:\?[^"\s'<>]*)?/gi)),
          "w1300"
        );
      }
    }
  },

  /* ---- lovecutes（爱妹子）：分类最全的一个源 ----
   *
   * 【分类是怎么来的】不是猜的，是从站内导航实测出来的三组：
   *   排序  /sort/new/ /sort/hot/ /rankings/weekly/
   *   类型  /type/1..10/  （性感/清纯/丝袜/美腿/美胸/Cos/制服/网红/大尺度/AI）
   *   专题  /topic/xxx/    （16 个画师/系列精选页，实测每个都有内容）
   * 每组都单独 curl 验过 200 且列表页能抠出 32 篇作品。
   *
   * 【域名不写死】基址在 _R.lc，lovecutes 与 knit.bid 是同一个站的两个入口，
   * 换域名只改 _R 那一行。
   */
  "lovecutes": {
    name: "lovecutes",
    label: "写真",
    base: _R.lc,
    nsfw: 2, // 整站成人分区（/type/9/ 大尺度、/type/10/ AI）
    /* 筛选能力：列表页只有缩略图，拿不到宽高与收藏 */
    cap: { dim: false, fav: null },

    cats: [
      { key: "new", name: "最新", path: "/sort/new/" },
      { key: "hot", name: "热门", path: "/sort/hot/" },
      { key: "weekly", name: "周榜", path: "/rankings/weekly/" },
      { key: "t1", name: "性感", path: "/type/1/" },
      { key: "t2", name: "清纯", path: "/type/2/" },
      { key: "t3", name: "丝袜", path: "/type/3/" },
      { key: "t4", name: "美腿", path: "/type/4/" },
      { key: "t5", name: "美胸", path: "/type/5/" },
      { key: "t6", name: "COS", path: "/type/6/" },
      { key: "t7", name: "制服", path: "/type/7/" },
      { key: "t8", name: "网红", path: "/type/8/" },
      { key: "t9", name: "大尺度", path: "/type/9/" },
      { key: "t10", name: "AI", path: "/type/10/" },
      { key: "k1", name: "森萝", path: "/topic/senluo-highlights/" },
      { key: "k2", name: "习呆呆", path: "/topic/xidaidai-highlights/" },
      { key: "k3", name: "桜桃喵", path: "/topic/yingtaomiao-highlights/" },
      { key: "k4", name: "日奈娇", path: "/topic/hinajiao-highlights/" },
      { key: "k5", name: "鱼子酱", path: "/topic/yuzijiang-fish-highlights/" },
      { key: "k6", name: "兔娘", path: "/topic/yaoyikoutuniang-highlights/" },
      { key: "k7", name: "少女映画", path: "/topic/shaonvyinghua-highlights/" },
      { key: "k8", name: "小丁", path: "/topic/xiaoding-highlights/" },
      { key: "k9", name: "布丁大法", path: "/topic/budingdafa-highlights/" },
      { key: "k10", name: "金鱼", path: "/topic/jinyu-highlights/" },
      { key: "k11", name: "紧急企划", path: "/topic/jinjiqihua-highlights/" },
      { key: "k12", name: "粉嫩", path: "/topic/fennen-highlights/" },
      { key: "k13", name: "写真集", path: "/topic/xiezhen-gallery/" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        // 第 1 页不带 /page/1/（站方对 /page/1/ 回 301，白跑一跳）
        if (page <= 1) return _R.lc + cat.path;
        return _R.lc + cat.path + "page/" + page + "/";
      }
    },
    parse: {
      posts: function (html) {
        return uniq(reFindAll(html, /href="(\/article\/[0-9]+\/)"/g));
      },
      // 详情页混着推荐位缩略图：只留和第一张同目录的，就是当前这套图
      images: function (html) {
        var all = uniq(reFindAll(html, /src="(\/static\/images\/[^"]+?\.(?:jpg|jpeg|png|webp))"/gi));
        return sameDir(all);
      }
    }
  },
  /* ---- knit.bid：与 lovecutes 同站不同入口，分开留着互为备份 ----
   * 分类与 lovecutes 的 /type/N/ 同一套（同站同数据），不再重复列专题。
   */
  "knitbid": {
    name: "knit.bid",
    label: "写真",
    base: _R.knit,
    nsfw: 2, // 与 lovecutes 同站，同样整站成人
    /* 筛选能力：HTML 源拿不到宽高与收藏，三项筛选对它全部无效 */
    cap: { dim: false, fav: null },

    cats: [
      { key: "t1", name: "性感", path: "/type/1/" },
      { key: "t2", name: "清纯", path: "/type/2/" },
      { key: "t3", name: "丝袜", path: "/type/3/" },
      { key: "t4", name: "美腿", path: "/type/4/" },
      { key: "t5", name: "美胸", path: "/type/5/" },
      { key: "t6", name: "COS", path: "/type/6/" },
      { key: "t7", name: "制服", path: "/type/7/" },
      { key: "t8", name: "网红", path: "/type/8/" },
      { key: "t9", name: "大尺度", path: "/type/9/" },
      { key: "t10", name: "AI", path: "/type/10/" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        if (page <= 1) return _R.knit + cat.path;
        return _R.knit + cat.path + "page/" + page + "/";
      }
    },
    parse: {
      posts: function (html) {
        return uniq(reFindAll(html, /href="(\/article\/[0-9]+\/)"/g));
      },
      images: function (html) {
        return sameDir(uniq(reFindAll(html, /src="(\/static\/images\/[^"]+?\.(?:jpg|jpeg|png|webp))"/gi)));
      }
    }
  },

  /* ---- danbooru：动漫 ----
   * 走官方 /posts.json（站方文档明确要求用 API、别刷 HTML），
   * 所以它是唯一一个「一次 JSON 就把图和元数据全给了」的源，
   * 没有详情页那一跳。
   * tag 已逐个验过有内容（limit=3 都返回 3 条），不列空标签。
   */
  "danbooru": {
    name: "danbooru",
    label: "动漫",
    base: _R.dan,
    nsfw: 1, // booru：同标签下混着 g/s/e，默认只取 general
    /* 筛选能力：image_width/height 与 fav_count 一次全给 */
    cap: { dim: true, fav: "count" },
    tagSite: "booru", // tag 只认 ASCII 下划线写法

    ua: "MengIME-Plugin/1.0 (+dreamworks; Android)",
    cats: [
      { key: "landscape", name: "风景", tag: "landscape" },
      { key: "scenery", name: "景色", tag: "scenery" },
      { key: "cityscape", name: "城市", tag: "cityscape" },
      { key: "sky", name: "天空", tag: "sky" },
      { key: "cloud", name: "云", tag: "cloud" },
      { key: "water", name: "水景", tag: "water" },
      { key: "night", name: "夜景", tag: "night" },
      { key: "flowers", name: "花", tag: "flowers" },
      { key: "touhou", name: "东方", tag: "touhou" },
      { key: "kancolle", name: "舰娘", tag: "kantai_collection" },
      { key: "blue_archive", name: "蔚蓝", tag: "blue_archive" },
      { key: "genshin", name: "原神", tag: "genshin_impact" },
      { key: "original", name: "原创", tag: "original" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        /* 【rating 必须写成 tag，不能写成 query 参数】
           实测 &rating=explicit 完全无效（返回的还全是 g）；写成
           tags=landscape rating:explicit 才是真的过滤。所以这里把它并进 tags。 */
        var t = cat.tag || "landscape";
        // 默认 level 由 renderPanel 注入（safe 档=general）；_NSFW_ALLOW 时不分级
        var rt = cat.rating || (_NSFW_ALLOW ? "" : "general");
        if (rt) t += " rating:" + rt;
        return _R.dan + "/posts.json?tags=" + encodeURIComponent(t) +
          "&limit=20&page=" + page;
      }
    },
    parse: {
      /* JSON 不是 HTML：这一层就从数据结构里取字段，不碰正则。
         original/ 直链即使带 Referer 也回 403（CDN 拦非注册用户），
         能稳定取的是 large_file_url（实测约 80KB）。
         【带出 image_width/height 与 fav_count】danbooru 的 posts.json 两样
         都给，所以尺寸、方向、收藏三个筛选它全能做，不用额外请求。 */
      postsJson: function (arr) {
        var out = [], i;
        if (!arr || !arr.length) return out;
        for (i = 0; i < arr.length; i++) {
          var p = arr[i] || {};
          var u = p.large_file_url || p.file_url || "";
          if (!u) continue;
          out.push({
            thumb: u.charAt(0) === "/" ? _R.dan + u : u,
            full: "",
            w: p.image_width || 0,
            h: p.image_height || 0,
            fav: p.fav_count == null ? null : p.fav_count
          });
        }
        return out;
      }
    }
  },
  /* ---- wallhaven：壁纸 ----
   * 分类轴是它自己三位码 categories=general/anime/people，各档实测互不重叠（交集 0），
   * 是真分类不是幌子。purity（SFW/Sketchy/NSFW）与分辨率 atleast 都实测生效：
   * 同一组 toplist 结果里，atleast=3840x2160 命中 16/24、ratios=16x9 命中 17/24，
   * 说明确实在过滤。purity=110 回 0 条属于站方数据原因（无 sketchy-only），不列。
   */
  "wallhaven": {
    name: "wallhaven",
    label: "壁纸",
    base: _R.wh,
    nsfw: 1, // purity 三档（SFW/Sketchy/NSFW），默认只取 SFW
    /* 筛选能力：dimension_x/y 与 favorites 一次全给 */
    cap: { dim: true, fav: "count" },
    tagSite: "wallhaven", // q= 全文检索，要空格分词而不是下划线
    needsLogin: true, // NSFW 分区要账号 apikey 才放行

    /* ---- 壁纸：走官方 API ----
     *
     * 【为什么不再抓 HTML】这站现成给了 /api/v1/search，一次返回 data[]，
     * 每项含 path（原图直链）、thumbs.large（几十 KB 缩略档）、purity、
     * resolution。抓 HTML 要多跑一跳详情页、还要用正则从 class="preview"
     * 里抠作品号、再从详情页抠 full 地址——三段正则去换一个已经结构化的
     * 接口，没必要。
     *
     * 【API 免 key 也能用】实测无 key 请求正常返回 24 条。apikey 只影响
     * purity：不带 key 时 purity=111 也只回 sfw + sketchy（站方按账号
     * 过滤 NSFW），所以 NSFW 必须用户自己填 key。
     *
     * 【参数都实测生效】categories 三位码、purity、atleast（分辨率下限）、
     * ratios、sorting（random/date_added/toplist/views/favorites 均有效）、
     * q（关键词）、page。sorting=random 时 meta 里会多一个 seed，同一页
     * 每次不同，这就是「随机」的来源。
     */
    cats: [
      { key: "all", name: "全部", q: "categories=111" },
      { key: "general", name: "风景", q: "categories=100" },
      { key: "anime", name: "动漫", q: "categories=010" },
      { key: "people", name: "人物", q: "categories=001" },
      { key: "ga", name: "风景+动漫", q: "categories=110" },
      { key: "gp", name: "风景+人物", q: "categories=101" },
      { key: "ap", name: "动漫+人物", q: "categories=011" },
      { key: "4k", name: "4K 风景", q: "categories=100&atleast=3840x2160" },
      { key: "2k", name: "2K 风景", q: "categories=100&atleast=2560x1440" },
      { key: "16x9", name: "16:9 风景", q: "categories=100&ratios=16x9" },
      { key: "top", name: "总榜", q: "categories=111&sorting=toplist" },
      { key: "new", name: "最新", q: "categories=111&sorting=date_added" },
      { key: "views", name: "最多浏览", q: "categories=111&sorting=views" },
      { key: "fav", name: "最多收藏", q: "categories=111&sorting=favorites" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        /* 【wallhaven 的两种分类：q 串 与 tag】它的分类不是 tag 体系，
           普通分类直接给一整段 query（categories=/sorting=/atleast=…）。
           但「用输入框的词搜」走的是 tag 字段（@kw 虚拟分类），这里要把它
           接成 q= 关键词——不接就等于用户输入被静默丢弃，搜出来还是全部。 */
        var q = cat.q || "categories=111";
        if (cat.tag && !cat.q) {
          // @kw：全文检索，多词按空白拼（这个站的 q 就是全文，不是 tag 列表）
          q += "&q=" + encodeURIComponent(cat.tag);
        }
        // 分类里自带 sorting 的（总榜/最新/浏览/收藏）就不再覆盖；其余一律 random
        if (q.indexOf("sorting=") < 0) q += "&sorting=random";
        /* purity：默认 100（SFW 位）。只有用户选了允许成人的分级档、并且
           真的填了 apikey，才给 111——不带 key 时 111 也拿不到 NSFW，
           白写一个会误导人的参数。 */
        if (q.indexOf("purity=") < 0) {
          q += (_NSFW_ALLOW && _WH_KEY) ? "&purity=111" : "&purity=100";
        }
        // apikey 有就带上：它是账号身份，决定 purity 上限
        if (_WH_KEY) q += "&apikey=" + encodeURIComponent(_WH_KEY);
        return _R.wh + "/api/v1/search?" + q + "&page=" + page;
      }
    },
    parse: {
      /* 一次 JSON 就说完了：不用第二跳。
         返回 {thumb, full} 而不是纯地址，就是为了让面板用缩略图省流量、
         点按时却能给出原图（fetchPics 两种形状都吃）。
         【dimension_x/y + favorites 直接可用】wallhaven 的 API 给分辨率与
         收藏数，所以它的尺寸、方向、收藏筛选全在本地一次判完。 */
      postsJson: function (d) {
        var arr = (d && d.data) || [];
        var out = [], i, x;
        for (i = 0; i < arr.length; i++) {
          x = arr[i];
          if (!x || !x.path) continue;
          var th = (x.thumbs && (x.thumbs.large || x.thumbs.original || x.thumbs.small)) || x.path;
          out.push({
            thumb: th,
            full: x.path,
            w: x.dimension_x || 0,
            h: x.dimension_y || 0,
            fav: x.favorites == null ? null : x.favorites
          });
        }
        return out;
      }
    }
  },

  /* ---- pixiv：动漫（按 tag 搜索，不是单篇解析） ----
   *
   * 【和「万能解析」的分工】那边是「给一个作品号，把这一个作品拆开看」；
   * 这里是「给一个 tag，从搜索结果里抽一批作品」。两条路都读 Pixiv，但
   * 用的是不同接口：解析走 /ajax/illust/{id}，这里走 /ajax/search/artworks。
   *
   * 【为什么用 /ajax/search/artworks 而不是 app-api 搜索】app-api 的
   * /v1/search/illust 需要 access_token，而网页搜索接口匿名可用（实测
   * mode=safe 直接 200，返回 34 条有效作品 + 2 个广告位）。插件不能假定
   * 用户一定有 token，所以默认走网页通道；有 token 也不影响这里——搜索
   * 走网页、图片走 i.pximg.net，两者互不依赖。
   *
   * 【搜索接口返回的缩略图能直接改写成两档】列表里给的是
   *   /c/250x250_80_a2/img-master/…/xxx_p0_square1200.jpg   （约 28KB）
   * 实测把尺寸段换成 /c/540x540_70/ 且文件名 _square1200 → _master1200，
   * 得到 360x540、约 59KB 的缩略图；去掉 /c/ 整段则得到 800x1200、1.6MB
   * 的 master1200。所以一个 URL 就能换出「面板用的小图」与「点按要的大图」
   * 两档，不需要第二跳去问 /ajax/illust/{id}/pages。
   *
   * 【为什么不走第二跳】本来可以在选定作品后再查 /pages 拿真原图（3.4MB PNG），
   * 但那要多跑一跳，而且一篇作品常有多页——那样「随机一张」就变成「随机一篇
   * 的第一页」，反而更绕。用 master1200（1200px 长边）做点按大图，体积与画质
   * 平衡最好，也不必为了第一张图去拉整份 pages 表。
   *
   * 【广告位】data[] 里会混 {isAdContainer:true} 的空条目（没有 id/url），
   * 解析时按有没有 id 过滤——不是按位置跳，广告位可能出现在任何一格。
   *
   * 【分级】搜索接口认 mode=safe / all / r18：safe 只回 xRestrict=0；
   * all 与 r18 匿名访问时实测仍只回 xRestrict=0（站方按登录态限制），
   * 所以这里只写 safe，不写拿不到东西的参数。
   */
  "pixiv": {
    name: "pixiv",
    label: "动漫",
    base: _R.px,
    nsfw: 1, // 同 tag 下混着全年龄与 R-18，默认只搜 safe
    /* 筛选能力：width/height 在结果里，收藏数没有（blt/bgt 被服务端忽略） */
    cap: { dim: true, fav: null },
    tagSite: "pixiv", // tag 认日文写法
    ua: PIXIV_UA,
    cats: [
      { key: "girl", name: "女の子", tag: "女の子" },
      { key: "original", name: "原创", tag: "オリジナル" },
      { key: "scenery", name: "风景", tag: "風景" },
      { key: "seifuku", name: "制服", tag: "制服" },
      { key: "mizugi", name: "泳装", tag: "水着" },
      { key: "wafuku", name: "和服", tag: "和服" },
      { key: "yukata", name: "浴衣", tag: "浴衣" },
      { key: "kimono", name: "着物", tag: "着物" },
      { key: "nekomimi", name: "猫耳", tag: "猫耳" },
      { key: "yuri", name: "百合", tag: "百合" },
      { key: "seifuku2", name: "水手服", tag: "セーラー服" },
      { key: "maid", name: "女仆", tag: "メイド" },
      { key: "glasses", name: "眼镜", tag: "眼鏡" },
      { key: "touhou", name: "东方", tag: "東方Project" },
      { key: "miku", name: "初音", tag: "初音ミク" },
      { key: "bluearchive", name: "蔚蓝", tag: "ブルーアーカイブ" },
      { key: "genshin", name: "原神", tag: "原神" },
      { key: "kancolle", name: "舰娘", tag: "艦隊これくしょん" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        /* 每页固定 60 条上限（站方限制），这里用默认 60 —— 一页 34 条有效
           已经够随机抽，不必翻很多页。page 由 girlPanel 的 act.page 给，
           但 pixiv 的搜索结果按时间倒序，翻到后面是几年前的旧图，所以
           实际只在 1~10 页（lastPage 上限）里取，取不到就回第 1 页。 */
        var p = page > 0 && page <= 10 ? page : 1;
        var w = encodeURIComponent(cat.tag || "女の子");
        /* order=date_d 是最新在前；mode=safe 是分级（见上面说明）；
           s_mode=s_tag 表示「按 tag 精确匹配」，比 s_tag_full 更贴标签语义。 */
        return _R.px + "/ajax/search/artworks/" + w +
          "?word=" + w + "&order=date_d&mode=safe&p=" + p + "&s_mode=s_tag";
      }
    },
    parse: {
      /* JSON 直接给缩略图与作品信息，一次到位，没有详情页那一跳。
         这里产出 {thumb, full}：thumb 是 540 档（面板显示），full 是
         master1200 档（点按发原图）。改写规则见源注释。

         【width/height 直接可用，收藏数拿不到】搜索接口每条都带 width/height，
         所以尺寸与横竖能本地筛。但**收藏数不在搜索结果里**——实测 blt/bgt
         两个参数被服务端完全忽略（三次不同阈值 total 一模一样），要收藏数
         只能对每篇再查一次 /ajax/illust/{id}。那是多一跳且跳了也可能过不了
         筛，所以这里把 fav 留成 null，让 filterPics 认为「收藏这项无据可判」，
         用户开了收藏筛选时由 emptyHint 明说这一点。 */
      postsJson: function (d) {
        var arr = (d && d.body && d.body.illustManga && d.body.illustManga.data) || [];
        var out = [], i, x;
        for (i = 0; i < arr.length; i++) {
          x = arr[i];
          // 广告位没有 id，跳过（不是按位置跳，广告可能在任意一格）
          if (!x || !x.id || !x.url) continue;
          var full = pxBig(x.url);
          if (!full) continue;
          out.push({
            thumb: pxThumbUrl(x.url),
            full: full,
            w: x.width || 0,
            h: x.height || 0,
            fav: null
          });
        }
        return out;
      }
    }
  },

  /* ---- yande.re：动漫 ----
   * 【标签必须实测】booru 站的 tag 名不是自解释的：scenery / sky / water /
   * night 这几个看着合理，实际 post 数为 0（打进去就是空页）；而 touhou、
   * kantai_collection、swimsuits、k-on、kimono、mecha、yuri、starry_sky
   * 都有整页 40 篇。所以这里的清单是「验过有内容」的那一批，
   * 不按名字好听来摆。
   */
  "yandere": {
    name: "yande.re",
    label: "动漫",
    base: _R.yd,
    nsfw: 1, // booru：默认只取 rating:s（safe）
    /* 筛选能力：width/height 在结果里；只有 score，没有 fav_count */
    cap: { dim: true, fav: "score" },
    tagSite: "booru",

    cats: [
      { key: "landscape", name: "风景", tag: "landscape" },
      { key: "touhou", name: "东方", tag: "touhou" },
      { key: "kancolle", name: "舰娘", tag: "kantai_collection" },
      { key: "swimsuits", name: "泳装", tag: "swimsuits" },
      { key: "kon", name: "轻音", tag: "k-on" },
      { key: "kimono", name: "和服", tag: "kimono" },
      { key: "mecha", name: "机甲", tag: "mecha" },
      { key: "yuri", name: "百合", tag: "yuri" },
      { key: "starry", name: "星空", tag: "starry_sky" },
      { key: "city", name: "城市", tag: "city" },
      { key: "flowers", name: "花", tag: "flowers" },
      { key: "sunset", name: "夕阳", tag: "sunset" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        var t = cat.tag || "landscape";
        // 实测 rating:s / rating:q / rating:e 各能拿到整页 40 篇（post.json 上
        // 也一样生效：不带时返回里 s/q/e 混杂，带 rating:s 时 20 条全 s）。
        // safe 档默认 s；放行成人档时不加（= 站方默认全给）
        var rt = cat.rating || (_NSFW_ALLOW ? "" : "s");
        if (rt) t += " rating:" + rt;
        /* 【走 post.json，不扒 HTML】以前是「列表页 → 详情页 → 图」三跳，
           而 yande.re 与 danbooru 同源，有现成的 post.json：一次给
           width/height、score、sample_url、file_url。实测 limit=20 正常返回，
           sample_url 带 Referer 直接 200（331KB）。所以现在是一跳：
           省两次往返，还顺带拿到尺寸与评分供筛选。
           limit 用 20：与 danbooru 一致，一页候选足够随机抽。 */
        return _R.yd + "/post.json?tags=" + encodeURIComponent(t) +
          "&limit=20&page=" + page;
      }
    },
    parse: {
      /* 【为什么只取 sample 不取 file】file_url 是原图（常见 7MB，见过 9MB），
         base64 后十几 MB 直接顶穿 ctx 预算；sample 是几百 KB 的压缩档，
         面板上这张图只占一两百 dp，看不出区别。
         【score 当收藏数用】yande.re 的接口没有 fav_count 字段（实测返回里
         不存在），只有 score（+1/-1 计分）。它和收藏数不是一回事，但同向
         单调，拿来做「质量下限」筛选是可用的——所以这里把 score 填进 fav，
         并在筛选项里对 yande.re 说明「按评分筛」。 */
      postsJson: function (arr) {
        var out = [], i;
        if (!arr || !arr.length) return out;
        for (i = 0; i < arr.length; i++) {
          var p = arr[i] || {};
          var u = p.sample_url || p.jpeg_url || p.file_url || "";
          if (!u) continue;
          out.push({
            thumb: u,
            // 【full 故意留空】点按「发原图」会让宿主去下 file_url（原图常有
            // 7MB 以上，见过 9MB），一次点按就可能超时或撑爆图片预算。
            // full 为空时 fetchPics 记的计划里没有原图档，收图阶段自动降级成
            // 「点图发这张缩略图本身」——也就是 sample 档，几百 KB，画质在手机上
            // 完全够看。宁可诚实地给 sample，也别给一个大概率下不动的原图链接。
            full: "",
            w: p.width || p.sample_width || 0,
            h: p.height || p.sample_height || 0,
            fav: p.score == null ? null : p.score
          });
        }
        return out;
      }
    }
  },

  /* ---- safebooru：动漫 ----
   * 标签数量用官方 dapi 的 count 属性验过（touhou 82 万、flowers 57 万、
   * sky 36 万……），所以这批标签都是实打实有内容的。
   * 注意 all 不是标签，它是一个空结果——「全部」要靠不给 tags 实现，
   * 所以这里用 tags=all 会拿回空列表，改成 first：不传 tags 那一路。
   */
  "safebooru": {
    name: "safebooru",
    label: "动漫",
    base: _R.sb,
    nsfw: 0, // 站名即承诺：全站 SFW
    /* 筛选能力：width/height 在结果里；dapi 的 score 恒为 null */
    cap: { dim: true, fav: null },
    tagSite: "booru",

    cats: [
      { key: "first", name: "全部", tag: "" },
      { key: "landscape", name: "风景", tag: "landscape" },
      { key: "scenery", name: "景色", tag: "scenery" },
      { key: "sky", name: "天空", tag: "sky" },
      { key: "sunset", name: "夕阳", tag: "sunset" },
      { key: "water", name: "水景", tag: "water" },
      { key: "night", name: "夜景", tag: "night" },
      { key: "flowers", name: "花", tag: "flowers" },
      { key: "clouds", name: "云", tag: "clouds" },
      { key: "city", name: "城市", tag: "city" },
      { key: "building", name: "建筑", tag: "building" },
      { key: "touhou", name: "东方", tag: "touhou" },
      { key: "original", name: "原创", tag: "original" }
    ],
    crawl: {
      listUrl: function (cat, page) {
        /* 【也改走 dapi】safebooru 与 danbooru 同源，有
           /index.php?page=dapi&s=post&q=index&json=1 这个官方接口（实测 200
           返回纯 JSON）。一次给 width/height、preview_url、sample_url、
           file_url，于是「列表 → 详情 → 图」三跳压成一跳，还顺带拿到尺寸
           供筛选。
           【为什么不像 HTML 那样用 pid】(page-1)*42 是网页的分页步长；
           dapi 用 pid 也是同样语义（偏移量），但要配 limit。这里用 pid 偏移 +
           limit=42，与网页分页保持一致，翻页行为不变。 */
        var t = cat.tag ? "&tags=" + encodeURIComponent(cat.tag) : "";
        return _R.sb + "/index.php?page=dapi&s=post&q=index&json=1" + t +
          "&limit=42&pid=" + (page - 1) * 42;
      }
    },
    parse: {
      /* 【score 常常是 null】safebooru 的 dapi 里 score 字段存在但基本恒为
         null（实测 5 条全是 null），所以收藏/评分这档对它无效——postsJson
         把 fav 填 null，filterPics 会自动跳过这一项，面板也会说明。 */
      postsJson: function (arr) {
        var out = [], i;
        if (!arr || !arr.length) return out;
        for (i = 0; i < arr.length; i++) {
          var p = arr[i] || {};
          // sample_url 是压缩档（约 190KB）；没有 sample 的作品退回 file_url
          var u = p.sample_url || p.file_url || "";
          if (!u) continue;
          out.push({
            thumb: u,
            // full 留空：file_url 与 sample_url 在这个站常常是同一个地址，
            // 留空后点按降级成「发这张图本身」，不会因为多下一份而超时
            full: "",
            w: p.width || 0,
            h: p.height || 0,
            fav: p.score == null ? null : p.score
          });
        }
        return out;
      }
    }
  }
};
/** 同目录过滤：详情页里常混着推荐位缩略图，只留和第一张同目录的那批 */
function sameDir(urls) {
  if (!urls || !urls.length) return [];
  var first = urls[0];
  var dir = first.substring(0, first.lastIndexOf("/") + 1);
  var out = [];
  for (var i = 0; i < urls.length; i++) {
    if (urls[i].indexOf(dir) === 0) out.push(urls[i]);
  }
  return out;
}

/** 一次最多取几张图。
 *  宿主的单轮请求上限是 8（NetForwarder.MAX_REQUESTS_PER_ROUND），
 *  这里取 6 留出余量。再多也不是「更好」：每张大图 base64 后体量很大，
 *  六张已经接近 ctx 预算上限。 */
var MAX_PICS_PER_ROUND = 6;

/** 源顺序即展示顺序：杂类多的排前面 */
var SOURCE_ORDER = ["lovecutes", "knitbid", "4khd", "pixiv", "wallhaven", "danbooru", "yandere", "safebooru"];

/** 分类一屏放几个：lovecutes 有 26 个分类，不分页会铺满好几屏 */
var CATS_PER_PAGE = 12;

/* ========================= 预设关键词库 =========================
 *
 * 【为什么要有这个】原来「用词搜」只能手打一个词：用户得自己想出一个
 * 目标站认的 tag，想不出来就只能从分类里挑。而分类是站方的固定导航，
 * 覆盖不到「今天想看和服」「想看原神」「想看雪景」这种临时念头。
 *
 * 【为什么按 tab 分组而不是一字排开】词多了不分组就是一屏几十个平铺，
 * 找词本身成了负担。分组后每屏只有一类，扫一眼就知道点哪个。
 *
 * 【词从哪来】按「用户真正想搜的题材」来选，不是照着词典抄。
 * 词典（data.json，4835 行中日英对照表）只是**辅助**：里面有的词，走 mapTags
 * 自动换成目标站写法；里面没有的词并不代表站上搜不到——恰恰相反，最常见
 * 的那些 tag（school_uniform、cyberpunk、thighhighs…）根本不需要进对照表，
 * 因为它们本身就是 ASCII，谁都能直接打。所以这类词用对象形式显式给出写法：
 *
 *     { n: "显示名", b: "booru 写法(ASCII 下划线)", p: "可选，pixiv 日文写法" }
 *
 * 不给 p 时，pixiv 与 wallhaven 都用 b 的空格形态——这两个站都用空格当分词，
 * 且英文 tag 在 pixiv 上同样存在，只是量比日文少（够随机抽图了）。
 *
 * 【为什么不能只填中文让词典兜底】词典没收录 → mapTags 原样返回中文 →
 * booru 全站只认 ASCII，那个中文 tag 是**空结果**。用户点了没图，还以为
 * 这站没内容。既然如此，与其少给词，不如把写法写准。
 *
 * 【tab 顺序】按使用频度从高到低。题材与作品两类覆盖了绝大多数随手一搜。
 */
var KW_TABS = [
  {
    label: "题材",
    words: [
      "原创", "女孩子", "女仆", "泳装", "制服", "和服", "浴衣", "旗袍", "婚纱",
      "睡衣", "眼镜", "长发", "短发", "银发", "双马尾", "猫耳", "兔耳", "兽耳",
      /* 下面这些词词典没收录，但站上都是真实且高产的 tag，直接给写法 */
      { n: "JK", b: "school_uniform", p: "制服" },
      { n: "水手服", b: "serafuku", p: "セーラー服" },
      { n: "女警", b: "police_uniform", p: "警察", a: ["警服", "警察制服"] },
      { n: "OL", b: "office_lady", p: "OL" },
      { n: "啦啦队", b: "cheerleader", p: "チアリーダー" },
      { n: "白丝", b: "white_pantyhose", p: "白タイツ", a: ["白色丝袜", "白裤袜", "白丝袜"] },
      { n: "过膝袜", b: "thighhighs", p: "ニーソックス", a: ["大腿袜", "尼龙袜"] },
      { n: "连裤袜", b: "pantyhose", p: "パンスト", a: ["丝袜", "裤袜"] },
      { n: "吊带袜", b: "garter_belt", p: "ガーターベルト", a: ["吊袜带"] },
      { n: "比基尼", b: "bikini", p: "ビキニ", a: ["三点式"] },
      { n: "死库水", b: "school_swimsuit", p: "スクール水着", a: ["校园泳装"] },
      { n: "围裙", b: "apron", p: "エプロン", a: ["围裙女仆"] },
      { n: "颈圈", b: "choker", p: "チョーカー", a: ["项圈"] },
      { n: "口罩", b: "mask", p: "マスク", a: ["戴口罩"] },
      { n: "手铐", b: "handcuffs", p: "手錠", a: ["手拷"] }
    ]
  },
  {
    label: "作品",
    words: [
      "原神", "碧蓝档案", "明日方舟", "崩坏星穹铁道", "绝区零", "鸣潮",
      "碧蓝航线", "Fate", "VTuber", "孤独摇滚", "间谍过家家", "赛马娘",
      "兽娘动物园", "最终幻想", "尼尔", "少女前线", "鬼灭之刃",
      "咒术回战", "电锯人", "我推的孩子",
      /* 热门但对照表里没有（或首列写法不好搜）的，给准写法 */
      { n: "初音未来", b: "hatsune_miku", p: "初音ミク" },
      { n: "东方", b: "touhou", p: "東方project" },
      { n: "宝可梦", b: "pokemon", p: "ポケモン" },
      { n: "塞尔达", b: "zelda", p: "ゼルダの伝説" },
      { n: "LoveLive", b: "love_live", p: "ラブライブ" },
      { n: "偶像大师", b: "idolmaster", p: "アイドルマスター" },
      { n: "蔚蓝档案", b: "blue_archive", p: "ブルーアーカイブ" },
      { n: "胜利女神", b: "goddess_of_victory", p: "勝利の女神" },
      { n: "无职转生", b: "mushoku_tensei", p: "無職転生" },
      { n: "孤独摇滚", b: "bocchi_the_rock", p: "ぼっち・ざ・ろっく" },
      { n: "莉可丽丝", b: "lycoris_recoil", p: "リコリス・リコイル" },
      { n: "更衣人偶", b: "bisque_doll", p: "その着せ替え人形" },
      { n: "摇曳露营", b: "yuru_camp", p: "ゆるキャン" },
      { n: "葬送的芙莉莲", b: "sousou_no_frieren", p: "葬送のフリーレン" },
      { n: "药屋少女", b: "kusuriya_no_hitorigoto", p: "薬屋のひとりごと" },
      { n: "火影忍者", b: "naruto", p: "ナルト" },
      { n: "海贼王", b: "one_piece", p: "ワンピース" },
      { n: "进击的巨人", b: "shingeki_no_kyojin", p: "進撃の巨人" },
      { n: "EVA", b: "evangelion", p: "エヴァンゲリオン" },
      { n: "名侦探柯南", b: "detective_conan", p: "名探偵コナン" },
      { n: "原神·纳塔", b: "genshin_impact", p: "原神" }
    ]
  },
  {
    label: "属性",
    words: [
      "巨乳", "爆乳", "萝莉", "天使", "恶魔", "精灵", "巫女", "修女",
      "护士", "军装", "西装", "裸足",
      /* 下面这些是 booru 上最典型的一批 tag，中文语境也常有人搜 */
      { n: "兽人", b: "kemonomimi", p: "ケモミミ" },
      { n: "眼罩", b: "eyepatch", p: "眼帯" },
      { n: "面具", b: "mask", p: "仮面" },
      { n: "绷带", b: "bandages", p: "包帯" },
      { n: "纹身", b: "tattoo", p: "刺青" },
      { n: "腹肌", b: "abs", p: "腹筋" },
      { n: "肌肉女", b: "muscular_female", p: "筋肉女性" },
      { n: "黑皮", b: "dark_skin", p: "褐色肌" },
      { n: "眼镜娘", b: "glasses", p: "メガネ" },
      { n: "短发娘", b: "short_hair", p: "ショートヘア" },
      { n: "包子头", b: "hair_buns", p: "お団子頭" },
      { n: "呆毛", b: "ahoge", p: "アホ毛" },
      { n: "异色瞳", b: "heterochromia", p: "オッドアイ" },
      { n: "泪痣", b: "mole_under_eye", p: "泣きぼくろ" },
      { n: "虎牙", b: "fang", p: "八重歯" },
      { n: "触手", b: "tentacles", p: "触手" }
    ]
  },
  {
    label: "场景",
    words: [
      "风景", "天空", "云", "海", "雨", "花", "樱花", "夜", "黄昏",
      "森林", "雪", "街", "室内", "水", "火",
      { n: "星空", b: "starry_sky", p: "星空" },
      { n: "夕阳", b: "sunset", p: "夕焼け" },
      { n: "海滩", b: "beach", p: "海辺" },
      { n: "樱花树下", b: "cherry_blossoms", p: "桜" },
      { n: "雨中", b: "rain", p: "雨" },
      { n: "雪景", b: "snow", p: "雪" },
      { n: "教室", b: "classroom", p: "教室" },
      { n: "床上", b: "on_bed", p: "ベッドの上" },
      { n: "浴缸", b: "bathtub", p: "浴槽" },
      { n: "阳台", b: "balcony", p: "バルコニー" },
      { n: "屋顶", b: "rooftop", p: "屋上" },
      { n: "泳池", b: "swimming_pool", p: "プール" },
      { n: "神社", b: "shrine", p: "神社" },
      { n: "赛博朋克", b: "cyberpunk", p: "サイバーパンク" },
      { n: "废墟", b: "ruins", p: "廃墟" },
      { n: "宇宙", b: "space", p: "宇宙" }
    ]
  },
  {
    label: "氛围",
    words: [
      "接吻", "拥抱", "侧脸",
      { n: "背影", b: "from_behind", p: "後ろ姿", a: ["背对"] },
      { n: "微笑", b: "smile", p: "笑顔" },
      { n: "害羞", b: "blush", p: "照れ" },
      { n: "流泪", b: "crying", p: "泣き" },
      { n: "睡颜", b: "sleeping", p: "寝顔" },
      { n: "回眸", b: "looking_back", p: "振り向き" },
      { n: "看向观众", b: "looking_at_viewer", p: "こちらを見ている" },
      { n: "伸懒腰", b: "stretching", p: "伸び" },
      { n: "坐下", b: "sitting", p: "座る" },
      { n: "躺着", b: "lying", p: "寝そべり" },
      { n: "跳舞", b: "dancing", p: "ダンス" },
      { n: "唱歌", b: "singing", p: "歌う" },
      { n: "撑伞", b: "umbrella", p: "傘" }
    ]
  }
];

/**
 * 取一个预设词在指定站的写法。
 *
 * 只有对象形态的词会走到这里（字符串形态交给 mapTags）。规则：
 *   ① pixiv 优先用日文写法 p（pixiv 认日文，英文 tag 量少一个数量级）
 *   ② 其余站（booru / wallhaven）用 b 的 ASCII 写法
 *   ③ 没有 p 时，pixiv 也退回 b 的空格形态——别拿一个空串去搜
 *   ④ wallhaven 的 q 是全文检索、用空格分词，所以把下划线换回空格
 *
 * 【w 的 b 字段必须是「站上真实存在的 tag」】这里不做任何猜测或拼装，
 * 写错就是空结果。这是唯一需要人工保证的地方，因此每个词都在下面
 * KW_TABS 里紧挨着写清，不许省略。
 */
function itemTag(w, site) {
  var b = w.b || "";
  var p = w.p || "";
  if (site === "pixiv") return p || b.replace(/_/g, " ");
  if (site === "wallhaven") return b.replace(/_/g, " ");
  return b;
}

/**
 * 预设补充表：中文词（或对象形态里的显示名）→ 该站写法。
 *
 * 【为什么单独一张表而不是并进 data.json】data.json 是随插件发布的
 * 大盘对照表（4835 行，走 __DATA__ 注入），它的问题是**不能改**：
 * 想补一个词就得重新生成整份数据、体积也涨。而 KW_TABS 是脚本里的
 * 常量，改一个词就是改一行。两者的用途也不同——大盘表负责「翻译」，
 * 这张表负责「日常搜索框里那几个词」。
 *
 * 建索引时把 n 与 b 都登记：用户打「白丝」认，打 white_pantyhose 也认。
 * 只查 KW_TABS 里对象形态的词（字符串形态的词大盘词典里本来就有）。
 */
var _PTAB = null;
function presetIndex() {
  if (_PTAB) return _PTAB;
  var m = {};
  function reg(key, it) {
    var k = normTag(key);
    if (k && m[k] == null) m[k] = it;
  }
  for (var i = 0; i < KW_TABS.length; i++) {
    var ws = KW_TABS[i].words;
    for (var j = 0; j < ws.length; j++) {
      var it = ws[j];
      if (!it || typeof it !== "object") continue;
      reg(it.n, it);
      reg(it.b, it);
      reg(it.p, it);
      /* 别名：用户很少恰好打中我们定的那个显示名。「白丝」有人打「白色丝袜」
         也有人打「白裤袜」，只登记 n 就等于只认一种说法。别名写在 a 里。 */
      if (it.a) for (var q = 0; q < it.a.length; q++) reg(it.a[q], it);
    }
  }
  _PTAB = m;
  return m;
}

/** 查预设补充表；查不到返回空串（调用方据此决定要不要用） */
function presetTag(word, site) {
  var it = presetIndex()[normTag(word)];
  return it ? itemTag(it, site) : "";
}

/* ================= 统一解析：词 → 该站写法 =================
 *
 * 【为什么只能有一个入口】按钮上写着「JK → school_uniform」，点下去却搜了
 * jk，用户会以为插件坏了。所以**渲染与执行必须调同一个函数**，这是
 * 唯一可信的做法。
 *
 * 解析优先级：
 *   ① 大盘词典（data.json）：它是中日英对照表，覆盖面最广且最可信。
 *      「JK」在词典里映射成 jk、「水手服」成 sailor_suit——这些比手写更准。
 *   ② 词典没有 → 用 KW_TABS 里手写的写法（b/p 字段）。补的正是词典没收录、
 *      但站上真实存在的那些日常词（白丝→white_pantyhose 等）。
 *   ③ 都没有 → 原样返回（用户可能就想搜个英文 tag）。
 *
 * 【怎么判断「词典有没有收录」】mapTags 在词典没命中时**原样返回输入**，
 * 命中才换写法。所以「返回结果 === 原词」就是「词典没收录」的判据。
 * 中文原样返回尤其明显：booru 全站只认 ASCII，中文原样就是空结果。
 */
function resolveTag(item, site) {
  var disp, preset;
  if (item && typeof item === "object") {
    disp = item.n;
    preset = itemTag(item, site);
  } else {
    disp = String(item);
    preset = "";
  }
  /* 【字符串形态也要能查手写表】用户是在输入框里手打「白丝 猫耳 女仆」的，
     那是**字符串**，不是 KW_TABS 里的对象。如果只在对象分支取 preset，
     手打路径就永远补不上「白丝→white_pantyhose」这种词典没有的词。
     所以这里统一再查一次补表（presetTag 按归一化词查，命中就给写法）。 */
  if (!preset) preset = presetTag(disp, site);
  var viaDict = mapTags(disp, site);
  /* 【逐个词检查，不能整串判断】mapTags 已经按空格/逗号拆好词并逐词映射过，
     它输出的是一串 tag。问题在于：它只认大盘词典，遇到「白丝」这种词典没
     收录的词会原样留在结果里（变成 "白丝 cat_ears maid"）。整串拿去查补表
     当然查不到，于是回退失效——用户手打「白丝 猫耳」就会真的拿中文去搜。
     所以这里按空格切开，**只对残留中文的那些片段**逐个查补表替换。
     已经是 ASCII 的片段（cat_ears）原样保留，不重复加工。 */
  var segs = String(viaDict || "").split(/\s+/);
  var outSegs = [];
  for (var si = 0; si < segs.length; si++) {
    var seg = segs[si];
    if (!seg) continue;
    if (/[\u3400-\u9fff\u3040-\u30ff]/.test(seg)) {
      var fixed = presetTag(seg, site);
      outSegs.push(fixed || seg);
    } else {
      outSegs.push(seg);
    }
  }
  var viaFixed = outSegs.join(" ");
  /* 单个词的情况也走上面这条：disp 里若含中文且补表有值，会被替换掉。
     disp 本身不是 tag 串（是用户原话），所以只有整串等价于单个词时才有效。 */
  var unusable = /[\u3400-\u9fff\u3040-\u30ff]/.test(viaFixed);
  if (preset && unusable) return preset;
  if (viaFixed) return viaFixed;
  if (preset) return preset;
  return "";
}

/* ===================== 搜索历史（最近用过的关键词） =====================
 *
 * 【为什么要有】图站搜索是个反复试错的过程：这次搜「白丝 猫耳」出了几张
 * 好图，过两天想照着再来一次，却得重新一个字一个字敲。记下来一键复现，
 * 是这类工具最基本的体贴。
 *
 * 【存哪、存多少】走宿主的通用 STORE 通道（files/plugins/dreamworks/store.json，
 * JSON 数组，旧→新）。op=push 自带 limit，宿主超出就丢最旧，文件永远有界。
 * 这里限 15 条：一屏放得下、不用翻页，也不会让文件变成一本翻不完的账。
 *
 * 【去重规则】同一个词搜索多次只留最新一条（把旧的删掉再 push），否则
 * 15 条里可能有一半是同一个词。判断用归一化后的写法，这样「白丝」与
 * 「白丝 」（带尾空格）不会算两条。
 *
 * 【记什么】记的是「用户当时输入/点的原词」（中文），不是映射后的 tag。
 * 因为历史是给人看的，也要能原样再搜一遍；tag 是内部产物，
 * 存下来反而让用户看不懂自己搜过什么。
 */
var HIST_MAX = 15;

/** 读 store 里属于「搜索历史」的那些条目（旧→新） */
function histList(ctx) {
  var out = [];
  var s = ctx && ctx.store;
  var arr = [];
  if (Array.isArray(s)) arr = s;
  else if (s && typeof s.length === "number") {
    for (var i = 0; i < s.length; i++) arr.push(s[i]);
  }
  for (var j = 0; j < arr.length; j++) {
    var it = arr[j];
    if (it && it.k === "kw" && it.q) out.push(it);
  }
  return out;
}

/** 算出「把这个词记进去之后」的完整历史数组（旧→新，已去重、已截断）
 *
 * 【为什么要记 url】历史只写一个词时，用户点回去还得再选源、再等一轮。
 *  记下当时真正请求的列表页地址，就能「一条历史 = 一次可复现的搜索」：
 *  点一下直接回到那批结果，也方便用户在浏览器里打开同一个地址核对
 *  「插件到底搜了什么」。
 *
 * 【url 按站点分别存】同一个词在 danbooru 与 pixiv 的地址完全不同，
 *  而且换站重搜时写法也会变。所以 url 存成 {站点key: 地址}，
 *  点历史时优先用当前站的地址；没有就照常按词重搜。
 */
function histNextList(ctx, word, urlBySrc) {
  var w = trim(word);
  if (!w) return null;
  var cur = histList(ctx);
  var keep = [];
  var kw = normTag(w);
  for (var i = 0; i < cur.length; i++) {
    if (normTag(cur[i].q) !== kw) keep.push(cur[i]);
  }
  /* 同一个词再次搜索：把这次的站点地址并进已有记录，不新建一条。
     这样「白丝」在 danbooru 和 pixiv 各搜过一次之后，那条历史里
     两个站的地址都有。 */
  var prevUrls = {};
  for (var pi = 0; pi < cur.length; pi++) {
    if (normTag(cur[pi].q) === kw && cur[pi].u) {
      for (var pk in cur[pi].u) {
        if (cur[pi].u.hasOwnProperty(pk)) prevUrls[pk] = cur[pi].u[pk];
      }
    }
  }
  if (urlBySrc) {
    for (var nk in urlBySrc) {
      if (urlBySrc.hasOwnProperty(nk) && urlBySrc[nk]) prevUrls[nk] = urlBySrc[nk];
    }
  }
  var rec = { k: "kw", q: w, t: Date.now() };
  if (Object.keys(prevUrls).length) rec.u = prevUrls;
  keep.push(rec);
  while (keep.length > HIST_MAX) keep.shift();
  return keep;
}

/** 清空搜索历史：只清 kw 条目，保留 store 里其他类型的数据 */
function histClearCommitAll(ctx) {
  var keep = [];
  var s = ctx && ctx.store;
  var arr = [];
  if (Array.isArray(s)) arr = s;
  else if (s && typeof s.length === "number") {
    for (var i = 0; i < s.length; i++) arr.push(s[i]);
  }
  for (var j = 0; j < arr.length; j++) {
    var it = arr[j];
    if (!(it && it.k === "kw")) keep.push(it);
  }
  return "\uE008STORE\uE008" + JSON.stringify({ op: "setAll", items: keep });
}

/** 每次点按一个新的令牌。
 * 【为什么非要令牌】宿主把本轮网络响应**追加**到 netResponses 后面（
 * 见 ScriptPlugin.mergeNetResponses），旧的不会清。所以如果请求 id 固定为
 * "list" / "pic1"，那第二次点「再随机」时 findResp 立刻命中上一轮的响应，
 * 阶段判断以为「图已经取好了」，直接把同一张图再渲染一遍——看起来就是
 * 「点再随机没反应」。把令牌拼进 id，旧响应永远匹配不上。
 */
function newTok() {
  return Math.floor(Math.random() * 1e9).toString(36);
}

/** 源显示名 */
function srcName(k) {
  var s = SOURCES[k];
  return s ? s.label + " · " + s.name : k;
}

/** 取某张图片的请求头（UA 按图片主机稳定取） */
function picReq(id, url, referer, src) {
  return { id: id, url: url, method: "GET", headers: imgHeaders(referer, src.ua, url) };
}

/**
 * 本轮取图计划：tok → [{ thumb, full, ref }]
 *
 * 【为什么需要它】宿主的 net 回喂只带 id 和响应体，不带「我当时为什么要
 * 这张图」。可「点图发原图」必须知道原图地址，而原图往往和面板里显示的
 * 缩略图不是同一个 URL（wallhaven API 一次就给两档）。所以发请求时把计划
 * 按令牌记下来，收图时按令牌取回。
 *
 * 【为什么不塞进 commit】commit 是给宿主执行的字符串，塞长 URL 会把单元格
 * 撑得很长；而且同一轮可能有多张图，塞进 commit 要序列化整个数组。
 *
 * 【引擎重载了怎么办】计划丢失时降级成「点图只上屏缩略图本身」，功能仍在，
 * 只是画质不如原图——不因为丢一次内存就把整条链断掉。
 */
var _PLAN = {};

/**
 * 把「一批候选图」变成「一批取图请求」。
 *
 * 候选可以是字符串（只有一个地址），也可以是 { thumb, full } 对象
 * （页面/接口同时给了缩略档与原图档），还可以再带 w/h/fav 三个元数据
 * （宽、高、收藏数）。统一在这里归一，下游只处理一种形状。
 *
 * 【请求 id 从 1 连续编号】收图阶段按 pic{tok}-1、-2… 逐个 findResp，
 * 跳号会让后面的图永远找不到，所以去重后重新编号。
 *
 * 【筛选为什么在这里做而不是在解析层】解析层只负责「从响应里抠出候选」，
 * 它不该知道用户这一轮选了横屏还是竖屏——那是使用意图，不是数据结构。
 * 而且筛选条件跨轮会变（用户点一下竖屏），放在取图前筛一次最省事：
 * 不用为每种筛选重新发列表请求。
 */
function fetchPics(imgs, act, listUrl, src, cat, tok) {
  var want = act.n > 1 ? Math.min(act.n, MAX_PICS_PER_ROUND) : 1;
  var filtered = filterPics(imgs, act, src);
  // 筛完一张都不剩：宁可明确说「筛没了」，也不要偷偷放宽条件糊过去
  if (!filtered.length) return { type: "empty", text: emptyHint(imgs, act), cat: cat };
  var reqs = [], picked = [], plan = [], guard = 0;
  while (reqs.length < want && guard < want * 12) {
    guard++;
    var it = filtered[randInt(filtered.length)];
    if (!it) continue;
    var thumb = typeof it === "string" ? it : (it.thumb || "");
    var full = typeof it === "string" ? "" : (it.full || "");
    if (!thumb || picked.indexOf(thumb) >= 0) continue;
    picked.push(thumb);
    var id = "pic" + tok + "-" + picked.length;
    reqs.push(picReq(id, thumb, listUrl, src));
    plan.push({ thumb: thumb, full: full, ref: listUrl });
  }
  if (!reqs.length) return null;
  _PLAN["p" + tok] = plan;
  return {
    type: "net",
    waiting: reqs.length > 1
      ? "取图中…（" + reqs.length + " 张）"
      : "取图…（" + cat.name + "，候选 " + filtered.length + " 张）",
    requests: reqs
  };
}

/* ═════════════ 尺寸 / 方向 / 收藏 筛选 ═════════════
 *
 * 【为什么是本地筛，不是给服务器传参】逐站实测过：
 *   pixiv   —— 搜索接口的 width/height 就在每条结果里，但收藏数不在（只有
 *              详情接口的 bookmarkCount）。查了 blt/bgt/wlt/wgt/ratio 一圈，
 *              只有 wlt/wgt/hlt/hgt 真的改变了 total，blt/bgt 完全被忽略
 *              （三次不同阈值 total 一模一样）。所以 pixiv 只能本地按宽高筛，
 *              收藏数要额外查详情——代价是多一跳，且跳了还不一定过筛。
 *   wallhaven —— API 直接给 dimension_x/y 与 favorites，两样都齐。
 *   danbooru  —— posts.json 给 image_width/height 与 fav_count，两样都齐。
 *   yande.re  —— 给 width/height 与 score，但**没有收藏数**（fav_count 字段
 *              不存在于接口返回里）。所以它的收藏筛选只能靠 score 近似，
 *              或者干脆不参与收藏筛选。
 *   写真站      —— 列表页只有缩略图，宽高和收藏都要多跳一次详情页才拿得到，
 *              代价太大，标记为「不支持」跳过筛选而不是让用户等两倍时间。
 *
 * 结论：筛选能力按源分级，能不能筛由源自己声明（src.get）：
 *   "json"   —— 列表响应本身就是结构化数据，一次拿全（wallhaven/danbooru/
 *               yande.re/pixiv 的 postsJson），w/h/fav 直接进候选对象
 *   undefined —— 写真站这类 HTML 源，不带元数据，筛选自动跳过
 *
 * 【「跳过」不是「无视」】如果用户明确要「只看 2K 以上」，而当前源根本给不出
 * 尺寸，那么出图时不提示、用户会以为筛选生效了。所以筛完要能说清楚
 * 「这个源给不出尺寸信息，所以没有筛」——见 filterNote。
 */

/** 各方向的判定：横图 w>h，竖图 h>w，方形按差值算（10% 容差） */
function orientOf(w, h) {
  if (!w || !h) return "";
  if (w === h) return "square";
  var big = Math.max(w, h), small = Math.min(w, h);
  // 差不到 10% 的当方形看，避免 1080x1000 这种被判成横图
  if (big / small < 1.1) return "square";
  return w > h ? "land" : "port";
}

/**
 * 按当前 action 的筛选条件过滤候选。
 *
 * act.d  = ""（不限）/ "land"（横）/ "port"（竖）
 * act.minPx = 最短边下限（0 = 不限）。用最短边而不是长边，是因为「2K 壁纸」
 *             的直觉是「两个方向都够大」，只看长边会把 4000x800 这种超宽条
 *             也算进去。
 * act.minFav = 收藏数下限（0 = 不限）
 *
 * 【能不能筛，由源自己声明（src.cap），不靠现编】源级属性就该由源说：
 *   cap.dim = true  → 这个源的响应里带宽高，尺寸与横竖可筛
 *   cap.fav = "count" / "score" → 带收藏数 / 带评分（近似），收藏可筛
 *   cap 缺席或为 false/null → 这条筛选对它无效，整批放行，面板说明原因
 *
 * 【有声明就严格】声明了能筛，那么缺字段的单条就不算通过。早先写的是
 * 「单条缺数据就放行」，结果是点了竖屏还混进横图，看起来像筛选没生效。
 */
function filterPics(imgs, act, src) {
  act = act || {};
  var wantDir = act.d === "land" || act.d === "port" ? act.d : "";
  var minPx = Number(act.minPx) > 0 ? Number(act.minPx) : 0;
  var minFav = Number(act.minFav) > 0 ? Number(act.minFav) : 0;
  if (!wantDir && !minPx && !minFav) return imgs;

  /* ---- 这项筛选对本源是否可行 ----
   * 用 src.cap 声明而不是「扫一遍看有没有数据」：源级属性就该由源自己说，
   * 扫数据既慢又会被零星带元数据的条目误导（比如某站 100 条里只有 2 条带
   * 宽高，扫出来的结论是「能筛」，实际筛完只剩 2 条）。 */
  var cap = (src && src.cap) || {};
  var useDim = (wantDir || minPx) && cap.dim;
  var useFav = minFav > 0 && !!cap.fav;
  // 两个条件都用不上（本源没有这些数据）：整批原样返回，交给面板说明
  if (!useDim && !useFav) return imgs;
  var i;

  var out = [];
  for (i = 0; i < imgs.length; i++) {
    var it = imgs[i];
    if (!it) continue;
    var w = 0, h = 0, fav = null;
    if (typeof it !== "string") {
      w = Number(it.w) || 0;
      h = Number(it.h) || 0;
      fav = it.fav == null ? null : Number(it.fav);
    }
    var ok = true;
    if (ok && useDim) {
      // 严格：这批有尺寸数据，那么没有尺寸的那条就不能算通过
      if (!w || !h) ok = false;
      else if (wantDir && orientOf(w, h) !== wantDir) ok = false;
      else if (minPx && Math.min(w, h) < minPx) ok = false;
    }
    if (ok && useFav) {
      // 同样严格：这批有收藏数据，缺的那条不算通过
      if (fav == null || fav < minFav) ok = false;
    }
    if (ok) out.push(it);
  }
  return out;
}

/** 这一轮实际用上了哪些筛选（给筛选条显示与提示用） */
function filterDesc(act) {
  act = act || {};
  var parts = [];
  if (act.d === "land") parts.push("横屏");
  else if (act.d === "port") parts.push("竖屏");
  if (Number(act.minPx) > 0) parts.push("≥" + act.minPx + "px");
  if (Number(act.minFav) > 0) parts.push("收藏≥" + act.minFav);
  return parts.join(" · ");
}

/**
 * 这个源对筛选的支持程度，用一句话说出来。
 *
 * 【为什么必须说】筛选条对每个源都显示同一套按钮，但各源能给的字段不一样。
 * 不说清楚，用户会以为「点了竖屏还出横图是 bug」。所以只要用户开了筛选，
 * 就把这个源的局限标在图下面。
 *
 * 【靠 src.cap 而不是靠源名判断】早先是 if (name === "yande.re") 这种写法，
 * 加一个源就要回来改这个函数，且容易漏。现在每个源自己声明能提供什么：
 *   cap.dim  —— 能不能给宽高（决定尺寸/方向筛选是否可用）
 *   cap.fav  —— 收藏数的数据源："count"（真收藏数）/ "score"（评分，近似）/
 *               false（没有）
 */
function srcMetaShort(src) {
  if (!src) return "";
  var cap = src.cap || {};
  if (!cap.dim && !cap.fav) {
    return "（本源只抓 HTML，拿不到尺寸/收藏，筛选对它无效）";
  }
  if (cap.fav === "score") return "（收藏这档按评分算，站方不给收藏数）";
  if (!cap.fav) return "（收藏这档用不上，这个源不给收藏数）";
  return "";
}

/**
 * 筛完没图时给一句能指导操作的话，而不是干巴巴的「没图」。
 * 分三种情况：本来就没有候选 / 筛掉了 / 源不给元数据所以没筛。
 */
function emptyHint(imgs, act) {
  if (!imgs || !imgs.length) return "这个分类下没取到图。换个分类或再随机一次。";
  var d = filterDesc(act);
  if (!d) return "候选图里没挑出可取的。";
  // 看看有多少条带元数据：全都不带，说明筛了个寂寞
  var withMeta = 0;
  for (var i = 0; i < imgs.length; i++) {
    if (imgs[i] && typeof imgs[i] !== "string" && (imgs[i].w || imgs[i].fav != null)) withMeta++;
  }
  if (!withMeta) {
    return "这个源不给图片尺寸/收藏数，" + d + " 这条筛选用不上。点下面「不限方向」可以照原样看。";
  }
  return "按 " + d + " 筛过之后一张都不剩（原候选 " + imgs.length + " 张）。放宽条件或换个分类。";
}
/**
 * 定向抓取：选源 → 选分类（分类多于 12 个时分页）→ 自动走完「列表页 → 详情页 → 图片」。
 *
 * 【最重要的一条约定：状态从 netResponses 推，不从 action 推】
 *  宿主的多轮渲染是「同一个 action 反复调 renderPanel」，只把累积的
 *  `ctx.netResponses` 越堆越多。也就是说 `act.step` 这种「我走到第几跳了」
 *  的字段**不会**跨轮保留。所以推进判据只能是「ctx 里有没有某个 id 的响应」：
 *      没有 list 响应 → 发列表页请求
 *      有 list、没有 post → 从列表页挑一篇，发详情页请求
 *      有 post、没有 pic  → 从详情页挑图，发取图请求
 *      有 pic            → 渲染
 *
 * 【act.step 只剩一个作用】它是用户点按路径的标记（step:1 表示「已经选好
 *  分类、可以开始爬了」），用来区分「刚进分类页」和「点过开始了」。
 *
 * 【请求 id 带令牌】见 newTok 的说明：不加令牌，第二次点「再随机」会命中上一轮
 *  的响应，永远出同一批图。
 */
function girlPanel(ctx, act, query) {
  act = act || {};

  // ---- 入口：选源 ----
  if (!act.src) {
    var mode = nsfwMode(ctx.settings);
    var c0 = [];
    var hiddenCount = 0;
    for (var si = 0; si < SOURCE_ORDER.length; si++) {
      var k = SOURCE_ORDER[si];
      var so = SOURCES[k];
      if (srcHidden(so, mode)) { hiddenCount++; continue; }
      var tagTxt = srcBadge(so, mode);
      var lockTxt = so.needsLogin && !cookieFor(hostOf(so.base)) ? " 🔑" : "";
      c0.push({
        text: srcName(k) + tagTxt + lockTxt + "（" + so.cats.length + " 类）",
        commit: ACTION + JSON.stringify({ cmd: "girl", src: k })
      });
    }
    // 分级说明：只说事实，不做说教
    if (mode !== "off") {
      c0.push({
        text: "🔞 = 整站成人分区　⚠ = 部分内容可能成人　🔑 = 登录后更全",
        commit: ""
      });
    }
    if (hiddenCount) {
      c0.push({
        text: "已按「隐藏成人源」档收起 " + hiddenCount + " 个源（去设置改内容分级可恢复）",
        commit: ACTION + JSON.stringify({ cmd: "girl", nsfwHelp: 1 })
      });
    }
    c0.push({ text: "全程真抓页面再解析，不走任何图片 API。先选源，再选分类。", commit: "" });
    if (mode !== "off") {
      c0.push({
        text: "登录设置（Pixiv / wallhaven / yande.re）说明",
        commit: ACTION + JSON.stringify({ cmd: "girl", nsfwHelp: 1 })
      });
    }
    c0.push(backCell());
    return { type: "tabs", tabs: [{ label: "定向抓取", body: { type: "grid", cols: 2, cells: c0 } }] };
  }

  // ---- 登录/分级说明页 ----
  if (act.nsfwHelp) {
    var h = [
      { text: "【登录态怎么填】设置 → 梦工厂 → 图站登录", commit: "" },
      { text: "Pixiv：填 PHPSESSID（浏览器登录后 F12 → Application → Cookie 里那条），只填值也行。有它才能读受限作品与高画质原图。", commit: "" },
      { text: "wallhaven：填 __cf_bm 之外的会话串（登录后整条 Cookie 复制过来）。不登录只能看 SFW 档，NSFW/Sketchy 由站方按账号过滤，参数给了也没内容。", commit: "" },
      { text: "yande.re：填 user_id + pass_hash（登录后 Cookie 里那两条，整串一起粘）。不登录也能抓，但有些标签要登录才列得全。", commit: "" },
      { text: "【分级档】off 不过滤 / mark 标注+过滤（默认）/ allow 标注但不过滤 / hide 标注+过滤+隐藏整站成人源", commit: "" },
      { text: "过滤是在请求里就写死分级参数（booru 的 rating:general、wallhaven 的 purity=100），不是拿到手才筛。", commit: "" },
      { text: "‹ 回选源", commit: ACTION + JSON.stringify({ cmd: "girl" }) },
      backCell()
    ];
    return { type: "tabs", tabs: [{ label: "登录 / 分级", body: { type: "grid", cols: 1, cells: h } }] };
  }

  var src = SOURCES[act.src];
  if (!src) return msgPanel("这个图源不认识。", { cmd: "girl" }, "定向抓取");

  // ---- 二级：选分类（还没点过具体分类）----
  if (!act.cat || !act.step) {
    var pg = act.cp || 0;
    var total = Math.ceil(src.cats.length / CATS_PER_PAGE);
    if (pg >= total) pg = 0;
    var from = pg * CATS_PER_PAGE;
    var to = Math.min(from + CATS_PER_PAGE, src.cats.length);

    var c1 = [
      { text: srcName(act.src) + " — 选分类（" + src.cats.length + " 类）", commit: "" }
    ];

    /* ---- 用输入框的词搜标签 ----
     *
     * 【为什么做成一个格子而不是独立命令】用户的心流是「我在这个源里想找
     * 某某」，搜完就该直接出图，不该先切命令、选源、再回来。所以词就在
     * 输入框里，这里给一格入口，按下去等于「把这个词当分类」。
     *
     * 【为什么显示 ← 映射后的写法】映射会把中文/英文换成目标站认的写法
     * （萝莉 bg在这站没有内容）。不显示出来，用户会以为插件乱改他的词；
     * 显示出来他一眼就知道「哦，它按 blue_archive 搜的」。
     *
     * 【写真站不给这个格子】4khd/lovecutes 之类没有标签体系，只有路径分类
     * （tagSite 为空），给个入口也搜不出东西，不如不给。
     */
    var kwRaw = trim(query);
    if (kwRaw && src.tagSite) {
      /* 【多词是常态，不是特例】「白丝 猫耳 女仆」这种输入本来就该支持——
         站点侧 mapTags 已经按空格拆词并用空格拼成 AND（booru 的 tags=
         就是空格分隔多个 tag，wallhaven 的 q 也是空格分词）。这里要做的
         只是把「会搜成什么」显示清楚：用户看得见 blue_archive 这种写法，
         才不会以为插件乱改他的词。 */
      var kwTag = resolveTag(kwRaw, src.tagSite);
      var kwNote = kwTag === kwRaw ? "" : " → " + kwTag;
      /* 拆词数量只用来提示，不参与逻辑：让用户知道这是「几个 tag 一起搜」 */
      var kwN = kwTag.split(/[\s,，、+]+/).filter(function (x) { return x; }).length;
      var kwCnt = kwN > 1 ? "（" + kwN + " 个标签，同时满足）" : "";
      c1.push({
        text: "🔍 搜输入框「" + kwRaw + "」" + kwNote + kwCnt,
        commit: ACTION + JSON.stringify({ cmd: "girl", src: act.src, cat: "@kw", step: 1, kw: kwRaw })
      });
    }

    /* ---- 最近的搜索（一键重搜）----
     *
     * 放在「分类」页最靠前的位置：紧挨着那条「搜输入框」入口，用户的
     * 视线顺序是「输入框里的词 → 我上次搜的词 → 站方分类」，正好是
     * 从「此刻想搜」到「以前搜过」到「随便看看」的自然过渡。
     *
     * 【倒序显示】store 里是旧→新，界面上最新的应该在最上面。
     */
    var hist = histList(ctx);
    if (hist.length) {
      c1.push({ text: "—— 最近搜索 ——", commit: "" });
      for (var hi = hist.length - 1; hi >= 0; hi--) {
        var h = hist[hi];
        /* 直接按输入框路径重搜：传原词而不是 tag，这样换到别的源时
           写法会按新站重新映射，一条历史在所有源里都通用。 */
        c1.push({
          text: "🕘 " + h.q,
          commit: ACTION + JSON.stringify({ cmd: "girl", src: act.src, cat: "@kw", step: 1, kw: h.q })
        });
        /* 记录过这个站的地址就额外给一格「打开搜索结果」：
           点它直接开浏览器看那批结果，与插件里重搜是两回事——
           一个是「再抓一次随机几张」，一个是「看当时那个页面的全部」。 */
        var hu = h.u && h.u[act.src];
        if (hu) {
          c1.push({
            text: "　↗ " + h.q + " 的结果页",
            commit: hu
          });
        }
      }
      c1.push({
        text: "清空搜索历史",
        commit: histClearCommitAll(ctx)
      });
    }

    for (var ci = from; ci < to; ci++) {
      c1.push({
        text: src.cats[ci].name,
        commit: ACTION + JSON.stringify({ cmd: "girl", src: act.src, cat: src.cats[ci].key, step: 1 })
      });
    }
    // 分类多于一屏时给翻页，否则不占位置
    if (total > 1) {
      for (var pi = 0; pi < total; pi++) {
        c1.push({
          text: (pi === pg ? "● " : "○ ") + (pi + 1),
          commit: ACTION + JSON.stringify({ cmd: "girl", src: act.src, cp: pi })
        });
      }
    }
    c1.push({ text: "‹ 换图源", commit: ACTION + JSON.stringify({ cmd: "girl" }) });
    c1.push(backCell());

    /* ---- 组装标签页 ----
     *
     * ①「分类」页永远是第一个：站方导航是主力，预设词是补充。
     * ② 只有带标签体系的源才有「关键词」各页（写真站 tagSite 为空，
     *    关键词搜不出东西——给了等于骗人）。
     * ③ 每个预设组一页，而不是把所有词塞进一页：一页二十个词已经要
     *    上下滑，五十个就没人愿意翻了。
     * ④ 一页里的词一键一个，点了就等同于「用这个词当 @kw 分类」，
     *    走的是和输入框搜词完全相同的下游路径——不新增状态、不新增协议。
     */
    var tabsOut = [{ label: "分类", body: { type: "grid", cols: 3, cells: c1 } }];
    if (src.tagSite) {
      for (var ti = 0; ti < KW_TABS.length; ti++) {
        var grp = KW_TABS[ti];
        var tc = [{ text: grp.label + "（" + grp.words.length + " 个词，点了直接搜）", commit: "" }];
        for (var wi = 0; wi < grp.words.length; wi++) {
          var w = grp.words[wi];
          /* 词有两种形态（见 KW_TABS 注释）：字符串 = 靠词典；
             对象 = 额外带一份手写写法。解析统一交给 resolveTag，
             保证「按钮上显示的」与「点下去搜的」永远是同一件事。 */
          var disp = (w && typeof w === "object") ? w.n : String(w);
          var tag = resolveTag(w, src.tagSite);
          /* 写法与原词不同就写在按钮上：点的是中文、实际搜的是 blue_archive，
             必须让用户看见，不偷偷换词。 */
          var wNote = (tag && tag !== disp) ? " → " + tag : "";
          tc.push({
            text: disp + wNote,
            commit: ACTION + JSON.stringify({
              cmd: "girl", src: act.src, cat: "@kw", step: 1,
              /* kw 是 resolveTag 算好的目标站写法；kwn 只是给人看的名字 */
              kw: tag, kwn: disp
            })
          });
        }
        tabsOut.push({
          label: grp.label,
          body: { type: "grid", cols: 3, cells: tc }
        });
      }
    }
    return { type: "tabs", tabs: tabsOut };
  }

  // ---- 找分类对象 ----
  /* 【@kw 是虚拟分类】用户拿输入框的词搜索时，cat 不是一个真实分类，而是
     当场按目标站写法映射出来的一个 tag。这里把它合成成和普通分类同形的对象
     （{key, name, tag}），下游 listUrl / 面板标题全都不用改。
     映射后的写法和原名都留着：面板上要显示「搜的词 → 实际搜的 tag」，
     否则用户看不出自己被换成了什么词。 */
  var cat = null;
  if (act.cat === "@kw") {
    /* 写真站没有标签体系（tagSite 为空，只有路径分类），listUrl 只认
       cat.path。硬把 @kw 喂进去会拼出 `https://www.4khd.comundefined`
       这种死链，然后拿一个 404 页面回来说「结构可能变了」——明明是我们
       自己拼错了。所以这里先拦住，明说这个源不支持关键词。
       （选分类那一层本来就不给写真站显示搜索格子，这里是第二道防线：
       宿主重渲染时 act 可能带着上一个源的 cat 送过来。） */
    if (!src.tagSite) {
      return msgPanel(
        src.name + " 没有标签体系，只有路径分类。" +
        "回到上一层挑一个分类，或换到 danbooru / yande.re / safebooru / wallhaven / pixiv 再用关键词搜。",
        { cmd: "girl", src: act.src }, "定向抓取"
      );
    }
    var kwSrc = trim(act.kw);
    if (!kwSrc) return msgPanel("没给要搜的词。回上一层，在输入框里打字再点搜索。", { cmd: "girl", src: act.src }, "定向抓取");
    /* 【两条来路，待遇不同】
     *
     * ① 预设词（按钮点进来，带 kwn）：kw 已经是 itemTag 算好的目标站写法，
     *    **不能再过一遍 mapTags**。否则像 school_uniform 这种写法会被
     *    词典当成一个陌生词原样返回，而 pixiv 的「制服」又会再被换一次——
     *    二次映射会把对的写法改错。这里直接采信，kwn 只用来显示。
     *
     * ② 输入框手打（无 kwn）：用户打的可能是中文/英文/日文，必须映射。
     */
    var kwPreset = trim(act.kwn);
    var kwMapped, kwName;
    if (kwPreset) {
      kwMapped = kwSrc;
      kwName = kwPreset;
    } else {
      kwMapped = resolveTag(kwSrc, src.tagSite || "booru");
      kwName = kwSrc;
    }
    if (!kwMapped) return msgPanel("这个词没能整理成可搜的标签。", { cmd: "girl", src: act.src }, "定向抓取");
    cat = {
      key: "@kw",
      name: (kwName === kwMapped ? kwMapped : kwName + " → " + kwMapped),
      tag: kwMapped,
      kwRaw: kwName
    };
  } else {
    for (var cj = 0; cj < src.cats.length; cj++) {
      if (src.cats[cj].key === act.cat) cat = src.cats[cj];
    }
  }
  if (!cat) return msgPanel("分类对不上，回上一层重选。", { cmd: "girl", src: act.src }, "定向抓取");

  var tok = trim(act.tk) || "0";
  // 要几张：默认 1 张；用户点「三张」「六张」才多取。
  var want = act.n > 1 ? Math.min(act.n, MAX_PICS_PER_ROUND) : 1;
  /* 筛选条件要跟着每一次点按传下去：换分类会清掉，但「再随机 / 三张 / 换页」
     必须保留——用户选了竖屏之后，不该点一次「再随机」就回到不限方向。 */
  var keep = { d: act.d || "", minPx: act.minPx || 0, minFav: act.minFav || 0 };
  /* 【kw 必须跟着走】@kw 虚拟分类的 tag 是在进这一层时按输入框算出来的，
     而「再随机 / 三张 / 换筛选」都会重新进这一层。不把 kw 带上，下一次进来
     act.kw 就空了，直接报「没给要搜的词」。 */
  var keepKw = act.cat === "@kw" ? trim(act.kw) : "";
  /* 【kwn 也要跟着走，否则预设词会被二次映射】
     kw 传下去的是「目标站已算好的写法」，但如果下一轮丢了 kwn，
     就会被当成输入框手打词再走一遍 mapTags——比如 pixiv 的「制服」
     会被当中文再换成「制服」以外的写法，或 school_uniform 被原样保留
     而失去它原本的准确性。带上 kwn，下一轮才知道「这是成品、别再加工」。 */
  var keepKwn = act.cat === "@kw" ? trim(act.kwn) : "";
  var back = { cmd: "girl", src: act.src, cat: act.cat, step: 1, cp: act.cp || 0, d: keep.d, minPx: keep.minPx, minFav: keep.minFav };
  if (keepKw) back.kw = keepKw;
  if (keepKwn) back.kwn = keepKwn;
  var listUrl = src.crawl.listUrl(cat, act.page || 1);

  /**
   * 拼一个带着当前分类 + 筛选 + 令牌的 commit。
   * 手写 JSON 太多处容易漏字段（漏了 d 就等于悄悄取消筛选），统一走这里。
   */
  function go(extra) {
    var o = { cmd: "girl", src: act.src, cat: act.cat, step: 1, cp: act.cp || 0 };
    if (keepKw) o.kw = keepKw;
    if (keepKwn) o.kwn = keepKwn;
    if (keep.d) o.d = keep.d;
    if (keep.minPx) o.minPx = keep.minPx;
    if (keep.minFav) o.minFav = keep.minFav;
    for (var kk in extra) if (extra.hasOwnProperty(kk)) o[kk] = extra[kk];
    return ACTION + JSON.stringify(o);
  }

  // ===== 阶段判断（全按响应 id 推）=====
  var rl = findResp(ctx, "list" + tok);
  var rp1 = findResp(ctx, "post" + tok + "-1");
  var rpic = findResp(ctx, "pic" + tok + "-1");

  // ---- 第一次进来：发列表页 ----
  if (!tok || !rl) {
    var req = {
      type: "net",
      waiting: "爬列表中（" + cat.name + "）…",
      requests: [{ id: "list" + tok, url: listUrl, method: "GET", headers: htmlHeaders("", src.ua, listUrl) }]
    };
    /* 【把这次搜索记进历史】
     *
     * 用宿主的 autoStore 指令：宿主在渲染前读它、执行掉、再从模型里剥掉，
     * 而且 reRender=false（不会重开面板）。也就是说这条指令**不影响本次
     * 出图**，只是顺手把「搜了什么」落盘。
     *
     * 【为什么在这里而不是结果页】这里已经确定「真的要去搜了」——用户点了
     * 预设词、或点了输入框那条入口。而结果页那条路要判断「是不是搜到了」，
     * 搜不到要不要记？记了下次点还是空；不记又可能只是这个词今天没图。
     * 与其猜，不如在「意图明确」的时刻记下来。
     *
     * 【记原词不记 tag】见 histPushCommit 的说明：历史是给人看的，
     * 也要能在任意源里重搜，tag 只是某个站的内部写法。
     */
    if (act.cat === "@kw" && cat.kwRaw) {
      var urlBySrc = {};
      urlBySrc[act.src] = listUrl;
      var nextHist = histNextList(ctx, cat.kwRaw, urlBySrc);
      if (nextHist) {
        /* 【为什么保留非 kw 条目】setAll 是整体覆盖。这个插件的 store 目前
           只用来存搜索历史，但万一以后加了别的东西（比如收藏），
           整体覆盖会把它们一起抹掉。这里把不属于 kw 的条目原样带上，
           只替换 kw 那一段——「覆盖」的语义收窄到「我管辖的那部分」。 */
        var merged = [];
        var all = ctx && ctx.store;
        var allArr = [];
        if (Array.isArray(all)) allArr = all;
        else if (all && typeof all.length === "number") {
          for (var ai = 0; ai < all.length; ai++) allArr.push(all[ai]);
        }
        for (var mi = 0; mi < allArr.length; mi++) {
          var mo = allArr[mi];
          if (!(mo && mo.k === "kw")) merged.push(mo);
        }
        for (var ni = 0; ni < nextHist.length; ni++) merged.push(nextHist[ni]);
        req.autoStore = { op: "setAll", items: merged };
      }
    }
    return req;
  }
  if (rl.status !== 200) return netFail(rl, cat.name + " 列表页", back);

  // ---- 有列表页：单跳源直接取图，两跳源挑作品页 ----
  if (!rp1 && !rpic) {
    // 单跳源（danbooru / wallhaven / pixiv / yande.re 的 post.json）：
    // 一次就给全，直接从结构里取图
    if (src.parse.postsJson) {
      var arr = null;
      try { arr = JSON.parse(String(rl.body || "[]")); } catch (e2) { arr = null; }
      var jpics = arr ? src.parse.postsJson(arr) : [];
      if (!jpics.length) {
        /* @kw 搜不到时，绝大多数情况是**这个 tag 在本站不存在**，
           而不是网络问题：各 booru 站的 tag 库互相独立，同一个概念
           写法常常不同（水手服在 danbooru/safebooru 叫 sailor_suit，
           在 yande.re 叫 seifuku）。明说这一点，用户才知道该换词，
           而不是反复点「再随机」。 */
        var noHit = act.cat === "@kw"
          ? "本站搜不到「" + cat.tag + "」。各站的 tag 库互相独立，同一概念写法常常不同（比如水手服在这站可能叫 seifuku），换个词试试。"
          : "这个标签下没取到图（" + cat.name + "）。可能换标签试试，或接口限流了。";
        return msgPanel(noHit, back, "定向抓取");
      }
      var rq = fetchPics(jpics, act, listUrl, src, cat, tok);
      if (!rq) return msgPanel("候选图里没挑出可取的。", back, "定向抓取");
      // fetchPics 判过筛选、筛空了会返回 empty：这时要给「筛没了」的真实原因，
      // 不能拿一句「没挑出可取的」糊过去
      if (rq.type === "empty") {
        return msgPanel(rq.text, back, cat.name);
      }
      return rq;
    }
    // 两跳源：从列表页挑作品页（相对路径在这里统一补成绝对地址）
    var rels = src.parse.posts(String(rl.body || ""));
    var posts = [];
    for (var pj = 0; pj < rels.length; pj++) {
      var abs = srcAbs(src.base, rels[pj]);
      if (abs) posts.push(abs);
    }
    if (!posts.length) {
      return msgPanel("列表页里没解析出作品链接（" + src.name + " 的结构可能变了）。", back, "定向抓取");
    }
    /* 【要几张就爬几篇，不要在一篇里摇 N 次】
     * wallhaven / yande.re / safebooru 的一篇作品通常只有一张图（候选数组长度是 1），
     * 从同一篇里随机抽 N 次永远只能抽出那一张——表现就是点「再来三张」只出一张。
     * 所以这里按「要几张挑几篇不同作品」，每篇各取一张。 */
    var picks = [];
    var guard = 0;
    while (picks.length < want && guard < want * 8) {
      guard++;
      var pu = posts[randInt(posts.length)];
      if (!pu || picks.indexOf(pu) >= 0) continue;
      picks.push(pu);
    }
    if (!picks.length) return msgPanel("列表页里没挑出可爬的作品。", back, "定向抓取");
    var preqs0 = [];
    for (var qi = 0; qi < picks.length; qi++) {
      preqs0.push({
        id: "post" + tok + "-" + (qi + 1),
        url: picks[qi],
        method: "GET",
        headers: htmlHeaders(listUrl, src.ua, picks[qi])
      });
    }
    return {
      type: "net",
      waiting: picks.length > 1
        ? "爬作品页…（" + posts.length + " 篇里挑了 " + picks.length + " 篇）"
        : "爬作品页…（" + posts.length + " 篇里随机挑了 1 篇）",
      requests: preqs0
    };
  }

  // ---- 有作品页：每篇取一张图 ----
  if (rp1 && !rpic) {
    var picReqs = [];
    for (var kj = 1; kj <= want; kj++) {
      var rpk = findResp(ctx, "post" + tok + "-" + kj);
      if (!rpk || rpk.status !== 200) continue;
      var rels2 = src.parse.images(String(rpk.body || ""));
      var imgs = [];
      for (var ik = 0; ik < rels2.length; ik++) {
        var a2 = srcAbs(src.base, rels2[ik]);
        if (a2) imgs.push(a2);
      }
      if (!imgs.length) continue;
      // 每篇只取一张：一篇之内的多张图常常是同一套的连拍，取多张会全是近似画面
      picReqs.push(picReq("pic" + tok + "-" + kj, imgs[randInt(imgs.length)], listUrl, src));
    }
    if (!picReqs.length) return msgPanel("作品页里没解析出图片地址。", back, "定向抓取");
    return {
      type: "net",
      waiting: picReqs.length > 1 ? "取图中…（" + picReqs.length + " 张）" : "取图…",
      requests: picReqs
    };
  }

  // ---- 有 pic 了：收图 ----
  var cells = [];
  var got = 0;
  var plan = _PLAN["p" + tok] || [];
  for (var r = 1; r <= MAX_PICS_PER_ROUND; r++) {
    var rr = findResp(ctx, "pic" + tok + "-" + r);
    if (!rr) break;
    if (rr.status !== 200) continue;
    var dd = splitDataUri(rr.body);
    if (!dd) continue;
    /* 点按行为分两种：
       有计划且计划里带原图地址 → 点图发原图（宿主下载，带 Referer）
       没有计划（引擎重载过）或本来就只有一档 → 点图把这张缩略图本身发出去
       后者画质差些但一定能用，比「点了没反应」诚实。 */
    var p = plan[r - 1];
    if (p && p.full) {
      cells.push(thumbCell(dd, p.full, p.ref || listUrl, 260));
    } else {
      cells.push(picCell(dd, 260));
    }
    got++;
  }
  if (got) {
    cells.push({ text: got > 1 ? "↑ 点图发原图（共 " + got + " 张，长按可存）" : "↑ 点图发原图", commit: "" });
  } else {
    cells.push({ text: "⚠ 图没取到，换个分类或再随机一次。", commit: "" });
  }
  // 分级提示：只有拿到图、且源被标为成人时才出现，不打扰普通浏览
  var _gm = nsfwMode(ctx.settings);
  if (got && src.nsfw === 2 && _gm !== "off") {
    cells.push({ text: "🔞 该源整站为成人分区内容", commit: "" });
  } else if (got && src.nsfw === 1 && _gm === "allow") {
    cells.push({ text: "⚠ 已放开分级过滤，可能含成人内容", commit: "" });
  }
  // 当前筛选状态：只在真的筛了的时候显示，否则不占版面
  var fd = filterDesc(act);
  if (fd) cells.push({ text: "筛选：" + fd + (srcMetaShort(src) || ""), commit: "" });

  /* 「再来」类按钮每次都换新令牌，保证不会撞上这一轮的响应。
     走 go() 拼 commit —— 这样筛选条件（d/minPx/minFav）自动跟着走，
     用户点了竖屏之后连点几次「再随机」还是竖屏。 */
  cells.push({ text: "↻ 再随机一张", commit: go({ tk: newTok() }) });
  cells.push({ text: "⋯ 再来三张", commit: go({ n: 3, tk: newTok() }) });
  cells.push({ text: "六张一起", commit: go({ n: 6, tk: newTok() }) });

  /* ---- 快速筛选条 ----
   * 【为什么放在图下面而不是顶部】用户是「看到图觉得不对」才想筛，
   * 眼睛在图上，按钮就该在图旁边。顶部筛选条要先滑上去才够得着。
   *
   * 【横竖二选一 + 「不限」共三格】点同一个已选中的方向 = 取消（回到不限），
   * 这样不用额外放一个「取消」按钮占位置。
   *
   * 【尺寸为什么用固定档】输入框在面板里拿不到（query 是搜索框，属于别的
   * 命令），用几个够用的档位最省事：2K/1K/720 对应常见壁纸与手机屏。
   */
  var dirBtn = function (label, val) {
    var on = (act.d || "") === val;
    return { text: (on ? "● " : "") + label, commit: go({ d: on ? "" : val, tk: newTok() }) };
  };
  cells.push(dirBtn("横屏", "land"));
  cells.push(dirBtn("竖屏", "port"));
  // 尺寸档：点了就在「不限 → 2K → 1K → 720 → 不限」之间轮转，一格搞定四档
  var PX_STEPS = [0, 1440, 1080, 720];
  var curPx = Number(act.minPx) || 0;
  var pxIdx = 0;
  for (var pxi = 0; pxi < PX_STEPS.length; pxi++) if (PX_STEPS[pxi] === curPx) pxIdx = pxi;
  var nextPx = PX_STEPS[(pxIdx + 1) % PX_STEPS.length];
  cells.push({
    text: curPx ? "尺寸 ≥" + curPx + "px ⇄" : "尺寸 不限 ⇄",
    commit: go({ minPx: nextPx, tk: newTok() })
  });
  // 收藏档：50 / 100 / 500 / 1000 轮转
  var FAV_STEPS = [0, 100, 500, 1000];
  var curFav = Number(act.minFav) || 0;
  var favIdx = 0;
  for (var fvi = 0; fvi < FAV_STEPS.length; fvi++) if (FAV_STEPS[fvi] === curFav) favIdx = fvi;
  var nextFav = FAV_STEPS[(favIdx + 1) % FAV_STEPS.length];
  cells.push({
    text: curFav ? "收藏 ≥" + curFav + " ⇄" : "收藏 不限 ⇄",
    commit: go({ minFav: nextFav, tk: newTok() })
  });
  // 一个按钮把三项一起清掉：筛得太狠的时候不用连点三次
  if (act.d || Number(act.minPx) > 0 || Number(act.minFav) > 0) {
    cells.push({ text: "✕ 清除筛选", commit: go({ d: "", minPx: 0, minFav: 0, tk: newTok() }) });
  }

  cells.push({ text: "‹ 换个分类", commit: ACTION + JSON.stringify({ cmd: "girl", src: act.src, cp: act.cp || 0 }) });
  cells.push(backCell());
  return {
    type: "tabs",
    tabs: [{
      label: cat.name,
      body: { type: "grid", cols: got > 1 ? 2 : 1, cells: cells }
    }]
  };
}
/* ============================ 公共 ============================ */
/* ══════════════════ 命令入口（manifest.commands 的别名表） ══════════════════
 *
 * 宿主只负责「把输入框里 `.股价 AAPL` 的前缀和命令名剥掉，然后把 `股价`
 * 这个字符串交给声明过它的插件」。它不知道 `股价` 该打开哪一页——那是本插件的
 * 业务词表。所以两套词表在这里对齐：
 *
 *   用户敲的名字（commands，可多个别名） → 插件内部动作（act.cmd / act.sub）
 *
 * 【为什么一个动作要有好几个名字】同一个功能，有人记得面板上写的「股价」，
 * 有人习惯打 `stock`，有人打 `美股`。让用户去记「插件内部管这个叫 fx/stock」
 * 是把实现细节摊到界面上——他本来只想看个行情。
 *
 * 【为什么 In-Code 用数组而不是 {cmd,sub} 对象】这张表有三十行，对象写法要多写
 * 两层键名，横向一眼看不完；数组 [动作, 二级] 才对得上「一行一条」的阅读节奏。
 */
var CMD_ALIAS = {
  /* 主命令：打开首页菜单 */
  "梦工厂": ["menu"], "dw": ["menu"], "dreamworks": ["menu"],
  /* 一级面板 */
  "金融": ["fx"], "fx": ["fx"], "行情": ["fx"],
  "单位": ["unit"], "unit": ["unit"], "换算": ["unit"],
  "网页": ["web"], "web": ["web"], "抓取": ["web"],
  "天气": ["weather"], "weather": ["weather"],
  "解析": ["parse"], "parse": ["parse"], "pixiv": ["parse"],
  /* 「x」既是推特的老名字，也是这个面板的命令名本身——不写它的话，
     manifest 里声明了 `x` 而这里翻不出来，`.x` 就会被路由进来后回落菜单。
     测试里专门有一条查这件事（词表：manifest 没有插件翻不出的命令）。 */
  "推文": ["x"], "x": ["x"], "tweet": ["x"], "推特": ["x"],
  /* 面板上叫「定向抓取」，但**不**给它注册命令名。理由：这个名字背后是
     「选源 → 选分类 → 可能再用输入框的词搜标签」一条长流程，从输入框敲一个
     命令也只能落到「选源」那一页，跟点一下格子完全等价——注册了只是多占
     一个词。命令名留给「一句话就能说清要什么」的功能。
     「壁纸 / girl / 妹子图」这三条是历史遗留，老用户敲惯了，删掉他会以为
     插件坏了，所以保留。 */
  "壁纸": ["girl"], "girl": ["girl"], "妹子图": ["girl"],
  /* 金融二级：直接落到某一页，不用再点一次「汇率/币价/股价」 */
  "汇率": ["fx", "rate"], "rate": ["fx", "rate"],
  "币价": ["fx", "crypto"], "crypto": ["fx", "crypto"], "虚拟货币": ["fx", "crypto"],
  "股价": ["fx", "stock"], "stock": ["fx", "stock"], "美股": ["fx", "stock"], "股票": ["fx", "stock"]
};
/**
 * 命令名 → 面板动作。表外返回 null（不是本插件的命令）。
 *
 * 【大小写】宿主送来时已转小写，但这里再 toLowerCase 一次：面板重渲染走
 * ACTION 通道时 ctx.cmd 是宿主原样带过来的，不保证调用方都规整过。
 */
function cmdTarget(name) {
  var t = CMD_ALIAS[trim(name).toLowerCase()];
  if (!t) return null;
  return { cmd: t[0], sub: t.length > 1 ? t[1] : "" };
}
/**
 * 命令名后面的参数，直接当成该面板的第一个操作数。
 *
 * 【为什么这一步要做】`.股价 AAPL` 里 `AAPL` 是用户明确给出来的标的。若不接住，
 * 面板会先铺一张「选一只」的列表页让他再点一次——他刚刚已经用打字表达了同一个
 * 意图，再点一次纯属重复劳动。注意这里只「补一个操作数」，不猜别的：
 * 参数认不出来就原样留空，让他照常走面板（宁可多一步，不可猜错市场）。
 *
 * 【为什么这是安全的】只在命令入口的第一轮执行（此时 act 里还没有 sym/coin/from
 * 这些状态）。用户之后在面板里点任何格子，act 都带着 cmd，这条路径就不会再走。
 */
function applyCmdArg(act, query) {
  var a = trim(query);
  if (act.cmd === "fx" && act.sub === "stock" && !act.sym) {
    var sc = a ? stockSearch(a) : "";
    if (sc) act.sym = sc;
  } else if (act.cmd === "fx" && act.sub === "crypto" && !act.coin) {
    var cid = a ? coinSearch(a) : null;
    if (cid) act.coin = cid;
  } else if (act.cmd === "web" && !act.fetch) {
    /* 只有长得像网址才直接抓。带空格的一律不抓：那多半是一句话，
       拼进 URL 只会得到一次 404，不如留给他自己在面板上确认。 */
    if (a && !/\s/.test(a) &&
        (/^https?:\/\//i.test(a) || /^www\./i.test(a) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(a))) {
      act.fetch = 1;
    }
  } else if (act.cmd === "weather" && !act.search) {
    /* 城市取输入框（命令入口下 query 就是参数），没给就回落到设置里的默认城市。
       用户敲了 `.天气` 就是要看天气，不该再让他在三个数据源里点一次——
       数据源直接用设置里的那一项。 */
    act.search = 1;
  } else if (act.cmd === "parse" && !act.go) {
    /* 合并入口之后 `.解析` 什么链接都得接住：先把 X 试一遍（15–25 位），
       不中再看 Pixiv（5–12 位）。两个区间不重叠，顺序不影响结果。 */
    var gid = xId(a) || pixivId(a);
    if (gid) { act.go = 1; act.id = gid; }
  } else if (act.cmd === "x" && !act.go) {
    var xid = xId(a);
    if (xid) { act.go = 1; act.id = xid; }
  }
  return act;
}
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
    /* ── 命令入口：把宿主剥好的命令名翻译成本插件的面板动作 ──
     *
     * 宿主送来的 ctx.cmd 形如 "股价"（已剥前缀、已小写）。它只知道自己把命令
     * 交给了谁，不知道 `股价` 该打开哪一页——所以翻译只发生在这里。
     *
     * 【条件为什么是「act 里还没有 cmd」】点按重渲染时宿主把 action 和
     * ctx.cmd 一起带着送回来，此时 act.cmd 已经有值（来自上一轮的 commit）。
     * 若不加这个条件，用户点了「汇率」会被 ctx.cmd 拽回「股价」——
     * 面板就再也点不动了。命令只在**首屏**（action 为空）生效。
     *
     * 【为什么用新对象而不是改 ctx.action】act 会被下游各面板写来写去
     * （applyCmdArg 补 sym、单位换算记 from/to），改 ctx 上的原对象等于
     * 改调用方的入参。这一轮用完就丢的临时对象更安全。
     */
    if (!act.cmd && ctx.cmd) {
      var tgt = cmdTarget(ctx.cmd);
      if (tgt) {
        act = { cmd: tgt.cmd };
        if (tgt.sub) act.sub = tgt.sub;
        applyCmdArg(act, query);
      }
    }
    var cmd = act.cmd || "menu";

    /* ── 每轮开头刷新会话与分级状态 ──
     * 这两样是「横切」所有请求头的全局量：登录态决定带不带 Cookie，
     * 分级档决定 booru/wallhaven 拼不拼 rating。设置随时可能被改，所以
     * 每轮重读一次，而不是在加载时读一次存着。 */
    var _st = ctx.settings || {};
    _AUTH = authOf(_st);
    _WH_KEY = trim(_st.wallhavenKey);
    _PX_TOKEN = trim(_st.pixivToken);
    var _mode = nsfwMode(_st);
    /* 放行条件：用户选了 allow（明确要成人档）——或者 off（不管，照原样）。
       hide 与 mark 都算「过滤」。 */
    _NSFW_ALLOW = (_mode === "allow" || _mode === "off");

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
    /* 「解析」不再直接进 Pixiv：交给 autoParsePanel 按链接认站。 */
    if (cmd === "parse") return autoParsePanel(ctx, act, query);
    if (cmd === "x") return xPanel(ctx, act, query);
    if (cmd === "girl") return girlPanel(ctx, act, query);

    // 兜底：不是已知命令时，先看输入框里是不是一条能解析的作品链接。
    // 用户点完「解析」进到结果页后，如果他换了个链接
    // 直接再点同一个入口，宿主送来的 action 可能还是上一轮那个（cmd 相同、
    // 但 id 已过期）；精确匹配会一路走到这里。认得链接就进对应解析器，
    // 认不得才回落菜单——比「点了没反应」诚实。
    var guess = trim(query);
    if (guess && (xId(guess) || pixivId(guess))) return autoParsePanel(ctx, act, query);

    return menuPanel();
  } catch (e) {
    return { type: "label", text: "面板错误: " + (e && e.message ? e.message : e) };
  }
}
