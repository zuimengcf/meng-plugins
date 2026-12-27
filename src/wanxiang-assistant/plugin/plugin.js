/**
 * 万象助手（v3）：纯 UI 劫持 —— 零计算、零数据。
 *
 * 【原理】点按钮 = 把一个万象触发码（如 "/day"）经宿主 KEY 通道逐字符注入
 *       fcitx5 编码流（与真实键盘按键同构），Rime 的 shijian.lua 等 Lua
 *       模块自己现算并列出候选，用户按空格上屏。
 *       插件不参与任何日期/农历/节气计算，万象更新后按钮永久有效。
 *
 * 【v3 相对 v2 的改动】
 *  1. 注入后自动回键盘：宿主 PluginPanelWindow 的 KEY 分支现在会在注入完成后
 *     切回 KeyboardWindow，候选栏立刻可见（v2 必须手动退回键盘才能选词）。
 *     该行为由宿主设置「插件面板点按后返回键盘」控制，默认开。
 *  2. 新增「设置」页：引导符、注入后返回、是否显示注入码、列数，面板内直接切换。
 *  3. 触发码补全，并在按钮上标注实际注入的码，避免「点了不知道发了什么」。
 *
 * 【v1.5 相对 v1.4 的改动】触发码全量对照万象官方文档 docs/doc/ 校对：
 *  1. 修正错标：删除「生肖 /sx」与「时区 /tz」（/sx 实为数学符号、/tz 实为货币符号，
 *     都是 wanxiang_symbols.yaml 符号表项而非 Lua 命令；时区查询一直是 /utc）。
 *  2. rc 系列固定走斜杠：rc 无数字码，按「无数字码走斜杠」约定统一为 /rc…。
 *  3. 新增按钮：数学符号 /sx（标签对齐真实含义）、星座 /xz（历法挪到工具）、
 *     UUID /uuid、随机密码 /mima、输入统计 /tj、N 日期模式（前置码 N）。
 *  4. 删除切换输入法按钮（全拼/小鹤/自然码/微软双拼）：不经 Lua 热切方案。
 *
 * 【设置项写入】走宿主通用 SETTINGS 通道（\uE003SETTING\uE003 + JSON），
 * 落盘到与「插件设置页」同一份存储，写完宿主自动重渲染首屏。
 */
function renderPanel(query, ctx) {
  ctx = ctx || {};
  /* 【ctx 读法已分层】本插件读三类字段，各归其位：
   *   settings → config（用户在设置页勾的开关，跨调用不变）
   *   action   → input（本次点按带回来的分页参数 page/aid/cat/q/src…，每点一次都换）
   *   actions  → cache（引擎状态条的 action 全量表，宿主按需填）
   *   results  → cache（点类目后宿主查词典回填的命中列表）
   * 全部先读分层路径、再回退顶层旧名：顶层是过渡期别名，旧宿主上仍然只有它。 */
  var s = (ctx.config && ctx.config.settings) || ctx.settings || {};

  // 按键注入通道前缀（必须与宿主 PluginPanelWindow.KEY_PREFIX 逐字符一致）
  var K = "\uE004KEYS\uE004";
  // 通用写设置通道前缀（必须与宿主 SETTINGS_PREFIX 逐字符一致）
  var S = "\uE003SETTING\uE003";
  // 引擎 action 激活通道（必须与宿主 PluginPanelWindow.ACT_PREFIX 逐字符一致）
  var A = "\uE00AACT\uE00A";
  // ACTION 二级页通道（与宿主 ACTION_PREFIX 一致）
  var P = "\uE002ACTION\uE002";
  // 原样上屏通道（必须与宿主 RAW_PREFIX 逐字符一致）。
  //
  // 【为什么需要它】K 通道把内容当物理按键注入编码流，让 Rime 自己算候选——
  // 那是给「触发码」用的（/rq、/hxh 要进引擎才能出东西）。而数据条目
  // （粤B 广东深圳）是**成品文本**，进编码流只会被当成拼音拆解：
  // 汉字无键码直接落字，字母有键码就成了编码，于是「冀A」把 A 送进候选，
  // 上屏变成一串粘在一起的乱码。RAW 原样提交、不求值、不过引擎。
  var RAW = "\uE00CRAW\uE00C";

  // 开关显示名：只是标签，不参与逻辑。未知 option 原样显示，
  // 保证万象以后新增的开关也能出现（不会因为没翻译就被藏起来）。
  // 【必须声明在使用之前】开关页分支在文件靠前的 return 路径里就会用到它，
  // 放到末尾会因为 var 提升拿到 undefined。
  var NAMES = {
    comment_off: "注释", tone_hint: "注释", toneless_hint: "注释",
    raw_input: "编码", tone_display: "编码", full_pinyin: "编码",
    s2s: "简繁", s2t: "简繁", s2hk: "简繁", s2tw: "简繁",
    super_tips: "提示", abbrev: "简码",
    charset_filter: "字集", char_priority: "排序",
    ascii_punct: "标点", full_shape: "全角",
    emoji: "表情", english: "英文", english_chinese: "英译中",
    context_reorder: "上下文"
  };

  // ===== 二级页：由 action 参数决定当前停在哪个子页 =====
  // page 缺省 = 首屏（tabs）；"switch" = 开关列表；"sub" = 某个多态开关的档位页
  var act = (ctx.input && ctx.input.action) || ctx.action || {};
  var page = act.page || "";

  // ============ 子页：多态开关的档位（注释/编码/简繁） ============
  // 数据来自 ctx.actions，按 id 找回那个 action（id 在 fcitx 内唯一且稳定）
  if (page === "sub") {
    var all = (ctx.cache && ctx.cache.actions) || ctx.actions || [];
    var target = null;
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === act.aid) { target = all[i]; break; }
    }
    var cells = [];
    // 返回键放最上面。
    // 【为什么不再放底部】二级页（档位、数据条目）动辄几十条，要往下翻；
    // 返回压在最后一个，退出前必须一路滑到底，等于每次退出都要先滚一遍。
    cells.push(cell("← 返回开关", P + JSON.stringify({ page: "switch" })));
    if (target && target.menu) {
      for (var j = 0; j < target.menu.length; j++) {
        var m = target.menu[j];
        cells.push({
          text: (m.isChecked ? "✓ " : "　") + (m.shortText || ("档 " + (j + 1))),
          commit: A + JSON.stringify({ id: m.id })
        });
      }
    }
    return {
      type: "tabs",
      tabs: [{ label: target ? (target.shortText || "选择") : "选择", body: { type: "grid", cols: 1, cells: cells } }]
    };
  }

  // ============ 子页：开关列表 ============
  if (page === "switch") {
    var list = ((ctx.cache && ctx.cache.actions) || ctx.actions || []).filter(isSchemaSwitch);
    if (!list.length) {
      // 没有 fcitx action（引擎未起 / 当前不是万象方案）：
      // 不编假数据，只留一个返回入口。空态是真实信息，说明当前方案没有可切开关。
      return {
        type: "tabs",
        tabs: [{
          label: "开关", body: {
            type: "grid", cols: 1, cells: [
              { text: "← 返回", commit: P + JSON.stringify({ page: "" }) },
              { text: "当前方案没有可切换的开关", commit: "" }
            ]
          }
        }]
      };
    }
    var swCells = [];
    // 返回键放最上面，理由同档位页：开关多的时候不必滚到底才能退出
    swCells.push(cell("← 返回", P + JSON.stringify({ page: "" }), 2));
    for (var k = 0; k < list.length; k++) {
      swCells.push(switchCell(list[k]));
    }
    return {
      type: "tabs",
      tabs: [{ label: "开关", body: { type: "grid", cols: 2, cells: swCells } }]
    };
  }

  // ============ 子页：数据类目（车牌 / 化学 / 化学式 / 人物） ============
  // 数据全部来自万象，插件不带任何快照：
  //   宿主开面板前按 manifest.rimeLua 把 lua/data/tips_show.txt 转成 dict_*.txt
  //   → 点类目时让宿主去查词典 → 结果塞进 ctx.results → 这里画成按钮
  //
  // 四类的「点了做什么」根本不同，不能统一处理：
  //   车牌   词=号段码（粤S）  def=地名            点 → 上屏词本身
  //   人物   词=名（平原君）    def=别名            点 → 上屏词本身
  //   化学   词=元素名（氢）    def=万象触发码（/hxh） 点 → 注入 def 里的码
  //   化学式 词=化学式（AgCl）  def=中文名          点 → 上屏词本身
  //
  // 【上屏方式为什么必须分】这四类里只有「化学」的 def 是触发码；
  // 其余三类的 def 是释义（地名/别名/中文名），把它当码注入会打出乱码。
  // 所以按 act.mode（word / code）决定点条目时发什么，而不是一律 K + word。
  //
  // 【为什么每条指令都要带 src】四类数据全部汇进宿主同一张 dict 表。
  // 查询若不限定来源，子串匹配和释义反查会把别类数据一起捞出来——
  // 用户点「车牌」翻到一半却看见「氢」。src 是词典文件名（dict_car.txt 等），
  // 是宿主落盘的产物名，属于文件事实，不含任何业务语义。
  if (page === "data") {
    var cat = act.cat || "";
    var q = act.q || "";
    var src = act.src || "";
    var title = act.title || "数据";
    var mode = act.mode || "word";
    var rows = (ctx.cache && ctx.cache.results) || ctx.results || [];
    var dCells = [];

    // 分组首屏：act.q 等于哨兵词时列出分组。
    // 【为什么首屏也要发 q】宿主只在查询词非空时才查词典；
    // q 为空它直接返回空数组，分组永远显示不出来。
    // 【为什么有些类目没有这一屏】化学元素 119 条、元素名首字两两不同，
    // 按首字分组每组只有 1 条，两级页反而多一次点击——这类走 all:true 列全。
    if (cat && q === cat) {
      // 返回键放最上面，理由同开关页：分组多的时候不必滚到底才能退出
      dCells.push({ text: "← 返回", commit: P + JSON.stringify({ page: "" }), span: 4 });
      dCells.push({ text: "— " + title + " —", commit: "", span: 4 });
      if (!rows.length) {
        dCells.push({
          text: "没有取到数据。宿主会在每次开面板前把万象的 lua/data/tips_show.txt "
            + "同步成词典；刚装好或刚更新万象时，关掉面板重开一次即可。"
            + "仍为空说明当前方案不是万象。",
          commit: "", span: 4
        });
      }
      for (var di = 0; di < rows.length; di++) {
        var dg = rows[di];
        var gw = dg.word == null ? "" : String(dg.word);
        var gname = dg.def == null ? "" : String(dg.def);
        // 分组字：必须从哨兵词里剥出来，不能拿 def 当查询词。
        //
        // 【为什么不能用 def】def 是**给人看的标签**，宿主现在写成
        // 「京 · 京A」这种带示例的形式（只有组字一个字符没人看得懂是哪一类）。
        // 而点这一格的目的是「查这一组」，查询词必须是那个单个组字——
        // 拿 "京 · 京A" 去前缀匹配，一条都命中不了，二级页直接空。
        // 所以显示用 def、查询用剥出来的组字，两者分开。
        var gchar = (gw.indexOf(cat) === 0) ? gw.substring(cat.length) : "";
        if (!gchar) continue;
        // def 缺失（旧版产物）时退回组字本身，至少还能点
        if (!gname) gname = gchar;
        dCells.push({
          text: gname,
          commit: P + JSON.stringify({
            page: "data", cat: cat, q: gchar, title: title, src: src, mode: mode
          }),
          span: 1
        });
      }
      return {
        type: "tabs",
        tabs: [{ label: title, body: { type: "grid", cols: 4, cells: dCells } }]
      };
    }

    // 条目页：一行一条，点一下按 mode 处理
    // 标题带条数：化学 119 条、化学式 249 条都是一次列全，用户需要知道
    // 「就这么些」还是「还在往下翻」。宿主有 panelMax 截断上限（本插件声明 300），
    // 条数写着 300 却没找到目标，就是被截断了——一眼能看出来，不必猜。
    //
    // 返回键在最上面：条目页最长（化学式 249 条），压在底部等于
    // 每次退出都要先滚过两百多行。有分组的回到分组首屏，无分组的直接回根。
    var backAct = { page: "" };
    if (cat) backAct = { page: "data", cat: cat, q: cat, title: title, src: src, mode: mode };
    dCells.push({
      text: cat ? "← 返回分组" : "← 返回",
      commit: P + JSON.stringify(backAct),
      span: 4
    });
    dCells.push({
      text: "— " + title + (q ? " · " + q : "") + (rows.length ? " · " + rows.length + " 条" : "") + " —",
      commit: "", span: 4
    });
    var shown = 0;
    for (var ri = 0; ri < rows.length; ri++) {
      var it = rows[ri];
      var w = it.word == null ? "" : String(it.word);
      var d = it.def == null ? "" : String(it.def);
      // 索引行会混进来（子串匹配把 __cat_粤 也命中），它们是索引不是词条
      if (w.indexOf("__cat") === 0) continue;
      if (!w) continue;
      // 显示与提交分开：
      //   显示 = 词　释义（两段都看得见，用户能对上自己在找什么）
      //   提交 = mode=code 且 def 是 / 开头的触发码 → 注入那个码
      //          否则 → 注入词本身
      //
      // 【为什么普通词条要连释义一起上屏】这一格在面板上写的是「沪A　上海市」，
      // 用户点它期待的就是这两段一起进输入框——他看到的是一整条内容。
      // 旧实现只提交 word，于是面板显示「沪A　上海市」、输入框里只有「沪A」，
      // 当场就把「所见即所得」破坏了：用户会以为释义丢了，再点一次、再删一遍。
      // 释义是这条数据的有效内容（城市名 / 人物别名 / 化学式中文名），
      // 不是给面板看的注释——所以在面板里怎么呈现，就怎么上屏。
      //
      // 触发码那一支不能带释义：那一列 def 是「/hxh」这种要送进引擎的码，
      // 拼上释义会变成 "/hxh　氢" 打进编码流，Rime 一个候选都出不来。
      //
      // 【普通词条必须走 RAW，不能走 K】这是上屏通道选错导致的乱码。
      // K 是「逐字符当物理按键注入编码流」：汉字没有键码，会直接落字，
      // 看起来没问题——**但字母有键码**。于是「冀A」被当成拼音编码喂进 Rime，
      // A 自己成了候选触发，用户看到的就是「沪　上海崇明区R冀　河北石家庄AA」
      // 这种把相邻两条数据都粘进来的乱码。
      // 数据条目是**成品文本**，本来就不该让引擎再算一遍；只有触发码
      // （化学元素的 /hxh）需要经过引擎，那一支才用 K。RAW 通道原样上屏，
      // 不求值、不进编码流，正是成品文本该走的路径。
      var isCode = (mode === "code") && d.charAt(0) === "/";
      var commitText = isCode ? d : (d ? w + "　" + d : w);
      dCells.push({
        text: w + (d ? "　" + d : ""),
        commit: (isCode ? K : RAW) + commitText,
        span: 2
      });
      shown++;
    }
    if (!shown) dCells.push({ text: "没有查到条目", commit: "", span: 4 });
    return {
      type: "tabs",
      tabs: [{ label: title, body: { type: "grid", cols: 4, cells: dCells } }]
    };
  }

  /**
   * 这条 action 是不是「万象 schema 注册的开关」。
   *
   * 【为什么要筛】ctx.actions 是引擎状态条的全量 action，不只是 switches：
   * 里面还混着 fcitx-rime-im（方案菜单）、fcitx-rime-deploy（部署）、
   * fcitx-rime-sync（同步）、fcitx-rime-separator。这些不是开关，
   * 摆进「方案开关」页会被画成「部署 开/关」，点了还会触发一次部署。
   *
   * 【怎么认】schema 开关的注册名固定是 fcitx-rime-<schema>-<option>
   * （多态开关的父项是 fcitx-rime-<schema>-select-<option>）。
   * 引擎级条目的名字是 fcitx-rime-<单词>，剥掉前缀后没有第二段。
   * 所以「剥掉 fcitx-rime- 之后还含 -」就是 schema 开关。
   *
   * 【与 manifest.statusAreaHide 必须同源】这里留下哪些，
   * 「更多」面板就隐藏哪些（那边用同一条规则的通配 fcitx-rime-*-*）。
   * 两处不一致 → 要么重复出现，要么两边都找不到。
   */
  function isSchemaSwitch(a) {
    var n = (a && a.name) || "";
    if (n.indexOf("fcitx-rime-") !== 0) return false;
    return n.substring("fcitx-rime-".length).indexOf("-") > 0;
  }

  /**
   * 单个开关按钮：
   *  两态（表情/提示/简码/字集/排序/标点/全角）→ 直接激活 id，fcitx 自己翻转；
   *  多态（注释三态/编码三态/繁简四态）→ 进二级页选档，因为要点具体的档位。
   * 名称与当前态都从 shortText 里取，不硬编码——万象改名/加档，按钮跟着变。
   */
  function switchCell(a) {
    var opt = optionName(a.name);
    var label = NAMES[opt] || opt;
    // shortText 形如「注释关 → 有声调」/「表情关 → 表情开」，箭头左边是当前态
    var cur = currentOf(a);
    if (a.menu && a.menu.length) {
      return cell(label + "\n" + cur, P + JSON.stringify({ page: "sub", aid: a.id }));
    }
    return cell(label + "\n" + cur, A + JSON.stringify({ id: a.id }));
  }

  /** 注册名 fcitx-rime-<schema>-<option> → option 部分 */
  function optionName(name) {
    var n = name || "";
    var i = n.lastIndexOf("-");
    return i > 0 ? n.substring(i + 1) : n;
  }

  /**
   * 当前档位文案。三个来源，优先顺序有讲究：
   *
   *  1. 多态开关的菜单项（注释三态/编码/繁简）：子项是 SimpleAction，
   *     真的带 checkable 语义，isChecked 可信 —— 直接取被勾中的那一项。
   *  2. 两态开关：读 shortText 箭头左侧。
   *     【为什么这是唯一可靠来源】万象的 switches 由 rimeaction.cpp 注册成
   *     ToggleAction / SelectAction，两者都只覆写了 shortText/icon/snapshotOption，
   *     **没有覆写 isCheckable()**，于是 ActionEntity 里 isCheckable / isChecked
   *     恒为 false（fcitx::Action 基类默认值）。拿 isChecked 判断两态开关，
   *     结果永远是「关」——不管它其实是开还是关。
   *     ToggleAction::shortText 返回「开词 → 关词」或「关词 → 开词」，
   *     箭头左边是当前态；SelectAction::shortText 直接返回当前选中的档位文字。
   *  3. 都取不到（shortText 为空）→ 返回「—」而不是「关」。
   *     shortText 为空只发生在 optionValue() 拿不到会话快照时（引擎刚起/正在部署）。
   *     这种情况把状态谎报成「关」，用户会以为开关被重置了，然后点一下"开"，
   *     实际是把一个本来就开着的开关关掉。显示「—」比猜错的代价小得多。
   */
  function currentOf(a) {
    if (a.menu && a.menu.length) {
      for (var i = 0; i < a.menu.length; i++) {
        if (a.menu[i].isChecked) return a.menu[i].shortText;
      }
    }
    var s2 = (a.shortText || "").trim();
    var arrow = s2.indexOf(" → ");
    if (arrow > 0) return s2.substring(0, arrow);
    // 无箭头但非空：SelectAction 的形态就是「当前档位」一个词
    if (s2.length > 0) return s2;
    return "—";
  }

  var prefix = s.prefix || "/";
  var slash = (prefix === "/");
  var returnAfter = s.returnAfter !== "false";   // 默认 true
  var showCode = s.showCode !== "false";         // 默认 true：按钮上显示注入码
  var cols = parseInt(s.cols || "3", 10);
  if (!isFinite(cols) || cols < 2 || cols > 4) cols = 3;

  // ─── 写设置的小工具 ───
  function setOne(key, value) {
    return S + JSON.stringify({ set: [{ key: key, value: String(value) }] });
  }

  // ─── 触发器构造 ───
  // slash 模式：注入 "/code"
  // o 模式：shijian.lua 的 command 分支支持数字码（77=rq 75=sj …），
  //         但只有部分命令有数字码；没有数字码的退回斜杠（"/" 永远有效）。
  function g(label, cmd, num) {
    var code;
    if (slash) {
      code = "/" + cmd;
    } else if (num) {
      code = "o" + num;
    } else {
      code = "/" + cmd;  // 无数字码：退回斜杠，保证可用
    }
    return mk(label, code);
  }
  // 直通码（不是 shijian 命令，走各自 Lua 模块前缀，与 prefix 无关）
  function raw(label, code) {
    return mk(label, code);
  }
  function mk(label, code) {
    // 按钮上第二行写出实际注入的码：排查「点了没反应」时能一眼看出发了什么
    var text = showCode ? (label + "\n" + code) : label;
    return { text: text, commit: K + code };
  }
  // span：占几列（默认 1）。说明文字用 span=cols 独占一整行，不在窄格里折成短行。
  function cell(text, commit, span) {
    var o = { text: text, commit: commit };
    if (span && span > 1) o.span = span;
    return o;
  }

  // ===== Tab 1：常用 =====
  var daily = [
    g("小助手", "day", "329"),
    g("日期", "rq", "77"),
    g("时间", "sj", "75"),
    g("日期时间", "dt", "38"),
    g("时间戳", "tt", "88"),
    g("星期", "xq", "97"),
    g("周数", "ww", "99"),
    raw("倒数日", "/rc"),
    raw("前7天", "/rc7-"),
    raw("后7天", "/rc7+"),
    raw("前30天", "/rc30-"),
    raw("后30天", "/rc30+"),
    raw("N日期", "N")
  ];

  // ===== Tab 2：历法 =====
  var calendar = [
    g("农历", "nl", "65"),
    g("节气", "jq", "55"),
    g("节日", "jr", "57"),
    g("英文日期", "ed", "33"),
    // 世界时钟等无数字码：走斜杠（shijian_keys 里 "/" 永远有效）
    raw("世界时钟", "/utc"),
    raw("数学符号", "/sx")
  ];

  // ===== Tab 3：工具（纯直通，与引导符无关）=====
  var tools = [
    // 开关入口：进二级页列出当前方案已注册的全部 switches。
    // 这是万象插件，装了万象才谈得上开关；宿主没给 action 时二级页会如实显示
    // 「当前方案没有可切换的开关」，不在这里做隐藏/降级判断。
    cell("方案开关 ▸", P + JSON.stringify({ page: "switch" }), cols),
    raw("计算器 V", "V"),
    raw("数字大写 R", "R"),
    raw("Unicode U", "U"),
    raw("万象版本", "/wx"),
    raw("符号库", "/sym?"),
    raw("表情库", "/emoji?"),
    raw("星座", "/xz"),
    raw("UUID", "/uuid"),
    raw("随机密码", "/mima")
  ];

  // ===== Tab：数据（车牌 / 化学 / 化学式 / 人物）=====
  // 全部走 dataLink()：点一下 → 让宿主拿 q 查词典（或列全表）→ 结果回来画成按钮。
  // 插件不带任何数据，万象更新后重开面板即生效。
  var data = [
    cell("车牌号段 ▸", dataLink("__cat_", "车牌", "dict_car.txt"), cols),
    cell("化学元素 ▸", dataLink("", "化学", "dict_chem.txt", "code"), cols),
    cell("化学式 ▸", dataLink("", "化学式", "dict_formula.txt"), cols),
    cell("历史人物 ▸", dataLink("__catP_", "人物", "dict_person.txt"), cols),
    cell("车牌与人物带分组：先选省份/首字，再选具体条目。\n"
      + "化学元素与化学式条目多且首字不重复，进页即一次列全。\n"
      + "点条目上屏（化学元素注入万象触发码，其余上屏条目本身）。\n"
      + "数据来自万象 tips_show.txt，随万象更新。", "", cols)
  ];

  /**
   * 数据类目入口：构造一个「让宿主去查词典」的指令。
   *
   * 两类取数路径，由 cat 是否为空区分：
   *   有 catalog（车牌 / 人物）→ 查分组哨兵词，宿主前缀匹配出全部省份/首字
   *   无 catalog（化学 / 化学式）→ all:true 让宿主扫表，一次列全
   *
   * 【src 为什么必须带】四类数据共用一张 dict 表。一次列全若不限定来源，
   * 点「化学元素」会把车牌、人物、化学式一起倒出来——用户找氢却看到粤B。
   * src 是词典文件名（宿主落盘时的产物名），是文件事实，不含业务语义。
   *
   * 【mode 为什么必须带】化学的 def 是万象触发码（/hxh），点条目要注入码、
   * 让 Rime 自己出候选；车牌/人物的 def 是释义（地名/别名），点条目要上屏词本身。
   * 混用会把「粤S」的释义「广东深圳」当码打出去。
   */
  function dataLink(cat, title, src, mode) {
    var o = { page: "data", title: title, src: src, mode: mode || "word" };
    if (cat) {
      o.cat = cat;
      o.q = cat;              // 分组哨兵：查它 → 宿主前缀匹配出全部分组
    } else {
      o.all = true;           // 无分组：直接列全表（按 src 过滤）
    }
    return P + JSON.stringify(o);
  }

  // ===== Tab 4：统计（input_statistics.lua）=====
  var stats = [
    raw("日统计", "/rtj"),
    raw("周统计", "/ztj"),
    raw("月统计", "/ytj"),
    raw("年统计", "/ntj"),
    raw("生涯统计", "/tj"),
    raw("设备统计", "/btj"),
    raw("历史查询", "/htj"),
    cell("历史查询后接日期，如 /htj20231015", "", cols)
  ];

  // ===== Tab 4：设置（面板内直接改，与插件设置页同一份存储）=====
  var settingsCells = [
    cell("── 引导符 ──", ""),
    cell((slash ? "✓ " : "　") + "斜杠 /（默认）", setOne("prefix", slash ? "o" : "/")),
    cell((slash ? "　" : "✓ ") + "字母 o（数字码）" + (slash ? "" : ""), setOne("prefix", slash ? "o" : "/")),
    cell("　　o 模式用 shijian 的数字码（o77=日期），避免 o+字母被拼音吞掉；\n　　无数字码的命令（世界时钟/时区）仍走斜杠以保证可用。", ""),

    cell("── 点按后行为 ──", ""),
    cell((returnAfter ? "✓ " : "　") + "注入后返回键盘：" + (returnAfter ? "开" : "关"),
      setOne("returnAfter", returnAfter ? "false" : "true")),
    cell("　　开：点完立刻回键盘，候选栏马上可见（推荐）。\n　　关：停留在面板里连续点多个命令。", ""),

    cell("── 按钮样式 ──", ""),
    cell((showCode ? "✓ " : "　") + "按钮上显示注入码：" + (showCode ? "开" : "关"),
      setOne("showCode", showCode ? "false" : "true")),
    cell("显示注入码：按钮第二行写出实际发出的码（如 /rq），便于排查。", ""),
    cell("列数：" + cols + "　（点按切换 2 → 3 → 4）",
      setOne("cols", String(cols >= 4 ? 2 : cols + 1))),

    cell("── 当前状态 ──", ""),
    cell("引导符：" + prefix + (slash ? "（斜杠模式）" : "（o 数字码模式）") +
      "\n返回键盘：" + (returnAfter ? "开" : "关") +
      "\n显示注入码：" + (showCode ? "开" : "关") +
      "\n列数：" + cols, "")
  ];

  // ===== Tab 5：说明 =====
  var help = [
    cell("① 点任一命令 → 触发码进入编码流", ""),
    cell("② 候选栏出现万象现算的结果", ""),
    cell("③ 按空格上屏（或选其他候选）", ""),
    cell("——", ""),
    cell("· 计算器 / 数字大写 / Unicode 是「前置码」类：注入后进入对应模式，再输入内容。", ""),
    cell("· 符号库 / 表情库带 ? 后缀，进入模糊搜索入口。", ""),
    cell("· 本插件零计算、零数据：结果全是 Rime 现算的，万象更新后按钮永久有效。", ""),
    cell("——", ""),
    cell("· 「数据」页与其它页不同：那里点条目上屏的不是触发码，而是条目本身。", ""),
    cell("· 车牌：先选省份再选号段，上屏如「粤S」；人物：先选首字再选人名，上屏如「平原君」。", ""),
    cell("· 化学元素：点元素名注入它的万象触发码（如「氢」→ /hxh），候选栏里自己出元素详情。", ""),
    cell("· 化学式：点条目上屏式子本身（如「AgCl」），释义（氯化银）只是给你对照看的。", ""),
    cell("· 数据由宿主在开面板前从万象 lua/data/tips_show.txt 现同步，万象一更新就跟着变；", ""),
    cell("　面板里是空的，说明当前方案不是万象，或刚更新万象还没重开过面板。", ""),
    cell("——", ""),
    cell("· 「方案开关」接管了「更多」面板里万象注册的开关（上下文 / 简码 / 表情 / 全角 / 注释 / 简繁 / 字集…），"
      + "那里不再重复显示；部署、同步、方案菜单不是开关，仍留在「更多」面板。", ""),
    cell("· 点按后没有候选时：先确认当前方案是「万象」，再检查引导符是否与方案 key_binder 一致。", "")
  ];

  function tab(label, cells) {
    return { label: label, body: { type: "grid", cols: cols, cells: cells } };
  }
  // 设置/说明页用单列，长句不被挤断
  function tab1(label, cells) {
    return { label: label, body: { type: "grid", cols: 1, cells: cells } };
  }

  return {
    type: "tabs",
    tabs: [
      tab("常用", daily),
      tab("历法", calendar),
      tab("工具", tools),
      tab("数据", data),
      tab("统计", stats),
      tab1("设置", settingsCells),
      tab1("说明", help)
    ]
  };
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
