// API 控制台：通用请求转发。
//
// 【定位】插件不预置任何第三方接口，只提供「组装请求 → 发出 → 显示响应」
// 的框架。地址、方法、请求头、请求体全部来自用户在设置页里填的值。
// 因此不存在「我们该不该信任某个 API」的问题：请求是用户自己要发的。
//
// 【两条取文本的路径】
//   bodyFromEditor  ：输入框全文原样作为 body（发自己拼好的 JSON 时用）
//   bodyTemplate    ：模板占位符替换，{text} 原样、{text:json} 已转义
// queryFromEditor   ：GET 时把输入框塞进 ?q=，省得手写模板。
//
// 【多轮状态】net 通道是「发一次、回喂一次」的模型。这里用 ctx.action
// 区分「刚打开」与「要发请求」，避免一开面板就自动发请求（用户可能只想改设置）。

var ACTION_SEND = "\uE002ACTION\uE002";
var OPEN_URL = "\uE00FOPENURL\uE00F";

// 宿主通道前缀（与 PluginPanelRenderer / PluginPanelWindow 对齐）
var SOUND = "\uE00ESOUND\uE00E";

function rtrim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }

/** JSON 字符串转义（沙箱有 JSON，直接用） */
function jsonEscape(s) {
  try { return JSON.stringify(String(s)).slice(1, -1); }
  catch (e) { return String(s); }
}

/** 解析用户填的请求头。支持两种写法，**优先按行解析**：
 *
 *   Authorization: Bearer xxx        ← 一行一个，冒号分隔（推荐，不用打引号）
 *   Content-Type: application/json
 *
 *   {"Content-Type": "application/json"}   ← 旧格式，仍然认（老配置不用改）
 *
 * 【为什么改】原先只认 JSON：用户要加一个鉴权头，得自己补双引号、逗号和花括号，
 * 少一个引号整条请求就发不出去，而错误提示只能说「不是合法 JSON」——把存储格式
 * 暴露给用户不是界面。按行写头本来就是 HTTP 的原生写法，谁也写不错。
 */
function headersOf(raw) {
  var txt = rtrim(raw);
  if (!txt) return { "Content-Type": "application/json" };
  // JSON 对象：以 { 开头才走 JSON 分支，避免误判「Cookie: {a=1}」这类头值
  if (txt.charAt(0) === "{") {
    try {
      var o = JSON.parse(txt);
      if (!o || typeof o !== "object") return { "Content-Type": "application/json" };
      var out = {};
      for (var k in o) {
        if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
        // 头值必须是字符串；数字/布尔统一转串，别让宿主收到非法类型
        out[k] = typeof o[k] === "string" ? o[k] : String(o[k]);
      }
      return out;
    } catch (e) {
      return null; // 交给调用方报错，而不是悄悄丢掉用户的字符
    }
  }
  // 按行解析：Name: Value。冒号后面允许空格；# 开头的行当注释忽略。
  var res = {};
  var lines = txt.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = rtrim(lines[i]);
    if (!line || line.charAt(0) === "#") continue;
    var at = line.indexOf(":");
    if (at <= 0) return null;   // 没有冒号的行说明用户写错了，报错而不是猜
    var name = rtrim(line.slice(0, at));
    var val = rtrim(line.slice(at + 1));
    if (!name) return null;
    res[name] = val;
  }
  for (var any in res) {
    if (Object.prototype.hasOwnProperty.call(res, any)) return res;
  }
  return { "Content-Type": "application/json" };
}

/** 按点号路径取字段：choices.0.message.content */
function pickByPath(obj, path) {
  var segs = String(path).split(".");
  var cur = obj;
  for (var i = 0; i < segs.length; i++) {
    if (cur == null) return undefined;
    var k = segs[i];
    if (Array.isArray(cur)) {
      var idx = parseInt(k, 10);
      if (!(idx >= 0 && idx < cur.length)) return undefined;
      cur = cur[idx];
    } else if (typeof cur === "object") {
      if (!Object.prototype.hasOwnProperty.call(cur, k)) return undefined;
      cur = cur[k];
    } else {
      return undefined;
    }
  }
  return cur;
}

function prettyJson(s) {
  try { return JSON.stringify(JSON.parse(s), null, 2); }
  catch (e) { return s; }
}

/** 剥掉 CDATA 包裹：<title><![CDATA[x]]></title> → x */
function unwrapCdata(s) {
  var t = String(s == null ? "" : s).replace(/^\s+|\s+$/g, "");
  var m = t.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return m ? m[1] : t;
}

/** XML 实体解码（RSS 里常见 &amp; &lt; 等五种预定义实体） */
function decodeXml(s) {
  return String(s == null ? "" : s)
    .split("&lt;").join("<")
    .split("&gt;").join(">")
    .split("&quot;").join(String.fromCharCode(34))
    .split("&apos;").join(String.fromCharCode(39))
    .split("&#39;").join(String.fromCharCode(39))
    .split("&amp;").join("&"); // amp last
}

/** 取某标签首个内容（支持属性，如 <link href="..."/> 自闭合） */
function xmlTag(xml, tag) {
  var m = xml.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i"));
  if (m) return decodeXml(unwrapCdata(m[1]));
  // 自闭合 <link href="..."/>：Atom 的 link 是属性形式
  m = xml.match(new RegExp("<" + tag + "\\s[^>]*href\\s*=\\s*[\"']([^\"']+)[\"'][^>]*/?>", "i"));
  if (m) return decodeXml(m[1]);
  return "";
}

/**
 * RSS 2.0 / Atom 解析。正常解析即可：不追求覆盖全部扩展字段，
 * 拿到标题、链接、时间、摘要四件套就够面板展示。
 * 返回 {title, items:[{title, link, date, desc}]} 或 null（不是 feed）。
 */
function parseFeed(xml) {
  var head = xml.slice(0, 512);
  if (!/<rss[\s>]/i.test(head) && !/<feed[\s>]/i.test(head)) return null;

  // feed 整体标题（channel/title 或 feed/title）
  var feedTitle = xmlTag(xml, "title");

  var items = [];
  // RSS 的 <item>…</item>；Atom 的 <entry>…</entry>
  var blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (var i = 0; i < blocks.length; i++) {
    var b = blocks[i];
    var it = {
      title: xmlTag(b, "title"),
      link: xmlTag(b, "link"),
      date: xmlTag(b, "pubDate") || xmlTag(b, "updated") || xmlTag(b, "published"),
      desc: xmlTag(b, "description") || xmlTag(b, "summary") || xmlTag(b, "content")
    };
    // 摘要剥掉残留 HTML 标签，压成单行纯文本
    it.desc = it.desc.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    if (it.title || it.link) items.push(it);
  }
  return { title: feedTitle, items: items };
}

/** 组装本次请求（不发送），返回 {url, method, headers, body} 或 {error} */
/**
 * 读出用户配置的多套 API 条目。
 *
 * 存储由宿主 profiles 编辑器保证：{"active":"0","items":[{...},{...}]}。
 * 插件不解析 UI，只读这个字符串——字段名由 manifest 的 fields 声明决定。
 *
 * 【兼容旧配置】改版前是扁平的 endpoint/method/headers/bodyTemplate 四个单项，
 * 老用户升级后这些值还在存储里。这里把它们当成「唯一的第 0 条」，
 * 用户升级后不会突然发现地址空了要重填。
 */
function readApis(st) {
  var raw = st.apis;
  var list = [];
  var active = 0;
  if (raw) {
    try {
      var o = JSON.parse(raw);
      var arr = (o && o.items) || [];
      for (var i = 0; i < arr.length; i++) {
        var row = arr[i];
        if (!row || typeof row !== "object") continue;
        list.push({
          name: rtrim(row.name) || ("接口 " + (list.length + 1)),
          endpoint: rtrim(row.endpoint),
          method: rtrim(row.method || "GET").toUpperCase(),
          headers: row.headers == null ? "" : String(row.headers),
          bodyTemplate: row.bodyTemplate == null ? "" : String(row.bodyTemplate)
        });
      }
      var a = parseInt(o && o.active, 10);
      if (a >= 0 && a < list.length) active = a;
    } catch (e) { /* 坏 JSON 当没配 */ }
  }
  // 旧扁平配置：只在没有任何 profile 时接过来，避免盖掉用户新配的
  if (list.length === 0 && rtrim(st.endpoint)) {
    list.push({
      name: "默认接口",
      endpoint: rtrim(st.endpoint),
      method: rtrim(st.method || "GET").toUpperCase(),
      headers: st.headers == null ? "" : String(st.headers),
      bodyTemplate: st.bodyTemplate == null ? "" : String(st.bodyTemplate)
    });
  }
  return { list: list, active: active };
}

/**
 * 组装一次请求（不发送）。
 *
 * @param api   readApis 里的一个条目
 * @param st    全局设置（queryFromEditor / bodyFromEditor 等仍按全局生效）
 * @param editorText 输入框全文
 * @return {url, method, headers, body} 或 {error}
 */
/**
 * 模板变量替换：输入框文本直接变成请求里的变量。
 *
 * 【可用变量】（三处模板通用：地址、请求头、请求体）
 *   {text}       输入框全文原样替换（适合 URL 参数、JSON 字符串值外的位置）
 *   {text:json}  输入框全文转义成合法 JSON 字符串字面量（含引号与转义）——
 *                模板里写 "q":"{text:json}" 就能把任意文本安全塞进 JSON body
 *   {text:url}   URL 编码（适合把文本拼进 URL 路径/查询参数，中文会转 %E4…）
 *
 * 【为什么地址和请求头也要支持】只让 body 认变量时，「按输入框查词」这类接口
 * 只能靠 queryFromEditor 的固定 ?q= 追加，路径带参数的接口（如 /word/{text:url}）
 * 完全没法用。变量替换做在三处，模板能写在哪、文本就能流到哪。
 */
function applyVars(tpl, editorText) {
  var t = String(tpl == null ? "" : tpl);
  if (t.indexOf("{") < 0) return t;
  return t
    .split("{text:json}").join(jsonEscape(editorText))
    .split("{text:url}").join(encodeURIComponent(editorText))
    .split("{text}").join(editorText);
}
/** 请求头模板：变量替换后再解析 JSON（值里也能用 {text} / {text:url}） */
function headersOfTpl(raw, editorText) {
  return headersOf(applyVars(raw, editorText));
}
function buildRequest(api, st, editorText) {
  var url = rtrim(applyVars(api.endpoint, editorText));
  if (!url) return { error: "这个接口还没填地址。点插件设置 → 接口列表 → 编辑它。" };
  if (!/^https?:\/\//i.test(url)) return { error: "地址必须以 http:// 或 https:// 开头。" };
  var method = rtrim(api.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST" && method !== "PUT" && method !== "DELETE") {
    method = "GET";
  }
  var headers = headersOfTpl(api.headers, editorText);
  // 两套写法都会走到这里：按行写法报「某行缺冒号」比报「不是合法 JSON」有用得多
  if (headers === null) {
    return { error: "请求头写错了：一行一个「名称: 值」，中间要有英文冒号。\n例如 Content-Type: application/json" };
  }
  // GET 的 ?q= 追加（老开关，保留：不想写模板变量的用户一键生效）
  if (st.queryFromEditor === "true" && method === "GET" && rtrim(editorText)) {
    var sep = url.indexOf("?") >= 0 ? "&" : "?";
    url += sep + "q=" + encodeURIComponent(editorText);
  }
  var body;
  if (method === "GET" || method === "DELETE") {
    body = undefined;
  } else if (st.bodyFromEditor === "true") {
    body = editorText;
  } else {
    var tpl = String(api.bodyTemplate == null ? "" : api.bodyTemplate);
    if (!rtrim(tpl)) {
      // 没模板也没勾「用输入框」：发空体比发一段猜的要诚实
      body = "";
    } else {
      body = applyVars(tpl, editorText);
    }
  }
  return { url: url, method: method, headers: headers, body: body };
}/** 请求摘要（一条 label，让用户发之前看清要打哪儿） */
function summaryLabel(req) {
  var line = req.method + " " + req.url;
  if (line.length > 120) line = line.slice(0, 117) + "…";
  return { text: line, commit: "" };
}

/**
 * 从响应中提取图片（base64 或 URL）。
 * 返回 {kind:"data", data, ext} | {kind:"url", url} | null。
 *
 * 【为什么不做万能猜测】只认两种确定性高的形态：
 *   1. base64 数据串：长 base64 且解码头是图片魔数（iVBOR=png、/9j/=jpg、R0lGOD=gif）
 *   2. 图片 URL：路径以图片扩展名结尾，或 URL 参数是常见图床形态
 * 其余一律当文本——误报比漏报更烦（用户点了「图片」却上屏一串乱码）。
 */
function detectImage(raw) {
  var s = String(raw == null ? "" : raw).replace(/^\s+|\s+$/g, "");
  if (!s) return null;

  // 纯 base64 串（允许 data URI 前缀）
  var m = s.match(/^(?:data:image\/(png|jpe?g|webp|gif);base64,)?([A-Za-z0-9+/=]{200,})$/);
  if (m) {
    var head = m[2].slice(0, 8);
    if (head.indexOf("iVBOR") === 0) return { kind: "data", data: m[2], ext: "png" };
    if (head.indexOf("/9j/") === 0) return { kind: "data", data: m[2], ext: "jpg" };
    if (head.indexOf("R0lGOD") === 0) return { kind: "data", data: m[2], ext: "gif" };
    if (head.indexOf("UklGR") === 0) return { kind: "data", data: m[2], ext: "webp" };
    // 前缀对不上图片魔数就不猜——base64 不一定是图
  }

  // data URI 中间被 JSON 转义（带 \n）也认
  if (s.indexOf("data:image/") === 0 && s.indexOf("base64,") > 0) {
    var b64 = s.slice(s.indexOf("base64,") + 7).replace(/\\n|\s/g, "");
    return { kind: "data", data: b64, ext: (s.match(/data:image\/(png|jpe?g|webp|gif)/) || [])[1] || "png" };
  }

  // 整个响应就是一个图片 URL
  if (/^https?:\/\/\S+\.(png|jpe?g|webp|gif)(\?\S*)?$/i.test(s)) {
    return { kind: "url", url: s };
  }
  return null;
}

/** 从 JSON 响应里找常见字段名的图片值（一层浅搜，不深递归） */
function findImageInJson(obj) {
  if (!obj || typeof obj !== "object") return null;
  var keys = ["image", "image_url", "imageUrl", "img", "url", "data", "b64_json", "thumbnail", "cover"];
  for (var i = 0; i < keys.length; i++) {
    var v = obj[keys[i]];
    if (typeof v !== "string" || !v) continue;
    var got = detectImage(v);
    if (got) return got;
  }
  // 数组浅搜一层（如 {data:[{url:...}]}）
  for (var k in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
    var arr = obj[k];
    if (Array.isArray(arr) && arr.length && typeof arr[0] === "object") {
      var got2 = findImageInJson(arr[0]);
      if (got2) return got2;
    }
  }
  return null;
}
function feedPanel(feed, resp) {
  var cells = [];
  var head = "HTTP " + resp.status + " · RSS/Atom" +
    (feed.title ? " · " + feed.title : "") + " · " + feed.items.length + " 条";
  cells.push({ text: head, commit: "" });
  var MAXI = feed.items.length > 30 ? 30 : feed.items.length;
  for (var i = 0; i < MAXI; i++) {
    var it = feed.items[i];
    var line = (i + 1) + ". " + it.title;
    if (it.date) line += "  (" + it.date.slice(0, 16) + ")";
    // 标题行：点按上屏「标题 + 链接」；再给一个「浏览器打开」的独立按钮
    cells.push({ text: line, commit: it.title + (it.link ? " " + it.link : ""), span: 1 });
    if (it.link) {
      cells.push({
        text: "↗ 打开",
        commit: OPEN_URL + it.link
      });
    }
    if (it.desc) {
      var d = it.desc.length > 120 ? it.desc.slice(0, 117) + "…" : it.desc;
      cells.push({ text: "　" + d, commit: it.desc });
    }
  }
  if (feed.items.length > MAXI) {
    cells.push({ text: "…其余 " + (feed.items.length - MAXI) + " 条未显示（面板一次最多 30 条）", commit: "" });
  }
  return {
    type: "tabs",
    tabs: [{ label: "订阅", body: { type: "grid", cols: 1, cells: cells } }]
  };
}

/** 图片结果面板：base64 走 imageData 直插通道，URL 走 imageUrl 下载预览通道 */
function imagePanel(img, resp, raw) {
  var head = "HTTP " + resp.status + " · 图片 (" + (img.ext || (img.kind === "url" ? "远程" : "?")) + ")";
  var cell;
  if (img.kind === "data") {
    cell = { imageData: img.data, imageExt: img.ext || "png", imageHeight: 210, commit: "" };
  } else {
    cell = { imageUrl: img.url, imageHeight: 210, commit: "" };
  }
  return {
    type: "tabs",
    tabs: [{
      label: "图片",
      body: {
        type: "grid", cols: 1, cells: [
          { text: head, commit: "" },
          cell,
          { text: "↑ 点按图片直插输入框", commit: "" },
          { text: "查看原始响应", commit: raw.length > 4000 ? raw.slice(0, 3997) + "…" : raw }
        ]
      }
    }]
  };
}

/**
 * 面板主入口。
 *
 * 【交互模型：点 a 发 a】
 * 打开面板 → 列出用户配的每一个接口（名称 + 方法 + 地址）。
 * 点哪一行，就发那一个接口的请求——不需要先去设置里「切换当前接口」。
 * 「●」标的是默认接口（设置页里设为默认的那个），只影响首次打开时
 * 面板把它的结果页排在最前，不限制你点别的。
 *
 * 【为什么用 ctx.action.index 而不是「先设 active 再发」】
 * 设 active 要走设置写入（异步落盘 + 触发重渲染），一来一回两轮，
 * 用户还得多点一次。直接把下标带在动作里，一轮就能发出请求。
 */
function renderPanel(query, ctx) {
  try {
    var st = ctx.settings || {};
    var editorText = query || "";
    var act = ctx.action || {};
    var cfg = readApis(st);

    // 配置为空：给一屏说明，把「怎么开始」写清楚
    if (cfg.list.length === 0) {
      return {
        type: "tabs",
        tabs: [{ label: "接口", body: { type: "grid", cols: 1, cells: [
          { text: "还没有配置接口。", commit: "" },
          { text: "点插件设置 → 接口列表 → 新建，填上地址、方法、请求头就能用。\n" +
                  "可以配多个接口，面板里点哪个就发哪个。", commit: "" }
        ] } }]
      };
    }

    // 已选定时接口：走发送/解析流程
    var idx = -1;
    if (act.index !== undefined && act.index !== null && act.index !== "") {
      idx = parseInt(act.index, 10);
    }
    if (!(idx >= 0 && idx < cfg.list.length)) idx = -1;

    // ── 还没点具体接口：「接口清单」页 ──────────────────
    if (idx < 0) {
      var listCells = [];
      var head = "共 " + cfg.list.length + " 个接口";
      if (!rtrim(editorText)) head += "（输入框为空，请求将不带内容）";
      listCells.push({ text: head, commit: "" });
      for (var i = 0; i < cfg.list.length; i++) {
        var a = cfg.list[i];
        var dot = (i === cfg.active) ? "● " : "○ ";
        var label = dot + a.name + "\n" + a.method + " " + (a.endpoint || "（未填地址）");
        listCells.push({
          text: label,
          // 点这一行 = 选中这个接口，下一轮显示它的「确认发送」页。
          // 不直接发请求：地址写错时用户还能改，不必先撞一次 404 才知道。
          commit: ACTION_SEND + JSON.stringify({ index: i })
        });
      }
      return { type: "tabs", tabs: [{ label: "接口", body: { type: "grid", cols: 1, cells: listCells } }] };
    }

    // ── 已选接口：先给确认页（不自动发，用户可能只想看看要打哪儿）──
    var api = cfg.list[idx];
    if (!act.send) {
      var preview = buildRequest(api, st, editorText);
      var pc = [];
      if (preview.error) {
        pc.push({ text: "⚠ " + preview.error, commit: "" });
      } else {
        pc.push({ text: api.name, commit: "" });
        pc.push(summaryLabel(preview));
        if (preview.body !== undefined) {
          var b = preview.body.length > 200 ? preview.body.slice(0, 197) + "…" : preview.body;
          pc.push({ text: "body: " + (b || "(空)"), commit: "" });
        }
        pc.push({
          text: "▶ 发送请求",
          commit: ACTION_SEND + JSON.stringify({ send: 1, index: idx })
        });
      }
      pc.push({ text: "← 换个接口", commit: ACTION_SEND + JSON.stringify({ back: 1 }) });
      return { type: "tabs", tabs: [{ label: "请求", body: { type: "grid", cols: 1, cells: pc } }] };
    }

    // ── 发送：第一轮发出请求 ─────────────────────────
    var req = buildRequest(api, st, editorText);
    if (req.error) {
      return {
        type: "tabs", tabs: [{ label: "请求", body: { type: "grid", cols: 1, cells: [
          { text: "⚠ " + req.error, commit: "" },
          { text: "← 返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) }
        ] } }]
      };
    }
    if (!ctx.netResponses) {
      var one = { id: "r", url: req.url, method: req.method, headers: req.headers };
      if (req.body !== undefined) one.body = req.body;
      return { type: "net", requests: [one] };
    }

    // ── 第二轮：拿到响应后解析展示 ────────────────────
    var resp = null;
    for (var j = 0; j < ctx.netResponses.length; j++) {
      if (ctx.netResponses[j].id === "r") { resp = ctx.netResponses[j]; break; }
    }
    if (!resp) return { type: "label", text: "请求未发出（net 通道未启用？）" };
    var raw = resp.body == null ? "" : String(resp.body);
    var shown = raw;

    // RSS/Atom 自动检测：响应是 feed 就直接出订阅列表，不要求用户配 pickPath。
    var feed = parseFeed(raw);
    if (feed && feed.items.length > 0) {
      return feedPanel(feed, resp);
    }
    // 图片检测（base64 / URL）
    var img = null;
    var pickHint = rtrim(st.pickPath);
    if (pickHint) {
      try {
        var pj = JSON.parse(raw);
        var pv = pickByPath(pj, pickHint);
        if (typeof pv === "string") img = detectImage(pv);
      } catch (e2) { /* 非 JSON，走下面通用检测 */ }
    }
    if (!img) {
      img = detectImage(raw);
      if (!img) {
        try { img = findImageInJson(JSON.parse(raw)); } catch (e3) { /* not json */ }
      }
    }
    if (img) {
      return imagePanel(img, resp, raw);
    }
    // 视频/媒体链接：转发浏览器
    var media = raw.match(/^https?:\/\/\S+\.(mp4|webm|mkv|mov|m3u8)(\?\S*)?$/i);
    if (media) {
      return {
        type: "tabs",
        tabs: [{ label: "媒体", body: { type: "grid", cols: 1, cells: [
          { text: "HTTP " + resp.status + " · 视频链接", commit: "" },
          { text: raw, commit: raw },
          { text: "▶ 用浏览器/播放器打开", commit: OPEN_URL + raw }
        ] } }]
      };
    }
    // pickPath：JSON 取值；取不到就显示原文并说明原因
    var pick = rtrim(st.pickPath);
    if (pick && raw) {
      try {
        var parsed = JSON.parse(raw);
        var got = pickByPath(parsed, pick);
        if (got === undefined) {
          shown = "(路径 " + pick + " 不存在)\n\n" + raw;
        } else if (typeof got === "string") {
          shown = got;
        } else {
          shown = JSON.stringify(got, null, 2);
        }
      } catch (e) {
        shown = "(响应不是 JSON，无法取字段 " + pick + ")\n\n" + raw;
      }
    } else if (st.pretty === "true") {
      shown = prettyJson(raw);
    }
    if (!shown) shown = "(响应为空)";
    var head2 = "HTTP " + resp.status + " · " + req.method + " · " + api.name;
    var MAX = 4000;
    var truncated = shown.length > MAX;
    var display = truncated ? shown.slice(0, MAX) + "\n…（共 " + shown.length + " 字符，点按上屏取全文）" : shown;
    return {
      type: "tabs",
      tabs: [{
        label: "响应",
        body: {
          type: "grid", cols: 1, cells: [
            { text: head2, commit: "" },
            { text: display, commit: shown, span: 1 },
            { text: truncated ? "↑ 点按上屏全文" : "↑ 点按上屏", commit: "" },
            { text: "↻ 再发一次", commit: ACTION_SEND + JSON.stringify({ send: 1, index: idx }) },
            { text: "← 换个接口", commit: ACTION_SEND + JSON.stringify({ back: 1 }) }
          ]
        }
      }]
    };
  } catch (e) {
    return { type: "label", text: "面板错误: " + (e && e.message ? e.message : e) };
  }
}

