// 文本转文件面板：把输入框内容（空则剪贴板最新内容）导出为 txt/md/html 文件，或排成一张图片。
// 点按走宿主 EXPORT_PREFIX 通道（\uE000EXPORT\uE000 + JSON），
// 宿主读全文写 files/documents/ 并弹系统分享。脚本只做 UI 与格式判定。
var EXPORT = "\uE000EXPORT\uE000";
// 【前缀必须与宿主逐字符一致】宿主 PluginPanelWindow 里是 private const，
// 抄错一个 \uE00x 就静默无反应（不报错、也不执行），排查起来极费时间。
//   SETTING = \uE003SETTING\uE003  通用写设置通道，{"set":[{key,value}]}
//   ASSET   = \uE00DASSET\uE00D    素材导入：拉起系统选择器，选中后写回设置项
var SETTING = "\uE003SETTING\uE003";
var ASSET = "\uE00DASSET\uE00D";

// —— 九宫格花纹画框 ——
// 文件名必须与 src/text-to-file/plugin/ 下实际的 png 一致；它们会随插件包一起
// 装进 files/plugins/text-to-file/，宿主按「插件目录里的文件名」读，因此不能带路径。
//
// 【这里是硬编码列表，不是扫目录】ScriptPlugin 里没有列目录的能力（也刻意不给：
// 能列目录就能探测别的插件的文件）。所以清单跟着插件脚本走，加一个画框就改这里
// 和 manifest 的 options 两处，两处对不上时面板与设置页就会给用户不同的选项。
var FRAMES = [
  { file: "frame-paper-gold.png", name: "复古金 · 同心圆弧角花" },
  { file: "frame-sand-dots.png", name: "沙色点阵 · 极细双线" },
  { file: "frame-star-purple.png", name: "紫色星芒 · 极细线" },
  { file: "frame-music-blue.png", name: "蓝色音符 · 五线谱点缀" },
  { file: "frame-mint-wave.png", name: "薄荷波浪 · 水滴角饰" },
  { file: "frame-chinese-red.png", name: "中式回纹 · 暗红窗棂" },
  { file: "frame-dark-gold.png", name: "暗夜金 · 古典卷草（配浅色字）" },
  { file: "frame-sakura.png", name: "樱花 · 粉花簇角" },
  { file: "frame-green-leaf.png", name: "绿叶 · 水彩藤蔓" }
];

// —— 智能识别 Markdown 语法 ——
function looksLikeMarkdown(s) {
  var re = /(^|\n)\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```|~~|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|[-*_]\s*[-*_]\s*[-*_])/;
  var tableRe = /(^|\n)\s*\|?.+\|.+\|\s*\n\s*\|?[\s:|-]+\|[\s:|-]+\|/;
  return re.test(s) || tableRe.test(s);
}

// —— 智能识别 HTML 语法 ——
function looksLikeHtml(s) {
  var re = /(^|\n)\s*<(html|!DOCTYPE|div|p|span|h[1-6]|ul|ol|li|table|tr|td|th|a|img|br|section|article|blockquote)[\s>/]/i;
  return re.test(s);
}

// —— 文件名预览 ——
// 【必须与宿主 deriveFileName 同口径】面板上给用户看的名字，就是落盘后的名字。
// 两边规则一旦不一致，用户看到的「将保存为」就是假的。规则：
//   1. 取首个非空行，剥掉行首/行尾的 Markdown·HTML 结构标记；
//   2. 在 6..20 字之间找第一个句读（。！？!?；;，,、），找到就收在那里——那是一句话的自然结尾；
//   3. 找不到就硬切前 16 字，再往回退到最近的空格（≥6 字处），避免把英文单词劈成两半；
//   4. 清洗非法字符；整串不含任何文字/数字（如「。。。。。」）则返回空，让宿主用兜底前缀。

// 是否含「能当名字」的字符：拉丁、数字、中日韩、西里尔。
// 【为什么不用 \p{L}】QuickJS 的 unicode 属性转义支持随版本浮动，列范围最稳。
var NAME_WORD_RE = /[0-9A-Za-z\u00C0-\u024F\u0400-\u04FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/;

function previewName(source) {
  var lines = String(source || "").replace(/\r\n/g, "\n").split("\n");
  var head = "";
  for (var i = 0; i < lines.length; i++) {
    var t = lines[i].replace(/^\s+|\s+$/g, "");
    if (t) { head = t; break; }
  }
  if (!head) return "";
  var stripped = head
    .replace(/^(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+|`{3,}\S*\s*)/, "")
    .replace(/^<[^>]{1,16}>/, "")   // 行首标签，如 <p>
    .replace(/<[^>]{1,16}>$/, "")   // 行尾标签，如 </p>（否则 / 与 > 会被清洗成下划线）
    .replace(/^\s+|\s+$/g, "");
  if (!stripped) return "";
  // 在 6..20 字之间找第一个句读
  var limit = Math.min(20, stripped.length - 1);
  var breakAt = -1;
  for (var j = 6; j <= limit; j++) {
    if ("。！？!?；;，,、".indexOf(stripped.charAt(j)) >= 0) { breakAt = j; break; }
  }
  var name;
  if (breakAt >= 6) {
    name = stripped.slice(0, breakAt);
  } else if (stripped.length <= 16) {
    // 整句不到 16 字：本来就没被切断，直接用全句。
    // 【不能在这里也退回空格】「Python 是最好的语言吗」只有 14 字，
    // 退回空格会得到「Python」——一个词，比标题短得没道理。
    name = stripped;
  } else {
    name = stripped.slice(0, 16);
    // 退回最近的空格：英文句子没有句读，硬切会切在单词中间
    var sp = name.lastIndexOf(" ");
    if (sp >= 6) name = name.slice(0, sp);
  }
  name = name.replace(/[\\\/:*?"<>|\n\r\t]/g, "_").replace(/[._ ]+$/, "");
  // 整句都是标点（「。。。。。」）：这不是名字，交回宿主用「文本/笔记/页面」兜底
  if (!NAME_WORD_RE.test(name)) return "";
  return name;
}

function renderPanel(query, ctx) {
  /* 【agent 适配】显式读 ctx.arg，不再靠 query 恰好等于参数。 */
  ctx = ctx || {};
  if (ctx.arg != null && String(ctx.arg) !== "") query = String(ctx.arg);
  /* 【ctx 读法已分层】settings 归 config（要落盘的配置），clipboard 归 cache
   * （每次渲染现取的易变数据）。两处都先走分层路径、再回退顶层旧名：
   * 分层是宿主 CtxLayout 的正式形态，顶层同名只是过渡期别名。
   * 回退不是可有可无——宿主版本可能比插件旧，硬只读新路径会让设置全丢。 */
  var cfg = (ctx && ctx.config) || {};
  var cache = (ctx && ctx.cache) || {};
  var settings = cfg.settings || (ctx && ctx.settings) || {};
  var defaultFormat = settings.defaultFormat || "auto";
  var typed = (query || "");
  // 【不能对输入框做 trim】用户可能就是想要一段空白（缩进、留白、空格排的图形字符画），
  // trim 掉再判空就会把它当成「没输入」，转而去读剪贴板，正文彻底被吞。
  // 判空只看长度是否为 0，不看内容是不是全空白。
  var typedHas = typed.length > 0;
  // 【必须和宿主取同一个来源】宿主导出时：输入框有内容用输入框，空则读剪贴板。
  // 面板若只认输入框，输入框空着时预览的「文件名」就是凭空编的——
  // 用户看到的和真正落盘的会是两个名字。所以这里同步走同一条回退。
  var clipped = String(cache.clipboard || (ctx && ctx.clipboard) || "").trim();
  var text = typedHas ? typed : clipped;
  var fromClipboard = !typedHas && !!clipped;

  // —— 图片样式参数 ——
  // 【为什么参数要在这里拼进 JSON】宿主 EXPORT 通道以前把图片尺寸、字号、行距、
  // 配色全写死在 Kotlin 里（private const），插件一个都改不了：想换个排面就得改
  // 宿主源码重编译。现在宿主改成读 JSON 里的 png* 键并做范围钳制，这里负责把
  // 用户在设置页选的值传过去。宿主那边解析失败会退回默认值，所以传错不会出不了图。
  var THEMES = {
    light: { bg: "#FFFFFF", color: "#202024" },
    dark: { bg: "#1B1B1F", color: "#EDEDF0" },
    paper: { bg: "#F6F1E4", color: "#3A3226" },
    ink: { bg: "#0E0E10", color: "#D8D8DC" }
  };
  function num(key, fallback) {
    var v = parseFloat(settings[key]);
    return isFinite(v) ? v : fallback;
  }
  // 【自定义颜色】支持色值也支持颜色名：`#RRGGBB` / `RRGGBB` / `#AARRGGBB` / `yellow` / `深红`。
// 为什么要自己校验而不直接丢给宿主：宿主 PngStyle 解析失败会**静默退回预设色**，
// 用户填错一个字符看不出任何反应，只会觉得「我设的颜色没生效」。
// 面板上先判一次，就能明确告诉他是「填了但格式不对」还是「没填用预设」。
//
// 【为什么现在要收色名】手打 #D94A4A 记不住，改一个色要翻调色板；
// 「yellow」「red」是用户脑子里本来就有的词。色名表全小写匹配，中文也认常用别名。
// 只收一批常用色，不做完整的 CSS 147 色——那会让 hint 无法枚举，
// 也没必要为「想用 beige 还是 blanchedalmond」写一屏说明。
var COLOR_NAMES = {
  // ── 英文常用色 ──
  black: "#000000", white: "#FFFFFF", gray: "#808080", grey: "#808080",
  silver: "#C0C0C0", red: "#FF0000", crimson: "#DC143C", maroon: "#800000",
  orange: "#FFA500", yellow: "#FFD700", gold: "#FFD700", olive: "#808000",
  green: "#008000", lime: "#00FF00", teal: "#008080", cyan: "#00FFFF",
  blue: "#0000FF", navy: "#000080", purple: "#800080", violet: "#EE82EE",
  pink: "#FFC0CB", magenta: "#FF00FF", brown: "#A52A2A", beige: "#F5F5DC",
  cream: "#FFFDD0", ivory: "#FFFFF0", snow: "#FFFAFA",
  // ── 中文别名（用户更可能这么写）──
  "黑": "#000000", "白": "#FFFFFF", "灰": "#808080", "银": "#C0C0C0",
  "红": "#FF0000", "深红": "#8B0000", "橙": "#FFA500", "黄": "#FFD700",
  "金": "#FFD700", "橄榄": "#808000", "绿": "#008000", "深绿": "#006400",
  "青": "#008080", "蓝": "#0000FF", "深蓝": "#000080", "紫": "#800080",
  "粉": "#FFC0CB", "洋红": "#FF00FF", "棕": "#A52A2A", "褐": "#A52A2A",
  "米色": "#F5F5DC", "米黄": "#FFFDD0", "象牙": "#FFFFF0"
};
function parseColor(raw) {
  var s = String(raw || "").trim();
  if (!s) return "";
  // 先认色名（大小写不敏感，去掉中间空格便于「light blue」这类写法）
  var key = s.toLowerCase().replace(/\s+/g, "");
  if (COLOR_NAMES[key]) return COLOR_NAMES[key];
  // 再认十六进制
  var hex = s.replace(/^#/, "");
  // 三位简写 `#f0f` = `#ff00ff`：写渐变时 `#000/#fff` 比 `#000000/#ffffff` 好打太多，
  // 而它又是 CSS 里人尽皆知的写法，不认反而别扭。
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return ("#" + hex.charAt(0) + hex.charAt(0) +
      hex.charAt(1) + hex.charAt(1) +
      hex.charAt(2) + hex.charAt(2)).toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return "#" + hex.toUpperCase();
  if (/^[0-9a-fA-F]{8}$/.test(hex)) return "#" + hex.toUpperCase();
  return "";
}
// ─── 渐变 ───
//
// 【写法】`起色/止色`，与用户给的例子一致：`red/blue`、`#ffffff/#f111ff`。
// 两端都能用色名或色值，所以 `red/#0000FF`、`深蓝/金` 都成立。
//
// 【为什么是斜杠不是箭头】箭头 `->` 里全是会被当成正文的符号，
// 用户在首行写 `red -> blue 正文` 时切词全乱。斜杠不在任何色名/色值里，
// 切词阶段就能安全地把它当一个整体 token。
var GRADIENT_RE = /^[^\/\s]+\/[^\/\s]+$/;
function parseGradient(raw) {
  var s = String(raw || "").trim();
  if (!s || !GRADIENT_RE.test(s)) return null;
  var parts = s.split("/");
  if (parts.length !== 2) return null;
  var a = parseColor(parts[0]);
  var b = parseColor(parts[1]);
  // 任一端解不出就整条作废：半截渐变画出来是「纯色→透明」，
  // 比老老实实用纯色更难看，也更容易让用户以为色值写对了。
  if (!a || !b) return null;
  return { from: a, to: b };
}
  // 颜色取值走 resolveColor：三层优先级（指令 > 设置页 > 预设），纯色与渐变互斥。
  // 【钳制必须与宿主 PngStyle.fromJson 同口径】设置项已开放自定义输入，
  // 用户可能填出超界或非法值；宿主侧 coerceIn 的区间在这里复刻一份，
  // 面板预览显示的才是真正出图的参数（预览一个被宿主悄悄改掉的值就是假预览）。
  // 区间来源：PluginPanelWindow.kt PngStyle.fromJson（width 320..2160，
  // textSize 12..120，lineSpacing 1.0..3.0，padding 0..width/4）。
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  // 【字号基准宽度】imgFontSize 这个设置值的语义是「在 1080 宽的画布上多大」，
  // 而不是「绝对多少像素」。
  //
  // 【为什么必须这样】字号原本是个绝对像素值，与宽度各管各的。于是把宽度从
  // 1080 调到 756 时：画布窄了 30%，字还是 42px —— 字占宽度的比例从 3.9%
  // 涨到 5.6%，一行能塞的字少了三成，行数随之增加三成，成品就变成
  // 756×2000 那种又窄又长的竖条，读起来很难受。
  // 用户的诉求是「把图变窄」，不是「把字变大」；这两件事被那个绝对像素
  // 绑在了一起，是设计错误。
  // 现在按 width / 1080 等比缩放：缩窄画布 = 整体缩小（字、行距、留白同比），
  // 排版完全不变，只是成品尺寸变小——这才是「调宽度」该有的语义。
  var BASE_WIDTH = 1080;
  // 【画面比例】值是「高 ÷ 宽」。
  // 空 = 跟内容走（auto），其余按常用比例锁死画布。
  // 2:1 是横卡（宽是高的两倍），1:2 是竖卡（高是宽的两倍）。
  var RATIOS = {
    "1:1": 1, "4:3": 0.75, "3:4": 4 / 3, "16:9": 9 / 16, "9:16": 16 / 9,
    "2:1": 0.5, "1:2": 2, "3:1": 1 / 3, "1:3": 3
  };
  // 【auto 模式的天花板】自适应时宽度跟着最长行收窄，高度却由行数决定，
  // 两者不联动就会出「400 宽、6000 高」的细长条。2 是长图还能一眼看完的分界，
  // 超过它就缩字号重排，再不行才截断——绝不生成一根条。
  var AUTO_MAX_ASPECT = 2;
  function ratioOf() {
    var k = String(settings.imgRatio || "").trim();
    return RATIOS[k] || 0;
  }
  function clampedParams() {
    var width = Math.round(clamp(num("imgWidth", BASE_WIDTH), 320, 2160));
    // 用户填的字号先按 1080 基准理解，再按实际宽度等比缩放
    var fontAt1080 = clamp(num("imgFontSize", 42), 12, 120);
    return {
      width: width,
      textSize: clamp(fontAt1080 * width / BASE_WIDTH, 12, 120),
      // 字号会变，界面要能显示真实生效值（见下方 styleBrief）
      fontAt1080: fontAt1080,
      lineSpacing: clamp(num("imgLineSpacing", 1.5), 1.0, 3.0),
      padding: Math.round(clamp(num("imgPadding", 64) * width / BASE_WIDTH, 0, width / 4))
    };
  }
  function colors() {
    var theme = THEMES[settings.imgTheme] || THEMES.light;
    return { bg: colorOf("imgBgColor", theme.bg), color: colorOf("imgTextColor", theme.color) };
  }
  // ─── 颜色指令语法（全文扫描，不限于首行）───
  //
  // 在一段文字里用**独立的空白分隔词**写颜色（色值 / 色名 / `起色/止色` 渐变），规则：
  //   · 第一个词如果是颜色 → 整张图的**背景色**（有且只有一个，只认句首那个）
  //   · 其它任何位置的颜色词 → 它**前面那段文字**的文字色
  //   · 所以想要「一段红、一段黑」，就在每段后面跟一个颜色词
  //   · 只想用一个颜色管全部，就在全文末尾写一个颜色词
  //
  // 例：
  //   white 白色背景-红色三个字 red 。-黑色五个字 black
  //        → 白底；「白色背景-红色三个字」红色；「。-黑色五个字」黑色
  //   red 今天下雨了            → 红底，正文白字（首词是色 → 背景）
  //   red/blue 你好             → 红→蓝渐变底
  //   第一行 / 第二行 后跟 blue -> 蓝字（末尾一个色管全部）
  //
  // 颜色词必须是独立 token：正文里嵌着的 `abcRed` 不算；词长上限 20 是为了容纳
  // `#ffffff/#f111ff` 这种 15 字符的渐变色值。
  var COLOR_WORD_RE = /^[#]?[0-9a-zA-Z\u4e00-\u9fff]{1,20}$/;
  /**
   * 把一个词解析成颜色 token。
   * @returns {{hex:string}|{grad:{from:string,to:string}}|null}
   */
  function colorTokenOf(w) {
    var t = String(w || "").trim();
    if (!t) return null;
    var g = parseGradient(t);
    if (g) return { grad: g };
    if (!COLOR_WORD_RE.test(t)) return null;
    var c = parseColor(t);
    return c ? { hex: c } : null;
  }
  /**
   * @returns {{bg:string, fg:string, bgGrad:object, fgGrad:object, body:string, used:boolean}}
   *   used=false 时 body 就是原文。
   */
  /* ─── 逐段颜色解析（全文扫描）───
   *
   * 规则（用户定稿）：
   *   ① 句首颜色词**有且只有一个** = 整张图背景色（纯色或 `a/b` 渐变）。
   *   ② 其余颜色词 = 文字色，**管辖它前面那一段文字**（从上一个颜色词之后到这里）。
   *      所以 "hello red world blue" → hello 红、world 蓝；重复出现的尾色自然分段。
   *   ③ 一个颜色词写在全篇末尾，就管辖它前面的全部内容（「一个尾色管理全部」）。
   *   ④ 没有颜色词的文本用设置页/预设色。
   *   颜色词必须是独立的空白分隔 token，正文里嵌着的 abcRed 不算。
   *
   * 为什么不再只看首行：旧实现只拿第一行切词，且要求首行至少两个词，
   * 于是「颜色单占一行」或「第二行才出现颜色」全部失效（用户反馈的 bug）。
   * 现在一次扫全文，不依赖行结构，也不要求颜色必须在首行。
   */
  /**
   * 全文里所有 md 标记占据的区间（含标记本身）。
   *
   * 【为什么需要】颜色词是按空白切 token 的，但 md 标记区间内部可能也有空白：
   *   `**bold red text**`
   * 里面的 `red` 会被当成颜色词吃掉，收窄结果成了 `**bold  text**`——
   * 星号对不上了，图上就会露出两个星号。
   * 所以颜色 token 只要落在某个 md 区间**内部**，就不得当颜色词处理。
   */
  function mdRanges(src) {
    var out = [], pos = 0;
    while (pos < src.length) {
      var m = findMd(src, pos);
      if (!m) break;
      out.push({ s: m.s, e: m.e });
      pos = m.e;
    }
    return out;
  }
  function insideRanges(ranges, s, e) {
    for (var i = 0; i < ranges.length; i++) {
      if (s > ranges[i].s && e <= ranges[i].e) return true;
    }
    return false;
  }

  function parseColorSegments(t) {
    var src = String(t == null ? "" : t).replace(/\r\n/g, "\n");
    var none = { bg: "", bgGrad: null, runs: [], body: src, used: false, count: 0 };
    if (!src) return none;
    var mdSpans = mdRanges(src);
    var toks = [];
    var re = /[^\s]+/g, m;
    while ((m = re.exec(src)) !== null) toks.push({ t: m[0], s: m.index, e: m.index + m[0].length });
    if (!toks.length) return none;
    var cut = [];            // 被吃掉的颜色词区间（正文 = 原文删掉这些区间）
    var bg = "", bgGrad = null, used = false;
    var textStartHead = 0;   // 正文起点：句首色词（连同其后横向空白）之后
    var head = insideRanges(mdSpans, toks[0].s, toks[0].e) ? null : colorTokenOf(toks[0].t);
    var from = 0;
    if (head) {                      // ① 句首 = 背景色
      if (head.grad) bgGrad = head.grad; else bg = head.hex;
      // 【连它后面的横向空白一起吞】只切掉 "red" 这两个字母，正文就从
      // "red 你好" 变成 " 你好"——留下一个前导空格，图左上角凭空空出一格。
      // 只吞横向空白（空格/制表/全角），不吞换行：用户可能真的把颜色词
      // 单独写了一行（`red\n你好`），那换行是排版，吞掉会把两行并成一行。
      var headEnd = toks[0].e;
      while (headEnd < src.length && /[ \t\u3000]/.test(src.charAt(headEnd))) headEnd++;
      cut.push({ s: toks[0].s, e: headEnd });
      from = 1;
      used = true;
      textStartHead = headEnd;
    } else {
      textStartHead = 0;
    }
    var runs = [], textStart = textStartHead;
    for (var i = from; i < toks.length; i++) {
      // 落在 md 标记内部的不算颜色词（见 mdRanges）
      var ct = insideRanges(mdSpans, toks[i].s, toks[i].e) ? null : colorTokenOf(toks[i].t);
      if (!ct) continue;             // ② 遇到颜色词就把「它前面那段」定色
      // 【piece = 上一个色词末尾 → 本色词开头】
      //   · 开头换行必须留：它可能就是上一行之后的空行（用户想要的排版）；
      //   · 结尾换行必须清：那是「色词与正文之间的分隔空白」，不是内容。
      //     留着会在图上多出一行空白，且拼回全文时与下一段开头重复。
      var piece = cleanSlice(src.slice(textStart, toks[i].s)).replace(/\n+$/, "");
      if (piece) runs.push(ct.grad ? { t: piece, g: ct.grad.from + "/" + ct.grad.to } : { t: piece, c: ct.hex });
      // 删除时连同它前面的一个空白一起吞，否则 `hello red world` 会留成 `hello  world`
      // 双空格（颜色词占的位变成空洞）。只吞一个，不动用户本来的对齐空格。
      var cs = toks[i].s;
      if (cs > 0 && /[ \t\u3000]/.test(src.charAt(cs - 1))) cs = cs - 1;
      cut.push({ s: cs, e: toks[i].e });
      textStart = toks[i].e;
      used = true;
    }
    var tail = cleanSlice(src.slice(textStart));
    // 尾巴是「最后一段正文」，它的开头换行可能属于内容（上一行是空行），必须留；
    // 只有**结尾**那几行空行是用户收手时的顺手回车，才清掉。
    tail = String(tail).replace(/\n+$/, "");
    if (tail) runs.push({ t: tail }); // ④ 没有颜色词的尾巴 → 全局色
    if (!runs.length) return none;    // 整段都是颜色词，没正文可上
    // 整段正文：只清最外层首尾空行（内部分段边界上的换行是内容，一律保留）
    var body = trimEdgeNewlines(cleanSlice(removeRanges(src, cut)));
    if (!body) body = runs.map(function (r) { return r.t; }).join("\n");
    return { bg: bg, bgGrad: bgGrad, runs: runs, body: body, used: used, count: cut.length };
  }
  /**
   * 切片边界的收尾：**只动换行，一个空格都不碰**。
   *
   * 【这里为什么会有这个函数】颜色词是从正文里"剪"掉的（`removeRanges`），
   * 剪完之后切片的两端会落在剪口上：`你好   \nred 世界` 剪掉 red 之后，
   * 前一片的尾巴上留着 `   \n`——那是颜色词前面的分隔空白，不是用户写的内容。
   * 拼回整段时它还留在那儿，图上就多出一行空白。所以这里要收掉这段尾巴。
   *
   * 【但"收掉分隔空白"不等于"清空每一行的行首行尾"】旧实现是
   *     .split("\n").map(l => l.replace(/^[ \t\u3000]+|[ \t\u3000]+$/g, "")).join("\n")
   * 它把**每一行**的首尾横向空白都删了。行首那段恰恰就是用户的缩进：
   *     疯狂星期四 kfc
   *         viv050
   * 打完变成 `viv050` 顶格，五个空格和零个空格一模一样。换行是好的，
   * 所以现象看着像"空格没占位"，很容易被当成字体问题，其实在这里就没了。
   *
   * 【现在的边界】横向空白（空格/制表/全角空格）是内容，一律保留；
   * 只把**切片的尾部换行**收掉。开头换行必须留——它可能是用户特意打的空行
   * （见第 330、340 行调用处）。首尾各一串空行的清理由 trimEdgeNewlines
   * 单独负责，那个函数只作用于整段正文的最外层，不会伤到中间任何一行。
   */
  function cleanSlice(s) {
    return String(s == null ? "" : s).replace(/\r\n/g, "\n").replace(/\n+$/, "");
  }
  /**
   * 【换行归属：为什么不能每段都 trim 换行】
   *
   * 颜色分段是把全文按「颜色词」切成若干段，段与段**首尾相接**拼回整段正文。
   * 用户写：
   *     你好 blue
   *
   *     消息 red
   * 切成两段后是 `"你好\n\n"` 与 `"消息"`——那两个连续换行属于**第一段的尾部**。
   * 旧实现每段都 `.replace(/^\n+/,"").replace(/\n+$/,"")`，于是：
   *     ┌ 段1 "你好\n\n" → "你好"     （尾部换行被删）
   *     └ 段2 "消息"     → "消息"
   * 拼起来变成「你好消息」，换行凭空消失，图片里两句话挤在同一行。
   * 用户反馈的「分段上色成功但不支持换行」就是这个。
   *
   * 正确语义：**换行是内容，不是格式噪音**。
   *   - 段内、段首、段尾的换行全部保留；
   *   - 只有「整段正文的开头与结尾」这两处多余空行才清掉（那是用户输入时的
   *     顺手回车，不该在图上留两行白）。
   */
  function trimEdgeNewlines(s) {
    return String(s == null ? "" : s).replace(/^\n+/, "").replace(/\n+$/, "");
  }
  /** 从原文删掉若干区间（颜色词），从后往前切，下标不会错位 */
  function removeRanges(s, ranges) {
    var out = s;
    ranges.slice().sort(function (a, b) { return b.s - a.s; }).forEach(function (r) {
      out = out.slice(0, r.s) + out.slice(r.e);
    });
    return out;
  }
  // ─── 行内 Markdown ───
  //
  // 【只做不改字符度量的五项】粗、斜、粗斜、删除线、行内代码。
  //
  // 为什么不做标题/列表/引用/代码块：那几项改的是**字号与缩进**，而宿主
  // renderSpansToPng 的宽高计算建立在一个前提上——span 只改颜色，不改度量。
  // 字号一变，先按纯文本量出来的宽度就和真实排版对不上，autoFit 会把图收窄到
  // 装不下，右端被裁掉一截。要支持得连宿主量宽那段一起改，那是另一轮的事。
  //
  // 为什么不做链接：图是死的，点不了。把 `[文字](url)` 染成蓝字加下划线，
  // 只会让人以为能点。静态图上要的是「看起来对」，不是「语义上对」。
  // 所以链接一律降级成纯文字、url 直接丢。
  //
  // 【未闭合的标记原样保留】`**粗体` 少右半边，md 里本就不成立。原样显示
  // 用户一眼能看出自己少打了；替他补一个右标记，他永远不会发现。
  var MD_PATTERNS = [
    { re: /`([^`\n]+)`/g,           st: { code: true },      prio: 9 },
    { re: /\*\*\*([^*\n]+)\*\*\*/g, st: { b: true, i: true }, prio: 8 },
    { re: /___([^_\n]+)___/g,       st: { b: true, i: true }, prio: 8, ub: true },
    { re: /\*\*((?:[^*\n]|\*(?!\*))+?)\*\*/g, st: { b: true }, prio: 7 },
    { re: /__([^_\n]+)__/g,         st: { b: true },          prio: 7, ub: true },
    { re: /~~([^~\n]+)~~/g,         st: { s: true },          prio: 6 },
    { re: /\*([^*\n]+)\*/g,         st: { i: true },          prio: 5 },
    { re: /_([^_\n]+)_/g,           st: { i: true },          prio: 4, ub: true }
  ];
  // 下划线系（`_` / `__` / `___`）必须落在词边界上，否则 snake_case_name
  // 会被当成斜体吃掉中间那段。星号系不查：`2*3*4` 被当斜体是用户的锅，
  // 而 md 标准里星号本就宽松。
  function mdBoundaryOk(src, s, e) {
    function word(ch) { return /[0-9A-Za-z_\u4e00-\u9fff]/.test(ch); }
    if (s > 0 && word(src.charAt(s - 1))) return false;
    if (e < src.length && word(src.charAt(e))) return false;
    return true;
  }
  /** 找出 from 之后最靠前的一处合法标记；同位置的取优先级高的（更长的先试）。 */
  function findMd(src, from) {
    var best = null;
    for (var k = 0; k < MD_PATTERNS.length; k++) {
      var p = MD_PATTERNS[k];
      p.re.lastIndex = from;
      var m;
      while ((m = p.re.exec(src)) !== null) {
        var s = m.index, e = m.index + m[0].length;
        if (p.ub && !mdBoundaryOk(src, s, e)) { p.re.lastIndex = s + 1; continue; }
        if (!best || s < best.s || (s === best.s && p.prio > best.prio)) {
          best = { s: s, e: e, inner: m[1], st: p.st };
        }
        break;   // 正则向右扫，第一个合法匹配就是最靠前的
      }
    }
    return best;
  }
  /**
   * 把一段（已剥颜色的）正文拆成带样式的 run。
   *
   * @param base 这一段继承的样式（颜色 c / 渐变 g / 粗 b / 斜 i / 删 s / 代码 code）
   * @returns [{t, c?, g?, b?, i?, s?, code?}]，相邻同样式已合并
   */
  function parseInlineMd(text, base) {
    var src = String(text == null ? "" : text);
    var out = [];
    function style(t, extra) {
      if (!t) return;
      var sp = { t: t };
      if (base.c) sp.c = base.c;
      if (base.g) sp.g = base.g;
      if (base.b || (extra && extra.b)) sp.b = true;
      if (base.i || (extra && extra.i)) sp.i = true;
      if (base.s || (extra && extra.s)) sp.s = true;
      if (base.code || (extra && extra.code)) sp.code = true;
      var last = out[out.length - 1];
      // 合并：不合并的话 `**a***b*` 会碎成一堆单字段 run，宿主逐段挂 span 白费
      if (last && last.c === sp.c && last.g === sp.g &&
          !!last.b === !!sp.b && !!last.i === !!sp.i &&
          !!last.s === !!sp.s && !!last.code === !!sp.code) {
        last.t += sp.t;
      } else {
        out.push(sp);
      }
    }
    var pos = 0;
    while (pos < src.length) {
      var m = findMd(src, pos);
      if (!m) break;
      if (m.s > pos) style(src.slice(pos, m.s), null);
      if (m.st.code) {
        // 行内代码内部不再解析：`**x**` 就是字面的两个星号
        style(m.inner, { code: true });
      } else {
        var sub = parseInlineMd(m.inner, {
          c: base.c, g: base.g,
          b: base.b || !!m.st.b, i: base.i || !!m.st.i,
          s: base.s || !!m.st.s, code: base.code
        });
        for (var q = 0; q < sub.length; q++) style(sub[q].t, sub[q]);
      }
      pos = m.e;
    }
    if (pos < src.length) style(src.slice(pos), null);
    return out;
  }
  /** 只留文字、剥掉所有行内标记。给文件名预览用——名字里不该出现星号反引号。 */
  function stripInlineMd(s) {
    return String(s == null ? "" : s)
      .replace(/\*\*\*([^*\n]+)\*\*\*/g, "$1")
      .replace(/\*\*([^*\n]+)\*\*/g, "$1")
      .replace(/___([^_\n]+)___/g, "$1")
      .replace(/__([^_\n]+)__/g, "$1")
      .replace(/~~([^~\n]+)~~/g, "$1")
      .replace(/\*([^*\n]+)\*/g, "$1")
      .replace(/`([^`\n]+)`/g, "$1")
      .replace(/_([^_\n]+)_/g, "$1");
  }

  // 指令颜色优先于设置页自定义色，自定义色优先于预设色；渐变优先于纯色。
  var directive = parseColorSegments(text);
  /**
   * 定一端的最终颜色。
   *
   * 【纯色与渐变必须互斥】曾经把两者各自独立算，于是「指令给了纯色 + 设置页给了渐变」
   * 会同时成立：宿主见到渐变键就按渐变画，指令写的那个纯色被静默忽略。
   * 优先级是「指令 > 设置页 > 预设」，且分三层各自独占：谁胜出谁就是这一端的全部。
   *
   * @param dHex / dGrad  指令给出的（可能都为 null）
   * @param sRaw          设置页原串（可能是单色，也可能是 `起色/止色`）
   * @param preset        预设色
   * @returns {{hex:string, grad:object}}  grad 非 null 时 hex 只作旧宿主兜底
   */
  function resolveColor(dHex, dGrad, sRaw, preset) {
    var sGrad = parseGradient(sRaw);
    var sHex = parseColor(sRaw);
    // ① 指令：给了渐变就只认渐变，给了纯色就只认纯色
    if (dGrad) return { hex: dGrad.from, grad: dGrad };
    if (dHex) return { hex: dHex, grad: null };
    // ② 设置页同理，两者互斥
    if (sGrad) return { hex: sGrad.from, grad: sGrad };
    if (sHex) return { hex: sHex, grad: null };
    // ③ 预设
    return { hex: preset, grad: null };
  }
  function colors() {
    var theme = THEMES[settings.imgTheme] || THEMES.light;
    var bg = resolveColor(directive.bg, directive.bgGrad, settings.imgBgColor, theme.bg);
    // 文字色：每段颜色都在 runs 里，全局 fg 只作「该段没给色」的兜底
    var fg = resolveColor("", null, settings.imgTextColor, theme.color);
    return {
      // 纯色项始终给出去：宿主是旧版、不认渐变键时还能退回一个像样的颜色。
      // 渐变时用起色当兜底值，至少方向是对的。
      bg: bg.hex, fg: fg.hex,
      bgGrad: bg.grad, fgGrad: fg.grad
    };
  }
  // 渐变角度：0 左→右，90 上→下（宿主默认），180 右→左，270 下→上
  function gradientAngle() {
    var v = parseFloat(settings.imgGradientAngle);
    return isFinite(v) ? v : 90;
  }
  function pngParams() {
    var c = colors();
    var p = clampedParams();
    var o = {
      format: "png",
      // 颜色词已全部剥掉，图里只留正文——传 text 而不是让宿主读输入框原文
      text: directive.body,
      pngWidth: p.width,
      pngTextSize: p.textSize,
      pngLineSpacing: p.lineSpacing,
      pngPadding: p.padding,
      pngBg: c.bg,
      pngColor: c.fg,
      pngAlign: settings.imgAlign === "center" ? "center" : "left"
    };
    // 渐变：宿主收到 `起色/止色` 就画线性渐变，纯色键同时保留作兜底
    if (c.bgGrad) o.pngBgGradient = c.bgGrad.from + "/" + c.bgGrad.to;
    if (c.bgGrad) o.pngGradientAngle = gradientAngle();
    // 文字分段（核心）：每段自带纯色 c 或渐变 g，宿主逐段上色。
    // 没有段色的尾巴不带 c/g，宿主用 pngColor 兜底。
    // 颜色段是外层，md 是内层：先按颜色切段（上面已做），再把每段里的行内标记
    // 拆成 style run。两者叠在一起，`**红字**` 这种既变色又加粗才能同时成立。
    //
    // 【为什么 md 必须融进 pngSpans 而不是另开一个键】宿主的绘制只有一条路：
    // 把 spans 首尾相接拼成一个整体、一次 StaticLayout、再按区间挂 span。
    // 另开一个 mdSpans 键就得在宿主再套一层区间拆分，两套区间一旦错位，
    // 颜色和粗体就会挂在相邻的字上。
    var outSpans = [];
    directive.runs.forEach(function (r) {
      var sub = parseInlineMd(r.t, { c: r.c, g: r.g });
      for (var i = 0; i < sub.length; i++) {
        var src = sub[i], sp = { t: src.t };
        if (src.c) sp.c = src.c;
        if (src.g) sp.g = src.g;
        if (src.b) sp.b = true;
        if (src.i) sp.i = true;
        if (src.s) sp.s = true;
        if (src.code) sp.code = true;
        // 跨颜色段边界的相邻 run 也能合并：颜色不同就不会被合，放心
        var last = outSpans[outSpans.length - 1];
        if (last && last.c === sp.c && last.g === sp.g &&
            !!last.b === !!sp.b && !!last.i === !!sp.i &&
            !!last.s === !!sp.s && !!last.code === !!sp.code) {
          last.t += sp.t;
        } else {
          outSpans.push(sp);
        }
      }
    });
    o.pngSpans = outSpans;
    // 背景图：传文件名，宿主从本插件目录里读（白名单见 PngStyle.fromJson）
    var bgImg = String(settings.imgBgImage || "").trim();
    if (bgImg) o.pngBgImage = bgImg;
    // 九宫格画框：同样只传文件名。宿主自己解析那张 .9.png 的 1px 标记边，
    // 算出四角/四边/中心九块再铺满卡片——不需要 aapt 编译，也不需要在
    // res/drawable 里放一份（插件的图在 files/plugins/<id>/，走不到编译那一步）。
    //
    // 【画框与背景图互斥】画框是「铺满」语义，背景图是「等比装进去」语义，
    // 两张一起画就是背景被画框整块盖住，白读一次文件。这里直接让画框优先，
    // 并清掉背景图键，免得宿主读了一张看不出效果的图。
    var frameImg = String(settings.imgFrame || "").trim();
    if (frameImg) {
      o.pngFrame = frameImg;
      delete o.pngBgImage;
    }
    // 【不传 pngMinHeight】宿主默认 0 = 高度由内容决定。
    // 早先这里按宽度 ×0.44 传了个最小高度，结果显示「晚安」两个字也撑成
    // 1080×475 的一大块，中间几个字、四周全空。文字图是内容卡片，不该有固定画框。
    // 需要固定比例（比如做统一尺寸的封面）时，装个新设置项显式传值即可。
    // 【默认自适应】短句收缩画布、长文占满设定宽度——不强制撑满也不强制收窄，
    // 只有显式选「固定宽度」才关掉收缩（做统一尺寸封面时用）。
    if (settings.imgFit === "off") o.pngAutoFit = "off";
    // 【比例】锁比例时传固定高宽比，宿主按它定画布高并缩字号塞进去；
    // auto 时传天花板比例，宿主只拿它当"不许长过"的闸。
    var r = ratioOf();
    if (r) o.pngAspect = r; else o.pngMaxAspect = AUTO_MAX_ASPECT;
    return o;
  }
  // 整体 JSON 编码一次：色值带 #，手拼容易漏引号或转义
  function commitFor(format) {
    // 三种文本格式也传正文：颜色指令是「这段文字该怎么呈现」的一部分，
    // 导出 txt 时把它留在文件里同样是噪音。
    //
    // clear=true 时宿主在文件真正写成功之后清空输入框（见 exportVia）。
    // 放在同一个 commit 里是因为一次点按只能发一个字符串：
    // EXPORT 前缀已经占满，想另发一条 CLEAR 就得让用户点两下。
    var wantClear = settings.clearAfterExport === "true";
    if (format !== "png") {
      var tp = { format: format, text: directive.body };
      if (wantClear) tp.clear = true;
      return EXPORT + JSON.stringify(tp);
    }
    var pp = pngParams();
    if (wantClear) pp.clear = true;
    return EXPORT + JSON.stringify(pp);
  }

  function autoFormat(t) {
    if (looksLikeHtml(t)) return "html";
    if (looksLikeMarkdown(t)) return "md";
    return "txt";
  }

  var chosen = defaultFormat === "auto" ? autoFormat(directive.body) : defaultFormat;
  // 面板上的所有说明都基于**剥掉指令后的正文**：图里没有颜色词，预览就不该有
  var briefText = directive.body;
  // 【不再生成正文摘要】首屏曾经把正文抄一段出来（「输入框：今天天气真好 →」），
  // 但正文本来就在用户眼前的输入框里，面板再抄一遍就像是又画了一个输入框。
  // 现在只报「导哪一段、多少字」，正文本身交给下面的「文件名」一行展示——
  // 那一行是必须的，因为它告诉用户落盘后会叫什么名字。
  // 文件名取的是**剥掉行内标记之后**的正文：`**你好**` 不该长出名字「**你好**」，
  // 星号和反引号在文件名里既难看又会被部分文件管理器吞掉。
  var title = previewName(stripInlineMd(briefText));

  var cells = [];
  // 第一格：点它 = 按当前自动判定的格式导出（含图片参数）
  //
  // 【这一格不再复述正文】它原先写着「输入框：今天天气真好 → txt」——
  // 但正文本来就在用户眼前的输入框里，面板又把它抄一遍，看起来就像是
  // 「面板上又画了个输入框」。用户要看的其实是「点了会发生什么」：
  // 什么格式、导出的是哪一段（输入框还是剪贴板）、大概多长。
  // 正文预览已经由下面的「文件名」一行负责，那里才是必须展示的地方。
  var srcLabel = fromClipboard ? "剪贴板" : (typedHas ? "输入框" : "");
  cells.push({
    text: srcLabel
      ? "导出为 " + chosen + "（" + srcLabel + "内容 " + briefText.length + " 字）"
      : "先在输入框打字，或复制一段文本再点这里",
    commit: commitFor(chosen)
  });
  // 三个文本格式按钮
  var labels = [["纯文本 txt", "txt"], ["Markdown md", "md"], ["HTML html", "html"]];
  labels.forEach(function (l) {
    cells.push({
      text: l[0],
      commit: commitFor(l[1])
    });
  });
  // 发成图片：样式取自设置页（宽度/字号/行距/留白/配色/对齐）。
  //
  // 【为什么这里要显示当前参数】用户改了设置却看不到效果时，最想知道的是
  // 「我改的到底生效了吗」。把这几个值直接写在格子上，点之前的预期和点之后
  // 的结果对得上，不用去设置页反复核对。
  var cp = clampedParams();
  // 【显示真实生效的字号】宽度不是 1080 时字号会被等比缩放，
  // 面板上必须写缩放后的值——写设置里那个原始数字就是假预览，
  // 用户会拿「我设的 42」去对一张实际 29 号的字，怎么看都对不上。
  var styleBrief = (cp.width + "px · " +
    Math.round(cp.textSize) + "号 · " +
    cp.lineSpacing + "倍行距");
  // 比例也写在格子上：选了 1:2 却没看到效果时，一眼就知道是设置没生效
  var ratioKey = String(settings.imgRatio || "").trim();
  styleBrief += " · " + (RATIOS[ratioKey] ? ratioKey : "自适应最高 1:2");
  cells.push({
    text: "发成图片 png（" + styleBrief + "，先看预览）",
    commit: commitFor("png")
  });
  // 文件名说明行：让用户点之前就知道分享出去会叫什么
  // 兜底前缀与宿主 exportVia() 的 defPrefix 一一对应（txt=文本 / md=笔记 / html=页面），
  // 正文取不出名字时（比如整段都是符号）两边才会落到这个值上——不一致就是又一个假预览。
  var defPrefix = chosen === "md" ? "笔记" : (chosen === "html" ? "页面" : "文本");
  cells.push({
    text: "文件名：" + (title || defPrefix) + "（取正文句首，最长 16 字）",
    commit: commitFor(chosen)
  });

  // 【这一格是说明，不是按钮】commit 留空 = 点它不上屏、也不生成图。
  // 早先这里误接了 commitFor("png")，标签写着「去设置页调」却会在点按时直接出图，
  // 用户点一下得到一张图，还以为自己进了设置。
  var themeLabel = {
    light: "白底深字", dark: "深底白字", paper: "米色纸感", ink: "墨黑底"
  }[settings.imgTheme] || "白底深字";
  // 配色说明：自定义颜色生效时写出实际色值——只报预设名会让用户以为自己的设置没生效
  var cc = colors();
  // 色值或渐变都能填，所以「自定义」要认两种写法；判空时渐变也算填了
  var customBg = !!parseColor(settings.imgBgColor) || !!parseGradient(settings.imgBgColor);
  var customFg = !!parseColor(settings.imgTextColor) || !!parseGradient(settings.imgTextColor);
  // 把颜色/渐变描述成一段人话，供面板显示
  function colorText(hex, grad) {
    if (grad) return grad.from + "→" + grad.to + "（渐变）";
    return hex;
  }
  var colorBrief;
  if (directive.used) {
    // 指令生效时如实报「哪段是指令、剥出来的正文是什么」——
    // 万一用户本意是写正文（「今天天气真好 red」），一眼就能看出 red 被吃掉了
    colorBrief = "背景 " + colorText(cc.bg, cc.bgGrad) +
      " · 文字分段 " + directive.runs.length + " 段（颜色指令）";
  } else if (customBg || customFg) {
    colorBrief = "背景 " + colorText(cc.bg, cc.bgGrad) +
      " · 文字 " + colorText(cc.fg, cc.fgGrad) + "（自定义）";
  } else {
    colorBrief = themeLabel + "（预设）";
  }
  // 填了但格式不对：明确说出来，别让人对着「没生效」反复试。
  // 注意渐变也是合法写法，所以「parseColor 失败」不等于填错——
  // 必须两种都试过才判错，否则用户填了合法渐变会被骂「格式不对」。
  var badBg = String(settings.imgBgColor || "").trim() && !customBg;
  var badFg = String(settings.imgTextColor || "").trim() && !customFg;
  if (badBg || badFg) {
    colorBrief += "　⚠ " + (badBg ? "背景" : "文字") +
      "色值格式不对（应为 #RRGGBB 或 起色/止色），用的是预设色";
  }
  // 背景图单独报：它和底色/渐变是三选一的优先级关系，用户需要知道谁在生效
  var bgImgName = String(settings.imgBgImage || "").trim();
  if (bgImgName) {
    colorBrief += "　· 背景图 " + bgImgName + "（等比缩放不裁切，盖住颜色）";
  }
  // 画框单独报，并且说明它盖住了背景图——两者是「铺满」对「装进去」，
  // 同时设了只有画框能看见，不说清楚就成了「我选的背景图怎么没了」。
  var frameName = String(settings.imgFrame || "").trim();
  if (frameName) {
    colorBrief += "　· 画框 " + frameName.replace(/^frame-/, "").replace(/\.png$/, "") +
      "（九宫格铺满整张卡片" + (bgImgName ? "，已盖住背景图" : "") + "）";
  }
  // 角度只在真的用了渐变时才值得占字，否则是噪音
  if (cc.bgGrad) {
    colorBrief += "　· 角度 " + gradientAngle() + "°";
  }
  cells.push({
    text: "图片样式：" + colorBrief + " · " +
      (settings.imgAlign === "center" ? "居中" : "左对齐") +
      "（在插件详情页「图片」分组里调）",
    commit: ""
  });
  // 选背景图：走宿主的 ASSET 通道（插件自身弹不了系统选择器，IME 没有 ActivityResult）。
  // 选完图会落进本插件目录并把文件名写回 imgBgImage，重开面板即生效。
  // 【为什么要有这个按钮】设置页里那项只是个文本框，得手打文件名——
  // 而文件名是 `imgBgImage.png` 这种导出名，用户根本猜不到。按钮是唯一的可用入口。
  cells.push({
    text: bgImgName ? ("🖼 更换背景图（当前：" + bgImgName + "）") : "🖼 选择背景图（不裁切，等比缩放）",
    commit: ASSET + JSON.stringify({ key: "imgBgImage" })
  });
  if (bgImgName) {
    // 想撤掉时也要有路可走：把设置项清空，回到「只用底色/渐变」
    cells.push({
      text: "✕ 去掉背景图",
      commit: SETTING + JSON.stringify({ set: [{ key: "imgBgImage", value: "" }] })
    });
  }
  // 画框：设置页里是一个下拉，但用户不该为了换一个框专门跑一趟设置页。
  // 这里直接把每一款排成一个按钮，点一下即换、即生效（重开面板就有）。
  //
  // 【为什么把「不用画框」也放进来】下拉里它是第一项（空值），面板上如果
  // 只列有画框的几项，用户就找不到「撤掉」的入口——和背景图那个 ✕ 同理。
  cells.push({ text: "🖼 花纹画框（点一款即换，四角不变形）", commit: "" });
  FRAMES.forEach(function (f) {
    var on = f.file === frameName;
    cells.push({
      text: (on ? "✓ " : "") + f.name,
      commit: SETTING + JSON.stringify({ set: [{ key: "imgFrame", value: f.file }] })
    });
  });
  if (frameName) {
    cells.push({
      text: "✕ 去掉画框（回到纯色/渐变/背景图）",
      commit: SETTING + JSON.stringify({ set: [{ key: "imgFrame", value: "" }] })
    });
  }
  // 指令识别结果单独一行：让用户确认「哪些词被当成颜色剥掉了、正文最后是什么」。
  // 这是唯一能自查误判的地方——把正文误当指令时，图里会少几个字，
  // 不把剥剩下的正文摊出来，用户根本发现不了。
  if (directive.used) {
    // 展示前先剥掉行内 md 标记：这里给用户看的是「图里会出现的字」，
    // 而星号反引号在图上已经变成样式、不再以字符形式出现。
    // 带着标记显示，反而让人以为图上会印出星号。
    var shown = stripInlineMd(directive.body).replace(/\n/g, " ⏎ ");
    cells.push({
      text: "🎨 识别到 " + directive.count + " 个颜色词，正文＝「" +
        (shown.length > 20 ? shown.slice(0, 20) + "…" : shown) + "」",
      commit: ""
    });
  }

  return { type: "grid", cols: 1, cells: cells };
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
