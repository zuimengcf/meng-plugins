/*
 * 本地词典 · JS 版
 *
 * 面板型插件（action=panel, ui=frame）。宿主打开面板时：
 *  1) 读取当前输入框全文作为查询词 query；
 *  2) 在宿主侧全量词库（现代词典 47 万条 + 古文 8.1 万篇，同一张 dict 表）做四级搜索，
 *     得到 results JSON 数组；
 *  3) 调用本脚本 renderPanel(query, ctx)，ctx.results = [{word, def}, ...]。
 *
 * 【古文条目的识别与标注】
 * 古文词库（dict_tang/songci/shijing/…）的 def 首行格式固定为「作者 〔书名〕〔出处〕」，
 * 与现代词典条目（首行直接是释义）结构不同——据此区分两类结果，不需要额外元数据：
 *   - 渲染时把首行拆成小字标注（作者 + 出处），一眼认出「这是首诗、出自谁」；
 *   - 上屏（commit）时【带作者、去掉书名出处】：引用贴出去要有署名，
 *     但〔全唐诗〕这类馆藏标签是给你在面板里识别用的，不该跟着进正文。
 * 匹配用防御式正则：格式不符（如未来新词库没按此约定写）就按普通词条渲染，绝不丢内容。
 *
 * 点按词条：commit 上屏「词条 + 作者 + 正文/释义」全文（REPLACE 通道完整替换输入框）。
 */
/**
 * 词典文件 → 面板上显示的分类名。
 *
 * 【为什么用 src 而不是猜 def 格式】早先靠「def 首行有〔〕括号」判定是不是古文，
 * 格式一改就全瞎；而 src 是宿主建库时落盘的文件名，是事实。宿主从 0.7.15 起
 * 在每条结果里回传 src，这里直接查表即可。
 *
 * 表里没有的文件名不用报错，走「其它」兜底——新增词库不必等插件更新。
 */
var SRC_LABEL = {
  "dict_cn.txt": "现代汉语",
  "dict_main.txt": "词典",
  "dict_en.txt": "英语",
  "dict_hot.txt": "热点百科",
  "dict_tang.txt": "全唐诗",
  "dict_songci.txt": "全宋词",
  "dict_shijing.txt": "诗经",
  "dict_chuci.txt": "楚辞",
  "dict_lunyu.txt": "论语",
  "dict_sishu.txt": "四书",
  "dict_mengxue.txt": "蒙学",
  "dict_others.txt": "古文",
  "dict_acg.txt": "二次元",
  "dict_ai.txt": "AI 术语",
  "dict_brand.txt": "品牌",
  "dict_game.txt": "游戏",
  "dict_net.txt": "网络用语",
  "dict_person.txt": "人物"
};
/** 古文类词库（面板上按「作者 · 出处」排版，而不是当释义） */
var CLASSIC_SRCS = (function () {
  var o = {};
  ["dict_tang.txt", "dict_songci.txt", "dict_shijing.txt", "dict_chuci.txt",
   "dict_lunyu.txt", "dict_sishu.txt", "dict_mengxue.txt", "dict_others.txt"]
    .forEach(function (k) { o[k] = 1; });
  return o;
})();
/** src → 面板标注用的分类名；未知文件名去掉前缀后缀当分类名 */
function srcLabel(src) {
  if (!src) return "";
  if (SRC_LABEL[src]) return SRC_LABEL[src];
  return src.replace(/^dict_/, "").replace(/[.]txt$/, "");
}

function renderPanel(query, ctx) {
  ctx = ctx || {};
  /* 【agent 适配】显式读 ctx.arg，不再靠 query 恰好等于参数。 */
  if (ctx.arg != null && String(ctx.arg) !== "") query = String(ctx.arg);
  /* 【分层】results 是宿主按查询词查好回填的词典命中，归 cache。 */
  var results = (ctx.cache && ctx.cache.results) || ctx.results || [];
  var q = (query || "").trim();

  // 无查询词
  if (!q) {
    return {
      type: "label",
      text: "请先在输入框输入要查询的词（中文/英文/诗文篇名均可），再打开本词典面板。",
      size: 15
    };
  }
  // 无结果
  if (!Array.isArray(results) || results.length === 0) {
    return {
      type: "label",
      text: "未找到与「" + q + "」相关的词条。",
      size: 15
    };
  }

  var REPLACE = "\uE000REPLACE\uE000";
  /* 写剪贴板通道（与宿主 PluginPanelWindow.CLIPBOARD_PREFIX 逐字符一致）。 */
  var CLIP = "\uE016CLIP\uE016";

  /**
   * 还原词库里的换行转义。
   *
   * 【为什么词库里存的是字面量 \n】宿主 dict 引擎是「一行一条」解析的
   * （readLine → 找 tab → 没有就丢），所以一条记录在物理上只能占一行。
   * 古文正文里的换行因此在词库里写成两个字符 `\` + `n`。
   * 渲染前必须还原成真换行，否则面板上会原样显示 `\n` 字样。
   */
  function unescapeNl(s) {
    if (s.indexOf("\\n") < 0) return s;
    return s.replace(/\\n/g, "\n");
  }
  // 古文 def 首行：「作者 〔书名〕〔出处〕」——作者（可空）与至少一个括号段。
  //
  // 【括号是 U+3014/U+3015「〔〕」，不是 U+3010/U+3011「【】」】
  // 这两个码位长得很像，但字符完全不同。词库生成侧写的是〔全唐诗〕，
  // 而这里早先按【】匹配 —— 一个字都认不出来，parseClassic 恒定返回 null，
  // 于是古文全部走「普通词条」分支：面板上只剩标题，没有作者、没有正文。
  // 正则因此按真实码位写，并额外容忍【】以兼容将来改用方头括号的词库。
  var CLASSIC_RE = /^([^\u3010\u3014]*?)\s*(?:[\u3010\u3014][^\u3010\u3014\u3011\u3015]*[\u3011\u3015]\s*)+$/;

  // 拆解古文 def：返回 {author, source, body}；非古文返回 null
  function parseClassic(def) {
    var nl = def.indexOf("\n");
    if (nl < 0) return null;
    var head = def.slice(0, nl).trim();
    var body = def.slice(nl + 1).trim();
    var m = CLASSIC_RE.exec(head);
    if (!m || !body) return null;
    var author = m[1].trim();
    // 出处（〔…〕串）整体留作面板标注；剥掉两种括号、压掉多余空白
    var source = head.slice(author.length).trim()
      .replace(/[\u3010\u3011\u3014\u3015]/g, "").replace(/\s+/g, " ");
    return { author: author, source: source, body: body };
  }

  /**
   * 上屏排版：古文条目。
   *
   * 【格式】标题与作者同行，空行后接正文：
   *     《静夜思》 李白
   *
   *     床前看月光，疑是地上霜。
   *     举头望山月，低头思故乡。
   *
   * 【为什么作者不另起一行】早先排成三行平铺
   *     《静夜思》
   *     李白
   *     床前看月光，疑是地上霜。…
   * 两行标题各占一行、都短，正文又长，重心散掉。落款与题名同行是书籍排印的
   * 常规做法（《xx》作者），一行读完，空行把题署与正文隔开，层次就清楚了。
   *
   * 【标题里的括号要去重】
   * 词条名可能带后缀：「水调歌头（苏轼）」「声声慢（李清照）」。
   * 若括号内容就是作者名，上屏成「《水调歌头（苏轼）》苏轼」会重复两遍，
   * 所以标题只留词牌，作者由行尾给。括号里是别的（「悯农（之一）」的序号、
   * 「声声慢（寻寻觅觅）」的首句提示）则保留——那是区分同名作品的关键。
   */
  function commitClassic(word, c) {
    var title = word;
    var parenAuth = "";
    var m = /^(.*?)（([^（）]*)）$/.exec(title);
    if (m) {
      var inner = m[2].trim();
      var au = (c.author || "").trim();
      if (au && (inner === au || inner.indexOf(au) >= 0 || au.indexOf(inner) >= 0)) {
        title = m[1].trim();
        parenAuth = inner;
      }
    }
    var author = (c.author || "").trim() || parenAuth;
    var head = "《" + title + "》";
    if (author) head += " " + author;
    // 【分行不再由这里补】正文的分句是词库生成侧的职责（build_poetry_dicts.py
    // 的 join_paras 逐句保留）。早先在这里按句号切开是「下游补救上游的错」——
    // 宋词本来一句一行、被生成脚本压平后又靠这里切，切出来的位置和原词牌
    // 的句式并不一致（长句会被横切）。数据修好后就该原样输出。
    return head + "\n\n" + (c.body || "").trim();
  }

  var cells = [];
  for (var i = 0; i < results.length; i++) {
    var r = results[i];
    var word = (r.word || "").trim();
    // 【先还原换行】词库为「一条一行」把换行存成了字面量 \n，
    // 不还原的话 parseClassic 连一行都切不出来（找不到真换行符），
    // 面板上还会把 \n 当成两个可见字符印出来。
    var def = unescapeNl((r.def || "").trim());
    var c = parseClassic(def);
    // 【分类标注】每条都带一个方括号标签，标出这条来自哪个词库。
    //
    // 搜「静夜思」同时命中现代词典释义和全唐诗全文时，两个格子长得几乎一样，
    // 没有标签根本分不清哪个是诗、哪个是一句带过的解释。
    // 标签取自宿主回传的 src（落盘文件名，是事实），不靠猜 def 格式。
    // src 缺失（旧版宿主）时退化成不标，不影响可用。
    var label = srcLabel(r.src || "");
    var badge = label ? "〔" + label + "〕" : "";
    if (c) {
      // 古文格子：词条 + 标注行（作者 · 出处 · 词库）+ 正文预览；点按上屏全文
      //
      // 【出处与分类标签重复时只留一个】c.source 来自 def 首行的〔〕里
      // （如「李白 〔全唐诗〕」取出的「全唐诗」），badge 来自 src 文件名
      // （dict_tang.txt → 全唐诗）——两者指向同一件事，早先并排印成
      // 「李白 · 全唐诗 · 全唐诗」。相同就只留 badge 那个（它更可靠：
      // src 是落盘事实，〔〕是词库作者手写的，可能写错或写成简称）。
      var tagParts = [];
      if (c.author) tagParts.push(c.author);
      if (c.source && c.source !== label) tagParts.push(c.source);
      if (label) tagParts.push(label);
      var tag = tagParts.join(" · ");
      cells.push({
        text: word + (badge ? " " + badge : "") + "\n" + (tag ? tag + "\n" : "") + firstLines(c.body),
        // 上屏：书名号标题 + 作者 + 空行 + 分行的正文；出处与分类标签不上屏
        commit: REPLACE + commitClassic(word, c)
      });
    } else {
      // 【上屏不带分类标签】badge 是面板上用来分辨来源的，属于界面装饰。
      // 早先 commit 用的是带 badge 的 text，上屏出来是
      //     「静夜思 〔现代汉语〕」换行释义
      // ——把 UI 标注塞进了正文。commit 只留词条与释义本身。
      cells.push({
        text: def ? word + (badge ? " " + badge : "") + "\n" + def : word + (badge ? " " + badge : ""),
        commit: REPLACE + (def ? word + "\n" + def : word)
      });
    }
  }

  /* 【集成复制入口】
   *
   * 查词典的下一步动作有两类：
   *   ① 把这段诗文/释义**写进**当前输入框（继续编辑）——上面每格 REPLACE 干的就是这事；
   *   ② 把它**拿走**：贴进笔记、发给别人、存进剪贴板待用。
   * 原来只有 ①。而诗词这类长文本恰恰最常走 ②：一首词几十行，
   * REPLACE 会把输入框整个冲掉，用户还要全选再复制一遍。
   * 所以末尾给一格「复制全部结果」，内容就是各条完整正文拼起来。
   */
  if (cells.length > 0) {
    var fulls = [];
    for (var ci = 0; ci < results.length; ci++) {
      var rr = results[ci];
      var w2 = (rr.word || "").trim();
      if (!w2) continue;
      var d2 = unescapeNl((rr.def || "").trim());
      var c2 = parseClassic(d2);
      fulls.push(c2 ? commitClassic(w2, c2) : (d2 ? w2 + "\n" + d2 : w2));
    }
    if (fulls.length) {
      var joined = fulls.join("\n\n");
      cells.push({
        text: "📋 复制全部 " + fulls.length + " 条（" + joined.length + " 字）",
        commit: CLIP + joined
      });
    }
  }
  return { type: "grid", cols: 1, cells: cells };
}

/* 正文预览：只取前两行，避免面板里一首长文占满整屏（点按仍上屏全文） */
function firstLines(body) {
  var lines = body.split("\n");
  var head = lines.slice(0, 2).join("\n");
  if (lines.length > 2) head += "……";
  return head;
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
  return '';
};
