/*
 * 链接工具 · JS 版（合并原「剪贴板净化」+「链接提取器」）
 *
 * 三段管线（manifest.settings 各自开关，可任意组合）：
 *   ① 解码  decodeIfEncoded    %E4%B8%AD → 中文            autoDecode  默认开
 *   ② 提取  extractTransform   只留链接，丢弃文字           extractOnly 默认关
 *   ③ 净化  cleanTransform     剥追踪参数 + 镜像域         autoClean   默认开
 *
 * 顺序固定不可调换：编码过的链接必须先还原成 http:// 才谈得上提取与净化。
 * 提取默认关：它会把文字一起丢掉，属于破坏性操作，得用户明确要。
 *
 * 数据驱动：
 *   ctx.rules.paramBlacklist / paramPatterns / domainRules / mirrorRules（来自 rules.json）
 *   ctx.config.customMirror  用户自定义镜像映射（覆盖/追加内置）
 *
 * 设置在 manifest.settings（宿主注入 ctx.config.settings，字符串）：
 *   autoDecode       "true"/"false" 还原 %XX 转码
 *   extractOnly      "true"/"false" 只保留链接
 *   autoClean        "true"/"false" 剥追踪参数
 *   preserveFragment "true"/"false" 保留 # 片段（净化段）
 *   mirrorMode       replace / off / append（净化段镜像）
 *   repair           "true"/"false" 防爬混淆修复（提取段）
 */

var URL_REGEX = /https?:\/\/[^\s"'<>()]+/g;

// 零宽与不可见字符
var ZW = "\u200B\u200C\u200D\uFEFF\u2060";

// 防爬混淆数学字母 → ASCII
var OBFUSCATE = {
  "𝑎": "a", "𝑏": "b", "𝑐": "c", "𝑑": "d", "𝑒": "e", "𝑓": "f",
  "𝑔": "g", "𝑕": "h", "𝑖": "i", "𝑗": "j", "𝑘": "k", "𝑙": "l",
  "𝑚": "m", "𝑛": "n", "𝑜": "o", "𝑝": "p", "𝑞": "q", "𝑟": "r",
  "𝑠": "s", "𝑡": "t", "𝑢": "u", "𝑣": "v", "𝑤": "w", "𝑥": "x",
  "𝑦": "y", "𝑧": "z"
};

// hostOf 改用宿主注入的 meng.net.hostOf（接口结构统一），本地副本已删。
// 【为什么留一行别名】宿主保证调用前已注入 meng 库；裸调 hostOf(...) 的三处
// 调用点不必逐个改成 meng.net.hostOf——别名让「删本地函数」这一步零风险。
var hostOf = meng.net.hostOf;

// 构建镜像映射：内置 mirrorRules + 用户自定义覆盖/追加
function buildMirrorMap(rules, customMirror) {
  var m = {};
  if (rules && rules.mirrorRules) {
    for (var k in rules.mirrorRules) {
      if (rules.mirrorRules.hasOwnProperty(k)) m[k] = rules.mirrorRules[k];
    }
  }
  if (customMirror) {
    for (var ck in customMirror) {
      if (customMirror.hasOwnProperty(ck)) m[ck] = customMirror[ck];
    }
  }
  return m;
}

// 在 map 中查 source 的镜像目标：先精确匹配完整 host，再匹配去 www 的基础域
function lookupMirror(map, host) {
  if (!host) return null;
  if (map[host]) return { target: map[host], matchedHost: host };
  var base = host.replace(/^www\./, '');
  if (base !== host && map[base]) return { target: map[base], matchedHost: base };
  return null;
}

// 用目标域替换 URL 中匹配到的源 host
function replaceHost(url, matchedHost, targetHost) {
  var idx = url.indexOf(matchedHost);
  if (idx < 0) return url;
  return url.substring(0, idx) + targetHost + url.substring(idx + matchedHost.length);
}

// ===== 模式一：净化（原 js-purifier）=====

// 净化单个 URL 的追踪参数；返回净化后的 URL（无变化则原样）
function cleanUrl(url, rules, keepFrag) {
  var q = url.indexOf('?');
  if (q < 0) return url;
  var base = url.substring(0, q);
  var query = url.substring(q + 1);
  var fragIdx = query.indexOf('#');
  var frag = fragIdx >= 0 ? query.substring(fragIdx) : "";
  var queryPart = fragIdx >= 0 ? query.substring(0, fragIdx) : query;
  var params = queryPart.split('&').filter(function (p) { return p.length > 0; });

  var bl = {};
  if (rules && rules.paramBlacklist) {
    for (var i = 0; i < rules.paramBlacklist.length; i++) bl[rules.paramBlacklist[i]] = true;
  }
  var patterns = (rules && rules.paramPatterns) ? rules.paramPatterns.slice() : [];
  var host = hostOf(url);
  var domRules = null;
  if (rules && rules.domainRules) {
    var hostBase = host ? host.replace(/^www\./, '') : null;
    if (hostBase && rules.domainRules[hostBase]) domRules = rules.domainRules[hostBase];
    else if (host && rules.domainRules[host]) domRules = rules.domainRules[host];
  }
  // 站点级规则与全局 paramPatterns 走同一套匹配（key.match(模式)）。
  //
  // 【为什么必须走正则而不是精确比对】domainRules 的数据来自 ClearURLs，
  // 里面大量是模式而非字面量：`p[fd]_rd_[a-z]*`、`srs?`、`[a-z]*ref[a-z]*`。
  // 旧实现把它们塞进 bl 精确表（bl[key]=true 后 key===名字 才算命中），
  // 于是 138 个站点的规则里凡是带 [ ] * ? 的一条都没生效——
  // 表面「规则已加载」，实际一个参数也没剥掉，且不会有任何报错。
  //
  // 现在统一 concat 到 patterns 里。代价是每次点按多跑几十条正则，
  // 但只在「有 query 的链接」上跑，量级是毫秒以下，不值得为它做缓存。
  if (domRules) {
    for (var d = 0; d < domRules.length; d++) patterns.push(domRules[d]);
  }

  function isTracker(key) {
    if (bl[key] === true) return true;
    for (var p = 0; p < patterns.length; p++) {
      // 单条规则写坏（未闭合括号等）不能让整个净化失败：
      // 上游数据是机器生成的，偶有语法错；这里吞掉那一条，
      // 其余规则照常生效，比整段链接放弃处理合理。
      try {
        if (key.match(patterns[p])) return true;
      } catch (e) { /* 跳过坏模式 */ }
    }
    return false;
  }

  var kept = [];
  for (var j = 0; j < params.length; j++) {
    var eq = params[j].indexOf('=');
    var key = params[j].substring(0, eq >= 0 ? eq : params[j].length);
    if (!isTracker(key)) kept.push(params[j]);
  }
  if (kept.length === params.length) return url;
  var qNew = kept.join('&');
  return base + (qNew.length > 0 ? '?' + qNew : '') + (keepFrag ? frag : "");
}

// 净化整段文本（含镜像 replace/append）
function cleanTransform(text, settings, rules, customMirror) {
  var keepFrag = (settings.preserveFragment !== "false");
  var mirrorMode = settings.mirrorMode || "off";
  var map = buildMirrorMap(rules, customMirror);
  var changed = false;
  var outArr = [];
  var lastIndex = 0;

  URL_REGEX.lastIndex = 0;
  var m;
  while ((m = URL_REGEX.exec(text)) !== null) {
    outArr.push(text.substring(lastIndex, m.index));
    var url = m[0];
    var cleaned = cleanUrl(url, rules, keepFrag);
    var applied = cleaned;
    if (mirrorMode === "replace") {
      var hit = lookupMirror(map, hostOf(cleaned));
      if (hit) applied = replaceHost(cleaned, hit.matchedHost, hit.target);
    } else if (mirrorMode === "append") {
      var hit2 = lookupMirror(map, hostOf(cleaned));
      if (hit2) applied = cleaned + "\n" + replaceHost(cleaned, hit2.matchedHost, hit2.target);
    }
    if (applied !== url) changed = true;
    outArr.push(applied);
    lastIndex = m.index + m[0].length;
    if (m[0].length === 0) URL_REGEX.lastIndex++;
  }
  outArr.push(text.substring(lastIndex));
  var out = outArr.join("");
  return changed ? out : text;
}

// ===== 模式二：提取（原 js-extractor）=====

// 剔除 URL 段里的非 ASCII 可见字符（汉字/emoji/零宽等干扰）
function stripHanFromUrl(url) {
  return url.replace(/[^\x20-\x7E]/g, "");
}

// 防爬修复整段文本
function repairObfuscated(text) {
  var t = text;
  for (var i = 0; i < ZW.length; i++) {
    t = t.split(ZW.charAt(i)).join("");
  }
  t = t.replace(/hxxps:\/\//gi, "https://").replace(/hxxp:\/\//gi, "http://");
  for (var k in OBFUSCATE) {
    if (OBFUSCATE.hasOwnProperty(k)) t = t.split(k).join(OBFUSCATE[k]);
  }
  return t;
}

// 尝试从文本提取所有链接
function extractFromText(text) {
  var matches = text.match(URL_REGEX);
  if (!matches || matches.length === 0) return null;
  var cleaned = matches.map(stripHanFromUrl);
  var joined = cleaned.join("\n");
  if (joined === text) return null; // 已是纯链接不动
  return joined;
}

function extractTransform(text, settings) {
  var repair = (settings.repair !== "false"); // 默认 true
  var direct = extractFromText(text);
  if (direct !== null) return direct;
  if (repair) {
    var repaired = repairObfuscated(text);
    if (repaired !== text) {
      var retry = extractFromText(repaired);
      if (retry !== null) return retry;
    }
  }
  return text; // 无链接可提取，原样返回（宿主判定 ==text 则 NotHandled）
}

// ===== 模式三：URL 解码（percent-encoding / 百分号转码）=====
//
// 【为什么要单独一个模式】上面两个模式的入口都要求文本里有 http：
// clean 在 transform 里遇到无 http 的文本直接 return text，extract 的
// URL_REGEX 也要求 https?://。而实际最常见的一类输入是**半截链接**：
// 只有一串 %E7%9F%A5... 或者域名及路径都被编码了，粘进来后既不是
// 合法 URL、也不好手写替换。这类文本目前两个模式都束手无策。

/** 判断一段文本里有多少 percent 转义（形如 %E4%B8%AD） */
function countPercentEscapes(text) {
  var m = text.match(/%[0-9A-Fa-f]{2}/g);
  return m ? m.length : 0;
}

/**
 * 安全解码：decodeURIComponent 遇到孤立的 % 或非法字节序列会抛 URIError，
 * 而用户粘进来的文本经常是「编码 + 未编码混排」「截断的半截编码」。
 * 这里逐段尝试，解不开的地方原样保留，绝不让整段失败。
 */
function safeDecode(text) {
  // 快速路径：没有 % 就没必要解
  if (text.indexOf('%') < 0) return text;
  try {
    return decodeURIComponent(text);
  } catch (e) {
    // 慢速路径：按 %XX 序列逐段解，失败的段保留原样
  }
  var out = [];
  var i = 0;
  var plain = "";  // 累积未编码的普通字符
  while (i < text.length) {
    if (text.charAt(i) === '%' && /^[0-9A-Fa-f]{2}$/.test(text.substr(i + 1, 2))) {
      // 找到一个转义序列，尝试把它和后续连续转义序列作为一整段解码
      var start = i;
      var seq = "";
      while (i < text.length && text.charAt(i) === '%' && /^[0-9A-Fa-f]{2}$/.test(text.substr(i + 1, 2))) {
        seq += text.substr(i, 3);
        i += 3;
      }
      if (plain) { out.push(plain); plain = ""; }
      try {
        out.push(decodeURIComponent(seq));
      } catch (e2) {
        // 这段整体不是合法 UTF-8。常见两种情形：
        //   ① 中间截断：%E4%B8%AD%E6%96 ── 后两个字节不完整
        //   ② GBK 编码：%D6%D0%CE%C4 ── decodeURIComponent 只认 UTF-8
        // 逐字节累积重试：能解开的前缀先吐出去，解不开的尾部原样保留。
        // 这样「一半中文一半乱码」的串也能拿到其中可读的部分，不会整段丢失。
        out.push(decodeBytewise(seq));
      }
    } else {
      plain += text.charAt(i);
      i++;
    }
  }
  if (plain) out.push(plain);
  return out.join("");
}

/**
 * 逐字节累积解码：一个连续的 %XX 串解不动时，从前往后一个个喂给
 * decodeURIComponent，能解多少解多少，解不动的那截原样留下。
 *
 * 例：%E4%B8%AD%E6%96 → 中%E6%96
 *     （%E4%B8%AD 凑成完整的 UTF-8 三字节，%E6%96 只有两字节）
 */
function decodeBytewise(seq) {
  var out = "";
  var buf = "";   // 当前累积、尚未解开的字节
  var trips = 0;  // buf 里有几个 %XX
  for (var k = 0; k < seq.length; k += 3) {
    buf += seq.substr(k, 3);
    trips++;
    try {
      out += decodeURIComponent(buf);
      buf = "";
      trips = 0;
    } catch (e) {
      // 还没凑成完整字符，继续等下一个字节；
      // 但若已积了 4 个字节还解不开，说明这几个字节本就是非法序列，
      // 立即把首字节吐出去，避免后面合法的字符被拖死。
      if (trips >= 4) {
        out += buf.substr(0, 3);
        buf = buf.substring(3);
        trips--;
      }
    }
  }
  return out + buf;
}

/**
 * 解码段：文本里凑够 3 个 %XX 才动手，否则原样返回（无破坏性）。
 *
 * 阈值为什么是 3：单个 % 太常见（「涨了 50%」「%」符号本身），
 * 两个也可能只是巧合；三个以上基本可以确定是编码串。
 *
 * 【链接内部为什么不无条件解】URL 里的 %XX 分两类，不能一概而论：
 *
 *   ① 字母类：%E4%B8%AD 是「中」，%20 是空格的 UTF-8 字节。
 *      这类解出来只是把同一个值换个写法，语义不变、服务器都认。
 *   ② 符号类：%26 是字面的 &、%3D 是字面的 =、%2F 是字面的 /。
 *      它们被转义的目的就是「别被当成分隔符」，解开就等于改结构：
 *        ?q=%26admin%3D1  →  ?q=&admin=1   （一个参数变成两个）
 *        /a%2Fb           →  /a/b          （路径多出一级）
 *        ?x=1%23sec       →  ?x=1#sec      （内容变成锚点）
 *        ?a=1%2526b       →  ?a=1%26b      （双重解码，可绕过校验）
 *      这四种都是把能用的链接改坏，甚至可能被利用。
 *
 * 所以链接内部只解 ①、保留 ②。这样维基百科那种
 * /wiki/%E4%B8%AD%E6%96%87 的中文路径能变可读，
 * 而带 %26 %3D 这类编码的链接一个字元也不会变。
 *
 * 例外：开启「只保留链接」时整条链接保持原样（原始编码兼容性最好，
 * 粘到别处不会因为直接出现汉字而被某些 App 拒收）。
 */
function decodeIfEncoded(text, keepUrlRaw) {
  if (countPercentEscapes(text) < 3) return text;
  var out = [];
  var last = 0;
  var m;
  URL_REGEX.lastIndex = 0;
  while ((m = URL_REGEX.exec(text)) !== null) {
    if (m.index > last) out.push(safeDecode(text.substring(last, m.index)));
    out.push(keepUrlRaw ? m[0] : decodeUrlSafe(m[0]));
    last = m.index + m[0].length;
    if (m[0].length === 0) URL_REGEX.lastIndex++;
  }
  if (last < text.length) out.push(safeDecode(text.substring(last)));
  return out.join("");
}

/** 只解链接里的「字母类」转义：解出来是非 ASCII（汉字/emoji）才替换 */
function decodeUrlSafe(url) {
  if (url.indexOf('%') < 0) return url;
  // 查询串与路径段分开处理，判据不同：
  //   - 路径段：保持原样（%2F 在路径里可能被服务端当作分隔符校验）
  //   - 查询串：额外做一次「RFC 允许字面量」的规范化（见 decodeQuerySafe）
  var q = url.indexOf('?');
  if (q >= 0) {
    return decodeRunsAsciiSafe(url.substring(0, q + 1)) +
      decodeQuerySafe(decodeRunsAsciiSafe(url.substring(q + 1)));
  }
  return decodeRunsAsciiSafe(url);
}

/** 逐段 %XX：解出来是非 ASCII（汉字/emoji）才替换，其余原样保留 */
function decodeRunsAsciiSafe(url) {
  if (url.indexOf('%') < 0) return url;
  var out = "";
  var i = 0;
  while (i < url.length) {
    if (url.charAt(i) !== '%' || !/^[0-9A-Fa-f]{2}$/.test(url.substr(i + 1, 2))) {
      out += url.charAt(i);
      i++;
      continue;
    }
    // 收集一段连续的 %XX，交给逐字节判定
    var j = i;
    var seq = "";
    while (j < url.length && url.charAt(j) === '%' && /^[0-9A-Fa-f]{2}$/.test(url.substr(j + 1, 2))) {
      seq += url.substr(j, 3);
      j += 3;
    }
    out += decodeAsciiSafeRun(seq);
    i = j;
  }
  return out;
}

/** 一段连续 %XX 里，只把解出来是非 ASCII 的字节组换成真字符，其余原样保留 */
function decodeAsciiSafeRun(seq) {
  var out = "";
  var buf = "";
  var trips = 0;
  for (var k = 0; k < seq.length; k += 3) {
    buf += seq.substr(k, 3);
    trips++;
    var ch = null;
    try { ch = decodeURIComponent(buf); } catch (e) { ch = null; }
    if (ch !== null) {
      out += (ch.charCodeAt(0) >= 0x80) ? ch : buf;
      buf = "";
      trips = 0;
    } else if (trips >= 4) {
      // 四个字节还凑不成合法字符，说明是非法序列，吐出头一个继续
      out += buf.substr(0, 3);
      buf = buf.substring(3);
      trips--;
    }
  }
  return out + buf;
}

/**
 * query 段里可以安全还原成字面量的 ASCII 字符。
 *
 * 判据有两条，必须**同时**满足：
 *
 *   ① 还原后不改变「服务端看到的参数结构」
 *   ② 还原后不改变「本插件自己认得出的链接边界」
 *
 * 只按 ① 划定会踩坑：`(` `)` `'` 三个字符在绝大多数解析器里都是无害的，
 * 但 URL_REGEX 是 /https?:\/\/[^\s"'<>()]+/  —— 它把 `" ' < > ( )` 当作
 * 链接的终止符。一旦把 %28/%29/%27 解成字面，下一段（净化/提取）用这个正则
 * 重新扫文本时，链接就会在括号处被截断：`?u=…a(b)c&utm_source=wx` 里
 * 后半截 utm_source 落到了匹配范围之外，于是「该剥的参数没剥掉」。
 * 所以白名单必须与 URL_REGEX 的排除集取交集，这是本文件内部的自洽约束。
 *
 *   可还原（谁也不受影响）：
 *     : @          pchar 普通字符，还原即标准化 —— 这条链接靠的就是它
 *     /            query 里也是普通字符（路径分隔符只在 ? 之前有意义）
 *     ?            RFC 3986 允许出现在 query 内；实测解开与不解，服务端
 *                  解出的参数值完全一致（浏览器只认第一个 ?，后续的都算值）
 *     ! $ *        无害 sub-delims
 *     - . _ ~      unreserved，本不该被编码
 *
 *   不可还原：
 *     & =          参数分隔（一解就多出一个参数）
 *     #            锚点起点（浏览器从此处切断，后面内容不再发给服务器）
 *     %            双重编码入口（%2526 → %26 → &，逐层解会绕过服务端校验）
 *     +            form 编码里代表空格；%2B 是字面加号，解成 + 被读成空格
 *     ; ,          历史上被当过参数分隔符（matrix param），解读因服务端而异
 *     " ' < > ( )  本插件 URL_REGEX 的链接终止符，解开会截断链接（见上）
 *     空格及控制字符  字面放不进 URL；浏览器/curl 直接报非法
 */
var QUERY_DECODABLE = ":/@?!$*-._~";

/**
 * 只规范化 query 段里的「结构性无害」转义：%3A→:、%2F→/、%40→@。
 *
 * 【本函数存在的理由】原实现只有一条规则「ASCII 一律不解」，本意是防 `%26`/`%3D`
 * 这类分隔符被解开，但把 `%3A` `%2F` 也一起禁止了。结果是像
 *   …/proxy/image?url=https%3A%2F%2Fi.pximg.net%2F…
 * 这种「整个内层链接被转义进参数」的地址，一个字符都不还原，看起来像没生效。
 * 实测解与不解取回的字节完全一致（md5 相同），说明还原 `:` `/` 纯属规范化。
 * 这里按上表的白名单放行，`&`/`=`/`#`/`%`/`+` 仍然一个都不动。
 */
function decodeQuerySafe(query) {
  if (query.indexOf('%') < 0) return query;
  var out = "";
  var i = 0;
  while (i < query.length) {
    if (query.charAt(i) !== '%' || !/^[0-9A-Fa-f]{2}$/.test(query.substr(i + 1, 2))) {
      out += query.charAt(i);
      i++;
      continue;
    }
    var code = parseInt(query.substr(i + 1, 2), 16);
    var ch = String.fromCharCode(code);
    // 只处理 ASCII 且在白名单内的：非 ASCII 已由 decodeRunsAsciiSafe 处理过
    if (code < 0x80 && QUERY_DECODABLE.indexOf(ch) >= 0) {
      out += ch;
    } else {
      out += query.substr(i, 3);
    }
    i += 3;
  }
  return out;
}

// ===== 入口：三段管线 =====
//
// 【为什么不再有「工作模式」】
// 早期版本把净化/提取/解码做成三选一的下拉框，用户粘进来一段东西，
// 得先自己判断该切哪个模式。这是把实现上的分支暴露成了用户负担：
// 三件事本身并不冲突，只是先后顺序问题。
// 现在固定成一条管线，每段单独开关：
//   ① 解码  %E4%B8%AD → 中文     （无破坏性，默认开）
//   ② 提取  只留链接，丢弃文字   （会丢文字，默认关）
//   ③ 净化  剥追踪参数 + 镜像域  （无破坏性，默认开）
//
// 顺序不能换：编码过的链接必须先还原成 http:// 才谈得上提取和净化。
function transform(text, ctx) {
  if (typeof text !== "string" || text.length === 0) return text;
  ctx = ctx || {};
  var cfg = ctx.config || {};
  var settings = cfg.settings || {};
  var rules = (typeof __RULES__ !== "undefined") ? __RULES__ : null;
  var cur = text;

  // 兼容 1.3.x 的 mode 设置：老用户若选过 extract，继续按提取处理。
  // 只在 extractOnly 未写入时推断，避免宿主写默认值后误覆盖用户意图。
  if (settings.extractOnly === undefined && settings.mode === "extract") {
    settings.extractOnly = "true";
  }

  // ① 解码。开了「只保留链接」就把链接内部的编码原样留着：
  // 提取结果通常要粘到别处，原始编码的兼容性最好。
  if (settings.autoDecode !== "false") {
    cur = decodeIfEncoded(cur, settings.extractOnly === "true");
  }
  // ② 提取（repair 防爬修复在 extractTransform 内部生效）
  if (settings.extractOnly === "true") {
    cur = extractTransform(cur, settings);
  }
  // ③ 净化 + 镜像
  if (settings.autoClean !== "false") {
    cur = cleanTransform(cur, settings, rules, (ctx.config && ctx.config.customMirror));
  }

  return cur;
}

// ===== 统一入口（插件接口 v5）=====
//
// 宿主不再按函数名调用插件，也不再退回旧名。它只调这一个入口，用 payload.action
// 说明本次是哪种调用。缺了这个赋值，宿主在装载期就拒用本插件。
//
// 上面的 transform 保留原样，它是实现细节，不再是对外接口。
meng.invoke = function (payload) {
  var p = payload || {};
  var ctx = p.ctx || {};
  var t = (p.text === null || p.text === undefined) ? '' : String(p.text);
  if (p.action === 'transform') return transform(t, ctx);
  return '';
};
