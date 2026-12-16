// 成对输入插件 —— 规则与业务全在这里，宿主只负责「照表执行」。
// 入口：pairRules(ctx) 返回规则表；renderPanel(query, ctx) 返回面板。
// 规则表而非逐键回调：按键路径不能付跨沙箱开销，规则只在设置变更时重算。

// 光标标记：宿主提交时剔除该私用区字符并把光标停在此处。
var CARET = "\uE001";

// 分类 → 成对符号。分类的意义是能各自关掉：
// 中文括号每句都用，Markdown 只在写文档时用，写代码要 (){}，写公众号嫌它碍事。
var CATEGORIES = [
  { key: "catCn", label: "中文括号",
    pairs: [["（","）"],["〔","〕"],["【","】"],["《","》"],
            ["〈","〉"],["「","」"],["『","』"]] },
  { key: "catEn", label: "英文括号",
    pairs: [["(",")"],["[","]"],["{","}"]] },
  // 直双引号与反引号左右同形，靠「跳过右符号」收尾。
  // 单引号刻意不收：否则 don't / it's 会变成 don''t。
  { key: "catQuote", label: "引号",
    pairs: [["\u201C","\u201D"],["\u2018","\u2019"],["\"","\""],["`","`"]] },
  // 左右同形：第二个 * 不该再补右，否则 ** 会变 ****。
  // noRepeatAfter 把这条判断交给宿主执行，规则本身仍是插件的。
  { key: "catMd", label: "Markdown",
    pairs: [["*","*",["*"]],["_","_",["_"]],["~","~",["~"]]] },
  { key: "catCode", label: "代码块", pairs: [["```","```"]] },
  { key: "catAngle", label: "特殊括号",
    pairs: [["\u27E8","\u27E9"],["\u3014","\u3015"]] }
];

// 中文弯引号 ↔ 英文直引号。弯引号左右不同形，直引号左右同形，
// 所以换形态时符号本身要换，不能只换个标签。
function applyQuoteStyle(pairs, style) {
  if (style !== "en") return pairs;
  var out = [];
  for (var i = 0; i < pairs.length; i++) {
    var p = pairs[i];
    if (p[0] === "\u201C") { out.push(["\"" , "\"", null]); continue; }
    if (p[0] === "\u2018") continue;
    out.push(p);
  }
  return out;
}

function enabled(s, key, def) {
  var v = s ? s[key] : undefined;
  if (v === undefined || v === null || v === "") return def;
  return v === "true";
}

function collectRules(ctx) {
  var s = (ctx && ctx.settings) || {};
  if (!enabled(s, "enablePair", true)) return [];
  var autoClose = enabled(s, "autoClose", true);
  if (!autoClose) return [];
  var wrap = enabled(s, "wrapSelection", true);
  var skip = enabled(s, "skipOver", true);
  var quoteStyle = s.quoteStyle || "cn";
  var out = [];
  for (var i = 0; i < CATEGORIES.length; i++) {
    var cat = CATEGORIES[i];
    if (!enabled(s, cat.key, cat.key === "catCn")) continue;
    var pairs = cat.pairs;
    if (cat.key === "catQuote") pairs = applyQuoteStyle(pairs, quoteStyle);
    for (var j = 0; j < pairs.length; j++) {
      var p = pairs[j];
      var r = { open: p[0], close: p[1], wrap: wrap, skip: skip };
      if (p[2]) r.noRepeatAfter = p[2];
      out.push(r);
    }
  }
  return out;
}

// 宿主入口：返回规则表 JSON。空数组 = 不介入，宿主一个字符都不改。
// 注意签名必须是 (text, ctx)：宿主 qjs.call(name, text, ctxJson, timeout) 按位置
// 传两个实参，args[0] 恒为文本、args[1] 才是 ctx。只写一个形参会把空文本当成 ctx，
// settings 全丢、规则表退回默认值（表现：只有 catCn 生效）。
function pairRules(text, ctx) {
  return JSON.stringify(collectRules(ctx));
}

// ===== 面板 =====
// 解决「键盘上敲不出这个符号」：代码块 ```、数学角括号 ⟨⟩，或不想临时切输入法。
// 点格子走 {caret} 通道，宿主会把光标摆到中间。

// 每类末尾补一个「包住全文」格子：已经打好一段字想整体包起来时，不用先手动选中。
// 用宿主通用占位符 {editor} 取全文 + REPLACE 通道整体替换，
// 插件拿不到也不需要输入框内容。
function wrapWholeCommit(catKey) {
  var first = null;
  for (var i = 0; i < CATEGORIES.length; i++) {
    if (CATEGORIES[i].key === catKey) { first = CATEGORIES[i].pairs[0]; break; }
  }
  if (!first) return "{editor}";
  return "\uE000REPLACE\uE000" + first[0] + "{editor}" + first[1];
}

function renderPanel(query, ctx) {
  var s = (ctx && ctx.settings) || {};
  var cols = parseInt(s.panelCols || "5", 10);
  if (!(cols >= 2 && cols <= 8)) cols = 5;
  var quoteStyle = s.quoteStyle || "cn";

  if (!enabled(s, "enablePair", true)) {
    return { type: "label", text: "成对输入已关闭。到插件设置里打开「成对输入」即可。", size: 15 };
  }

  var tabs = [];
  for (var i = 0; i < CATEGORIES.length; i++) {
    var cat = CATEGORIES[i];
    if (!enabled(s, cat.key, cat.key === "catCn")) continue;
    var pairs = cat.pairs;
    if (cat.key === "catQuote") pairs = applyQuoteStyle(pairs, quoteStyle);

    var cells = [];
    for (var j = 0; j < pairs.length; j++) {
      var p = pairs[j];
      // 格子显示「左右」，commit 里插入 {caret} 让光标停中间
      cells.push({ text: p[0] + p[1], commit: p[0] + "{caret}" + p[1] });
    }
    cells.push({ text: "包住全文", commit: wrapWholeCommit(cat.key) });
    tabs.push({ label: cat.label, body: { type: "grid", cols: cols, cells: cells } });
  }

  if (tabs.length === 0) {
    return { type: "label", text: "没有开启任何符号分类。到插件设置里勾选想用的类别。", size: 15 };
  }
  return { type: "tabs", tabs: tabs };
}