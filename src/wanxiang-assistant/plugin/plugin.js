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
  var s = ctx.settings || {};

  // 按键注入通道前缀（必须与宿主 PluginPanelWindow.KEY_PREFIX 逐字符一致）
  var K = "\uE004KEYS\uE004";
  // 通用写设置通道前缀（必须与宿主 SETTINGS_PREFIX 逐字符一致）
  var S = "\uE003SETTING\uE003";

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
      tab("统计", stats),
      tab1("设置", settingsCells),
      tab1("说明", help)
    ]
  };
}