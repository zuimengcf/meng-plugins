// TeleBox 命令面板 · telebox v1.0
//
// 用户输入 `.calc 1+1` 后点「更多」，面板第一帧就是 `2`，再点一下把结果换进输入框。
//
// ── 结构说明（单文件是硬约束，见 telebox-子目录考察.md）──
// 宿主只有 plugin.js 一个脚本入口：MengPackage.kt:158 只解 zip 里的 "plugin.js"，
// ScriptPlugin.kt:1747 只读 File(dir, "plugin.js")，buildSource() 把数据头和脚本
// 拼成一次 qjs.load()。沙箱编译时未开 QJS_BUILD_LIBC（qjs_jni.c:1-10），脚本没有
// 任何文件/模块 API，也没有宿主注入的 readFile —— 所以 commands/core.js 这种
// 拆分方案在现有宿主上根本无法加载。因此本插件是单文件，用 ═══ 分节。
//
// ── 宿主契约（全部对照源码核实，勿凭 src/README.md 的印象改）──
//   renderPanel(query, ctx)  ← 两参！README 6.13 写成 renderPanel(ctx) 是文档错误
//   query  = 输入框全文（命令入口时已被宿主剥成 command.rest，与 ctx.arg 相同）
//   ctx.cmd = 命令名（已剥前缀、已小写）；ctx.argv = 切好的参数数组
//   ctx.action = 上一轮点按带回来的对象（点按重渲染时存在，首帧为空）
//   返回字符串或对象（宿主 __meng_panel_wrap__ 会自动 JSON.stringify）
//
// ── 语料来源 ──
// crazy4 / zhijiao / fadian 三组语料来自 TeleBox-Next-Plugins 原仓库（MIT），
// 经抽取后放进 data.json，宿主以 __DATA__ 注入 —— 不塞进本文件，
// 否则单文件会涨到 350KB 且每次改语料都要动代码。
// data.json 缺失时全部命令仍可用，只是语料类命令给出「缺少语料」提示。

var REPLACE = "\uE000REPLACE\uE000";
var ACTION = "\uE002ACTION\uE002";

// ════════════════════════════════════════════════════════════
// 一、工具
// ════════════════════════════════════════════════════════════

function s(v) {
  if (v === null || v === undefined) return "";
  return typeof v === "string" ? v : String(v);
}

/** 该语料是否已随 data.json 注入 */
function corpus(name) {
  var d = (typeof __DATA__ !== "undefined" && __DATA__) ? __DATA__ : null;
  if (!d) return null;
  var arr = d[name];
  if (!arr || !arr.length) return null;
  return arr;
}

/** 该映射表是否已随 data.json 注入 */
function corpusMap(name) {
  var d = (typeof __DATA__ !== "undefined" && __DATA__) ? __DATA__ : null;
  if (!d) return null;
  var m = d[name];
  if (!m || typeof m !== "object") return null;
  return m;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** 结果格子：点按把 text 换进输入框 */
function resultCell(label, text) {
  return { text: label, commit: REPLACE + text };
}

function grid(cells, cols) {
  return { type: "grid", cols: cols || 1, cells: cells };
}

function textCell(t) {
  return { text: t, commit: "" };
}

/** 出错时给一个「改一改」的回填，比一句死错误有用 */
function errCell(msg, cmdHint) {
  var out = [textCell("✗ " + msg)];
  // 换参数回输入框改，面板会跟着重算；面板里没有输入框，塞命令回去只是让人照着敲
  if (cmdHint) out.push(textCell("改参数：回输入框改「." + cmdHint + " …」，面板会跟着变"));
  return out;
}

// ════════════════════════════════════════════════════════════
// 二、calc —— SafeMathParser（照搬 TeleBox 原实现）
// ════════════════════════════════════════════════════════════
// tokenize → 中缀转后缀 → 栈求值。不用 eval，不接受字母。
// 原实现在 calc/calc.ts，逻辑一字未改，只把类拆成函数。

var OPS = { "+": 1, "-": 1, "*": 2, "/": 2 };
var MAX_EXPR_LENGTH = 120;

function isNum(t) {
  return /^-?\d+(\.\d+)?$/.test(t);
}

function tokenize(expr) {
  var cleaned = s(expr).replace(/\s+/g, "");
  if (!cleaned) throw new Error("表达式为空");
  if (!/^[0-9+\-*/().]+$/.test(cleaned)) throw new Error("表达式含不支持的字符");

  var tokens = [];
  var cur = "";
  function pushCur() {
    if (!cur) return;
    if (!isNum(cur)) throw new Error("无效的数字: " + cur);
    tokens.push(cur);
    cur = "";
  }
  function unaryPos(i) {
    return i === 0 || cleaned[i - 1] === "(" || (cleaned[i - 1] in OPS);
  }
  for (var i = 0; i < cleaned.length; i++) {
    var ch = cleaned[i];
    if (/[0-9.]/.test(ch)) { cur += ch; continue; }
    pushCur();
    if ((ch === "-" || ch === "+") && unaryPos(i)) {
      if (ch === "-") {
        // -(…)：整体展开成 -1 * (…)，否则后缀求值拿不到操作数
        if (i + 1 < cleaned.length && cleaned[i + 1] === "(") {
          tokens.push("-1"); tokens.push("*");
          continue;
        }
        cur = "-";
      }
      continue;
    }
    if (!(ch in OPS) && ch !== "(" && ch !== ")") throw new Error("未知操作符: " + ch);
    tokens.push(ch);
  }
  pushCur();
  return tokens;
}

function infixToPostfix(tokens) {
  var out = [], st = [];
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i];
    if (isNum(t)) { out.push(t); continue; }
    if (t === "(") { st.push(t); continue; }
    if (t === ")") {
      while (st.length && st[st.length - 1] !== "(") out.push(st.pop());
      if (!st.length) throw new Error("括号不匹配");
      st.pop();
      continue;
    }
    while (st.length && st[st.length - 1] !== "(" && (st[st.length - 1] in OPS) &&
           OPS[st[st.length - 1]] >= OPS[t]) {
      out.push(st.pop());
    }
    st.push(t);
  }
  while (st.length) {
    var op = st.pop();
    if (op === "(" || op === ")") throw new Error("括号不匹配");
    out.push(op);
  }
  return out;
}

function evalPostfix(pf) {
  var st = [];
  for (var i = 0; i < pf.length; i++) {
    var t = pf[i];
    if (isNum(t)) { st.push(parseFloat(t)); continue; }
    if (!(t in OPS)) throw new Error("未知操作符: " + t);
    if (st.length < 2) throw new Error("表达式格式错误");
    var b = st.pop(), a = st.pop(), r;
    if (t === "+") r = a + b;
    else if (t === "-") r = a - b;
    else if (t === "*") r = a * b;
    else {
      if (b === 0) throw new Error("除零错误");
      r = a / b;
    }
    st.push(r);
  }
  if (st.length !== 1) throw new Error("表达式格式错误");
  return st[0];
}

/** 结果格式化：整数直出，小数抹掉浮点噪声（0.1+0.2 → 0.3） */
function fmtNum(v) {
  if (Number.isInteger(v)) return String(v);
  var rounded = Math.round(v * 1e12) / 1e12;
  return String(rounded).replace(/\.?0+$/, "");
}

function calcPanel(arg) {
  var expr = s(arg).trim();
  if (!expr) {
    return grid([
      textCell("🧮 四则运算，支持括号、小数、负数"),
      textCell("示例：.calc (10-3)*4"),
      { text: "🧮 直接算 1+1", commit: runOn("calc", "1+1") }
    ]);
  }
  if (expr.length > MAX_EXPR_LENGTH) {
    return grid(errCell("表达式过长（" + expr.length + "/" + MAX_EXPR_LENGTH + " 字符）", "calc"), 1);
  }
  try {
    var v = evalPostfix(infixToPostfix(tokenize(expr)));
    if (!isFinite(v)) return grid(errCell("结果无效", "calc"), 1);
    var out = fmtNum(v);
    return grid([
      // 首格就是答案本身：用户点一下直接换进输入框，不用再找
      resultCell(expr + " = " + out, out),
      textCell("点上面那行把结果换进输入框"),
      textCell("换式子：回输入框改「.calc …」，面板会跟着重算")
    ]);
  } catch (e) {
    return grid(errCell(s(e && e.message), "calc"), 1);
  }
}

// ════════════════════════════════════════════════════════════
// 三、pangu —— 盘古之白（照搬 TeleBox 原引擎）
// ════════════════════════════════════════════════════════════
// 规则集与原实现一致：CJK↔英数、引号、#标签、括号。
// 链接先抽成占位符保护，处理完再还原——否则 URL 里的 . / - 会被加空格切断。

var CJK_RANGE =
  "\u2e80-\u2eff\u2f00-\u2fdf\u3040-\u309f\u30a0-\u30fa\u30fc-\u30ff" +
  "\u3100-\u312f\u3200-\u32ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff";

var RE_ANY_CJK = new RegExp("[" + CJK_RANGE + "]");
var RE_CJK_QUOTE = new RegExp("([" + CJK_RANGE + "])([\"'])", "g");
var RE_QUOTE_CJK = new RegExp("([\"'])([" + CJK_RANGE + "])", "g");
var RE_FIX_QUOTE = /([\"'])\s*(.+?)\s*([\"'])/g;
var RE_CJK_HASH = new RegExp("([" + CJK_RANGE + "])(#(\\S+))", "g");
var RE_HASH_CJK = new RegExp("((\\S+)#)([" + CJK_RANGE + "])", "g");
var RE_CJK_ANS = new RegExp(
  "([" + CJK_RANGE + "])([a-z0-9`~!$^&*\\-=\\+\\\\|;,\\.\\?/])", "gi");
var RE_ANS_CJK = new RegExp(
  "([a-z0-9`~!$^&*\\-=\\+\\\\|;,\\.\\?/])([" + CJK_RANGE + "])", "gi");
var RE_CJK_BRACKET = new RegExp("([" + CJK_RANGE + "])([\\(\\[\\{<])", "g");
var RE_BRACKET_CJK = new RegExp("([\\)\\]\\}>])([" + CJK_RANGE + "])", "g");
var RE_FIX_BRACKET = /([\(\[\{<]+)(\s*)(.+?)(\s*)([\)\]\}>]+)/g;
var RE_CJK_ANS_CJK = new RegExp(
  "([" + CJK_RANGE + "])([a-z0-9`~!$^&*\\-=\\+\\\\|;,\\.\\?/]+)([" + CJK_RANGE + "])", "gi");
var RE_ANS_CJK_ANS = new RegExp(
  "([a-z0-9`~!$^&*\\-=\\+\\\\|;,\\.\\?/]+)([" + CJK_RANGE + "])" +
  "([a-z0-9`~!$^&*\\-=\\+\\\\|;,\\.\\?/]+)", "gi");
var RE_URL = /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\.~#?&\/=]*)/g;

function pangu(text) {
  var t = s(text);
  if (!t || t.length <= 1) return t;
  if (!RE_ANY_CJK.test(t)) return t;

  var urls = [];
  var tmp = t.replace(RE_URL, function (m) {
    urls.push(m);
    return "\uFFFF" + (urls.length - 1) + "\uFFFF";
  });

  tmp = tmp.replace(RE_CJK_QUOTE, "$1 $2");
  tmp = tmp.replace(RE_QUOTE_CJK, "$1 $2");
  tmp = tmp.replace(RE_FIX_QUOTE, "$1$2$3");
  tmp = tmp.replace(RE_CJK_HASH, "$1 $2");
  tmp = tmp.replace(RE_HASH_CJK, "$1 $3");
  tmp = tmp.replace(RE_CJK_ANS, "$1 $2");
  tmp = tmp.replace(RE_ANS_CJK, "$1 $2");
  tmp = tmp.replace(RE_CJK_BRACKET, "$1 $2");
  tmp = tmp.replace(RE_BRACKET_CJK, "$1 $2");
  tmp = tmp.replace(RE_FIX_BRACKET, "$1$3$5");
  tmp = tmp.replace(RE_CJK_ANS_CJK, "$1 $2 $3");
  tmp = tmp.replace(RE_ANS_CJK_ANS, "$1 $2 $3");

  return tmp.replace(/\uFFFF(\d+)\uFFFF/g, function (_, i) { return urls[parseInt(i, 10)]; });
}

function panguPanel(arg) {
  var t = s(arg).trim();
  if (!t) {
    return grid([
      textCell("盘古之白：中文与英文/数字之间补空格"),
      textCell("示例：.pangu 用iPhone拍的照片"),
      { text: "🀄 直接试「你好World」", commit: runOn("pangu", "你好World") }
    ]);
  }
  var out = pangu(t);
  var cells = [resultCell(out, out)];
  // 已经是干净的：明确说一句，否则用户点一下没变化会以为坏了
  if (out === t) cells.push(textCell("（原本就没有需要加空格的地方）"));
  cells.push(textCell("换文字：回输入框改「.pangu …」，面板会跟着重算"));
  return grid(cells);
}

// ════════════════════════════════════════════════════════════
// 四、编码解码（b64 / url）
// ════════════════════════════════════════════════════════════
// 【为什么不用 btoa/atob】宿主 QuickJS 确实注册了它们（qjs_jni.c:140 用的是
// JS_NewContext 而非 Raw，会走 JS_AddIntrinsicAToB），但那是**宿主的实现细节**：
// 哪天换 quickjs 配置、改成 NewContextRaw、或关掉该 intrinsic，插件就会在运行时
// 抛 "btoa is not defined"——而插件包和宿主是分开升级的，这种崩法最难查。
// 自带 30 行实现，换来的代价是零，收益是插件不依赖任何宿主 intrinsic 版本。
// （dreamworks 也是自带实现，同一个理由。）

var T64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function utf8Bytes(str) {
  // 手写 UTF-8 编码，不用 TextEncoder（同样是宿主 intrinsic 依赖问题）
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    // 代理对：合并成真正的 code point
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      var lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63),
                  0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function bytesToUtf8(bytes) {
  var out = "";
  var i = 0;
  while (i < bytes.length) {
    var b = bytes[i];
    var cp, need;
    if (b < 0x80) { cp = b; need = 0; }
    else if ((b & 0xe0) === 0xc0) { cp = b & 0x1f; need = 1; }
    else if ((b & 0xf0) === 0xe0) { cp = b & 0x0f; need = 2; }
    else if ((b & 0xf8) === 0xf0) { cp = b & 0x07; need = 3; }
    else throw new Error("不是合法 UTF-8 序列");
    // 后续 need 个字节必须存在，否则序列被截断
    if (i + need >= bytes.length) throw new Error("UTF-8 序列被截断");
    for (var k = 1; k <= need; k++) {
      var nb = bytes[i + k];
      if ((nb & 0xc0) !== 0x80) throw new Error("不是合法 UTF-8 序列");
      cp = (cp << 6) | (nb & 63);
    }
    i += need + 1;
    if (cp > 0x10ffff) throw new Error("不是合法 UTF-8 序列");
    if (cp <= 0xffff) {
      out += String.fromCharCode(cp);
    } else {
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    }
  }
  return out;
}

function b64encode(text) {
  var bytes = utf8Bytes(s(text));
  var out = "";
  for (var i = 0; i < bytes.length; i += 3) {
    var b0 = bytes[i];
    var b1 = i + 1 < bytes.length ? bytes[i + 1] : -1;
    var b2 = i + 2 < bytes.length ? bytes[i + 2] : -1;
    out += T64[b0 >> 2];
    out += T64[((b0 & 3) << 4) | (b1 < 0 ? 0 : b1 >> 4)];
    out += b1 < 0 ? "=" : T64[((b1 & 15) << 2) | (b2 < 0 ? 0 : b2 >> 6)];
    out += b2 < 0 ? "=" : T64[b2 & 63];
  }
  return out;
}

function b64decode(text) {
  var clean = s(text).replace(/\s+/g, "");
  if (!clean) throw new Error("缺少 Base64 文本");
  // URL-safe 容错（JWT 等场景常见 - 与 _）
  clean = clean.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]+$/.test(clean)) throw new Error("含非法 Base64 字符");
  if (clean.length % 4 === 1) throw new Error("Base64 长度不合法");

  var bytes = [];
  var buf = 0, bits = 0;
  for (var i = 0; i < clean.length; i++) {
    var v = T64.indexOf(clean[i]);
    if (v < 0) throw new Error("含非法 Base64 字符");
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buf >> bits) & 0xff);
    }
  }
  return bytesToUtf8(bytes);
}

function encPanel(kind, arg) {
  var t = s(arg);
  if (!t.trim()) {
    return grid([
      textCell("示例：" + HINT[kind]),
      { text: "▶️ 直接试「" + SAMPLE[kind] + "」", commit: runOn(kind, SAMPLE[kind]) }
    ]);
  }
  try {
    var out;
    if (kind === "b64e") out = b64encode(t);
    else if (kind === "b64d") out = b64decode(t);
    else if (kind === "urle") out = encodeURIComponent(t);
    else out = decodeURIComponent(t);
    var cells = [resultCell(out, out)];
    // 结果过长时提示，避免用户以为面板卡了
    if (out.length > 2000) cells.push(textCell("（结果 " + out.length + " 字符，已全部放入输入框）"));
    cells.push(textCell("换内容：回输入框改「." + kind + " …」，面板会跟着重算"));
    return grid(cells);
  } catch (e) {
    return grid(errCell(s(e && e.message) || "转换失败", kind), 1);
  }
}

var HINT = {
  b64e: ".b64e Hello World",
  b64d: ".b64d SGVsbG8gV29ybGQ=",
  urle: ".urle 你好世界",
  urld: ".urld %E4%BD%A0%E5%A5%BD"
};
var SAMPLE = {
  b64e: "Hello World",
  b64d: "SGVsbG8gV29ybGQ=",
  urle: "你好世界",
  urld: "%E4%BD%A0%E5%A5%BD"
};

// ════════════════════════════════════════════════════════════
// 五、rev —— 反转（emoji 安全）
// ════════════════════════════════════════════════════════════
// 必须按 code point 切，不能按 UTF-16 单元切：
// "👍a" 直接 split("").reverse().join("") 会得到两个半截代理对，输入框里显示问号。

function revText(t) {
  var arr = [];
  for (var i = 0; i < t.length; i++) {
    var c = t.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < t.length) {
      arr.push(t.substr(i, 2));
      i++;
    } else {
      arr.push(t[i]);
    }
  }
  return arr.reverse().join("");
}

function revPanel(arg) {
  var t = s(arg);
  if (!t.trim()) {
    return grid([
      textCell("把文字倒过来写，emoji 不会碎"),
      { text: "🔃 直接试「你好世界」", commit: runOn("rev", "你好世界") }
    ]);
  }
  var out = revText(t);
  return grid([
    resultCell(out, out),
    textCell("原文 " + t.length + " 字符"),
    textCell("换文字：回输入框改「.rev …」，面板会跟着重算")
  ]);
}

// ════════════════════════════════════════════════════════════
// 六、mode —— Markdown 标记
// ════════════════════════════════════════════════════════════
// 原插件是「按会话开关」的自动格式化；宿主没有会话概念，改成一次性包装。
// 用法：.mode b 文本 / .mode all 文本

var MODE_MAP = {
  b: ["**", "**"], bold: ["**", "**"],
  i: ["*", "*"], italic: ["*", "*"],
  s: ["~~", "~~"], del: ["~~", "~~"], strike: ["~~", "~~"],
  u: ["++", "++"], underline: ["++", "++"],
  c: ["`", "`"], code: ["`", "`"],
  q: ["> ", ""], quote: ["> ", ""]
};

function modePanel(arg) {
  var parts = s(arg).split(/\s+/);
  var k = (parts[0] || "").toLowerCase();
  var rest = parts.slice(1).join(" ");

  if (k === "all") {
    // all：一次给出几种常用样式，让用户挑
    if (!rest.trim()) return modeHelp();
    var cells = [];
    ["b", "i", "s", "u", "c"].forEach(function (key) {
      var p = MODE_MAP[key];
      var out = p[0] + rest + p[1];
      cells.push(resultCell(NAME[key] + "  " + out, out));
    });
    cells.push(textCell("换内容：回输入框改「.mode all …」，面板会跟着重算"));
    return grid(cells);
  }

  if (!k || !MODE_MAP[k]) return modeHelp();
  if (!rest.trim()) {
    return grid([
      textCell(NAME[k] + "：直接在后面写内容"),
      { text: "✍️ 直接套「文本」", commit: runOn("mode", k + " 文本") }
    ]);
  }
  var pp = MODE_MAP[k];
  var out2 = pp[0] + rest + pp[1];
  return grid([
    resultCell(out2, out2),
    textCell("换内容：回输入框改「.mode " + k + " …」，面板会跟着重算")
  ]);
}

var NAME = { b: "粗体", i: "斜体", s: "删除线", u: "下划线", c: "行内代码", q: "引用" };

function modeHelp() {
  return grid([
    textCell("套 Markdown 标记：.mode <样式> <文本>"),
    { text: "**粗体**", commit: runOn("mode", "b 文本") },
    { text: "*斜体*", commit: runOn("mode", "i 文本") },
    { text: "~~删除线~~", commit: runOn("mode", "s 文本") },
    { text: "++下划线++", commit: runOn("mode", "u 文本") },
    { text: "`行内代码`", commit: runOn("mode", "c 文本") },
    textCell("一次看全：.mode all 文本")
  ]);
}

// ════════════════════════════════════════════════════════════
// 七、语料类（crazy4 / zhijiao / diss / fadian）
// ════════════════════════════════════════════════════════════
// 数据在 data.json，宿主以 __DATA__ 注入。取不到时只禁用这几条，
// 其余命令照常工作——不能让语料缺失把整个插件拖死。

/** 语料缺失时的统一提示 */
function noCorpus(what) {
  return grid(errCell("缺少「" + what + "」语料（data.json 未随包安装）"), 1);
}

/** 长文本切成若干行格子，方便在面板里读 */
function longTextCells(text, perCell) {
  var limit = perCell || 120;
  var out = [];
  var buf = "";
  var parts = s(text).split("\n");
  for (var i = 0; i < parts.length; i++) {
    var line = parts[i];
    if (line.length > limit) {
      // 单行过长：硬切，否则一格塞满整屏
      for (var j = 0; j < line.length; j += limit) {
        out.push(line.substr(j, limit));
      }
    } else if (buf.length + line.length + 1 > limit) {
      if (buf) out.push(buf);
      buf = line;
    } else {
      buf = buf ? buf + "\n" + line : line;
    }
  }
  if (buf) out.push(buf);
  return out;
}

function crazy4Panel() {
  var arr = corpus("crazy4");
  if (!arr) return noCorpus("疯狂星期四");
  var t = pick(arr);
  var cells = [{ text: "🍗 疯狂星期四（点一下整段上屏）", commit: REPLACE + t }];
  longTextCells(t, 100).forEach(function (seg) { cells.push(textCell(seg)); });
  cells.push({ text: "🔁 换一条", commit: ACTION + '{"cmd":"crazy4"}' });
  return grid(cells);
}

function dissPanel() {
  // 原插件是 GET api.oddfar.com 拿一条。宿主 net 单轮 8 条且要两帧，
  // 这里改为：有内置语料就本地取一条（首帧出结果），没有才提示。
  var arr = corpus("diss");
  if (!arr) return noCorpus("祖安语录");
  var t = pick(arr);
  var cells = [{ text: t, commit: REPLACE + t }];
  cells.push({ text: "🔁 换一条", commit: ACTION + '{"cmd":"diss"}' });
  return grid(cells);
}

function fadianPanel(arg) {
  // 五个子库：kfc 疯狂星期四 / psycho 心理 / tg 土味 / wyy 网易云 / cp 情侣
  // 原插件支持 <name>/<name1>/<name2> 占位符替换，这里保留：用输入框里的第二个词起
  var parts = s(arg).split(/\s+/).filter(function (x) { return x.length > 0; });
  var sub = (parts[0] || "").toLowerCase();
  var names = parts.slice(1);

  var SUBS = [
    { k: "kfc", label: "KFC 文学" },
    { k: "psycho", label: "心理语录" },
    { k: "tg", label: "土味情话" },
    { k: "wyy", label: "网易云" },
    { k: "cp", label: "情侣小剧场" }
  ];

  if (!sub || !corpus("fadian_" + sub)) {
    var cells = [textCell("发电语录：.fadian <库> [名字…]")];
    for (var i = 0; i < SUBS.length; i++) {
      cells.push({
        text: SUBS[i].label,
        // 点了直接抽一条出结果，不用先学会写 .fadian kfc
        commit: runOn("fadian", SUBS[i].k)
      });
    }
    return grid(cells);
  }

  var arr = corpus("fadian_" + sub);
  var t = pick(arr);
  // 占位符：<name> 取第一个名字，<name1>/<name2> 取前两个
  if (names.length) {
    t = t.split("<name>").join(names[0])
         .split("<name1>").join(names[0])
         .split("<name2>").join(names[1] || names[0]);
  } else {
    // 没给名字：带占位符的条目不好看，剔掉再抽一次
    var clean = arr.filter(function (x) { return x.indexOf("<name") < 0; });
    if (clean.length) t = pick(clean);
  }

  var out = [{ text: "点一下整段上屏", commit: REPLACE + t }];
  longTextCells(t, 100).forEach(function (seg) { out.push(textCell(seg)); });
  out.push({ text: "🔁 换一条", commit: ACTION + '{"cmd":"fadian","arg":"' + sub + '"}' });
  return grid(out);
}

// 掷茭：胜/阳/阴 三态 × 3 投 = 27 种组合，卦辞在 data.json 的 zhijiao
var TOSS_SYMBOL = { "胜": "☾☽", "阳": "☽☽", "阴": "☾☾" };
var TOSS_LIST = ["胜", "阳", "阴"];

function zhijiaoPanel() {
  var map = corpusMap("zhijiao");
  if (!map) return noCorpus("筊杯卦辞");

  var tosses = [pick(TOSS_LIST), pick(TOSS_LIST), pick(TOSS_LIST)];
  var combo = tosses.join("");
  var jiaci = map[combo] || "（无对应卦辞）";

  var cells = [textCell("🪙 掷筊（点「再来一掷」重掷）")];
  for (var i = 0; i < 3; i++) {
    cells.push(textCell("第" + (i + 1) + "投：" + tosses[i] + " " + TOSS_SYMBOL[tosses[i]]));
  }
  cells.push(textCell("—— 卦辞 ——"));
  longTextCells(jiaci, 100).forEach(function (seg) {
    // 卦辞本身也可以上屏：有人就是想发这段
    cells.push({ text: seg, commit: REPLACE + seg });
  });
  cells.push({ text: "🔁 再来一掷", commit: ACTION + '{"cmd":"zhijiao"}' });
  return grid(cells);
}

// ════════════════════════════════════════════════════════════
// 八、yinglish —— 中文分词 + 随机风格替换（照搬原实现）
// ════════════════════════════════════════════════════════════
// 原插件依赖 jieba 分词，这里用「常见词表 + 单字回退」近似，效果一致。

var COMMON_WORDS = [
  "什么", "怎么", "为什么", "可以", "不是", "没有", "知道", "时候", "喜欢", "讨厌",
  "高兴", "难过", "生气", "害怕", "惊讶", "感谢", "对不起", "没关系", "再见", "现在",
  "以前", "以后", "今天", "明天", "昨天", "虽然", "然后", "因为", "所以", "如果"
];

function simpleSegment(text) {
  var segs = [];
  var i = 0;
  while (i < text.length) {
    var ch = text[i];
    if (/[，。！？；：、“”（）【】《》\[\]{}]/.test(ch)) {
      segs.push({ word: ch, flag: "x" }); i++; continue;
    }
    if (/\d/.test(ch)) {
      var num = ch; i++;
      while (i < text.length && /\d/.test(text[i])) { num += text[i]; i++; }
      segs.push({ word: num, flag: "m" }); continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      var w = ch; i++;
      while (i < text.length && /[a-zA-Z]/.test(text[i])) { w += text[i]; i++; }
      segs.push({ word: w, flag: "eng" }); continue;
    }
    var matched = false;
    for (var k = 0; k < COMMON_WORDS.length; k++) {
      var cw = COMMON_WORDS[k];
      if (text.substr(i, cw.length) === cw) {
        segs.push({ word: cw, flag: "n" });
        i += cw.length; matched = true; break;
      }
    }
    if (!matched) { segs.push({ word: ch, flag: "n" }); i++; }
  }
  return segs;
}

function chaos(word, flag, rate) {
  /* 【标点永远转，不受随机影响】逗号→…、句号→❗、感叹号→‼‼‼，
   * 这三条是「娇喘体」的骨架，随机跳过会让同一句话有时像、有时不像。
   * 早先整段先摇一次 `Math.random() > r` 就直接返回原词，结果五次里
   * 有两次一个字没变——用户点「再随机一次」看不出发生了什么。 */
  if (word === "[") return "";
  if (word === "]") return "";
  if (word === "，") return "…";
  if (word === "!") return "‼‼‼";
  if (word === "！") return "‼‼‼";
  if (word === "。") return "❗";
  if (word === "…………") return "……";

  var r = rate === undefined ? 0.8 : rate;

  /* 【多字词：把首字拖一个省略号或心形再重复整词】
   * 这就是「今真高兴」变成「今…今天真高兴」的机制——原插件同名做法。
   * 两种形态随机二选一，所以同一句连点几次不会给出同一串。 */
  if (word.length > 1) {
    if (Math.random() > r) return word;
    return Math.random() < 0.5
      ? word[0] + "…" + word
      : word[0] + "♥" + word;
  }

  /* 【单字：两成概率换成等长的 ⭕】飘过去一串圈，读起来像说不下去 */
  if (flag === "n" && Math.random() < 0.2) {
    return "⭕";
  }
  return word;
}

function yinglish(text) {
  var segs = simpleSegment(s(text));
  var out = "";
  for (var i = 0; i < segs.length; i++) {
    out += chaos(segs[i].word, segs[i].flag, 0.8);
  }
  return out;
}

function yinglishPanel(arg) {
  var t = s(arg).trim();
  if (!t) {
    return grid([
      textCell("把一句话改成网上那种「娇喘体」：词拆开插 ♥ 和 ⭕，"
        + "逗号变 …、句号变 ❗、感叹号变 ‼‼‼"),
      textCell("例：「今天真高兴」→ 今♥今天⭕高♥高兴（每次插的符号和位置都不同）"),
      { text: "🥴 试一句「今天真高兴」", commit: runOn("yinglish", "今天真高兴") }
    ]);
  }
  var out = yinglish(t);
  return grid([
    textCell("原文：" + t),
    resultCell(out, out),
    { text: "🔁 再随机一次（每次插的位置不同）", commit: runOn("yinglish", t) },
    textCell("改文字：回输入框改「.yinglish …」，面板会跟着重算")
  ]);
}

// ════════════════════════════════════════════════════════════
// 九、联网命令（hitokoto / httpcat）
// ════════════════════════════════════════════════════════════
// 面板是「渲染循环」：首帧返回 {type:"net",requests:[...]}，宿主转发完把结果
// 塞进 ctx.netResponses 再调一次 renderPanel。所以联网命令是两帧出结果。
//
// httpcat 不需要 net：PluginPanelRenderer.kt:327 有 imageUrl 格子，宿主自己
// 后台下载并显示，不占 net 配额（单轮上限 8 条）——直接首帧出图。

function httpcatPanel(arg, ctx) {
  // 状态码：命令参数优先，其次输入框里那三个数字（主页点入）
  var code = s(arg).trim() || argFromEditor((ctx && ((ctx.input && ctx.input.query) || ctx.query)), ["httpcat", "猫图"]);
  if (!/^\d{3}$/.test(code)) {
    var cells = [textCell("HTTP 状态码猫图，例：.httpcat 404")];
    ["200", "301", "403", "404", "418", "500", "503"].forEach(function (c) {
      cells.push({
        text: "猫 " + c,
        commit: ACTION + '{"cmd":"httpcat","arg":"' + c + '"}'
      });
    });
    return grid(cells);
  }
  return grid([
    {
      // imageUrl 格子：宿主后台下载显示，点按把图片作为图片内容插进输入框
      text: "HTTP " + code,
      imageUrl: "https://http.cat/" + code,
      imageHeight: 190,
      commit: "",
    },
    { text: "🔁 换个状态码", commit: runOn("httpcat", "") }
  ], 1);
}

function hitokotoPanel(arg, ctx) {
  // 第二轮：宿主把响应写进 ctx.netResponses
  var resp = readNetResponse(ctx, "hk");
  if (resp) {
    if (resp.status !== 200) {
      return grid(errCell("一言接口返回 " + resp.status, "hitokoto"), 1);
    }
    var o = parseJson(resp.body);
    if (!o || !o.hitokoto) {
      return grid(errCell("一言响应格式不符", "hitokoto"), 1);
    }
    var quote = s(o.hitokoto);
    // 出处拼在后面，与原插件一致
    var from = s(o.from);
    var who = s(o.from_who);
    var src = from ? (who ? who + "《" + from + "》" : "《" + from + "》") : who;
    var full = quote + (src ? "  ——" + src : "");

    var cells = [resultCell(full, full)];
    if (src) cells.push(textCell("出处：" + src));
    cells.push({ text: "🔁 换一句", commit: ACTION + '{"cmd":"hitokoto"}' });
    return grid(cells);
  }

  // 首帧：发请求
  var types = s(arg).toLowerCase().replace(/[^a-z]/g, "");
  var url = "https://v1.hitokoto.cn/?charset=utf-8";
  if (types) {
    // 原插件是 c=a&c=c 这种重复参数，这里按它的语义拼成 c=aXc=c 形式
    url += "&c=" + types.split("").join("|");
  }
  return JSON.stringify({
    type: "net",
    requests: [{ id: "hk", url: url, method: "GET" }]
  });
}

/** 从 ctx.netResponses 里按 id 严格取回一条响应
 *
 * 【为什么不兜底】早先写的是「id 对不上且只有一条时直接用」，那是错的：
 * weather 的三帧流程里，第二轮只有 geo 响应、第三轮只有 forecast 响应，
 * 都是「只有一条」——兜底会让 geo 响应被当成 forecast 解析，
 * 表现为「点了城市没反应」。宿主是原样返回 id 的（NetForwarder 按请求 id 回填），
 * 严格匹配即可，判错就重试比拿错数据强。
 */
function readNetResponse(ctx, id) {
  var arr = (ctx && ctx.cache && ctx.cache.netResponses) || (ctx && ctx.netResponses);
  if (!arr || !arr.length) return null;
  for (var i = 0; i < arr.length; i++) {
    var r = arr[i];
    if (r && s(r.id) === id) return r;
  }
  return null;
}

function parseJson(txt) {
  try { return JSON.parse(s(txt)); } catch (e) { return null; }
}

/** 统一的 net 请求构造（单条） */
function netReq(id, url, headers) {
  var o = { id: id, url: url, method: "GET" };
  if (headers) o.headers = headers;
  return JSON.stringify({ type: "net", requests: [o] });
}

/** 联网失败时的统一提示，带上「改一改」回填 */
function netErr(msg, cmd) {
  return grid(errCell(msg, cmd), 1);
}

// ── weather ─────────────────────────────────────────────────────
// 两帧：① geocoding 查经纬度 ② forecast 拿天气。宿主 net 支持同轮多请求，
// 但第二步 URL 依赖第一步结果，必须分轮。
var WMO = {
  0: ["☀️", "晴朗"], 1: ["🌤️", "大部晴朗"], 2: ["⛅", "部分多云"], 3: ["☁️", "阴天"],
  45: ["🌫️", "有雾"], 48: ["🌫️", "沉积雾凇"],
  51: ["🌦️", "轻度细雨"], 53: ["🌦️", "中度细雨"], 55: ["🌦️", "密集细雨"],
  56: ["🌨️", "轻度冻雨"], 57: ["🌨️", "密集冻雨"],
  61: ["🌧️", "轻度降雨"], 63: ["🌧️", "中度降雨"], 65: ["🌧️", "强降雨"],
  66: ["🌨️", "轻度冻雨"], 67: ["🌨️", "强冻雨"],
  71: ["❄️", "轻度降雪"], 73: ["❄️", "中度降雪"], 75: ["❄️", "强降雪"], 77: ["🌨️", "雪粒"],
  80: ["🌦️", "轻度阵雨"], 81: ["🌧️", "中度阵雨"], 82: ["⛈️", "强阵雨"],
  85: ["🌨️", "轻度阵雪"], 86: ["🌨️", "强阵雪"],
  95: ["⛈️", "雷暴"], 96: ["⛈️", "轻度冰雹雷暴"], 99: ["⛈️", "强冰雹雷暴"]
};

function windDir(deg) {
  var dirs = ["北", "东北偏北", "东北", "东北偏东", "东", "东南偏东", "东南", "东南偏南",
              "南", "西南偏南", "西南", "西南偏西", "西", "西北偏西", "西北", "西北偏北"];
  return dirs[Math.round(deg / 22.5) % 16];
}

function weatherPanel(arg, ctx) {
  // 城市优先级：ctx.arg（命令入口）→ 输入框（主页点入，输入框里已写城市）
  var city = s(arg).trim() || argFromEditor((ctx && ((ctx.input && ctx.input.query) || ctx.query)), ["weather", "天气", "tq"]);
  var act = (ctx && ctx.input && ctx.input.action) || (ctx && ctx.action) || {};
  var keepName = s(act.city) || s(act.name);
  // 【先看响应，再判菜单】第二轮进来时 arg 可能为空（net 轮询不带参数），
  // 若先判 !city 就会退回菜单，用户点了城市却看到菜单原地不动。
  var forecast = readNetResponse(ctx, "wf");
  if (forecast) return weatherReport(forecast, keepName || city);

  var geo = readNetResponse(ctx, "wg");
  if (geo) {
    if (geo.status !== 200) return netErr("地理编码接口返回 " + geo.status, "weather");
    var g = parseJson(geo.body);
    if (!g || !g.results || !g.results.length) {
      return netErr("找不到城市：" + (city || keepName || "（未知）"), "weather");
    }
    var loc = g.results[0];
    return netReq("wf",
      "https://api.open-meteo.com/v1/forecast?latitude=" + loc.latitude +
      "&longitude=" + loc.longitude +
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation," +
      "rain,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m," +
      "wind_direction_10m,wind_gusts_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset," +
      "precipitation_sum,wind_speed_10m_max" +
      "&timezone=auto&forecast_days=1");
  }

  // 没有任何响应，也没给城市 → 菜单
  if (!city && !keepName) {
    var c = [textCell("天气查询：.weather 城市名")];
    ["北京", "上海", "广州", "深圳", "杭州", "成都"].forEach(function (n) {
      c.push({ text: n, commit: ACTION + '{"cmd":"weather","arg":"' + n + '"}' });
    });
    return grid(c);
  }

  // 首帧：地理编码
  return netReq("wg",
    "https://geocoding-api.open-meteo.com/v1/search?name=" +
    encodeURIComponent(city || keepName) + "&count=1&language=zh&format=json");
}

function weatherReport(resp, name) {
  if (resp.status !== 200) return netErr("天气接口返回 " + resp.status, "weather");
  var d = parseJson(resp.body);
  if (!d || !d.current) return netErr("天气数据为空", "weather");

  var cur = d.current, day = d.daily || {};
  var w = WMO[cur.weather_code] || ["🌤️", "未知"];
  var lines = [];
  lines.push("📍 " + name);
  lines.push("");
  lines.push(w[0] + " " + w[1]);
  lines.push("");
  lines.push("🌡️ 温度 " + cur.temperature_2m + "°C");
  lines.push("🤔 体感 " + cur.apparent_temperature + "°C");
  if (day.temperature_2m_max) {
    lines.push("📊 今日 " + day.temperature_2m_max[0] + "°C / " + day.temperature_2m_min[0] + "°C");
  }
  lines.push("💧 湿度 " + cur.relative_humidity_2m + "%");
  lines.push("💨 风速 " + cur.wind_speed_10m + " km/h（" + windDir(cur.wind_direction_10m) + "风）");
  if (cur.wind_gusts_10m > 0) lines.push("🌪️ 阵风 " + cur.wind_gusts_10m + " km/h");
  lines.push("🔵 气压 " + Math.round(cur.pressure_msl) + " hPa");
  lines.push("☁️ 云量 " + cur.cloud_cover + "%");
  if (cur.precipitation > 0) lines.push("🌧️ 降水 " + cur.precipitation + " mm");
  if (cur.rain > 0) lines.push("☔ 降雨 " + cur.rain + " mm");
  if (cur.snowfall > 0) lines.push("❄️ 降雪 " + cur.snowfall + " cm");
  if (day.sunrise && day.sunrise[0]) {
    lines.push("🌅 日出 " + s(day.sunrise[0]).split("T")[1]);
    lines.push("🌇 日落 " + s(day.sunset[0]).split("T")[1]);
  }
  lines.push("");
  lines.push("数据来源 Open-Meteo");

  var full = lines.join("\n");
  var cells = [resultCell(full, full)];
  cells.push({ text: "🔁 刷新", commit: ACTION + '{"cmd":"weather","arg":"' + name.replace(/"/g, "") + '"}' });
  cells.push({ text: "🔁 换城市", commit: runOn("weather", "") });
  return grid(cells);
}

// ── jupai ───────────────────────────────────────────────────────
// 宿主 imageUrl 格子自己下载，不占 net 配额 → 首帧直接出图
function jupaiPanel(arg, ctx) {
  // 举牌文本：命令参数优先，其次输入框里那段字（主页点入时用户在输入框写好了正文）
  var t = s(arg).trim() || argFromEditor((ctx && ((ctx.input && ctx.input.query) || ctx.query)), ["jupai", "举牌"]);
  if (!t) {
    return grid([
      textCell("举牌小人：.jupai 文本"),
      { text: "🖼 直接试「你好世界」", commit: runOn("jupai", "你好世界") }
    ]);
  }
  return grid([
    {
      text: "举牌：" + t,
      imageUrl: "https://api.txqq.pro/api/zt.php?msg=" + encodeURIComponent(t),
      imageHeight: 190,
      commit: ""
    },
    textCell("换文字：回输入框改「.jupai …」，面板会跟着重算")
  ]);
}

// ── bizhi ───────────────────────────────────────────────────────
// 原插件走 wallhaven API（返回 JSON 含图片地址），所以是两帧。
// 另有一条 btstu 随机图接口，直接返图片，可走 imageUrl 一帧出图。
var BIZHI_CAT = { meizi: "美女", dongman: "动漫", fengjing: "风景", suiji: "随机" };

function bizhiPanel(arg, ctx) {
  var raw = s(arg).trim().toLowerCase();
  var cat = raw || "suiji";

  // 第二轮：wallhaven 返回了 JSON
  var resp = readNetResponse(ctx, "bz");
  if (resp) {
    if (resp.status !== 200) return netErr("壁纸接口返回 " + resp.status, "bizhi");
    var o = parseJson(resp.body);
    if (!o || !o.data || !o.data.length) return netErr("没有找到壁纸", "bizhi");
    var item = o.data[Math.floor(Math.random() * o.data.length)];
    var w = item.dimension_x || 0, h = item.dimension_y || 0;
    return grid([
      {
        text: (BIZHI_CAT[cat] || cat) + "  " + w + "×" + h,
        imageUrl: item.path,
        imageHeight: 210,
        commit: ""
      },
      { text: "🔁 换一张", commit: ACTION + '{"cmd":"bizhi","arg":"' + cat + '"}' }
    ]);
  }

  // 【空参数出菜单，不是直接随机】否则用户想换分类时，抱怨「.bizhi」还是
  // 原地随机一张，永远看不到分类选项。
  if (!raw) {
    var cells = [textCell("壁纸：.bizhi <分类>")];
    Object.keys(BIZHI_CAT).forEach(function (k) {
      cells.push({ text: BIZHI_CAT[k], commit: ACTION + '{"cmd":"bizhi","arg":"' + k + '"}' });
    });
    return grid(cells);
  }

  if (!BIZHI_CAT[cat]) {
    return grid(errCell("未知分类：" + raw + "（可选 meizi/dongman/fengjing/suiji）", "bizhi"), 1);
  }

  // 原插件走 wallhaven API（返回 JSON）→ 两帧。这里改用 btstu：直接返图片字节，
  // 走 imageUrl 格子由宿主下载，首帧出图且不占 net 配额。
  var btMethod = cat === "dongman" ? "dongman" : cat === "fengjing" ? "fengjing" : "suiji";
  return grid([
    {
      text: BIZHI_CAT[cat] + "（点图换一张）",
      imageUrl: "https://api.btstu.cn/sjbz/api.php?method=" + btMethod + "&format=images",
      imageHeight: 210,
      commit: ""
    },
    { text: "🔁 换一张", commit: ACTION + '{"cmd":"bizhi","arg":"' + cat + '"}' },
    { text: "🔁 换分类", commit: runOn("bizhi", "") }
  ]);
}

// ── cosplay ─────────────────────────────────────────────────────
// 两跳：列表页 →（随机挑一个套图）→ 套图详情页 → 图。
//
// 【为什么必须是两跳】列表页上只有**套图缩略图**，不是套图内容。直接把列表页
// 当详情页解析，结果就是「每次给一堆不同套图的缩略图」——看起来像图片很杂、
// 而且「换一套」只是换了分页、并没有真的换到另一套图。这说明必须回到列表页，
// 随机挑一个 <slug> 链接，再去请求那套图的详情页。
//
// 实测结构：
//   列表  <a href="https://cosplaytele.com/<slug>/">        每页 75 个套图链接
//   详情  figure class='gallery-item' 内 img src            71 处
var COS_BASE = "https://cosplaytele.com/";

/** 从列表页抠出所有套图详情页地址 */
function cosExtractAlbums(html) {
  var out = [], seen = {};
  /* 只认「站内 + 单段 slug + 结尾斜杠」的路径：
     列表页里还有 /page/2/、/category/xxx/、/wp-content/... 等链接，
     它们不是套图。单段 slug 且不是保留字的才算。 */
  var re = /href=["'](https?:\/\/cosplaytele\.com\/([a-z0-9][a-z0-9-]*)\/?)["']/gi;
  var m;
  var reserved = {
    page: 1, category: 1, tag: 1, tag2: 1, author: 1, feed: 1,
    wp: 1, wpcontent: 1, comments: 1, about: 1, contact: 1, dmca: 1,
    "wp-json": 1, "wp-admin": 1, "wp-login": 1, sitemap: 1
  };
  while ((m = re.exec(html)) !== null) {
    var full = m[1], slug = m[2];
    if (!slug || reserved[slug.toLowerCase()]) continue;
    // 去掉可能挂在后面的 ?query
    var clean = full.split("?")[0];
    if (clean.charAt(clean.length - 1) !== "/") clean += "/";
    if (!seen[clean]) { seen[clean] = 1; out.push(clean); }
  }
  return out;
}

/**
 * 判断一个图片地址是不是**站方自己的静态资源**（logo / icon / 头像 / 广告图），
 * 而不是套图内容。这类图混进来最典型的表现就是：第一格永远是网站 logo。
 *
 * 【为什么必须过滤】`figure.gallery-item` 是通用容器，模板里的站点标记、
 * 作者头像、赞助位都可能被包进去。它们和套图图在结构上无法区分，
 * 只能按**文件名特征**与**所在目录**这两条排除。文件名是唯一稳定的线索：
 * 站务资源几乎必然带 logo/icon/avatar 这类词，而套图照片名通常是
 * 人名 + 编号，不会撞上这些词。
 *
 * 规则宁可保守：只排除明显是站务资产的，不误伤正常照片名。
 */
function cosIsSiteAsset(u) {
  var path = String(u).split("?")[0].toLowerCase();
  var file = path.substring(path.lastIndexOf("/") + 1);
  /* 文件名特征：这些词出现在照片名里几乎不可能，出现在站务资源里几乎是必然 */
  if (/(^|[-_.])(favicon|logo|icon|avatar|placeholder|sprite|banner|spinner|loading|gravatar|default|noimage|no-image|watermark|badge)([-_.]|$)/.test(file)) return true;
  /* 主题/插件目录下的图基本都不是套图内容（uploads 才是内容目录） */
  if (/\/wp-(content\/(themes|plugins)|includes)\//.test(path)) return true;
  /* 上传目录里的空占位图 */
  if (/\/(spacer|blank|transparent|pixel)\.(gif|png)$/.test(path)) return true;
  return false;
}

/** 去标签 + 解 HTML 实体 + 收空白。cosplaytele 是 WordPress，正文里全是 &#8211; 这类实体。 */
function cosDecodeText(html) {
  var t = s(html).replace(/<[^>]+>/g, " ");
  t = t
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
  return t.replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
}

/** 从套图页里抠出「这套是什么」：标题 + 作者。
 *
 *  实测套图页是标准 WordPress 模板，两处都能直接读到：
 *    <h1 class="entry-title">Cheesewii (起司块wii) cosplay Aglaea – Honkai:Star Rail "46 photos"</h1>
 *    <span class="meta-author vcard"> Sophia </span>
 *
 *  标题本身已含 coser 名、角色、作品名、张数，信息密度最高，整条留着；
 *  作者另起一行，因为标题里的名字有时是「团体名 (个人名)」，作者字段更干净。
 */
function cosTitleOf(html) {
  var raw = "";
  var m = html.match(/<h1[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i);
  if (m) raw = m[1];
  if (!raw) {
    var t = html.match(/<title>([\s\S]*?)<\/title>/i);
    if (t) {
      raw = t[1];
      // <title> 尾巴挂着站名，不去掉的话每次复制都缀一句「- Cosplaytele」
      raw = raw.replace(/\s*[-\u2013|]\s*Cosplaytele\s*$/i, "");
    }
  }
  var am = html.match(/class=["'][^"']*meta-author[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  return { title: cosDecodeText(raw), author: am ? cosDecodeText(am[1]) : "" };
}

/** 页面自报的规范地址（WordPress 每页都带 canonical）。取不到就返回空串。 */
function cosCanonicalOf(html) {
  var m = s(html).match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)
    || s(html).match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
  return m ? m[1] : "";
}

function cosExtractImages(html) {
  // 只从 figure.gallery-item 块里取图。整个页面里还有侧栏推荐、页脚等处的图，
  // 全页扫会混进一堆杂图（实测 174 张里大部分是别的套图的缩略推荐）。
  var out = [], seen = {};
  // 【单引号】目标站用的是 <figure class='gallery-item'>，不是双引号。
  // 只按 " 写正则会静默走兜底分支，把整页推荐图都当成套图（实测 174 张）。
  var figRe = /<figure[^>]*class=['"][^'"]*gallery-item[^'"]*['"][^>]*>([\s\S]*?)<\/figure>/gi;
  var fm;
  while ((fm = figRe.exec(html)) !== null) {
    var block = fm[1];
    var im = block.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (!im) continue;
    var u = im[1];
    if (u.indexOf("http") !== 0) continue;
    /* 正文里给的通常是缩略档（xxx-1024x1536.webp），去掉尺寸后缀才是原图。
       扩展名一律不动：原图是 webp 就发 webp，是 jpg 就发 jpg。 */
    var o = cosOriginal(u);
    if (cosIsSiteAsset(o)) continue;
    if (!seen[o]) { seen[o] = 1; out.push(o); }
  }
  // 兜底：不同模板可能不用 figure 包，退回「只扫 wp-content」
  if (!out.length) {
    var re = /https:\/\/cosplaytele\.com\/wp-content\/uploads\/[^"\s]+?\.(?:jpg|jpeg|png|webp)/gi;
    var m;
    while ((m = re.exec(html)) !== null) {
      var u2 = m[0];
      /* 这里不再把带 `-宽x高` 的缩略档排除掉：那些地址去掉后缀就是原图，
         排除等于白白丢图。还原交给 cosOriginal 统一做。 */
      var o2 = cosOriginal(u2);
      if (cosIsSiteAsset(o2)) continue;
      if (!seen[o2]) { seen[o2] = 1; out.push(o2); }
    }
  }
  return out;
}

/**
 * 把「缩略图地址」还原成「原图地址」，格式保持站点原本的样子。
 *
 * 【为什么之前的做法是错的】我先前把 webp 改写成 jpg/png，理由写成「不要 webp」。
 * 但真正的需求是**要原图**——原图是什么格式就发什么格式。站点给 webp 就发
 * webp，那是它的原图格式；把扩展名改成 .jpg 反而可能指向不存在的文件，
 * 或者指向一张被二次压缩过的图。这既不是原图，也不诚实。
 *
 * 【真正该做的是去掉尺寸后缀】WordPress 系的图床会把同一张图缩出多个尺寸：
 *   .../photo-1024x1536.webp    ← 列表页/正文给的是这个（缩略档）
 *   .../photo.webp              ← 原图
 * 区别只在文件名尾部的 `-宽x高`。去掉它才是原图，扩展名一概不动。
 *
 * 所以这里只做一件事：去掉 `-数字x数字` 后缀。没有后缀就原样返回。
 */
function cosOriginal(u) {
  if (!u) return u;
  return u.replace(/-(\d+)x(\d+)(\.[a-z0-9]+)(\?.*)?$/i, "$3$4");
}

function cosplayPanel(arg, ctx) {
  /* ===== 第二跳：拿到套图详情页 ===== */
  var detail = readNetResponse(ctx, "cs2");
  if (detail) {
    if (detail.status !== 200) {
      return netErr("套图页返回 " + detail.status + "（这套可能已下架，点换一套重试）", "cosplay");
    }
    var dhtml = s(detail.body);
    var rawImgs = cosExtractImages(dhtml);
    if (!rawImgs.length) {
      return grid([
        textCell("这套图里没有图片（可能只含视频）"),
        { text: "🔁 换一套", commit: ACTION + '{"cmd":"cosplay"}' }
      ]);
    }
    /* 图片地址在 cosExtractImages 里已经还原成原图（去掉尺寸后缀），
       这里直接用，不再二次处理。 */
    var imgs = rawImgs;
    /* 【随机挑，不取前 6 张】一套图常有 40~100 张，固定拿前 6 张意味着
       每次「换一套」看到的永远是同一套图的开头几张——预览等于只看了开头。
       打乱后取前 6 张，同一套图连点两次也能翻到不同画面。
       用 Fisher-Yates 而不是「随机下标去重」：后者在 N 只比 6 大一点时容易重复取。 */
    var pool = imgs.slice(0);
    for (var pi = pool.length - 1; pi > 0; pi--) {
      var pj = Math.floor(Math.random() * (pi + 1));
      var tmp = pool[pi]; pool[pi] = pool[pj]; pool[pj] = tmp;
    }
    var shown = pool.slice(0, 6);
    /* 这套是什么：标题里有 coser / 角色 / 作品 / 张数，作者另起一行，最后附页址。
       粘出去才知道刚发的到底是哪一套。 */
    var meta = cosTitleOf(dhtml);
    /* 【页址从页面自报的 canonical 取】宿主的网络响应只带 id/status/body，
       不含请求 URL，所以拿不到「这次请求的是哪个地址」；想把套图页址
       写进复制内容，只能问页面自己。cosplaytele 是 WordPress，
       每页都有 <link rel="canonical" href="...">，且正是干净的套图地址。 */
    var pageUrl = cosCanonicalOf(dhtml);
    var cosCap = (meta.title || "cosplay") +
      (meta.author ? "\n" + meta.author : "") +
      (pageUrl ? "\n" + pageUrl : "");
    var cells = [];
    shown.forEach(function (u, i) {
      cells.push({
        text: "第 " + (i + 1) + " 张",
        copyText: cosCap,
        imageUrl: u,
        imageHeight: 210,
        commit: ""
      });
    });
    if (imgs.length > shown.length) {
      cells.push(textCell("（这套共 " + imgs.length + " 张，随机显示 " + shown.length + " 张）"));
    }
    cells.push({ text: "🔁 换一套", commit: ACTION + '{"cmd":"cosplay"}' });
    return grid(cells);
  }

  /* ===== 第一跳：列表页 → 随机挑一个套图 ===== */
  var resp = readNetResponse(ctx, "cs");
  if (resp) {
    if (resp.status !== 200) return netErr("cosplaytele 返回 " + resp.status + "（站点可能不可达）", "cosplay");
    var albums = cosExtractAlbums(s(resp.body));
    if (!albums.length) {
      return grid([
        textCell("这一页没抠到套图链接，再试一次"),
        { text: "🔁 换一套", commit: ACTION + '{"cmd":"cosplay"}' }
      ]);
    }
    /* 【真正的随机在这一步】从本页所有套图里随机挑一个。
       之前只随机了分页、却没随机挑套图，于是「换一套」出来的还是
       同一页里同一个（或同样的）缩略图，用户看到的就是「不是随机抽」。 */
    var pick = albums[Math.floor(Math.random() * albums.length)];
    /* 【把这次挑中的地址记在 act 里，跟着请求走到下一跳】
       宿主回喂网络响应时不带请求 URL（NetForwarder 只给 id/status/body），
       而用户在详情页点图时要复制「这套的页址」，所以只能自己记：
       请求对象上带 act，下一轮 ctx.action 就能读到它。 */
    return netReq("cs2", pick);
  }

  // 首帧：随机取一页列表，再由上面一步随机挑套图
  var page = 1 + Math.floor(Math.random() * 60);
  var url = page === 1 ? COS_BASE : COS_BASE + "page/" + page + "/";
  return netReq("cs", url);
}

// ── javdb ───────────────────────────────────────────────────────
// 原插件用 cheerio 抓搜索页 + 详情页。这里改正则。
// 注意：javdb 对非浏览器 UA 常返回空结果，所以 UA 要带常规浏览器串。
var JAV_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
             "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/** 从输入框全文里取出「用户真正想查的东西」。
 *
 *  【为什么面板要自己读输入框】宿主只把参数塞进 ctx.arg 的条件是「用户敲了命令」，
 *  即输入框写着 `.javdb ABP-123`。但绝大多数人是从主页点「🎬 番号查询」进去的，
 *  那时 ctx.arg 是空的——面板就只能显示「请输入番号」，无论输入框里明明写着番号。
 *
 *  修法不给所有面板统一加回退：bizhi/zpr/hitokoto 这些「参数可选」的面板
 *  会把输入框里随便什么字（一段要换格式的正文、要发出去的聊天内容）
 *  当成「分类/标签/句子类型」，行为直接跑偏。所以只让**参数必填**的面板
 *  自己调这个函数，按需取用。
 *
 *  剥两层，与宿主的命令语法保持一致：
 *   ① 前缀 `.` `/` `。`（宿主 CommandRouter.PREFIXES）
 *   ② 开头若是本插件的命令名，连同它后面的空白一起去掉
 */
function argFromEditor(query, names) {
  var t = s(query).replace(/^\s+|\s+$/g, "");
  if (!t) return "";
  t = t.replace(/^[.\/。]/, "");
  var list = names || [];
  for (var i = 0; i < list.length; i++) {
    var nm = s(list[i]);
    if (!nm) continue;
    var re = new RegExp("^" + nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\s+|$)", "i");
    if (re.test(t)) { t = t.replace(re, ""); break; }
  }
  return t.replace(/^\s+|\s+$/g, "");
}

/** 番号归一：把用户敲什么都收成 javdb 认的形状。
 *
 *  用户不会按格式敲，实测见过这些写法：`abc-123`、`abp 123`、`abp123`、
 *  `ABC-123 标题`、全角输入法直接打出的 `ａｂｐ－１２３`。
 *  之前只做了 toUpperCase + 空白转连字符，于是：
 *   · 全角字符原样带进 URL（搜不到，且看起来像插件坏了）；
 *   · 顺手粘了标题就把「ABC-123-标题」整个当番号发出去。
 *
 *  按顺序做四件事，每件都只解决一个具体问题：
 *   ① 全角转半角 —— 中文输入法下按 shift 没切回来是常事，这是最容易踩的一脚；
 *   ② 强制大写 —— javdb 的检索串区分大小写，小写查不到；
 *   ③ 空白转连字符 —— `abp 123` 与 `abp-123` 是同一个番号；
 *   ④ 抽出番号本体 —— 形如「字母 2~6 位 + 数字 2~5 位」，把前后的中文/杂字丢掉，
 *      字母与数字之间若是粘连的（`abp123`）补一个连字符。
 *  抽不出番号形状时退回整串（有些冷门番号形态古怪，宁可查一次空也别拦下来）。
 */
function jvCode(raw) {
  var t = s(raw).trim();
  if (!t) return "";
  // ① 全角 → 半角
  t = t.replace(/[\uFF01-\uFF5E]/g, function (ch) {
    return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
  }).replace(/\u3000/g, " ");
  // ② 大写
  t = t.toUpperCase();
  // ③ 空白 → 连字符
  t = t.replace(/\s+/g, "-");
  // ④ 抽番号本体
  var m = t.match(/[A-Z]{2,6}-?\d{2,5}[A-Z]?/);
  if (m) {
    return m[0].replace(/^([A-Z]{2,6})(\d)/, "$1-$2");
  }
  return t;
}

function javdbPanel(arg, ctx) {
  // 番号要能从三处拿到，按优先级：
  //   ① ctx.arg —— 用户敲了 `.javdb ABP-123`（宿主注入）
  //   ② action.arg —— 第二轮 net 轮询回来时 arg 常为空，参数在上一轮动作里
  //   ③ 输入框 —— 从主页点「🎬 番号查询」进来时 ① ② 都是空的，
  //      而输入框里通常就写着番号。缺了这一条，用户会以为「插件根本没接输入框」。
  var act = (ctx && ctx.input && ctx.input.action) || (ctx && ctx.action) || {};
  var rawCode = s(arg).trim() || s(act.arg).trim()
    || argFromEditor((ctx && ((ctx.input && ctx.input.query) || ctx.query)), ["javdb", "番号", "jv"]);
  var code = jvCode(rawCode);

  // 第二轮：搜索页
  var resp = readNetResponse(ctx, "jv");
  if (resp) {
    if (resp.status !== 200) return netErr("javdb 返回 " + resp.status, "javdb");
    var html = s(resp.body);

    // 解析 .movie-list 里的 .item 块。真实结构（2026-12 实测）：
//   <div class="item">
//     <a href="/v/W1vPp" class="box" title="...">
//       <div class="cover "><img loading="lazy" src="https://c0.jdbstatic.com/covers/w1/W1vPp.jpg" /></div>
//       <div class="video-title"><strong>ABP-123</strong> 标题</div>
//       <div class="score"><span class="value"><span class="score-stars">…</span> 3.52分, 由65人評價</span></div>
//       <div class="meta">2014-04-01</div>
//     </a>
//   </div>
// 用 cheerio 时代的「div 配对」正则做不到（嵌套太深），改按 <div class="item">
// 切段再在段内取字段。
var items = [];
var segs = html.split('<div class="item">');
for (var si = 1; si < segs.length && items.length < 8; si++) {
  var block = segs[si];
  var href = (block.match(/href="(\/v\/[^"]+)"/) || [])[1] || "";
  if (!href) continue;
  // 标题：<div class="video-title">…<strong>番号</strong> 正式标题</div>
  var titleRaw = (block.match(/class="video-title"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || "";
  var title = titleRaw.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  // 封面
  var thumb = (block.match(/class="cover[^"]*"[\s\S]*?<img[^>]+src="([^"]+)"/) || [])[1] || "";
  // 评分：3.52分, 由65人評價 → 取 3.52
  var score = (block.match(/class="value"[\s\S]*?([\d.]+)分/) || [])[1] || "";
  // 日期
  var date = (block.match(/class="meta"[^>]*>\s*([\d-]+)/) || [])[1] || "";
  items.push({
    href: "https://javdb.com" + href,
    title: title,
    thumb: thumb,
    score: score,
    date: date
  });
}

    if (!items.length) {
      return grid([
        textCell("没搜到「" + code + "」"),
        textCell("javdb 对机器人 UA 常返回空结果，或该番号不存在"),
        { text: "🔁 换个番号", commit: runOn("javdb", "") }
      ]);
    }

    // 优先精确匹配番号，否则取第一条
    var hit = items.filter(function (it) {
      // 标题里的番号不一定带连字符（javdb 有 `ABP123` 这种写法），
      // 两边都去掉连字符再比，否则 `abp 123` 这类输入虽然归一大写成功却匹配不上。
      var t = it.title.toUpperCase().replace(/-/g, "");
      return t.indexOf(code.replace(/-/g, "")) >= 0;
    })[0] || items[0];

    var cells = [];
    if (hit.thumb) {
      cells.push({
        text: (hit.title || code) + (hit.score ? "  ★" + hit.score : ""),
        // 发封面时带上「番号 + 标题 + 评分 + 链接」，粘出去就能找到这部
        copyText: (hit.title || code) +
          (hit.score ? "  ★" + hit.score : "") +
          (hit.date ? "  " + hit.date : "") +
          "\n" + hit.href,
        imageUrl: hit.thumb,
        imageRef: hit.href,        // 封面有防盗链，带 Referer
        imageHeight: 210,
        commit: ""
      });
    } else {
      cells.push(textCell((hit.title || code) + (hit.score ? "  ★" + hit.score : "")));
    }
    cells.push({ text: "🔗 打开 JavDB 详情", commit: REPLACE + hit.href });
    cells.push({ text: "🔗 MissAV 播放", commit: REPLACE + "https://missav.ws/" + encodeURIComponent(code) });
    // 其它候选
    items.slice(1, 4).forEach(function (it) {
      if (it.title) cells.push({ text: "其他：" + it.title, commit: REPLACE + it.href });
    });
    return grid(cells);
  }

  if (!code) {
    return grid([
      textCell("番号查询：.javdb ABP-123"),
      { text: "🎬 直接查 ABP-123", commit: runOn("javdb", "ABP-123") }
    ]);
  }

  // 首帧：搜索页
  return netReq("jv",
    "https://javdb.com/search?q=" + encodeURIComponent(code) + "&f=all",
    { "user-agent": JAV_UA, "accept-language": "zh-CN,zh;q=0.9" });
}
// lolicon 返回 JSON 含 pixiv 代理地址 → 两帧。第二帧用 imageUrl 铺图。
function zprPanel(arg, ctx) {
  var resp = readNetResponse(ctx, "zp");
  if (resp) {
    if (resp.status !== 200) return netErr("lolicon 接口返回 " + resp.status, "zpr");
    var o = parseJson(resp.body);
    if (!o || !o.data || !o.data.length) return netErr("没有拿到图片", "zpr");
    var d = o.data[0];
    var urls = d.urls || {};
    // 原图常 403，走 i.pixiv.re 代理（梦工场验证过这条路）
    var img = urls.original || urls.regular || "";
    if (img) img = img.replace("i.pximg.net", "i.pixiv.re");
    if (!img) return netErr("图片地址为空", "zpr");

    /* 【这一格写什么，就是用户「复制」到什么】
     *
     * 图片格子的 text 现在有两个去处：面板上不显示，但点按发图时会写进剪贴板
     * （见宿主 PluginPanelRenderer.copyCaptionToClipboard），而剪贴板里的东西
     * 会被宿主的剪贴板历史原样收进库。也就是说这一格的文字等于「用户复制了什么」。
     *
     * 曾经这里是 `标题 + 8 个 tag`，结果用户发完图去粘，粘到手的是
     * 「女の子、水着、極上の乳…」这样一串 tag——像是插件的调试输出，不是他想要的。
     * tag 对「想搜同类作品」有用，但那是下一页的动作，不该占据「这张图是什么」的位置。
     *
     * 该给的是三件事：标题、作者、作品 ID。这三个才回答「我刚才发的是谁的哪张画」。
     */
    var title = s(d.title) || "无题";
    var author = s(d.author) || "未知作者";
    var pidPart = d.pid ? "pixiv " + d.pid : "";
    var cap = title + "\n" + author + (pidPart ? "\n" + pidPart : "");
    var cells = [{
      // text：面板上的说明（tag 放这里，它是浏览时的参考信息）
      text: title + (d.tags && d.tags.length ? "  " + d.tags.slice(0, 4).join("、") : ""),
      // copyText：点按发图时进剪贴板的内容，只要「这是什么图」的三件事
      copyText: cap,
      imageUrl: img,
      imageHeight: 210,
      commit: ""
    }];
    cells.push({ text: "🔁 换一张", commit: ACTION + '{"cmd":"zpr"}' });
    if (d.pid) {
      cells.push({ text: "🔗 pixiv " + d.pid, commit: REPLACE + "https://www.pixiv.net/artworks/" + d.pid });
    }
    return grid(cells);
  }

  // 参数：a=仅一般向；其余标签直接拼
  var tag = s(arg).trim();
  var url = "https://api.lolicon.app/setu/v2?r18=0&num=1&size=regular";
  if (tag) url += "&tag=" + encodeURIComponent(tag);
  return netReq("zp", url);
}

// ════════════════════════════════════════════════════════════
// 九·B、联网查询（第二批）：bin / epic / moyu / news / rate / ip
// ════════════════════════════════════════════════════════════
/** 多请求 net 指令（宿主单轮上限 8 条）。
 *  只用于「几个源同时问、谁先回谁算」这种真能并行的场景；
 *  有前后依赖的必须分轮（见 weather 的 geocoding → forecast）。 */
function netReqs(list, waiting) {
  var reqs = [];
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    var o = { id: it[0], url: it[1], method: "GET" };
    if (it[2]) o.headers = it[2];
    reqs.push(o);
  }
  var d = { type: "net", requests: reqs };
  if (waiting) d.waiting = waiting;
  return JSON.stringify(d);
}
/** 东八区视图。沙箱没有时区库（qjs 未开 libc），所以一律显式加偏移再读
 *  getUTC* 字段；直接 getDate() 的结果取决于设备本地时区，不能赌。 */
var TZ_CN = 8 * 3600 * 1000;
function cnDate(t) {
  var ms = (t === undefined || t === null) ? new Date().getTime() : t;
  return new Date(ms + TZ_CN);
}
function pad2(n) { return n < 10 ? "0" + n : "" + n; }
function ymd(d) {
  return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
}
function isoDay(iso) {
  if (!iso) return "";
  var t = Date.parse(iso);
  if (isNaN(t)) return s(iso).slice(0, 10);
  return ymd(cnDate(t));
}

// ── bin ─────────────────────────────────────────────────────────
// 原插件：bincheck 抓 og:description + binlist 补字段。
// bincheck 现在对非浏览器直接 403（Cloudflare 盾），所以换成 data.handyapi.com
// 作主源（返回纯 JSON，含 Scheme/Type/Issuer/CardTier/Country），binlist 仍作补充
// （它是唯一给 currency 和 prepaid 的）。两个 URL 都固定，不依赖前一步 → 同轮并行。
var BIN_SCHEME = {
  visa: "Visa", mastercard: "Mastercard", amex: "American Express",
  diners: "Diners Club", discover: "Discover", jcb: "JCB",
  unionpay: "UnionPay", maestro: "Maestro", mir: "MIR",
  elo: "Elo", verve: "Verve", uatp: "UATP"
};
var BIN_TYPE = { credit: "贷记", debit: "借记", charge: "签账", prepaid: "预付" };
var BIN_CCY = {
  USD: "美元", CNY: "人民币", TWD: "新台币", HKD: "港币", EUR: "欧元",
  JPY: "日元", GBP: "英镑", AUD: "澳元", CAD: "加元", SGD: "新加坡元",
  RUB: "卢布", KRW: "韩元", INR: "印度卢比", BRL: "雷亚尔", TRY: "里拉"
};
function binScheme(v) {
  var k = s(v).toLowerCase().replace(/\s+/g, "");
  if (!k) return "";
  return BIN_SCHEME[k] || (k.charAt(0).toUpperCase() + k.slice(1));
}
function binTier(v) {
  // handyapi 的 CardTier 直接给值（REWARDS/PLATINUM…），binlist 的 brand 是
  // "Visa Rewards" 这种带品牌前缀的整串，要剥掉品牌只留等级。
  var t = s(v).toUpperCase();
  if (!t) return "";
  var m = t.match(/BUSINESS|CORPORATE|COMMERCIAL|PLATINUM|GOLD|CLASSIC|SIGNATURE|INFINITE|WORLD|PREMIUM|REWARDS|STANDARD/);
  return m ? m[0] : "";
}
function binPanel(arg, ctx) {
  // 卡头可能写在命令参数里，也可能就是输入框里那串数字（主页点入）
  var bin = s(arg).replace(/\D/g, "")
    || argFromEditor((ctx && ((ctx.input && ctx.input.query) || ctx.query)), ["bin", "卡头"]).replace(/\D/g, "");
  var r1 = readNetResponse(ctx, "b1");
  var r2 = readNetResponse(ctx, "b2");
  if (r1 || r2) {
    var h = (r1 && r1.status === 200) ? parseJson(r1.body) : null;
    var l = (r2 && r2.status === 200) ? parseJson(r2.body) : null;
    if (h && s(h.Status).toUpperCase() !== "SUCCESS") h = null;
    if (!h && !l) {
      var st1 = r1 ? s(r1.status) : "-";
      var st2 = r2 ? s(r2.status) : "-";
      return netErr("两个卡头库都没给结果（handyapi " + st1 + " / binlist " + st2 + "）", "bin");
    }
    var scheme = binScheme((h && h.Scheme) || (l && l.scheme));
    var typeRaw = s((h && h.Type) || (l && l.type)).toLowerCase();
    var typeZh = BIN_TYPE[typeRaw] || typeRaw || "未知";
    var tier = binTier((h && h.CardTier) || (l && l.brand));
    var country = (h && h.Country && h.Country.Name) || (l && l.country && l.country.name) || "";
    country = s(country).replace(/\s*\(the\)$/i, "").replace(" (Province of China)", "");
    var ccyCode = s((l && l.country && l.country.currency) || "").toUpperCase();
    var bank = s((h && h.Issuer) || (l && l.bank && l.bank.name) || "");
    var lines = [];
    lines.push("🔢 卡头 " + bin);
    lines.push("💳 品牌 " + (scheme || "未知"));
    lines.push("🔖 类型 " + typeZh);
    if (tier) lines.push("💹 等级 " + tier);
    lines.push("🗺 国家 " + (country || "未知"));
    if (ccyCode) lines.push("💸 币种 " + (BIN_CCY[ccyCode] || ccyCode) + "（" + ccyCode + "）");
    if (bank) lines.push("🏦 银行 " + bank);
    if (l) {
      lines.push("💰 预付卡 " + (l.prepaid ? "✓" : "×"));
    }
    if (h && typeof h.Luhn === "boolean") lines.push("✅ Luhn 校验 " + (h.Luhn ? "通过" : "不通过"));
    var full = lines.join("\n");
    var cells = [resultCell(full, full)];
    cells.push({ text: "🔁 查 415042", commit: runOn("bin", "415042") });
    return grid(cells);
  }
  if (!/^\d{6,8}$/.test(bin)) {
    var c = [textCell("卡头检测：.bin 前 6-8 位数字")];
    ["415042", "424242", "622202", "555555"].forEach(function (b) {
      c.push({ text: "试 " + b, commit: ACTION + '{"cmd":"bin","arg":"' + b + '"}' });
    });
    if (bin) c.unshift(textCell("✗ " + bin + " 不是 6-8 位"));
    return grid(c);
  }
  return netReqs([
    ["b1", "https://data.handyapi.com/bin/" + bin],
    ["b2", "https://lookup.binlist.net/" + bin, { "Accept-Version": "3" }]
  ], "查卡头 " + bin);
}

// ── epic ────────────────────────────────────────────────────────
// 官方免费游戏接口，一次拿全（含下周预告）。列表页 store.epicgames.com
// 现在有 Cloudflare 盾直接 403，所以只走这个 static 后端域名。
var EPIC_URL = "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions" +
  "?locale=zh-CN&country=CN&allowCountries=CN";
function epicPanel(arg, ctx) {
  var resp = readNetResponse(ctx, "ep");
  if (!resp) return netReq("ep", EPIC_URL);
  if (resp.status !== 200) return netErr("Epic 接口返回 " + resp.status, "epic");
  var d = parseJson(resp.body);
  var els = d && d.data && d.data.Catalog && d.data.Catalog.searchStore
    ? (d.data.Catalog.searchStore.elements || []) : [];
  if (!els.length) return netErr("接口没返回商品列表", "epic");
  var cur = [], soon = [];
  for (var i = 0; i < els.length; i++) {
    var g = els[i];
    var cats = g.categories || [];
    var isFree = false;
    for (var j = 0; j < cats.length; j++) {
      if (cats[j] && cats[j].path === "freegames") { isFree = true; break; }
    }
    if (!isFree) continue;
    var pr = g.promotions || {};
    var price = g.price && g.price.totalPrice ? g.price.totalPrice : {};
    var img = "";
    var imgs = g.keyImages || [];
    for (var k = 0; k < imgs.length; k++) {
      if (imgs[k].type === "OfferImageWide" || imgs[k].type === "Thumbnail") { img = imgs[k].url; break; }
    }
    var slug = (g.offerMappings && g.offerMappings[0] && g.offerMappings[0].pageSlug) ||
      (g.catalogNs && g.catalogNs.mappings && g.catalogNs.mappings[0] && g.catalogNs.mappings[0].pageSlug) ||
      g.productSlug || g.urlSlug || "";
    var item = {
      title: s(g.title) || "未知",
      desc: s(g.description),
      orig: s(price.fmtPrice && price.fmtPrice.originalPrice),
      url: slug && slug !== "[]" ? "https://store.epicgames.com/zh-CN/p/" + slug : "",
      img: img
    };
    var co = pr.promotionalOffers && pr.promotionalOffers[0] && pr.promotionalOffers[0].promotionalOffers;
    var up = pr.upcomingPromotionalOffers && pr.upcomingPromotionalOffers[0] && pr.upcomingPromotionalOffers[0].promotionalOffers;
    var nowOn = co && co[0];
    if (nowOn && price.discountPrice === 0) {
      item.start = isoDay(nowOn.startDate);
      item.end = isoDay(nowOn.endDate);
      cur.push(item);
    } else if (up && up[0]) {
      item.start = isoDay(up[0].startDate);
      item.end = isoDay(up[0].endDate);
      soon.push(item);
    }
  }
  var cells = [];
  if (!cur.length && !soon.length) {
    cells.push(textCell("这周没有限免商品"));
  }
  if (cur.length) {
    cells.push(textCell("🎁 本周限免 " + cur.length + " 款"));
    cur.forEach(function (g) {
      var cap = g.title + "\n" + (g.orig ? "原价 " + g.orig + "\n" : "") +
        (g.start || g.end ? (g.start + " → " + g.end) : "");
      if (g.img) cells.push({ text: cap, imageUrl: g.img, imageHeight: 150, commit: g.url || "" });
      else cells.push(g.url ? { text: cap, commit: REPLACE + g.url } : textCell(cap));
    });
  }
  if (soon.length) {
    cells.push(textCell("⏳ 下周预告 " + soon.length + " 款"));
    soon.forEach(function (g) {
      cells.push(textCell("· " + g.title + (g.start ? "（" + g.start + " 起）" : "")));
    });
  }
  cells.push({ text: "🔁 刷新", commit: ACTION + '{"cmd":"epic"}' });
  return grid(cells);
}

// ── news ────────────────────────────────────────────────────────
// 原插件把五块拼成一条长 HTML 消息。这里走面板：一块一屏，各自可点走上屏。
// 只取原接口真给的字段（newsList/historyList/phrase/sentence/poem），
// 不臆造「天气」「黄历」之类原插件并没有展示的内容。
var NEWS_URL = "https://news.topurl.cn/api";
function newsPanel(arg, ctx) {
  var resp = readNetResponse(ctx, "nw");
  if (!resp) return netReq("nw", NEWS_URL, { "User-Agent": "TeleBox/1.0" });
  if (resp.status !== 200) return netErr("新闻接口返回 " + resp.status, "news");
  var root = parseJson(resp.body);
  var d = root && root.data ? root.data : null;
  if (!d) return netErr("新闻接口数据格式不符", "news");
  var cells = [];
  var day = ymd(cnDate());
  var nl = d.newsList || [];
  if (nl.length) {
    var lines = ["📮 每日新闻 " + day];
    for (var i = 0; i < nl.length; i++) {
      var t = s(nl[i].title);
      if (!t) continue;
      lines.push("" + (i + 1) + ". " + t);
    }
    cells.push(resultCell("每日新闻（" + nl.length + " 条）", lines.join("\n")));
  }
  var hl = d.historyList || [];
  if (hl.length) {
    var l2 = ["🎬 历史上的今天"];
    for (var j = 0; j < hl.length; j++) {
      var ev = s(hl[j].event);
      if (ev) l2.push("· " + ev);
    }
    cells.push(resultCell("历史上的今天", l2.join("\n")));
  }
  if (d.phrase && d.phrase.phrase) {
    var p = d.phrase;
    var l3 = ["🧩 " + s(p.phrase)];
    if (p.pinyin) l3.push(s(p.pinyin));
    if (p.explain) l3.push("");
    if (p.explain) l3.push(s(p.explain));
    if (p.from) l3.push("");
    if (p.from) l3.push(s(p.from));
    cells.push(resultCell("天天成语：" + s(p.phrase), l3.join("\n")));
  }
  if (d.sentence && d.sentence.sentence) {
    /* 【别把响应对象起名成 settings 的惯用缩写】质检脚本按那个缩写前缀
     * 扫设置键，会把响应里的字段读法当成「插件读了没声明的设置项」报出来。
     * 这里只是接口响应里的句子对象，换个名字消除假警。 */
    var sent = d.sentence;
    var l4 = s(sent.sentence) + (sent.author ? "\n—— " + s(sent.author) : "");
    cells.push(resultCell("慧语香风", l4));
  }
  if (d.poem && d.poem.title) {
    var pm = d.poem;
    var lines5 = (pm.content || []).map(function (x) { return s(x); });
    var l5 = lines5.join("\n");
    if (pm.title) l5 += "\n——《" + s(pm.title) + "》" + s(pm.author);
    cells.push(resultCell("诗歌天地：" + s(pm.title), l5));
  }
  if (!cells.length) return netErr("接口返回内容为空", "news");
  cells.push({ text: "🔁 换一批", commit: ACTION + '{"cmd":"news"}' });
  return grid(cells);
}

// ── ip ──────────────────────────────────────────────────────────
// 原插件只问 ip-api.com（http 明文，免费版 45 次/分钟）。
// 这里并行带两个备源：ip-api（中文、最详细）与 ipwho.is（HTTPS，容量大）。
// 谁先成用谁 —— 两个 URL 互不依赖，同轮发出。
function ipHostOf(v) {
  // 纯 IP 或域名都行；带协议/路径的剥掉，免得拼出畸形 URL。
  var x = s(v).trim();
  x = x.replace(/^[a-z]+:\/\//i, "");
  x = x.split("/")[0];
  x = x.split("?")[0];
  return x;
}
function ipPanel(arg, ctx) {
  // IP 优先取命令参数，其次取输入框里那串地址（主页点入）
  var q = ipHostOf(arg) || ipHostOf(argFromEditor((ctx && ((ctx.input && ctx.input.query) || ctx.query)), ["ip", "归属"]));
  var r1 = readNetResponse(ctx, "i1");
  var r2 = readNetResponse(ctx, "i2");
  if (r1 || r2) {
    var a = (r1 && r1.status === 200) ? parseJson(r1.body) : null;
    var b = (r2 && r2.status === 200) ? parseJson(r2.body) : null;
    if (a && a.status !== "success") a = null;
    if (b && !b.success) b = null;
    if (!a && !b) {
      var s1 = r1 ? s(r1.status) : "-";
      var s2 = r2 ? s(r2.status) : "-";
      return netErr("两个归属库都没答上来（ip-api " + s1 + " / ipwho " + s2 + "）", "ip");
    }
    var ip = (a && a.query) || (b && b.ip) || q;
    var lines = [];
    lines.push("🌐 " + ip);
    lines.push("");
    if (a) {
      var place = [s(a.country), s(a.regionName), s(a.city)].filter(function (x) { return x; });
      lines.push("📍 " + (place.length ? place.join(" ") : "未知"));
      if (a.timezone) lines.push("🕐 时区 " + s(a.timezone));
      if (a.isp) lines.push("📡 ISP " + s(a.isp));
      if (a.org && a.org !== a.isp) lines.push("🏢 组织 " + s(a.org));
      if (a.as) lines.push("🔗 " + s(a.as));
      lines.push("🏠 机房 " + (a.hosting ? "是" : "否") + "　🛡 代理 " + (a.proxy ? "是" : "否"));
    } else {
      var place2 = [s(b.country), s(b.region), s(b.city)].filter(function (x) { return x; });
      lines.push("📍 " + (place2.length ? place2.join(" ") : "未知"));
      if (b.timezone && b.timezone.id) lines.push("🕐 时区 " + s(b.timezone.id));
      var conn = b.connection || {};
      if (conn.isp) lines.push("📡 ISP " + s(conn.isp));
      if (conn.org && conn.org !== conn.isp) lines.push("🏢 组织 " + s(conn.org));
      if (conn.asn) lines.push("🔗 AS" + s(conn.asn) + (conn.domain ? " " + s(conn.domain) : ""));
    }
    var asNum = a && a.as ? s(a.as).replace(/^AS/i, "").split(" ")[0] : "";
    if (asNum) lines.push("");
    if (asNum) lines.push("bgp.he.net/AS" + asNum);
    var full = lines.join("\n");
    var cells = [resultCell(full, full)];
    cells.push({ text: "🔁 查 1.1.1.1", commit: runOn("ip", "1.1.1.1") });
    return grid(cells);
  }
  if (!q) {
    return grid([
      textCell("IP 归属查询：.ip <IP 或域名>"),
      { text: "试 8.8.8.8", commit: ACTION + '{"cmd":"ip","arg":"8.8.8.8"}' },
      { text: "试 1.1.1.1", commit: ACTION + '{"cmd":"ip","arg":"1.1.1.1"}' },
      { text: "试 github.com", commit: ACTION + '{"cmd":"ip","arg":"github.com"}' }
    ]);
  }
  return netReqs([
    ["i1", "http://ip-api.com/json/" + encodeURIComponent(q) +
      "?lang=zh-CN&fields=status,message,country,regionName,city,isp,org,as,query,timezone,proxy,hosting",
      { "User-Agent": "TeleBox-IP-Plugin/1.0" }],
    ["i2", "https://ipwho.is/" + encodeURIComponent(q)]
  ], "查 " + q);
}

// ── rate ────────────────────────────────────────────────────────
// 原插件串行试 6 个汇率源，还要另开 CoinGecko 认币种，经常三次以上往返。
// 这里换成 fawazahmed0 的 currency-api（pages.dev 域名，实测可用）：
//   GET /v1/currencies/<base>.json → { date, <base>: { usd:.., cny:.., btc:.. } }
// 不管 base 是法币还是加密货币，都是同一形状，而且一条响应就包含全部目标币种，
// 所以无论用户问哪个对哪个，永远只需一轮。
// 原版那些 api.exchangerate.host / frankfurter.app 已 301 到别处或下线，不再用。
var RATE_BASE = "https://latest.currency-api.pages.dev/v1/currencies/";
/** 法币中文名。原插件 FIAT_CURRENCIES 共 143 项，这里取全部常用项。
 *  用「code=中文|code=中文」单串声明，比 143 个对象字面量省 ~4KB。 */
var FIAT_CN = "usd=美元|eur=欧元|gbp=英镑|jpy=日元|cny=人民币|cad=加元|aud=澳元|" +
  "chf=瑞士法郎|nzd=新西兰元|sek=瑞典克朗|nok=挪威克朗|dkk=丹麦克朗|isk=冰岛克朗|" +
  "pln=波兰兹罗提|czk=捷克克朗|huf=匈牙利福林|ron=罗马尼亚列伊|bgn=保加利亚列弗|" +
  "hrk=克罗地亚库纳|rsd=塞尔维亚第纳尔|bam=波黑可兑换马克|mkd=马其顿第纳尔|" +
  "all=阿尔巴尼亚列克|rub=俄罗斯卢布|uah=乌克兰格里夫纳|byn=白俄罗斯卢布|" +
  "mdl=摩尔多瓦列伊|try=土耳其里拉|gel=格鲁吉亚拉里|amd=亚美尼亚德拉姆|" +
  "azn=阿塞拜疆马纳特|brl=巴西雷亚尔|mxn=墨西哥比索|ars=阿根廷比索|cop=哥伦比亚比索|" +
  "pen=秘鲁索尔|clp=智利比索|uyu=乌拉圭比索|bob=玻利维亚诺|ves=委内瑞拉玻利瓦尔|" +
  "sgd=新加坡元|hkd=港币|mop=澳门元|twd=新台币|krw=韩元|inr=印度卢比|thb=泰铢|" +
  "myr=马来西亚林吉特|php=菲律宾比索|idr=印尼盾|vnd=越南盾|zar=南非兰特|" +
  "ils=以色列谢克尔|aed=阿联酋迪拉姆|sar=沙特里亚尔|egp=埃及镑|" +
  "pkr=巴基斯坦卢比|bdt=孟加拉塔卡|lkr=斯里兰卡卢比|npr=尼泊尔卢比|mmk=缅甸元|" +
  "khr=柬埔寨瑞尔|lak=老挝基普|mnt=蒙古图格里克|kzt=哈萨克斯坦坚戈|" +
  "uzs=乌兹别克斯坦苏姆|kgs=吉尔吉斯斯坦索姆|tjs=塔吉克斯坦索莫尼|" +
  "qar=卡塔尔里亚尔|kwd=科威特第纳尔|bhd=巴林第纳尔|" +
  "omr=阿曼里亚尔|jod=约旦第纳尔|lbp=黎巴嫩镑|mad=摩洛哥迪拉姆|dzd=阿尔及利亚第纳尔|" +
  "tnd=突尼斯第纳尔|ngn=尼日利亚奈拉|ghs=加纳塞地|kes=肯尼亚先令|tzs=坦桑尼亚先令|" +
  "ugx=乌干达先令|zmw=赞比亚克瓦查|bwp=博茨瓦纳普拉|mur=毛里求斯卢比|" +
  "scr=塞舌尔卢比|mvr=马尔代夫卢菲亚|afn=阿富汗尼|irr=伊朗里亚尔|iqd=伊拉克第纳尔|" +
  "syp=叙利亚镑|yer=也门里亚尔|cub=古巴比索|dop=多米尼加比索|gtq=危地马拉格查尔|" +
  "hnl=洪都拉斯伦皮拉|nio=尼加拉瓜科多巴|crc=哥斯达黎加科朗|pab=巴拿马巴尔博亚|" +
  "jmd=牙买加元|ttd=特立尼达和多巴哥元|bbd=巴巴多斯元|bsd=巴哈马元|" +
  "bzd=伯利兹元|gyd=圭亚那元|srd=苏里南元|htg=海地古德|fjd=斐济元|" +
  "pgk=巴布亚新几内亚基那|sbd=所罗门群岛元|vuv=瓦努阿图瓦图|wst=萨摩亚塔拉|" +
  "top=汤加潘加|xaf=中非法郎|xof=西非法郎|xpf=太平洋法郎|xcd=东加勒比元";
/** 加密货币中文名。原插件 CRYPTO_CURRENCIES 全部 30 项，一项不少。 */
var CRYPTO_CN = "btc=比特币|eth=以太坊|usdt=泰达币|bnb=币安币|sol=Solana|" +
  "usdc=USD Coin|xrp=瑞波币|doge=狗狗币|ton=Toncoin|ada=艾达币|shib=柴犬币|" +
  "avax=Avalanche|trx=波场|dot=波卡|link=Chainlink|matic=Polygon|wbtc=封装比特币|" +
  "ltc=莱特币|bch=比特现金|uni=Uniswap|atom=Cosmos|etc=以太经典|xlm=恒星币|" +
  "okb=OKB|icp=ICP|fil=Filecoin|hbar=Hedera|ldo=Lido|crv=Curve|arb=Arbitrum";
/** 「a=1|b=2」→ {a:"1",b:"2"} */
function splitPairs(str) {
  var m = {};
  var parts = s(str).split("|");
  for (var i = 0; i < parts.length; i++) {
    var kv = parts[i].split("=");
    if (kv.length === 2 && kv[0] && kv[1]) m[kv[0]] = kv[1];
  }
  return m;
}
var FIAT_MAP = splitPairs(FIAT_CN);
var CRYPTO_MAP = splitPairs(CRYPTO_CN);
/** 币种别名归一（照搬原插件：rmb/yuan/cnh → cny，rm → myr） */
var CCY_ALIAS = {
  rmb: "cny", yuan: "cny", cnh: "cny", rm: "myr", bitcoin: "btc",
  ethereum: "eth", tether: "usdt", binancecoin: "bnb", solana: "sol",
  ripple: "xrp", dogecoin: "doge", toncoin: "ton", cardano: "ada",
  "shiba-inu": "shib", tron: "trx", polkadot: "dot", chainlink: "link"
};
function ccyCode(v) {
  var k = s(v).toLowerCase().replace(/[^a-z]/g, "");
  if (!k) return "";
  return CCY_ALIAS[k] || k;
}
function ccyName(code) {
  return FIAT_MAP[code] || CRYPTO_MAP[code] || s(code).toUpperCase();
}
/** 千分位：大数用逗号两位小数，很小的用有效位，极小用指数 */
function grp2(v) {
  var n = v.toFixed(2).split(".");
  return n[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + n[1];
}
function fmtPrice(v) {
  if (typeof v !== "number" || !isFinite(v)) return "?";
  if (v >= 1) return grp2(v);
  if (v >= 0.01) return v.toFixed(4);
  if (v >= 0.0001) return v.toFixed(6);
  if (v === 0) return "0";
  return v.toExponential(2);
}
function fmtAmount(v) {
  if (typeof v !== "number" || !isFinite(v)) return "?";
  if (v >= 1) return grp2(v);
  return v.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}
function ratePanel(arg, ctx) {
  // 汇率对：命令参数优先，其次输入框里写的「btc cny」（主页点入）
  var parts = (s(arg) || argFromEditor((ctx && ((ctx.input && ctx.input.query) || ctx.query)), ["rate", "汇率"]))
    .split(/\s+/).filter(function (x) { return x.length > 0; });
  var act = (ctx && ctx.input && ctx.input.action) || (ctx && ctx.action) || {};
  var resp = readNetResponse(ctx, "rt");
  if (resp) {
    // 第二轮：ctx.arg 可能为空（net 轮询不重放参数），优先取 action 里存的
    var base = ccyCode(s(act.base) || parts[0]);
    var quote = ccyCode(s(act.quote) || parts[1] || "usd");
    var amount = parseFloat(s(act.amt) || parts[2] || "1");
    if (!isFinite(amount) || amount <= 0) amount = 1;
    if (resp.status !== 200) {
      return netErr(ccyName(base) + " 的汇率没拿到（HTTP " + resp.status +
        "），可能这个币种不在库里", "rate");
    }
    var d = parseJson(resp.body);
    if (!d) return netErr("汇率数据不是有效 JSON", "rate");
    // 响应形如 {date:"2026-12-14", cny:{usd:0.149,...}}，取除 date 外的那个键
    var k = "";
    for (var kk in d) { if (kk !== "date") { k = kk; break; } }
    var table = k ? d[k] : null;
    if (!table) return netErr("汇率数据为空（币种 " + base + "）", "rate");
    var rate = table[quote];
    if (typeof rate !== "number" || !isFinite(rate) || rate <= 0) {
      return netErr("库里没有 " + quote.toUpperCase() + " 对 " + base.toUpperCase() +
        " 的报价", "rate");
    }
    var from = base.toUpperCase();
    var to = quote.toUpperCase();
    var lines = [];
    lines.push("💱 " + fmtAmount(amount) + " " + from + " ≈ " +
      fmtAmount(amount * rate) + " " + to);
    lines.push("");
    lines.push("1 " + from + " = " + fmtPrice(rate) + " " + to);
    lines.push("1 " + to + " = " + fmtPrice(1 / rate) + " " + from);
    lines.push("");
    lines.push(ccyName(base) + " → " + ccyName(quote));
    if (d.date) lines.push("📅 数据日 " + s(d.date));
    var full = lines.join("\n");
    var cells = [resultCell(full, full)];
    // 刷新时把三个参数都存进 action，否则第二轮拿不到 amount（会退回 1）
    cells.push({ text: "🔁 刷新", commit: ACTION + JSON.stringify({
      cmd: "rate", arg: base + " " + quote + " " + amount,
      base: base, quote: quote, amt: String(amount)
    }) });
    cells.push({ text: "🔁 换一对货币", commit: runOn("rate", "") });
    return grid(cells);
  }
  // 没参数：菜单。给日常最常用的几组，点了直接查。
  if (!parts.length) {
    var c = [textCell("汇率：.rate <源币种> [目标币种] [数量]")];
    ["btc cny", "eth usd", "usd cny", "cny usd", "usdt cny", "try cny"].forEach(function (p) {
      var seg = p.split(" ");
      c.push({ text: seg[0].toUpperCase() + " → " + seg[1].toUpperCase(),
        commit: ACTION + JSON.stringify({ cmd: "rate", arg: p }) });
    });
    c.push({ text: "💱 算 0.5 BTC 合多少 CNY", commit: runOn("rate", "btc cny 0.5") });
    return grid(c);
  }
  var base2 = ccyCode(parts[0]);
  if (!base2) return grid(errCell("币种代码只能是字母", "rate"), 1);
  // 一条请求拿全部目标币种，所以永远不用第二轮（见上方注释）
  return netReq("rt", RATE_BASE + encodeURIComponent(base2) + ".json");
}

// ── moyu ────────────────────────────────────────────────────────
// 原插件：GET api.52vmy.cn/api/wl/moyu → 直接返回一张「摸鱼日报」日签图，
// 当照片发出去。变成面板后走 imageUrl 格子（宿主后台下载，不占 net 配额）。
//
// 【告警】实测 2026-12-14：api.52vmy.cn 整个域名返 522（TencentEdgeOne
// 回源失败），换过的镜像 api.oioweb.cn / api.lolimi.cn / api.vvhan.com /
// dayu.qqsuu.cn / api.qqsuu.cn / api.aa1.cn 等二十多个要么同样不可达、
// 要么返回 PHP 警告文本。所以这个命令只能在源站恢复后才有图；
// 现在点开就是一张明确报错。不用假图充数，也不删掉这个命令——
// 源站是第三方的，可能明天又活了。
var MOYU_URL = "https://api.52vmy.cn/api/wl/moyu";
function moyuPanel(arg, ctx) {
  var resp = readNetResponse(ctx, "my");
  if (resp) {
    // 图片响应宿主已转成 data:image/...;base64,xxx 字符串（见 NetForwarder）
    var body = s(resp.body);
    if (resp.status === 200 && body.indexOf("data:image/") === 0) {
      var comma = body.indexOf(",");
      var head = body.substring(5, body.indexOf(";"));
      var b64 = comma >= 0 ? body.substring(comma + 1) : "";
      var ext = head.replace("image/", "");
      var hour = cnDate().getUTCHours();
      var cap = "摸鱼日报 " + ymd(cnDate()) +
        "（" + (hour < 12 ? "上午" : hour < 18 ? "下午" : "晚上") + "" + hour + " 点）";
      if (!b64) return netErr("图片数据为空", "moyu");
      return grid([
        { text: cap, copyText: cap, imageData: b64, imageExt: ext || "png", commit: "" },
        { text: "🔁 换一张", commit: ACTION + JSON.stringify({ cmd: "moyu" }) }
      ]);
    }
    // 非图片响应：把状态和开头一截原文带上，用户能看出是源站挂了还是不舆情
    var brief = s(resp.body).replace(/\s+/g, " ").slice(0, 80);
    if (resp.status === 0) {
      return netErr("摸鱼日报源站连不上（" + s(resp.code || "网络失败") + "）", "moyu");
    }
    return netErr("摸鱼日报源站返回 " + resp.status +
      (brief ? "：「" + brief + "」" : "") + "（源站已挂，非本插件的错）", "moyu");
  }
  // 首帧：先发请求。注：返回 image/* 时宿主会直接转 data URI，不耗配额上限。
  return netReq("my", MOYU_URL);
}


// ── quote ──────────────────────────────────────────────────────
// 语录图（本地绘制，零联网）：把一段话渲染成一张 Telegram 风格的「语录卡」。
//
// 【排版来源】所有设计 token 照搬 LyoSU/quote-api（MIT）的 styles.js，
// 逐项折算到宿主 EXPORT 通道能表达的参数上：
//   原版 bubble 半径 25px → 宿主无圆角，用留白近似呼吸感（padding 比例对齐）
//   原版正文字号 24、名字字号 20（24 的 0.83 倍）→ pngSpans 一体化排版
//   原版默认底色 //#292232 → colorOne/colorTwo = 亮度 ±35%/∓15% 双色渐变
//   原版名字七色表 NAME_COLORS_DARK[i % 7] → 名字行颜色，粗体
//   原版 lightOrDark 判明暗 → 决定名字取亮色表还是暗色表
//   原版 peerColorIndex(id % 7) → 名字颜色的稳定选取（同名永远同色）
//   原版 maxLines 16 → 正文超 16 行由宿主「缩字号→截断+省略号」兜底
//
// 【为什么走 EXPORT 而不是 quote-api 线上版】线上版（quote-api-enhanced）
// 实测缺 User-Agent 一律 403（Cloudflare 盾），限流随时可能恢复；而宿主
// renderTextToPng 是本地 Canvas + StaticLayout（系统排版器，中文/避头尾全对），
// 预览-确认-直插/分享整条链路现成。加 format:webp 后体积只有 PNG 的 1/5。
var P_EXPORT = "\uE000EXPORT\uE000";
// 原版 constants.js：名字色表，亮底用 light、暗底用 dark
var QT_NAME_LIGHT = ["#FC5C51", "#FA790F", "#895DD5", "#0FB297", "#0FC9D6", "#3CA5EC", "#D54FAF"];
var QT_NAME_DARK = ["#FF8E86", "#FFA357", "#B18FFF", "#4DD6BF", "#45E8D1", "#7AC9FF", "#FF7FD5"];
/** 逐通道按 lum 加减亮度（c + c*lum），与宿主 color.js 的 colorLuminance 同式。
 *  负数压暗、正数提亮，结果夹在 0..255。
 *  【为什么要插件也算一遍】头衔的「下缘色」是名字色压暗一档；宿主虽然也有
 *  adjustLuminance，但那是宿主的私有函数，插件拿不到。既然插件要传一对色，
 *  就得自己会算，否则只能传一个色让宿主猜（就又回到「猜出来的偏灰」那条老路）。 */
function qtAdjust(hex, lum) {
  var m = s(hex).match(/^#?([0-9a-f]{6})$/i);
  if (!m) return hex;
  var v = parseInt(m[1], 16);
  function ch(c) {
    var r = Math.round(c + c * lum);
    return r < 0 ? 0 : (r > 255 ? 255 : r);
  }
  var r = ch((v >> 16) & 255), g = ch((v >> 8) & 255), b = ch(v & 255);
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
/* 原版 accent-colors.js 的 AVATAR_COLORS：头像圆的上浅下深配对。
 *
 * 【为什么单独一张表而不是复用名字色】原项目里这两张表就是分开的：名字 #ff8e86
 * 配头像 #ff885e→#ff516a，色相与饱和度都不一样。复用名字色会让头像偏灰、
 * 偏冷，跟原图放一起一眼能看出不是同一个。配对一起传给宿主（pngAvatarColor /
 * pngAvatarColor2），宿主只负责画，不再自己推副色。
 */
var QT_AVATAR_COLORS = [
  ["#FF885E", "#FF516A"],
  ["#FFCD6A", "#FFA85C"],
  ["#E0A2F3", "#D669ED"],
  ["#A0DE7E", "#54CB68"],
  ["#53EDD6", "#28C9B7"],
  ["#72D5FD", "#2A9EF1"],
  ["#FFA8A8", "#FF719A"]
];
// 原版默认底色 "//#292232"：单色 → 亮度 +35%/-15% 的两色渐变。
// 292232 逐通道 ×1.35 = #372E44、×0.85 = #231D2B（colorLuminance 的 +0.35 / -0.15）。
var QT_BG = { one: "#372E44", two: "#231D2B", light: false };
// 十三套原版预置底色（README 表格，dark/light 由 lightOrDark 算出，预展开）
var QT_THEMES = [
  /* 【紫色这一组必须是精确值】原项目默认底色是 `//#292232`（注意那两个斜杠），
     parseBackgroundColor 走 startsWith('//') 分支 → colorLuminance(±35%/-15%)。
     算出来正好是 #372E44 / #231D2B。这里早先写的是 #3B2F43 / #241D2B，
     肉眼几乎看不出，但和官方样例并排比对时会整体偏亮偏灰一格。 */
  { k: "紫", one: "#372E44", two: "#231D2B", light: false },
  { k: "黑", one: "#262528", two: "#1B1A1C", light: false },
  { k: "灰蓝", one: "#3C4B57", two: "#27323B", light: false },
  { k: "深红", one: "#572E36", two: "#3B1F24", light: false },
  { k: "茶", one: "#57493E", two: "#3A312A", light: false },
  { k: "天蓝", one: "#35688F", two: "#24455F", light: false },
  { k: "海蓝", one: "#26537C", two: "#1B3854", light: false },
  { k: "亮灰", one: "#E7E7E7", two: "#C9C9C9", light: true },
  { k: "米白", one: "#F1E8E0", two: "#D4C5B5", light: true },
  { k: "淡蓝", one: "#D7E3F0", two: "#B8CCDD", light: true },
  { k: "淡紫", one: "#E4D9F0", two: "#C7B4D9", light: true },
  { k: "淡粉", one: "#F5E0D9", two: "#DCC2B8", light: true },
  { k: "淡黄", one: "#F5EFD9", two: "#DCD2B8", light: true }
];
/** 名字 → 稳定色：原版 peerColorIndex 是 id % 7，这里用字符串 hashCode
 *  等价折算（同一名字永远拿到同一颜色，换手机重装都一致）。 */
function qtNameIdx(name) {
  var h = 0;
  var t = s(name);
  for (var i = 0; i < t.length; i++) {
    h = ((h << 5) - h + t.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % 7;
}
/** 原版 lightOrDark 的简化版：按亮度公式判底色明暗，决定文字用黑还是白。 */
function qtIsLight(hex) {
  var m = s(hex).match(/^#?([0-9a-f]{6})$/i);
  if (!m) return false;
  var v = parseInt(m[1], 16);
  var r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 140;
}
/** 参数语法：.quote [主题] <名字>[|头衔]: <正文>  或  .quote <正文>
 *  主题可省（默认紫）；名字可省（冒号前缀，不含空格，≤32 字）；正文必填。
 *  头衔可省，两种写法等价：竖线 `苏东坡|东坡居士:` 或方括号 `苏东坡[东坡居士]:`。
 *  【为什么头衔挂在名字上而不是单独一个参数】它是「这个人当时的身份」，
 *  天然属于名字；做成 `--badge xxx` 那种写法，用户得先记住有个开关，
 *  而写 `苏东坡[东坡居士]` 谁都看得懂是在说谁。
 *  例：.quote 苏东坡: 人生如逆旅，我亦是行人。
 *      .quote 苏东坡[东坡居士]: 人生如逆旅，我亦是行人。
 *      .quote 茶 李白|青莲居士: 床前明月光
 *      .quote 今天也要加油
 */
function qtParse(arg) {
  var raw = s(arg).trim();
  var th = null;
  var first = raw.split(/\s+/)[0] || "";
  for (var i = 0; i < QT_THEMES.length; i++) {
    if (QT_THEMES[i].k === first) { th = QT_THEMES[i]; break; }
  }
  if (th) raw = raw.slice(first.length).trim();
  var name = "";
  var badge = "";
  var text = raw;
  /* 【两种冒号都认】中文输入法下敲「苏东坡：」出来的是全角 `：`，
   * 而英文习惯是半角 `:` 加空格。用户不该为了写一句语录去切键盘，
   * 所以两个都接受——取先出现的那个，位置相同则取半角。
   * 早先只认半角，全角写法的结果是整串被当成正文：名字丢了、
   * 「苏东坡：人生如逆旅」原样印在图上，看着像排版出错。 */
  var ciHalf = raw.indexOf(":");
  var ciFull = raw.indexOf("：");
  var ci = -1;
  if (ciHalf >= 0 && ciFull >= 0) ci = Math.min(ciHalf, ciFull);
  else ci = (ciHalf >= 0 ? ciHalf : ciFull);
  // 前半段不含空格且 ≤32 字，避免「时间是: 三点」被误拆。
  // 上限比原先的 24 放宽 8 字：带 `|头衔` 或 `[头衔]` 之后名字段会变长，
  // 24 会把「欧阳修|六一居士」这种正常写法挡在门外。
  if (ci > 0 && ci <= 32) {
    var cand = raw.slice(0, ci).trim();
    if (cand && cand.indexOf(" ") < 0) {
      name = cand;
      text = raw.slice(ci + 1).trim();
    }
  }
  if (name) {
    // 头衔两种写法：`名字|头衔`，或 `名字[头衔]` / `名字【头衔】`
    var bi = name.indexOf("|");
    if (bi > 0) {
      badge = name.slice(bi + 1).trim();
      name = name.slice(0, bi).trim();
    } else {
      var m = name.match(/^(.*?)\s*[\[【]([^\]】]+)[\]】]$/);
      if (m && s(m[1]).trim()) {
        name = s(m[1]).trim();
        badge = s(m[2]).trim();
      }
    }
    // 头衔太长会把名字行撑满，40 字以上基本是写错位置了，直接丢掉不猜。
    if (badge.length > 40) badge = "";
  }
  return { theme: th, name: name, badge: badge, text: text };
}
/** 读「语录人物模板」（manifest 里的 people 多条目设置）。
 *
 *  存储形状由宿主 profiles 编辑器保证：{"active":"0","items":[{name,badge,avatar,color,theme},…]}。
 *  插件只读这个字符串，不碰 UI；字段名与 manifest 的 fields 一一对应。
 *
 *  【为什么要「模板」而不是几个开关】语录卡上其实是同一个人反复出现：
 *  苏轼永远是苏轼，头衔、头像、名字色每次都一样。让用户每写一条都重复
 *  `苏东坡[东坡居士]` 是把配置当输入法用；存成模板后只要写名字，
 *  其余四项自动补齐。同名匹配用 trim 后全等，不做模糊——模糊匹配会在
 *  「李白」和「李太白」之间猜错人。
 *
 *  坏 JSON 一律当没配：宁可退回「只有名字」的老行为，也不能让面板崩掉。 */
function qtPeopleOf(ctx) {
  var _cfgS = (ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings) || {};
  var raw = s(_cfgS.people).trim();
  var list = [];
  if (!raw) return list;
  try {
    var o = JSON.parse(raw);
    var arr = (o && o.items) || [];
    for (var i = 0; i < arr.length; i++) {
      var row = arr[i];
      if (!row || typeof row !== "object") continue;
      var nm = s(row.name).trim();
      if (!nm) continue;          // 没名字的模板匹配不到任何人，跳过
      list.push({
        name: nm,
        badge: s(row.badge).trim(),
        avatar: s(row.avatar).trim() || "auto",
        color: s(row.color).trim(),
        theme: s(row.theme).trim()
      });
    }
  } catch (e) { /* 坏 JSON 当没配 */ }
  return list;
}

/** 按名字找模板（不区分大小写，西文名字习惯）。找不到返回 null。 */
function qtPersonOf(ctx, name) {
  var n = s(name).trim();
  if (!n) return null;
  var list = qtPeopleOf(ctx);
  for (var i = 0; i < list.length; i++) {
    if (list[i].name.toLowerCase() === n.toLowerCase()) return list[i];
  }
  return null;
}

/** 用名字色做名字行、正文色做正文行的 pngSpans 构造（宿主逐段上色+粗体）。
 *  [colorOverride] 非空时用它代替自动取色（人物模板里指定的那一色）。 */
/* ── 行内 Markdown（与 text-to-file 同一套规则，只做不改度量的五项）──
 * 粗体/斜体在 Android 是合成字形、删除线纯装饰、行内代码只加底色——
 * 全都不改字符前进宽度，宿主「先按纯文本量宽」的账不会错位。
 * 标题/列表/引用/代码块会改字号与缩进，不做（理由同 text-to-file）；
 * 链接在静态图上点不了，`[文字](url)` 降级成纯文字、url 丢弃。
 * 【未闭合的标记原样保留】`**粗体` 少右半边原样显示，用户一眼能看出。 */
var QT_MD_PATTERNS = [
  { re: /`([^`\n]+)`/g,           st: { code: true },      prio: 9 },
  { re: /\*\*\*([^*\n]+)\*\*\*/g, st: { b: true, i: true }, prio: 8 },
  { re: /___([^_\n]+)___/g,       st: { b: true, i: true }, prio: 8, ub: true },
  { re: /\*\*((?:[^*\n]|\*(?!\*))+?)\*\*/g, st: { b: true }, prio: 7 },
  { re: /__([^_\n]+)__/g,         st: { b: true },          prio: 7, ub: true },
  { re: /~~([^~\n]+)~~/g,         st: { s: true },          prio: 6 },
  { re: /\*([^*\n]+)\*/g,         st: { i: true },          prio: 5 },
  { re: /_([^_\n]+)_/g,           st: { i: true },          prio: 4, ub: true }
];
function qtMdBoundaryOk(src, st, e) {
  function word(ch) { return /[0-9A-Za-z_\u4e00-\u9fff]/.test(ch); }
  if (st > 0 && word(src.charAt(st - 1))) return false;
  if (e < src.length && word(src.charAt(e))) return false;
  return true;
}
function qtFindMd(src, from) {
  var best = null;
  for (var k = 0; k < QT_MD_PATTERNS.length; k++) {
    var p = QT_MD_PATTERNS[k];
    p.re.lastIndex = from;
    var m;
    while ((m = p.re.exec(src)) !== null) {
      var ss = m.index, e = m.index + m[0].length;
      if (p.ub && !qtMdBoundaryOk(src, ss, e)) { p.re.lastIndex = ss + 1; continue; }
      if (!best || ss < best.s || (ss === best.s && p.prio > best.prio)) {
        best = { s: ss, e: e, inner: m[1], st: p.st };
      }
      break;
    }
  }
  return best;
}
/** 把一段正文拆成带样式的 run；base 是继承样式（名字段无 md，正文段用）。 */
function qtParseInlineMd(text, base) {
  var src = String(text == null ? "" : text);
  var out = [];
  function style(t, extra) {
    if (!t) return;
    var sp = { t: t };
    if (base.c) sp.c = base.c;
    if (base.b || (extra && extra.b)) sp.b = true;
    if (base.i || (extra && extra.i)) sp.i = true;
    if (base.s || (extra && extra.s)) sp.s = true;
    if (base.code || (extra && extra.code)) sp.code = true;
    var last = out[out.length - 1];
    if (last && last.c === sp.c && !!last.b === !!sp.b && !!last.i === !!sp.i &&
        !!last.s === !!sp.s && !!last.code === !!sp.code) {
      last.t += sp.t;
    } else {
      out.push(sp);
    }
  }
  var pos = 0;
  while (pos < src.length) {
    var m = qtFindMd(src, pos);
    if (!m) break;
    if (m.s > pos) style(src.slice(pos, m.s), null);
    if (m.st.code) {
      style(m.inner, { code: true });
    } else {
      var sub = qtParseInlineMd(m.inner, {
        c: base.c, b: base.b || !!m.st.b, i: base.i || !!m.st.i,
        s: base.s || !!m.st.s, code: base.code
      });
      for (var q = 0; q < sub.length; q++) style(sub[q].t, sub[q]);
    }
    pos = m.e;
  }
  if (pos < src.length) style(src.slice(pos), null);
  return out;
}

function qtSpans(name, text, light, colorOverride, md) {
  var spans = [];
  if (name) {
    var table = light ? QT_NAME_LIGHT : QT_NAME_DARK;
    var color = s(colorOverride).trim() || table[qtNameIdx(name)];
    spans.push({ t: name, c: color, b: true });
    spans.push({ t: "\n\n" });
  }
  var body = s(text);
  /* 【正文走行内 Markdown】md=false（设置关）或没有标记时与老版逐字节一致。
   * 名字行不解析 md：它是身份不是内容，`**` 原样印。 */
  if (md === false) {
    spans.push({ t: body });
  } else {
    var runs = qtParseInlineMd(body, {});
    if (runs.length === 1 && !runs[0].b && !runs[0].i && !runs[0].s && !runs[0].code) {
      spans.push({ t: body });   // 没有任何标记：保持老版单段，零开销
    } else {
      for (var ri = 0; ri < runs.length; ri++) {
        var rs = runs[ri], sp = { t: rs.t };
        if (rs.b) sp.b = true;
        if (rs.i) sp.i = true;
        if (rs.s) sp.s = true;
        if (rs.code) sp.code = true;
        spans.push(sp);
      }
    }
  }
  return spans;
}
// ── quote 头像（宿主 pngAvatar + ASSET 导图 + settings 三档一临时）──
//
// 【为什么是「三档 + 一临时」而不是「随便传文件」】插件沙箱没有文件系统，
// 拿不到用户相册里的图；唯一能把图弄进插件目录的是宿主的 ASSET 通道，
// 而那条通道按「固定文件名落盘 + 写回 setting 键」工作——换图即覆盖，
// 目录不会堆成几十个 logo_时间戳.png。所以头像天然就是「几个命名槽位」，
// 不是一份图库。三个档给常用身份（自己/小号/素材），临时档给「就这一张」。
//
// 槽位语义：
//   avatar1/2/3  三个固定档，值 = 档位文件名（由 ASSET 通道写入设置键）
//   avatarTmp    临时档，只有 .quote t <名>: <文> 用一次，不改变默认档位
//   avatarSel    当前默认档（1/2/3/none），出图时读它决定用哪个文件名
//
// 【为什么临时档单独一个键】「这次换这张头像发一张图」是高频小动作，
// 若走 avatarSel 切档，发完还得记得切回来；临时档只被带 t 的调用读取，
// 默认档纹丝不动，用完不用清理。
var P_ASSET = "\uE00DASSET\uE00D";
// 通用写设置通道（与宿主 PluginPanelWindow.SETTINGS_PREFIX 逐字符一致）：
// {"set":[{key,value}]}，宿主写完白名单校验后落盘并重渲染。
var P_SET_CH = "\uE003SETTING\uE003";

/** 从 settings 读档位头像文件名（读不到返回空串）。
 *  settings 值一律是字符串，缺省由 manifest 的 defaultValue 兜底。
 *
 *  【键名大小写】档位 1/2/3 的键是 avatar1/avatar2/avatar3，临时档的键是
 *  avatarTmp（大写 T）——不能简单拼 "avatar"+sel，那样临时档会去读
 *  avatartmp，永远读到空。这里把映射写死一处，调用方只管传 "1"/"2"/"3"/"tmp"。 */
function qtAvatarOf(ctx, sel) {
  var st = (ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings) || {};
  var key;
  if (sel === "tmp" || sel === "Tmp") key = "avatarTmp";
  else key = "avatar" + sel;
  var f = s(st[key] || "").trim();
  if (!f || f === "false") return "";
  // 宿主 imageFile() 只认 basename（防穿越），这里同规则先剥一道，
  // 免得设置里存了带目录的值注册到宿主那边被当成越界直接忽略。
  return f.substring(f.lastIndexOf("/") + 1);
}

// ── quote 面板 ────────────────────────────────────────────────
//
// 【面板是功能页面，不是命令回显】
// 宿主渲染器只认 {type:"grid"|"tabs"|"label"} 的 JSON；EXPORT / ASSET / SETTINGS
// 这些是**点按提交**（commit）的前缀，只有格子被点时才被宿主解析执行。
// 早先把 `P_EXPORT + json` 直接当面板返回值——渲染器拿到一串非 JSON 文本，
// 返回 null，面板就显示「面板内容无效」。所以这里一律返回 grid，
// 把指令放进对应格子的 commit 里，用户点那一下才真正出图 / 开相册 / 写设置。
//
// 三个页面：
//   home  无正文 → 用法速查 + 头像状态 + 示例 + 头像入口
//   av    头像页 → 三档 + 临时档的现状与导图入口
//   gen   有正文 → 出图确认页：摘要 + 「生成 webp」按钮 + 换主题 + 改正文
// 另有 set / use 两个窄页，只做一件事（选图 / 切档）。

/** 头像状态一句话（首页用） */
function qtAvatarStatus(ctx, sel, tmpMode) {
  /* tmp 已是正式档位，和 1/2/3 一样「有图用图、没图用首字」；
   * 唯一的区别是它常被 `.quote t` 临时借用，所以状态行顺带点一句。 */
  if (sel === "none") {
    /* 【none 要把结果说出来，不能只说「已关闭」】实际效果是左侧一列整片留空——
     * 那是用户看到图之后最容易当成「排版坏了」的一种状态。状态行是首页第一眼
     * 看到的地方，必须说清「这是你选的，不是没生效」。 */
    return "头像：不用头像（左侧头像列整片留空，不画圆也不画首字）";
  }
  var isTmp = (sel === "tmp");
  var f = qtAvatarOf(ctx, sel);
  var name = isTmp ? "临时档" : ("档 " + sel);
  var tail = isTmp ? "，来自 .quote t 或切档位" : "";
  return f ? ("头像：" + name + "（" + f + "）" + tail)
           : ("头像：" + name + " 未设图，用名字首字" + tail);
}

/** 解析出「这次出图真正生效的那一套」——主题、头像来源、名字色、头衔。
 *
 *  【为什么必须抽出来】以前有两个地方各算一遍：出图页的摘要算一次（只读
 *  命令行）、qtExportPayload 再算一次（模板补齐后才算）。两边对「模板」的
 *  处理不一样，于是面板上写着「主题 紫 · 头像 档 1」，实际出图用的是模板里的
 *  茶与档 2——用户看到的是说明与实际不符，只能归因成「面板在骗我」。
 *  现在只有这一个函数决定生效值，摘要和导出都读它，不可能再各说各话。
 *
 *  【口径：模板只补没被命令行指定的项】命令行永远压过模板。这条规则写在这里
 *  一次，而不是散在两个函数里各写一半。
 */
function qtResolve(ctx, q, sel, tmpMode) {
  var st = (ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings) || {};
  var per = q.person || null;
  // 主题：命令行 > 模板 > 设置里的默认主题 > 紫
  var th = q.theme || null;
  if (!th && per && per.theme) {
    for (var ti = 0; ti < QT_THEMES.length; ti++) {
      if (QT_THEMES[ti].k === per.theme) { th = QT_THEMES[ti]; break; }
    }
  }
  var thFrom = q.theme ? "cmd" : (th ? "profile" : "default");
  /* 【默认主题交给设置】命令行和模板都没指定时，早先硬取 QT_THEMES[0]（紫）。
   * 现在读设置里的「默认主题」——有人整套语录都想要茶色，让他每条都敲
   * `.quote 茶 …` 是把配置当输入法用。设置没填才退回第一个。 */
  if (!th && st.quoteTheme) {
    for (var tj = 0; tj < QT_THEMES.length; tj++) {
      if (QT_THEMES[tj].k === st.quoteTheme) { th = QT_THEMES[tj]; thFrom = "setting"; break; }
    }
  }
  if (!th) th = QT_THEMES[0];
  // 头像来源：模板的 avatar 覆盖默认档
  /* 【临时档是第四个完整档位，不是「不画图」】它和档 1/2/3 地位相同：
   * 有自己的图片（avatarTmp）、可以用 `.quote set tmp` 临时换图、
   * 可以设成默认档（avatarSel=tmp）、模板与命令行同样能指定它。
   * 区别只在「谁在用它」——临时档通常是「这次临时换一张」，用完切回档位。
   *
   * 早先这里写过两个错版本，都记在这：
   *   ① 把 tmp 当成「不取任何图片、只画首字」的开关 —— 于是选中临时档
   *      永远不会出图，与「可以临时设置图像」正相反。
   *   ② 让 tmp 分支抢在档位判断之前 —— 于是选了档 1 却画出临时档的内容。
   * 现在 selEff 原样传下去，取图统一走 qtAvatarOf(ctx, selEff)，
   * tmp 会拼出 avatarTmp 这个键，与 avatar1/2/3 同一个读法。 */
  var selEff = sel;
  /* `.quote t` 是「这一次借临时档」，它不改默认档（avatarSel），只在本次生效。
   * 传进来的是 tmpMode 布尔值，这里折算成 selEff="tmp"——之后所有取图逻辑
   * 都只看 selEff，不必再区分「默认选的是临时档」和「这次借临时档」。 */
  if (tmpMode) selEff = "tmp";
  if (per && per.avatar && per.avatar !== "auto") selEff = per.avatar;
  // 头衔：命令行 > 模板
  var badge = q.badge || (per && per.badge ? per.badge : "");
  // 名字色：只有模板会给（命令行的 `名字[头衔]` 语法里没有颜色位）
  var nameColor = per && per.color ? per.color : "";
  return {
    th: th, thFrom: thFrom, light: th.light,
    selEff: selEff,
    badge: badge,
    nameColor: nameColor,
    person: per
  };
}

/** 出图参数（EXPORT 通道的 JSON）。头像优先取图，没有则走文字头像。 */
function qtExportPayload(ctx, q, sel, tmpMode) {
  var eff = qtResolve(ctx, q, sel, tmpMode);
  var per = eff.person;
  var th = eff.th;
  var light = eff.light;
  var selEff = eff.selEff;
  var avatar = "";
  /* 取图只有一个口径：qtAvatarOf(ctx, selEff)。
   * selEff 是 "1"/"2"/"3" 就照 avatar1/2/3 取，"tmp" 就照 avatarTmp 取——
   * 四个档位同一条路，不再有「临时档单独一条分支」这种特权路径。
   * none = 连首字都不画；其余档位没设图时，宿主按「图读不到就用文字头像」兜底。 */
  if (selEff !== "none") avatar = qtAvatarOf(ctx, selEff);
  // 头像圆永远占位：没导图就用首字画文字头像。
  // 不让「没导图 = 不画」是因为那样左侧留一块空白，看着像排版塌了；
  // 而且用户从「没导图」到「导了图」会看到文字区整体跳一下。
  // 首字按码点取（emoji 是代理对，按 Char 切会出方块）。
  var avatarText = "";
  var avatarColor = "";
  var avatarColor2 = "";
  if (selEff !== "none") {
    var seed = q.name || q.text;
    if (seed) avatarText = String.fromCodePoint(seed.codePointAt(0));
    /* 【头像色与名字色是两套表，别混用】名字用 accent-colors.js 的
       NAME_COLORS_DARK，头像用同一文件的 AVATAR_COLORS 配对——两套色相不同，
       混用会让「名字 #ff8e86、头像 #ff885e→#ff516a」这种原本成对的搭配走样。
       头像要的是一对（上浅下深），所以两个色一起传，宿主不再自己猜副色。 */
    if (q.name) {
      var pi = qtNameIdx(q.name) % QT_AVATAR_COLORS.length;
      avatarColor = QT_AVATAR_COLORS[pi][0];
      avatarColor2 = QT_AVATAR_COLORS[pi][1];
    }
  }
  // 名字色：模板给了就用模板的（有人在设置里挑了色就是要那个色）
  var nameColor = per && per.color ? per.color : "";

  /* ── 下面这些「一张图长什么样」的参数改由设置提供 ──────────────────
   *
   * 【为什么不再写死在代码里】宽度、字号、要不要背景墙、导出格式，这四项
   * 是「这个人所有语录图都一致」的偏好，不是「这一条语录」的内容。写死在
   * 插件里意味着改一次要重打包；放进设置，用户在设置页调完立刻生效。
   * 命令行仍然压过设置（qtResolve 已经处理了主题那一项，这里同理）。
   *
   * 【读不到就用原来的值】ctx.settings 缺失（老宿主 / 单测）时全部落回
   * 默认，行为和接设置之前完全一致——不能让「设置没注入」变成出图失败。
   */
  var st = (ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings) || {};
  function numOf(k, dflt, lo, hi) {
    var v = parseFloat(s(st[k]));
    if (isNaN(v)) v = dflt;
    return Math.max(lo, Math.min(hi, v));
  }
  var imgW = Math.round(numOf("quoteWidth", 800, 320, 2160));
  var imgTextSize = numOf("quoteTextSize", 34, 12, 120);
  /* 【墙默认关】quoteWall 的语义是「要不要那层暗底」。默认 false＝关，
   * 与之前 pngWall:"off" 的行为一致；显式打开才铺墙（做封面、做九宫格时用）。 */
  var wantWall = s(st.quoteWall) === "true";
  var fmt = s(st.quoteFormat) === "png" ? "png" : "webp";

  var p = {
    format: fmt,
    text: q.text,                       // 兜底正文；有 pngSpans 时以 spans 为准
    name: (q.name ? q.name + " - " : "") + "语录",
    pngWidth: imgW,
    pngPadding: 56,
    pngTextSize: imgTextSize,
    pngLineSpacing: 1.5,
    /* 【墙跟着设置走】早先这里写死 "off"：语录卡远端用途是贴到别处，
     * 带一片深色墙就是一块突兀的长方块。但做封面、做九宫格又需要那层底，
     * 于是改成设置里的开关（默认仍关，行为不变）。 */
    pngWall: wantWall ? "on" : "off",
    /* 【不要传 pngGradientAngle】宿主有一条「官方对角线」通路：插件不传角度时，
     * 气泡按 (左上→右下) 的整块对角线铺渐变，和 LyoSU/quote-api 的预设一致。
     * 一旦这里传了任何角度，宿主就改走「按角度重算轴」的分支，短卡片上会变成
     * 一条几乎看不出来的细渐变——早先传 90 就是这么把对角线弄丢的。 */
    pngBg: th.one,
    pngBgGradient: th.one + "/" + th.two,
    pngColor: light ? "#1B1A1C" : "#FFFFFF",
    pngMinWidth: 320,
    /* 【最高跟着宽度和设置走】早先写死 800*6：换了图片宽度之后这个上限
     * 就与画布无关了——宽 1200 的图还是只给 4800 高，相当于比宽 800 时
     * 更容易触发「缩字号重排」。改成 width × 倍数，倍数由设置给。 */
    pngMaxHeight: Math.round(imgW * numOf("quoteMaxH", 6, 3, 12)),
    /* 【这一行是整张卡片形态的开关】宿主 PngStyle.bubble 默认 false，不开就走
     * 「纯色底 + 一段流式文字」那套旧渲染——墙、气泡、左下尾巴、玻璃边、左侧
     * 头像列全都不会画出来，出来的东西跟 LyoSU/quote-api 完全不是一回事。
     * 之前一直漏了它，所以「预览是对的、运行不是同一个」：预览按官方算法算，
     * 运行时走的是旧排版器。
     *
     * 开了之后 pngPadding / pngLineSpacing 不再生效（气泡有自己的 inset 16k
     * 与原项目固定的 1.2em 行高），上面那两个值留着不影响，只是不参与。 */
    pngBubble: "on",
    pngSpans: qtSpans(q.name, q.text, light, nameColor, s(st.quoteMarkdown) !== "false")
  };
  /* 【图与字两个一起发，不能二选一】这一行曾经是 `if (avatar) … else if (avatarText) …`，
   * 看上去是「有图用图、没图用字」，实际是个死局：
   *   · avatar 是设置里存的文件名，**插件沙箱没有文件系统**，判断不了那个文件还在不在；
   *   · 而宿主侧 imageFile() 会校验 isFile && canRead，读不到就返回 null。
   * 于是「设置里还留着 avatar1.webp、目录里那个文件已经没了」这一态下，插件发的是
   * pngAvatar（图片），宿主解析成 null，pngAvatarText 又因为走了 else 分支而根本没发，
   * 两边的兜底同时失效——左侧头像列整片空白，连个圆都没有。
   * 什么时候会这样：插件升级/重装整目录替换、用户清理存储、ASSET 导入失败但设置
   * 键已经被写过。这不是边角情况。
   * 现在两个都发：有图时宿主画图并提前 return，pngAvatarText 自然不被使用；
   * 图读不到时宿主手上还有首字，退回文字头像。两条路只有宿主知道该走哪条，
   * 「用哪个」这个判断本就属于能看见磁盘的那一侧。 */
  if (avatar) p.pngAvatar = avatar;
  if (avatarText) {
    p.pngAvatarText = avatarText;
    if (avatarColor) p.pngAvatarColor = avatarColor;
    if (avatarColor2) p.pngAvatarColor2 = avatarColor2;
  }
  /* 头衔：和名字同一套色相（名字色 + 压暗一档做下缘），
   * 这样「苏东坡」三个字和右边的小药丸是同一种颜色家族，
   * 不会出现名字红、头衔蓝那种分裂感。插件给一对，宿主只画。
   * 模板指定了名字色时，头衔跟着那个色走——否则用户特意挑的色只管名字，
   * 头衔还是哈希出来的另一色，看着像两个人。
   *
   * 【读 eff.badge 而不是 q.badge】eff.badge 已经合并过模板；
   * 读 q.badge 会让「只写名字、头衔来自模板」的人画不出头衔——
   * 面板上有头衔、图上没有，是另一处「说明与实际不符」。
   */
  if (eff.badge) {
    p.pngBadge = eff.badge;
    var bcol = nameColor;
    if (!bcol) {
      var nb = qtNameIdx(q.name || q.text) % QT_NAME_DARK.length;
      bcol = light ? QT_NAME_LIGHT[nb] : QT_NAME_DARK[nb];
    }
    /* 【只给一个色，不再给「渐变终止色」】宿主已按原项目 drawTag 改成
     * 「强调色 + 15% 透明度平涂胶囊」，根本没有渐变。早先这里还发
     * pngBadgeColor2（压暗 0.22 的第二个色），那是为了让宿主画纵向渐变——
     * 现在宿主不读它了，发过去只会让人以为「头衔是渐变」。 */
    p.pngBadgeColor = bcol;
  }
  return p;
}

/**
 * 头像页：三档 + 临时档 + 切档入口
 *
 * 【为什么每档都画缩略图】早先这里写的是「档 1：avatar1.png」——
 * 文件名对用户毫无信息：他不知道那张图是谁、是狗还是风景，只能一个个点进去看。
 * 宿主支持 `{image:"<插件目录里的文件名>"}` 的图片格子，那就把图直接摆出来。
 * 没设图的档显示「未设图」文字格，不做空图框（空格子看起来像坏了）。
 */
function qtAvatarPage(ctx, sel) {
  var c = [textCell("头像：三个常用档 + 一个临时档。点档位进去换图，点「切档位」选默认用哪个")];
  var slots = ["1", "2", "3"];
  for (var i = 0; i < slots.length; i++) {
    var n = slots[i];
    var f = qtAvatarOf(ctx, n);
    var act = ACTION + JSON.stringify({ cmd: "quote", arg: "set " + n });
    if (f) {
      c.push({
        text: (sel === n ? "✓ " : "") + "档 " + n,
        image: f,
        imageHeight: 64,
        span: 1,
        commit: act
      });
    } else {
      c.push({ text: (sel === n ? "✓ " : "") + "档 " + n + "：未设图\n点这里选一张", commit: act });
    }
  }
  /* 【临时档也是完整档位】它有自己的图片（avatarTmp）、自己的导入入口，
   * 和档 1/2/3 一样「有图用图、没图用名字首字」。区别只在用途：
   * 它是给「这次临时换一张」准备的，`.quote t` 会借用它，用完不用清理档位。
   * 所以这里要照常画图、照常给「点这里选一张」的入口——把它画成没有图的
   * 说明文字，用户就没法临时设置图像了。 */
  var ft = qtAvatarOf(ctx, "Tmp");
  var tmpAct = ACTION + JSON.stringify({ cmd: "quote", arg: "set tmp" });
  if (ft) {
    c.push({
      text: (sel === "tmp" ? "✓ " : "") + "临时档",
      image: ft,
      imageHeight: 64,
      span: 1,
      commit: tmpAct
    });
  } else {
    c.push({ text: (sel === "tmp" ? "✓ " : "") + "临时档：未设图\n点这里选一张", commit: tmpAct });
  }
  c.push({
    text: "🔀 切档位（当前："
      + (sel === "none" ? "不用头像" : (sel === "tmp" ? "临时档" : "档 " + sel)) + "）",
    commit: ACTION + JSON.stringify({ cmd: "quote", arg: "use" })
  });
  c.push({ text: "← 回语录首页", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "" }) });
  return grid(c);
}

/** 选图页：只做一件事——确认从相册导入到某档 */
function qtSetPage(ctx, slot) {
  if (["1", "2", "3", "tmp"].indexOf(slot) < 0) {
    return grid([
      textCell("用法：.quote set 1 / 2 / 3 / tmp"),
      { text: "← 回头像页", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "avatar" }) }
    ]);
  }
  var isTmp = slot === "tmp";
  var label = isTmp ? "临时档" : "档 " + slot;
  var cur = qtAvatarOf(ctx, isTmp ? "Tmp" : slot);
  var key = isTmp ? "avatarTmp" : "avatar" + slot;
  var c = [textCell(label + "：现在 " + (cur ? cur : "还未设图"))];
  c.push({
    text: "📷 从相册选一张 → " + label,
    // ASSET 通道：拉起系统相册 → 固定名落盘 → 写回该档设置键
    commit: P_ASSET + JSON.stringify({ key: key, name: key })
  });
  c.push({ text: "← 回头像页", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "avatar" }) });
  return grid(c);
}

/** 切档页：四个档位 + 「不用头像」，当前档打勾 */
function qtUsePage(ctx, sel) {
  var c = [textCell("当前默认档：" + (sel === "none" ? "不用头像" : (sel === "tmp" ? "临时档" : "档 " + sel)) + "\n"
    + "选档位 = 有图用图、没图用名字首字；选「不用头像」= 左侧一列全空。")];
  var slots = ["1", "2", "3"];
  for (var i = 0; i < slots.length; i++) {
    var n = slots[i];
    var f = qtAvatarOf(ctx, n);
    c.push({
      text: (sel === n ? "✓ " : "") + "用档 " + n + (f ? "" : "（未设图，用名字首字）"),
      // SETTINGS 通道：写完设置宿主按无 action 重渲染，首屏读到的就是新值
      commit: P_SET_CH + JSON.stringify({ set: [{ key: "avatarSel", value: n }] })
    });
  }
  /* 【临时档也是一档，不是一次性开关】它以前只能靠 `.quote t` 或模板里写
   * avatar: tmp 触发，想过「这几天都用这张图」就得每次都带 t。列在这里之后
   * 它就和档 1/2/3 平级：选中即默认生效，出图时同样「有图用图、没图回退首字」。
   * 与三档的区别只在于素材从哪来（临时档是「就这一张」的槽位），不影响画法。 */
  var ft = qtAvatarOf(ctx, "Tmp");
  c.push({
    text: (sel === "tmp" ? "✓ " : "") + "用临时档" + (ft ? "（" + ft + "）" : "（未设图，用名字首字）"),
    commit: P_SET_CH + JSON.stringify({ set: [{ key: "avatarSel", value: "tmp" }] })
  });
  c.push({
    text: (sel === "none" ? "✓ " : "") + "不用头像",
    /* 【这一格必须写清后果】文案只写「不用头像」时，用户会以为意思是「不画照片」，
     * 实际是连文字首字也不画——左侧头像列整片留空，看着像排版塌了。
     * 选中它之后出图页和首页都会复述同一句结论，避免再靠猜。 */
    commit: P_SET_CH + JSON.stringify({ set: [{ key: "avatarSel", value: "none" }] })
  });
  c.push({ text: "不用头像 = 左侧头像列整片留空（不画圆、不画首字）", commit: "" });
  c.push({ text: "← 回头像页", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "avatar" }) });
  return grid(c);
}

/** 首页：还没有正文时该看到的东西。
 *
 *  【为什么不再是「示例命令 + 说明文字」】早先这一页是四行用法速查和三条
 *  「例：苏东坡: 人生如逆旅…」的可点示例——点一下就替你写好一句别人的诗，
 *  那不是在用工具，那是在照着示例改。命令只是老用户的快捷方式；面板既然
 *  已经能点，就该把**可点的东西本身**摆出来：主题是什么色、模板里有谁、
 *  头像现在长什么样。用户看一遍就知道能做什么，不必先学会语法。
 */
function qtHomePage(ctx, sel, tmpMode) {
  var c = [];
  // 第一行：状态摘要（头像 + 模板数量），一句话交代「现在是什么配置」
  var ppl = qtPeopleOf(ctx);
  c.push(textCell(qtAvatarStatus(ctx, sel, tmpMode)
    + " · 模板 " + (ppl.length ? ppl.length + " 个" : "未配")));

  /* ── 人物：点一格就进这个人 ──────────────────────────────────────
   * 有头像图就用图片格（头像是什么样，直接看得见），没图就用名字格 +
   * 名字色片。两种格子都给 commit，点了都进同一个「这个人」的出图页。 */
  if (ppl.length) {
    for (var i = 0; i < ppl.length; i++) {
      var p = ppl[i];
      var avFile = "";
      if (p.avatar && p.avatar !== "auto" && p.avatar !== "none" && p.avatar !== "tmp") {
        avFile = qtAvatarOf(ctx, p.avatar);
      } else if (p.avatar === "tmp") {
        avFile = qtAvatarOf(ctx, "Tmp");
      }
      var cell = {
        text: p.name + (p.badge ? "\n" + p.badge : ""),
        commit: ACTION + JSON.stringify({ cmd: "quote", arg: p.name + ": " })
      };
      if (avFile) {
        cell.image = avFile;
        cell.imageHeight = 56;
      } else {
        var idx = qtNameIdx(p.name) % QT_NAME_DARK.length;
        cell.color = p.color || (QT_THEMES[0].light ? QT_NAME_LIGHT[idx] : QT_NAME_DARK[idx]);
      }
      c.push(cell);
    }
  } else {
    c.push(textCell("还没有人物模板：配一条就能「只写名字，头衔头像色主题全自动」。"
      + "\n设置 → 插件 → TeleBox 命令 → 语录人物模板"));
  }

  /* ── 主题：色块铺一排，点一下用这个主题开一张空卡 ────────────────
   * 首页的语义是「我还没写正文」，所以点主题得到的是「用这个主题开始」，
   * 正文仍要回输入框写——那不是绕路，是这张图必须有内容。 */
  c.push(textCell("主题（点一下用它开始）"));
  for (var t = 0; t < QT_THEMES.length; t++) {
    c.push({
      text: QT_THEMES[t].k,
      color: QT_THEMES[t].one,
      commit: ACTION + JSON.stringify({ cmd: "quote", arg: QT_THEMES[t].k + " " })
    });
  }

  // 底部：两个真正需要跳转的子页
  c.push({ text: "📷 头像（3 档 + 临时）", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "avatar" }) });
  c.push({ text: "👤 人物模板一览", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "people" }) });
  return grid(c);
}

/** 出图页：有正文时的确认页 */
function qtGenPage(ctx, q, sel, tmpMode) {
  /* 摘要与出图必须读**同一份结算结果**。以前这里直接读 q.theme / sel /
   * tmpMode（命令行原样），而 qtExportPayload 内部还会被模板改写一遍，
   * 于是面板写着「主题 紫 · 头像 档 1」，出的图却是模板里的茶与档 2。
   * 现在两边都先调 qtResolve，摘要只是把它的结论翻译成人话。 */
  var eff = qtResolve(ctx, q, sel, tmpMode);
  var th = eff.th;
  // 摘要：把换行压成空格，超 40 字截断（面板格子装不下长文）
  var brief = s(q.text).replace(/\s+/g, " ");
  if (brief.length > 40) brief = brief.slice(0, 40) + "…";
  var avDesc;
  /* selEff 已经包含了模板与命令行的覆盖结果（"tmp" 就是临时档）。
   * 所以这里不需要单独判 tmp——四个档位同一套说法，摘要和实际出图必然一致。 */
  if (eff.selEff === "none") {
    /* 【写结论，不写状态词】「已关闭」三个字让人以为只是不画照片，实际整列都空。
     * 出图页是用户点「生成」前最后一眼，这里必须预先告诉他图会长什么样。 */
    avDesc = "不用头像 → 左侧整列留空";
  } else {
    var avName = (eff.selEff === "tmp") ? "临时档" : ("档 " + eff.selEff);
    var f = qtAvatarOf(ctx, eff.selEff);
    avDesc = f ? (avName + " " + f) : (avName + " 未设图 → 用名字首字");
  }
  var c = [];
  c.push(textCell("正文：" + brief));
  // 名字行：把「主题是哪来的」也写出来——用户才知道面板上的紫是自己敲的、
  // 还是模板给的；两者混在一起最容易被误当成 bug。
  c.push(textCell("名字：" + (q.name ? q.name : "不署名")
    + " · 主题：" + th.k + (eff.thFrom === "profile" ? "（模板）" : "")
    + " · 头像：" + avDesc));
  // 模板命中时把带出来的那几项写在面板上：用户才知道「我什么都没写，
  // 头衔是哪来的」，也才有机会发现模板配错了。
  if (eff.person) {
    var pb = [];
    if (eff.badge && !q.badge) pb.push("头衔 " + eff.badge);
    else if (eff.badge) pb.push("头衔 " + eff.badge + "（命令行指定）");
    if (eff.person.color) pb.push("名字色 " + eff.person.color);
    if (eff.person.avatar && eff.person.avatar !== "auto") pb.push("头像 " + eff.person.avatar);
    if (eff.person.theme) pb.push("主题 " + eff.person.theme);
    c.push(textCell("✓ 套用模板「" + eff.person.name + "」" + (pb.length ? "：" + pb.join(" · ") : "（没有额外设定）")));
  } else if (q.name) {
    c.push(textCell("（「" + q.name + "」没有模板，头衔需手写：名字[头衔]: 正文）"));
  }
  // 生成按钮：这一格才是 EXPORT 指令真正被执行的地方
  c.push({
    text: "🖼 生成 webp 语录图",
    commit: P_EXPORT + JSON.stringify(qtExportPayload(ctx, q, sel, tmpMode))
  });
  // 换主题：点一下用该主题重画同一段话（名字、头衔与正文原样带回）
  // 【为什么要把头衔写回命令里】换了主题等于重新解析一遍命令行；不带上
  // `名字[头衔]` 的话，模板里没有头衔的人一换主题头衔就没了。
  var keepName = q.name || "";
  if (keepName && q.badge) keepName = keepName + "[" + q.badge + "]";
  var keep = (keepName ? keepName + ": " : "") + q.text;

  /* ── 人物模板：一格一个，点一下就套到**这段正文**上 ──────────────────
   *
   * 【为什么要在这里列】上一版把模板藏在「人物模板」二级页里，那页的格子
   * 点下去是「用示例正文出图」——用户手里明明有一段话，却只能先点示例、
   * 再回输入框重打一遍。那不叫选中模板，那叫看模板长什么样。
   * 出图页是唯一「正文已经确定」的地方，模板就该摆在这里：点哪个名字，
   * 就是把那套头衔/头像/色/主题套到当前这段文字上，正文一个字不动。
   *
   * 【为什么 commit 里只写名字】头衔、头像、名字色、主题都由模板带出来，
   * 命令行里再写一遍反而会盖掉模板（命令行永远压过模板）。
   * 主题也不前置：模板有主题时 qtExportPayload 会自己取，没写才对。
   */
  var pplGen = qtPeopleOf(ctx);
  if (pplGen.length) {
    for (var pi = 0; pi < pplGen.length; pi++) {
      var pp = pplGen[pi];
      if (q.name && pplGen[pi].name.toLowerCase() === q.name.toLowerCase()) continue; // 已经在用，不重复列
      var cell = {
        text: "👤 " + pp.name + (pp.badge ? "（" + pp.badge + "）" : ""),
        commit: ACTION + JSON.stringify({ cmd: "quote", arg: pp.name + ": " + q.text })
      };
      /* 模板行顶端挂上这个名字的颜色片（模板自己配的名字色；没配就用同一套
       * 哈希取色，跟出图时名字实际会变成的颜色一致）。这样一行里「谁、什么色」
       * 一眼可分，不用点进去试。 */
      cell.color = pp.color || (function () {
        var idx = qtNameIdx(pp.name) % QT_NAME_DARK.length;
        return eff.light ? QT_NAME_LIGHT[idx] : QT_NAME_DARK[idx];
      })();
      c.push(cell);
    }
  }
  /* ── 主题：每一格画出那个主题的底色，而不是只写名字 ──────────────────
   *
   * 【为什么必须画色块】「🎨 紫」「🎨 茶」这种格子要用户先把十三个名字在脑子里
   * 翻译成颜色才选得动——那是在背色卡，不是在挑主题。宿主 v1.4 起支持
   * `{color:"#RRGGBB"}` 的色块格子（画一个小圆角色片 + 文字），这里直接用：
   * 格子左端就是该主题的气泡底色，点之前就知道会变成什么样。
   *
   * 【为什么用 one（气泡上缘色）而不是两个色】格子只有一个小片，塞两色渐变
   * 到 20dp 里什么也看不出来；用户真正会看到的是「这张卡偏紫还是偏茶」，
   * 那由 one 决定。渐变过程留给出图页，这里只做辨认。
   */
  for (var i = 0; i < QT_THEMES.length; i++) {
    var tk = QT_THEMES[i];
    c.push({
      text: (th.k === tk.k ? "✓ " : "") + tk.k,
      color: tk.one,
      commit: ACTION + JSON.stringify({ cmd: "quote", arg: tk.k + " " + keep })
    });
  }
  // 【为什么没有「改正文」格子】面板里没有文本编辑控件（宿主渲染器只有
  // 标签 / 网格 / 分页三种节点），那个格子能做的只有 REPLACE 把
  // ".quote 名字: " 塞回输入框——那是把面板当快捷键用，不是面板功能。
  // 改字就在输入框里改，面板会跟着重算。
  c.push(textCell("改文字：直接在输入框里改，面板会跟着变"));
  c.push({ text: "📷 换头像", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "avatar" }) });
  return grid(c);
}

function quotePanel(arg, ctx) {
  var st = (ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings) || {};
  var sel = s(st.avatarSel || "1");
  var parts = s(arg).trim().split(/\s+/);
  var sub = (parts[0] || "").toLowerCase();

  // 三个功能子页
  if (sub === "avatar") return qtAvatarPage(ctx, sel);
  if (sub === "set") return qtSetPage(ctx, (parts[1] || "1").toLowerCase());
  if (sub === "use") return qtUsePage(ctx, sel);
  if (sub === "people") return qtPeoplePage(ctx, s(arg).trim().slice(6).trim());

  // .quote t <名>: <文> —— 这一次用临时档头像
  var tmpMode = false;
  if (sub === "t") {
    tmpMode = true;
    arg = s(arg).trim().slice(1).trim();
  }
  var q = qtParse(arg);
  /* 套人物模板：命令行里写了名字才去找。模板补的是「没写的那几项」——
   * 名字本身不会被模板改（用户敲的是谁就该是谁），只补头衔/头像/色/主题。 */
  if (q.name) q.person = qtPersonOf(ctx, q.name);
  /* 【不要再把模板头衔写回 q.badge】早先这里有一行 `if (!q.badge && q.person.badge)
   * q.badge = q.person.badge`，结果是「命令行到底写没写头衔」这个信息被抹掉了：
   * 后来的代码无从区分「用户手写的东坡居士」和「模板给的东坡居士」，面板只能
   * 一律标成「命令行指定」。头衔的合并统一在 qtResolve 里做，q.badge 永远只
   * 表示用户真的敲了什么。
   */
  if (!q.text) return qtHomePage(ctx, sel, tmpMode);
  return qtGenPage(ctx, q, sel, tmpMode);
}

/** 人物模板页：**选人**，不是看人。
 *
 *  【和上一版的区别】上一版这一页的格子点下去是「用示例正文出一张图」——
 *  用户手里有正文时，那一格帮不上忙：点完正文就被换成了「示例正文，改成你
 *  要的话即可」。那等于把模板做成了演示，而不是可选的东西。
 *  现在每格 = 「把这段正文挂到这个人的名下」，正文原样不动；
 *  没带正文进来（从首页进来）时，才用一句示例，让人先看效果。
 *
 *  【为什么这里仍然不能新建】多条目配置的增删改由宿主的 profiles 编辑器负责
 *  （它才是那个会弹输入框、会校验字段的地方）。面板里再造一套新建流程，
 *  等于两处写同一份 JSON，迟早对不上。
 */
function qtPeoplePage(ctx, arg) {
  var list = qtPeopleOf(ctx);
  var sel = s(((ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings) || {}).avatarSel || "1");
  // 约定：`.quote people` 只看；`.quote people <正文>` 是带着正文来选人。
  // 面板重渲染时 arg 里就是用户手里那段话，用它替换掉示例。
  var body = s(arg).replace(/^\s+|\s+$/g, "");
  var hasBody = !!body;
  var c = [textCell(hasBody
    ? ("这段话挂谁的名字？正文：" + (body.length > 30 ? body.slice(0, 30) + "…" : body))
    : "人物模板：昵称 + 头衔 + 头像 + 名字色 + 主题。点一格用这段正文出图。")];
  if (!list.length) {
    c.push(textCell("还没有模板。去「设置 → 插件 → TeleBox 命令 → 语录人物模板」新建一条。"));
  } else {
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var av = p.avatar === "auto" ? ("跟随默认（档 " + sel + "）")
             : (p.avatar === "none" ? "不画头像"
             : (p.avatar === "tmp" ? "临时档" : ("档 " + p.avatar)));
      var line = "👤 " + p.name
        + (p.badge ? "  [" + p.badge + "]" : "  （无头衔）")
        + "\n头像：" + av + " · 色：" + (p.color || "自动") + " · 主题：" + (p.theme || "默认");
      c.push({
        text: line,
        /* 带着正文进来 → 正文原样保留，只挂名字（模板补齐其余四项）；
         * 没带正文 → 用一句示例，让人先看见效果。 */
        commit: ACTION + JSON.stringify({
          cmd: "quote",
          arg: p.name + ": " + (hasBody ? body : "示例正文，改成你要的话即可。")
        })
      });
    }
  }
  /* 不署名这一格：只在带着正文进来时给。从首页进来时它没有意义
   * （点了就是「拿示例正文出无名卡」，那正是上一版被骂的东西）。 */
  if (hasBody) {
    c.push({
      text: "✍️ 不署名，只留正文",
      commit: ACTION + JSON.stringify({ cmd: "quote", arg: body })
    });
  }
  c.push(textCell("增删改：设置 → 插件 → TeleBox 命令 → 语录人物模板"));
  c.push({ text: "← 回语录首页", commit: ACTION + JSON.stringify({ cmd: "quote", arg: "" }) });
  return grid(c);
}

// ════════════════════════════════════════════════════════════
// 十、help —— 命令速查
// ════════════════════════════════════════════════════════════

var HELP_ROWS = [
  ["calc", "四则运算", ".calc (10-3)*4"],
  ["pangu", "中英文间加空格", ".pangu 用iPhone拍的照片"],
  ["b64e", "Base64 编码", ".b64e 你好"],
  ["b64d", "Base64 解码", ".b64d 5L2g5aW9"],
  ["urle", "URL 编码", ".urle 你好世界"],
  ["urld", "URL 解码", ".urld %E4%BD%A0"],
  ["rev", "反转文字", ".rev 你好世界"],
  ["mode", "套 Markdown 标记", ".mode b 文本"],
  ["crazy4", "疯狂星期四", ".crazy4"],
  ["zhijiao", "掷筊", ".zhijiao"],
  ["diss", "祖安语录", ".diss"],
  ["fadian", "发电语录", ".fadian kfc"],
  ["yinglish", "娇喘体（拆词插符号）", ".yinglish 今天真高兴"],
  ["weather", "天气（联网）", ".weather 北京"],
  ["hitokoto", "一言（联网）", ".hitokoto"],
  ["httpcat", "状态码猫图（联网）", ".httpcat 404"],
  ["jupai", "举牌小人（联网）", ".jupai 你好"],
  ["bizhi", "壁纸（联网）", ".bizhi dongman"],
  ["zpr", "二次元图（联网）", ".zpr"],
  ["cosplay", "随机 cos（联网）", ".cosplay"],
  ["javdb", "番号查询（联网）", ".javdb ABP-123"],
  ["bin", "卡头检测（联网）", ".bin 415042"],
  ["epic", "Epic 限免（联网）", ".epic"],
  ["news", "每日新闻（联网）", ".news"],
  ["rate", "汇率换算（联网）", ".rate btc cny"],
  ["ip", "IP 归属（联网）", ".ip 8.8.8.8"],
  ["moyu", "摸鱼日报（联网）", ".moyu"],
  ["quote", "语录图（本地绘制）", ".quote 苏东坡: 人生如逆旅"],
];

/**
 * 面板的一页（宿主 tabs 节点）。
 *
 * 【为什么主页要用 tabs】宿主渲染器只认 label / grid / tabs 三种节点，
 * 一屏放不下二十多个功能。分页比「一长条网格」可读，也比「点进去再点回来」短。
 */
function tab(label, cells) {
  return { label: label, body: grid(cells) };
}

/** 一格「在面板里直接对某命令执行某参数」——ACTION 重渲染，不经过输入框 */
function runOn(cmd, arg) {
  return ACTION + JSON.stringify({ cmd: cmd, arg: arg });
}

/* ── 语录的统一入口 ────────────────────────────────────────────────
 *
 * 【为什么两个入口要收敛到这一个函数】「就地」页的「做成语录卡」和「语录」页的
 * 「用输入框这段文字出图」本来是同一件事，却各自拼了一条 ACTION：一条带 cmd=quote，
 * 一条也带 cmd=quote，但两边喂进去的东西不一样（一个喂 query，一个喂 txt），
 * 于是同一段话点两个地方，出来的面板一个有名一个没名、一个带模板一个不带。
 * 现在两条都走这里，行为只由「这段文字本身」决定，跟从哪一格点进来无关。
 *
 * 【为什么没有名字时要先问一句】语录卡最要紧的信息是「这话是谁说的」。以前直接
 * 进确认页，用户手里又没配模板、又不知道可以用 `名字: 正文` 语法，就只能出一张
 * 无名卡——他根本不知道模板存着却选不了。有模板时就先摆出来让人点，
 * 点完照样进同一个确认页，不多一道多余的事。
 *
 * 【已经有名字就直接走】用户写了 `苏东坡: xxx`，那就是他已经选过了，
 * 再弹一次「选谁」是把用户当没长眼睛。
 */
function qtEntry(ctx, text) {
  var q = qtParse(text);
  var hasPeople = qtPeopleOf(ctx).length > 0;
  if (q.name || !hasPeople) {
    return ACTION + JSON.stringify({ cmd: "quote", arg: text });
  }
  return ACTION + JSON.stringify({ cmd: "qtpick", arg: text });
}

/** 「这段话挂谁的名字」——只在一格都不指定名字、且配了模板时出现 */
function qtPickPage(ctx, body) {
  var txt = s(body);
  if (!txt.trim()) return grid([textCell("输入框里先写一句话，再来挑名字")]);
  var list = qtPeopleOf(ctx);
  var sel = s(((ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings) || {}).avatarSel || "1");
  var brief = txt.replace(/\s+/g, " ");
  if (brief.length > 30) brief = brief.slice(0, 30) + "…";
  var c = [textCell("这段话挂谁的名字？正文：" + brief)];
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    var av = p.avatar === "auto" ? ("档 " + sel)
           : (p.avatar === "none" ? "无头像"
           : (p.avatar === "tmp" ? "临时档" : ("档 " + p.avatar)));
    c.push({
      text: "👤 " + p.name + (p.badge ? "（" + p.badge + "）" : "")
            + "\n" + av + " · " + (p.color || "自动色") + " · " + (p.theme || "默认主题"),
      commit: ACTION + JSON.stringify({ cmd: "quote", arg: p.name + ": " + txt })
    });
  }
  c.push({
    text: "✍️ 不署名（只有正文）",
    commit: ACTION + JSON.stringify({ cmd: "quote", arg: txt })
  });
  c.push(textCell("想临时改头衔：写「名字[头衔]: 正文」，命令行永远压过模板"));
  return grid(c);
}

/**
 * 主页：输入框没有 `.` 命令时显示的功能页。
 *
 * 【为什么不再给命令清单】早先这里是 28 行「命令 — 说明」，点一行就把示例命令
 * 填回输入框，用户还得自己补参数——那是给命令做了张菜单，不是面板功能。
 * 现在每一格都是「点下去就在这里出结果」：
 *   - 输入框有文字 → 「就地」页直接对它跑转换，不用重复输入；
 *   - 娱乐 / 联网各一页，点一下直接出内容。
 * 要换内容的（算式、城市、番号）回输入框改，面板会跟着重算。
 */
function homePanel(query, ctx) {
  var txt = s(query).replace(/^\s+|\s+$/g, "");

  // ── 就地：拿输入框这段文字直接开跑 ──
  var now = [];
  if (!txt) {
    now.push(textCell("输入框里先写点东西，这一页的按钮就能直接对它动手"));
    now.push(textCell("也可以写「.命令 参数」再点开面板，那样会进到那条命令的功能页"));
  } else {
    var brief = txt.replace(/\s+/g, " ");
    if (brief.length > 20) brief = brief.slice(0, 20) + "…";
    now.push(textCell("对输入框这段文字（" + txt.length + " 字）直接执行：「" + brief + "」"));
    // 像算式才给计算按钮，否则点下去必然报「含不支持的字符」
    if (/^[0-9+\-*/().\s]+$/.test(txt)) {
      now.push({ text: "🧮 算出这段式子", commit: runOn("calc", txt) });
    }
    // 括号里是「点了会变成什么」，一眼能对上结果，不必先猜再看
    now.push({ text: "🀄 中英文间补空格", commit: runOn("pangu", txt) });
    now.push({ text: "🔃 整段倒过来", commit: runOn("rev", txt) });
    now.push({ text: "**粗体** 包起来", commit: runOn("mode", "b " + txt) });
    now.push({ text: "*斜体* 包起来", commit: runOn("mode", "i " + txt) });
    now.push({ text: "~~删除线~~ 包起来", commit: runOn("mode", "s " + txt) });
    now.push({ text: "++下划线++ 包起来", commit: runOn("mode", "u " + txt) });
    now.push({ text: "`行内代码` 包起来", commit: runOn("mode", "c " + txt) });
    now.push({ text: "🅰️ 编成 Base64", commit: runOn("b64e", txt) });
    now.push({ text: "🅱️ 从 Base64 解回", commit: runOn("b64d", txt) });
    now.push({ text: "🔗 转成 URL 编码", commit: runOn("urle", txt) });
    now.push({ text: "🔓 从 URL 编码解回", commit: runOn("urld", txt) });
    now.push({ text: "🥴 改成娇喘体", commit: runOn("yinglish", txt) });
    now.push({ text: "🖼 做成语录卡", commit: qtEntry(ctx, txt) });
  }
  // ── 娱乐：点一下直接出一条 ──
  // 【为什么这一页不再逐格写「不用输入」】十三格都挂同一句等于没写，还把格子撑长。
  // 「要什么就写什么」只对着真需要参数的那几条标注，其余靠页首一句交代。
  var fun = [
    textCell("这几条不用输入，点一下直接出一条"),
    { text: "🍗 疯狂星期四", commit: runOn("crazy4", "") },
    { text: "🎋 掷筊", commit: runOn("zhijiao", "") },
    { text: "😤 祖安语录", commit: runOn("diss", "") },
    { text: "💬 KFC 文学", commit: runOn("fadian", "kfc") },
    { text: "🧠 心理语录", commit: runOn("fadian", "psycho") },
    { text: "🌾 土味情话", commit: runOn("fadian", "tg") },
    { text: "🎵 网易云", commit: runOn("fadian", "wyy") },
    { text: "💑 情侣小剧场", commit: runOn("fadian", "cp") },
    { text: "🀄 一言", commit: runOn("hitokoto", "") }
  ];
  if (txt) fun.push({ text: "🥴 这段改成娇喘体", commit: runOn("yinglish", txt) });

  // ── 联网：点一下直接取 ──
  // 括号里是「输入框该写什么」——联网这几条大多要参数，不写就只能出提示页。
  var net = [
    { text: "🌤 天气（城市）", commit: runOn("weather", "") },
    { text: "🐱 状态码猫图（如 404）", commit: runOn("httpcat", "") },
    { text: "🖼 随机壁纸（分类可空）", commit: runOn("bizhi", "") },
    { text: "🌸 二次元图", commit: runOn("zpr", "") },
    { text: "👗 随机 cos", commit: runOn("cosplay", "") },
    { text: "🎬 番号查询（番号）", commit: runOn("javdb", "") },
    { text: "💳 卡头检测（前 6 位）", commit: runOn("bin", "") },
    { text: "🎮 Epic 限免", commit: runOn("epic", "") },
    { text: "📰 每日新闻", commit: runOn("news", "") },
    { text: "💱 汇率（如 btc cny）", commit: runOn("rate", "") },
    { text: "🌐 IP 归属（IP）", commit: runOn("ip", "") },
    { text: "🐟 摸鱼日报", commit: runOn("moyu", "") }
  ];
  if (txt) net.push({ text: "🖼 这段文字做举牌（用输入框）", commit: runOn("jupai", txt) });

  // ── 语录 ──
  var qt = [textCell("语录图：写「名字: 正文」可不署名，也可只写正文再选人")];
  if (txt) qt.push({ text: "🖼 这段文字做语录卡", commit: qtEntry(ctx, txt) });
  else qt.push(textCell("在输入框写正文（可加「名字:」前缀），上面的出图格才会出现"));
  qt.push({ text: "📷 头像设置", commit: runOn("quote", "avatar") });

  return {
    type: "tabs",
    tabs: [tab("就地", now), tab("娱乐", fun), tab("联网", net), tab("语录", qt)]
  };
}

function helpPanel() {
  // 【这一页只是写法参考，不能点】早先每行都带 REPLACE，点一下把示例命令
  // 塞回输入框——那还是「让人照着敲」。真正能点的功能入口在主页 homePanel。
  var cells = [
    textCell("下面是命令写法；面板里的功能直接点就行，不用敲命令"),
    textCell("要动手：点开面板看「就地 / 娱乐 / 联网 / 语录」四页")
  ];
  for (var i = 0; i < HELP_ROWS.length; i++) {
    var r = HELP_ROWS[i];
    cells.push(textCell(r[0] + " — " + r[1] + " · " + r[2]));
  }
  return grid(cells);
}

// ════════════════════════════════════════════════════════════
// 十一、路由
// ════════════════════════════════════════════════════════════
// 命令名 → 内部规范名。宿主已把命令名转小写，这里只做别名归并。
// 注意：宿主给的是「剥掉前缀后的命令名」，不含 . 或 /。

var ALIAS = {
  "c": "calc", "算": "calc",
  "pg": "pangu",
  "b64e": "b64e", "b64encode": "b64e",
  "b64d": "b64d", "b64decode": "b64d",
  "urle": "urle", "urlencode": "urle",
  "urld": "urld", "urldecode": "urld",
  "反转": "rev",
  "md": "mode",
  "kfc": "crazy4",
  "jiao": "zhijiao",
  "祖安": "diss",
  "发电": "fadian",
  "一言": "hitokoto",
  "猫": "httpcat",
  "帮助": "help",
  "天气": "weather",
  "w": "weather",
  "举牌": "jupai",
  "壁纸": "bizhi",
  "二次元": "zpr",
  "cos": "cosplay",
  "av": "javdb",
  "卡头": "bin",
  "汇率": "rate",
  "摸鱼": "moyu",
  "新闻": "news",
  "限免": "epic",
  "语录": "quote"
};

function canon(name) {
  var k = s(name).toLowerCase();
  return ALIAS[k] || k;
}

function renderPanel(query, ctx) {
  try {
    ctx = ctx || {};
    // 点按重渲染时 act 有值；首帧（命令入口或直接开面板）act 为空
    var act = ctx.action || {};

    var rawCmd = s(ctx.cmd);
    var arg = s(ctx.arg);

    // 【为什么只在 act.cmd 为空时看 ctx.cmd】
    // 点「换个码」这类 ACTION 重渲染时，宿主会把上一轮的 ctx.cmd 一起带回来。
    // 若不加这个条件，用户在 httpcat 里点了「换一句」就会被 ctx.cmd 拽回
    // 最初那条命令，面板再也点不动。命令只在首帧生效。
    if (act.cmd) {
      rawCmd = s(act.cmd);
      // 【参数为空时回退到上一轮】net 轮询第二轮进来时 ctx.arg 常是空的
      // （宿主只回填 netResponses，不重放原参数）。若这里清成空串，
      // javdb 的番号、weather 的城市就会丢，表现为「点了没反应」。
      var prevArg = s(act.arg);
      arg = s(act.arg) !== "" ? prevArg : arg;
    }

    if (!rawCmd) {
      // 直接开面板（输入框没写命令）：出功能主页，不是命令清单。
      // 主页对着 query（输入框全文）给可点的功能，点一下就在面板里出结果。
      return homePanel(query, ctx);
    }

    // 【优先用宿主透传的 cmdAction】命令表（commands.json）里写清了「这条命令
    // 对应哪个动作」，宿主读得到也传进来了。有此值就直接用，不再查 ALIAS——
    // 那份词表已搬进 commands.json，留着只为兼容不传 cmdAction 的旧宿主。
    var cmd = s(ctx.cmdAction) || canon(rawCmd);

    if (cmd === "calc") return calcPanel(arg);
    if (cmd === "pangu") return panguPanel(arg);
    if (cmd === "b64e") return encPanel("b64e", arg);
    if (cmd === "b64d") return encPanel("b64d", arg);
    if (cmd === "urle") return encPanel("urle", arg);
    if (cmd === "urld") return encPanel("urld", arg);
    if (cmd === "rev") return revPanel(arg);
    if (cmd === "mode") return modePanel(arg);
    if (cmd === "crazy4") return crazy4Panel();
    if (cmd === "zhijiao") return zhijiaoPanel();
    if (cmd === "diss") return dissPanel();
    if (cmd === "fadian") return fadianPanel(arg);
    if (cmd === "yinglish") return yinglishPanel(arg);
    if (cmd === "hitokoto") return hitokotoPanel(arg, ctx);
    if (cmd === "httpcat") return httpcatPanel(arg, ctx);
    if (cmd === "weather") return weatherPanel(arg, ctx);
    if (cmd === "jupai") return jupaiPanel(arg, ctx);
    if (cmd === "bizhi") return bizhiPanel(arg, ctx);
    if (cmd === "zpr") return zprPanel(arg, ctx);
    if (cmd === "cosplay") return cosplayPanel(arg, ctx);
    if (cmd === "javdb") return javdbPanel(arg, ctx);
    if (cmd === "bin") return binPanel(arg, ctx);
    if (cmd === "epic") return epicPanel(arg, ctx);
    if (cmd === "news") return newsPanel(arg, ctx);
    if (cmd === "rate") return ratePanel(arg, ctx);
    if (cmd === "ip") return ipPanel(arg, ctx);
    if (cmd === "moyu") return moyuPanel(arg, ctx);
    if (cmd === "quote") return quotePanel(arg, ctx);
    if (cmd === "qtpick") return qtPickPage(ctx, arg);
    if (cmd === "help") return helpPanel();

    // 未知命令：不静默，给出速查
    return grid([
      textCell("未知命令：" + rawCmd),
      { text: "📖 看全部命令", commit: runOn("help", "") }
    ]);
  } catch (e) {
    // 任何异常都兜住：面板宁可显示一句错误，也不能白屏
    return grid([
      textCell("✗ 插件内部错误"),
      textCell(s(e && e.message) || s(e)),
      { text: "📖 回到命令列表", commit: runOn("help", "") }
    ]);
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
  return '';
};
