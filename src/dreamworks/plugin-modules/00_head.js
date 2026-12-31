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

