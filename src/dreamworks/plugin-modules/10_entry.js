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
