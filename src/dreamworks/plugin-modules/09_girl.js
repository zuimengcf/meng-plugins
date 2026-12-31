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
