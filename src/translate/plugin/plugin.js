// 翻译：多引擎，三个提供商都是实测可用的免钥/公开接口。
//
// 【接口契约（全部实测验证）】
//
// 1. Google（免钥，KISS Translator 同源）
//    GET https://translate.googleapis.com/translate_a/single
//        ?client=gtx&dj=1&dt=t&ie=UTF-8&sl=<src>&tl=<tgt>&q=<text>
//    返回 JSON：sentences[] 逐句 {trans, orig}，拼接 trans 即译文。
//    响应极快（<1s），无已知限流。
//
// 2. Microsoft Edge（免钥，KISS Translator 同源）
//    POST https://edge.microsoft.com/translate/translatetext
//         ?from=<src>&to=<tgt>&isEnterpriseClient=false
//    body: ["text"]（字符串数组，可多条并行）
//    返回 JSON：[{detectedLanguage:{language}, translations:[{text,to}]}]
//
// 3. Bilibili Index-Translate（AI 翻译）
//    POST https://index-translate.bilibili.com/translate_stream
//    body: {text, source_lang, target_lang, model, stream:true}
//    返回 SSE：data: {choices:[{delta:{content}}]} 逐块吐出。
//    实测吞吐约 25 字/秒，长文本必须分段并行（每段独立请求）。
//
// 【分段策略】谷歌/必应单请求扛几千字没问题；bilibili 引擎按 700 字切段，
// 8 个以内并行发（net 单轮上限 8），结果按段序拼接。

var API_GOOGLE = "https://translate.googleapis.com/translate_a/single";
var API_EDGE = "https://edge.microsoft.com/translate/translatetext";
// Index-Translate 官方 chat 端点（见 bilibili/Index-Translate 的 inference/llm/call_api.py）。
// 【为什么不用 /translate_stream】那是站点私有的 SSE 路径，既拿不到 35B 模型，
// 也没法传术语表与约束指令。官方脚本走的是标准 OpenAI 兼容 /v1/chat/completions，
// 提示词由 buildBiliPrompt() 按官方 build_prompt 逐字复刻。
var API_BILI = "https://index-translate.bilibili.com/v1/chat/completions";
var API_DEEPL = "https://api-free.deepl.com/v2/translate";
var API_AZURE = "https://api.cognitive.microsofttranslator.com/translate?api-version=3.0";

/**
 * 原样替换输入框全文的通道前缀，必须与宿主 PluginPanelWindow.REPLACE_RAW_PREFIX 逐字符一致。
 *
 * 【为什么译文一定要走替换而不是普通上屏】翻译的语义是「这段话换成那段话」。
 * 普通点按是插入，落到输入框里就成了「原文 + 译文」拼在一起——用户还得自己
 * 把原文删一遍。替换是「换掉输入框全文」，一步到位。
 *
 * 【为什么用 REPLACERAW 而不是 REPLACE】REPLACE 通道会先做占位符求值
 * （{editor}/{count}/{time}/{rand}），对模板类内容是对的。但译文是模型写出来的正文：
 * 一段被翻译的 JSON 里完全可能就带着 `{"count": 3}` 或 `见 {editor} 字段`，
 * 求值后上屏的就不是模型那句译文了，而且不报错——用户只会以为翻错，白换引擎重试。
 */
var REPLACE = "\uE012REPLACERAW\uE012";

function trim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }

/** 按句子边界切段，每段不超过 max 字符 */
function splitForTranslate(text, max) {
  if (text.length <= max) return [text];
  // 优先按句末标点切，退而按逗号/空格，最后硬切
  var out = [];
  var rest = text;
  while (rest.length > max) {
    var cut = -1;
    var win = rest.slice(0, max);
    for (var i = win.length - 1; i >= max / 2; i--) {
      var c = win.charAt(i);
      if (c === "。" || c === "！" || c === "？" || c === "." || c === "!" || c === "?"
          || c === "\n") { cut = i + 1; break; }
    }
    if (cut < 0) {
      for (var j = win.length - 1; j >= max / 2; j--) {
        var c2 = win.charAt(j);
        if (c2 === "，" || c2 === "," || c2 === "、" || c2 === ";" || c2 === "；"
            || c2 === " ") { cut = j + 1; break; }
      }
    }
    if (cut < 0) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) out.push(rest);
  return out;
}

/** bilibili SSE 响应 → 纯译文 */
function parseSse(body) {
  if (!body) return "";
  var lines = String(body).split("\n");
  var out = "";
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/^\s+|\s+$/g, "");
    if (line.indexOf("data:") !== 0) continue;
    var payload = line.slice(5).replace(/^\s+/, "");
    if (payload === "" || payload === "[DONE]") continue;
    try {
      var o = JSON.parse(payload);
      if (o && o.error) return "";
      var ch = o.choices && o.choices[0];
      if (!ch) continue;
      var d = ch.delta || {};
      if (typeof d.content === "string") out += d.content;
    } catch (e) { /* 不完整块跳过 */ }
  }
  return out;
}

/**
 * Index-Translate 官方提示词构建（逐字复刻 inference/llm/call_api.py::build_prompt）。
 *
 * 【为什么要复刻而不是自己写】官方模型是按这套模板训练的：直接说「翻译成英语」
 * 也能出结果，但术语表、JSON 保形这些约束只有放在【硬性要求】/【注意】段里才
 * 生效。模板差一个字，模型就退化成「随便翻翻」。
 *
 * @param text     要翻的正文
 * @param tgtName  目标语言中文名（如「英语」）
 * @param srcName  源语言中文名；空串表示自动识别
 * @param glossary 术语表原文（"a:b, c→d" 或 JSON）
 * @param instruction 约束指令，换行分隔多条
 * @param genre    文体，默认「文本」
 */
function buildBiliPrompt(text, tgtName, srcName, glossary, instruction, genre) {
  genre = genre || "文本";
  var hasSource = !!srcName;
  var constraints = [];
  // ① 术语表 → 【硬性要求】专名/术语对照: A→B、C→D
  if (glossary) {
    var terms = parseGlossary(glossary);
    if (terms.length) constraints.push("【硬性要求】专名/术语对照: " + terms.join("、"));
  }
  // ② 自由指令 → 【注意】，已经带约束标签的保持原样（官方同样只剥行首序号）
  if (instruction) {
    var lines = String(instruction).split("\n");
    for (var i = 0; i < lines.length; i++) {
      var line = trim(lines[i]).replace(/^[0-9.\s]+/, "");
      if (!line) continue;
      if (line.indexOf("【硬性要求】") === 0 || line.indexOf("【注意】") === 0 ||
          line.indexOf("【软性要求】") === 0) {
        constraints.push(line);
      } else {
        constraints.push("【注意】" + line);
      }
    }
  }
  var stripped = trim(text);
  if (constraints.length) {
    var headerSrc = hasSource ? (srcName + genre) : genre;
    var header = "请将以下" + headerSrc + "翻译成" + tgtName + "，并且严格遵循所有约束要求。";
    var reqLines = [];
    for (var j = 0; j < constraints.length; j++) reqLines.push((j + 1) + ". " + constraints[j]);
    // JSON 输入 + 约束里提到 JSON → 用 JSON 专用后缀，否则原样输出
    var isJson = false;
    if (stripped.charAt(0) === "{" && stripped.charAt(stripped.length - 1) === "}") {
      try {
        var o = JSON.parse(stripped);
        isJson = !!o && typeof o === "object" && !(o instanceof Array);
      } catch (e) { isJson = false; }
    }
    var wantJson = false;
    for (var k = 0; k < constraints.length; k++) {
      if (constraints[k].indexOf("JSON") >= 0 || constraints[k].indexOf("json") >= 0) {
        wantJson = true;
        break;
      }
    }
    var suffix = (isJson && wantJson)
      ? "请以相同的 JSON 格式输出翻译结果，key 保持不变，value 为对应译文。只输出 JSON，不要有任何额外说明。"
      : "只输出译文，不要有任何额外说明。";
    return header + "\n\n【源文】\n" + stripped + "\n\n【约束要求】\n" +
           reqLines.join("\n") + "\n\n" + suffix;
  }
  if (hasSource) {
    return "请将以下" + srcName + "文本翻译为" + tgtName +
           "，直接输出翻译结果，不要进行任何解释。\n\n" + stripped;
  }
  return "请将以下文本翻译为" + tgtName +
         "，直接输出翻译结果，不要进行任何解释。\n\n" + stripped;
}
/**
 * 术语表解析（复刻 call_api.py::parse_glossary_terms）。
 * 支持内联 JSON {"term":"译文"} 与分隔对 "原文:译文"。
 * 
 * 【为什么先按行】术语本身可能带逗号（"Smith, John:约翰"），按逗号切会把一条词条
 * 劈成两半；按行切则是用户写字时本来就在做的事——一个词条一行。
 * 单行输入仍按逗号切，老配置里「a:b, c:d」这样挤在一行的不会被拆散。
 */
function parseGlossary(input) {
  var out = [];
  if (!input) return out;
  var src = trim(input);
  if (src.charAt(0) === "{" && src.charAt(src.length - 1) === "}") {
    try {
      var o = JSON.parse(src);
      for (var k in o) {
        if (Object.prototype.hasOwnProperty.call(o, k)) {
          out.push(trim(k) + "→" + trim(String(o[k])));
        }
      }
      if (out.length) return out;
    } catch (e) { /* 落到分隔对解析 */ }
  }
  // 有换行就按行；全挤在一行才按逗号切
  var rawLines = src.replace(/，/g, ",").split(/\r?\n/);
  var lines = [];
  for (var li = 0; li < rawLines.length; li++) {
    if (trim(rawLines[li])) lines.push(rawLines[li]);
  }
  var perLine = lines.length > 1;
  var chunks = [];
  for (var ci = 0; ci < lines.length; ci++) {
    if (perLine) {
      chunks.push(lines[ci]);
    } else {
      var parts = lines[ci].split(",");
      for (var pi = 0; pi < parts.length; pi++) chunks.push(parts[pi]);
    }
  }
  var seps = ["→", "->", ":", "："];
  for (var i = 0; i < chunks.length; i++) {
    var item = trim(chunks[i]);
    if (!item) continue;
    // 行首的序号与项目符号清掉，用户常从文档里整段粘过来
    item = item.replace(/^[-*•\d]+\s*[.)、]?\s*/, "");
    if (!item) continue;
    var done = false;
    for (var si = 0; si < seps.length; si++) {
      var pos = item.indexOf(seps[si]);
      if (pos > 0) {
        var from = trim(item.slice(0, pos));
        var to = trim(item.slice(pos + seps[si].length));
        // 只给了原文没给译文的行跳过：写进提示词只会让模型困惑
        if (from && to) out.push(from + "→" + to);
        done = true;
        break;
      }
    }
    if (!done && !perLine) out.push(item); // 单行模式下无分隔符的当纯词，老行为
  }
  return out;
}
/** 去掉 CoT 思考块（官方 strip_think） */
function stripThink(text) {
  var t = String(text == null ? "" : text);
  var marker = "</" + "think>";
  var pos = t.indexOf(marker);
  if (pos >= 0) t = t.slice(pos + marker.length);
  t = trim(t);
  var head = "<" + "think>";
  if (t.indexOf(head) === 0) t = trim(t.slice(head.length));
  return t;
}
/** Index-Translate chat 响应 → 纯译文：choices[0].message.content */
function parseBiliChat(body) {
  try {
    var o = JSON.parse(body);
    if (!o) return null;
    if (o.error) return null;
    var ch = o.choices && o.choices[0];
    if (!ch) return null;
    var msg = ch.message || {};
    if (typeof msg.content !== "string") return null;
    return stripThink(msg.content);
  } catch (e) { return null; }
}

/** DeepL 响应 → 纯译文：{translations:[{text,detected_source_language?}]} */
function parseDeepl(body) {
  try {
    var o = JSON.parse(body);
    if (!o || !Array.isArray(o.translations)) return null;
    var out = "";
    for (var i = 0; i < o.translations.length; i++) {
      if (typeof o.translations[i].text === "string") out += o.translations[i].text;
    }
    return out;
  } catch (e) { return null; }
}

/** Azure 响应 → 纯译文：[{translations:[{text,to}]}] */
function parseAzure(body) {
  try {
    var o = JSON.parse(body);
    if (!Array.isArray(o) || o.length === 0) return null;
    var out = "";
    var trs = o[0].translations || [];
    for (var i = 0; i < trs.length; i++) {
      if (typeof trs[i].text === "string") out += trs[i].text;
    }
    return out;
  } catch (e) { return null; }
}

/** Google 响应 → 纯译文 */
function parseGoogle(body) {
  try {
    var o = JSON.parse(body);
    if (!o || !o.sentences) return null;
    var out = "";
    for (var i = 0; i < o.sentences.length; i++) {
      if (typeof o.sentences[i].trans === "string") out += o.sentences[i].trans;
    }
    return out;
  } catch (e) { return null; }
}

/** Edge 响应 → 纯译文 */
function parseEdge(body) {
  try {
    var o = JSON.parse(body);
    if (!Array.isArray(o) || o.length === 0) return null;
    var out = "";
    var trs = o[0].translations || [];
    for (var i = 0; i < trs.length; i++) {
      if (typeof trs[i].text === "string") out += trs[i].text;
    }
    return out;
  } catch (e) { return null; }
}

/**
 * 模型值 → 官方模型标识。
 *
 * 设置里存的是短码（index-mt-9b），官方端点认完整名（Index-Translate-9B-A3B）。
 * 放在一处转换：新增模型只需改这里和 manifest 的 options。
 */
function biliModelCode(v) {
  var m = trim(v || "");
  if (m === "index-mt-2b") return "Index-Translate-2B";
  if (m === "index-mt-35b" || m === "index-mt-35b-a3b") return "Index-Translate-35B-A3B";
  return "Index-Translate-9B";
}
/**
 * 源语言码 → 官方提示词里的中文名。
 *
 * 官方 build_prompt 的 header 用「请将以下英语文本翻译成…」，所以这里要中文名；
 * auto 返回空串，模板会自动省略源语言那半句。
 */
function srcLangName(code) {
  if (!code || code === "auto") return "";
  return langName(code);
}

/** 错误信息抽取：不同引擎的报错形状不同，尽量给出人话 */
function errorOf(provider, status, body) {
  var hint = "";
  if (status === 429) hint = "（请求太频繁，稍后再试）";
  else if (status === 403) hint = "（接口拒绝访问，可能被风控，换个引擎试试）";
  else if (status >= 500) hint = "（服务端故障，稍后再试）";
  else if (status === 0) hint = "（网络不通或超时）";
  var detail = "";
  try {
    var o = JSON.parse(body);
    if (o && o.error) detail = o.error.message || JSON.stringify(o.error);
    else if (o && o.errorMessage) detail = o.errorMessage;
  } catch (e) {
    detail = String(body || "").slice(0, 150);
  }
  return "HTTP " + status + hint + (detail ? "\n" + detail : "");
}



/**
 * 语言表。
 *
 * 只收录「中英日韩」四个常用语种及其区域变体：这四种两两互译覆盖了
 * 绝大多数日常场景，再往上堆语种只会让设置页变成语言列表，选择成本高于收益。
 * 真要加语种，往这里补一行即可——请求组装与结果展示都按这张表走，没有分支。
 */
var LANGS = [
  { code: "zh-CN", name: "简体中文", short: "中" },
  { code: "zh-TW", name: "繁体中文", short: "繁" },
  { code: "en", name: "英语", short: "英" },
  { code: "ja", name: "日语", short: "日" },
  { code: "ko", name: "韩语", short: "韩" }
];
var LANG_NAMES = {};
var LANG_SHORT = {};
for (var _li = 0; _li < LANGS.length; _li++) {
  LANG_NAMES[LANGS[_li].code] = LANGS[_li].name;
  LANG_SHORT[LANGS[_li].code] = LANGS[_li].short;
}
function langName(code) { return LANG_NAMES[code] || code || "?"; }
function langShort(code) { return LANG_SHORT[code] || code || "?"; }

var ENGINE_NAMES = {
  google: "谷歌", edge: "必应", bilibili: "bilibili AI",
  deepl: "DeepL", azure: "Azure 微软"
};
function engineName(p) { return ENGINE_NAMES[p] || p; }

/**
 * 语言组：多态循环的作用域。
 *
 * 【为什么需要「组」这个概念】用户要的是「中英日之间互转」：在输入框里打中文
 * 就产出英文和日文，打英文就产出中文和日文。这意味着「翻成什么」不是一组固定的
 * 目标，而是**除了源语言之外组内所有的语言**。所以真正要配的是「这个组里有哪些
 * 语言」，而不是「目标语言 A 和 B」。
 *
 * 目前只给一个组（cjk），但结构上按「组 id → 语言列表」写：
 * 以后要加「中英日韩」或「西欧五语」，只需要在 LANGS 里补语言、在下面加一行组，
 * 面板与请求组装都不用动。
 */
var LANG_GROUPS = {
  // 中英日三语循环：输入任一种，产出另外两种
  cjk: ["zh-CN", "en", "ja"],
  // 加韩语的四语循环
  cjkk: ["zh-CN", "en", "ja", "ko"],
  // 简繁英日：给需要区分简繁的场景
  zhtw: ["zh-CN", "zh-TW", "en", "ja"]
};

/**
 * 多态循环：从语言组里算出「要产出哪些语言」。
 *
 * 【核心规则】组内语言 - 源语言 = 目标集合。源语言由识别或手选决定。
 * 这样「打中文出英日、打英文出中日、打日文出中英」是同一段代码的三种结果，
 * 不需要为每种输入方向各配一套目标。
 *
 * 【全部语言都在组里时，必须富余至少两个】如果组里只有两种语言（比如
 * cjk 里识别出的是韩语，而韩语其实不在组里），那除源语言外只剩一个可产出的，
 * 也允许——比什么都不做好。但如果源语言不属于这个组（用户打了俄语），
 * 组内语言一个都不该被排除：全部都要产出。
 *
 * @param group   组 id
 * @param srcCode 源语言码（已识别或手选）
 * @return [{code,name}]，不含源语言
 */
function cycleTargets(group, srcCode) {
  var list = LANG_GROUPS[group] || LANG_GROUPS.cjk;
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var c = list[i];
    // 源语言在组内 → 跳过它；不在组内 → 全部产出
    if (c === srcCode) continue;
    out.push({ code: c, name: langName(c) });
  }
  return out;
}

/**
 * 从文本本身判断源语言：本地字符表判定，零请求。
 *
 * 【为什么不用「先发一个探测请求」】之前实现过：源语言未知时先发一次最小请求，
 * 读 detectedLanguage，再重新渲染去发正式请求。问题是宿主 net 通道是
 * 「发一次、回喂一次」的模型，一个面板里来回两轮，用户看到的就是
 * 「点开面板 → 转圈 → 再转圈 → 才出结果」，中途任何一步失败就卡在那儿。
 * 而判定输入是哪国话这件事，看字符就能定，不需要问服务器。
 *
 * 【判据按「谁的特征字符更多」而不是「先匹配到谁」】混排文本很常见
 * （中文句子里带英文单词、日语里带汉字）。逐字符统计四类特征字符的数量，
 * 取最多的一类：日语假名、韩文谚文是强特征，有就直接定；汉字与拉丁字母
 * 按数量比。这样「这是 API 的文档」判成中文，「This is 中文」判成中文，
 * 都不会因为先看到拉丁字母就误判成英语。
 *
 * 【判不出来时返回 null】纯数字、纯符号、emoji 这类没有语言特征的输入，
 * 猜任何一种都是错的。返回 null 让调用方退回手选的源语言设置。
 */
function detectSourceText(text) {
  var s = String(text == null ? "" : text);
  if (!s) return null;
  var kana = 0, han = 0, hangul = 0, latin = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0x3040 && c <= 0x30FF) kana++;              // 平假名 + 片假名
    else if (c >= 0x4E00 && c <= 0x9FFF) han++;           // CJK 统一汉字
    else if (c >= 0xAC00 && c <= 0xD7AF) hangul++;        // 谚文
    else if ((c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A)) latin++;
  }
  // 假名 / 谚文是独占性强特征：出现就一定不是中文或英语
  if (kana > 0 && kana * 2 >= han) return "ja";
  if (hangul > 0) return "ko";
  if (han > 0 && han >= latin) return "zh-CN";
  if (latin > 0) return "en";
  return null;
}

/**
 * 引擎返回的语言码 → 本项目使用的语言码。
 *
 * 各家写法的差异比想象中大：DeepL 给 "EN-US"/"ZH"（大写），
 * 谷歌给 "zh-CN"/"en"，微软有时只给 "zh-Hans"。统一收口到这里，
 * 别处的代码就只认一份语言码。
 */
function normLangCode(c) {
  var s = String(c).replace(/_/g, "-");
  var low = s.toLowerCase();
  // 只到主语言的部分，用来判「是不是中文/英语/日语」这类大判断
  var primary = low.split("-")[0];
  if (primary === "zh") {
    // 繁体：TW/HK/MO 或明确写了 hant
    if (/-(tw|hk|mo)\b/.test(low) || low.indexOf("hant") >= 0) return "zh-TW";
    return "zh-CN";
  }
  if (primary === "en") return "en";
  if (primary === "ja") return "ja";
  if (primary === "ko") return "ko";
  // 不在我们的语言表里（俄语、法语…）：原样返回，让 cycleTargets 判定「不在组内」
  return primary;
}

/**
 * 各语言的 Hello World 样例：排版预览专用。
 *
 * 【为什么必须有真文本】预览的目的是让人判断「这个标签/分隔好不好看」，
 * 而排版观感全在标签与正文的相对位置上。早先用「(这是英语译文)」这种占位符，
 * 长出来的行长度是假的——真实译文可能很长，也可能短到和标签挤在一行，
 * 用假文字预览等于没预览。
 *
 * 【为什么是 Hello World】它是最短的可辨识整句：中文「你好，世界」7 字、
 * 英文 12 字符、日文 9 字、韩文 10 字，长度接近，几种语言并排时能看出
 * 对齐效果，又不占满屏幕。
 */
var SAMPLE_HELLO = {
  "zh-CN": "你好，世界",
  "zh-TW": "你好，世界",
  "en": "Hello, world",
  "ja": "こんにちは、世界",
  "ko": "안녕하세요, 세계"
};

/** 取某语言的样例句；语言不在表里就用英文，至少能看出结构 */
function sampleOf(code) {
  return SAMPLE_HELLO[code] || SAMPLE_HELLO["en"];
}

/**
 * 用当前样式排一段预览。
 *
 * 【段数按 targets 来，不是写死两段】用户看预览是要判断「我这次的配置上屏后长什么样」。
 * 循环中英日会产出两段译文，指定目标只设一种就只有一段——预览必须跟着变，
 * 否则会出现「预览三行、实际两行」的错位。
 *
 * 【源语言那一项标成 sameAsSource】循环模式下如果某个目标正好等于源语言，
 * 真实上屏里那一段会被标成「原文」而不是语言名。预览要复现这个行为，
 * 不然用户会疑惑「为什么实际出来的是【原文】，预览里是【简体中文】」。
 */
function layoutPreview(targets, mode, style, srcLang) {
  // 源语言未知（auto 且没识别）时用中文当样例源：中文是默认语境，
  // 且「你好，世界」能让中英日韩四种样例都显出差异。
  var src = (srcLang && srcLang !== "auto" && LANG_NAMES[srcLang]) ? srcLang : "zh-CN";
  var q = sampleOf(src);
  var res = [];
  for (var i = 0; i < targets.length; i++) {
    var c = targets[i].code;
    var same = (c === src);
    res.push({
      code: c,
      name: targets[i].name,
      // 与源语言相同时用原文，正好演示「那一段会标成原文、不重复翻」
      text: same ? q : sampleOf(c),
      sameAsSource: same
    });
  }
  // 模式归一：trilingual 与 bilingual 排版完全一致（见 effectiveMode），
  // 不归一的话老配置里存的 trilingual 会走进不存在的分支。
  var m = (String(mode) === "pure") ? "pure" : "bilingual";
  return layoutUp(q, res, m, style);
}
function groupName(g) {
  var list = LANG_GROUPS[g];
  if (!list) return g;
  var names = [];
  for (var i = 0; i < list.length; i++) names.push(langShort(list[i]));
  return names.join("");
}

/**
 * 源语言手动纠正格：识别错了时直接改。
 *
 * 【为什么需要】自动识别对短句、专有名词、混排文本的判断经常出错
 * （「OK」被当成英语但其实是要翻成英语的中文语境、一句日语里的英文单词）。
 * 识别错一次，产出的整组语言就全错——而用户没法从结果上看出是识别错了，
 * 只会觉得「翻译怎么怪怪的」。给一排可点的语言，点一下就能纠正。
 */
function sourcePickCells(currentSrc) {
  var cells = [];
  for (var i = 0; i < LANGS.length; i++) {
    var c = LANGS[i];
    cells.push({
      text: (c.code === currentSrc ? "● " : "○ ") + "输入是" + c.name,
      commit: ACTION + JSON.stringify({ __src: c.code })
    });
  }
  return cells;
}

/**
 * 解析「要翻成哪几种语言」。
 *
 * 【为什么用 target + target2 两个单选，而不是一个多选】
 * 宿主设置项的 select 是单选语义，没有多选控件。而实际需求只有
 * 「一种目标」与「两种目标（三语）」，两个单选已能完整表达，
 * 再做一套多选 UI 反而要改宿主。
 *
 * 【源语言与目标语言相同时怎么办 → 用原文顶替，不删掉】
 * 早先这里把「等于源语言」的目标直接过滤掉，理由是「翻出来就是原文，浪费」。
 * 但三语模式下那不是浪费，那是丢语言：源=中文、目标=中文+日语时，
 * 中文被过滤 → 面板只剩「原文 + 日语」两种语言，用户看到的就是
 * 「我明明开了三语，中文怎么没了」。
 * 现在这类目标的 code 保留，标 needTranslate=false：不发请求（本来也省了），
 * 结果里直接填入原文。三语始终是三种语言，且不多花一次调用。
 *
 * 【多态循环模式覆盖上面两者】cycle=true 时完全由语言组决定目标集合，
 * 忽略 target/target2 —— 那两个键退化成「循环关闭时的老行为」。
 *
 * @return [{code,name,needTranslate}]，最多两项；顺序与设置里的选择一致
 */
function resolveTargets(st, detectedSrc) {
  // 源语言：优先用引擎识别出的，其次用设置里手选的
  var declared = st.source || "auto";
  var src = (declared === "auto" && detectedSrc) ? detectedSrc : declared;

  // ── 多态循环 ──
  if (st.cycle === "true") {
    // 源语言未知（auto 且引擎没报）：无法排除任何一种，也无法确定该产出几段。
    // 这时不做猜测——猜错会让用户看到「明明打的是中文，却翻出中文来」。
    // 调用方会先发一次探测请求拿识别结果（见 renderPanel 的两段式）。
    if (!src || src === "auto") return { needsDetect: true, targets: [] };
    var t = cycleTargets(st.group || "cjk", src);
    if (!t.length) return { needsDetect: false, targets: [] };
    return { needsDetect: false, source: src, targets: t };
  }

  // ── 老路径：target / target2 两个手选目标 ──
  var out = [];
  var t1 = st.target || "zh-CN";
  if (LANG_NAMES[t1]) out.push({ code: t1, name: langName(t1), needTranslate: t1 !== src });
  var t2 = st.target2 || "none";
  if (t2 !== "none" && t2 !== t1 && LANG_NAMES[t2]) {
    out.push({ code: t2, name: langName(t2), needTranslate: t2 !== src });
  }
  var any = false;
  for (var i = 0; i < out.length; i++) {
    if (out[i].needTranslate) { any = true; break; }
  }
  return { needsDetect: false, source: src, targets: any ? out : [] };
}

/** 目标是否需要真的发请求（源语言相同的那一项用原文顶替） */
function targetsToFetch(targets) {
  var out = [];
  for (var i = 0; i < targets.length; i++) {
    if (targets[i].needTranslate) out.push(targets[i]);
  }
  return out;
}

/** 各引擎的目标语言写法不同：集中在这里转换，请求组装处不再出现魔法串 */
function tgtFor(provider, code) {
  if (provider === "deepl") {
    if (code === "zh-CN") return "ZH";
    if (code === "zh-TW") return "ZH-HANT";
    if (code === "en") return "EN-US";
    return code.toUpperCase();
  }
  if (provider === "azure") {
    if (code === "zh-CN") return "zh-Hans";
    if (code === "zh-TW") return "zh-Hant";
    return code;
  }
  if (provider === "edge" || provider === "bilibili") {
    if (code === "zh-CN" || code === "zh-TW") return "zh-Hans";
    return code;
  }
  return code; // google 直通
}
/** bilibili 只认两字母语种码 */
function biliLang(code) { return String(code).split("-")[0]; }

/**
 * 组装本次要发的请求列表。
 *
 * 【为什么要发多个请求】
 * 三语显示要两种译文。谷歌/必应的接口都是「一次一个目标语言」，
 * 没有批量目标参数，所以每个目标各发一次；宿主 net 通道一轮可发多个
 * 请求并一并回喂，用户只感知到一次等待。
 *
 * 【请求 id 规则】`t<目标序号>`；bilibili 分段时再加段号：`t<目标序号>_<段号>`。
 * 回喂解析完全按 id 找，所以 id 必须能唯一定位「哪个目标的第几段」。
 */
function buildRequests(provider, text, st, targets) {
  var src = st.source || "auto";
  var reqs = [];
  for (var ti = 0; ti < targets.length; ti++) {
    // 与源语言相同的目标不发请求：结果由 collectResults 用原文填。
    // id 仍按 ti 编号，两边下标一致，不必做偏移换算。
    if (targets[ti].needTranslate === false) continue;
    var tgt = targets[ti].code;
    if (provider === "deepl") {
      // DeepL：body {text:[], target_lang, source_lang}，Authorization: DeepL-Auth-Key
      var dlSrc = src === "auto" ? undefined : src.split("-")[0].toUpperCase();
      var body = { text: [text], target_lang: tgtFor("deepl", tgt) };
      if (dlSrc) body.source_lang = dlSrc;
      reqs.push({
        id: "t" + ti,
        url: API_DEEPL,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "DeepL-Auth-Key " + trim(st.deeplKey || "")
        },
        body: JSON.stringify(body)
      });
      continue;
    }
    if (provider === "azure") {
      // Azure：body [{Text}]，Ocp-Apim-Subscription-Key（+可选 Region）
      var headers = {
        "Content-Type": "application/json",
        "Ocp-Apim-Subscription-Key": trim(st.azureKey || "")
      };
      var region = trim(st.azureRegion || "");
      if (region && region !== "global") headers["Ocp-Apim-Subscription-Region"] = region;
      var url = API_AZURE + "&to=" + encodeURIComponent(tgtFor("azure", tgt));
      if (src !== "auto") url += "&from=" + encodeURIComponent(src.split("-")[0]);
      reqs.push({
        id: "t" + ti,
        url: url,
        method: "POST",
        headers: headers,
        body: JSON.stringify([{ Text: text }])
      });
      continue;
    }
    if (provider === "google") {
      // Google 的 sl 用 auto 即可；tl 直接透传
      reqs.push({
        id: "t" + ti,
        url: API_GOOGLE + "?client=gtx&dj=1&dt=t&ie=UTF-8&sl=" +
          encodeURIComponent(src) + "&tl=" + encodeURIComponent(tgtFor("google", tgt)) +
          "&q=" + encodeURIComponent(text),
        method: "GET",
        headers: { "Accept": "application/json" }
      });
      continue;
    }
    if (provider === "edge") {
      // Edge 的 from 留空 = 自动检测
      reqs.push({
        id: "t" + ti,
        url: API_EDGE + "?from=" + (src === "auto" ? "" : encodeURIComponent(src)) +
          "&to=" + encodeURIComponent(tgtFor("edge", tgt)) + "&isEnterpriseClient=false",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([text])
      });
      continue;
    }
    // bilibili（Index-Translate 官方 chat 端点）：分段并行，每段独立请求
    //
    // 【为什么按段发而不是整篇一次】chat 端点不带流式，一次请求要等整段生成完；
    // 长文整篇发出去，用户可能干等十几秒。按 700 字切段后并行，首屏时间显著缩短。
    var segs = splitForTranslate(text, 700);
    if (segs.length > 8) segs = segs.slice(0, 8);
    var glossary = trim(st.glossary || "");
    var instruction = trim(st.instruction || "");
    for (var bi = 0; bi < segs.length; bi++) {
      var prompt = buildBiliPrompt(segs[bi], langName(tgt), srcLangName(src), glossary, instruction);
      reqs.push({
        id: "t" + ti + "_" + bi,
        url: API_BILI,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Index-Translate-Client/1.0"
        },
        body: JSON.stringify({
          model: biliModelCode(st.model),
          messages: [{ role: "user", content: prompt }],
          temperature: 0,
          max_tokens: 4096,
          stream: false,
          // 关思考：模型是直接输出译文的训练方式，开了思考 CoT 会顶掉译文
          chat_template_kwargs: { enable_thinking: false }
        })
      });
    }
  }
  // 宿主的 net 通道单轮上限是 8 个请求：三语 + bilibili 分段很容易撞上限。
  // 撞上时截断而不是报错——前几种目标先出结果，比整轮失败好。
  if (reqs.length > 8) reqs = reqs.slice(0, 8);
  return reqs;
}

/**
 * 拼装各目标的译文。
 *
 * @return {results:[{code,name,text}], err?}
 *   results 里只含成功的目标；全部失败才给 err。
 *   部分失败时返回 errors 数组，由展示层标在对应目标上——
 *   三语显示里一种语言失败不该把另外两种也拖黑。
 */
function collectResults(provider, ctx, targets, sourceText) {
  var results = [];
  var errors = [];
  for (var ti = 0; ti < targets.length; ti++) {
    var tgt = targets[ti].code;
    // 源语言与目标相同时不发请求（见 resolveTargets 的说明）：直接用原文填。
    // 这一步必须在「找响应」之前，否则会去找一个根本没发出去的 id，
    // 然后报「请求未发出」——明明一切正常。
    if (targets[ti].needTranslate === false) {
      results.push({ code: tgt, name: langName(tgt), text: String(sourceText == null ? "" : sourceText), sameAsSource: true });
      continue;
    }
    var got = null;
    var err = null;
    if (provider === "bilibili") {
      // 按段序拼接；段数从实际发出的请求反推（id 以 t<ti>_ 开头）
      var out = "";
      var any = false;
      for (var s = 0; s < 8; s++) {
        var rs = findResp(ctx, "t" + ti + "_" + s);
        if (!rs) break;
        any = true;
        if (rs.status !== 200) {
          err = "第 " + (s + 1) + " 段 " + errorOf(provider, rs.status, rs.body);
          break;
        }
        var piece = parseBiliChat(rs.body);
        if (piece == null) {
          err = "第 " + (s + 1) + " 段响应格式异常：" + String(rs.body || "").slice(0, 150);
          break;
        }
        out += piece;
      }
      if (!any) err = err || "请求未发出（net 通道未启用？）";
      else if (!err) got = out;
    } else {
      var r = findResp(ctx, "t" + ti);
      if (!r) {
        err = "请求未发出（net 通道未启用？）";
      } else if (r.status !== 200) {
        if (provider === "deepl" && r.status === 403) err = "HTTP 403 DeepL Key 无效或过期（免费版 Key 以 fx 结尾）";
        else if (provider === "deepl" && r.status === 456) err = "HTTP 456 DeepL 免费额度已用完（每月 50 万字符）";
        else if (provider === "azure" && r.status === 401) err = "HTTP 401 Azure Key 无效";
        else if (provider === "azure" && r.status === 403) {
          err = "HTTP 403 " + (r.body && r.body.indexOf("401070") >= 0
            ? "（区域不匹配：全球资源填 global 或留空）"
            : "（额度用尽或 Key 权限不足）");
        } else err = errorOf(provider, r.status, r.body);
      } else {
        var parsed = provider === "deepl" ? parseDeepl(r.body)
          : provider === "azure" ? parseAzure(r.body)
          : provider === "google" ? parseGoogle(r.body)
          : parseEdge(r.body);
        if (parsed == null) err = engineName(provider) + " 响应格式异常：" + String(r.body).slice(0, 150);
        else got = parsed;
      }
    }
    if (err) errors.push({ code: tgt, name: langName(tgt), err: err });
    else results.push({ code: tgt, name: langName(tgt), text: trim(got) });
  }
  if (results.length === 0) {
    return { err: errors.length ? errors[0].err : "没有拿到译文，换个引擎试试。" };
  }
  return { results: results, errors: errors };
}

function findResp(ctx, id) {
  /* 【分层】netResponses 是宿主回喂的易变缓存，归 ctx.cache。 */
  var arr = (ctx.cache && ctx.cache.netResponses) || ctx.netResponses || [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] && arr[i].id === id) return arr[i];
  }
  return null;
}

/** 截断显示：面板格子塞几万字符会撑爆布局 */
function clip(text, max) {
  var t = String(text == null ? "" : text);
  if (t.length <= max) return { shown: t, truncated: false };
  return { shown: t.slice(0, max) + "\n…（共 " + t.length + " 字符）", truncated: true };
}

/**
 * 上屏排版：点按之后输入框里应该长什么样。
 *
 * 【为什么排版要跟「输出方式」走，而不是固定一种】
 * 用户点译文这一下，想要的结果分两种场景：
 *  - 纯翻译：原文是我不需要的东西，输入框里只该留译文，下一步直接发出去。
 *  - 对照：我要对着原文校读，或者把两种语言一起发出去，原文必须留在里面。
 * 两者没有对错，所以让设置里的「输出方式」同时决定上屏形状——面板上写什么，
 * 点下去就是什么，不需要用户再记住第二套规则。
 *
 * 【为什么段落之间用空行】译文与原文都是自然语言，单换行在多数聊天框里
 * 会被压成一行（Markdown 语义里单换行等于空格），对照就散架了。空行是
 * 唯一定义明确的分段方式。
 *
 * 【语言标签怎么放】多语言时每段前面加「【英语】」这类短标签：
 * 光靠「原文 / 译文 / 译文」的先后顺序，读者要自己数第几段是什么语言，
 * 而中日文之间不加标签时甚至分不出哪段是原文。标签只在多语言时加，
 * 单语言加标签是噪音。部分译文失败时标签仍有意义——那一段会明确写失败原因，
 * 不会让读者以为少了一段是排版错。
 *
 * @param query   原文（输入框全文）
 * @param results 译文数组 [{code,name,text,sameAsSource}]
 * @param mode    pure | bilingual | trilingual
 */
/**
 * 内置排版样式。
 *
 * 【为什么做成「样式」而不是几个零散开关】排版是整体观感：标签换一种括号、
 * 分隔换一条线、原文放上还是放下，单独换一项常常比原来更难看。
 * 把成套的组合命名存起来，用户挑一个就整体变样，不用逐项调。
 *
 * 【每项字段】
 *   id      写进设置的值
 *   label   设置页显示名
 *   tag     标签渲染：{name} 会被替换成语言名或「原文」
 *   sep     段与段之间的分隔串
 *   srcFirst 原文放在最前(true)还是最后(false)
 *   srcTag  原文那一段的标签文字（空串 = 不加标签）
 *   sameSrcTag 与源语言相同的那段用什么标签
 *
 * 【为什么原文位置可选】对照阅读有两种习惯：想先看原话的人要原文在上，
 * 想先看译文的人（尤其对照着改文案时）要原文在下。这是同一条需求的两种用法，
 * 不是偏好——所以做成样式的一部分，而不是再开一个开关。
 */
var LAYOUTS = {
  // 默认：方括号标签 + 空行分隔，原文在上。最朴素，放到任何聊天框都不刺眼。
  bracket: {
    label: "方括号标签（【原文】【英语】）",
    tag: "【{name}】",
    sep: "\n\n",
    srcFirst: true,
    srcTag: "【原文】",
    sameSrcTag: "【原文】"
  },
  // 破折号：用「—— 英语 ——」当分隔，像小标题。视觉分隔更强，适合长段落。
  dash: {
    label: "破折号小标题（—— 英语 ——）",
    tag: "—— {name} ——",
    sep: "\n\n",
    srcFirst: true,
    srcTag: "—— 原文 ——",
    sameSrcTag: "—— 原文 ——"
  },
  // 方头括号：日式排版常用的「■ 英语」，紧凑，不占空行。
  square: {
    label: "紧凑方标（■ 英语）",
    tag: "■ {name}",
    sep: "\n",
    srcFirst: true,
    srcTag: "■ 原文",
    sameSrcTag: "■ 原文"
  },
  // 冒号式：语言名后直接跟冒号，正文接在同一行，最省纵向空间。
  inline: {
    label: "单行紧凑（英语：正文）",
    tag: "{name}：",
    sep: "\n",
    srcFirst: true,
    srcTag: "原文：",
    sameSrcTag: "原文：",
    inlineBody: true
  },
  // 原文在后：只改顺序，标签仍用方括号。给「先看译文」的用法。
  quoteLast: {
    label: "译文在前（原文放最后）",
    tag: "【{name}】",
    sep: "\n\n",
    srcFirst: false,
    srcTag: "【原文】",
    sameSrcTag: "【原文】"
  },
  // 无标签：只有空行分隔。多语言时必须靠顺序辨认，适合只翻两种语言的场景。
  plain: {
    label: "无标签（仅空行分隔）",
    tag: "",
    sep: "\n\n",
    srcFirst: true,
    srcTag: "",
    sameSrcTag: ""
  },
  // Markdown 引用：给支持 Markdown 的聊天框用，语言名作二级标题。
  markdown: {
    label: "Markdown（## 英语）",
    tag: "## {name}",
    sep: "\n\n",
    srcFirst: true,
    srcTag: "## 原文",
    sameSrcTag: "## 原文"
  }
};

/** 取样式定义；设置值不认识时退回 bracket，不让「填错一个词就排版崩掉」发生 */
function layoutDef(id) {
  return LAYOUTS[id] || LAYOUTS.bracket;
}

/**
 * 上屏排版。
 *
 * @param query   输入框原文
 * @param results [{code,name,text,sameAsSource}]
 * @param mode    effectiveMode() 的结果（pure / bilingual）
 * @param style   排版样式 id（LAYOUTS 的键）
 */
function layoutUp(query, results, mode, style) {
  var def = layoutDef(style);
  var multi = results.length > 1;
  var q = trim(String(query == null ? "" : query));

  // 组装译文块。多语言时才加标签——单语言加「【英语】」是纯噪音：
  // 用户已经知道自己在翻成英语，标签只是占地方。
  var blocks = [];
  for (var i = 0; i < results.length; i++) {
    var body = trim(results[i].text);
    if (!body) body = "（" + results[i].name + " 译文为空）";
    // 与源语言相同的那段（needTranslate=false）用 sameSrcTag：
    // 标成【简体中文】会让读者以为这是翻译结果，实际一个字都没翻。
    var label = results[i].sameAsSource ? def.sameSrcTag : def.tag.split("{name}").join(results[i].name);
    if (!multi || !def.tag) {
      // 单语言 / 无标签样式：不套标签
      blocks.push(body);
    } else if (def.inlineBody) {
      blocks.push(label + body);
    } else {
      blocks.push(label + "\n" + body);
    }
  }

  // 纯翻译：原文不参与，只有译文
  if (mode === "pure") return blocks.join(def.sep);

  // 原文段落：不加标签时就是纯正文；加了标签则标签独占一行（inline 样式同行）
  var head = def.srcTag
    ? (def.inlineBody ? def.srcTag + q : def.srcTag + "\n" + q)
    : q;

  // 原文与第一个译文完全相同（源语言就在目标里且排第一）时不重复贴：
  // 那等于同一个段落写两遍。
  var firstSame = results.length > 0 && results[0].sameAsSource &&
                  trim(results[0].text) === q;
  if (firstSame) blocks = blocks.slice(1);

  if (def.srcFirst) {
    return [head].concat(blocks).join(def.sep);
  }
  return blocks.concat([head]).join(def.sep);
}

/**
 * 实际生效的排版模式：以**拿到的语言数量**为准，而不是设置里的手选值。
 *
 * 【为什么必须这样】「输出方式」是用户先选的，而「拿到几种语言」由目标和引擎共同决定：
 * 选了双语但只设了一种目标 → 只有一种译文；选了三语但第二种目标没填 → 同上；
 * 三语里某一种目标正好等于源语言 → 那一段用原文顶替（见 resolveTargets）。
 * 早先排版直接读设置值，于是这三种情况都会出现「结果被排版吃掉」：
 * 明明拿到了中文+日语，却因为 mode=trilingual 而进了只按双语处理的分支。
 *
 * 现在的规则是：模式只表达**意图**（要不要带原文），语言数量永远按实际结果来。
 *   pure                    → 只给译文，几段就几段
 *   其它（要带原文）           → 原文 + 所有译文，几段就几段
 * 这样单语、双语、三语都不会因为设置不同步而少东西。
 */
function effectiveMode(st, results) {
  var want = String(st.mode || "pure");
  // 纯翻译就是纯翻译：用户明确不要原文
  if (want === "pure") return "pure";
  // 要原文的模式（bilingual / trilingual）在排版上完全一致：
  // 都是「原文 + 全部译文」。区别只在于有几段译文——而那由目标决定，不由模式决定。
  // 所以这里统一成 bilingual，让下游只判断「带不带原文」这一件事。
  return "bilingual";
}

/**
 * 结果面板。
 *
 * 【三种设置值，两种排版】
 * 设置里的 pure / bilingual / trilingual 是给用户表达的意图，但真正决定
 * 界面上有几个页签、每页几段的，是**实际拿到的语言数量**：
 *  - 1 种译文 → 只有「译文」页，没有「对照」页（对照页里原文旁边只有一段译文，
 *    那不是对照，是把同一句话读两遍）
 *  - 2 种及以上 → 多出「对照」页；并且给一个「一行一语言」的并排页
 *
 * 【为什么不再依赖 mode 开关页签】见 effectiveMode 的说明。
 * 现在的行为是：设什么模式都不会让结果少一段，最坏情况只是多出一个没用的页签。
 *
 * 【每一格都可单独上屏】译文按语言分成独立格子（而不是拼成一段），
 * 因为用户的下一步动作常常是「只把日语那一份发出去」。拼成一段就做不到。
 *
 * 【上屏 = 覆盖输入框，不是追加】见 layoutUp 与 REPLACE 的注释：
 * 翻译的语义是「换成」，插入会把原文和译文拼在一起，用户得自己删原文。
 */
function resultPanel(res, query, st) {
  var results = res.results || [];
  var errors = res.errors || [];
  var mode = effectiveMode(st, results);
  var langs = results.length;
  var srcName = st.source === "auto" ? "自动" : langName(st.source);
  var header = srcName + " → " + results.map(function (r) { return r.name; }).join(" + ");
  var MAX = 4000;
  var upHint = mode === "pure" ? "只留译文" : "原文 + 译文";

  // 译文页：一格一语言，全部可上屏
  var tCells = [];
  if (errors.length) {
    for (var e = 0; e < errors.length; e++) {
      tCells.push({ text: "⚠ " + errors[e].name + " 失败：" + errors[e].err, commit: "" });
    }
  }
  // 全部译文一次性上屏：多语言时用户最常做的动作是「几种都要」，
  // 逐格点两次会把第一次的结果覆盖掉，所以给一个整包格子。
  if (langs > 1) {
    tCells.push({
      text: "⤓ 全部一起上屏（" + upHint + "）",
      commit: REPLACE + layoutUp(query, results, mode, st.layout)
    });
  }
  for (var i = 0; i < langs; i++) {
    var c = clip(results[i].text, MAX);
    // 与源语言相同的那一段标「原文」，标语言名会让读者以为这是翻译结果
    var tag = results[i].sameAsSource ? "原文" : results[i].name;
    if (langs > 1) {
      tCells.push({ text: "【" + tag + "】" + (results[i].sameAsSource ? "（与源语言相同，未翻译）" : ""), commit: "" });
    }
    // 单格上屏也按当前排版：点「日语」这一格得到「原文 + 日语」，
    // 与整包上屏形状一致，只差语言数量。
    tCells.push({
      text: c.shown,
      commit: REPLACE + layoutUp(query, [results[i]], mode, st.layout),
      span: 1
    });
  }
  tCells.push({
    text: langs > 1
      ? "↑ 点任一段：按当前输出方式覆盖输入框（" + header + "）"
      : "↑ 点按覆盖输入框（" + header + "）",
    commit: ""
  });
  /* 【纯译文进剪贴板】
   *
   * 上屏走的是 layoutUp：按当前排版拼成「原文
────
译文」这种带标签的样子，
   * 那是给「边看边改」用的。但译文最常见的用途是**发给别人**或粘进外语对话，
   * 那时候要的是干净的目标语言文本，多一行原文反而要手动删。
   * 所以单独给一条剪贴板入口：只放译文，不要原标题、不要源文。 */
  (function () {
    var pure = [];
    for (var pz = 0; pz < langs; pz++) {
      if (results[pz].sameAsSource) continue;
      pure.push(String(results[pz].text == null ? "" : results[pz].text).trim());
    }
    if (pure.length) {
      tCells.push({
        text: "📋 复制纯译文（" + (langs > 1 ? "共 " + pure.length + " 种" : "不带原文") + "）",
        commit: CLIP + pure.join("\n\n")
      });
    }
  })();
  var tabs = [{ label: "译文", body: { type: "grid", cols: 1, cells: tCells } }];

  // 对照页：只在真的要「对照」时出现——即拿到 2 种以上译文。
  // 只有 1 种时原文与译文上下排，读者看到的是两段同一内容的两种写法，
  // 那是「译文页」已经给过的东西，不需要第二个页签。
  if (mode !== "pure" && langs >= 1) {
    var qc = clip(query, MAX);
    var pCells = [];
    pCells.push({ text: "【原文】", commit: "" });
    pCells.push({ text: qc.shown, commit: REPLACE + String(query) });
    for (var k = 0; k < langs; k++) {
      var cc = clip(results[k].text, MAX);
      var ktag = results[k].sameAsSource ? "原文" : results[k].name;
      pCells.push({ text: "──── " + ktag + " ────", commit: "" });
      pCells.push({ text: cc.shown, commit: REPLACE + layoutUp(query, [results[k]], mode, st.layout) });
    }
    tabs.push({ label: "对照", body: { type: "grid", cols: 1, cells: pCells } });
  }

  // 「并排」页：一行一语言，适合逐句对照阅读。
  // 触发条件改成「拿到 2 种以上」而不是「设了三语」——两者原本绑在一起，
  // 于是设了三语但只拿到一种时，这一页永远不出现；反之设了双语却拿到两种时，
  // 这一页又该出现却没出现。按实际结果判断，页签才跟内容对得上。
  if (langs >= 2) {
    var lineCells = [];
    var srcTag = (st.source && st.source !== "auto") ? langShort(st.source) : "原文";
    lineCells.push({ text: srcTag + "｜" + clip(query, 300).shown, commit: REPLACE + String(query) });
    for (var m = 0; m < langs; m++) {
      var mtag = langShort(results[m].code);
      lineCells.push({
        text: (results[m].sameAsSource ? "原文" : mtag) + "｜" + clip(results[m].text, 300).shown,
        commit: REPLACE + layoutUp(query, [results[m]], mode, st.layout)
      });
    }
    tabs.push({ label: "并排", body: { type: "grid", cols: 1, cells: lineCells } });
  }

  // 结果里只有原文一段（全目标都与源语言相同时会走到这里）：
  // 给一句说明，让用户知道「没翻」是配置的结果，不是插件坏了。
  if (langs === 1 && results[0].sameAsSource) {
    tabs[0].body.cells.unshift({
      text: "⚠ 这次没有发生翻译：唯一的目标语言与源语言相同（都是「" + langName(results[0].code) +
            "」）。\n换个目标语言，或把源语言改成「自动识别」。",
      commit: ""
    });
  }

  return { type: "tabs", activeTab: "译文", tabs: tabs };
}


/** 写设置通道（与宿主 PluginPanelWindow.SETTINGS_PREFIX 一致） */
var SETTINGS = "\uE003SETTING\uE003";
/** 动作通道：点按回喂 JSON，插件据此重渲染 */
var ACTION = "\uE002ACTION\uE002";
/* 写剪贴板通道（与宿主 PluginPanelWindow.CLIPBOARD_PREFIX 逐字符一致）。
 * 前缀之后的原文直接进系统剪贴板，不上屏。
 *
 * 【与 REPLACE 的分工】REPLACE 是「把结果换进输入框」——用户接下来还要在
 * 输入框里编辑；剪贴板是「把这结果拿走」——用户下一步是切到别的 App 粘贴。
 * 译文两种需求都有，所以两条入口并存，不是二选一。 */
var CLIP = "\uE016CLIP\uE016";

/** 一个「点一下就把某个设置改成某值」的选项格 */
function optCell(label, current, value, key) {
  return {
    text: (current === value ? "● " : "○ ") + label,
    // 写设置走宿主通道：宿主只校验 key 属于本插件声明项，不解释 value。
    // 写完宿主会自动以「无 action」重渲染，于是新设置立刻生效并重新翻译。
    commit: SETTINGS + JSON.stringify({ set: [{ key: key, value: value }] })
  };
}

/**
 * 面板主入口。
 *
 * 【为什么必须有面板控制】
 * 翻译的两个关键选择——「翻成什么语言」与「怎么显示」——是**任务级**的：
 * 这一刻要把一段日语看明白（日→中，纯译文），下一刻要把一句中文发给韩国客户
 * （中→韩，双语对照）。把它们全埋在设置页里，用户每换一次场景就得退出面板、
 * 進设置、退出设置、重开面板，四步才能看到结果。
 * 所以面板里直接给一组开关，点一下立刻用新配置重译。
 *
 * 【为什么不用 ctx.action 记临时选择】
 * 临时选择只活这一次渲染，关掉面板就丢——用户下次进来还得重选。
 * 走 SETTINGS 通道写进设置，下次打开还是上次那套，且设置页里能改到同一份值，
 * 两处不打架。
 */
function renderPanel(query, ctx) {
  try {
    /* 【agent 适配】call_plugin 把参数同时塞进 args 与 ctx.arg；这里显式以 ctx.arg 为准，
     * 不再依赖「query 恰好等于参数」这个巧合（用户手敲命令时 ctx.arg 也是同一段文本）。 */
    if (ctx && ctx.arg != null && String(ctx.arg) !== "") query = String(ctx.arg);
    /* 【分层】settings（引擎/语言/模式）归 config，netResponses 归 cache。
     * 先读分层路径再回退顶层旧名，旧宿主上仍可跑。 */
    var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
    var provider = st.provider || "google";
    // 只做「认不认识」的校验，不做「只准免钥引擎」的白名单：
    // 这里曾经只放行 google/edge/bilibili，于是用户在设置里选了 DeepL 或 Azure，
    // 一进面板就被悄悄改回谷歌——deeplKey/azureKey 的前置校验永远走不到。
    if (!ENGINE_NAMES[provider]) provider = "google";
    var text = trim(query);
    var mode = st.mode || "pure";

    // ── 源语言：本地字符判定，不发探测请求 ──
    //
    // 【为什么不再探测】net 通道是「发一次、回喂一次」。探测意味着面板要跑两轮：
    // 第一轮发探测、第二轮发正式翻译。用户看到的是转两次圈才出结果，
    // 而且任一轮失败就停在那儿——「卡住」的观感就是这么来的。
    // 判定语言只需要看字符，进程内算完就发正式请求，一轮到底。
    var declared = st.source || "auto";
    var detected = (declared === "auto") ? detectSourceText(text) : null;
    var resolved = resolveTargets(st, detected);

    // 循环模式但判不出语言（纯数字、纯符号）：退回组内全部语言。
    // 不猜——猜错会把中文翻成中文。宁可多给一段，也要让用户看到东西。
    if (st.cycle === "true" && !resolved.targets.length && text) {
      var allCodes = LANG_GROUPS[st.group || "cjk"] || LANG_GROUPS.cjk;
      var fb = [];
      for (var fi = 0; fi < allCodes.length; fi++) {
        fb.push({ code: allCodes[fi], name: langName(allCodes[fi]) });
      }
      resolved = { needsDetect: false, source: declared === "auto" ? "auto" : declared, targets: fb };
    }

    var targets = resolved.targets;
    var srcLang = resolved.source || declared;
    var ctrl = controlTab(provider, st, targets, mode, srcLang);

    // 输入框为空：只给控制页 + 说明，不发请求
    if (!text) {
      return {
        type: "tabs", activeTab: "设置",
        tabs: [{
          label: "设置",
          body: { type: "grid", cols: 1, cells: [
            { text: "先在输入框里打字，再来打开面板就能直接看到译文。\n下面是本次翻译的选项，选好一次就会记住。", commit: "" }
          ].concat(ctrl.cells) }
        }]
      };
    }

    // 没有任何可产出的目标
    //
    // 两种成因，提示要分开写，否则用户不知道往哪改：
    //  循环模式：语言组里只有源语言一种（例如单语组，或组配错了）
    //  指定模式：选的目标语言全等于源语言
    if (targets.length === 0) {
      var why = (st.cycle === "true")
        ? "循环范围「" + groupName(st.group || "cjk") + "」里只有「" + langName(srcLang) +
          "」一种语言，没有别的可产出。\n换一个更大的循环范围，或把源语言改成「自动识别」。"
        : "源语言与目标语言相同（都是「" + langName(srcLang) + "」），翻了也是原文。\n" +
          "把源语言改成「自动识别」，或换一个目标语言。";
      return {
        type: "tabs", activeTab: "设置",
        tabs: [
          { label: "设置", body: { type: "grid", cols: 1, cells: [
            { text: why, commit: "" }
          ].concat(ctrl.cells) } }
        ]
      };
    }

    // 密钥前置校验：没填 Key 就不发请求，免得撞 403 才知道
    if (provider === "deepl" && !trim(st.deeplKey)) {
      return {
        type: "tabs", activeTab: "设置",
        tabs: [{ label: "设置", body: { type: "grid", cols: 1, cells: [
          { text: "选了 DeepL 但没填 Key。\n去 deepl.com/pro-api 免费注册，把 Key 填进插件设置 → 密钥。", commit: "" }
        ].concat(ctrl.cells) } }]
      };
    }
    if (provider === "azure" && !trim(st.azureKey)) {
      return {
        type: "tabs", activeTab: "设置",
        tabs: [{ label: "设置", body: { type: "grid", cols: 1, cells: [
          { text: "选了 Azure 但没填 Key。\n去 portal.azure.com 创建 Translator 资源后，把 Key 填进插件设置 → 密钥。", commit: "" }
        ].concat(ctrl.cells) } }]
      };
    }

    // 第一轮：发请求
    /* 【这里判的是「有没有回喂」而不是读数据】netResponses 为 undefined 表示
     * 宿主还没替我们把请求跑完；一旦回填（哪怕空数组）就是第二轮。
     * 所以要连分层一起看：只看顶层的话，分层已回填、顶层别名没同步的宿主上
     * 会被误判成「还是第一轮」，于是无限重复发请求。
     * 用 `!x` 对 undefined / 缺字段都成立，空数组也是「有」——与原来语义一致。 */
    var hasNetResp = !!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses);
    if (!hasNetResp) {
      var reqs = buildRequests(provider, text, st, targets);
      // net 指令本身不带 UI（宿主只解析 requests/waiting），所以这里只能给
      // 一句等待文案。控制页会在结果出来后作为「设置」页附上——看结果时
      // 顺手就能改条件重译，不必退出面板。
      return {
        type: "net", requests: reqs,
        waiting: "正在翻译…" + engineName(provider) + " → " +
                 targets.map(function (t) { return t.name; }).join(" + ")
      };
    }

    // 第二轮：拼结果
    var res = collectResults(provider, ctx, targets, text);
    if (res.err && !res.results) {
      return {
        type: "tabs", activeTab: "设置",
        tabs: [{ label: "设置", body: { type: "grid", cols: 1, cells: [
          { text: "⚠ " + res.err, commit: "" },
          { text: "换一个引擎试试（下面第一组）。", commit: "" }
        ].concat(ctrl.cells) } }]
      };
    }
    var panel = resultPanel(res, text, st);
    // 结果页后面追加「设置」页：看完就能改条件重译，不必退出面板
    panel.tabs.push({ label: "设置", body: { type: "grid", cols: 1, cells: ctrl.cells } });
    return panel;
  } catch (e) {
    return { type: "label", text: "面板错误: " + (e && e.message ? e.message : e) };
  }
}

/**
 * 控制页的格子集合：引擎 / 第一目标 / 第二目标 / 显示样式。
 *
 * 每项一行标题 + 若干选项格（cols=1，include 的选项一字排开太长，
 * 所以每个选项独占一格）。选项少而语义清楚，比双层弹窗好点。
 */
function controlTab(provider, st, targets, mode, srcLang) {
  var cells = [];

  // 引擎
  cells.push({ text: "引擎", commit: "" });
  var engines = ["google", "edge", "bilibili", "deepl", "azure"];
  for (var i = 0; i < engines.length; i++) {
    cells.push(optCell(engineName(engines[i]), provider, engines[i], "provider"));
  }

  // 循环模式开关 + 语言组
  //
  // 【放在最上面】它是「翻译策略」层面的选择，优先级高于「翻成什么语言」：
  // 开了循环，下面那两组目标语言就不起作用了；关掉才需要选。
  var cycling = st.cycle === "true";
  cells.push({ text: "翻译方式", commit: "" });
  cells.push(optCell("多态循环（输入哪国话，就出其余各国）", cycling ? "true" : "false", "true", "cycle"));
  cells.push(optCell("指定目标语言（自己选翻成什么）", cycling ? "true" : "false", "false", "cycle"));

  if (cycling) {
    var g = st.group || "cjk";
    cells.push({ text: "循环范围（点选就换组）", commit: "" });
    var groups = ["cjk", "cjkk", "zhtw"];
    var gLabels = { cjk: "中英日", cjkk: "中英日韩", zhtw: "简繁英日" };
    for (var gi = 0; gi < groups.length; gi++) {
      cells.push(optCell(gLabels[groups[gi]] + " 互转", g, groups[gi], "group"));
    }
    // 当前这次实际会产出什么，直接写出来——比让用户自己推「组内减源语言」清楚
    if (targets && targets.length) {
      var outs = [];
      for (var ti2 = 0; ti2 < targets.length; ti2++) outs.push(targets[ti2].name);
      cells.push({
        text: "本次输入「" + langName(srcLang) + "」→ 产出：" + outs.join(" + "),
        commit: ""
      });
    }
  } else {
    // 第一目标语言
    cells.push({ text: "翻成（第一语言）", commit: "" });
    var t1 = st.target || "zh-CN";
    for (var a = 0; a < LANGS.length; a++) {
      cells.push(optCell(LANGS[a].name, t1, LANGS[a].code, "target"));
    }

    // 第二目标语言
    cells.push({ text: "再翻成（第二语言，可不要）", commit: "" });
    var t2 = st.target2 || "none";
    cells.push(optCell("不要（只翻一种）", t2, "none", "target2"));
    for (var b = 0; b < LANGS.length; b++) {
      cells.push(optCell(LANGS[b].name, t2, LANGS[b].code, "target2"));
    }
  }

  // 上屏样式：只表达「要不要带原文」，语言数量由实际结果决定
  //
  // 【为什么选项文案改了】原来写「三语对照（原文 + 两种译文）」，而它其实并不
  // 决定产出几种语言——那由目标决定。用户选了「三语」但只配一种目标，
  // 就会疑惑「为什么没有三语页」。现在选项说的是它真正管的事。
  cells.push({ text: "上屏样式", commit: "" });
  cells.push(optCell("只要译文", mode, "pure", "mode"));
  cells.push(optCell("原文 + 全部译文", mode, "bilingual", "mode"));

  // 排版样式：只在「带原文」或「多种语言」时才看得出效果，
  // 但仍然一直显示——藏起来的话用户会以为这个功能不存在。
  cells.push({ text: "排版样式（点选即时生效）", commit: "" });
  var curLayout = st.layout || "bracket";
  var order = ["bracket", "dash", "square", "inline", "quoteLast", "plain", "markdown"];
  for (var li = 0; li < order.length; li++) {
    cells.push(optCell(LAYOUTS[order[li]].label, curLayout, order[li], "layout"));
  }
  // 给一眼预览：用真实的 Hello World 样例按当前样式排一遍。
  // 比读选项名直观得多——标签好不好看、空行够不够，只有看到真排版才知道。
  // 纯译文模式也给预览：多语言时标签仍然在，只是没有原文那一段。
  if (targets && targets.length) {
    cells.push({
      text: (mode === "pure" ? "预览（只给译文）：" : "预览（按当前配置上屏后的样子）：") +
            "\n" + layoutPreview(targets, mode, curLayout, srcLang)
    });
  }

  // 源语言
  cells.push({ text: "源语言", commit: "" });
  var src = st.source || "auto";
  cells.push(optCell("自动识别", src, "auto", "source"));
  for (var c2 = 0; c2 < LANGS.length; c2++) {
    cells.push(optCell(LANGS[c2].name, src, LANGS[c2].code, "source"));
  }

  return { cells: cells };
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
