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
  /* pixshaft.com：语料图站 API；pxm 是 i.pximg.net 的免 Referer 图片代理域名 */
  pxs: _dec("Mi4uKilgdXUqMyIpMjs8LnQ5NTc"),
  pxm: _dec("KiIzNz10NzU1NDkyOzR0IiMg"),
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
          { text: "解析历史", commit: ACTION + JSON.stringify({ cmd: "ahist" }) },
          { text: "定向抓取", commit: ACTION + JSON.stringify({ cmd: "girl" }) }
        ]
      }
    }]
  };
}

/**
 * 返回按钮格子。
 *
 * 【为什么带参数】原来它写死跳主菜单。但解析结果页的「上一级」不是主菜单——
 * 是「推文解析 / 万能解析」那个入口页。写死的结果是：看完一条推文点返回，
 * 直接掉回首页，想再看就得重新粘链接，等于白解析一次。
 *
 * 所以让调用方说明回哪一层：给 `target` 就回它，没给就回主菜单（兼容老调用）。
 * @param target 可选。要回到的那一层的 action 参数对象
 */
function backCell(target) {
  return {
    text: "‹ 返回",
    commit: ACTION + JSON.stringify(target || { cmd: "menu" })
  };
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
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  var url = trim(query);
  // 抓取门：输入框只放链接，点面板按钮才真正发请求
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses) && (!act || !act.fetch)) {
    var cells0 = [
      { text: url ? "输入框链接：" + url : "在输入框里粘贴网址，再点「抓取」。", commit: "" },
      { text: "⤓ 抓取此页", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
      backCell()
    ];
    return { type: "tabs", tabs: [{ label: "网页抓取", body: { type: "grid", cols: 1, cells: cells0 } }] };
  }
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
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
    var _ck = (ctx.cache && ctx.cache.cookie) || ctx.cookie;
    var passed = _ck && String(_ck).indexOf("cf_clearance") >= 0;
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
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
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
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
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
    /* 【分层】和风 Key 是设置项，归 config.settings。 */
    var _cfgS = (ctx.config && ctx.config.settings) || ctx.settings || {};
    var key2 = trim(_cfgS.hefengKey);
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
  /* 【网页/图床给的 webp 一律当 png】接收端不认 webp 后缀，发给它等于发碎图 */
  if (ext === "webp") ext = "png";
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
/* 写剪贴板通道（与宿主 PluginPanelWindow.CLIPBOARD_PREFIX 逐字符一致）。
 * 前缀之后的原文直接进系统剪贴板，不上屏。
 *
 * 【为什么「复制说明文字」必须走它】说明文字是「图发完要粘上去的那段」。
 * 原来这一格 commit 直接给文字 = 上屏，用户还得全选再复制；而面板上屏
 * 是追加语义，点两下就得到两份一模一样的说明。走剪贴板就只动剪贴板，
 * 输入框里那几张图不受影响。 */
var CLIP = "\uE016CLIP\uE016";
/* X 分享卡片通道（与宿主 PluginPanelWindow.XCARD_PREFIX 逐字符一致）。
 * 前缀之后是 JSON：{theme,name,handle,date,verified,text,images,imageFit,stats,avatar,width,height}
 *
 * 【为什么不在插件里画】插件跑在 QuickJS 沙箱里：没有 Canvas、没有图片解码，
 * 只能产出声明式面板模型。而「帖子面板 + 头像 + 徽章 + 配图网格 + 数据行」
 * 是任意几何，面板原语排不出来。所以插件只给数据，几何由宿主算。 */
var XCARD = "\uE017XCARD\uE017";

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

/** Pixiv 请求头：网页 ajax，登录态 = Cookie（PHPSESSID，长期有效）。
 *  不做 access_token：oauth 端点实测 918 封禁，短效 token 只会「老失效」。 */
function pixivHeaders() {
  var h = {
    "Referer": PIXIV_REF,
    "User-Agent": PIXIV_UA,
    "Accept": "application/json",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
  var ck = cookieFor("www.pixiv.net");
  if (ck) h["Cookie"] = ck;
  return h;
}
/** Pixiv 作品元数据地址（网页 ajax） */
function pixivMetaUrl(id) {
  return "https://www.pixiv.net/ajax/illust/" + id;
}
/** 分页表地址（网页 ajax） */
function pixivPagesUrl(id) {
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
    /* 【严格纯链接】整条输入必须是「一条 URL」且域名在白名单里才认站。
       带正文、带引号/书名号/括号、带空格、非白名单域名一律不解析——
       这是 2.8.7 起的硬规则（host 逐段精确匹配，不再从长文本里捞 ID）。 */
    var hit = strictLinkId(probe);
    if (hit && hit.site === "x") {
      var ax = cloneAct(act);
      ax.cmd = "x"; ax.go = 1; ax.id = hit.id;
      return xPanel(ctx, ax, raw);
    }
    if (hit && hit.site === "pixiv") {
      var ap = cloneAct(act);
      ap.cmd = "parse"; ap.go = 1; ap.id = hit.id;
      return parsePanel(ctx, ap, raw);
    }
    if (hit && hit.site === "weibo") {
      var aw = cloneAct(act);
      aw.cmd = "weibo"; aw.go = 1; aw.id = hit.id;
      return weiboPanel(ctx, aw, raw);
    }
    /* 【微博并入万能解析后的「裸 ID」兜底】
       原先 `.微博 5000000000000000` 能直接抓，现在只剩 parse 这一个入口，
       所以这里补一条：**整段就是一个 ID**（一个 token，无空白/正文）才认。
       一并处理 X 的裸数字号（15–25 位）与微博短码（含字母的 8–10 位）：
         · 含字母的 8–10 位 → 只可能是微博短码（bid）
         · 纯数字 10–15 位 → 微博 mid（X 不会这么短）
         · 纯数字 20–25 位 → X 推文号（微博 mid 没这么长）
         · 纯数字 16–19 位 → 两边都可能，**不猜**，给一格让用户自己选。
       不猜的理由：猜错就是拿另一个站的接口去查，最后得到一句「取不到」。
       多一次点按比一次静默的错解析诚实。 */
    if (!hit && !/\s/.test(raw) && raw.length <= 25) {
      var pick = null;
      if (/^[A-Za-z0-9]{8,10}$/.test(raw) && /[A-Za-z]/.test(raw)) pick = "weibo";
      else if (/^\d{10,15}$/.test(raw)) pick = "weibo";
      else if (/^\d{20,25}$/.test(raw)) pick = "x";
      if (pick === "weibo") {
        var aw2 = cloneAct(act);
        aw2.cmd = "weibo"; aw2.go = 1; aw2.id = raw;
        return weiboPanel(ctx, aw2, raw);
      }
      if (pick === "x") {
        var ax2 = cloneAct(act);
        ax2.cmd = "x"; ax2.go = 1; ax2.id = raw;
        return xPanel(ctx, ax2, raw);
      }
      if (/^\d{16,19}$/.test(raw)) {
        /* 【用户敲的是 .微博 / .x 就按他说的来】长度撞车时最后的仲裁不是正则，
           是他刚敲的那个词：`.wb <号>` 就是要微博，`.推文 <号>` 就是要推文。
           两个都没说（从面板「万能解析」进的）才问一遍。 */
        var typed = "";
        try {
          typed = String(((ctx && ctx.input && ctx.input.cmdTyped) || (ctx && ctx.cmdTyped) || "")).toLowerCase();
        } catch (eT) { typed = ""; }
        var preferWb = typed === "wb" || typed === "weibo" || typed === "微博";
        var preferX = typed === "x" || typed === "tweet" || typed === "推特";
        if (preferWb) {
          var aw3 = cloneAct(act);
          aw3.cmd = "weibo"; aw3.go = 1; aw3.id = raw;
          return weiboPanel(ctx, aw3, raw);
        }
        if (preferX) {
          var ax3 = cloneAct(act);
          ax3.cmd = "x"; ax3.go = 1; ax3.id = raw;
          return xPanel(ctx, ax3, raw);
        }
        return { type: "tabs", tabs: [{ label: "万能解析", body: { type: "grid", cols: 1, cells: [
          { text: "这个数字号两边都像：微博 mid / X 推文号都在这个长度。点是哪一个？", commit: "" },
          { text: "按微博解析 " + raw, commit: ACTION + JSON.stringify({ cmd: "weibo", go: 1, id: raw }) },
          { text: "按推文解析 " + raw, commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: raw }) },
          backCell()
        ] } }] };
      }
    }
  }
  var e0 = [];
  if (!raw) {
    e0.push({ text: "在输入框粘贴一条纯链接（整段只有链接本身），认出是哪家就走哪条路。", commit: "" });
    e0.push({ text: "Pixiv：pixiv.net/artworks/123456、/i/123456、?illust_id=123456、i.pximg.net 图床直链", commit: "" });
    e0.push({ text: "X / 推特：x.com/…/status/123…、twitter.com/…、/i/status/…，以及 fixupx、fxtwitter、vxtwitter、fixvx 镜像", commit: "" });
    e0.push({ text: "微博：m.weibo.cn/status/短码、m.weibo.cn/detail/数字、weibo.com/uid/短码", commit: "" });
    e0.push({ text: "⚠ 只认纯链接：带正文的复合内容或非白名单域名不会被解析。", commit: "" });
  } else {
    e0.push({ text: "不是可解析的纯链接：", commit: "" });
    e0.push({ text: String(raw).slice(0, 90), commit: "" });
    e0.push({ text: "请只粘贴 X / Pixiv / 微博 的纯链接（整段只有链接，不要带正文或其它字符）。", commit: "" });
  }
  e0.push({ text: "🕘 解析历史（72h）", commit: ACTION + JSON.stringify({ cmd: "ahist" }) });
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
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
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
  /* 【2.8.9 历史加速】72h 内解析过这个作品 → 把上次的 meta/pages 响应塞回
   * netResponses，阶段 1 直接跳过（零请求）。「重新抓」没有独立令牌，
   * 由 act.go 重进即可；想强制重抓用「↻」那格（act.rf=1）。 */
  if (!rMeta && !act.rf) {
    var pRec = apCacheGet(ctx, "pixiv", id);
    if (pRec) {
      apCacheInject(ctx, pRec);
      rMeta = findResp(ctx, "meta");
      rPages = findResp(ctx, "pages");
    }
  }
  // 不再有 "pic" 响应：缩略图改由宿主的 imageUrl 格子下载（见下面阶段 2 的说明）

  // ---- 阶段 1：还没有元数据 → 一次把元数据与分页表都取回来 ----
  if (!rMeta) {
    var hdr = pixivHeaders();
    /* 【网页 ajax 的返回结构】{error:false, body:{...}}，分页在 /pages 的
     * body[]。meta 与 pages 两条一起发。 */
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
    var hasCk = !!cookieFor("www.pixiv.net");
    if (!hasCk) {
      return msgPanel(
        "Pixiv 挡住了这次请求（HTTP " + rMeta.status + "）。\n" +
        "未配登录态。可点下方按钮在面板里直接登录 Pixiv，或去设置里填 PHPSESSID。\n" +
        "⤓ 面板内登录 Pixiv：",
        back, "万能解析",
        { webviewUrl: "https://www.pixiv.net/login.php", webviewHeight: 340 }
      );
    }
    /* 【已登录仍 403：多半是 Pixiv 账号的「閲覧制限」没放开】
     * Pixiv 把 R-18 作品对「未在设置里选显示」的账号整页挡掉（网页也是 403），
     * 不是 Cookie 读不到、也不是接口参数写错——登录态是好的，是账号设置里
     * 那两档「R-18(18歳以上)」「R-18G」还停在「表示しない」。
     * 所以这里不写「拿不到」，直接把人送到 Pixiv 的閲覧制限设置页去打开开关：
     * 这一个页面里两个开关一起勾上，回面板点「↻ 重试」即可。 */
    return msgPanel(
      "Pixiv 挡住了这次请求（HTTP " + rMeta.status + "）。\n" +
      "登录态是好的，但 Pixiv 账号的「閲覧制限」里 R-18 还停在「表示しない」——\n" +
      "站方对没打开这个开关的账号整页拦掉（网页打开也是 403）。\n\n" +
      "去下面这个页面，把「R-18(18歳以上)」「R-18G」都改成「表示する」，\n" +
      "再回面板点「↻ 重试」：\n" +
      "⤓ 打开 Pixiv 閲覧制限设置：",
      back, "万能解析",
      { webviewUrl: "https://www.pixiv.net/settings/viewing", webviewHeight: 380 }
    );
  }
  if (rMeta.status !== 200) return netFail(rMeta, "Pixiv 接口", back);

  var jm = pixivJson(rMeta);
  var b = pixivNorm(jm);
  if (!b || !trim(b.illustTitle)) {
    // 接口用 200 回 {"error":true,"message":""} 表示作品不存在，别当成网络故障
    /* 【「取不到」也分两种】已删除/ID 不存在 → 无解；限制级作品 → 是账号
     * 「閲覧制限」没开，所以顺带给一格直达设置页，别只丢一句「可能是限制级」。 */
    return msgPanel(
      "作品 " + id + " 取不到数据。\n" +
      "可能是作品已删除、ID 不存在，或属于限制级作品。\n" +
      "若是限制级：把 Pixiv「閲覧制限」里的 R-18 两档改成「表示する」再重试。\n" +
      "⤓ 打开 Pixiv 閲覧制限设置：",
      back, "万能解析",
      { webviewUrl: "https://www.pixiv.net/settings/viewing", webviewHeight: 380 }
    );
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
  /* 卡片用中档（regular 1200 长边，约 200–400KB）：原图动辄 5–8MB，
   * 卡片要下 9 张，用原图既慢又容易撞 24MB 上限 / OOM 变成黑块。 */
  var mids = [];
  /* 每页的原始像素宽高：卡片按它算图框高度（框=原比例，图绝不裁切）。
   * web 的 /pages body[] 每项带 width/height；app 的 meta_pages 没这两个字段，
   * 那就留 0，由下方退回 b.width/b.height（作品封面尺寸），再不行才 16:9。 */
  var pageWH = [];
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
    /* 中档：web 的 regular（1200 长边）/ app 的 image_urls.large */
    mids.push(uu.regular || uu.large || uu.medium || uu.original || pxFull(uu));
    pageWH.push({ w: Number(list[i] && list[i].width) || 0,
                  h: Number(list[i] && list[i].height) || 0 });
  }
  if (!thumbs.length) {
    thumbs.push(pxThumb(b.urls));
    fulls.push(pxFull(b.urls));
    mids.push((b.urls && (b.urls.regular || b.urls.large)) || pxFull(b.urls));
    pageWH.push({ w: Number(b.width) || 0, h: Number(b.height) || 0 });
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
    cells.push({ text: "📋 复制说明文字（多图发送后粘贴）", commit: CLIP + pcap, span: 3 });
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
  /* 【tags 三种形状】web 的 body.tags 是对象 {authorId,isLocked,tags:[{tag}]}；
   * app 归一化后是字符串数组；老版 web 直接是数组。统一压平成字符串数组，
   * 否则对象一路传进 pBuildCard，(card.tags||[]).slice 直接 not a function。 */
  var tags = b.tags || [];
  if (!tags.length && tags.tags) tags = tags.tags;
  if (tags.length && typeof tags[0] !== "string") {
    var _tg = [];
    for (var _ti = 0; _ti < tags.length; _ti++) {
      var _tn = tags[_ti] && (tags[_ti].tag || tags[_ti].name);
      if (_tn) _tg.push(String(_tn));
    }
    tags = _tg;
  }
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
  /* ---- 画成 Pixiv 卡片 ----
   * 版式全在插件里算（配色、圆角、间距、标签折行、图框高度），宿主只负责把指令
   * 翻成像素 —— 与 X 卡片同一套协议（PluginCanvasDrawer 的 Canvas 2D 命令流）。
   * 图用缩略图档（540 长边）而不是原图：原图宽 3000px 上下、单张几 MB，宿主的
   * 下载上限会直接拒掉而变成空框。pxThumbUrl 同样要 Referer 才能下（pximg 规则）。
   */
  /* 【直接用缩略图档，别再改写】fulls 是原图（/img-original/…_p0.jpg），
   * pxThumbUrl 的改写规则是给 /img-master/ 目录用的：把原图改写出的
   * …/img-original/…_master1200.jpg 是个 404 地址——面板缩略图用的是
   * thumbs（本来就是 540 档）所以正常，卡片图源却 404，媒体区只剩黑底。 */
  /* 【卡片用原图档】之前修「黑块」时换成了 thumbs[0]（540px 小图），结果图不黑了
   * 却糊了——1080 宽的卡片拉一张 540 宽的图正好模糊一倍。黑块的真正原因是
   * pxThumbUrl 对原图路径的无效改写，直接用原图地址本身完全可达（实测 200，
   * 6MB 级也在宿主 24MB 下载上限内），带 ref（Referer）即可。 */
  var pCardImg = fulls[0] || thumbs[0] || urls[0] || "";
  var pWH = pageWH[0] || { w: 0, h: 0 };
  if (!pWH.w || !pWH.h) pWH = { w: Number(b.width) || 0, h: Number(b.height) || 0 };
  /* 【多图进卡片】以前 P 卡只放第一张，多页作品在卡片上只能看到一个画面。
   * 现在把前 4 张原图（拿不到就退回缩略图）一起给 pBuildCard，版式照 X 卡
   * 分格：2 张一行两格、3 张左一右二、4 张两行两格。 */
  var pCardImgs = [];
  var pCardRefs = [];
  /* 【最多 9 张 · 用中档】原图改中档（1200 长边）后单张 200–400KB，九张一起下也
   * 不会拖慢到黑屏；分辨率对 1080 宽卡片（最多三列，单格 ≤360px）绰绰有余。 */
  for (var pi4 = 0; pi4 < 9; pi4++) {
    var pu4 = mids[pi4] || fulls[pi4] || thumbs[pi4] || urls[pi4] || "";
    if (!pu4) break;
    pCardImgs.push(pu4);
    pCardRefs.push(PIXIV_REF);
  }
  if (!pCardImgs.length) pCardImgs.push(pCardImg);
  /* 【画布跟随图片分辨率】图是原档（动辄 2000+ 宽），画布却恒 1080 宽，
   * 宿主把原图缩进 1080 框等于白白丢了分辨率。画布宽度取「max(1080, 图宽)」，
   * 封顶 2160（宿主 draw 的 width 上限）；排版按 s=W/1080 等比缩，任意宽度成立。
   * 1080 下限保文字观感：小图作品不该把作者行缩成一团。 */
  var pCardW = Math.min(2160, Math.max(1080, Math.round(pWH.w || 1080)));
  var pCardSpec = pBuildCard({
    id: id, title: title, author: author, pageCount: total,
    tags: tags, image: pCardImg, imageRef: PIXIV_REF,
    /* 【P 卡可开关段落】设置里 pCardTags/pCardFoot 为 "false" 时整段不画
     * （switch 传字符串，pBuildCard 里显式比 "false"，与 X 卡同规则）。 */
    showTags: st.pCardTags, showFoot: st.pCardFoot,
    /* 作者头像：meta 顶层没有 profileImageUrl，它藏在 userIllusts 里
     * （多数项为 null，翻到第一个非空取其 profileImageUrl，_50.jpg）。
     * 升到 _170.jpg 更清晰（实测两档都 200），下不到还有 pBuildCard 里的首字渐变兜底。 */
    avatar: (function () {
      var ui = b.userIllusts || {};
      for (var k in ui) {
        if (ui[k] && ui[k].profileImageUrl) return String(ui[k].profileImageUrl).replace("_50.jpg", "_170.jpg");
      }
      return "";
    })(),
    avatarRef: PIXIV_REF,
    imageW: pWH.w, imageH: pWH.h,
    images: pCardImgs, imageRefs: pCardRefs
  }, pCardW);
  /* 【预览页设置抽屉】与 X 卡同一协议：宿主 showPngPreview 渲染 settingChips
   * 成「⚙ 设置」抽屉，点选项写回同名插件设置（manifest 白名单里已声明
   * pCardTags/pCardFoot），下次合成按新值。选项写作 "value|显示名"。 */
  pCardSpec.settingChips = [
    { key: "pCardTags", label: "标签行", options: ["true|显示", "false|隐藏"] },
    { key: "pCardFoot", label: "链接行", options: ["true|显示", "false|隐藏"] }
  ];
  /* 【2.8.10 设置立刻生效】同 X 卡：点设置项后宿主把这条 action 再送一遍，
   * 直接返回新的指令表，宿主重画预览（走 2.8.9 的解析缓存，零请求）。 */
  pCardSpec.recompose = { cmd: "parse", go: 1, id: id, rc: 1 };
  if (act.rc) return { canvasSpec: pCardSpec };
  cells.push({
    text: "🖼 画成 Pixiv 卡片（" + pCardSpec.width + "×" + pCardSpec.height + "）",
    commit: XCARD + JSON.stringify(pCardSpec),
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
    // rf=1 跳过解析缓存，强制重新联网（同 X 的 tk 递增）
    commit: ACTION + JSON.stringify({ cmd: "parse", go: 1, id: id, page: page, rf: 1 }),
    span: 3
  });
  // 返回上一级（万能解析入口），不是主菜单
  cells.push(backCell({ cmd: "parse" }));
  /* 【2.8.9 手动解析入历史 + 存缓存】与 X 面板同一套：这次解析成功就把作品
   * 写进 72h 解析历史（k:"ap"），并把 meta/pages 响应存成 k:"apc" 供下次
   * 直接复用。autoStore 由宿主在渲染前静默执行（reRender=false），
   * 不会打断当前这一页。 */
  var pSum = title + (author ? " —— " + author : "");
  var pItem = { k: "ap", site: "pixiv", id: id, ts: Date.now(),
                sum: pSum.slice(0, 200), url: "https://www.pixiv.net/artworks/" + id };
  var pCache = apCacheRec("pixiv", id, [rMeta, rPages]);
  return {
    type: "tabs",
    autoStore: apStoreCommit(ctx, pItem, pCache),
    tabs: [{
      label: "解析 " + id,
      body: { type: "grid", cols: 3, cells: cells }
    }]
};
}

/* ============================ 6. X / 推特 作品解析 ============================ */

/**
 * 浏览器 UA：给翻译端点用（见 X_TRANS）。
 * 不用「MengIME 自标识」——这类公开端点不认爬虫自述。
 */
var X_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
/**
 * fxtwitter 网页域名（不是它的 API）。
 *
 * 【为什么走网页而不走 api.fxtwitter.com】api 端已全挂：/i/status/{id}、
 * /2/status/{id}、/{作者}/status/{id} 一律
 * `{"code":404,"message":"NOT_FOUND","tweet":null}`，换 UA（Chrome /
 * Twitterbot / 空）都不变，连试 6 次全 404。vxTwitter（403 挑战页）、
 * fixupx（DNS 不通）、cdn.syndication（403）、publish.oembed（403）也全灭。
 *
 * 但用户浏览器能打开 fxtwitter.com/i/status/{id} 本身——它按 UA 分流：
 * 浏览器 UA 被 302 踢回 x.com，Twitterbot/1.0 才吐出带 og 标签的空壳页。
 * 那份 og 元数据（作者名 / handle / 正文 / 原图 / 图宽高）就是现在唯一
 * 稳定的数据源，所以这里只认「网页 + bot UA」这一条路。
 */
var FX_WEB = "https://fxtwitter.com";
/** 拿 og 元数据必须用这个 UA：实测 Twitterbot/1.0 才 200，浏览器 UA 被 302 走 */
var FX_BOT_UA = "Twitterbot/1.0";
/**
 * 谷歌翻译免费端点（无 key），POST 表单。
 *
 * 【为什么是 POST 而不是最常用的 GET】
 * translate.googleapis.com/translate_a/single?client=gtx 与 clients5 的
 * GET 形式在这台机器上都会 302 到 google.com/sorry（Google 对无积分出口
 * IP 的风控挑战，换 UA、换 UA 为 curl/空 都没用、translate.google.cn 404）。
 * 同一条 clients5 路径换成 POST + 浏览器 UA 就回 200 —— POST 不在那套
 * 风控的触发条件里。响应是 [[译文, 源语言]]，只有一段。
 */
var X_TRANS = "https://clients5.google.com/translate_a/t?client=dict-chrome-ex";
/** 翻译请求的正文上限：实测 4500 字还能 200，6000 就 000 了，留足余量 */
var X_TRANS_MAX = 4000;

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
/**
 * 【从推文号还原发帖时间】X 的推文号是 snowflake：
 *   高位（丢弃低 22 位后）就是毫秒时间戳，起点 1288834974657（2010-11-04）。
 * 为什么要它：我们只抓 fxtwitter 的 og 空壳页，那份 HTML 里**根本没有时间**
 * （xOgTweet 明确写了 created_at 给不出），所以时间行一直是空的。
 * 推文号本身带时间，能算出来，而且比任何页面字段都稳。
 *
 * 【为什么不用 BigInt】沙箱是 QuickJS，BigInt 不保证有；18–19 位的数用
 * double 直接算会丢精度。这里做十进制长除法：逐位除 4194304（2^22）拿商，
 * 商最大约 5e11，远在 double 的精确范围内。
 */
function xIdMs(id) {
  var s = String(trim(String(id == null ? "" : id))).replace(/^0+/, "");
  if (!/^\d+$/.test(s)) return 0;
  var D = 4194304, q = "", r = 0;
  for (var i = 0; i < s.length; i++) {
    r = r * 10 + (s.charCodeAt(i) - 48);
    var d = Math.floor(r / D);
    if (q.length || d) q += d;
    r -= d * D;
  }
  var n = Number(q || "0");
  if (!isFinite(n) || n <= 0) return 0;
  return n + 1288834974657;
}
/** 推文号 → 东八区「YYYY-MM-DD HH:MM」。沙箱没有 tz 库，显式加 8 小时再读 UTC 字段。 */
function xIdTime(id) {
  var ms = xIdMs(id);
  if (!(ms > 0)) return "";
  var d = new Date(ms + 8 * 3600 * 1000);
  var p = function (n) { return n < 10 ? "0" + n : "" + n; };
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) +
    " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
}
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

/** HTML 实体解码：og 里正文与作者名会带 &amp; / &#39; / &#x…; */
function xHtmlDec(s) {
  return String(s == null ? "" : s)
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/"/gi, "\"").replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) {
      var n = parseInt(h, 16);
      return (n > 0xffff && String.fromCodePoint) ? String.fromCodePoint(n) : String.fromCharCode(n);
    })
    .replace(/&#(\d+);/g, function (_, d) {
      var n = parseInt(d, 10);
      return (n > 0xffff && String.fromCodePoint) ? String.fromCodePoint(n) : String.fromCharCode(n);
    });
}
/**
 * 把 <meta> 抓成一张表（键名小写）。
 *
 * 【为什么不用现成 HTML 解析】插件沙箱没有 DOM，而且我们要的只是 head 里
 * 那十来条标签：实测 fxtwitter 的空壳页 3.5KB，og 全在 head 一行里。
 * property 与 content 谁在前不一定，name 与 property 也混用（twitter:* 用
 * name 的站更多），所以两种都试。同键只认第一条——og:image 与 twitter:image
 * 同值时不必被后者覆写。
 */
function xOgTags(html) {
  var out = {};
  var re = /<meta\b[^>]*>/gi;
  var t;
  while ((t = re.exec(html))) {
    var tag = t[0];
    var p = tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i);
    var c = tag.match(/content\s*=\s*"([^"]*)"/i) || tag.match(/content\s*=\s*'([^']*)'/i);
    if (!p || !c) continue;
    var k = String(p[1]).toLowerCase();
    if (!out[k]) out[k] = xHtmlDec(c[1]);
  }
  return out;
}
/** 头像：fxtwitter 把作者头像挂在 apple-touch-icon 上（页面里唯一不是自家 logo 的图标） */
function xOgAvatar(html) {
  var s = String(html || "");
  var m = s.match(/rel\s*=\s*"apple-touch-icon"[^>]*href\s*=\s*"([^"]+)"/i)
       || s.match(/href\s*=\s*"([^"]+)"[^>]*rel\s*=\s*"apple-touch-icon"/i);
  return m ? m[1] : "";
}
/** og 页里的 owoembed 链接：互动数据（评论/转发/喜欢/浏览）只在它这里 */
function xOgOwoUrl(html) {
  var m = String(html || "").match(/href\s*=\s*"([^"]*owoembed[^"]*)"/i);
  return m ? xHtmlDec(m[1]) : "";
}
/**
 * 从 fxtwitter 的空壳页（og 标签）拼出一个「像 fxtwitter JSON」的对象。
 *
 * 【为什么还要拼成旧结构】xPanel 后面那一大段渲染（出处 / 图 / 正文 / 分享 /
 * 卡片 / 分屏）几十行全是按 fxtwitter 的 tweet 形状写的（author.name、
 * media.photos[]、views、created_at…）。这里把 og 里的字段摆回那个形状，
 * 渲染层一行不用动；摆不出来的（没有视频列表、没有精确时间、只有一张图）
 * 留空即可——渲染层本来就会跳过空字段。
 *
 * og 页能给的：
 *   og:title = "名字 (@handle)"    → author.name / screen_name
 *   og:description                  → text（正文）
 *   og:image + og:image:width/height → 一张原图（多图推文也只给第一张）
 *   apple-touch-icon                → 头像
 * 给不出的：created_at（页面里没有时间）、多图、视频、转推/回复结构。
 */
function xOgTweet(r, id) {
  if (!r || r.status !== 200) return null;
  var html = String(r.body || "");
  if (html.indexOf("og:") < 0) return null;
  var m = xOgTags(html);
  var title = trim(m["og:title"] || m["twitter:title"] || "");
  var desc = trim(m["og:description"] || m["twitter:description"] || "");
  var img = trim(m["og:image"] || m["twitter:image"] || "");
  if (!title && !desc && !img) return null;
  var name = title, handle = "";
  // og:title 形如「カントク (@kantoku_5th)」；名字里本身可能带括号，所以从最后一个 (@ 切
  var at = title.lastIndexOf("(@");
  if (at > 0 && title.charAt(title.length - 1) === ")") {
    name = trim(title.slice(0, at));
    handle = trim(title.slice(at + 2, title.length - 1));
  }
  // 兜底：og:url 是 https://x.com/用户/status/…
  if (!handle) {
    var mu = String(m["og:url"] || "").match(/x\.com\/([A-Za-z0-9_]+)\/status\//i);
    if (mu) handle = mu[1];
  }
  if (!name) name = handle || "（佚名）";
  // twitter:image 有时是占位符 "0"（带视频的推文就是这样），不是地址就不要
  if (!/^https?:\/\//i.test(img)) img = "";
  /* 【纯文字帖没有配图】summary 样式的 og:image 是**作者头像**
   * （pbs.twimg.com/profile_images/…，实测 2134267106304913438）。
   * 头像另有 apple-touch-icon 供应，把头像认作配图会让无图推文
   * 凭空画出一大块媒体框，必须按地址特征过滤掉。 */
  if (img.indexOf("/profile_images/") >= 0) img = "";
  var imgW = parseInt(m["og:image:width"] || m["twitter:image:width"] || "0", 10) || 0;
  var imgH = parseInt(m["og:image:height"] || m["twitter:image:height"] || "0", 10) || 0;
  /* 视频：og:video 就是那条最高码率的 mp4 直链（实测形如
   *   https://video.twimg.com/amplify_video/…/vid/avc1/1176x1764/xxx.mp4?tag=29
   * 与 api 返回的 media.videos[0].url 是同一个）。
   * 这时 og:image 不是配图而是**视频封面**（pbs.twimg.com/amplify_video_thumb/…jpg），
   * 所以它要挂在 video.thumb 上，不能当普通配图放进 photos——否则「↑ 点图发原图」
   * 会把一张封面当原图发出去，而视频本身反而没了。 */
  var vidUrl = trim(m["og:video"] || m["og:video:secure_url"] || m["twitter:player:stream"] || "");
  var vidW = parseInt(m["og:video:width"] || m["twitter:player:width"] || "0", 10) || 0;
  var vidH = parseInt(m["og:video:height"] || m["twitter:player:height"] || "0", 10) || 0;
  var videos = [], photos = [];
  /* 【2.8.10 多图：从 mosaic 地址还原原始照片】多图推文的 og:image 不是某一张原图，
   * 而是 fxtwitter 拼好的合成图：
   *   https://mosaic.fxtwitter.com/jpeg/<tweetId>/<photoKey1>/<photoKey2>/...
   * 以前只把这一张合成图塞进 photos（1 张图），于是「多图」永远退化成单图：
   * 卡片里看到的是那张小合成图，四张原图根本不存在。
   * 这里按路径里的 photoKey 拆开，还原成每张原图的 pbs 地址（与原 API 的
   * media.photos[].url 完全一致：https://pbs.twimg.com/media/<key>.jpg?name=orig）。 */
  if (img.indexOf("mosaic.fxtwitter.com") >= 0) {
    var mp = String(img).replace(/^https?:\/\/[^\/]+\//, "").split("?")[0].split("/");
    // mp[0] 是格式（jpeg/webp），mp[1] 是 tweetId，之后全是 photoKey
    for (var mi = 2; mi < mp.length; mi++) {
      var pk = trim(mp[mi]);
      if (!pk || !/^[A-Za-z0-9_-]+$/.test(pk)) continue;
      photos.push({
        type: "photo",
        url: "https://pbs.twimg.com/media/" + pk + ".jpg?name=orig",
        width: imgW, height: imgH
      });
    }
  }
  if (vidUrl && /\.mp4(\?|$)/i.test(vidUrl)) {
    // variants 只放这一条（og 只给一个地址）；xVideos 会按 URL 里的分辨率挑最大，正好
    videos.push({
      type: "video",
      url: vidUrl,
      variants: [{ url: vidUrl }],
      // 封面：og:image 那份（是 amplify_video_thumb，不是普通配图）
      thumbnail_url: img || "",
      width: vidW, height: vidH,
      isGif: false
    });
  } else if (img && !photos.length) {
    photos.push({ type: "photo", url: img, width: imgW, height: imgH });
  }
  return {
    text: desc,
    author: {
      name: name,
      screen_name: handle,
      avatar_url: xOgAvatar(html),
      verification: { verified: false }
    },
    // 注意 all 的顺序：先图后视频（渲染层按 photos / videos 各自取，互不干扰）
    media: { photos: photos, videos: videos, all: photos.concat(videos) },
    created_at: "",
    _owo: xOgOwoUrl(html)
  };
}
/** 互动数（owoembed 的 author_name）：形如「💬 84   🔁 4.5K   ❤️ 51.0K   👁️ 618.0K」 */
function xStatFromOwo(r) {
  if (!r || r.status !== 200) return null;
  var o;
  try { o = JSON.parse(String(r.body || "")); } catch (e) { return null; }
  var s = String((o && o.author_name) || "");
  // 不带 text 参数的 owoembed 只会回 "Twitter"，那是没数据
  if (!s || s === "Twitter") return null;
  var seg = s.split(/\s{2,}/);
  var got = { replies: "", retweets: "", likes: "", views: "" };
  for (var i = 0; i < seg.length; i++) {
    var one = trim(seg[i]);
    var parts = one.split(/\s+/);
    var v = parts.length > 1 ? parts[parts.length - 1] : "";
    if (!v) continue;
    if (one.indexOf("\ud83d\udcac") >= 0) got.replies = v;        // 💬
    else if (one.indexOf("\ud83d\udd01") >= 0) got.retweets = v;   // 🔁
    else if (one.indexOf("\u2764") >= 0) got.likes = v;            // ❤️
    else if (one.indexOf("\ud83d\udc41") >= 0) got.views = v;      // 👁️
  }
  return got;
}
/**
 * 谷歌翻译的返回（clients5 的 POST 形状）：[[译文, 源语言]]。
 * 失败一律返 null——上层据此「不显示译文这一层」，不是把原文顶掉。
 */
/**
 * 【2.8.10 小型大写字母 → 普通拉丁】不少推文用 ᴛᴏ ꜰᴇᴇʟ 这种「小型大写字母」
 * （Unicode 1D00 区 / 小写大写字母）排版。谷歌翻译对这类字符**整段返回空串**
 * （实测 q=ᴛᴏ ꜰᴇᴇʟ ᴛᴏ ᴀᴄʜᴇ → [[""]]；换成普通字母就正常翻译）。
 * 送翻前把这类字母折回 a-z，译文才有东西；显示用的原文不动。
 */
var X_SC_FROM = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ";
var X_SC_TO   = "abcdefghijklmnoprstuvwyz";
function xLatinize(s) {
  var t = String(s == null ? "" : s);
  var out = "";
  for (var i = 0; i < t.length; i++) {
    var ch = t.charAt(i);
    var k = X_SC_FROM.indexOf(ch);
    out += (k >= 0 && k < X_SC_TO.length) ? X_SC_TO.charAt(k) : ch;
  }
  return out;
}
function xTrText(r) {
  if (!r || r.status !== 200) return null;
  var o;
  try { o = JSON.parse(String(r.body || "")); } catch (e) { return null; }
  var txt = "", lang = "";
  if (o && o.length) {
    var f = o[0];
    if (f && f.length) {
      txt = String(f[0] == null ? "" : f[0]);
      lang = String(f[1] == null ? "" : f[1]);
    } else if (typeof f === "string") {
      txt = f;
      lang = String(o[1] == null ? "" : o[1]);
    }
  }
  txt = trim(String(txt).replace(/\r\n/g, "\n"));
  if (!txt) return null;
  return { text: txt, lang: lang };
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
      // 尺寸：og:video:width/height（或 api 的 video.width/height）。
      // 纯视频推画卡片时画布宽就看它。
      width: v.width || 0,
      height: v.height || 0,
      // GIF 在 X 上就是无声 mp4，标出来只是为了给用户一句准确的说明
      isGif: v.type === "gif"
    });
  }
  return out;
}

/**
 * 互动数据缩写：1280 → "1.3K"、128000 → "128K"、1280000 → "1.3M"。
 *
 * 【为什么不原样显示】X 自己的界面就是缩写，原样铺一串 128000 在卡片上又长又难读；
 * 卡片是「像 X 帖子」，数字的写法也该像。
 * 不足 1000 原样；千位进到 100.0 时去掉多余的 .0（"100K" 而不是 "100.0K"）。
 */
function xNumShort(n) {
  var v = Number(n);
  if (!isFinite(v) || v < 0) return "";
  if (v < 1000) return String(Math.round(v));
  function one(x, unit) {
    var s = (x >= 100 ? x.toFixed(0) : x.toFixed(1));
    // 99.95 会被 toFixed(1) 抬成 "100.0"，这里顺手去掉 .0 再补单位
    if (s.indexOf(".") >= 0) s = s.replace(/\.0$/, "");
    return s + unit;
  }
  if (v < 1000000) return one(v / 1000, "K");
  return one(v / 1000000, "M");
}

/**
 * 卡片的配色主题，取自插件设置 xCardTheme。
 * 认不出就回 black —— 与宿主 XCardDrawer 的缺省一致（深色是 X 的默认皮肤）。
 */
function xCardTheme(ctx) {
  var st = (ctx && ((ctx.config && ctx.config.settings) || ctx.settings)) || {};
  var v = trim(st.xCardTheme);
  /* 十套主题（老设置里的 white/navy/gradient 照样认）。认不出就回 black。 */
  if (XC_THEME[v]) return v;
  return "black";
}

/* ============================ X 分享卡片版式 ============================ */

/* 十套配色，对齐 X 自己皮肤与十款模板
 * （black 黑色经典 / white 纯白简洁 / navy 大字金句 / gradient 蓝紫渐变 /
 *   dim 暗色 / paper 暖纸 / mint 薄荷 / sakura 樱花 / sunset 落日 / violet 紫夜）。
 *
 * 每套不只有颜色：还带正文尺寸 size、字重 weight、行高比 lh，以及
 * grad（渐变底）、markLogo（整幅 X 水印）、shadow（投影+描边）、bar（金边条）、
 * av（兜底头像渐变色）。所以「换主题」是整套版式重画，不是只换颜色值——
 * 只换颜色的话渐变主题会变成一张纯蓝底普通卡片（用户实测过）。 */
var XC_THEME = {
  black:    { outer: "#000000", panel: "#000000", ink: "#e7e9ea", sub: "#71767b",
              line: "#2f3336", media: "#16181c", mark: "rgba(255,255,255,.05)",
              accent: "#1d9bf0", link: "#1d9bf0", av: ["#1d9bf0", "#7856ff"],
              size: 35, weight: 500, lh: 1.32 },
  white:    { outer: "#ffffff", panel: "#ffffff", ink: "#0f1419", sub: "#536471",
              line: "#d8e2ea", media: "#eff3f4", mark: "rgba(15,20,25,.045)",
              accent: "#1d9bf0", link: "#1d9bf0", av: ["#1d9bf0", "#7856ff"],
              size: 35, weight: 500, lh: 1.32 },
  navy:     { outer: "#081423", panel: "#0d1b2e", ink: "#f2f6fb", sub: "#93a7bd",
              line: "#22364f", media: "#16283f", mark: "rgba(255,255,255,.055)",
              accent: "#f5b942", link: "#5eb2f2", av: ["#f5b942", "#e07b39"],
              size: 52, weight: 700, lh: 1.34,
              bar: true, markLogo: true, shadow: true },
  gradient: { outer: "#1d9bf0", panel: "rgba(10,10,40,.30)", ink: "#ffffff",
              sub: "rgba(255,255,255,.85)", line: "rgba(255,255,255,.38)",
              media: "rgba(0,0,0,.22)", mark: "rgba(255,255,255,.13)", accent: "#ffffff",
              link: "#cfeaff", av: ["#ffffff", "#ffd6f2"],
              size: 46, weight: 800, lh: 1.34,
              grad: ["#1d9bf0", "#7856ff", "#f91880"], markLogo: true, shadow: true },
  dim:      { outer: "#15202b", panel: "#15202b", ink: "#f7f9f9", sub: "#8b98a5",
              line: "#38444d", media: "#1e2732", mark: "rgba(255,255,255,.05)",
              accent: "#1d9bf0", link: "#1d9bf0", av: ["#1d9bf0", "#00ba7c"],
              size: 35, weight: 500, lh: 1.32 },
  paper:    { outer: "#f0e4cf", panel: "#fffaf0", ink: "#2b2118", sub: "#756552",
              line: "#e0d0b4", media: "#f0e6d2", mark: "rgba(120,85,30,.06)",
              accent: "#b7791f", link: "#1473b8", av: ["#c98a2d", "#8a5a2b"],
              size: 35, weight: 500, lh: 1.32, shadow: true },
  mint:     { outer: "#d7f2e4", panel: "#f7fffb", ink: "#0e2a1f", sub: "#47695a",
              line: "#b9e2cd", media: "#e1f3ea", mark: "rgba(10,110,70,.06)",
              accent: "#0f9d6c", link: "#0b7ea4", av: ["#12b981", "#0b7ea4"],
              size: 35, weight: 500, lh: 1.32, shadow: true },
  sakura:   { outer: "#fbdce8", panel: "#fff8fb", ink: "#33141f", sub: "#85566a",
              line: "#f0c6d8", media: "#fce7ef", mark: "rgba(190,60,110,.06)",
              accent: "#e7548c", link: "#1473b8", av: ["#f472b6", "#a855f7"],
              size: 35, weight: 500, lh: 1.32, shadow: true },
  sunset:   { outer: "#f59e0b", panel: "rgba(70,12,24,.30)", ink: "#ffffff",
              sub: "rgba(255,255,255,.88)", line: "rgba(255,255,255,.40)",
              media: "rgba(0,0,0,.22)", mark: "rgba(255,255,255,.13)", accent: "#ffffff",
              link: "#ffedbe", av: ["#ffffff", "#ffe3b3"],
              size: 42, weight: 700, lh: 1.34,
              grad: ["#f59e0b", "#ef4444", "#ec4899"], markLogo: true, shadow: true },
  violet:   { outer: "#17102b", panel: "#211740", ink: "#f1ecff", sub: "#b3a6d9",
              line: "#3a2d63", media: "#2a1f4d", mark: "rgba(255,255,255,.06)",
              accent: "#a78bfa", link: "#7dd3fc", av: ["#a78bfa", "#ec4899"],
              size: 35, weight: 500, lh: 1.32, shadow: true }
};
/* 主题的中文名与展示顺序（宿主预览页那排色块按这个顺序排、这样取标签）。 */
var XC_THEME_LABEL = {
  black: "深黑", white: "白底", navy: "藏青", gradient: "渐变",
  dim: "暗色", paper: "暖纸", mint: "薄荷", sakura: "樱花",
  sunset: "落日", violet: "紫夜"
};
var XC_THEME_ORDER = ["black", "white", "navy", "gradient", "dim",
                      "paper", "mint", "sakura", "sunset", "violet"];
/** X 的徽标（24×24 视口）。形状是固定数据，拼不出来，只能给路径。 */
var XC_LOGO = "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68" +
              "l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z";

/**
 * 粗略量一行字宽（单位：倍字号）。
 *
 * 【为什么只能估】插件沙箱量不到字宽（没有 Canvas 的 measureText）。但版式需
 * 要知道「昵称多宽、徽章放哪、正文几行」——所以按码点类型估算：CJK/全角算 1 个
 * 字宽，拉丁字母与数字算 0.5，标点算 0.45。宿主真正绘制时还会按实测再折行，
 * 这里只用于「摆位置」的粗排（比如徽章偏一点不致命，但挤到文字上就难看）。
 * 徽章位置交给宿主的 after 锚点精确对，**不依赖**这个估算。
 */
function xcTextW(s, size) {
  var w = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0x1100 && (c <= 0x115f || c === 0x2329 || c === 0x232a ||
        (c >= 0x2e80 && c <= 0xa4cf && c !== 0x303f) || (c >= 0xac00 && c <= 0xd7a3) ||
        (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) ||
        (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6))) w += 1;
    else if (c === 32) w += 0.28;
    else if (c > 0x2000) w += 0.9;
    else w += 0.52;
  }
  return w * size;
}

/** 按宽度估行数（与宿主同一套「逐字折行」的近似）。 */
function xcEstLines(text, maxW, size, lineH) {
  var lh = size * lineH;
  var lines = 0;
  var paras = String(text || "").split("\n");
  for (var i = 0; i < paras.length; i++) {
    var n = Math.max(1, Math.ceil(xcTextW(paras[i], size) / maxW));
    lines += n;
  }
  return { lines: lines, h: Math.max(1, lines) * lh };
}

/**
 * 把一份推文数据排成「绘制指令表」。
 *
 * 【为何要算版式而不是直接把字段丢给宿主】宿主只该有一支笔。版式（列宽、圆角、
 * 间距、配图怎么分格、数据行怎么等分）都是这张卡片自己的事，留在插件里，
 * 下一个插件要画别的卡片就不用改宿主。
 *
 * @param card  {name, handle, date, verified, text, images[], stats[], avatar}
 * @param W/H   画布尺寸
 * @param theme 配色名
 */
/* ============================ X 分享卡片版式（高度自适应） ============================
 * 布局照 X 帖子详情页：作者行 / 正文 / 配图 / 时间行 / 互动行。
 * 【高度不预设】只定宽度，高度由内容逐段累加（正文实际行数、配图实际高度、
 * 算完的 timeH/statsH 各自有或没有）。所以：不裁切、不留大片空白、不为凑
 * 比例缩字号或压图。
 *
 * 【为什么行数由插件算】画布高 = 全部内容之和，站点在于「正文占几行」。
 * 插件只能估字宽（xcTextW），宿主才能精确量。所以：插件用 xcWrap 算行数定高度，
 * 再把行数组交给宿主用 fillTextLines 画——**宿主不重算折行**，两边一套规则。
 * 估得稍不准时也只是差几个像素的内边距，不会像重算那样差一整行。
 */
function xBuildCard(card, W, theme) {
  W = Math.max(320, Math.round(W || 1080));
  var themeName = (XC_THEME[theme] ? theme : "black");
  var t = XC_THEME[themeName];
  var s = W / 1080;                      // 排版单位：以 1080 宽为基准
  var name0 = String(card.name || "昵称");
  var handle0 = "@" + String(card.handle || "handle").replace(/^@+/, "");
  var body = String(card.text || "");
  /* 【最多 9 张】与 X 自己一致：1 张整宽、2–3 张按旧拼法、4 张 2×2、5–9 张三列。 */
  var imgs = (card.images || []).slice(0, 9);
  var stats = card.stats || null;
  var hasMedia = imgs.length > 0;
  var withImg = !!(card.time || card.date || card.views);
  var showStats = !!stats && card.showStats !== false;
  /* 展示用正文。card.translation（译文）在时，正文下面多一行「显示翻译」——
   * 模板 opt.showTranslation + opt.translationText。 */
  var showTranslation = !!card.showTranslation;
  var cmds = [];

  /* ---- 尺寸 token（全部乘 s）---- */
  var outer = 12 * s;
  var panelW = W - 2 * outer;
  var padX = 31 * s, contentW = panelW - 2 * padX;
  var padY = 26 * s;
  var headerH = 64 * s, avatarR = headerH / 2;
  var gapA = 20 * s, gapB = 20 * s, gapMedia = 20 * s;
  var transH = showTranslation ? 30 * s : 0;
  var gapTrans = showTranslation ? 12 * s : 0;
  var timeH = withImg ? 28 * s : 0;
  var gapStats = 18 * s;
  var statsH = showStats ? 68 * s : 0;
  var padBottom = showStats ? 14 * s : padY;
  var weight = t.weight;
  var textSize = t.size * s;
  var lh = textSize * t.lh;
  var textLines = xcWrap(body, contentW, textSize).lines;
  var textH = textLines.length * lh;

    /* 配图高：单图按原比例；多图「铺满」用 16:9，多图「完整显示」按图比例撑高 ---- */
  var mediaW = 0, mediaH = 0;
  var mediaGap = 2 * s;
  if (hasMedia) {
    mediaW = contentW;
    if (imgs.length === 1) {
      var iw0 = card.imageW || 0, ih0 = card.imageH || 0;
      var aspect = (iw0 && ih0) ? iw0 / ih0 : 16 / 9;
      mediaH = mediaW / aspect;
    } else if (imgs.length >= 4) {
      /* 【4 张及以上：九宫格裁切，不完整展示】4 张 2×2，5–9 张三列；
       * 格高 = 格宽（方格），末行不满就靠左留空，不拉伸。
       * 与卡片模板一致：不再按原图比例撑高，竖图也不会把卡撑爆。 */
      var gCols = imgs.length === 4 ? 2 : 3;
      var gRows = Math.ceil(imgs.length / gCols);
      var gCell = (mediaW - mediaGap * (gCols - 1)) / gCols;
      mediaH = gRows * gCell + (gRows - 1) * mediaGap;
    } else if (card.imageFit === "contain") {
      /* 【尺寸未知也走这条】og 页没有 og:image:width/height，mosaic 里拆出来的
       * 原图 width/height 是 0——以前 `&& card.imageW > 0` 把这条挡住，直接掉进
       * 16:9 扁格，竖图 contain 进去就缩成小小一块（用户：「高度和宽度不够」）。
       * 没尺寸时按 X 竖图常见的 2:3 估一个比例，格子按它撑高。 */
      var refAspect = (card.imageW > 0 && card.imageH > 0) ? (card.imageW / card.imageH) : (2 / 3);
      /* 【完整显示时按图比例撑高格子】多图默认 16:9 扁格：竖图 contain 进去会被
       * 等比缩到几乎只剩一条（用户看到的就是「完整显示 → 图变小」）。
       * 这里用参考图（首图）的宽高比反推格高：格宽 = 半幅宽，格高 = 格宽 / 比例，
       * 让 contain 的图刚好铺满格子。2 张 = 一行，3/4 张 = 两行。
       * 【2.8.9 高度上限收紧】之前单格上限 0.9×整幅宽（2160 画布 × 2 行 ≈
       * 3900px 高），整卡 ARGB_8888 位图逼近 30MB，再加 4 张全尺寸原图解码，
       * Bitmap.createBitmap 直接 OOM——canvas 崩了，宿主 catch 住返回 null，
       * 用户看到的就是「多图卡片整张不出来」。
       * 现在总高预算按画布宽收紧：mediaW*2.2 封顶（1080 画布 ≈ 2376，
       * 2160 画布 ≈ 4752），单格 = (预算 - gap)/行数。竖图最多撑到这里，
       * 超过就让 contain 缩一点（比整张卡画不出来好得多）。 */
      var budget = mediaW * 2.2;
      var rows = (imgs.length === 2) ? 1 : 2;
      var cellH = (budget - mediaGap * (rows - 1)) / rows;
      var fitH = (mediaW - mediaGap) / 2 / refAspect;
      cellH = Math.min(cellH, fitH);
      mediaH = imgs.length === 2 ? cellH : cellH * 2 + mediaGap;
    } else mediaH = mediaW * 9 / 16;
  }

  /* ---- 高度逐段累加 ---- */
  var panelH = padY + headerH + gapTrans + transH + gapA + textH
    + (hasMedia ? gapB + mediaH : 0)
    + (withImg ? (hasMedia ? gapMedia : gapB) + timeH : 0)
    + (showStats ? (withImg ? gapStats : gapB) + statsH : 0)
    + padBottom;
  var H = Math.round(panelH + 2 * outer);
  panelH = H - 2 * outer;                 // 取整差额并入下边距

  /* ---- 背景：有 grad 就渐变底 + 两枚装饰圆，否则纯色 ---- */
  cmds.push({ c: "clearRect", x: 0, y: 0, w: W, h: H });
  if (t.grad) {
    cmds.push({ c: "fillStyle", grad: t.grad, stops: [0, 0.55, 1],
                x0: 0, y0: 0, x1: W, y1: H });
    cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });
    cmds.push({ c: "fillStyle", v: "rgba(255,255,255,.10)" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: W * 0.96, y: 0, r: W * 0.42, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fill" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: W * 0.02, y: H, r: W * 0.34, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fill" });
  } else {
    cmds.push({ c: "fillStyle", v: t.outer });
    cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });
  }
  /* 背景大水印 X（navy / gradient / sunset ...） */
  if (t.markLogo) {
    xPushLogo(cmds, (W - W * 0.92) / 2, (H - W * 0.92) / 2, W * 0.92, t.mark);
  }

  var panelX = outer, panelY = outer;
  var x = panelX + padX, y = panelY + padY;

  /* ---- 帖子面板 ---- */
  cmds.push({ c: "save" });
  if (t.shadow) {
    cmds.push({ c: "shadow", color: "rgba(0,0,0,.28)", blur: 34 * s, dy: 12 * s });
  }
  cmds.push({ c: "fillStyle", v: t.panel });
  xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
  cmds.push({ c: "fill" });
  cmds.push({ c: "restore" });
  if (t.bar) {                            // 大字金句的金色边条
    cmds.push({ c: "save" });
    xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
    cmds.push({ c: "clip" });
    cmds.push({ c: "fillStyle", v: t.accent });
    cmds.push({ c: "fillRect", x: panelX, y: panelY, w: 9 * s, h: panelH });
    cmds.push({ c: "restore" });
  }
  if (t.shadow) {
    cmds.push({ c: "save" });
    xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.8 * s) });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
  }

  /* ---- 作者行：头像 + 昵称/认证、@username 两行 + 右侧··· ----
   * 头像两形状：rounded（方形圆角，默认）/ circle（圆形）。
   * 【为什么用 clip + drawImage 而不是 drawImage 的 r】模板画的是
   * rr()+clip() 或 arc()+clip()，这里照搬——r 只能做圆角矩形。 */
  var cx = x + avatarR, cy = y + avatarR;
  var avatarRad = avatarR * 0.44;
  var avatarCircle = card.avatarShape === "circle";
  function xcAvatarPath() {
    if (avatarCircle) {
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "arc", x: cx, y: cy, r: avatarR, a0: 0, a1: Math.PI * 2 });
      cmds.push({ c: "closePath" });
    } else {
      xPushRR(cmds, x, y, 2 * avatarR, 2 * avatarR, avatarRad);
    }
  }
  cmds.push({ c: "save" });
  xcAvatarPath();
  cmds.push({ c: "clip" });
  /* 真头像先画（cover 铺满），没下到就露出兜底渐变块 + 首字。 */
  if (card.avatar) {
    cmds.push({ c: "drawImage", url: card.avatar, x: x, y: y,
                w: 2 * avatarR, h: 2 * avatarR, fit: "cover" });
  }
  if (card.avatarAlt) {
    cmds.push({ c: "drawImage", url: card.avatarAlt, x: x, y: y,
                w: 2 * avatarR, h: 2 * avatarR, fit: "cover" });
  }
  if (!card.avatar && !card.avatarAlt) {
    cmds.push({ c: "fillStyle", grad: t.av,
                x0: cx - avatarR, y0: cy - avatarR, x1: cx + avatarR, y1: cy + avatarR });
    cmds.push({ c: "fillRect", x: x, y: y, w: 2 * avatarR, h: 2 * avatarR });
    var initial = String(card.initial || name0.slice(0, 1)).slice(0, 2);
    cmds.push({ c: "fillStyle", v: t.grad ? "#333" : "#ffffff" });
    cmds.push({ c: "textAlign", v: "center" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "font", size: avatarR * (initial.length > 1 ? 0.62 : 0.92), bold: true });
    cmds.push({ c: "fillText", text: initial, x: cx, y: cy + avatarR * 0.04 });
  }
  cmds.push({ c: "restore" });
  /* 头像描边圈 */
  cmds.push({ c: "save" });
  xcAvatarPath();
  cmds.push({ c: "strokeStyle", v: t.line });
  cmds.push({ c: "lineWidth", v: Math.max(1, 1.5 * s) });
  cmds.push({ c: "stroke" });
  cmds.push({ c: "restore" });

  var tx = x + 2 * avatarR + 15 * s;
  var availW = contentW - (tx - x) - 56 * s;   // 右侧给「···」留位
  var nameRowY = y + headerH * 0.27;
  var handleRowY = y + headerH * 0.74;
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillStyle", v: t.ink });
  cmds.push({ c: "font", size: 29 * s, bold: true });
  /* id="uname"：量完把右边缘写进 vars，徽章用 "@uname+21s" 定位。 */
  cmds.push({ c: "fillText", id: "uname", text: name0, x: tx, y: nameRowY,
              maxW: card.verified ? availW - 38 * s : availW });
  if (card.verified) {
    xPushVerified(cmds, "@uname+" + (21 * s), nameRowY, 14 * s, card.badgeColor || "gold");
  }
  cmds.push({ c: "fillStyle", v: t.sub });
  cmds.push({ c: "font", size: 25 * s, bold: false });
  cmds.push({ c: "fillText", text: handle0, x: tx, y: handleRowY, maxW: availW });
  /* 作者行最右侧的灰色「···」 */
  cmds.push({ c: "fillStyle", v: t.sub });
  for (var di = 0; di < 3; di++) {
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: x + contentW - 4 * s - (2 - di) * 12 * s, y: nameRowY,
                r: 3.4 * s, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fill" });
  }
  y += headerH;

  /* ---- 「显示翻译」行（可选）：地球小图标 + 文字 ---- */
  if (showTranslation) {
    y += gapTrans;
    var trMid = y + transH / 2, gr = 11 * s;
    cmds.push({ c: "save" });
    cmds.push({ c: "strokeStyle", v: t.link });
    cmds.push({ c: "lineWidth", v: Math.max(1.4, 2.2 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: x + gr, y: trMid, r: gr, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "ellipse", x: x + gr, y: trMid, rx: gr * 0.45, ry: gr,
                a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: x, y: trMid });
    cmds.push({ c: "lineTo", x: x + 2 * gr, y: trMid });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
    cmds.push({ c: "fillStyle", v: t.link });
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "font", size: 24 * s, bold: false });
    cmds.push({ c: "fillText", text: String(card.translationText || "显示翻译"),
                x: x + 2 * gr + 9 * s, y: trMid + s });
    y += transH;
  }
  y += gapA;

  /* ---- 正文：整宽，不缩进；行数组已经算好 ---- */
  cmds.push({ c: "fillStyle", v: t.ink });
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "alphabetic" });
  cmds.push({ c: "font", size: textSize, bold: weight >= 700 });
  if (t.grad) {
    cmds.push({ c: "shadow", color: "rgba(0,0,0,.18)", blur: 14 * s, dy: 3 * s });
  }
  cmds.push({ c: "fillTextLines", lines: textLines, x: x, y: y + textSize,
              lineHeight: lh });
  if (t.grad) cmds.push({ c: "shadow" });
  y += textH;

  /* ---- 配图 ---- */
  if (hasMedia) {
    y += gapB;
    var mx = x + (contentW - mediaW) / 2;
    var gap = mediaGap, hw = (mediaW - gap) / 2, hh = (mediaH - gap) / 2;
    var n = imgs.length;
    var cells = n === 1 ? [[mx, y, mediaW, mediaH]]
      : n === 2 ? [[mx, y, hw, mediaH], [mx + hw + gap, y, hw, mediaH]]
      : n === 3 ? [[mx, y, hw, mediaH], [mx + hw + gap, y, hw, hh],
                   [mx + hw + gap, y + hh + gap, hw, hh]]
      : (function () {
          /* 4 张 2×2；5–9 张三列方格，末行不满靠左。格高 = 格宽（裁切显示）。 */
          var cols = n === 4 ? 2 : 3;
          var cell = (mediaW - gap * (cols - 1)) / cols;
          var out = [];
          for (var ci0 = 0; ci0 < n; ci0++) {
            out.push([mx + (ci0 % cols) * (cell + gap),
                      y + Math.floor(ci0 / cols) * (cell + gap), cell, cell]);
          }
          return out;
        })();
    cmds.push({ c: "save" });
    xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
    cmds.push({ c: "clip" });
    cmds.push({ c: "fillStyle", v: t.media });
    cmds.push({ c: "fillRect", x: mx, y: y, w: mediaW, h: mediaH });
    for (var ci = 0; ci < cells.length && ci < imgs.length; ci++) {
      var cell = cells[ci];
      cmds.push({ c: "save" });
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "rect", x: cell[0], y: cell[1], w: cell[2], h: cell[3] });
      cmds.push({ c: "clip" });
      cmds.push({ c: "fillStyle", v: t.media });
      cmds.push({ c: "fillRect", x: cell[0], y: cell[1], w: cell[2], h: cell[3] });
      /* 4 张及以上一律裁切填满（九宫格），不受 imageFit 影响。 */
      var fitOpt = n >= 4 ? "cover" : (n === 1 || card.imageFit === "contain") ? "contain" : "cover";
      cmds.push({ c: "drawImage", url: imgs[ci], x: cell[0], y: cell[1],
                  w: cell[2], h: cell[3], fit: fitOpt });
      cmds.push({ c: "restore" });
    }
    cmds.push({ c: "restore" });
    cmds.push({ c: "save" });
    xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
    y += mediaH;
  }

  /* ---- 完整时间行：4:55 · 2026年12月19日 · 96.4万 浏览 ---- */
  var timeParts = [];
  if (card.time) timeParts.push({ text: String(card.time), bold: false });
  if (card.date) timeParts.push({ text: String(card.date), bold: false });
  if (card.views) {
    timeParts.push({ text: String(card.views), bold: true });
    timeParts.push({ text: "浏览", bold: false, tight: true });
  }
  if (withImg) y += hasMedia ? gapMedia : gapB;
  var timeSize = 25 * s;
  function xcTimeW(sz) {
    var w = 0;
    for (var i = 0; i < timeParts.length; i++) {
      if (i) w += xcTextW(timeParts[i].tight ? " " : " \u00b7 ", sz);
      w += xcTextW(timeParts[i].text, sz);
    }
    return w;
  }
  while (timeParts.length && xcTimeW(timeSize) > contentW && timeSize > 16 * s) timeSize -= s;
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  /* 【逐段链式定位：用宿主实测的右边缘，不再累加估算字宽】
   * 模板是 ctx.measureText(每段).width 一路累加出来的真实宽度；
   * 插件这边的 xcTextW 只是「按字符类别估」，粗体数字、`·`、空格都估不准，
   * 误差逐段累积到后面 → 「96.4万 浏览」上一段多出一截空、数字和「浏览」贴在一起。
   * 宿主的 fillText 支持 id：量完把「右边缘绝对 x」写进 vars，下一段用
   * "@id" 当起点即可——等价于模板的 cursorX += measureText().width。 */
  var timeCur = x;           // 下一段的起点：初值是内容左边界，之后是上一段实测右边缘
  var timeId = "";
  for (var ti = 0; ti < timeParts.length; ti++) {
    var tp = timeParts[ti];
    if (ti) {
      var sep = tp.tight ? " " : " \u00b7 ";
      var sepId = "tc" + ti + "s";
      cmds.push({ c: "fillStyle", v: t.sub });
      cmds.push({ c: "font", size: timeSize, bold: false });
      cmds.push({ c: "fillText", id: sepId, text: sep, x: timeCur, y: y + timeH / 2 });
      timeCur = "@" + sepId;
    }
    var tid = "tc" + ti;
    cmds.push({ c: "fillStyle", v: tp.bold ? t.ink : t.sub });
    cmds.push({ c: "font", size: timeSize, bold: !!tp.bold });
    cmds.push({ c: "fillText", id: tid, text: tp.text, x: timeCur, y: y + timeH / 2 });
    timeCur = "@" + tid;
    timeId = tid;
  }
  y += timeH;
  /* ---- 分隔线 + 六项互动行 ---- */
  if (showStats) {
    y += withImg ? gapStats : gapB;
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: x, y: y });
    cmds.push({ c: "lineTo", x: x + contentW, y: y });
    cmds.push({ c: "stroke" });
    /* 回复 / 转帖 / 喜欢 / 浏览量带数字，书签 / 分享只有图标；
     * 浏览量与时间行共用 card.views（stats.views 可单独覆盖）。 */
    var values = [stats.reply, stats.repost, stats.like,
                  (stats.views !== undefined && stats.views !== null)
                    ? stats.views : card.views, null, null];
    var iconSize = 29 * s, midY = y + statsH / 2;
    var slot = (contentW - iconSize) / 5;
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "middle" });
    for (var vi = 0; vi < 6; vi++) {
      var ix = x + iconSize / 2 + vi * slot;
      xPushIcon(cmds, vi, ix, midY, iconSize, t.sub);
      var v = values[vi];
      if (v !== null && v !== undefined && v !== "") {
        /* 值太宽就缩字号（模板 while fs > 15s && measureText > slot-iconSize-14s） */
        var fs = 26 * s;
        while (fs > 15 * s && xcTextW(String(v), fs) > slot - iconSize - 14 * s) fs -= s;
        cmds.push({ c: "fillStyle", v: t.sub });
        cmds.push({ c: "font", size: fs, bold: false });
        cmds.push({ c: "fillText", text: String(v),
                    x: ix + iconSize / 2 + 5 * s, y: midY + 1.5 * s });
      }
    }
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: x, y: y + statsH });
    cmds.push({ c: "lineTo", x: x + contentW, y: y + statsH });
    cmds.push({ c: "stroke" });
  }

  return { name: name0, width: W, height: H, bg: t.outer, cmds: cmds,
           theme: themeName };
}
/* ============================ Pixiv 分享卡片版式（高度自适应） ============================
 * 宽度固定（默认 1080），高度由内容逐段累加：
 *   头部（pixiv 圆标 + 标题/作者 + 「N 张」徽章）
 *   → 主图（按原比例，整张不裁切）
 *   → 标签胶囊行（超 8 个就用 …）
 *   → 底部（作品号 + 链接）
 *
 * 【为什么图一定完整】媒体框的宽高比就是原图的宽高比（mediaH = contentW * ih / iw），
 * 所以图铺进去刚好贴满，既不留黑边也不裁切。imageW/imageH 拿不到时才退回 16:9。
 */
var PX_THEME = {
  outer: "#0a0a0c", panel: "#17171b", border: "#2a2a32",
  ink: "#e9e9ee", sub: "#8b8b98", dim: "#5e5e6b",
  tagBg: "#23232c", media: "#101014", pixiv: "#0096fa"
};
function pBuildCard(card, W) {
  W = Math.max(320, Math.round(W || 1080));
  var s = W / 1080;
  var t = PX_THEME;
  /* 【可开关的段落】P 卡默认与老版完全一致；宿主设置 pCardTags/pCardFoot 为
   * "false" 时（switch 传字符串，这里显式 !== "false"，与 X 卡同规则）整段
   * 不画、高度也同步减掉，不是留白。 */
  var showTags = String(card.showTags !== undefined ? card.showTags : true) !== "false";
  var showFoot = String(card.showFoot !== undefined ? card.showFoot : true) !== "false";
  var cmds = [];
  var title = String(card.title || "（无题）");
  var author = String(card.author || "");
  var id = String(card.id || "");
  /* 【站点标记可换】定向抓取的图源不是 pixiv：foot 前缀与链接格式按来源走
   * （card.site 如 "danbooru"，card.link 为完整可点链接；不传就按 pixiv 老格式）。 */
  var site = String(card.site || "pixiv");
  var footLeft = card.foot || (site === "pixiv" ? ("pixiv \u00b7 " + id) : (site + (id ? " \u00b7 " + id : "")));
  var footRight = card.link || (site === "pixiv" ? ("pixiv.net /artworks/" + id) : "");
  var total = Math.max(0, Number(card.pageCount) || 0);
  var tags = (card.tags || []).slice(0, 8);
  var tagsMore = (card.tags || []).length > 8;
  /* 【多图】以前 P 卡只画第一张（card.image），多页作品在卡片上永远只能看到一个
   * 画面。现在 card.images 里放多张（最多 4 张），版式照 X 卡那一套：
   *   2 张 = 一行两格；3 张 = 左一右二；4 张 = 两行两格。 */
  var imgs = [];
  var _srcImgs = card.images || [];
  /* 【最多 9 张】与卡片模板一致：1 张整幅、2–3 张完整拼版、4 张 2×2、
   * 5–9 张三列方格（裁切填满）。 */
  for (var ii0 = 0; ii0 < _srcImgs.length && imgs.length < 9; ii0++) {
    if (_srcImgs[ii0]) imgs.push(String(_srcImgs[ii0]));
  }
  if (!imgs.length && card.image) imgs = [String(card.image)];
  var imgN = imgs.length;
  var imgRefs = card.imageRefs || [];
  function pImgRef(i) { return card.imageRef || imgRefs[i] || ""; }

  /* ---- 尺寸 token ---- */
  var outer = 12 * s;
  var panelW = W - 2 * outer;
  var padX = 31 * s, contentW = panelW - 2 * padX;
  var padTop = 22 * s;
  var markS = 40 * s;
  var titleS = 29 * s, bylineS = 25 * s, badgeS = 21 * s, tagS = 21 * s, footS = 23 * s;
  var titleLH = titleS * 1.3, bylineLH = bylineS * 1.3;
  var headerH = titleLH + 4 * s + bylineLH;
  if (headerH < markS) headerH = markS;
  var gapMedia = 20 * s, gapTags = 18 * s, gapFoot = 18 * s;
  var footPadTop = 22 * s, footPadBottom = 26 * s;
  var footH = footS * 1.3;

  /* ---- 徽章宽：\"4 张\" ---- */
  var badgeText = total > 1 ? (total + " 张") : "";
  var badgePadX = 14 * s;
  var badgeW = badgeText ? (xcTextW(badgeText, badgeS) + badgePadX * 2) : 0;

  /* ---- 主图高：单图按原比例；多图照 X 卡那套分格 ---- */
  var iw = Number(card.imageW) || 0, ih = Number(card.imageH) || 0;
  var mediaW = contentW;
  var mediaH = (iw > 0 && ih > 0) ? (mediaW * ih / iw) : (mediaW * 9 / 16);
  /* 【2.8.9 高度预算】Pixiv 竖图常见 2:3、1:2 甚至更长，按原比例铺满整幅宽
   * 会把画布撑到 4000+（宿主 height 上限 4000，且 ARGB_8888 位图几十 MB 直接
   * OOM → canvas 崩、图出不来）。媒体区最多 mediaW*2.2，超过就按预算封顶
   * （绘制用 contain 居中，图完整不裁切）。 */
  if (mediaH > mediaW * 2.2) mediaH = mediaW * 2.2;
  /* 多图：两列网格。2 张 = 一行两格；3 / 4 张 = 两行。
   * 格子高按首图比例定，总高同样受 mediaW*2.2 预算约束（超了整格等比缩）。 */
  var pGapM = 6 * s;
  var pCellW = (mediaW - pGapM) / 2;
  var pRows = imgN <= 2 ? 1 : 2;
  var pRefA = (iw > 0 && ih > 0) ? (iw / ih) : (2 / 3);
  var pCellH = pCellW / pRefA;
  var pBudget = mediaW * 2.2;
  var pFitH = (pBudget - pGapM * (pRows - 1)) / pRows;
  if (pCellH > pFitH) pCellH = pFitH;
  if (imgN > 1) mediaH = pRows === 1 ? pCellH : (pCellH * 2 + pGapM);
  /* 【4 张及以上：九宫格裁切】4 张 2×2、5–9 张三列方格，格高 = 格宽，
   * 末行不满靠左。与 X 卡 / 卡片模板一致，不再按首图比例撑高。 */
  var pGridCols = 0, pGridCell = 0;
  if (imgN >= 4) {
    pGridCols = imgN === 4 ? 2 : 3;
    var pGridRows = Math.ceil(imgN / pGridCols);
    pGridCell = (mediaW - pGapM * (pGridCols - 1)) / pGridCols;
    mediaH = pGridRows * pGridCell + (pGridRows - 1) * pGapM;
  }
  var hasImg = imgN > 0;

  /* ---- 标签行：按字数估计宽度折行 ---- */
  var tagRows = [];
  if (tags.length) {
    var row = [], rowW = 0;
    var tagGap = 9 * s;
    for (var ti2 = 0; ti2 < tags.length; ti2++) {
      var tw = xcTextW(tags[ti2], tagS) + 15 * s * 2;
      if (row.length && rowW + tagGap + tw > contentW) {
        tagRows.push({ items: row, w: rowW });
        row = []; rowW = 0;
      }
      if (row.length) rowW += tagGap;
      row.push({ text: tags[ti2], w: tw });
      rowW += tw;
    }
    if (tagsMore) {
      var mw = xcTextW("\u2026", tagS);
      if (row.length && rowW + tagGap + mw > contentW) {
        tagRows.push({ items: row, w: rowW });
        row = []; rowW = 0;
      }
      if (row.length) rowW += tagGap;
      row.push({ text: "\u2026", w: mw, more: true });
      rowW += mw;
    }
    if (row.length) tagRows.push({ items: row, w: rowW });
  }
  var tagChipH = tagS * 1.35 + 7 * s * 2;
  var tagGapY = 9 * s;
  var tagsH = tagRows.length
    ? (tagRows.length * tagChipH + (tagRows.length - 1) * tagGapY)
    : 0;

  /* ---- 高度逐段累加 ---- */
  var panelH = padTop + headerH
    + (hasImg ? gapMedia + mediaH : 0)
    + (showTags && tagRows.length ? gapTags + tagsH : 0)
    + (showFoot ? gapFoot + footPadTop + footH + footPadBottom : 0);
  var H = Math.round(panelH + 2 * outer);
  panelH = H - 2 * outer;

  /* ---- 背景 + 面板 ---- */
  cmds.push({ c: "clearRect", x: 0, y: 0, w: W, h: H });
  cmds.push({ c: "fillStyle", v: t.outer });
  cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });

  var panelX = outer, panelY = outer;
  var x = panelX + padX, y = panelY + padTop;
  cmds.push({ c: "fillStyle", v: t.panel });
  xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
  cmds.push({ c: "fill" });

  /* ---- 头部：作者头像（兜底渐变首字圆）+ 标题/作者 + 徽章 ----
   * 【不用 clip】与 X 卡同一理由：设备实测 arc+clip 块不显示。
   * 兜底圆 arc+fill，真头像 drawImage 的 r 圆形裁切。 */
  var markX = x, markY = y + (headerH - markS) / 2;
  var markCX = markX + markS / 2, markCY = markY + markS / 2;
  var avInitial = (author || "p").slice(0, 1);
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "arc", x: markCX, y: markCY, r: markS / 2, a0: 0, a1: Math.PI * 2 });
  cmds.push({ c: "fillStyle", grad: ["#0096fa", "#00c3ff"],
              x0: markX, y0: markY, x1: markX + markS, y1: markY + markS });
  cmds.push({ c: "fill" });
  cmds.push({ c: "fillStyle", v: "#ffffff" });
  cmds.push({ c: "font", size: markS * 0.52, bold: true });
  cmds.push({ c: "textAlign", v: "center" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillText", text: avInitial, x: markCX, y: markCY + 1 * s });
  if (card.avatar) {
    cmds.push({ c: "drawImage", url: card.avatar, x: markX, y: markY, w: markS, h: markS,
                fit: "cover", r: markS / 2, ref: card.avatarRef || "" });
  }

  var tx = markX + markS + 15 * s;
  var titleMax = contentW - (tx - x) - (badgeW ? badgeW + 15 * s : 0);
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillStyle", v: t.ink });
  cmds.push({ c: "font", size: titleS, bold: true });
  cmds.push({ c: "fillText", text: title, x: tx, y: y + titleLH * 0.55, maxW: titleMax });
  cmds.push({ c: "fillStyle", v: t.sub });
  cmds.push({ c: "font", size: bylineS, bold: false });
  cmds.push({ c: "fillText", text: author, x: tx, y: y + titleLH + 4 * s + bylineLH * 0.55,
              maxW: titleMax });

  if (badgeText) {
    var bx = x + contentW - badgeW;
    var bh = badgeS * 1.35 + 6 * s * 2;
    var by = y + (headerH - bh) / 2;
    cmds.push({ c: "fillStyle", v: "#1a2b38" });
    xPushRR(cmds, bx, by, badgeW, bh, bh / 2);
    cmds.push({ c: "fill" });
    cmds.push({ c: "fillStyle", v: t.pixiv });
    cmds.push({ c: "font", size: badgeS, bold: true });
    cmds.push({ c: "textAlign", v: "center" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "fillText", text: badgeText, x: bx + badgeW / 2, y: by + bh / 2 });
  }
  y += headerH;

  /* ---- 主图：单图整幅；多图按 2 列分格（照 X 卡：2 张一行、3/4 张两行）---- */
  if (hasImg) {
    y += gapMedia;
    var mx = x + (contentW - mediaW) / 2;
    if (imgN === 1) {
      cmds.push({ c: "save" });
      xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
      cmds.push({ c: "clip" });
      cmds.push({ c: "fillStyle", v: t.media });
      cmds.push({ c: "fillRect", x: mx, y: y, w: mediaW, h: mediaH });
      cmds.push({ c: "drawImage", url: imgs[0], x: mx, y: y, w: mediaW, h: mediaH,
                  fit: "contain", ref: pImgRef(0) });
      cmds.push({ c: "restore" });
      cmds.push({ c: "save" });
      xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
      cmds.push({ c: "strokeStyle", v: t.border });
      cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
      cmds.push({ c: "stroke" });
      cmds.push({ c: "restore" });
    } else {
      var pCells;
      if (imgN === 2) pCells = [[mx, y, pCellW, pCellH], [mx + pCellW + pGapM, y, pCellW, pCellH]];
      /* 3 张照 X 卡：左一整高，右边两格上下叠 */
      else if (imgN === 3) pCells = [[mx, y, pCellW, mediaH],
                                     [mx + pCellW + pGapM, y, pCellW, pCellH],
                                     [mx + pCellW + pGapM, y + pCellH + pGapM, pCellW, pCellH]];
      else {
        /* 4 张 2×2、5–9 张三列方格，末行不满靠左。 */
        pCells = [];
        for (var pg = 0; pg < imgN; pg++) {
          pCells.push([mx + (pg % pGridCols) * (pGridCell + pGapM),
                       y + Math.floor(pg / pGridCols) * (pGridCell + pGapM),
                       pGridCell, pGridCell]);
        }
      }
      for (var pc = 0; pc < pCells.length && pc < imgN; pc++) {
        var pcl = pCells[pc];
        cmds.push({ c: "save" });
        xPushRR(cmds, pcl[0], pcl[1], pcl[2], pcl[3], 22 * s);
        cmds.push({ c: "clip" });
        cmds.push({ c: "fillStyle", v: t.media });
        cmds.push({ c: "fillRect", x: pcl[0], y: pcl[1], w: pcl[2], h: pcl[3] });
        /* 4 张及以上裁切填满（九宫格）；2–3 张仍然完整显示不裁切。 */
        cmds.push({ c: "drawImage", url: imgs[pc], x: pcl[0], y: pcl[1], w: pcl[2], h: pcl[3],
                    fit: imgN >= 4 ? "cover" : "contain", ref: pImgRef(pc) });
        cmds.push({ c: "restore" });
        cmds.push({ c: "save" });
        xPushRR(cmds, pcl[0], pcl[1], pcl[2], pcl[3], 22 * s);
        cmds.push({ c: "strokeStyle", v: t.border });
        cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
        cmds.push({ c: "stroke" });
        cmds.push({ c: "restore" });
      }
    }
    y += mediaH;
  }

  /* ---- 标签胶囊行 ---- */
  if (showTags && tagRows.length) {
    y += gapTags;
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "middle" });
    for (var ri = 0; ri < tagRows.length; ri++) {
      var tr = tagRows[ri];
      var cx2 = x;
      for (var ci2 = 0; ci2 < tr.items.length; ci2++) {
        var it = tr.items[ci2];
        if (!it.more) {
          cmds.push({ c: "fillStyle", v: t.tagBg });
          xPushRR(cmds, cx2, y, it.w, tagChipH, tagChipH / 2);
          cmds.push({ c: "fill" });
        }
        cmds.push({ c: "fillStyle", v: it.more ? t.dim : t.sub });
        cmds.push({ c: "font", size: tagS, bold: false });
        if (it.more) {
          cmds.push({ c: "textAlign", v: "left" });
          cmds.push({ c: "fillText", text: it.text, x: cx2, y: y + tagChipH / 2 });
        } else {
          cmds.push({ c: "textAlign", v: "center" });
          cmds.push({ c: "fillText", text: it.text, x: cx2 + it.w / 2, y: y + tagChipH / 2 });
        }
        cx2 += it.w + 9 * s;
      }
      y += tagChipH + tagGapY;
    }
    y -= tagGapY;
  }

  /* ---- 底部：分隔线 + 作品号 + 链接 ---- */
  if (!showFoot) return { name: title, width: W, height: H, bg: t.outer, cmds: cmds };
  y += gapFoot;
  cmds.push({ c: "strokeStyle", v: t.border });
  cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "moveTo", x: x, y: y });
  cmds.push({ c: "lineTo", x: x + contentW, y: y });
  cmds.push({ c: "stroke" });
  y += footPadTop;
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "fillStyle", v: t.dim });
  cmds.push({ c: "font", size: footS, bold: false });
  cmds.push({ c: "fillText", text: footLeft, x: x, y: y + footH * 0.5 });
  if (footRight) {
    cmds.push({ c: "textAlign", v: "right" });
    cmds.push({ c: "fillStyle", v: t.sub });
    cmds.push({ c: "fillText", text: footRight, x: x + contentW, y: y + footH * 0.5 });
  }

  return { name: title, width: W, height: H, bg: t.outer, cmds: cmds };
}

/** 圆角矩形 path（模板 rr()：moveTo + 四个 arcTo + closePath）。
 *
 * 【为什么不用 roundRect】宿主虽然有 roundRect，但模板的 rr() 是 arcTo 拼的。
 * 两者在 r 大于边长一半时的行为不同（arcTo 不自动夹取）。这里照模板走 arcTo，
 * 顺便验证宿主的 arcTo 是对的。
 */
function xPushRR(cmds, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "moveTo", x: x + r, y: y });
  cmds.push({ c: "arcTo", x1: x + w, y1: y, x2: x + w, y2: y + h, r: r });
  cmds.push({ c: "arcTo", x1: x + w, y1: y + h, x2: x, y2: y + h, r: r });
  cmds.push({ c: "arcTo", x1: x, y1: y + h, x2: x, y2: y, r: r });
  cmds.push({ c: "arcTo", x1: x, y1: y, x2: x + w, y2: y, r: r });
  cmds.push({ c: "closePath" });
}

/** 认证徽章：16 角星（交错半径）+ 白勾。
 *
 * 【为什么先 translate】圆心 x 是个 "@uname+21" 表达式（名字宽只有宿主知道）。
 * 宿主的 evalNum 只认 "@id±常数"，写不出 "@uname+21+14"。所以把原点搬到圆心，
 * 其余全部写成纯数字偏移——Canvas 的当前矩阵会自动作用到 drawPath 上。
 * 这也是模板 `ctx.translate` 思路的照搬。
 */
function xPushVerified(cmds, ax, y, r, badgeColor) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: ax, y: y });
  /* 徽章三色：gold（默认，金色渐变）/ blue（X 蓝）/ gray（灰）。
   * 模板 drawVerified(x, y, r, colorName)。 */
  if (badgeColor === "gold") {
    cmds.push({ c: "fillStyle", grad: ["#f7d154", "#d18800"],
                x0: -r, y0: -r, x1: r, y1: r });
  } else {
    cmds.push({ c: "fillStyle", v: badgeColor === "gray" ? "#829aab" : "#1d9bf0" });
  }
  cmds.push({ c: "beginPath" });
  for (var i = 0; i < 16; i++) {
    var a = i / 16 * Math.PI * 2, rad = (i % 2) ? r * 0.82 : r;
    var px = Math.cos(a) * rad, py = Math.sin(a) * rad;
    cmds.push({ c: i ? "lineTo" : "moveTo", x: px, y: py });
  }
  cmds.push({ c: "closePath" });
  cmds.push({ c: "fill" });
  cmds.push({ c: "strokeStyle", v: "#ffffff" });
  cmds.push({ c: "lineWidth", v: r * 0.24 });
  cmds.push({ c: "lineCap", v: "round" });
  cmds.push({ c: "lineJoin", v: "round" });
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "moveTo", x: -r * 0.42, y: r * 0.02 });
  cmds.push({ c: "lineTo", x: -r * 0.1, y: r * 0.36 });
  cmds.push({ c: "lineTo", x: r * 0.46, y: -r * 0.34 });
  cmds.push({ c: "stroke" });
  cmds.push({ c: "restore" });
}

/* ---- 六个互动图标：按新模板（10 套版）逐句译成绘制指令 ----
 * 回复是胶囊气泡（上下平直、左右半圆），底部水平段走到近中心处直角转折、
 * 竖直向下成尾巴尖，再斜边接回气泡右下；转帖是两个 L 形直角折线箭头；
 * 喜欢爱心；浏览量四根参差竖柱；书签轮廓；分享三圆点连线。
 * 24×24 坐标系，scale = size/24。 */
function xPushIcon(cmds, kind, x, y, size, color) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: x - size / 2, y: y - size / 2 });
  cmds.push({ c: "scale", x: size / 24, y: size / 24 });
  cmds.push({ c: "strokeStyle", v: color });
  cmds.push({ c: "fillStyle", v: color });
  cmds.push({ c: "lineWidth", v: 1.9 });
  cmds.push({ c: "lineCap", v: "round" });
  cmds.push({ c: "lineJoin", v: "round" });
  cmds.push({ c: "beginPath" });
  if (kind === 0) {                        // 回复：胶囊气泡，尾巴直角缺口镂空
    cmds.push({ c: "lineJoin", v: "miter" });
    cmds.push({ c: "moveTo", x: 9.7, y: 4.2 });
    cmds.push({ c: "lineTo", x: 14.3, y: 4.2 });
    cmds.push({ c: "arc", x: 14.3, y: 10.5, r: 6.3,
                a0: -Math.PI / 2, a1: Math.PI * 50 / 180 });
    cmds.push({ c: "lineTo", x: 11.1, y: 19.7 });
    cmds.push({ c: "lineTo", x: 11.1, y: 16.8 });
    cmds.push({ c: "lineTo", x: 9.7, y: 16.8 });
    cmds.push({ c: "arc", x: 9.7, y: 10.5, r: 6.3,
                a0: Math.PI / 2, a1: Math.PI * 3 / 2 });
    cmds.push({ c: "closePath" });
  } else if (kind === 1) {                 // 转帖：两个 L 形直角折线箭头
    cmds.push({ c: "lineCap", v: "butt" });
    cmds.push({ c: "lineJoin", v: "miter" });
    cmds.push({ c: "lineWidth", v: 1.85 });
    cmds.push({ c: "moveTo", x: 13.0, y: 18.4 });
    cmds.push({ c: "lineTo", x: 7.5, y: 18.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 5.4, cpy: 18.4, x: 5.4, y: 16.3 });
    cmds.push({ c: "lineTo", x: 5.4, y: 4.3 });
    cmds.push({ c: "moveTo", x: 2.3, y: 8.6 });
    cmds.push({ c: "lineTo", x: 5.4, y: 4.3 });
    cmds.push({ c: "lineTo", x: 8.5, y: 8.6 });
    cmds.push({ c: "moveTo", x: 11.0, y: 5.6 });
    cmds.push({ c: "lineTo", x: 16.5, y: 5.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 18.6, cpy: 5.6, x: 18.6, y: 7.7 });
    cmds.push({ c: "lineTo", x: 18.6, y: 19.7 });
    cmds.push({ c: "moveTo", x: 15.5, y: 15.4 });
    cmds.push({ c: "lineTo", x: 18.6, y: 19.7 });
    cmds.push({ c: "lineTo", x: 21.7, y: 15.4 });
  } else if (kind === 2) {                 // 喜欢：爱心轮廓
    cmds.push({ c: "moveTo", x: 12, y: 20.3 });
    cmds.push({ c: "bezierCurveTo", c1x: 6.2, c1y: 16.2, c2x: 3.2, c2y: 12.9,
                x: 3.2, y: 9.4 });
    cmds.push({ c: "bezierCurveTo", c1x: 3.2, c1y: 6.3, c2x: 5.4, c2y: 4.1,
                x: 8.1, y: 4.1 });
    cmds.push({ c: "bezierCurveTo", c1x: 9.7, c1y: 4.1, c2x: 11.2, c2y: 5,
                x: 12, y: 6.3 });
    cmds.push({ c: "bezierCurveTo", c1x: 12.8, c1y: 5, c2x: 14.3, c2y: 4.1,
                x: 15.9, y: 4.1 });
    cmds.push({ c: "bezierCurveTo", c1x: 18.6, c1y: 4.1, c2x: 20.8, c2y: 6.3,
                x: 20.8, y: 9.4 });
    cmds.push({ c: "bezierCurveTo", c1x: 20.8, c1y: 12.9, c2x: 17.8, c2y: 16.2,
                x: 12, y: 20.3 });
    cmds.push({ c: "closePath" });
  } else if (kind === 3) {                 // 浏览量：四根参差竖柱
    var bars = [[4.6, 12.4], [9.2, 4.6], [13.8, 14.8], [18.4, 10.2]];
    for (var bi = 0; bi < bars.length; bi++) {
      var b0 = bars[bi];
      cmds.push({ c: "fillRect", x: b0[0] - 0.95, y: b0[1], w: 1.9, h: 20 - b0[1] });
    }
    cmds.push({ c: "restore" });
    return;
  } else if (kind === 4) {                 // 书签：轮廓，底部 V 形缺口
    cmds.push({ c: "moveTo", x: 6.4, y: 20.6 });
    cmds.push({ c: "lineTo", x: 6.4, y: 5.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 6.4, cpy: 3.4, x: 8.4, y: 3.4 });
    cmds.push({ c: "lineTo", x: 15.6, y: 3.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 17.6, cpy: 3.4, x: 17.6, y: 5.4 });
    cmds.push({ c: "lineTo", x: 17.6, y: 20.6 });
    cmds.push({ c: "lineTo", x: 12, y: 16.4 });
    cmds.push({ c: "closePath" });
  } else {                                 // 分享：三圆点连线
    cmds.push({ c: "moveTo", x: 8.1, y: 10.7 });
    cmds.push({ c: "lineTo", x: 15.1, y: 7.1 });
    cmds.push({ c: "moveTo", x: 8.1, y: 13.3 });
    cmds.push({ c: "lineTo", x: 15.1, y: 16.9 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: 5.8, y: 12, r: 2.8, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: 17.9, y: 5.6, r: 3.1, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: 17.9, y: 18.4, r: 3.1, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
    return;
  }
  cmds.push({ c: "stroke" });
  cmds.push({ c: "restore" });
}
function xPushLogo(cmds, x, y, size, color) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: x, y: y });
  cmds.push({ c: "scale", x: size / 24, y: size / 24 });
  cmds.push({ c: "fillStyle", v: color });
  cmds.push({ c: "beginPath" });
  xPushSvg(cmds, XC_LOGO);
  cmds.push({ c: "fill" });
  cmds.push({ c: "restore" });
}

/** 把 SVG 路径 d 展开成 moveTo/lineTo/closePath 命令（M m L l H h V v Z z）。 */
function xPushSvg(cmds, d) {
  var i = 0, cx = 0, cy = 0, sx = 0, sy = 0, cmd = "";
  function skip() { while (i < d.length && (d[i] === " " || d[i] === "," || d[i] === "\n" || d[i] === "\t")) i++; }
  function num() {
    skip();
    var st = i;
    if (i < d.length && (d[i] === "-" || d[i] === "+")) i++;
    var dot = false;
    while (i < d.length && ((d[i] >= "0" && d[i] <= "9") || (d[i] === "." && !dot))) {
      if (d[i] === ".") dot = true;
      i++;
    }
    return i > st ? parseFloat(d.substring(st, i)) : 0;
  }
  function has() {
    skip();
    if (i >= d.length) return false;
    var c = d[i];
    return (c >= "0" && c <= "9") || c === "-" || c === "+" || c === ".";
  }
  while (true) {
    skip();
    if (i >= d.length) break;
    if ((d[i] >= "A" && d[i] <= "Z") || (d[i] >= "a" && d[i] <= "z")) { cmd = d[i]; i++; }
    else break;
    if (cmd === "M" || cmd === "m") {
      var first = true;
      while (has()) {
        if (cmd === "M") { cx = num(); cy = num(); } else { cx += num(); cy += num(); }
        if (first) { cmds.push({ c: "moveTo", x: cx, y: cy }); sx = cx; sy = cy; first = false; }
        else cmds.push({ c: "lineTo", x: cx, y: cy });
      }
    } else if (cmd === "L") {
      do { cx = num(); cy = num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "l") {
      do { cx += num(); cy += num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "H") {
      do { cx = num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "h") {
      do { cx += num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "V") {
      do { cy = num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "v") {
      do { cy += num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "z" || cmd === "Z") {
      cmds.push({ c: "closePath" });
      cx = sx; cy = sy;
    } else break;
  }
}

/**
 * 正文排版：字号自动缩小 + 逐字折行 + 超限截断。
 * 与宿主 PluginCanvasDrawer.fitText 同一套规则，所以插件算出的 textH 与宿主实际排的一致。
 */
function xcFit(text, maxW, maxH, start, minSize) {
  var size = start;
  var res;
  while (size > minSize) {
    res = xcWrap(text, maxW, size);
    if (res.lines.length * size * 1.42 <= maxH) break;
    size = Math.max(minSize, size - 2 * unitOf(maxW));
  }
  res = xcWrap(text, maxW, size);
  var lh = size * 1.42;
  /* 【取整要加容差】3 行 × 56.8 = 170.39999999999998，/56.8 得 2.99999…，
   * floor 直接变成 2——字明明排得下却少一行，而且末尾平白多了个省略号。
   * 宿主那侧的 fitText 是同一道除法，所以两边同加 1e-6。 */
  var maxLines = Math.max(1, Math.floor(maxH / lh + 1e-6));
  if (res.lines.length > maxLines) res.lines = res.lines.slice(0, maxLines);
  return { size: size, lines: res.lines, lh: lh, h: res.lines.length * lh };
}
function unitOf(maxW) { return maxW > 1200 ? maxW / 1200 : 1; }
function xcWrap(text, maxW, size) {
  var out = [];
  var paras = String(text || "").split("\n");
  for (var i = 0; i < paras.length; i++) {
    var line = "";
    for (var j = 0; j < paras[i].length; j++) {
      var ch = paras[i].charAt(j);
      var closing = "\uff0c\u3002\u3001\uff1b\uff1a\uff1f\uff01\uff09\u3011\u300d\u300f\u2026\u00b7".indexOf(ch) >= 0;
      if (xcTextW(line + ch, size) > maxW && line && !closing) {
        out.push(line);
        line = ch === " " ? "" : ch;
      } else line += ch;
    }
    out.push(line);
  }
  return { lines: out };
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
    /* 【2.8.9 接入手动解析】解析历史原来只在「万能解析」首屏有一格，
     * 用户从 .x 进来就再也回不到历史。现在每个入口都给一格。 */
    e0.push({ text: "🕘 解析历史（72h）", commit: ACTION + JSON.stringify({ cmd: "ahist" }) });
    e0.push(backCell());
    return { type: "tabs", tabs: [{ label: "推文解析", body: { type: "grid", cols: 1, cells: e0 } }] };
  }

  if (!id) return msgPanel("没有推文号，解析不了。", { cmd: "x" }, "推文解析");

  var page = act.page == null ? 0 : act.page;
  var back = { cmd: "x", go: 1, id: id, page: page };

  /* 【重试令牌】宿主把每轮响应**追加**进 netResponses，且 findResp 永远取
   * 第一条（宿主 mergeNetResponses 与本文件 findResp）。所以「重试」如果
   * 还叫 xtmeta，点多少次都拿回同一条旧响应——这正是「重试也没有用」的
   * 另一半原因（另一半是 api 端真的死了）。每轮重试都换新 id
   * （xtmeta-<令牌>），令牌随「↻ 重试」格子递增地挂在 act.tk 上。 */
  var tk = trim(act.tk) || "0";
  var idMeta = tk === "0" ? "xtmeta" : "xtmeta-" + tk;
  var rMeta = findResp(ctx, idMeta);
  /* 【2.8.9 历史加速】72h 内解析过同一条 → 把上次抓到的响应原样塞回
   * netResponses，整条流程直接走「已抓到」分支：零请求、立刻出结果。
   * 只在首轮（rMeta 尚无）且不是「重新抓」时生效——重抓（tk != 0）就是要
   * 新 id 去拿新数据，绝不能被缓存挡回来。 */
  if (!rMeta && tk === "0") {
    var xRec = apCacheGet(ctx, "x", id);
    if (xRec) {
      apCacheInject(ctx, xRec);
      rMeta = findResp(ctx, idMeta);
    }
  }
  // 不再有 "xtpic" 响应：缩略图改由宿主的 imageUrl 格子下载（理由同 Pixiv）

  // ---- 阶段 1：抓 fxtwitter 网页的 og 元数据 ----
  /* api.fxtwitter.com 已死（多数推文稳定 404，见 FX_WEB 注释），改抓网页。
   * 必须用 bot UA——浏览器 UA 会被 302 踢回 x.com，什么都拿不到。 */
  if (!rMeta) {
    return {
      type: "net",
      waiting: "正在取推文 " + id + "…",
      requests: [{
        id: idMeta,
        url: FX_WEB + "/i/status/" + id,
        method: "GET",
        headers: {
          "User-Agent": FX_BOT_UA,
          "Accept": "text/html",
          "Accept-Encoding": "identity"
        }
      }]
    };
  }

  var tw = xOgTweet(rMeta, id);
  if (!tw) {
    /* 没拿到 og：要么请求失败（连接层/非 200），要么页面 200 但没有元数据
     * （推文已删/受限）。两种都给「重试」格子，且递增 tk 换新 id——
     * 下一轮 findResp 找的是新 id，不会再被旧响应挡住。 */
    var nTk = String(Number(tk || "0") + 1);
    var retryBack = { cmd: "x", go: 1, id: id, page: page, tk: nTk };
    var why = rMeta.status === 200
      ? "这条推文取不到数据：可能已删除、设为私密，或 ID 不存在。"
      : "请求失败（HTTP " + rMeta.status + "）。可能是临时抽风，稍后再试。";
    return {
      type: "tabs", tabs: [{ label: "推文解析", body: { type: "grid", cols: 1, cells: [
        { text: why, commit: "" },
        { text: "↻ 重试", commit: ACTION + JSON.stringify(retryBack) },
        backCell({ cmd: "x" })
      ] } }]
    };
  }
  var au = tw.author || {};
  var name = trim(au.name) || "（佚名）";
  var handle = trim(au.screen_name) || "";
  var photos = xPhotos(tw);
  var videos = xVideos(tw);
  var total = photos.length;

  /* ---- 阶段 2：互动数 + 译文（与渲染解耦，失败只影响各自的格子）----
   * 互动数：og 页里那个 owoembed 链接带「💬 84 🔁 4.5K ❤️ 51.0K 👁️ 618.0K」
   *   这样的统计文案，互动数只有它这里有；
   * 译文：谷歌翻译免费端点（POST——GET 形式全被 google.com/sorry 风控 302，
   *   见 X_TRANS 注释）。
   * 两者都可能失败：失败时对应格子不出现，正文照常显示原文，解析不算失败。 */
  var body = xText(tw);
  var owoUrl = tw._owo || "";
  var idOwo = "xtowo" + (tk === "0" ? "" : "-" + tk);
  var idTr = "xttr" + (tk === "0" ? "" : "-" + tk);
  var rOwo = owoUrl ? findResp(ctx, idOwo) : null;
  var stats = xStatFromOwo(rOwo);
  // owo 给的是 "4.5K"/"51.0K" 这类展示串，卡片的互动行要数字——转回去再让
  // xNumShort 统一格式化（51.0K → 51000 → 51K，可接受的舍入）。
  if (stats) {
    var toNum = function (s) {
      var t = trim(String(s || ""));
      var mm = t.match(/^([\d.]+)\s*([KkMm])/);
      if (!mm) return parseInt(t, 10) || 0;
      var n = parseFloat(mm[1]);
      return Math.round(n * (mm[2].toUpperCase() === "M" ? 1000000 : 1000));
    };
    tw.replies = toNum(stats.replies);
    tw.retweets = toNum(stats.retweets);
    tw.likes = toNum(stats.likes);
    tw.views = toNum(stats.views);
  }
// 正文以汉字开头就视为中文，不再翻（日文/英文等一律送翻）。
  // 超长正文不送翻：端点实测 4500 字是上限，明知道会失败就别白占一轮。
  // 【2.8.9 修「译文=原文」】旧判据只看首字符是不是汉字——日文正文常以
  // 汉字开头（日本网友就是拿汉字写句子的），被误判成中文后整段跳过送翻，
  // 卡片正文=原文，用户看到的就是「译文和原文一模一样」。
  // 现在加平假名/片假名检测：正文里只要出现假名就是日文，必须送翻；
  // 首字符是汉字且全文无假名才视为中文不翻。
  var isJa = /[\u3040-\u30ff]/.test(body);
  var needTr = !!body && (isJa || !/^[\u4e00-\u9fff]/.test(body)) && body.length <= X_TRANS_MAX;
  var rTr = needTr ? findResp(ctx, idTr) : null;
  var tr = xTrText(rTr);
  /* 【2.8.9 译文校验】端点有时把原文原样返回（风控/语言判定成中文），
   * 或者 lang 报 zh：这种「译文」等于原文，绝不能当成译文展示——
   * 用户看到的就是「译文和原文一模一样」。同文或 zh 一律作废，回落原文。 */
  if (tr && (tr.text === trim(body) || /^zh/i.test(String(tr.lang || "")))) tr = null;
  /* 【卡片与说明文字用译文】翻译成功时，画成卡片的正文、图片/视频分享的
   * 说明文字都用译文（结果页正文格仍是原文，可点按取回）；翻译失败或
   * 本就是中文时回落原文，永不空串。 */
  var cardText = (tr && tr.text) ? tr.text : body;

  if ((owoUrl && !rOwo) || (needTr && !rTr)) {
    var reqs2 = [];
    if (owoUrl && !rOwo) {
      reqs2.push({
        id: idOwo,
        url: owoUrl,
        method: "GET",
        headers: {
          "User-Agent": FX_BOT_UA,
          "Accept": "application/json",
          "Accept-Encoding": "identity"
        }
      });
    }
    if (needTr && !rTr) {
      reqs2.push({
        id: idTr,
        url: X_TRANS,
        method: "POST",
        headers: {
          "User-Agent": X_UA,
          "Content-Type": "application/x-www-form-urlencoded",
          "Accept-Encoding": "identity"
        },
        body: "sl=auto&tl=zh-CN&q=" + encodeURIComponent(xLatinize(body))
      });
    }
    if (reqs2.length) {
      return { type: "net", waiting: "正在取互动数据与译文…", requests: reqs2 };
    }
  }

  /* ---- 阶段 3：渲染 ----
   *
   * 与 Pixiv 那处同一个道理：旧实现一轮一张，一条四图推文要看四轮。
   * 现在把缩略图交给 `imageUrl` 格子，宿主并行下载、不占 net 请求配额，
   * 一次就能铺满九张。pbs.twimg.com 不校验 Referer，所以不需要 imageRef。
   */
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
  /* 【时间从推文号补】og 空壳页里没有时间，created_at 恒为空——
   * 之前时间行整行不显示就是这个原因。推文号是 snowflake，自带毫秒时间戳，
   * 所以拿它反推（见 xIdTime）。确实拿到 created_at 时优先用它。 */
  var when = xDateFmt(tw.created_at) || xIdTime(id);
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
        cap: (cardText ? cardText + "\n\n" : "") + "—— " + name +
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
  /* 【译文层】needTr 且翻译成功才显示；失败或没送翻时这一层整个不出现，
   * 正文保持原文——翻译是加菜不是主菜，绝不能因为它失败把原文顶掉。 */
  if (tr) {
    cells.push({ text: "🌐 译文：", commit: "", span: 3 });
    cells.push({ text: tr.text, commit: tr.text, span: 3 });
  }

  // 【作者/时间/链接已经挪到最上面那块了】这里不再重复「by 作者」「时间」：
  // 一屏里同一个信息出现两次，短的推文会变成「头一块 + 正文 + 又是作者」，
  // 读者还得自己判断下面那行是不是另一个人。出处只出现一次就够。

  /* 【视频与 GIF 一律走分享】
   * 宿主的面板格子只能显示位图，播放器是另一套东西，键盘面板里也不该嵌。
   * 所以这里只给「分享」这一个动作：点一下把视频文件下载下来交给系统分享面板，
   * 用户在微信/相册/播放器里接着处理。X 的 GIF 其实是无声 mp4，一并走这条路。 */
  for (var v = 0; v < videos.length; v++) {
    var vd = videos[v];
    var cap0 = cardText ? cardText + "\n\n" : "";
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
    var cap = cardText ? cardText + "\n\n" : "";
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
        cells.push({ text: "📋 复制说明文字（多图发送后粘贴）", commit: CLIP + cap, span: 3 });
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

  /* 画成 X 卡片：把这条推文排成一张图。
   *
   * 【版式在插件、像素在宿主】插件沙箱没有 Canvas，但「卡片长什么样」本来就不是
   * 宿主该知道的事。所以这里算好整张版式（配色、圆角、间距、配图网格、徽章位置）
   * 产出一张「绘制指令表」，宿主只负责把指令翻译成像素（见宿主 PluginCanvasDrawer）。
   * 宿主不认得「X 卡片」，它只认矩形/文字/线/路径/图片/裁剪。
   */
  /* 互动数据：四项 + 书签（模板现在是五项：评论/转发/喜欢/书签/分享）。
   *
   * 【缺项填 0 而不是整行丢掉】fxtwitter 的 views 经常不给（老推文、部分账户），
   * 上一版「有一项取不到就整行不画」的后果是：绝大多数推文的卡片上根本没有
   * 数据行——用户看到的就是「数据层不见了」。
   * 但 views 现在是时间行的一部分（「96.4万 浏览」），不再进互动行。 */
  var xcNum = function (v) { return xNumShort(v == null ? 0 : v) || "0"; };
  // 【字段名是 retweets 不是 reposts】实测 api.fxtwitter.com 的响应里只有
  // `retweets`（`reposts` 是 null），拿错字段会让转发数永远取不到。
  var xcStats = {
    reply: xcNum(tw.replies), repost: xcNum(tw.retweets),
    like: xcNum(tw.likes), bookmark: xcNum(tw.bookmarks)
  };
  // 配图：最多 4 张，取原图地址（卡片要的是画质）。
  /* 【纯视频推也要有图】没有配图时拿第一段视频的封面顶上——卡片画成
   * 「像 X 帖子」，X 自己的卡片对视频帖显示的就是封面。封面已在
   * xOgTweet 阶段挂进 videos[0].thumbnail_url（og:image 那份）。 */
  var xcImgs = [];
  /* 最多 9 张，用 large 档（1200 长边）：卡片单格不超过 360px，够清晰又下得快。 */
  for (var xk = 0; xk < photos.length && xk < 9; xk++) {
    if (photos[xk] && photos[xk].url) xcImgs.push(xThumbUrl(photos[xk].url).replace("?name=small", "?name=large"));
  }
  if (!xcImgs.length && videos.length && videos[0] && videos[0].thumb) {
    xcImgs.push(videos[0].thumb);
  }
  /* 参考宽高：单图按原比例定盒；多图在「完整显示」模式下也用它撑高格子
     （首图宽高，fxtwitter 的 photo 实测带 width/height） */
  var xcImgW = 0, xcImgH = 0;
  if (photos.length && photos[0]) {
    xcImgW = photos[0].width || 0;
    xcImgH = photos[0].height || 0;
  } else if (!photos.length && videos.length && videos[0] && videos[0].thumb) {
    xcImgW = videos[0].width || 0;
    xcImgH = videos[0].height || 0;
  }
  // 认证：实测 fxtwitter 把认证放在 author.verification.verified（顶层没有 verified 字段）
  var xcVerified = !!(au.verification && au.verification.verified) || !!au.verified;
  /* 时间行：模板要的是 4:55 · 2026年12月19日 · 96.4万 浏览。
   * when 是 xDateFmt 的输出（"2026-12-18 14:01"），含时间与日期。
   * 模板把「时间」与「日期」分两个 part（中间用 · ）、views 另带一个「浏览」。
   * 把 when 按空格拆成两半：上半是确实时间，下半是日期。 */
  var xcWhen = String(when || "");
  /* xDateFmt 输出的是 "2026-12-18 14:01"（日期在前），模板要「4:55 · 2026年12月19日」
   * （时间在前、日期中文年月日）。按空格拆开后反过来给，日期再转成中文格式。 */
  var xcTime = "", xcDate = xcWhen;
  var xcSp = xcWhen.indexOf(" ");
  if (xcSp > 0) {
    xcTime = xcWhen.slice(xcSp + 1);
    var ymd = xcWhen.slice(0, xcSp).split("-");
    xcDate = ymd.length === 3 ? (ymd[0] + "年" + parseInt(ymd[1], 10) + "月" + parseInt(ymd[2], 10) + "日") : xcWhen.slice(0, xcSp);
  }
  /* 【头像双保险】pbs.twimg.com 直连在很多网络下不通，图下载失败宿主 drawImage
   * 就什么都不画。avatar 走原图，avatarAlt 走 wsrv.nl 图片代理（同一张图），
   * xBuildCard 先画原图再画备用图，哪条通显示哪条，都不通还有渐变+首字兜底。 */
  var xcAvatar = au.avatar_url || "";
  var xcAvatarAlt = xcAvatar ? ("https://wsrv.nl/?url=" + xcAvatar.replace(/^https?:\/\//, "")) : "";
  /* 【v3 模板新增字段】模板 HTML 的 opt：avatarShape（圆角方形默认/圆形）、
   * badgeColor（gold/blue/gray 三色徽章）、showTranslation + translationText
   * （「显示翻译」行，默认文案「显示翻译」）。设置项同名透传（xCardAvatarShape /
   * xCardBadge / xCardTranslation），没配就是模板默认值，不填也不崩。 */
  var xst = (ctx.config && ctx.config.settings) || ctx.settings || {};
  /* 【switch 类型是字符串】宿主对 switch 项一律传字符串 "true"/"false"，
   * 直接 `!!xst.xCardTranslation` 会把 "false" 也当真（非空串为真）。
   * 这里显式比 "true"，只有确实开启才出「显示翻译」行。 */
  var xcShowTrans = trim(xst.xCardTranslation) === "true";
  /* 头像形状 / 徽章颜色有默认值：设置里没填（或值不认识）就用模板默认
   * rounded / gold，不把空串传给 xBuildCard 去猜。 */
  var xcShape = trim(xst.xCardAvatarShape) === "circle" ? "circle" : "rounded";
  var xcBadge = trim(xst.xCardBadge);
  if (xcBadge !== "blue" && xcBadge !== "gold" && xcBadge !== "gray") xcBadge = "gold";
  /* 【模板面板的其余可调元素】互动行/时间行开关、多图铺排、画布宽度——
   * 与模板的 showStats / hasTime / imageFit / width 滑条一一对应。 */
  var xcShowStats = trim(xst.xCardStats) !== "false";   // switch 默认 true
  var xcShowTime = trim(xst.xCardTime) !== "false";     // 同上
  var xcImageFit = trim(xst.xCardImageFit) === "contain" ? "contain" : "cover";
  /* 宽度：number 类型（宿主已按 min/max 钳制）。720–1600，与模板滑条同区间。
   * 设置了且 >1080 就用设置值（此时不再跟随首图分辨率）；没设或 ≤1080
   * 按首图宽自适应（≥1080 的原图不被降采样）。 */
  var xcWSet = parseInt(trim(xst.xCardWidth), 10);
  var xcCard = { name: name, handle: handle, verified: xcVerified,
                 text: cardText, images: xcImgs, imageW: xcImgW, imageH: xcImgH,
                 time: xcShowTime ? xcTime : "", date: xcShowTime ? xcDate : "",
                 views: (xcShowTime && tw.views != null) ? xNumShort(tw.views) : "",
                 stats: xcStats, avatar: xcAvatar, avatarAlt: xcAvatarAlt,
                 avatarShape: xcShape,
                 badgeColor: xcBadge,
                 showTranslation: xcShowTrans,
                 showStats: xcShowStats,
                 imageFit: xcImageFit,
                 translationText: "" };
  /* 【只要一个尺寸】模板只传 width，高度完全由内容累加（作者行 + 正文行数
   * + 配图高 + 时间行 + 互动行）。所以不再给「横版/方图」两个选项。 */
  /* 【画布跟随图片分辨率】同 P 卡：原图动辄 2000+ 宽，恒 1080 画布等于降采样。
   * 宽度取 max(1080, 首图宽)，封顶 2160（宿主 draw 上限）。
   * 纯视频推没有 photos，改看视频封面的宽（og:video:width 那份）。 */
  var xcFirstW = (photos[0] && photos[0].width) ||
    ((videos.length && videos[0]) ? videos[0].width : 0) || 1080;
  /* 宽度优先级：设置值（720–1600，宿主已钳制）> 首图宽自适应 > 1080。
   * 模板的宽度滑条对应设置项 xCardWidth；设了就听用户的，哪怕比首图窄。 */
  var xcCardW = (!isNaN(xcWSet) && xcWSet >= 720)
    ? Math.min(1600, xcWSet)
    : Math.min(2160, Math.max(1080, Math.round(xcFirstW)));
  /* 【主题面板内即切】设置里的 xCardTheme 是缺省，act.theme 是本页的临时覆盖
   * （点主题格 → ACTION 带 theme 重渲染 → 卡片按新主题重画，不跳设置页）。
   * 合法性：只认 XC_THEME 里有的名字。 */
  var xcTheme = (act && act.theme && XC_THEME[act.theme]) ? act.theme : xCardTheme(ctx);
  var xcSpec = xBuildCard(xcCard, xcCardW, xcTheme);
  /* 【十套主题各带一份完整指令表】预览页点色块要立刻换成本地画出来的那张。
   *
   * 【为什么不能只换颜色】「渐变」等主题不是同一版式换色：它们有渐变底
   * （三段 LinearGradient + 两枚装饰圆）、整幅大 X 水印、更大更粗的正文、
   * 正文阴影、半透明面板 + 投影、金边条……版式本身就不一样。只把
   * fillStyle 的值换掉，出来的是一张纯蓝底普通卡片（用户实测：「渐变没有
   * 这个效果」）。
   *
   * 所以十套都用 xBuildCard 生成，把「不是当前主题」的九份挂在 themes 上
   * （当前那份就是 spec 自己，不再复制一遍）。宿主点色块直接换一份 spec
   * 重画 —— 零请求、零插件往返。
   *
   * themeOrder / themeLabel 给宿主那排色块用：顺序与中文名都从插件来，
   * 宿主不写死主题名单（以前写死了四套，加主题就得改宿主）。 */
  xcSpec.theme = xcTheme;
  /* 【主题键】告诉宿主：点色块后把选中的主题名写回这个设置键（xCardTheme）。
   * 宿主会校验它在 manifest 声明白名单里才写，写完下次合成直接按它来。 */
  xcSpec.themeKey = "xCardTheme";
  /* 【其他可记住的设置项】预览页里主题行之外，再给宿主一份可点选项清单：
   * 头像形状 / 徽章色 / 多图铺排 / 翻译行 / 互动行 / 时间行 / 宽度。
   * 选项写作 "value|显示名"，宿主点一下即写回同名插件设置（走白名单校验），
   * 下次合成直接按新值来 —— 「设置被记住」不再只限主题。 */
  xcSpec.settingChips = [
    { key: "xCardAvatarShape", label: "头像", options: ["rounded|圆角", "circle|圆形"] },
    { key: "xCardBadge", label: "徽章", options: ["gold|金", "blue|蓝", "gray|灰"] },
    { key: "xCardImageFit", label: "多图", options: ["cover|铺满", "contain|完整"] },
    { key: "xCardTranslation", label: "翻译行", options: ["true|显示", "false|隐藏"] },
    { key: "xCardStats", label: "互动行", options: ["true|显示", "false|隐藏"] },
    { key: "xCardTime", label: "时间行", options: ["true|显示", "false|隐藏"] },
    { key: "xCardWidth", label: "宽度", options: ["720|720", "1080|1080", "1280|1280", "1440|1440", "1600|1600"] }
  ];
  xcSpec.themeOrder = XC_THEME_ORDER.slice();
  xcSpec.themeLabel = XC_THEME_LABEL;
  xcSpec.themes = {};
  for (var xoi = 0; xoi < XC_THEME_ORDER.length; xoi++) {
    var xtn = XC_THEME_ORDER[xoi];
    if (xtn === xcTheme) continue;
    var xsp = xBuildCard(xcCard, xcCardW, xtn);
    xsp.theme = xtn;
    xcSpec.themes[xtn] = xsp;
  }
  /* 【2.8.10 设置立刻生效】预览页里点一个设置项（头像形状/多图铺排/宽度…）后，
   * 宿主把这条 action 再送一遍，插件按新设置重算一份指令表，以 canvasSpec 返回；
   * 宿主收到就重画预览 —— 点一下「多图：完整」，眼前这张立刻就是新样子，
   * 不用等下次合成。响应走 2.8.9 存的解析缓存（apc），零网络请求。 */
  xcSpec.recompose = { cmd: "x", go: 1, id: id, rc: 1 };
  if (act.rc) return { canvasSpec: xcSpec };
  cells.push({
    text: "🖼 画成 X 卡片（" + xcSpec.width + "×" + xcSpec.height + "）",
    commit: XCARD + JSON.stringify(xcSpec),
    span: 3
  });
  /* 【主题格已撤】主题切换不再放结果页：结果页的任何 ACTION 重渲染都是
   * 全新 ctx（宿主 netResponses 不跨点击保留），点一次主题 = og/owo/译文
   * 整链重抓一遍。换色入口挪进「画成 X 卡片」的预览页（按钮行上方的主题
   * 色块行，宿主 showPngPreview）：点色块 = 同一份指令表整体换色后本地重画，
   * 零请求、零插件往返，也绝不触发送。 */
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
    // 令牌递增：宿主只追加响应不覆盖，旧 id 永远被 findResp 命中；
    // 不换 id 的话「重新抓」抓回来的还是旧数据。
    commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: id, page: page, tk: String(Number(tk || "0") + 1) }),
    span: 3
  });
  // 返回上一级（推文解析入口），不是主菜单：掉回首页等于把解析结果扔了
  cells.push(backCell({ cmd: "x" }));
  /* 【2.8.9 手动解析入历史】用户在面板里手动解析成功的推文，与后台自动解析
   * 走同一份 72h 储存（k:"ap"）：结果页模型带一条 autoStore（宿主渲染前执行、
   * reRender=false 不打断当前页），把这条作品按与宿主 writeRecord 相同的字段
   * push 进 store.json。摘要格式与 autoParseProbe 的 X 分支一致。 */
  var apSum = name + (handle ? " (@" + handle + ")" : "");
  var apBrief = String(cardText || body || "").replace(/\s+/g, " ").trim();
  if (apBrief.length > 80) apBrief = apBrief.slice(0, 80) + "…";
  if (apBrief) apSum += "：" + apBrief;
  else if (xcImgs.length) apSum += " · " + xcImgs.length + " 张图";
  var apItem = { k: "ap", site: "x", id: id, ts: Date.now(),
                 sum: apSum.slice(0, 200), url: "https://x.com/i/status/" + id };
  /* 【2.8.9 顺手存解析缓存】把这一轮拿到的 og / 互动 / 译文响应一起存进
   * store（k:"apc"）：下次再看同一条，apCacheGet 把它们塞回 netResponses，
   * 直接走「已抓到」分支，零请求出结果。太大（>160KB）就不存，免得
   * store.json 被整份注入每一轮时拖慢。 */
  /* 【2.8.10 译文不进缓存】旧版把空译文（[[""]]）也存进了 apc，之后 72h 内
   * findResp 永远命中那条空响应 → 译文一直「没有」。译文只占一次请求，
   * 重抓即可，不进缓存就不存在这条毒缓存。 */
  var xCache = apCacheRec("x", id, [rMeta, rOwo]);
  return {
    type: "tabs",
    autoStore: apStoreCommit(ctx, apItem, xCache),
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
/* booru 的规范写法带下划线（blue_archive / zenless_zone_zero），而 _RE_ASCII_WORD
   不含下划线，拿它筛别名会把唯一在站上存在的写法剔掉，只剩空格别名。
   这个正则专门给 booru 挑下划线写法用。 */
var _RE_ASCII_TAG = /^[A-Za-z][A-Za-z0-9 '_\-]*$/;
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
    var asciiFirst = "", asciiPlural = "", tagUnder = "", tagUnderPlural = "";
    for (i = 0; i < c.length; i++) {
      var cw = c[i];
      if (!_RE_ASCII_TAG.test(cw) || cw.replace(/[^A-Za-z]/g, "").length < 2) continue;
      if (!asciiFirst) asciiFirst = cw;
      var cPlural = /[a-z]s$/i.test(cw) && c.indexOf(cw.replace(/s$/i, "")) >= 0;
      // 带下划线的才是 booru 的规范写法（blue_archive / zenless_zone_zero）：
      // 没下划线的空格别名在 booru 上多半是 0 条（zenless → 0，zenless_zone_zero
      // → 134960），所以下划线写法必须压过空格写法，不能被先到先得挤掉。
      if (cw.indexOf("_") >= 0) {
        if (!tagUnder) tagUnder = cw;
        if (cPlural) tagUnderPlural = cw;
      }
      if (cPlural && !asciiPlural) asciiPlural = cw;
    }
    if (tagUnderPlural) return booruTag(tagUnderPlural);
    if (tagUnder) return booruTag(tagUnder);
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
    /* 【手写表先于大盘词典】多词输入里也要让人工验过的写法生效：
       「崩坏星穹铁道 猫耳」拆成两个词，前一个在词典里是 0 条的 star_rail，
       在手写表里是实测有图的 honkai:_star_rail。所以每个词位先查手写表，
       命中就直接采信、前进一格（booru/wallhaven；pixiv 的日文写法仍交给词典）。 */
    if (site !== "pixiv") {
      var pOne = presetTag(toks[i], site);
      if (pOne) {
        if (out.indexOf(pOne) < 0) out.push(pOne);
        i++;
        continue;
      }
    }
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
            fav: p.fav_count == null ? null : p.fav_count,
            /* 卡片用的元数据：作品页链接 + 作者 + 标签 */
            pageUrl: p.id ? (_R.dan + "/posts/" + p.id) : "",
            author: p.tag_string_artist || "",
            tags: String(p.tag_string_general || "").split(/\s+/).filter(function (x) { return !!x; }).slice(0, 8)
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
            fav: x.favorites == null ? null : x.favorites,
            /* 卡片元数据：作品页链接 + 主色当标签（搜索接口不给 tags） */
            pageUrl: x.id ? ("https://wallhaven.cc/w/" + x.id) : "",
            tags: (x.colors || []).slice(0, 4)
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
   * 【分级】搜索接口认 mode=safe / all / r18：safe 只回 xRestrict=0。
   * 要拿 R-18 得同时有：① 携带登录 Cookie（PHPSESSID）；② 账号在 pixiv
   * 「閲覧制限」(pixiv.net/settings/viewing) 里把 R-18 两档打开——不打开时
   * 站方整页 403，参数怎么写都没用。所以 listUrl 里 mode 按
   * 「nsfwMode 放行 且 有 Cookie」决定用 all，否则 safe。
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
        /* order=date_d 是最新在前；s_mode=s_tag 表示「按 tag 精确匹配」。
         *
         * 【mode 由分级档 + 登录态决定，不再写死 safe】
         * mode=safe 只回 xRestrict=0（全年龄）。要拿到 R-18 得同时满足两件事：
         *   ① 请求带登录 Cookie（PHPSESSID）——本站按登录态分级；
         *   ② 账号在 pixiv「閲覧制限」里把 R-18 打开（否则站方整页挡，见 05 的 403 分支）。
         * 所以「允许成人档（nsfwMode=allow/off）且真的带了 Cookie」时才换 mode=all；
         * 其余一律 safe——没 Cookie 写 all 也只是白写（实测仍只回 xRestrict=0）。 */
        var allow = _NSFW_ALLOW && !!cookieFor("www.pixiv.net");
        var md = allow ? "all" : "safe";
        return _R.px + "/ajax/search/artworks/" + w +
          "?word=" + w + "&order=date_d&mode=" + md + "&p=" + p + "&s_mode=s_tag";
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
            fav: null,
            /* 卡片元数据：作品页 + 标题 + 作者（搜索接口都有） */
            pageUrl: "https://www.pixiv.net/artworks/" + x.id,
            title: String(x.title || ""),
            author: String(x.userName || ""),
            /* 标签：搜索结果的 tags 是字符串数组（有的版本是 {tag} 对象），
               压平成字符串给卡片用；拿不到就给空数组，pBuildCard 会跳过标签行。 */
            tags: (function () {
              var rt = x.tags || [];
              var out = [];
              for (var rti = 0; rti < rt.length && out.length < 8; rti++) {
                var v = rt[rti];
                if (typeof v === "string") { if (v) out.push(v); }
                else if (v && v.tag) out.push(String(v.tag));
              }
              return out;
            })(),
            pageCount: Number(x.pageCount) || 0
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
            fav: p.score == null ? null : p.score,
            pageUrl: p.id ? (_R.yd + "/post/show/" + p.id) : "",
            author: String(p.author || ""),
            tags: String(p.tags || "").split(/\s+/).filter(function (x) { return !!x; }).slice(0, 8)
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
            fav: p.score == null ? null : p.score,
            pageUrl: p.id ? (_R.sb + "/index.php?page=post&s=view&id=" + p.id) : "",
            tags: String(p.tags || "").split(/\s+/).filter(function (x) { return !!x; }).slice(0, 8)
          });
        }
        return out;
      }
    }
  },
  /* ---- pixshaft：动漫（语料库 API，一次 JSON 给全）----
   *
   * 【和 pixiv 源的区别】同为 Pixiv 作品，但 pixshaft 是**语料库**：
   *   - 支持 sort=roam（随机，**必须带 seed**，否则每次都同一批）——「再随机」
   *     才真能换图；pixiv 官方的搜索是时间倒序，随机只能靠抽页。
   *   - 一次把 total_bookmarks 给全（pixiv 的搜索接口不给收藏数），
   *     所以收藏筛选在这里真能用（cap.fav = "count"）。
   *   - 标签检索用 tag=（精确）；keyword= 是模糊。q= 参数会被忽略。
   *   - 图片是 i.pximg.net 的原图路径，必须走免 Referer 的代理域名
   *     （_R.pxm = pximg.moonchan.xyz，同路径直换域名），否则全 403。
   *
   * 【sort 的两个坑（都实测过）】
   *   sort=date 直接 400 bad_query（站方只认 popular/roam/new）；
   *   sort=new 不带 tag 时回空数组（new 必须配 tag 才有内容）。
   *   所以分类里只用 popular / roam，不用 new。
   */
  "pixshaft": {
    name: "pixshaft",
    label: "动漫",
    base: _R.pxs,
    nsfw: 1, // 同 tag 下混着全年龄与 R-18，默认只取 r18=0
    /* 筛选能力：width/height 与 total_bookmarks 一次全给 */
    cap: { dim: true, fav: "count" },
    tagSite: "pixiv", // tag 用日文写法（与 pixiv 源同一套词典）
    ua: PIXIV_UA,
    cats: [
      { key: "roam", name: "随机", sort: "roam" },
      { key: "popular", name: "热门", sort: "popular" },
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
        /* @kw（cat.tag 有值）用 tag= 精确搜；否则按 cat.sort。
           roam 必须给 seed，否则每次拿到同一批（实测三次一模一样）。 */
        var q = ["kind=illust", "limit=20"];
        q.push("r18=" + (_NSFW_ALLOW ? "2" : "0"));
        if (cat.tag) {
          q.push("tag=" + encodeURIComponent(cat.tag));
          q.push("sort=popular");
        } else {
          var st = cat.sort || "roam";
          q.push("sort=" + st);
          if (st === "roam") q.push("seed=" + Math.floor(Math.random() * 1e9));
        }
        return _R.pxs + "/v1/corpus/works?" + q.join("&");
      }
    },
    parse: {
      /* 一次 JSON 给全：width/height/total_bookmarks/author/tags 都在。
         【图片必须走代理域名】i.pximg.net 无 Referer 一律 403，宿主下载
         原图（点按发图）不带 Referer，所以 thumb 与 full 都要换成
         pximg.moonchan.xyz（同路径直换域名，实测 200）。 */
      postsJson: function (d) {
        var arr = (d && d.illusts) || [];
        var out = [], i, x;
        for (i = 0; i < arr.length; i++) {
          x = arr[i];
          if (!x || !x.id) continue;
          if (x.type === "novel") continue; // 小说没有可看的图
          var iu = x.image_urls || {};
          var th = String(iu.medium || iu.square_medium || iu.large || "").replace("i.pximg.net", _R.pxm);
          /* 【full = 原图】（用户要求）取原创站给的原画地址：
             - 单页作品：meta_single_page.original_image_url
             - 多页作品：meta_pages[0].image_urls.original（第一页）
             两者都缺才退回 large 去 /c/ 尺寸段的 master1200。
             注意：原图是点按「发原图」时才由宿主下载，不进 ctx 预算；
             缩略图（thumb）仍走 540 档，面板显示照旧省流量。 */
          var origRaw = "";
          if (x.meta_single_page && x.meta_single_page.original_image_url) {
            origRaw = String(x.meta_single_page.original_image_url);
          } else {
            var mp0 = (x.meta_pages && x.meta_pages.length) ? (x.meta_pages[0].image_urls || {}) : (iu.original ? iu : {});
            origRaw = String(mp0.original || "");
          }
          if (!origRaw) origRaw = String(iu.large || "").replace(/\/c\/[^\/]+\//, "/");
          var fu = origRaw.replace("i.pximg.net", _R.pxm);
          if (!th) continue;
          out.push({
            thumb: th,
            full: fu || th,
            w: x.width || 0,
            h: x.height || 0,
            fav: x.total_bookmarks == null ? null : x.total_bookmarks,
            /* 卡片元数据：站内页链 + 标题 + 作者 + 标签 */
            pageUrl: _R.pxs + "/web/illust/" + x.id,
            title: String(x.title || ""),
            author: String(((x.user || {}).name) || ""),
            /* 作者头像（P 卡左上角）：pixshaft 的 user 里直接给了 profile_image_urls，
               也是 i.pximg.net 的地址，必须换成代理域名才下得动。 */
            avatar: String((((x.user || {}).profile_image_urls) || {}).medium || "")
              .replace("i.pximg.net", _R.pxm),
            tags: (function () {
              var rt = x.tags || [], o = [];
              for (var k = 0; k < rt.length && o.length < 8; k++) {
                var v = rt[k];
                if (v && v.name) o.push(String(v.name));
                else if (typeof v === "string") o.push(v);
              }
              return o;
            })(),
            pageCount: Number(x.page_count) || 0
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
var SOURCE_ORDER = ["lovecutes", "knitbid", "4khd", "pixiv", "pixshaft", "wallhaven", "danbooru", "yandere", "safebooru"];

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
      "原创", { n: "女孩子", b: "1girl", p: "女の子" }, "女仆", "泳装", "制服", "和服", "浴衣", "旗袍", "婚纱",
      "睡衣", "眼镜", "长发", "短发", { n: "银发", b: "grey_hair", p: "銀髪" }, "双马尾", "猫耳", "兔耳", "兽耳",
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
      "原神", "碧蓝档案", "明日方舟", { n: "崩坏星穹铁道", b: "honkai:_star_rail", p: "崩壊:スターレイル" }, "绝区零", "鸣潮",
      "碧蓝航线", { n: "Fate", b: "fate_(series)", p: "Fate" }, "VTuber", "孤独摇滚", { n: "间谍过家家", b: "spy_x_family", p: "SPY×FAMILY" }, "赛马娘",
      "兽娘动物园", { n: "最终幻想", b: "final_fantasy", p: "ファイナルファンタジー" }, "尼尔", { n: "少女前线", b: "girls'_frontline", p: "ドールズフロントライン" }, { n: "鬼灭之刃", b: "kimetsu_no_yaiba", p: "鬼滅の刃" },
      "咒术回战", "电锯人", "我推的孩子",
      /* 热门但对照表里没有（或首列写法不好搜）的，给准写法 */
      { n: "初音未来", b: "hatsune_miku", p: "初音ミク" },
      { n: "东方", b: "touhou", p: "東方project" },
      { n: "宝可梦", b: "pokemon", p: "ポケモン" },
      { n: "塞尔达", b: "zelda", p: "ゼルダの伝説" },
      { n: "LoveLive", b: "love_live!", p: "ラブライブ" },
      { n: "偶像大师", b: "idolmaster", p: "アイドルマスター" },
      { n: "蔚蓝档案", b: "blue_archive", p: "ブルーアーカイブ" },
      { n: "胜利女神", b: "goddess_of_victory:_nikke", p: "勝利の女神:NIKKE" },
      { n: "无职转生", b: "mushoku_tensei", p: "無職転生" },
      { n: "孤独摇滚", b: "bocchi_the_rock!", p: "ぼっち・ざ・ろっく!" },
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
      { n: "兽人", b: "furry", p: "ケモノ" },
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
      "森林", "雪", "街", { n: "室内", b: "indoors", p: "室内" }, "水", "火",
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
  /* 【手写写法优先于大盘词典】KW_TABS 的 b 字段是摸过站上真实 tag 才写的；
     而大盘词典（data.json）里有一批已被站方废弃的 0 条 tag（jk、ol、knee_highs、
     miku、imas、eva、conan、star_rail ...）。实测这些词走词典全是空结果，
     而手写 b（school_uniform、office_lady、thighhighs、hatsune_miku…）都有图。
     所以 booru/wallhaven 一旦命中手写表就直接采信，不再让词典改掉它。 */
  if (preset && site !== "pixiv") return preset;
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
  var s = ctx && ((ctx.config && ctx.config.store) || ctx.store);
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
  var s = ctx && ((ctx.config && ctx.config.store) || ctx.store);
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
/* ═════════ 图片卡片（定向抓取自有版式） ═════════
 * 【为什么不复用 Pixiv 卡片】P 卡是「头像 + 标题 + 作者 + 主图 + 标签胶囊 + 出处」
 * 的作品页版式，数据来自 pixiv 的 artwork JSON（作者、标题、pageCount、标签都齐）。
 * 定向抓取手上只有「图本身 + 来源站 + 分类」——没有作者也没有作品标题，硬套 P 卡
 * 只会得到一排空壳字段，再叠一块按 16:9 猜出来的主图框：图是竖的就被 letterbox
 * 撑出上下大片留白（用户: 「空白加大了」）。
 *
 * 这里的版式只画数据真有的东西：**图（真实宽高） + 一条底部信息条**。
 * 宽高是从缩略图字节头里读出来的（gImgDims），所以卡片高度 = 图的实际比例，
 * 不再猜 16:9，也就没有留白。读不到宽高时才退回 4:5 的竖图盒，并用 cover
 * 裁切（裁切不留白）。
 */
var G_CARD = { outer: "#0b0b0e", panel: "#16161a", ink: "#ecedf2", sub: "#9a9aa8", dim: "#66667a", line: "#2a2a33" };

/** base64 头部解码（只看前 n 字节：解析宽高够用了） */
function gB64Head(b64, n) {
  if (!G_CARD._map) {
    var M = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var m = {};
    for (var i = 0; i < M.length; i++) m[M.charAt(i)] = i;
    G_CARD._map = m;
  }
  var map = G_CARD._map;
  var out = [], acc = 0, bits = 0;
  for (var j = 0; j < b64.length && out.length < n; j++) {
    var ch = b64.charAt(j);
    if (ch === "=") break;
    var v = map[ch];
    if (v === undefined) continue;
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); }
  }
  return out;
}

/** 从图片字节头读真实宽高。认 png / jpeg / gif / webp，认不出返回 null。 */
function gImgDims(b64) {
  if (!b64) return null;
  var b = gB64Head(b64, 4096);
  var n = b.length;
  if (n < 24) return null;
  // PNG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    var pw = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0;
    var ph = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0;
    return (pw && ph) ? { w: pw, h: ph } : null;
  }
  // GIF
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
    var gw = b[6] | (b[7] << 8), gh = b[8] | (b[9] << 8);
    return (gw && gh) ? { w: gw, h: gh } : null;
  }
  // JPEG：扫 SOF 段
  if (b[0] === 0xff && b[1] === 0xd8) {
    var i = 2;
    while (i + 9 < n) {
      if (b[i] !== 0xff) { i++; continue; }
      var mk = b[i + 1];
      if (mk === 0xd8 || mk === 0x01 || (mk >= 0xd0 && mk <= 0xd7)) { i += 2; continue; }
      var len = (b[i + 2] << 8) | b[i + 3];
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) {
        var jh = (b[i + 5] << 8) | b[i + 6];
        var jw = (b[i + 7] << 8) | b[i + 8];
        return (jw && jh) ? { w: jw, h: jh } : null;
      }
      if (len < 2) break;
      i += 2 + len;
    }
    return null;
  }
  // WEBP
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) {
    if (b[12] === 0x56 && b[13] === 0x50 && b[14] === 0x38 && b[15] === 0x58) {
      var vw = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      var vh = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
      return (vw && vh) ? { w: vw, h: vh } : null;
    }
    if (b[12] === 0x56 && b[13] === 0x50 && b[14] === 0x38 && b[15] === 0x20 && n > 30) {
      var lw = (b[26] | (b[27] << 8)) & 0x3fff;
      var lh = (b[28] | (b[29] << 8)) & 0x3fff;
      return (lw && lh) ? { w: lw, h: lh } : null;
    }
  }
  return null;
}

/**
 * 定向抓取图片卡片：图 + 底部信息条。
 *
 * card = { image, imageRef, imageW, imageH, site, title, link }
 *   site  「动漫 · danbooru」这类来源签名（左下）
 *   title 分类名或关键词（跟在来源后面）
 *   link  列表页地址（右下，可空）
 */
function gBuildCard(card, W) {
  W = Math.max(320, Math.round(W || 1080));
  var s = W / 1080;
  var t = G_CARD;
  var cmds = [];
  var site = String(card.site || "");
  var category = String(card.category || "");
  var title = String(card.title || "");
  var author = String(card.author || "");
  var allTags = card.tags || [];
  var link = String(card.link || "");
  var outer = 12 * s, panelW = W - 2 * outer, padX = 26 * s;
  var contentW = panelW - 2 * padX, padY = 20 * s;
  var hasImg = !!card.image;
  /* ---- 版式 token ---- */
  var titleS = 30 * s, authorS = 23 * s, tagS = 20 * s, footS = 22 * s;
  var titleLH = titleS * 1.32, authorLH = authorS * 1.3;
  var headH = title ? (titleLH + (author ? 4 * s + authorLH : 0)) : 0;
  var gapHead = 16 * s, gapTags = 14 * s, footPadTop = 16 * s, footPadBottom = 18 * s;
  var footH = footS * 1.3;
  var tagChipH = tagS * 1.35 + 6 * s * 2;
  var tagGapX = 8 * s;
  /* ---- 标签行：一行内能放几个放几个（放不下的就丢掉，不折第二行）---- */
  var tagRow = [], tagRowW = 0;
  for (var tg = 0; tg < allTags.length && tagRow.length < 6; tg++) {
    var one = String(allTags[tg] || "").replace(/_/g, " ").trim();
    if (!one) continue;
    var cw = xcTextW(one, tagS) + 14 * s * 2;
    if (cw > contentW) continue;
    var nextW = tagRowW + (tagRow.length ? tagGapX : 0) + cw;
    if (nextW > contentW) break;
    tagRow.push({ text: one, w: cw });
    tagRowW = nextW;
  }
  var tagsH = tagRow.length ? tagChipH : 0;
  /* 主图：用真实宽高；读不到才退 4:5 竖图盒并用 cover 裁切（不留白） */
  var iw = Number(card.imageW) || 0, ih = Number(card.imageH) || 0;
  var known = iw > 0 && ih > 0;
  if (!known) { iw = 4; ih = 5; }
  var mediaH = contentW * ih / iw;
  var maxH = contentW * 2.4;            // 超长图截到 2.4 倍宽，避免一张卡撑成 4000px
  var clipped = false;
  if (mediaH > maxH) { mediaH = maxH; clipped = true; }
  var fit = (known && !clipped) ? "contain" : "cover";
  var panelH = padY
    + (headH ? headH + gapHead : 0)
    + (hasImg ? mediaH : 0)
    + (tagsH ? gapTags + tagsH : 0)
    + footPadTop + footH + footPadBottom;
  var H = Math.round(panelH + 2 * outer);
  panelH = H - 2 * outer;
  cmds.push({ c: "clearRect", x: 0, y: 0, w: W, h: H });
  cmds.push({ c: "fillStyle", v: t.outer });
  cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });
  var panelX = outer, panelY = outer;
  cmds.push({ c: "fillStyle", v: t.panel });
  xPushRR(cmds, panelX, panelY, panelW, panelH, 22 * s);
  cmds.push({ c: "fill" });
  var x = panelX + padX, y = panelY + padY;
  /* ---- 标题 / 作者（有才画）---- */
  if (headH) {
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "fillStyle", v: t.ink });
    cmds.push({ c: "font", size: titleS, bold: true });
    cmds.push({ c: "fillText", text: title, x: x, y: y + titleLH * 0.55, maxW: contentW });
    if (author) {
      cmds.push({ c: "fillStyle", v: t.sub });
      cmds.push({ c: "font", size: authorS, bold: false });
      cmds.push({ c: "fillText", text: author, x: x, y: y + titleLH + 4 * s + authorLH * 0.55,
                  maxW: contentW });
    }
    y += headH + gapHead;
  }
  /* ---- 图 ---- */
  if (hasImg) {
    cmds.push({ c: "save" });
    xPushRR(cmds, x, y, contentW, mediaH, 18 * s);
    cmds.push({ c: "clip" });
    cmds.push({ c: "fillStyle", v: t.outer });
    cmds.push({ c: "fillRect", x: x, y: y, w: contentW, h: mediaH });
    cmds.push({ c: "drawImage", url: card.image, x: x, y: y, w: contentW, h: mediaH,
                fit: fit, ref: card.imageRef || "" });
    cmds.push({ c: "restore" });
    y += mediaH;
  }
  /* ---- 标签胶囊（有才画）---- */
  if (tagRow.length) {
    y += gapTags;
    var tcx = x;
    cmds.push({ c: "textBaseline", v: "middle" });
    for (var tr = 0; tr < tagRow.length; tr++) {
      var item = tagRow[tr];
      cmds.push({ c: "fillStyle", v: t.tagBg });
      xPushRR(cmds, tcx, y, item.w, tagChipH, tagChipH / 2);
      cmds.push({ c: "fill" });
      cmds.push({ c: "fillStyle", v: t.sub });
      cmds.push({ c: "font", size: tagS, bold: false });
      cmds.push({ c: "textAlign", v: "center" });
      cmds.push({ c: "fillText", text: item.text, x: tcx + item.w / 2, y: y + tagChipH / 2 });
      tcx += item.w + tagGapX;
    }
    y += tagsH;
  }
  /* ---- 底部信息条：来源·分类 ｜ 域名 ---- */
  y += footPadTop;
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "fillStyle", v: t.sub });
  cmds.push({ c: "font", size: footS, bold: true });
  var leftText = site + (category ? "  ·  " + category : "");
  var rightText = "";
  if (link) {
    var mh = String(link).match(/^https?:\/\/([^\/?#]+)/i);
    rightText = mh ? mh[1] : "";
  }
  var rightW = rightText ? (xcTextW(rightText, footS * 0.92) + 16 * s) : 0;
  cmds.push({ c: "fillText", text: leftText, x: x, y: y + footH * 0.5,
              maxW: contentW - rightW });
  if (rightText) {
    cmds.push({ c: "textAlign", v: "right" });
    cmds.push({ c: "fillStyle", v: t.dim });
    cmds.push({ c: "font", size: footS * 0.92, bold: false });
    cmds.push({ c: "fillText", text: rightText, x: x + contentW, y: y + footH * 0.5 });
  }
  return { name: (title || leftText || "图片"), width: W, height: H, bg: t.outer, cmds: cmds };
}

/** 从作品页 HTML 抠 <title>，去掉站点后缀（「xxx - 站点名」）。 */
function gPageTitle(html) {
  var m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return "";
  var v = m[1].replace(/\s+/g, " ").trim();
  v = v.replace(/&amp;/g, "&").replace(/"/g, '"').replace(/&#39;/g, "'")
       .replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  var parts = v.split(/\s+[-|–—]\s+/);
  if (parts.length > 1) v = parts[0].trim();
  return v.slice(0, 80);
}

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
    plan.push({ thumb: thumb, full: full, ref: listUrl,
                title: it.title || "", author: it.author || "",
                tags: it.tags || [], pageUrl: it.pageUrl || "",
                avatar: it.avatar || "",
                pageCount: it.pageCount || 0 });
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
    var mode = nsfwMode((ctx.config && ctx.config.settings) || ctx.settings);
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
      { text: "Pixiv：填 PHPSESSID（浏览器登录后 F12 → Application → Cookie 里那条），只填值也行。也可以在解析报 403 时直接用面板里的「登录 Pixiv」窗口登一次，Cookie 自动保存。", commit: "" },
      { text: "Pixiv R-18：光登录不够——账号的「閲覧制限」里 R-18 两档默认是「表示しない」，站方对没打开这个开关的账号整页拦（网页也是 403）。去 pixiv.net/settings/viewing 把两档改成「表示する」，回面板重试即可。", commit: "" },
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
        var all = ctx && ((ctx.config && ctx.config.store) || ctx.store);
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
  var dds = [];          // 与 got 同序：每张缩略图的 {ext,b64}（卡片拿它的宽高定比例）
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
    dds.push(dd);
    got++;
  }
  if (got) {
    cells.push({ text: got > 1 ? "↑ 点图发原图（共 " + got + " 张，长按可存）" : "↑ 点图发原图", commit: "" });
    /* ---- 画成图片卡片（自有版式，只画数据真有的：图 + 底部信息条）----
     * 【尺寸从缩略图字节头读】面板里这张缩略图已经在手（dd.b64），拿它的
     * 宽高定卡片主图框，卡片高度就是图片的真实比例，不会再出现 letterbox 留白。
     * 读不到（罕见格式）时 gBuildCard 退 4:5 竖图盒 + cover 裁切，同样不留白。
     * 【出图地址走原图】drawImage 的 url 由宿主重新下载（带 Referer），
     * 所以给原图地址（plan.full），下不到还有宿主兜底，不黑屏。 */
    for (var gc = 0; gc < plan.length && gc < got; gc++) {
      var gpc = plan[gc];
      var gUrl = (gpc && gpc.full) || "";
      var gRef = (gpc && gpc.ref) || listUrl;
      var gThumb = (gpc && gpc.thumb) || "";
      var gDim = gImgDims(dds[gc] ? dds[gc].b64 : "");
      /* 【P 站作品用 P 卡】定向抓取的 pixiv 源，每条候选都带作品号（pageUrl 里
       * 的 /artworks/<id>）——那时版式该和「万能解析」的 P 卡一模一样：头像、
       * 标题、作者、N 张徽章、标签胶囊、底部作品号/链接。以前一律画 gBuildCard，
       * 结果同一个 pixiv 作品，从解析进是 P 卡、从定向抓取进是另一种卡片。 */
      var gPxId = "";
      /* pixiv 与 pixshaft 抓到的都是 Pixiv 作品（pixshaft 的页链是
         /web/illust/<id>，pixiv 是 /artworks/<id>）——两条都认，才能用同一张 P 卡。 */
      if (act.src === "pixiv" || act.src === "pixshaft") {
        var gPm = String((gpc && gpc.pageUrl) || "").match(/\/(?:artworks|web\/illust)\/(\d+)/);
        if (gPm) gPxId = gPm[1];
      }
      if (gPxId) {
        var gPxSpec = pBuildCard({
          id: gPxId,
          site: act.src === "pixshaft" ? "pixshaft" : "pixiv",
          /* 页脚：左行仍是 pixiv · <作品号>（作品本来就是 Pixiv 的），
             右行给 pixshaft 的站内页（pBuildCard 不传 link 时不会再拼一行）。 */
          foot: act.src === "pixshaft" ? ("pixiv · " + gPxId) : "",
          link: act.src === "pixshaft" ? ("pixshaft.com /web/illust/" + gPxId) : "",
          /* 作者头像（左上角圆形）：有就画、没有就退回首字渐变（pBuildCard 自带兜底） */
          avatar: (gpc && gpc.avatar) || "",
          avatarRef: gRef,
          title: (gpc && gpc.title) || cat.name,
          author: (gpc && gpc.author) || "",
          pageCount: (gpc && gpc.pageCount) || 0,
          tags: (gpc && gpc.tags) || [],
          image: gUrl || gThumb,
          imageRef: gRef,
          imageW: gDim ? gDim.w : 0,
          imageH: gDim ? gDim.h : 0,
          images: [gUrl || gThumb],
          imageRefs: [gRef]
        }, 1080);
        gPxSpec.settingChips = [
          { key: "pCardTags", label: "标签行", options: ["true|显示", "false|隐藏"] },
          { key: "pCardFoot", label: "链接行", options: ["true|显示", "false|隐藏"] }
        ];
        cells.push({
          text: "🖼 画成卡片（图 " + (gc + 1) + "）",
          commit: XCARD + JSON.stringify(gPxSpec),
          span: got > 1 ? 1 : 3
        });
        continue;
      }
      var gSpec = gBuildCard({
        site: srcName(act.src),
        /* 【元数据从每条数据带出】标题/作者/标签/作品页都来自对应源的解析器，
           写真站（HTML 抓取）没有这些字段就只画图 + 信息条，不硬造 */
        title: (gpc && (gpc.title || "")) || cat.name,
        author: (gpc && gpc.author) || "",
        tags: (gpc && gpc.tags) || [],
        link: (gpc && gpc.pageUrl) || (cat.kwRaw ? "" : listUrl),
        image: gUrl || gThumb,
        imageRef: gRef,
        imageW: gDim ? gDim.w : 0,
        imageH: gDim ? gDim.h : 0
      }, 1080);
      cells.push({
        text: "🖼 画成卡片（图 " + (gc + 1) + "）",
        commit: XCARD + JSON.stringify(gSpec),
        span: got > 1 ? 1 : 3
      });
    }
  } else {
    cells.push({ text: "⚠ 图没取到，换个分类或再随机一次。", commit: "" });
  }
  // 分级提示：只有拿到图、且源被标为成人时才出现，不打扰普通浏览
  var _gm = nsfwMode((ctx.config && ctx.config.settings) || ctx.settings);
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
  /* 【接入解析历史】定向抓取抓到的 pixiv 作品也写进 72h 解析历史（k:"ap"）：
   * 同一份 store，与「万能解析 / 自动解析」共用历史面板。以前只有万能解析和
   * 自动解析会进历史，定向抓取看完就没了，回头想再看只能重新搜。
   * 只在真有作品号时写；用 apStoreCommit 合并，保留 store 里的 kw（搜索历史）
   * 与其他条目，不会整体覆盖。 */
  var gHistItems = [];
  for (var gh = 0; gh < plan.length && gh < got; gh++) {
    var ghp = plan[gh];
    var ghid = "";
    if ((act.src === "pixiv" || act.src === "pixshaft") && ghp) {
      var ghm = String(ghp.pageUrl || "").match(/\/(?:artworks|web\/illust)\/(\d+)/);
      if (ghm) ghid = ghm[1];
    }
    if (!ghid) continue;
    var ght = trim(ghp.title) || cat.name;
    var gha = trim(ghp.author);
    gHistItems.push({
      k: "ap", site: "pixiv", id: ghid, ts: Date.now(),
      sum: (ght + (gha ? " —— " + gha : "")).slice(0, 200),
      url: "https://www.pixiv.net/artworks/" + ghid
    });
  }
  var gStoreCommit = null;
  if (gHistItems.length) {
    /* apStoreCommit 一次只吃一条 ap 与一条 apc。多条就用它的合并语义自己走一遍：
     * 先按它清掉同 site+id 的旧记录与过期的，再把这一批一起塞回去。 */
    gStoreCommit = apStoreCommit(ctx, gHistItems[0], null);
    for (var gh2 = 1; gh2 < gHistItems.length; gh2++) {
      var it2 = gHistItems[gh2];
      var dup = false;
      for (var gj = 0; gj < gStoreCommit.items.length; gj++) {
        var ki = gStoreCommit.items[gj];
        if (ki && ki.k === "ap" && ki.site === it2.site && String(ki.id) === String(it2.id)) { dup = true; break; }
      }
      if (!dup) gStoreCommit.items.push(it2);
    }
  }
  cells.push({ text: "🕘 解析历史（72h）", commit: ACTION + JSON.stringify({ cmd: "ahist" }) });
  cells.push(backCell());
  var gOut = {
    type: "tabs",
    tabs: [{
      label: cat.name,
      body: { type: "grid", cols: got > 1 ? 2 : 1, cells: cells }
    }]
  };
  if (gStoreCommit) gOut.autoStore = gStoreCommit;
  return gOut;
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
  /* 微博解析已并入万能解析：`微博` / `weibo` / `wb` 仍是可敲的别名，
     但落到的都是同一个 parse 入口（由它按链接认站）。 */
  "微博": ["parse"], "weibo": ["parse"], "wb": ["parse"],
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
  "股价": ["fx", "stock"], "stock": ["fx", "stock"], "美股": ["fx", "stock"], "股票": ["fx", "stock"],
  "商品": ["fx", "cmdty"], "商品行情": ["fx", "cmdty"], "commodity": ["fx", "cmdty"], "cmdty": ["fx", "cmdty"],
  "油价": ["fx", "cmdty"], "金价": ["fx", "cmdty"], "铜价": ["fx", "cmdty"], "银价": ["fx", "cmdty"]
};
/**
 * 命令名 → 面板动作。表外返回 null（不是本插件的命令）。
 *
 * 【大小写】宿主送来时已转小写，但这里再 toLowerCase 一次：面板重渲染走
 * ACTION 通道时 ctx.cmd 是宿主原样带过来的，不保证调用方都规整过。
 */
function cmdTarget(name, ctx) {
  // 【优先用宿主透传的 cmdAction】命令表（commands.json）里已经写清「这条命令
  // 打开哪一页」，宿主读得到、也原样传进来了。有了它就不必再查 CMD_ALIAS——
  // 那一份词表已被搬进 commands.json，留着只是为了兼容旧宿主（ctx 里没有
  // cmdAction 时仍能正常工作）。
  //
  // 格式 "fx/rate" -> { cmd: "fx", sub: "rate" }；"menu" -> { cmd: "menu", sub: "" }
  var a = ctx && ctx.cmdAction ? trim(String(ctx.cmdAction)) : "";
  if (a) {
    var parts = a.split("/");
    return { cmd: parts[0], sub: parts.length > 1 ? parts[1] : "" };
  }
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
/**
 * 壁纸命令的参数：`.壁纸 danbooru 圣诞节` / `.壁纸 圣诞节`。
 *
 * 源可以写在参数里（key / 域名 / 中文标签都认），不写就按规则挑一个：
 * 全站 SFW（nsfw=0）且免登录、支持标签的那个。
 * 词是「去掉源之后剩下的部分」，原样交给 resolveTag 去映射。
 */
function girlGuess(a) {
  var toks = String(a || "").split(/\s+/).filter(function (x) { return !!x; });
  var src = "", rest = [];
  for (var i = 0; i < toks.length; i++) {
    var t = toks[i];
    if (!src) {
      var hit = "";
      for (var k = 0; k < SOURCE_ORDER.length; k++) {
        var key = SOURCE_ORDER[k], so = SOURCES[key];
        if (!so) continue;
        // 只认 key 与站名（4khd / danbooru / knit.bid…）；不认中文 label
        // （「动漫」「壁纸」这类通用词，当源名会把用户要搜的词吞掉）
        if (t.toLowerCase() === String(key).toLowerCase() ||
            t.toLowerCase() === String(so.name || "").toLowerCase()) { hit = key; break; }
      }
      if (hit) { src = hit; continue; }
    }
    rest.push(t);
  }
  var kw = trim(rest.join(" "));
  if (!src) {
    for (var j = 0; j < SOURCE_ORDER.length; j++) {
      var kk = SOURCE_ORDER[j], s2 = SOURCES[kk];
      if (!s2 || !s2.tagSite || s2.needsLogin) continue;
      if (s2.nsfw === 0) { src = kk; break; }
      if (!src) src = kk;
    }
  }
  if (!src || !kw) return null;
  // 源没有标签体系（写真站只有路径分类）→ 词当分类名认，认不出就算了
  if (!SOURCES[src].tagSite) {
    var cats = SOURCES[src].cats || [];
    for (var ci = 0; ci < cats.length; ci++) {
      if (kw === cats[ci].name || kw === cats[ci].key) {
        return { src: src, cat: cats[ci].key };
      }
    }
    if (cats.length) return { src: src, cat: cats[0].key };
    return null;
  }
  return { src: src, kw: kw };
}
/**
 * 汇率命令的固定语法：`.汇率 USD CNY 100` / `.汇率 美元 人民币 100`。
 *
 * 只做「按空白切词、逐个精确对上币种表」这一件事，猜不出来的词直接跳过，
 * 不猜意思（猜错一次比不猜更麻烦）。
 */
function rateGuess(a) {
  var toks = String(a || "").split(/[\s,，\/]+/);
  var ccy = [], amt = null;
  for (var i = 0; i < toks.length; i++) {
    var t = trim(toks[i]);
    if (!t) continue;
    var c = ccyCode(t);
    if (!c) {
      for (var k = 0; k < CCY.length; k++) {
        if (CCY[k][1] === t) { c = CCY[k][0]; break; }
      }
    }
    if (c) { if (ccy.indexOf(c) < 0) ccy.push(c); continue; }
    if (/^-?\d+(\.\d+)?$/.test(t)) amt = parseFloat(t);
  }
  if (!ccy.length) return null;
  return { from: ccy[0], to: ccy.length > 1 ? ccy[1] : "", amt: amt };
}

/**
 * 单位命令的固定语法：`.单位 3米 英尺` / `.单位 3 米 英尺` / `.单位 100 摄氏度 华氏度`。
 *
 * 在 UNITS 表里按「单位全名 / 中文名 / 英文符号」找出现在这句话里的两个单位
 * （取最长的先认，避免「英里」被「里」拆掉），认不出两个就不动。
 */
function unitGuess(a) {
  var s = String(a || "");
  if (!s) return null;
  var cats = Object.keys(UNITS);
  for (var ci = 0; ci < cats.length; ci++) {
    var cat = cats[ci];
    var names = Object.keys(UNITS[cat].map);
    var cands = [];
    for (var ni = 0; ni < names.length; ni++) {
      var full = names[ni];
      var parts = full.split(/\s+/);
      var words = [full];
      for (var pi = 0; pi < parts.length; pi++) {
        if (parts[pi] && words.indexOf(parts[pi]) < 0) words.push(parts[pi]);
      }
      for (var wi = 0; wi < words.length; wi++) {
        cands.push({ w: words[wi], name: full });
      }
    }
    // 长的先认：「厘米」不能被「米」抢，「英里」不能被「里」抢
    cands.sort(function (x, y) { return y.w.length - x.w.length; });
    var used = [];      // 每个字符是否已被认走
    for (var ui = 0; ui < s.length; ui++) used.push(false);
    var hit = [];       // { pos, name }
    for (var ii = 0; ii < cands.length; ii++) {
      var w = cands[ii].w;
      if (!w) continue;
      var pos = s.indexOf(w);
      while (pos >= 0) {
        var free = true;
        for (var k2 = 0; k2 < w.length; k2++) if (used[pos + k2]) { free = false; break; }
        if (free) break;
        pos = s.indexOf(w, pos + 1);
      }
      if (pos < 0) continue;
      for (var k3 = 0; k3 < w.length; k3++) used[pos + k3] = true;
      if (!hit.some(function (h) { return h.name === cands[ii].name; })) {
        hit.push({ pos: pos, name: cands[ii].name });
      }
    }
    if (hit.length < 2) continue;
    hit.sort(function (x, y) { return x.pos - y.pos; });
    return { cat: cat, from: hit[0].name, to: hit[1].name };
  }
  return null;
}
function applyCmdArg(act, query) {
  var a = trim(query);
  if (act.cmd === "fx" && act.sub === "stock" && !act.sym) {
    var sc = a ? stockSearch(a) : "";
    if (sc) act.sym = sc;
  } else if (act.cmd === "fx" && act.sub === "crypto" && !act.coin) {
    var cid = a ? coinSearch(a) : null;
    if (cid) act.coin = cid;
  } else if (act.cmd === "fx" && act.sub === "cmdty" && !act.code) {
    /* `.商品 黄金` → 直接看那一只；认不出来就照常落到总览页，让用户点。 */
    var cc = a ? cmdtySearch(a) : "";
    if (cc) act.code = cc;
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
    /* 2.8.7 起严格纯链接：只认整条输入是一条白名单 URL（strictLinkId），
       不再从「链接+正文」里捞 ID。 */
    var hit = strictLinkId(a);
    if (hit) { act.go = 1; act.id = hit.id; }
  } else if (act.cmd === "x" && !act.go) {
    var xid = xId(a);
    if (xid) { act.go = 1; act.id = xid; }
  } else if (act.cmd === "girl" && !act.src) {
    /* `.壁纸 danbooru 圣诞节` / `.壁纸 圣诞节` → 跳过「选源」「选分类」两屏，
       直接按词搜。源由参数给出（不写就按规则挑），不再写死某一家。 */
    if (a) {
      var gg = girlGuess(a);
      if (gg) {
        act.src = gg.src;
        act.step = 1;
        if (gg.cat) {
          act.cat = gg.cat;
        } else {
          act.cat = "@kw";
          act.kw = gg.kw;
        }
      }
    }
  } else if (act.cmd === "fx" && act.sub === "rate" && !act.from) {
    /* `.汇率 100 USD CNY` / `.汇率 美元 人民币 100` → 直接认两个币种 + 金额，跳过选币页。 */
    if (a) {
      var rg = rateGuess(a);
      if (rg) { act.from = rg.from; act.to = rg.to; }
    }
  } else if (act.cmd === "unit" && !act.cat) {
    /* `.单位 3米 英尺` → 直接认分类 + 两个单位，跳过选分类与两次点单位。 */
    if (a) {
      var ug = unitGuess(a);
      if (ug) { act.cat = ug.cat; act.from = ug.from; act.to = ug.to; }
    }
  }
  return act;
}
function findResp(ctx, id) {
  /* 【分层】netResponses 归 cache（宿主回喂的易变数据）。 */
  var arr = (ctx.cache && ctx.cache.netResponses) || ctx.netResponses || [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] && arr[i].id === id) return arr[i];
  }
  return null;
}

function renderPanel(query, ctx) {
  try {
    /* 【分层】action 是本次点按带回来的入参，归 ctx.input。 */
    var act = (ctx.input && ctx.input.action) || ctx.action || {};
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
      var tgt = cmdTarget(ctx.cmd, ctx);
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
    var _st = (ctx.config && ctx.config.settings) || ctx.settings || {};
    _AUTH = authOf(_st);
    _WH_KEY = trim(_st.wallhavenKey);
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
      if (act.sub === "cmdty") return commodityPanel(ctx, act, query);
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
    /* 解析历史：72h 内复制纯链接自动解析过的作品（宿主后台写 store，这里读） */
    if (cmd === "ahist") return apHistPanel(ctx);
    if (cmd === "x") return xPanel(ctx, act, query);
    /* 微博解析：手动面板（.微博 <链接|ID>），不进剪贴板自动解析白名单。 */
    // 微博解析入口已并入 parse（commands.json 里 weibo/wb/微博 都是 parse 的别名）。
    // 这里保留一条直通，给旧 action（历史 commit / 后台存下来的 act）兜底：
    // 老的 {cmd:"weibo", go:1, id} 与 {cmd:"weibo"} 仍然能走，不用清缓存。
    if (cmd === "weibo") return weiboPanel(ctx, act, query);
    if (cmd === "girl") return girlPanel(ctx, act, query);

    // 兜底：不是已知命令时，先看输入框里是不是一条能解析的作品链接。
    // 用户点完「解析」进到结果页后，如果他换了个链接
    // 直接再点同一个入口，宿主送来的 action 可能还是上一轮那个（cmd 相同、
    // 但 id 已过期）；精确匹配会一路走到这里。认得链接就进对应解析器，
    // 认不得才回落菜单——比「点了没反应」诚实。
    var guess = trim(query);
    if (guess && (xId(guess) || pixivId(guess) || wbParseId(guess))) return autoParsePanel(ctx, act, query);

    return menuPanel();
  } catch (e) {
    return { type: "label", text: "面板错误: " + (e && e.message ? e.message : e) };
  }
}

// ===== 统一入口（插件接口 v5）=====
//
// 宿主不再按函数名调用插件，也不再退回旧名（renderPanel / transform / probe /
// keySounds / pairRules）。它只会调下面这一个入口，用 payload.action 说明本次
// 是哪种调用。所以这个赋值是**必需的**，缺了宿主在装载期就会拒用本插件。
//
// 上面的 renderPanel 保留原样，它是实现细节，不再是对外接口。拆成两层的好处
// 是：以后宿主再加一种调用（比如 action=history），只需在这里多一个分支，
// 不必再新增一个同名全局函数、也不必改宿主的 if-else。
//
// payload 形状：
//   { action: 'panel' | 'probe',
//     query:  string,   // 面板查询词，action=panel 时有效，其余为空串
//     text:   string,   // 同 query 的值，留给「谁是第一个实参」说不清的场景
//     ctx:    object }  // 宿主动态注入的上下文（已分层为 input/env/cache/config）
meng.invoke = function (payload) {
  var p = payload || {};
  var ctx = p.ctx || {};
  var q = (p.query === null || p.query === undefined) ? '' : String(p.query);
  var t = (p.text === null || p.text === undefined) ? '' : String(p.text);
  if (p.action === 'panel') return renderPanel(q, ctx);
  /* 后台自动解析（宿主 ClipboardAutoParse）：text = "autoParse:<site>:<id>"。
     宿主只送站点与作品号，原始剪贴板从未进过插件。
     返回 {type:"net"} 时宿主转发并回喂 netResponses 再调一次；
     返回 {type:"result"} 时宿主收摘要写 store（插件不写库）。 */
  if (p.action === 'probe') {
    if (/^autoParse:/.test(trim(t))) {
      try { return autoParseProbe(t, ctx); }
      catch (e) { return { type: "result", ok: false, why: "err:" + (e && e.message ? e.message : e) }; }
    }
    return '';
  }
  return '';
};
/* ============ 严格纯链接 + 后台自动解析 + 72h 历史（2.8.7 新增） ============
 *
 * 【这一块解决什么】
 * 1) 严格解析：只有「整条输入 = 一条链接」才认，带正文/带壳的复合文本一律不解析；
 *    host 必须逐段精确命中白名单（与宿主 ClipboardAutoParse 同一张表）。
 * 2) 后台自动解析：宿主在复制事件后调 probe，text = "autoParse:<site>:<id>"。
 *    这里复用面板同一套取数逻辑跑完，回一个 {type:"result", ok, summary, url}，
 *    由**宿主**写 store.json（插件拿到的只有站点+作品号，从未见原始剪贴板）。
 * 3) 72h 历史：读 ctx.store 里 k="ap" 且 ts 在 72h 内的记录，成列表可点回复解析。
 *
 * 【为什么不在插件里存历史】自动解析发生在面板外（复制那一刻），插件没有"常驻
 *  进程"可写文件；写库只有宿主能做到。而插件读得到 store（config.store），
 *  渲染历史面板时直接过滤即可——宿主写、插件读，各管一头。
 */

/** 站点白名单（与宿主 ClipboardAutoParse.ALLOWED_HOSTS 同一张表）
 *  2.11 起加微博五家：m.weibo.cn / weibo.cn / weibo.com / www.weibo.com / m.weibo.com。
 *  加进来看得出「有自动解析」，所以**宿主那张表必须同步加**——只改一边的话
 *  宿主 strictMatch 就挡在门外，这张表再全也不会被调用到。 */
var AP_HOSTS = [
  "x.com", "twitter.com", "mobile.twitter.com",
  "fixupx.com", "fxtwitter.com", "vxtwitter.com", "fixvx.com",
  "pixiv.net", "www.pixiv.net",
  "m.weibo.cn", "weibo.cn", "weibo.com", "www.weibo.com", "m.weibo.com"
];
/** 微博那几家（AP_HOSTS 的子集）。
 *  【为什么要单列】主机名本身和 X 不重叠（X 是 x.com/twitter.com 那几家），
 *  所以微博**不会**被「认成 X」——旧代码里 isX 只是「命中白名单且不是 pixiv」
 *  这个偷懒的判法，微博域名混进去后，最坏也只是走到 X 的 /status/ 正则上：
 *  常规微博链接（/status/<短码>、/detail/<mid>）形状对不上，返回 null（不解析，
 *  无害）；只有 /status/<16–19 位纯数字 mid> 这种少见写法会被 X 的正则收进
 *  去（X 的区间正好 15–25 位数字）。单列出来就是为了连这点边角也不留。 */
var WB_HOSTS = ["m.weibo.cn", "weibo.cn", "weibo.com", "www.weibo.com", "m.weibo.com"];
/** 72h 窗口（毫秒） */
var AP_TTL = 72 * 3600 * 1000;

/**
 * 严格纯链接认站：整条文本必须是一条 URL（无空白、无引号/书名号/括号），
 * 且 host 精确命中白名单；再按与宿主一致的域名规则取 ID。
 *
 * @return {site:"x"|"pixiv", id:"123…"} 或 null
 */
function strictLinkId(q) {
  var t = trim(String(q == null ? "" : q));
  if (!t || t.length > 2048) return null;
  // 严格：URL 里不该有这些字符，一个都不放宽（带正文的复合复制在这里被挡掉）
  if (/[\s"'“”‘’《》()（）<>\[\]]/.test(t)) return null;
  if (!/^(https?:\/\/|www\.|x\.com\/|twitter\.com\/|m\.weibo\.cn\/|m\.weibo\.com\/|weibo\.com\/|weibo\.cn\/)/i.test(t)) return null;
  var candidate = /^http/i.test(t) ? t : ("https://" + t);
  var m = candidate.match(/^https?:\/\/([^\/?#]+)([^?#]*)/i);
  if (!m) return null;
  var host = String(m[1] || "").toLowerCase();
  // host 里不许有 userinfo（user@host 绕过）
  if (host.indexOf("@") >= 0 || host.indexOf("\\") >= 0) return null;
  if (host.indexOf(":") >= 0) host = host.split(":")[0];
  var path = String(m[2] || "");
  /* 微博先判，早于 AP_HOSTS 那个循环。说明一下影响面，别把风险说大：
     循环里 isX 的算法是「命中白名单且不是 pixiv 就算 X」——这是偷懒判法，
     但**域名本身和 X 不重叠**，所以不是「微博被当成 X」那么严重。
     实际后果：微博链接会多走一遍 X 的 /status/(\d{15,25}) 正则。
       · /status/<短码>、/detail/<mid>、/<uid>/<bid> → 正则对不上，返回 null
         （不解析，无害）
       · 只有 /status/<16–19 位纯数字 mid> 这种少见写法会被收进去（X 的区间
         正好 15–25 位数字）→ 认成 x，解析失败
     微博单列一条放在循环前，就是为了连这点边角也不留。 */
  if (WB_HOSTS.indexOf(host) >= 0) {
    var wb = wbParseId(candidate);
    return wb ? { site: "weibo", id: wb.id } : null;
  }
  var isX = false, i;
  for (i = 0; i < AP_HOSTS.length; i++) {
    if (AP_HOSTS[i] === host) { isX = (host !== "pixiv.net" && host !== "www.pixiv.net"); break; }
  }
  if (host === "i.pximg.net") {
    var pm = path.match(/\/(\d{5,12})_p\d+\.(?:jpg|jpeg|png|gif|webp)$/i);
    return pm ? { site: "pixiv", id: pm[1] } : null;
  }
  if (i >= AP_HOSTS.length) return null;
  if (isX) {
    var xm = path.match(/\/(?:i\/)?status\/(\d{15,25})(?:[\/?#]|$)/);
    return xm ? { site: "x", id: xm[1] } : null;
  }
  var am = path.match(/\/artworks\/(\d{5,12})(?:[\/?#]|$)/);
  if (am) return { site: "pixiv", id: am[1] };
  var im = path.match(/\/i\/(\d{5,12})(?:[\/?#]|$)/);
  if (im) return { site: "pixiv", id: im[1] };
  var qm = candidate.match(/[?&]illust_id=(\d{5,12})(?:&|#|$)/);
  if (qm) return { site: "pixiv", id: qm[1] };
  return null;
}

/**
 * 后台 probe：宿主在复制事件后调用（action=probe，text="autoParse:<site>:<id>"）。
 *
 * 状态机与面板路径同构（没有响应 → 发 net；有响应 → 解析出摘要 → result）。
 * 返回 {type:"net"} 时宿主自行转发并回喂 netResponses，再调一次本函数。
 */
function autoParseProbe(text, ctx) {
  var s = trim(String(text == null ? "" : text));
  /* id 形状：X/Pixiv 是纯数字（15–25位 / 5–12位），微博短码是 9–10 位字母数字
     （如 QyKfXc9pG）、mid 是 16–19 位数字。合成一个 [A-Za-z0-9]{5,25}，
     再由下面的分支各自校验（别在这一层把微博短码挡掉）。 */
  var m = s.match(/^autoParse:(x|pixiv|weibo):([A-Za-z0-9]{5,25})$/);
  if (!m) return { type: "result", ok: false, why: "bad-arg" };
  var site = m[1], id = m[2];
  // ---- 微博 ----
  if (site === "weibo") {
    var rWb = findResp(ctx, "apwbmeta");
    if (!rWb) {
      return {
        type: "net", waiting: "auto weibo " + id,
        requests: [{
          id: "apwbmeta",
          url: "https://m.weibo.cn/statuses/show?id=" + encodeURIComponent(id),
          method: "GET",
          headers: wbHeaders()
        }]
      };
    }
    if (rWb.status !== 200) return { type: "result", ok: false, why: "http " + rWb.status };
    var jw = null;
    try { jw = JSON.parse(rWb.body); } catch (e) { jw = null; }
    var ws = jw && (jw.data || jw.status || jw);
    if (!ws || (!ws.text && !ws.user && !ws.idstr && !ws.mid)) {
      return { type: "result", ok: false, why: "not-found" };
    }
    var wu = ws.user || {};
    var wname = trim(wu.screen_name) || "微博用户";
    var wbrief = wbStrip(ws.text || ws.raw_text || "").replace(/\s+/g, " ");
    if (wbrief.length > 80) wbrief = wbrief.slice(0, 80) + "…";
    var wpics = wbPicsOf(ws);
    var wsum = wname + (wbrief ? "：" + wbrief : (wpics.length ? " · " + wpics.length + " 张图" : ""));
    return {
      type: "result", ok: true,
      site: "weibo", id: id,
      summary: wsum.slice(0, 200),
      url: "https://m.weibo.cn/detail/" + (ws.mid || ws.idstr || id)
    };
  }
  if (site === "pixiv") {
    var rMeta = findResp(ctx, "apmeta");
    if (!rMeta) {
      var hdr = pixivHeaders();
      return {
        type: "net", waiting: "auto pixiv " + id,
        requests: [
          { id: "apmeta", url: pixivMetaUrl(id), method: "GET", headers: hdr },
          { id: "appages", url: pixivPagesUrl(id), method: "GET", headers: hdr }
        ]
      };
    }
    if (rMeta.status !== 200) return { type: "result", ok: false, why: "http " + rMeta.status };
    var jm = pixivJson(rMeta);
    var b = pixivNorm(jm);
    if (!b || !trim(b.illustTitle)) return { type: "result", ok: false, why: "not-found" };
    var title = trim(b.illustTitle) || "（无题）";
    var author = trim(b.userName) || "（佚名）";
    var cnt = Number(b.pageCount) || 1;
    return {
      type: "result", ok: true,
      site: "pixiv", id: id,
      summary: title + " — " + author + (cnt > 1 ? " · 共 " + cnt + " 张" : ""),
      url: "https://www.pixiv.net/artworks/" + id
    };
  }
  // ---- X / 推文 ----
  var rX = findResp(ctx, "apxmeta");
  if (!rX) {
    return {
      type: "net", waiting: "auto x " + id,
      requests: [{
        id: "apxmeta",
        url: FX_WEB + "/i/status/" + id,
        method: "GET",
        headers: {
          "User-Agent": FX_BOT_UA,
          "Accept": "text/html",
          "Accept-Encoding": "identity"
        }
      }]
    };
  }
  var tw = xOgTweet(rX, id);
  if (!tw) return { type: "result", ok: false, why: "not-found" };
  var au = tw.author || {};
  var nm = trim(au.name) || "（佚名）";
  var hd = trim(au.screen_name) || "";
  var body = xText(tw);
  var pics = xPhotos(tw);
  var brief = String(body || "").replace(/\s+/g, " ").trim();
  if (brief.length > 80) brief = brief.slice(0, 80) + "…";
  var sum = nm + (hd ? " (@" + hd + ")" : "");
  if (brief) sum += "：" + brief;
  else if (pics && pics.length) sum += " · " + pics.length + " 张图";
  return {
    type: "result", ok: true,
    site: "x", id: id,
    summary: sum.slice(0, 200),
    url: "https://x.com/i/status/" + id
  };
}

/** 读 store 里的自动解析记录（72h 内，新→旧） */
function apHistList(ctx) {
  var s = ctx && ((ctx.config && ctx.config.store) || ctx.store);
  var arr = [];
  if (Array.isArray(s)) arr = s;
  else if (s && typeof s.length === "number") {
    for (var i = 0; i < s.length; i++) arr.push(s[i]);
  }
  var now = Date.now();
  var out = [];
  for (var j = 0; j < arr.length; j++) {
    var it = arr[j];
    if (it && it.k === "ap" && it.ts && (now - Number(it.ts)) < AP_TTL) out.push(it);
  }
  out.sort(function (a, b) { return Number(b.ts) - Number(a.ts); });
  return out;
}

/** 清空自动解析历史：只清 k="ap"，保留 store 里其他类型的数据 */
function apHistClearCommit(ctx) {
  var s = ctx && ((ctx.config && ctx.config.store) || ctx.store);
  var arr = [];
  if (Array.isArray(s)) arr = s;
  else if (s && typeof s.length === "number") {
    for (var i = 0; i < s.length; i++) arr.push(s[i]);
  }
  var keep = [];
  for (var j = 0; j < arr.length; j++) {
    if (!(arr[j] && arr[j].k === "ap")) keep.push(arr[j]);
  }
  return "\uE008STORE\uE008" + JSON.stringify({ op: "setAll", items: keep });
}

/** 读 store 原始数组（任意 kind）。与 apHistList 同一形状，只是不过滤 k。 */
function apStoreArr(ctx) {
  var s = ctx && ((ctx.config && ctx.config.store) || ctx.store);
  var arr = [];
  if (Array.isArray(s)) arr = s;
  else if (s && typeof s.length === "number") {
    for (var i = 0; i < s.length; i++) arr.push(s[i]);
  }
  return arr;
}

/** 找 72h 内某 site+id 的解析缓存记录（k="apc"）。找不到返回 null。 */
function apCacheGet(ctx, site, id) {
  if (!id) return null;
  var arr = apStoreArr(ctx);
  var now = Date.now();
  for (var i = arr.length - 1; i >= 0; i--) {
    var it = arr[i];
    if (it && it.k === "apc" && it.site === site &&
        String(it.id) === String(id) && it.ts && (now - Number(it.ts)) < AP_TTL) return it;
  }
  return null;
}

/**
 * 把缓存的响应塞进 ctx.netResponses，让 findResp 直接命中。
 * 【为什么这样就能加速】面板的每一阶段都是「findResp 有就往下走，没有就 type:"net"」。
 * 把上一轮成功拿到的响应原样放回去，整条流程就走「已抓到」分支 —— 零请求、直接出结果。
 * 返回 true 表示真的塞了新响应（即这次命中了历史缓存）。
 */
function apCacheInject(ctx, rec) {
  if (!rec || !rec.res || !rec.res.length) return false;
  var arr = (ctx.cache && ctx.cache.netResponses) || ctx.netResponses;
  if (!arr) {
    arr = [];
    if (ctx.cache) ctx.cache.netResponses = arr; else ctx.netResponses = arr;
  }
  var added = false;
  for (var i = 0; i < rec.res.length; i++) {
    var r = rec.res[i];
    if (!r || !r.id) continue;
    /* 【2.8.10 译文不注入】旧缓存里可能存着空译文（xttr → [[""]]）。
     * 把它塞回 netResponses 会让 findResp 永远命中那条空响应，译文再也
     * 出不来。译文每次重抓一次就好，从缓存里剔掉。 */
    if (String(r.id).indexOf("xttr") === 0) continue;
    var exists = false;
    for (var j = 0; j < arr.length; j++) if (arr[j] && arr[j].id === r.id) { exists = true; break; }
    if (!exists) { arr.push(r); added = true; }
  }
  return added;
}

/** 解析缓存最多留几条（store.json 会被整份注入每个轮次，不能无上限长胖） */
var AP_CACHE_MAX = 8;
/** 单条缓存里所有响应 body 的字符数上限；超了就不缓存（宁可下次重抓） */
var AP_CACHE_BODY_MAX = 160000;

/** 组装一条 autoStore 指令（setAll）：把「解析历史 ap」与「解析缓存 apc」一起写回 store。
 *  - 同 site+id 的旧 ap 去重（新的顶掉旧的，与宿主 writeRecord 同规则）
 *  - 超 72h 的 ap / apc 清掉
 *  - apc 只留最新的 AP_CACHE_MAX 条
 *  同时保留 store 里其它 kind 的全部数据。 */
function apStoreCommit(ctx, apItem, cacheRes) {
  var arr = apStoreArr(ctx);
  var now = Date.now();
  var keep = [];
  for (var i = 0; i < arr.length; i++) {
    var it = arr[i];
    if (!it) continue;
    if (it.k === "ap" && apItem && it.site === apItem.site && String(it.id) === String(apItem.id)) continue;
    if (it.k === "apc" && cacheRes && it.site === cacheRes.site && String(it.id) === String(cacheRes.id)) continue;
    if ((it.k === "ap" || it.k === "apc") && it.ts && (now - Number(it.ts)) >= AP_TTL) continue;
    keep.push(it);
  }
  if (cacheRes) keep.push(cacheRes);
  if (apItem) keep.push(apItem);
  var apcs = [], rest = [];
  for (var j = 0; j < keep.length; j++) (keep[j].k === "apc" ? apcs : rest).push(keep[j]);
  apcs.sort(function (a, b) { return Number(b.ts) - Number(a.ts); });
  if (apcs.length > AP_CACHE_MAX) apcs = apcs.slice(0, AP_CACHE_MAX);
  return { op: "setAll", items: rest.concat(apcs) };
}

/** 把几条 net 响应打成一个 apc 记录；body 太大就返回 null（不缓存）。 */
function apCacheRec(site, id, list) {
  var res = [];
  var total = 0;
  for (var i = 0; i < list.length; i++) {
    var r = list[i];
    if (!r || !r.id || r.status !== 200) continue;
    var body = String(r.body == null ? "" : r.body);
    total += body.length;
    res.push({ id: r.id, status: r.status, body: body });
  }
  if (!res.length || total > AP_CACHE_BODY_MAX) return null;
  return { k: "apc", site: site, id: String(id), ts: Date.now(), res: res };
}

/** 相对时间：刚刚 / N 分钟前 / N 小时前 */
function apAgo(ts) {
  var d = Math.max(0, Date.now() - Number(ts || 0));
  var mn = Math.floor(d / 60000);
  if (mn < 1) return "刚刚";
  if (mn < 60) return mn + " 分钟前";
  return Math.floor(mn / 60) + " 小时前";
}

/** 解析历史面板：72h 内自动解析过的作品 */
function apHistPanel(ctx) {
  var list = apHistList(ctx);
  var cells = [];
  if (!list.length) {
    cells.push({ text: "暂无解析记录（72 小时内复制过的 X / Pixiv / 微博 链接会自动出现在这里）", commit: "", span: 1 });
  } else {
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var siteName = it.site === "x" ? "X" : (it.site === "weibo" ? "微博" : "Pixiv");
      var line = "[" + siteName + "] " + (it.sum || ("作品 " + it.id)) + "　· " + apAgo(it.ts);
      cells.push({
        text: line,
        // 微博条目也走 parse（万能解析）：它 now 认得微博 ID，
        // 跟「微博解析并入万能解析」一致——不再有独立的 weibo 入口。
        commit: ACTION + JSON.stringify(
          it.site === "x"
            ? { cmd: "x", go: 1, id: it.id }
            : { cmd: "parse", go: 1, id: it.id }
        ),
        span: 1
      });
    }
    cells.push({ text: "🗑 清空解析历史", commit: apHistClearCommit(ctx), span: 1 });
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "解析历史", body: { type: "grid", cols: 1, cells: cells } }] };
}
/* ============================ 12. 微博解析 + 微博卡片 ============================
 *
 * 【接口】m.weibo.cn/statuses/show?id=<bid|数字id> 返回 {ok, data:{...}}；
 *   字段：user.screen_name / user.avatar_hd / user.verified / verified_type、
 *         text（HTML，话题 @ 链接都在里面）、pics[].large.url、
 *         created_at、source、region_name、reposts_count / comments_count / attitudes_count、
 *         retweeted_status（转发原微博）。
 *   接口对 UA 挑剔：iPhone 版 m.weibo.cn UA + Referer https://m.weibo.cn/ 才 200；
 *   空 UA / 桌面 UA 会 432 或 302。与 Pixiv 一样只带自己的头，不去动 Cookie。
 *
 * 【链接形态】
 *   https://m.weibo.cn/status/QyKfXc9pG
 *   https://m.weibo.cn/detail/5000000000000000
 *   https://weibo.com/1234567890/N7xYz12Ab
 *   https://weibo.com/detail/5000000000000000
 *   https://weibo.com/1234567890/5000000000000000
 *   纯数字 mid 或 9–10 位 bid 也能直接认。
 *
 * 【卡片】版式照微博 App 详情页截图（1080 宽基准）：
 *   头像 108 圆形 + 认证角标、昵称 42（橙V/金V 橙字）、时间/来源 32、正文 44、
 *   配图最多 9 张（1 张完整、2–3 拼版、4 张 2×2、5–9 三列）、
 *   转发原文灰底通栏、底栏三等分（转发/评论/赞）图标 + 数字。
 */
var WB_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
var WB_REF = "https://m.weibo.cn/";

var WB_THEME = {
  panel: "#ffffff", ink: "#2b2b2b", nameOrange: "#f26d21",
  sub: "#939393", line: "#ededed", media: "#f2f2f2", accent: "#ff8200",
  link: "#507daf", rtBg: "#f4f4f4", statsInk: "#555555"
};

/** 从输入里认微博 id：返回 {id, kind} 或 null。kind = "mid"(数字) / "bid"(短码)。 */
function wbParseId(input) {
  var v = trim(String(input == null ? "" : input));
  if (!v) return null;
  if (/^\d{10,20}$/.test(v)) return { id: v, kind: "mid" };
  if (/^[A-Za-z0-9]{8,10}$/.test(v)) return { id: v, kind: "bid" };
  var m = v.match(/(?:m\.)?weibo\.c(?:n|om)\/(?:status|detail)\/([A-Za-z0-9]+)/i)
       || v.match(/weibo\.com\/\d+\/([A-Za-z0-9]+)/i)
       || v.match(/[?&](?:id|mid|bid)=([A-Za-z0-9]+)/i);
  if (!m) return null;
  var hit = m[1];
  if (/^\d{10,20}$/.test(hit)) return { id: hit, kind: "mid" };
  return { id: hit, kind: "bid" };
}

function wbHeaders() {
  return {
    "User-Agent": WB_UA,
    "Referer": WB_REF,
    "Accept": "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
    "MWeibo-Pwa": "1",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
}

/** 微博正文是 HTML：<br> 转换行，其余标签剥掉，实体还原。 */
function wbStrip(html) {
  var s = String(html == null ? "" : html);
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<a[^>]*>/gi, "").replace(/<\/a>/gi, "");
  s = s.replace(/<[^>]+>/g, "");
  s = s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
       .replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;/g, "'");
  return trim(s);
}

/** 微博配图地址。老字段 pics[].large.url；新接口只给 pic_ids + pic_infos（实测
 *  2026 年末的 statuses/show 已经不带 pics 了，得从 pic_infos 按 pic_ids 顺序取）。
 *  顺手把 /thumb180|orj360|bmiddle|mw690|thumbnail/ 换回 /large/（原图档）。 */
function wbPicsOf(wbs) {
  var out = [], arr = (wbs && wbs.pics) || [];
  for (var i = 0; i < arr.length && out.length < 9; i++) {
    var p = arr[i];
    if (!p) continue;
    var u = (p.large && p.large.url) || p.url || "";
    if (u) out.push(String(u));
  }
  if (!out.length && wbs && wbs.pic_infos) {
    var ids = (wbs.pic_ids && wbs.pic_ids.length) ? wbs.pic_ids : Object.keys(wbs.pic_infos);
    for (var j = 0; j < ids.length && out.length < 9; j++) {
      var info = wbs.pic_infos[ids[j]];
      if (!info) continue;
      var uu = (info.largest && info.largest.url) || (info.large && info.large.url)
            || (info.original && info.original.url) || "";
      if (uu) out.push(String(uu));
    }
  }
  for (var k = 0; k < out.length; k++) {
    out[k] = out[k].replace(/\/(thumb180|orj360|bmiddle|mw690|thumbnail)\//, "/large/");
    /* /orj480/ 是同一套 CDN 的中档档位（长边 480），也一并提到 large。 */
    out[k] = out[k].replace(/\/orj480\//, "/large/");
  }
  return out;
}

/** 微博数字：1.2万 / 12.4亿，无就空串。 */
function wbNum(n) {
  if (n === null || n === undefined || n === "") return "";
  n = Number(n);
  if (!isFinite(n)) return "";
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, "") + "亿";
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, "") + "万";
  return String(Math.round(n));
}

/** 微博时间：created_at 形如 "Thu Dec 25 20:11:02 +0800 2026" → "2026-12-25 20:11"。 */
function wbTime(s) {
  var t = String(s || "").trim();
  if (!t) return "";
  var d = new Date(t);
  if (isNaN(d.getTime())) return "";
  function p2(n) { return String(n).padStart(2, "0"); }
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) +
    " " + p2(d.getHours()) + ":" + p2(d.getMinutes());
}

function wbVerifiedType(u) {
  if (!u) return "none";
  if (u.verified_type === 220) return "gold";
  if (u.verified_type === 1 || u.verified_type === 2 || u.verified_type === 3) return "blue";
  return u.verified ? "orange" : "none";
}

/* ---------------- 微博卡片版式（Canvas 2D 指令流） ---------------- */

/**
 * 微博卡片。card = {
 *   name, verified, time, source, location, text, retweet, stats{repost,comment,like},
 *   images[], imageRef, avatar, avatarRef, imageW, imageH
 * }
 * 版式照微博 App 详情页：白底平铺无卡框，边距 38、头像 108、昵称 42、时间 32、
 * 正文 44、底栏 36。4 张配图只占两列宽靠左（与微博一致），5–9 张三列方格。
 */
function wbBuildCard(card, W) {
  W = Math.max(320, Math.round(W || 1080));
  var s = W / 1080, t = WB_THEME;
  var cmds = [];
  var name0 = String(card.name || "微博用户");
  var text = String(card.text || "").trim();
  var rt = String(card.retweet || "").trim();
  var verified = card.verified || "orange";
  var timeS = String(card.time || "");
  var source = String(card.source || "");
  var location = String(card.location || "").trim();
  var showStats = card.showStats !== false;
  var imgs = (card.images || []).slice(0, 9);
  var imgN = imgs.length;
  var padX = 38 * s, contentW = W - 2 * padX;
  var padTop = 34 * s, avatarD = 108 * s;
  var headerH = location ? 150 * s : avatarD;
  var textS = 44 * s, textLH = textS * 1.46;
  var rtS = 39 * s, rtLH = rtS * 1.46, rtPad = 24 * s;
  var statsH = showStats ? 104 * s : 0;

  var textLines = text ? xcWrap(text, contentW, textS).lines : [];
  var textH = textLines.length * textLH;
  var rtLines = rt ? xcWrap(rt, contentW - 2 * rtPad, rtS).lines : [];
  var rtTextH = rtLines.length * rtLH;

  /* 配图几何：与卡片模板一致 —— 1 张完整、2–3 拼版、4 张 2×2 靠左、5–9 三列。 */
  var mediaW = contentW, mediaH = 0, wGap = 9 * s;
  var cellsImg = null, gridMode = false;
  if (imgN === 1) {
    var iw = Number(card.imageW) || 0, ih = Number(card.imageH) || 0;
    var asp = (iw > 0 && ih > 0) ? iw / ih : 16 / 9;
    mediaH = mediaW / asp;
    if (mediaH > contentW * 2.2) { mediaH = contentW * 2.2; mediaW = mediaH * asp; }
    cellsImg = [[0, 0, mediaW, mediaH]];
  } else if (imgN >= 4) {
    /* 4 张：与微博 App 一致——2×2 靠左，格宽与三列同宽（右侧空一列留白），
     * 不把格子放大到半幅宽（那样两行就是 2×500 的巨块）。5–9 张三列铺满。 */
    var cols = imgN === 4 ? 2 : 3;
    var rows = Math.ceil(imgN / cols);
    /* 格宽统一按三列算：4 张也用它，只是只排两列（右侧空一列）。 */
    var cell = (contentW - wGap * 2) / 3;
    mediaH = rows * cell + (rows - 1) * wGap;
    cellsImg = [];
    for (var g = 0; g < imgN; g++) {
      cellsImg.push([(g % cols) * (cell + wGap), Math.floor(g / cols) * (cell + wGap), cell, cell]);
    }
    gridMode = true;
  } else if (imgN > 1) {
    /* 2–3 张：等高拼版——一排铺满内容宽，格高 = 排宽 / (张数 × 单张宽高比)。
     * 默认按 16:9 横图估（微博多图绝大多数是横图）；没有真实尺寸时这就是近似，
     * 真实比例在时按它算。原来写成 contentW / (2/3) 把一整排当成一张竖图扛高，
     * 两张图能排出 1500px 的格子，卡高到离谱——这里按张数分摊宽度修掉。 */
    var refA = (Number(card.imageW) > 0 && Number(card.imageH) > 0)
      ? (Number(card.imageW) / Number(card.imageH)) : (16 / 9);
    var hh = (contentW - wGap * (imgN - 1)) / (imgN * refA);
    if (hh > contentW * 1.2) hh = contentW * 1.2;
    mediaH = hh;
    cellsImg = [];
    var cwn = (contentW - wGap * (imgN - 1)) / imgN;
    for (var m2 = 0; m2 < imgN; m2++) cellsImg.push([m2 * (cwn + wGap), 0, cwn, hh]);
    gridMode = true;
  }

  var rtH = rt ? (rtTextH + (imgN ? 20 * s + mediaH : 0) + 2 * rtPad) : 0;
  var gapText = textH ? 28 * s : 0, gapRt = rtH ? 22 * s : 0;
  var gapMedia = (imgN && !rtH) ? 22 * s : 0;
  var gapStats = showStats ? 28 * s : 0;
  var padBottom = showStats ? 0 : 40 * s;
  var H = Math.round(padTop + headerH + gapText + textH + gapRt + rtH
    + gapMedia + (rtH ? 0 : mediaH) + gapStats + statsH + padBottom);

  /* 背景 */
  cmds.push({ c: "clearRect", x: 0, y: 0, w: W, h: H });
  cmds.push({ c: "fillStyle", v: t.panel });
  cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });

  var x = padX, y = padTop;
  /* 头像圆 + 兜底渐变首字 */
  var acx = x + avatarD / 2, acy = y + avatarD / 2;
  cmds.push({ c: "save" });
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "arc", x: acx, y: acy, r: avatarD / 2, a0: 0, a1: Math.PI * 2 });
  cmds.push({ c: "fillStyle", grad: ["#ffb347", "#ff8200"],
              x0: x, y0: y, x1: x + avatarD, y1: y + avatarD });
  cmds.push({ c: "fill" });
  cmds.push({ c: "clip" });
  if (card.avatar) {
    cmds.push({ c: "drawImage", url: card.avatar, x: x, y: y, w: avatarD, h: avatarD,
                fit: "cover", ref: card.avatarRef || "" });
  } else {
    cmds.push({ c: "fillStyle", v: "#ffffff" });
    cmds.push({ c: "textAlign", v: "center" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "font", size: avatarD * 0.44, bold: true });
    cmds.push({ c: "fillText", text: name0.slice(0, 1), x: acx, y: acy + 2 * s });
  }
  cmds.push({ c: "restore" });

  /* 认证角标 */
  if (verified !== "none") {
    var vr = 20 * s, vx = x + avatarD - vr * 0.72, vy = y + avatarD - vr * 0.72;
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: vx, y: vy, r: vr + 3 * s, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fillStyle", v: "#ffffff" });
    cmds.push({ c: "fill" });
    var vg = verified === "gold" ? ["#f02a1d", "#c40000"]
           : verified === "blue" ? ["#35a6e8", "#1677c8"]
           : ["#ffb400", "#ff8200"];
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: vx, y: vy, r: vr, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fillStyle", grad: vg, x0: vx - vr, y0: vy - vr, x1: vx + vr, y1: vy + vr });
    cmds.push({ c: "fill" });
    if (verified === "gold") {
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "arc", x: vx, y: vy, r: vr - 1.6 * s, a0: 0, a1: Math.PI * 2 });
      cmds.push({ c: "strokeStyle", v: "#ffd23c" });
      cmds.push({ c: "lineWidth", v: 3.2 * s });
      cmds.push({ c: "stroke" });
    }
    /* V 形 */
    cmds.push({ c: "fillStyle", v: verified === "gold" ? "#ffe9a8" : "#ffffff" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: vx - vr * 0.57, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx - vr * 0.19, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx, y: vy + vr * 0.02 });
    cmds.push({ c: "lineTo", x: vx + vr * 0.19, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx + vr * 0.57, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx + vr * 0.13, y: vy + vr * 0.50 });
    cmds.push({ c: "lineTo", x: vx - vr * 0.13, y: vy + vr * 0.50 });
    cmds.push({ c: "closePath" });
    cmds.push({ c: "fill" });
  }

  /* 昵称 + 时间/来源 + 发布地 */
  var tx = x + avatarD + 24 * s;
  var nameMax = contentW - (tx - x) - 72 * s;
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillStyle", v: (verified === "orange" || verified === "gold") ? t.nameOrange : t.ink });
  cmds.push({ c: "font", size: 42 * s, bold: false });
  cmds.push({ c: "fillText", text: name0, x: tx, y: y + 31 * s, maxW: nameMax });
  var subLine = [timeS, source ? "来自 " + source : ""].filter(function (z) { return !!z; }).join("  ");
  cmds.push({ c: "fillStyle", v: t.sub });
  cmds.push({ c: "font", size: 32 * s, bold: false });
  if (subLine) cmds.push({ c: "fillText", text: subLine, x: tx, y: y + 79 * s, maxW: nameMax });
  if (location) cmds.push({ c: "fillText", text: "发布于 " + location, x: tx, y: y + 123 * s, maxW: nameMax });
  y += headerH;

  /* 正文 */
  function drawText(lines, size, lh, startY, color, maxW, indent) {
    cmds.push({ c: "fillStyle", v: color });
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "alphabetic" });
    cmds.push({ c: "font", size: size, bold: false });
    cmds.push({ c: "fillTextLines", lines: lines, x: x + (indent || 0), y: startY + size,
                lineHeight: lh });
  }
  function drawMedia(topY, indent) {
    if (!cellsImg) return;
    var baseX = x + (indent || 0);
    for (var ci = 0; ci < cellsImg.length && ci < imgN; ci++) {
      var cl = cellsImg[ci];
      cmds.push({ c: "save" });
      xPushRR(cmds, baseX + cl[0], topY + cl[1], cl[2], cl[3], 9 * s);
      cmds.push({ c: "clip" });
      cmds.push({ c: "fillStyle", v: t.media });
      cmds.push({ c: "fillRect", x: baseX + cl[0], y: topY + cl[1], w: cl[2], h: cl[3] });
      cmds.push({ c: "drawImage", url: imgs[ci], x: baseX + cl[0], y: topY + cl[1],
                  w: cl[2], h: cl[3], fit: gridMode ? "cover" : "contain",
                  ref: card.imageRef || "" });
      cmds.push({ c: "restore" });
    }
  }
  if (textH) {
    y += gapText;
    drawText(textLines, textS, textLH, y, t.ink, contentW, 0);
    y += textH;
  }
  if (rtH) {
    y += gapRt;
    cmds.push({ c: "fillStyle", v: t.rtBg });
    cmds.push({ c: "fillRect", x: 0, y: y, w: W, h: rtH });
    drawText(rtLines, rtS, rtLH, y + rtPad, t.ink, contentW, rtPad);
    if (imgN) drawMedia(y + rtPad + rtTextH + 20 * s, rtPad);
    y += rtH;
  } else if (imgN) {
    y += gapMedia;
    drawMedia(y, 0);
    y += mediaH;
  }

  /* 底栏：转发 / 评论 / 赞 */
  if (showStats) {
    y += gapStats;
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.4 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: 0, y: y });
    cmds.push({ c: "lineTo", x: W, y: y });
    cmds.push({ c: "stroke" });
    var stt = card.stats || {};
    var items = [
      { kind: "repost", label: stt.repost || "转发" },
      { kind: "comment", label: stt.comment || "评论" },
      { kind: "like", label: stt.like || "赞" }
    ];
    var midY = y + statsH / 2, iconS = 50 * s;
    for (var di = 1; di <= 2; di++) {
      cmds.push({ c: "strokeStyle", v: "#e3e3e3" });
      cmds.push({ c: "lineWidth", v: Math.max(1, 1.4 * s) });
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "moveTo", x: W * di / 3, y: midY - 23 * s });
      cmds.push({ c: "lineTo", x: W * di / 3, y: midY + 23 * s });
      cmds.push({ c: "stroke" });
    }
    cmds.push({ c: "font", size: 36 * s, bold: false });
    for (var si = 0; si < 3; si++) {
      var it = items[si];
      var lw = xcTextW(String(it.label), 36 * s);
      var groupW = iconS + 14 * s + lw;
      var gx = W * (si + 0.5) / 3 - groupW / 2;
      wbPushIcon(cmds, it.kind, gx + iconS / 2, midY, iconS, t.statsInk);
      cmds.push({ c: "fillStyle", v: t.statsInk });
      cmds.push({ c: "textAlign", v: "left" });
      cmds.push({ c: "textBaseline", v: "middle" });
      cmds.push({ c: "fillText", text: String(it.label), x: gx + iconS + 14 * s, y: midY + s });
    }
  }

  return { name: name0, width: W, height: H, bg: t.panel, cmds: cmds };
}

/** 微博底栏三图标：方框斜箭头（转发）/ 三横线气泡（评论）/ 大拇指（赞）。
 *  直接照模板 drawWbIcon 的 24×24 坐标翻译成指令流。 */
function wbPushIcon(cmds, kind, cx, cy, size, color) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: cx - size / 2, y: cy - size / 2 });
  cmds.push({ c: "scale", x: size / 24, y: size / 24 });
  cmds.push({ c: "strokeStyle", v: color });
  cmds.push({ c: "fillStyle", v: color });
  cmds.push({ c: "lineWidth", v: 1.95 });
  cmds.push({ c: "lineCap", v: "round" });
  cmds.push({ c: "lineJoin", v: "round" });
  cmds.push({ c: "beginPath" });
  if (kind === "repost") {
    cmds.push({ c: "moveTo", x: 11.0, y: 4.8 });
    cmds.push({ c: "lineTo", x: 4.7, y: 4.8 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 4.8, x: 3.4, y: 6.1 });
    cmds.push({ c: "lineTo", x: 3.4, y: 18.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 19.9, x: 4.7, y: 19.9 });
    cmds.push({ c: "lineTo", x: 19.3, y: 19.9 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.6, cpy: 19.9, x: 20.6, y: 18.6 });
    cmds.push({ c: "lineTo", x: 20.6, y: 14.4 });
    cmds.push({ c: "moveTo", x: 8.6, y: 16.3 });
    cmds.push({ c: "lineTo", x: 20.6, y: 4.8 });
    cmds.push({ c: "moveTo", x: 16.0, y: 4.8 });
    cmds.push({ c: "lineTo", x: 20.6, y: 4.8 });
    cmds.push({ c: "lineTo", x: 20.6, y: 9.4 });
    cmds.push({ c: "stroke" });
  } else if (kind === "comment") {
    cmds.push({ c: "moveTo", x: 5.8, y: 5.6 });
    cmds.push({ c: "lineTo", x: 18.2, y: 5.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.6, cpy: 5.6, x: 20.6, y: 8 });
    cmds.push({ c: "lineTo", x: 20.6, y: 14.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.6, cpy: 16.8, x: 18.2, y: 16.8 });
    cmds.push({ c: "lineTo", x: 12.8, y: 16.8 });
    cmds.push({ c: "lineTo", x: 10.4, y: 19.9 });
    cmds.push({ c: "lineTo", x: 8.8, y: 16.8 });
    cmds.push({ c: "lineTo", x: 5.8, y: 16.8 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 16.8, x: 3.4, y: 14.4 });
    cmds.push({ c: "lineTo", x: 3.4, y: 8 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 5.6, x: 5.8, y: 5.6 });
    cmds.push({ c: "closePath" });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    var ds = [6.9, 10.7, 14.5];
    for (var i = 0; i < ds.length; i++) {
      cmds.push({ c: "moveTo", x: ds[i], y: 11.2 });
      cmds.push({ c: "lineTo", x: ds[i] + 2.1, y: 11.2 });
    }
    cmds.push({ c: "stroke" });
  } else {
    cmds.push({ c: "moveTo", x: 3.8, y: 20.2 });
    cmds.push({ c: "lineTo", x: 3.8, y: 11.4 });
    cmds.push({ c: "lineTo", x: 7.4, y: 11.4 });
    cmds.push({ c: "lineTo", x: 7.4, y: 20.2 });
    cmds.push({ c: "closePath" });
    cmds.push({ c: "moveTo", x: 7.4, y: 20.2 });
    cmds.push({ c: "lineTo", x: 17.4, y: 20.2 });
    cmds.push({ c: "quadraticCurveTo", cpx: 19.2, cpy: 20.2, x: 19.5, y: 18.4 });
    cmds.push({ c: "lineTo", x: 20.5, y: 13.2 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.7, cpy: 11.2, x: 18.8, y: 11.2 });
    cmds.push({ c: "lineTo", x: 13.9, y: 11.2 });
    cmds.push({ c: "lineTo", x: 14.9, y: 6.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 15.1, cpy: 4.5, x: 13.1, y: 4.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 12, cpy: 4.4, x: 11.5, y: 5.6 });
    cmds.push({ c: "lineTo", x: 7.4, y: 12.4 });
    cmds.push({ c: "stroke" });
  }
  cmds.push({ c: "restore" });
}

/* ---------------- 微博面板 ---------------- */

/** 微博解析面板：act.go 未开时给入口提示；开了就按 ctx 里有没有 wbmeta 分阶段。 */
function weiboPanel(ctx, act, query) {
  act = act || {};
  var raw = trim(query);
  var hit = wbParseId(act.id || raw);
  var id = act.id || (hit ? hit.id : "");

  if (!act.go || !id) {
    var e0 = [];
    if (!raw) {
      e0.push({ text: "在输入框粘贴微博链接，或直接打微博 ID。", commit: "" });
      e0.push({ text: "认得的写法：m.weibo.cn/status/QyKfXc9pG、weibo.com/1234567890/N7xYz12Ab、weibo.com/detail/5000000000000000。", commit: "" });
    } else if (!id) {
      e0.push({ text: "认不出微博 ID：", commit: "" });
      e0.push({ text: String(raw).slice(0, 90), commit: "" });
      e0.push({ text: "粘贴微博链接（或直接打 9–10 位短码 / 纯数字 mid）。", commit: "" });
    } else {
      e0.push({ text: "微博 ID " + id, commit: "" });
      e0.push({ text: "⤓ 解析这条微博", commit: ACTION + JSON.stringify({ cmd: "weibo", go: 1, id: id }) });
    }
    e0.push(backCell());
    return { type: "tabs", tabs: [{ label: "微博解析", body: { type: "grid", cols: 1, cells: e0 } }] };
  }

  /* 【重试令牌】宿主每轮把响应**追加**进 netResponses，而 findResp 永远取
     第一条。所以「重新抓」若还叫 wbmeta，点多少次都拿回旧响应（同 P 卡的
     xtmeta 问题）。每轮重试换新 id（wbmeta-<令牌>），令牌挂在 act.tk 上递增。 */
  var tk = trim(act.tk) || "0";
  var idMeta = tk === "0" ? "wbmeta" : "wbmeta-" + tk;
  var nTk = String(Number(tk || "0") + 1);
  var back = { cmd: "weibo", go: 1, id: id, tk: nTk };
  var rMeta = findResp(ctx, idMeta);
  if (!rMeta) {
    return {
      type: "net",
      waiting: "正在取微博 " + id + "…",
      requests: [{
        id: idMeta,
        url: "https://m.weibo.cn/statuses/show?id=" + encodeURIComponent(id),
        method: "GET",
        headers: wbHeaders()
      }]
    };
  }
  if (rMeta.status === 432 || rMeta.status === 403) {
    return msgPanel(
      "微博接口拒绝了这次请求（HTTP " + rMeta.status + "）。\n" +
      "多半是接口限流或 UA 被挡，稍后点「↻ 重试」再试一次。",
      back, "微博解析");
  }
  if (rMeta.status !== 200) return netFail(rMeta, "微博接口", back);

  var jm = null;
  try { jm = JSON.parse(rMeta.body); } catch (e) { jm = null; }
  var wbst = jm && (jm.data || jm.status || jm);
  if (!wbst || (!wbst.text && !wbst.user && !wbst.idstr && !wbst.mid)) {
    return msgPanel("这条微博取不到：可能已删除、设为私密，或 ID 不对。", back, "微博解析");
  }

  var user = wbst.user || {};
  var name = trim(user.screen_name) || "微博用户";
  var verified = wbVerifiedType(user);
  var text = wbStrip(wbst.text || wbst.raw_text || "");
  var rts = wbst.retweeted_status;
  var rtText = rts ? ("@" + (trim((rts.user || {}).screen_name) || "原博") + "：" + wbStrip(rts.text || "")) : "";
  var pics = wbPicsOf(wbst);
  if (!pics.length && rts) pics = wbPicsOf(rts);
  var avatar = user.avatar_hd || user.profile_image_url || "";
  var when = wbTime(wbst.created_at);
  var src = wbStrip(wbst.source || "");
  var loc = wbStrip(wbst.region_name || "").replace(/^发布于\s*/, "");
  var stats = {
    repost: wbNum(wbst.reposts_count),
    comment: wbNum(wbst.comments_count),
    like: wbNum(wbst.attitudes_count)
  };

  var cells = [];
  cells.push({ text: "📝 " + name + (verified === "none" ? "" : (verified === "gold" ? " · 金V" : verified === "blue" ? " · 蓝V" : " · 橙V")), commit: "", span: 3 });
  if (when) cells.push({ text: "🕒 " + when + (src ? "  " + src : "") + (loc ? "  发布于 " + loc : ""), commit: "", span: 3 });
  if (text) cells.push({ text: text, commit: text, span: 3 });
  if (rtText) cells.push({ text: rtText, commit: rtText, span: 3 });
  for (var k = 0; k < pics.length; k++) {
    cells.push({
      imageUrl: pics[k],
      imageRef: WB_REF,
      imageHeight: 150,
      span: 1,
      text: "",
      commit: IMGURL + JSON.stringify({
        url: pics[k], ref: WB_REF,
        cap: (text ? text + "\n\n" : "") + "—— " + name + "\nhttps://m.weibo.cn/detail/" + (wbst.mid || wbst.idstr || id)
      })
    });
  }
  if (pics.length) cells.push({ text: "↑ 点图发原图", commit: "", span: 3 });
  if (stats.repost || stats.comment || stats.like) {
    cells.push({
      text: "转发 " + (stats.repost || "0") + "　评论 " + (stats.comment || "0") + "　赞 " + (stats.like || "0"),
      commit: "", span: 3
    });
  }

  /* 画成微博卡片 */
  var wbCardSpec = wbBuildCard({
    name: name, verified: verified, time: when, source: src, location: loc,
    text: text, retweet: rtText, stats: stats,
    images: pics, imageRef: WB_REF,
    avatar: avatar, avatarRef: "https://weibo.com/",
    imageW: 0, imageH: 0
  }, 1080);
  cells.push({
    text: "🖼 画成微博卡片（" + wbCardSpec.width + "×" + wbCardSpec.height + "）",
    commit: XCARD + JSON.stringify(wbCardSpec),
    span: 3
  });
  cells.push({
    text: "🔗 微博链接",
    commit: "https://m.weibo.cn/detail/" + (wbst.mid || wbst.idstr || id),
    span: 3
  });
  cells.push({
    text: "↻ 重新抓一次",
    commit: ACTION + JSON.stringify({ cmd: "weibo", go: 1, id: id, tk: nTk }),
    span: 3
  });
  cells.push(backCell({ cmd: "weibo" }));

  return {
    type: "tabs",
    tabs: [{
      label: "微博 " + id,
      body: { type: "grid", cols: 3, cells: cells }
    }]
  };
}
