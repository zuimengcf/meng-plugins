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
/** 写设置通道：面板里改配置走它，宿主只校验 key 属于本插件 */
var SETTINGS_PREFIX = "\uE003SETTING\uE003";
/** 原样覆盖输入框（导出复制用）：不按模板求值，JSON 里的 { } 必须原样出去 */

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

/**
 * 上屏模板求值：模板里可以引用响应 JSON 的**任意字段路径**。
 *
 * 【为什么单独做一套，不复用 applyVars】applyVars 服务的是请求侧：
 * {text} / {text:url} / {text:json} 指的是「输入框内容」，含义固定。
 * 而上屏模板要引用的是**响应体里的字段**——一言的 {from}、AI 的
 * {choices.0.message.content}。两套占位符语义完全不同，混在一处迟早打架。
 *
 * 【支持写法】
 *   {text}           pickPath 取到的那个值（没填 pickPath 时为整个响应）
 *   {字段路径}        直接按点号路径从响应 JSON 里取，如 {from}、{choices.0.message.content}
 *   {字段路径|默认}   取不到（或为 null）时用默认值，如 {from_who|佚名}
 *
 * 【取不到时怎么办】保持原样不动（跟宿主 PluginPanelEvaluator 的策略一致）：
 * 猜一个空串会让用户看到「——」却不知道为什么，而原样留着 {from} 一眼就能
 * 看出是字段名写错了。唯一例外是写了 | 默认值的，那是用户明确表达了兜底意图。
 *
 * @param tpl  模板原文
 * @param value pickPath 取到的值（作 {text}）
 * @param root  整个响应体解析出的对象（供字段路径取值）
 */
function fillCommit(tpl, value, root) {
  var t = String(tpl == null ? "" : tpl);
  if (t.indexOf("{") < 0) return t;
  var out = "";
  var i = 0;
  while (i < t.length) {
    var c = t.charAt(i);
    if (c !== "{") { out += c; i++; continue; }
    var end = t.indexOf("}", i);
    if (end < 0) { out += t.slice(i); break; }
    var token = t.slice(i + 1, end);
    // 默认值分隔：取第一个 | 之前的当路径，之后整段当默认值（默认值里允许再有 |）
    var pipe = token.indexOf("|");
    var path = pipe >= 0 ? token.slice(0, pipe) : token;
    var fallback = pipe >= 0 ? token.slice(pipe + 1) : null;
    path = path.replace(/^\s+|\s+$/g, "");
    var got;
    if (path === "text") {
      got = value;
    } else if (root == null) {
      got = undefined;
    } else {
      got = pickByPath(root, path);
    }
    if (got === undefined || got === null) {
      if (fallback != null) {
        out += fallback;
      } else {
        // 原样保留：让写错的字段名看得见
        out += "{" + token + "}";
      }
    } else if (typeof got === "string") {
      out += got;
    } else {
      out += JSON.stringify(got);
    }
    i = end + 1;
  }
  return out;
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
          bodyTemplate: row.bodyTemplate == null ? "" : String(row.bodyTemplate),
          // 解析配置逐条独立：每个接口返回的形状都不一样，全局一份必然互相踩。
          // 空串代表「这一条不取字段 / 不美化」，是合法值，所以不能用 || 兜默认。
          pickPath: row.pickPath == null ? "" : String(row.pickPath),
          pretty: row.pretty == null ? "true" : String(row.pretty),
          // 上屏模板：把取到的值做一次加工（如加书名号、只留前 N 字）。
          // 留空 = 原样上屏。
          commitTemplate: row.commitTemplate == null ? "" : String(row.commitTemplate)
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
      bodyTemplate: st.bodyTemplate == null ? "" : String(st.bodyTemplate),
      // 解析配置没有全局版留新版：pickPath/pretty 已彻底下移到每个接口条目。
      // 旧配置里那两个全局键即使还留在存储里也不会被读到——manifest 已不再声明它们，
      // 宿主下发的 settings 里就没有这两个键，读到的永远是 undefined。
      // 与其留着一段「读不到也可能有效」的迁移代码，不如让迁移只搬家请求侧字段，
      // 解析侧让用户在新版里按接口各填一次（旧值是全局一份，本来也无法判断该给哪条）。
      pickPath: "",
      pretty: "true",
      commitTemplate: ""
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
  // 输入框内容**只从模板变量流入**，不做任何隐式追加。
  //
  // 【为什么删掉 queryFromEditor / bodyFromEditor 两个开关】它们会让「地址和模板都
  // 没写变量」的接口也自动带上输入框内容：一个查天气的接口，只因为用户在输入框里
  // 留了半句话，就会被追加 ?q=半句话；一个 POST 接口会被整段输入框顶掉 body。
  // 用户看不出是谁加的，只能以为接口坏了。
  // 现在的规则只有一条：**模板里写了 {text} 才会拼，写成什么样就发成什么样**。
  // 拼接方式完全归用户（{text} / {text:url} / {text:json}），插件不替他决定。
  var body;
  if (method === "GET" || method === "DELETE") {
    body = undefined;
  } else {
    var tpl = String(api.bodyTemplate == null ? "" : api.bodyTemplate);
    // 没模板就发空体：发一段猜的内容比什么都不发更糟
    body = rtrim(tpl) ? applyVars(tpl, editorText) : "";
  }
  return { url: url, method: method, headers: headers, body: body };
}
/** 请求摘要（一条 label，让用户发之前看清要打哪儿） */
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
 * 文字口令：在输入框里写一段 JSON，插件直接把它注册成接口配置。
 *
 * 【为什么是口令而不是设置页里的文本框】接口配置本质是「一堆规则」。
 * 规则这东西可能是别人写好发给你的、也可能是从旧设备搬来的，用户手上
 * 拿到的就是一段文本。让人开着设置页逐字抄进十个字段，是把存储格式当界面用。
 * 所以入口就在输入框：粘进去、点面板、成了。
 *
 * 【口令长什么样】
 *   #api {"name":"一言","endpoint":"https://...","pickPath":"hitokoto"}
 *   #api [{"name":"A","endpoint":"..."},{"name":"B","endpoint":"..."}]
 * 前缀 `#api` 是「我要建接口」的宣告。没有前缀就不动配置——
 * 输入框里的文本常常是正要发给别人的消息，不能看到花括号就当配置吃掉。
 */
var CMD_PREFIX = "#api";
var API_FIELDS = ["name", "endpoint", "method", "headers", "bodyTemplate",
                  "pickPath", "pretty", "commitTemplate"];
/**
 * 从输入框全文里认出证据口令。
 *
 * 返回 {kind:"none"} | {kind:"bad", reason} | {kind:"ok", items, append}
 *
 * append 由前缀后的 `+` 控制：
 *   #api {...}     覆盖（默认）
 *   #api + {...}   追加
 * 覆盖是默认的理由：口令最常用于「把这份配置装上」，不是「再加一条」。
 * 真要追加时明确写 `+`，比默认追加后惊讶地发现旧配置被清掉安全。
 */
function parseCmd(text) {
  var s = String(text == null ? "" : text);
  var at = s.indexOf(CMD_PREFIX);
  if (at < 0) return { kind: "none" };
  var rest = rtrim(s.slice(at + CMD_PREFIX.length));
  var append = false;
  if (rest.charAt(0) === "+") { append = true; rest = rtrim(rest.slice(1)); }
  if (!rest) return { kind: "bad", reason: "口令后面没有内容。写成： #api {\"name\":…,\"endpoint\":…}" };
  var obj = tryJsonLoose(rest);
  if (obj == null) {
    return { kind: "bad", reason: "口令后面不是合法的 JSON。检查引号、逗号，或换个空行重写。" };
  }
  // 两种形状：单条对象 / 对象数组 / {items:[...]}
  var arr;
  if (obj instanceof Array) arr = obj;
  else if (obj.items instanceof Array) arr = obj.items;
  else arr = [obj];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var row = arr[i];
    if (!row || typeof row !== "object") continue;
    var ep = rtrim(row.endpoint || row.url);
    if (!ep) continue;
    var item = {};
    for (var k = 0; k < API_FIELDS.length; k++) {
      var key = API_FIELDS[k];
      item[key] = row[key] == null ? "" : String(row[key]);
    }
    item.endpoint = ep;
    if (!rtrim(item.name)) item.name = "接口 " + (out.length + 1);
    if (!rtrim(item.method)) item.method = "GET";
    if (!rtrim(item.pretty)) item.pretty = "true";
    out.push(item);
  }
  if (!out.length) {
    return { kind: "bad", reason: "从句子里没读到带地址的接口。至少要有一个 endpoint（或 url）。" };
  }
  return { kind: "ok", items: out, append: append };
}
/**
 * 宽松解析：整段先试；不行就从第一个 { 或 [ 截到最后对应的括号。
 * 用户粘进来的常常是「配置如下：{…} 试试看」这种带前后语的话。
 */
function tryJsonLoose(s) {
  var direct = tryJson(s);
  if (direct != null) return direct;
  var cut = -1, close = "}";
  var iBrace = s.indexOf("{");
  var iBracket = s.indexOf("[");
  if (iBrace < 0 && iBracket < 0) return null;
  if (iBrace >= 0 && (iBracket < 0 || iBrace < iBracket)) { cut = iBrace; close = "}"; }
  else { cut = iBracket; close = "]"; }
  var end = s.lastIndexOf(close);
  if (end <= cut) return null;
  return tryJson(s.slice(cut, end + 1));
}
function tryJson(s) {
  try {
    var o = JSON.parse(s);
    return (o && typeof o === "object") ? o : null;
  } catch (e) { return null; }
}
/**
 * 把口令里的条目合进现有配置。
 *
 * 去重是「改名」不是「跳过」：口语令建配置常常就是要「两份几乎一样的，
 * 其中一份换个参数」。内容照收，只把名字改到不撞（重名 → 「xxx 2」）。
 */
/**
 * 接口的「身份指纹」：地址 + 方法 + 请求体 + 取值路径。
 *
 * 为什么不算名字：名字是给人看的标签，同一份配置在不同人手里叫法不同。
 * 为什么会算请求体而不算请求头：请求头里的 token/UA 常被换掉，
 * 换了 token 仍然是「同一个接口」；地址与方法一致、体一样，就是同一个调用。
 */
function apiFingerprint(a) {
  return [rtrim(a.endpoint).toLowerCase(), rtrim(a.method || "GET").toUpperCase(),
          rtrim(a.bodyTemplate), rtrim(a.pickPath)].join("\u0001");
}
/**
 * 把口令里的条目合进现有配置。
 *
 * 【两层去重，各管各的事】
 *   ① 内容判重：指纹（地址+方法+体+取值路径）已在配置里的，整条跳过。
 *      这是「重复粘一次口令」最常见的后果——不跳过的话，17 条配置粘两遍
 *      就变成 34 条，其中 17 条是同一样东西，列表直接变得没法看。
 *   ② 名字去重：指纹不同但名字撞了的，改名（重名 → 「xxx 2」）而不是丢掉。
 *      因为「两份几乎一样的、其中一份换个参数」是正常需求（同一个站点的
 *      两个分类、同一个翻译地址换目标语言），名字撞了不代表内容重复。
 *
 * 返回 {active, items, added, skipped}：added/skipped 让确认页能如实说
 * 「新增 N 条、跳过 M 条重复」，而不是把跳过的那几条也列出来让用户误以为都写进去了。
 */
function mergeApis(cfg, incoming, append) {
  var base = append ? cfg.list.concat([]) : [];
  var seen = {};
  var i;
  for (i = 0; i < base.length; i++) seen[apiFingerprint(base[i])] = true;

  var merged = base.concat([]);
  var added = 0;
  var skipped = 0;
  for (i = 0; i < incoming.length; i++) {
    var fp = apiFingerprint(incoming[i]);
    // 口令内部本身也可能有重复（拼了半天两段一样的），一并去掉
    if (seen[fp]) { skipped++; continue; }
    seen[fp] = true;
    merged.push(incoming[i]);
    added++;
  }

  var used = {};
  for (i = 0; i < merged.length; i++) {
    var want = rtrim(merged[i].name) || ("接口 " + (i + 1));
    var name = want;
    var n = 2;
    while (used[name]) { name = want + " " + n; n++; }
    used[name] = true;
    merged[i].name = name;
  }
  if (merged.length > 50) merged = merged.slice(0, 50);
  var active = append ? cfg.active : 0;
  if (!(active >= 0 && active < merged.length)) active = 0;
  return { active: active, items: merged, added: added, skipped: skipped };
}
/**
 * 口令确认页。
 *
 * 【为什么还要确认一次】口令是「一条指令」，不是「一次点击」。
 * 直接生效的话，输入框里那句 `#api {...}` 会连同后面的话一起被吃掉，
 * 而用户往往只是想先看看这串东西能建成什么。
 * 确认页把「要新建哪几条、叫什么名字、打哪个地址」先摆出来，
 * 点一下才写盘；写盘用的是最终名字，不会出现「预览一个名、写进去另一个名」。
 */
function cmdPanel(cfg, cmd) {
  if (cmd.kind === "bad") {
    return { type: "tabs", activeTab: "口令", tabs: [
      { label: "口令", body: { type: "grid", cols: 1, cells: [
        { text: "⚠ 口令没读懂：" + cmd.reason },
        { text: "写法：\n#api {\"name\":\"一言\",\"endpoint\":\"https://v1.hitokoto.cn/?encode=json\",\"pickPath\":\"hitokoto\"}\n\n多条就写成数组 [ {…}, {…} ]；追加到现有配置后面就在 #api 后加个 + 号。" },
        { text: "← 返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) }
      ] } }
    ] };
  }
  var merged = mergeApis(cfg, cmd.items, cmd.append);
  var payload = JSON.stringify({ active: String(merged.active), items: merged.items });
  var cells = [];

  // 全部重复：没什么可写的。这里不给「写入」按钮，
  // 因为点了也只会把一模一样的配置再写一遍——用户会以为又加了一层。
  if (merged.added === 0) {
    cells.push({ text: "口令里这 " + cmd.items.length + " 条，现有配置里都已经有了，不用重复添加。" });
    if (!cmd.append) {
      cells.push({ text: "覆盖式口令也一样：配置里已有的不会重复写进去。只想加新条目就再用 + 号发一次。" });
    }
    cells.push({ text: "← 返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) });
    return { type: "tabs", activeTab: "口令", tabs: [
      { label: "口令", body: { type: "grid", cols: 1, cells: cells } }
    ] };
  }

  var from = cmd.append ? cfg.list.length : 0;
  var head = (cmd.append ? "追加 " : "新建 ") + merged.added + " 条";
  if (merged.skipped > 0) head += "，跳过 " + merged.skipped + " 条重复的";
  head += "，写入后共 " + merged.items.length + " 条：";
  cells.push({ text: head });
  for (var i = from; i < merged.items.length; i++) {
    var a = merged.items[i];
    cells.push({ text: "· " + a.name + "\n" + a.method + " " + a.endpoint });
  }
  cells.push({
    text: "⤓ 写入 " + merged.items.length + " 条接口（点这一下就生效）",
    commit: SETTINGS_PREFIX + JSON.stringify({ set: [
      { key: "apis", value: payload }
    ] })
  });
  cells.push({ text: "← 不写，返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) });
  return { type: "tabs", activeTab: "口令", tabs: [
    { label: "口令", body: { type: "grid", cols: 1, cells: cells } }
  ] };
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

    // 口令优先：输入框里写了 #api 就当指令处理，哪怕一条配置都还没有。
    // 这个判断必须在「空配置提示」之前——空配置时它恰恰是最需要的那条路。
    var cmd = parseCmd(editorText);
    if (cmd.kind !== "none") return cmdPanel(cfg, cmd);

    // 空配置：给一屏说明，把「怎么开始」写清楚
    if (cfg.list.length === 0) {
      return {
        type: "tabs",
        tabs: [{ label: "接口", body: { type: "grid", cols: 1, cells: [
          { text: "还没有配置接口。" },
          { text: "两种建法：\n" +
                  "① 设置 → 插件 → API 控制台 → 接口列表 → 新建，逐项填；\n" +
                  "② 在输入框里写口令，再点这个面板：\n" +
                  "   #api {\"name\":\"一言\",\"endpoint\":\"https://v1.hitokoto.cn/?encode=json\",\"pickPath\":\"hitokoto\"}" +
                  "\n\n多条就写成 [ {…}, {…} ]；想追加到现有配置后面，在 #api 后加个 + 号。" }
        ] } }]
      };
    }
    // 已选定时接口：走发送/解析流程
    var idx = -1;
    if (act.index !== undefined && act.index !== null && act.index !== "") {
      idx = parseInt(act.index, 10);
    }
    if (!(idx >= 0 && idx < cfg.list.length)) idx = -1;
    // ── 还没点具体接口：「接口清单」页 ──────────────
    if (idx < 0) {
      var listCells = [];
      var head = "共 " + cfg.list.length + " 个接口";
      if (!rtrim(editorText)) head += "（输入框为空，请求将不带内容）";
      listCells.push({ text: head });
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
    var pickHint = rtrim(api.pickPath);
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
    //
    // 【为什么这里读 api.pickPath 而不是全局的那一份】
    // 每个接口返回的形状都不一样：一言是 {"hitokoto":"…"}，AI 接口是
    // {"choices":[{"message":{"content":"…"}}]}，图片接口干脆不是 JSON。
    // 全局只留一份取值路径时，配好一言的 hitokoto，再去用 AI 接口就取不到任何东西；
    // 改成 choices.0.message.content，一言那条又只剩一串「路径不存在」。
    // 用户只能每次用之前先去设置里改一遍——这不是配置，这是打地鼠。
    // 所以解析配置跟着接口条目走：一条接口记一套，互不相干。
    var pick = rtrim(api.pickPath);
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
    } else if (api.pretty === "true") {
      shown = prettyJson(raw);
    }
    if (!shown) shown = "(响应为空)";
    // 上屏内容与显示内容分开：显示可以截断 + 带提示语，上屏必须是干净的值。
    // commitTemplate 非空时用它加工——模板里除 {text} 之外还能引用响应 JSON 的
    // 任意字段路径，这样「引文 + 出处」这种多字段拼接才写得出：
    //   {text}——{from}（《{from_who|佚名}》）
    var commitText = shown;
    if (rtrim(api.commitTemplate)) {
      // root 必须单独解析一次：pickPath 走的是同一份响应，但它在 try 里是局部变量，
      // 且响应可能根本不是 JSON（此时 root 保持 null，模板里只剩 {text} 可用）。
      var rootForTpl = null;
      if (raw) {
        try { rootForTpl = JSON.parse(raw); } catch (eR) { rootForTpl = null; }
      }
      // {text} 的取值：填了 pickPath 就是取到的那个；没填就是整个显示内容
      commitText = fillCommit(api.commitTemplate, shown, rootForTpl);
    }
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
            {
              text: display,
              // 上屏 = commitTemplate 加工后的干净内容，不含「…（共 N 字符）」这类显示提示
              commit: commitText,
              span: 1
            },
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

