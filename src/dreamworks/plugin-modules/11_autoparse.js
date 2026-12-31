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
