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
 * 解析「要翻成哪几种语言」。
 *
 * 【为什么用 target + target2 两个单选，而不是一个多选】
 * 宿主设置项的 select 是单选语义，没有多选控件。而实际需求只有
 * 「一种目标」与「两种目标（三语）」，两个单选已能完整表达，
 * 再做一套多选 UI 反而要改宿主。
 *
 * @return [{code,name}]，最多两项，且不含与源语言重复的目标
 */
function resolveTargets(st) {
  var src = st.source || "auto";
  var out = [];
  var t1 = st.target || "zh-CN";
  if (LANG_NAMES[t1]) out.push({ code: t1, name: langName(t1) });
  var t2 = st.target2 || "none";
  // 「不要第二语言」与「与第一语言相同」都跳过：重复请求同一目标是纯浪费
  if (t2 !== "none" && t2 !== t1 && LANG_NAMES[t2]) {
    out.push({ code: t2, name: langName(t2) });
  }
  // 源语言与目标相同时翻出来就是原文，直接挡住并给出可读原因
  if (src !== "auto") {
    var kept = [];
    for (var i = 0; i < out.length; i++) {
      if (out[i].code !== src) kept.push(out[i]);
    }
    out = kept;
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
function collectResults(provider, ctx, targets) {
  var results = [];
  var errors = [];
  for (var ti = 0; ti < targets.length; ti++) {
    var tgt = targets[ti].code;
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
  var arr = ctx.netResponses || [];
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
 * 结果面板。
 *
 * 【三种显示模式】
 *  - pure       ：只给译文，一格一语言
 *  - bilingual  ：原文 + 译文 两栏对照
 *  - trilingual ：原文 + 译文1 + 译文2，三种语言逐行并列
 *
 * 【每一格都可单独上屏】译文按语言分成独立格子（而不是拼成一段），
 * 因为用户的下一步动作常常是「只把日语那一份发出去」。拼成一段就做不到。
 */
function resultPanel(res, query, st) {
  var results = res.results || [];
  var errors = res.errors || [];
  var mode = st.mode || "pure";
  var srcName = st.source === "auto" ? "自动" : langName(st.source);
  var header = srcName + " → " + results.map(function (r) { return r.name; }).join(" + ");
  var MAX = 4000;

  // 译文页：一格一语言，全部可上屏
  var tCells = [];
  if (errors.length) {
    for (var e = 0; e < errors.length; e++) {
      tCells.push({ text: "⚠ " + errors[e].name + " 失败：" + errors[e].err, commit: "" });
    }
  }
  for (var i = 0; i < results.length; i++) {
    var c = clip(results[i].text, MAX);
    // 多语言时给每段加语言名，单语言时只在底部标目标语言，省一行高度
    if (results.length > 1) {
      tCells.push({ text: "【" + results[i].name + "】", commit: "" });
    }
    tCells.push({ text: c.shown, commit: results[i].text, span: 1 });
  }
  tCells.push({
    text: results.length > 1 ? "↑ 点任一段上屏对应译文" : "↑ 点按上屏（" + header + "）",
    commit: ""
  });
  var tabs = [{ label: "译文", body: { type: "grid", cols: 1, cells: tCells } }];

  // 对照页：原文与译文逐段并列，方便校读
  if (mode === "bilingual" || mode === "trilingual") {
    var qc = clip(query, MAX);
    var pCells = [];
    pCells.push({ text: "【原文】", commit: "" });
    pCells.push({ text: qc.shown, commit: query, span: 1 });
    for (var k = 0; k < results.length; k++) {
      var cc = clip(results[k].text, MAX);
      pCells.push({ text: "──── " + results[k].name + " ────", commit: "" });
      pCells.push({ text: cc.shown, commit: results[k].text, span: 1 });
    }
    tabs.push({ label: "对照", body: { type: "grid", cols: 1, cells: pCells } });
  }

  // 三语：额外给一页「一行三语」，适合逐句对照阅读
  if (mode === "trilingual" && results.length >= 2) {
    var lineCells = [];
    // 源语言「自动」时标「原文」，不要把内部代号 auto 印到界面上。
    var srcTag = (st.source && st.source !== "auto") ? langShort(st.source) : "原文";
    lineCells.push({ text: srcTag + "｜" + clip(query, 300).shown, commit: query });
    for (var m = 0; m < results.length; m++) {
      lineCells.push({
        text: langShort(results[m].code) + "｜" + clip(results[m].text, 300).shown,
        commit: results[m].text
      });
    }
    tabs.push({ label: "三语", body: { type: "grid", cols: 1, cells: lineCells } });
  }

  return { type: "tabs", activeTab: "译文", tabs: tabs };
}


/** 写设置通道（与宿主 PluginPanelWindow.SETTINGS_PREFIX 一致） */
var SETTINGS = "\uE003SETTING\uE003";
/** 动作通道：点按回喂 JSON，插件据此重渲染 */
var ACTION = "\uE002ACTION\uE002";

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
    var st = ctx.settings || {};
    var provider = st.provider || "google";
    // 只做「认不认识」的校验，不做「只准免钥引擎」的白名单：
    // 这里曾经只放行 google/edge/bilibili，于是用户在设置里选了 DeepL 或 Azure，
    // 一进面板就被悄悄改回谷歌——deeplKey/azureKey 的前置校验永远走不到。
    if (!ENGINE_NAMES[provider]) provider = "google";
    var text = trim(query);
    var targets = resolveTargets(st);
    var mode = st.mode || "pure";

    var ctrl = controlTab(provider, st, targets, mode);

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

    // 源语言 = 目标语言：翻出来就是原文，当场说清楚而不是发一次请求再显示一样的内容
    if (targets.length === 0) {
      return {
        type: "tabs", activeTab: "设置",
        tabs: [
          { label: "设置", body: { type: "grid", cols: 1, cells: [
            { text: "源语言与目标语言相同（都是「" + langName(st.source) + "」），翻了也是原文。\n" +
                    "把源语言改成「自动识别」，或换一个目标语言。", commit: "" }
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
    if (!ctx.netResponses) {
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
    var res = collectResults(provider, ctx, targets);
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
function controlTab(provider, st, targets, mode) {
  var cells = [];

  // 引擎
  cells.push({ text: "引擎", commit: "" });
  var engines = ["google", "edge", "bilibili", "deepl", "azure"];
  for (var i = 0; i < engines.length; i++) {
    cells.push(optCell(engineName(engines[i]), provider, engines[i], "provider"));
  }

  // 第一目标语言
  cells.push({ text: "翻成（第一语言）", commit: "" });
  var t1 = st.target || "zh-CN";
  for (var a = 0; a < LANGS.length; a++) {
    cells.push(optCell(LANGS[a].name, t1, LANGS[a].code, "target"));
  }

  // 第二目标语言（选了就变三语）
  cells.push({ text: "再翻成（第二语言，可不要）", commit: "" });
  var t2 = st.target2 || "none";
  cells.push(optCell("不要（双语）", t2, "none", "target2"));
  for (var b = 0; b < LANGS.length; b++) {
    cells.push(optCell(LANGS[b].name, t2, LANGS[b].code, "target2"));
  }

  // 显示样式
  cells.push({ text: "显示样式", commit: "" });
  cells.push(optCell("纯翻译（只给译文）", mode, "pure", "mode"));
  cells.push(optCell("双语对照（原文 + 译文）", mode, "bilingual", "mode"));
  cells.push(optCell("三语对照（原文 + 两种译文）", mode, "trilingual", "mode"));

  // 样式与目标数不匹配时提醒（不阻止，用户可能正要去选第二语言）
  if (mode === "trilingual" && targets.length < 2) {
    cells.push({
      text: "⚠ 选了三语显示，但只设了一种目标语言。\n在上面「再翻成」里选一种，才会多出「三语」页。",
      commit: ""
    });
  }
  if (mode === "bilingual" && targets.length > 1) {
    cells.push({
      text: "提示：设了两种目标语言但选了双语显示。\n想要两种译文请选「三语对照」。",
      commit: ""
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
