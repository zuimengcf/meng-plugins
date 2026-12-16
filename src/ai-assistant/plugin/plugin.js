/**
 * AI 助手 · plugin.js
 *
 * 面板型联网插件（action=panel, ui=frame, net.enabled=true）。
 * 三个功能：
 *   ① 词典：读输入框全文（ctx.query），AI 给出解释
 *   ② 回复：读最近 10 分钟内复制的**全部**文本（ctx.clipboard，按时间顺序、换行分隔），
 *      AI 据此理解上下文并生成回复
 *   ③ 润色：读输入框全文，AI 按所选风格润色（9 种风格 + 自定义）
 *
 * 【关键约定：跨轮状态】
 *   net 多轮渲染时，宿主每轮用同一份 ctx 重新调用 renderPanel——
 *   脚本内对 ctx.action 的修改**不会跨轮保留**。
 *   因此状态机不依赖 action.stage，改为按 netResponses 里响应的 id 判断：
 *   - 收到 id="search" 的响应 → 搜索已完成 → 发 AI 请求
 *   - 收到 id="ai" 的响应 → AI 已完成 → 渲染结果
 *   这样无论走「搜索→AI」两轮还是「直问 AI」一轮，逻辑都自洽。
 *
 * 协议（NetForwarder）：
 *   请求 {id, method, url, headers, body}
 *   响应 [{id, status, body} | {id, status:0, error}]
 *   - status=0：网络层失败/被拒（开关/限额/超时），error 有原因
 *   - 其他非 200：HTTP 错误（401 密钥无效/402 余额尽/429 限流等），body 有服务端信息
 */

var AI_PREFIX = "\uE002ACTION\uE002";
// 宿主通用「面板写设置」通道前缀（必须与宿主 PluginPanelWindow.SETTINGS_PREFIX 逐字符一致）
var SETTINGS_PREFIX = "\uE003SETTING\uE003";
var REPLACE = "\uE000REPLACE\uE000";
// 版本横幅：必须与 manifest.json 的 version 同步。
// 排版进首屏底部，用户一眼能确认「设备上跑的到底是哪一版」——避免改了代码却
// 因为包没装上而反复看到旧行为，把时间浪费在错误的方向上。
var PLUGIN_VERSION = "1.16.2";

// 搜索上下文规模上限：一条结果留多少字、一共取几条。
// 取 8 条是为了让模型有交叉印证的机会；单条 500 字足够覆盖定语与限定条件，
// 再长只是把上下文预算耗在重复内容上（markdown 正文片段一般在 200~300 字）。
var SEARCH_MAX_ITEMS = 8;
var SEARCH_SNIPPET_KEEP = 500;
// 正文抽取（/v1/extract）单篇与合计的字数上限。
//
// 【预算怎么算的】总上下文按 15000 算，搜索那段 8 条 × 500 字已经占掉约 8000，
// 剩下 7000 是正文的地盘。所以合计上限封在 7000，单篇 6000——一篇够用，
// 两篇就会把搜索摘要挤掉一半，模型反而看不到「有哪几条」。
// 上限口径是 UTF-8 字节，7000 字中文约 21KB，远低于宿主回喂的字节预算。
var EXTRACT_KEEP_CHARS = 6000;
var EXTRACT_TOTAL_CHARS = 7000;

// ===== 词典默认提示词 =====
// 三条硬约束，都是实测踩出来的：
//  ①「只输出释义本身」——不这么写，模型爱加「以下是释义：」开场和「希望有帮助」结尾；
//  ②「不要解释你的思考过程」——推理型模型会把 Thinking Process 直接写进正文，
//    而词典结果是**直接替换输入框**的，泄漏进去就是灾难；
//  ③「不要用代码块包裹」——模型习惯给答案套 ```，上屏后用户看到的就是反引号。
//
// 【为什么不写"控制在 N 字内"】推理型模型会把「60 字」当成一个要逐字数一遍的任务：
// 思维链里出现「让我数一下字数：1、2、3…」，白烧几百 token、拖慢十几秒，
// 而且经常数错、还为了凑字数删掉关键信息。
// 用语义化长度（「一句话」「尽量简短」）约束，模型理解意图即可，不必执行计数。
var DEFAULT_DICT_PROMPT = "你是权威词典。对输入的词语或概念给出简洁、准确的解释：先用一句话给出核心定义，再用一句话补充必要说明。语言精炼，尽量简短，使用中文。只输出释义本身，不要加开场白或结束语，不要解释你的思考过程，不要用代码块包裹。";

// 【不做历史默认值迁移】宿主 settingOf 的语义是「存过就用存的，没存就用 manifest 默认值」，
// 所以改默认值本身就能覆盖绝大多数用户。只有真去设置页存过字符串的人才留有旧值，
// 那属于他自己的设置，原样尊重。为这种边角情况写一大坨 LEGACY_* 匹配是纯浪费。
function dictPromptOf(cfg) {
  return (cfg.dictPrompt || "").trim() || DEFAULT_DICT_PROMPT;
}

// ===== 提供商的显示名（首屏「当前模型」行用）=====
var PROVIDER_LABEL = {
  "deepseek": "DeepSeek",
  "zhipu": "智谱 GLM",
  "doubao": "豆包",
  "moonshot": "Kimi",
  "ollama": "Ollama",
  // ── 海外 ──
  "openai": "OpenAI",
  "claude": "Claude",
  "gemini": "Gemini",
  "grok": "Grok",
  "mistral": "Mistral",
  "groq": "Groq",
  "openrouter": "OpenRouter",
  "together": "Together",
  "custom": "自定义"
};

// ===== 搜索提供商的显示名（首屏「搜索」行用）=====
var SEARCH_LABEL = {
  "anysearch": "AnySearch",
  "bocha": "博查",
  "zhipu": "智谱搜索",
  "metaso": "秘塔",
  "deepseek": "DeepSeek 搜索",
  "searxng": "SearXNG",
  // ── 海外 ──
  "tavily": "Tavily",
  "brave": "Brave Search",
  "serper": "Serper（Google）",
  "exa": "Exa",
  "firecrawl": "Firecrawl",
  "jina": "Jina 搜索",
  "custom": "自定义",
  "none": "不联网"
};

// 哪几家搜索提供商**必须填密钥**（没有匿名额度）。
// 用于首屏提前提示，避免用户切到 Tavily/Exa 后点了搜索才看到 401。
var SEARCH_NEEDS_KEY = {
  "bocha": true, "zhipu": true, "metaso": true, "deepseek": true,
  "tavily": true, "brave": true, "serper": true, "exa": true,
  "firecrawl": true,
  // Jina 名义上可匿名，但实测机房/共享 IP 会被判 bad IP reputation 直接 403
  // （返回文本 "AuthenticationRequiredError: …blocked from performing anonymous queries"），
  // 所以按「必须填密钥」处理，首屏提前提示，别让用户以为地址填错了。
  "jina": true
};

// 哪几家搜索提供商的 Base URL 可以自定义（镜像/自建/代理）。
// 注意：海外几家**不建议**随便改地址，但企业网关/中转站确实需要，所以仍放行 custom。
// tavily/serper/exa/brave/firecrawl 的官方端点路径各不相同，改地址一律按「用户填的是完整端点」处理。
var SEARCH_BASE_URL = {
  "anysearch": "https://api.anysearch.com/v1/search",
  "bocha": "https://api.bochaai.com/v1/web-search",
  "zhipu": "https://open.bigmodel.cn/api/paas/v4/web_search",
  "metaso": "https://metaso.cn/api/v1/search",
  "deepseek": "https://api.deepseek.com/v1/tools/search",
  "tavily": "https://api.tavily.com/search",
  "brave": "https://api.search.brave.com/res/v1/web/search",
  "serper": "https://google.serper.dev/search",
  "exa": "https://api.exa.ai/search",
  "firecrawl": "https://api.firecrawl.dev/v1/search",
  "jina": "https://s.jina.ai"
};

// ===== 搜索池：多家搜索接口分摊额度 / 失败顺延 =====
/**
 * 【为什么用 profiles 而不是让人手写文本行】
 * AI 模型那套「多配置」早就证明更好的做法：manifest 声明 type="profiles" 和字段表，
 * 宿主出原生列表界面（新建/编辑/设为主力/删除，逐字段弹窗），序列化全在宿主侧。
 * 让用户在一行里手打「提供商|地址|密钥」既容易打错，也没法用 select 选提供商——
 * 拼错一个字母整行就被跳过，还看不出为什么。
 *
 * 【存储格式】宿主写的是 {"active":"0","items":[{name,provider,url,key}]}。
 * 旧版本（本插件 1.13 早期）存的是文本行；两种都认，老用户的池不会因为升级消失。
 *
 * 【请求 id 约定】池模式第一发 id="search@N"（N=池序号），重试下一发 N+1…；
 * 非池保持 id="search"。宿主原样回喂 id，解析时据此还原「这家响应用的是哪家」，
 * parseSearchResults/parseCitations 各家字段结构不同，必须知道是谁的响应才能解。
 */
function parseSearchPool(cfg) {
  var raw = String(cfg.searchPool || "");
  var out = [];
  if (!raw.trim()) return out;

  // ── 新格式：宿主 profiles 序列化的 JSON ──
  if (raw.trim().charAt(0) === "{") {
    try {
      var d = JSON.parse(raw);
      var arr = (d && (d.items || d.slots)) || [];
      if (Array.isArray(arr)) {
        for (var i = 0; i < arr.length; i++) {
          var it = arr[i] || {};
          var p = String(it.provider || "").trim();
          if (!p || p === "none" || !SEARCH_LABEL[p]) continue;
          out.push({
            provider: p,
            url: String(it.url || "").trim(),
            key: String(it.key || "").trim(),
            name: String(it.name || "").trim()
          });
        }
      }
      return out;
    } catch (e) {
      return out; // JSON 坏了就当没配池，退回单选提供商，别让整条链挂掉
    }
  }

  // ── 旧格式：每行「提供商|地址|密钥」（兼容 1.13 早期版本存下的值）──
  raw.split("\n").forEach(function (line) {
    var t = line.trim();
    if (!t || t.charAt(0) === "#") return;
    var seg = t.split("|");
    var p = String(seg[0] || "").trim();
    if (!p || p === "none") return;
    if (!SEARCH_LABEL[p]) return; // 不认识的提供商整行跳过，别让一行笔误废掉整个池
    out.push({ provider: p, url: String(seg[1] || "").trim(), key: String(seg[2] || "").trim(), name: "" });
  });
  return out;
}
/** 把池条目覆盖到一份 cfg 副本上（不动原 settings），后续构造/解析零改动 */
function poolCfg(cfg, entry) {
  var c = {};
  for (var k in cfg) c[k] = cfg[k];
  c.searchProvider = entry.provider;
  if (entry.url) c.searchUrl = entry.url;
  if (entry.key) c.searchKey = entry.key;
  return c;
}
/** 从搜索响应的 id（search@N）还原该发用的池条目视图；非池响应用原 settings */
function searchCtxCfg(cfg, resp) {
  var m = /^search@(\d+)$/.exec((resp && resp.id) || "");
  if (!m) return cfg;
  var pool = parseSearchPool(cfg);
  var e = pool[parseInt(m[1], 10)];
  return e ? poolCfg(cfg, e) : cfg;
}

/**
 * 这一发搜索是否「值得换下一家」。
 *
 * 【判据来源】miurla/morphic 的 classifyRecoverableSearchError（lib/tools/search/providers/recoverable-error.ts）。
 * 它只把 408 / 429 / 5xx / 传输层失败算作可恢复，理由是：
 *   Client errors remain terminal because another provider should not be used to
 *   reinterpret a malformed request.（客户端错误必须终止，不能拿另一家去重新解释畸形请求）
 *
 * 【为什么不能「非 200 就换」】原来的判据是 `status !== 200`，等于：
 *   - 用户密钥填错（401）→ 换家继续发同一个错请求，最后看到的是别家的结果或「命中 0 条」，
 *     真正原因「API密钥无效」被顺延流程彻底吞掉，用户永远查不出哪配错了；
 *   - searchUrl 填错（404）→ 换家把配置错误掩盖掉；
 *   - 余额耗尽（402）→ 换家能让本次出结果，但用户会一直以为还剩额度。
 * 这些都是「用一个错误掩盖另一个错误」，比直接报错更坏。
 *
 * 【额外一条：200 但业务错误】秘塔实测会返回 HTTP 200 + {"errCode":2005,"errMsg":"API密钥无效"}。
 * 只看 HTTP 码会把它当成功，于是既不顺延、也解析不出条目，最终显示「命中 0 条」。
 * 所以这里顺带用 bizErrorOf 判一次响应体：有业务错误同样算这一发失败，
 * 但**密钥类错误仍然终止**（换了也没用）。
 */
function recoverableFailureOf(cfg, resp) {
  if (!resp) return null;
  // 宿主协议：status=0 是网络层失败/被拒（开关、限额、超时）
  if (resp.status === 0) return "网络层失败";
  if (resp.status === 408) return "对端超时";
  if (resp.status === 429) return "限流";
  if (resp.status >= 500 && resp.status < 600) return "对端故障 " + resp.status;
  // 4xx：一律终止（401/402/403/404 都是配置或额度问题，换家只会掩盖）
  if (resp.status !== 200) return null;

  // HTTP 200：还要看响应体里有没有业务错误
  var body = resp.body || "";
  var d;
  try { d = JSON.parse(body); } catch (e) { return null; } // 残缺 JSON 不算可恢复，交给解析层报 bad-json
  var err = bizErrorOf(cfg.searchProvider, d);
  if (!err) return null;
  // 业务错误里，「密钥/令牌无效」和「参数不合法」换家无用 → 终止
  if (/密钥|令牌|key|token|invalid|authentication|unauthor|参数|param/i.test(err)) return null;
  // 「并发上限 / 引擎无可用服务 / 未返回有效数据」这类是**对端此刻的状态**，换家有意义
  if (/并发|上限|limit|rate|quota|额度|繁忙|busy|不可用|无可用|未返回/i.test(err)) return err;
  return null; // 其余未知业务错误：保守终止，宁可报错也不静默换家
}
/**
 * 池模式构造搜索请求。strategy：
 *   random（默认）——随机挑一家分摊额度；同一家失败也不换（换就成变相顺序了，
 *     分摊的意义是均摊请求量，不是容错）；
 *   order ——用池里第一个没用过的，失败由调用方再要一发。
 * usedIdx：已经发过的池序号（从响应 id 收集），全用过返回 null 终止重试。
 */
function buildPooledSearchRequest(cfg, query, usedIdx) {
  var pool = parseSearchPool(cfg);
  if (!pool.length) return null;
  var idx = -1;
  if (cfg.searchStrategy === "order") {
    for (var i = 0; i < pool.length; i++) {
      if (usedIdx.indexOf(i) < 0) { idx = i; break; }
    }
  } else {
    var cand = [];
    for (var j = 0; j < pool.length; j++) if (usedIdx.indexOf(j) < 0) cand.push(j);
    if (!cand.length) return null;
    idx = cand[Math.floor(Math.random() * cand.length)];
  }
  if (idx < 0) return null;
  var req = buildSearchRequest(poolCfg(cfg, pool[idx]), query);
  if (!req) return null;
  req.id = "search@" + idx;
  return req;
}
/** 搜索请求总入口：配了池走池（分摊/顺延），否则走单选提供商 */
function buildSearchRequestEx(cfg, query, usedIdx) {
  var pool = parseSearchPool(cfg);
  if (pool.length) return buildPooledSearchRequest(cfg, query, usedIdx || []);
  return buildSearchRequest(cfg, query);
}
/** 直抓链接正文用的端点视图：池里找第一家支持 extract 的（AnySearch/自定义/Tavily），没有用原 settings */
function extractCfgOf(cfg) {
  var pool = parseSearchPool(cfg);
  for (var i = 0; i < pool.length; i++) {
    var pp = pool[i].provider;
    if ((pp === "anysearch" || pp === "custom" || pp === "tavily" || pp === "deepseek") && (pool[i].url || pp === "tavily" || pp === "deepseek")) {
      return poolCfg(cfg, pool[i]);
    }
  }
  return cfg;
}

// ===== 润色风格：风格名 → 风格提示（拼在润色提示词后） =====
var POLISH_STYLES = {
  "通用": "",
  "正式": "风格要求：正式书面语。使用规范书面措辞，适合公文、报告、正式邮件；避免口语化表达、语气词与网络用语。",
  "商务": "风格要求：商务专业。措辞精炼有力，适合提案、汇报、方案；多用结构化表述，突出重点与价值。",
  "口语": "风格要求：口语自然。像日常说话一样轻松自然，可用语气词，句子短，适合聊天消息。",
  "文雅": "风格要求：文雅书面。措辞考究、不卑不亢，书面雅致但不过分古奥，适合正式书信与文章。",
  "文艺": "风格要求：文艺细腻。散文式表达，善用意象与通感，节奏舒缓，有画面感。",
  "简洁": "风格要求：极简凝练。删除一切冗余字词，短句优先，一词能达意不用两句。",
  "营销": "风格要求：营销文案。有卖点、有感染力，节奏明快，善用短句与设问，激发行动欲。",
  "学术": "风格要求：学术规范。术语准确、表述严谨，逻辑连接词规范，适合论文与学术报告。"
};

// 与词典同理：润色结果也是**直接替换输入框**，思维链泄漏进来会毁掉用户原文。
var POLISH_BASE_PROMPT = "你是文字润色专家。对输入的文本进行润色：保持原意不变，让表达更流畅、用词更精准。只输出润色后的文字，不要任何解释或前后缀，不要解释你的思考过程，不要用代码块包裹。";

// ===== AI 提供商端点（chat/completions，OpenAI 兼容）=====
/**
 * 把用户填的地址规范化为完整的 chat/completions 端点。
 *
 * 用户习惯填「base_url」（如 https://chat.intern-ai.org.cn/api/v1），
 * 而本插件要求完整端点；两者只差一段路径，自动补齐比让用户记格式更可靠。
 *
 * 判定顺序（先命中先返回）：
 *   1. 已带 /chat/completions（可带尾斜杠/查询串）→ 去掉斜杠与查询串后原样返回
 *   2. 以版本段结尾（/v1、/v2、/api/v1、/openai/v1 …）→ 追加 /chat/completions
 *   3. 其余路径 → 原样返回（用户可能填了网关自定义路径，不再自作聪明改）
 */
function normalizeAiUrl(url) {
  var u = (url || "").trim();
  if (!u) return "";
  // 去掉查询串/锚点：端点判定只看路径
  u = u.replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(u)) return u;
  // base_url 形式：路径最后一段是版本号（v1 / v2 / v1beta …）
  if (/\/v\d+[a-z]*$/i.test(u)) return u + "/chat/completions";
  return u;
}

/** 端点来源：'custom-url' | 内置商名 | 'missing'（自定义但没填地址） */
function aiEndpointSource(cfg) {
  var raw = (cfg.aiUrl || "").trim();
  if (raw) return "custom-url";
  var prov = cfg.aiProvider || "deepseek";
  if (prov === "custom") return "missing";
  if (prov === "ollama") return "missing"; // Ollama 也必须填电脑地址，回环没用
  // Claude / Gemini 原生协议不是 OpenAI 兼容，必须由用户填兼容网关地址
  if (prov === "claude" || prov === "gemini") return "missing";
  return prov;
}

function aiEndpoint(cfg) {
  var raw = (cfg.aiUrl || "").trim();
  if (raw) return normalizeAiUrl(raw); // 用户填的地址优先（含 base_url 自动补齐）
  switch (cfg.aiProvider) {
    case "zhipu": return "https://open.bigmodel.cn/api/paas/v4/chat/completions";
    case "doubao": return "https://ark.cn-beijing.volces.com/api/v3/chat/completions";
    case "moonshot": return "https://api.moonshot.cn/v1/chat/completions";
    // ── 海外 ──
    // 这四家都是原生 OpenAI 兼容，路径就是 /v1/chat/completions，不需要任何转换。
    case "openai": return "https://api.openai.com/v1/chat/completions";
    case "mistral": return "https://api.mistral.ai/v1/chat/completions";
    case "groq": return "https://api.groq.com/openai/v1/chat/completions";
    case "openrouter": return "https://openrouter.ai/api/v1/chat/completions";
    case "together": return "https://api.together.xyz/v1/chat/completions";
    case "grok": return "https://api.x.ai/v1/chat/completions";
    // Claude 与 Gemini 的**原生**协议不是 OpenAI 兼容（Anthropic messages / generateContent），
    // 直接套 chat/completions 会 404。这两家必须填各自的 OpenAI 兼容网关地址，
    // 因此返回空串由调用方报错——绝不静默落到别家端点，那只会得到一个看不懂的 401。
    case "claude": return "";
    case "gemini": return "";
    // Ollama 在手机上 localhost 指向手机自身；必须由用户填电脑局域网 IP（aiUrl）
    case "ollama": return "";
    // 自定义但没填地址：返回空串，由调用方报错。
    // 绝不能落到 default 的 deepseek —— 那会把请求静默发到别家，只得到一个
    // 莫名其妙的 401（密钥不匹配），用户根本看不出是地址没配。
    case "custom": return "";
    case "deepseek":
    default: return "https://api.deepseek.com/v1/chat/completions";
  }
}

// ===== 【新增】多提供商配置槽：一个插件存多套「商+地址+密钥+模型」=====
/**
 * 【为什么需要】单套配置的痛点很具体：
 *   - 主力商余额用尽/限流时，只能进设置页手改密钥和地址，改完还得改回来；
 *   - 不同任务适合不同模型（问答用小快模型、润色用强模型），来回切换极其麻烦。
 *
 * 【存储设计：为什么不新增一堆设置项】
 * 宿主设置项是扁平的 key→string，动态数量的配置槽没法用固定 key 表达。
 * 因此把所有槽序列化进**一个** JSON 字符串设置项 `aiProfiles`：
 *   {"active":"0","items":[{"name":"主力","provider":"deepseek","url":"","key":"sk-..","model":".."},...]}
 *
 * 【用户看不到这个 JSON】宿主设置页对 type=profiles 的设置项会出原生列表界面
 * （新建/编辑/设为主力/删除，逐字段弹窗填写），序列化和容错全在宿主侧做。
 * 插件这边只负责读。
 *
 * 【两个键名都要认】宿主现在写 `items`；1.1.x 时期的包写的是 `slots`。
 * 两个都读，才不会出现「用户明明配了，插件却说没有」。
 *
 * 【与旧配置的兼容：不迁移、不破坏】
 * 槽的字段为空时**回落到**旧的扁平设置（aiProvider/aiUrl/aiKey/aiModel）。
 * 这样：
 *   - 老用户升级后什么都没变（旧配置继续生效）；
 *   - 用户想用多槽，才在面板或设置页里「新建配置」把当前值固化成槽；
 *   - 任何一步出错（JSON 坏了）也只是回到旧行为，不会让插件不可用。
 */
function parseProfiles(cfg) {
  var raw = (cfg.aiProfiles || "").trim();
  var out = { active: "0", slots: [] };
  if (!raw) return out;
  try {
    var d = JSON.parse(raw);
    // items 是宿主当前写法，slots 是 1.1.x 旧写法，两者都接受
    var slots = (d && (d.items || d.slots)) || [];
    if (!Array.isArray(slots)) return out;
    var clean = [];
    for (var i = 0; i < slots.length && i < 9; i++) { // 上限 9 槽：够用且防 JSON 膨胀
      var s = slots[i] || {};
      clean.push({
        name: String(s.name || ("配置" + (i + 1))).substring(0, 20),
        provider: String(s.provider || "").trim(),
        url: String(s.url || "").trim(),
        key: String(s.key || "").trim(),
        model: String(s.model || "").trim()
      });
    }
    out.slots = clean;
    var a = parseInt(d.active, 10);
    out.active = (isFinite(a) && a >= 0 && a < clean.length) ? String(a) : "0";
    return out;
  } catch (e) {
    return out;
  }
}
/** 把 cfg 覆盖上当前激活槽的值 → 返回一份「扁平视图」，后续所有请求构造逻辑零改动 */
function withActiveProfile(cfg) {
  var pf = parseProfiles(cfg);
  if (!pf.slots.length) return cfg;              // 没有槽：原样返回旧配置
  var s = pf.slots[parseInt(pf.active, 10) || 0];
  if (!s) return cfg;
  // 逐字段回落：槽里没填的项继续用旧扁平值，避免「只填了 key 没填 model」把旧 model 弄丢
  var merged = {};
  for (var k in cfg) merged[k] = cfg[k];
  if (s.provider) merged.aiProvider = s.provider;
  if (s.url) merged.aiUrl = s.url;
  if (s.key) merged.aiKey = s.key;
  if (s.model) merged.aiModel = s.model;
  merged.__profileName = s.name;
  merged.__profileIndex = pf.active;
  return merged;
}
/** 写回槽数组（active 跟随）。键名统一用 items，与宿主设置页保持一致 */
function profilesCommit(slots, active) {
  var payload = { active: String(active || 0), items: slots || [] };
  return setOneCommit("aiProfiles", JSON.stringify(payload));
}
/** 用当前扁平配置造一个新槽（「保存当前为配置」用） */
function slotFromCurrent(cfg, name) {
  return {
    name: name || ("配置" + ((parseProfiles(cfg).slots.length) + 1)),
    provider: cfg.aiProvider || "deepseek",
    url: (cfg.aiUrl || "").trim(),
    key: (cfg.aiKey || "").trim(),
    model: (cfg.aiModel || "").trim()
  };
}

// ===== 各提供商默认模型名（用户未填时的兜底；也是首屏不匹配检测的判据）=====
var PROVIDER_DEFAULT_MODEL = {
  "deepseek": "deepseek-flash",
  "zhipu": "glm-4.7-flash",
  "doubao": "",          // 必须填 ep-xxx（自定义接入点）或 doubao-*（预置接入点）
  "moonshot": "kimi-k3", // moonshot-v1-* 与 kimi-k2.5 已于 2026-08-31 下线
  "ollama": "qwen2.5:7b",
  // ── 海外 ──（模型名各家差异大且更新快，一律留空由用户填，避免填了个已被下线的名字）
  "openai": "gpt-5.1-mini",
  "claude": "claude-sonnet-4-5",
  "gemini": "gemini-2.5-flash",
  "grok": "grok-4-fast",
  "mistral": "mistral-small-latest",
  "groq": "llama-3.3-70b-versatile",
  "openrouter": "openai/gpt-5.1-mini",
  "together": "meta-llama/Llama-3.3-70B-Instruct-Turbo",
  "custom": ""
};

// 各提供商模型名前缀（用于识别「换了提供商但没改模型名」）
var PROVIDER_MODEL_PREFIX = {
  "deepseek": /^deepseek/i,
  "zhipu": /^glm/i,
  "doubao": /^(doubao|ep-)/i,
  "moonshot": /^(kimi|moonshot)/i,
  // ── 海外 ──
  "openai": /^(gpt-|o1|o3|o4|chatgpt)/i,
  "claude": /^claude/i,
  "gemini": /^(gemini|models\/gemini)/i,
  "grok": /^grok/i,
  "mistral": /^(mistral|codestral|pixtral|ministral|open-mistral|open-mixtral)/i,
  "groq": /^(llama|mixtral|gemma|qwen|deepseek|whisper)/i,
  // OpenRouter / Together 是聚合平台，模型名带「厂商/模型」斜杠或多种家族，
  // 无法用前缀判断归属，因此不参与不匹配检测（用 /./ 表示「全部接受」）。
  "openrouter": /./,
  "together": /./,
  "ollama": /./,
  "custom": /./
};

/** 聚合平台：模型名跨厂商，不能拿别家的前缀规则去判定它用错了模型 */
var AGGREGATOR_PROVIDERS = { "openrouter": true, "together": true, "groq": true };

function resolveModel(cfg) {
  var m = (cfg.aiModel || "").trim();
  if (m) return m;
  var prov = cfg.aiProvider || "deepseek";
  // 注意：不能让空串走 || 兜底，否则豆包（无默认模型）会被错填成 deepseek-flash
  var d = PROVIDER_DEFAULT_MODEL[prov];
  if (d !== undefined) return d;
  return "deepseek-flash";
}

/** 模型名与所选提供商是否明显不匹配（如 provider=zhipu 但模型名为 deepseek-chat） */
function modelMismatch(cfg) {
  var m = (cfg.aiModel || "").trim();
  var prov = cfg.aiProvider || "deepseek";
  if (!m) return null;
  var own = PROVIDER_MODEL_PREFIX[prov];
  if (!own || own.test(m)) return null; // 匹配本家，或本家无规则（custom/ollama）
  // 【聚合平台一律跳过】OpenRouter/Together/Groq 本身就是「一个端点跑各家模型」，
  // 用 openai 前缀规则去判它「用错了模型」是错的——它们跑 gpt 完全合法。
  if (AGGREGATOR_PROVIDERS[prov]) return null;
  for (var k in PROVIDER_MODEL_PREFIX) {
    if (k === prov) continue;
    if (k === "ollama" || k === "custom") continue; // 这两家无模型名规则，不能拿来判断归属
    if (AGGREGATOR_PROVIDERS[k]) continue;          // 聚合平台的前缀不构成「归属」证据
    if (PROVIDER_MODEL_PREFIX[k].test(m)) {
      var suggest = PROVIDER_DEFAULT_MODEL[prov];
      // Claude / Gemini 没有可直接用的端点，提示语要说明「需要填兼容网关地址」
      var extra = (prov === "claude" || prov === "gemini")
        ? "注意：" + PROVIDER_LABEL[prov] + " 原生协议不是 OpenAI 兼容，还需填兼容网关地址。"
        : "";
      return "当前提供商是「" + prov + "」，但模型名「" + m + "」属于「" + k +
        "」。" + (suggest ? "建议改成「" + suggest + "」。" : "请填该商自己的模型名。") +
        extra + "路径：插件列表 → AI 助手 → 插件设置";
    }
  }
  return null;
}

/** 最大回复 token：用户可调，限制在合理区间，防超长响应被 1MB 截断。
 *
 *  【为什么下限不能低】实测推理型模型（intern-latest / intern-s2）：
 *   - max_tokens=800：思维链约 500 token 就把配额吃光 → finish_reason=length，
 *     content 里全是 "Thinking Process: 1. Analyze..."（思维链没进 reasoning_content），
 *     真正的回答一个字都没有；耗时 17.4s，全部白花。
 *   - max_tokens=2048：思维链 461 进 reasoning_content，content 是干净回答，
 *     finish_reason=stop，耗时 15.9s —— 和 800 几乎一样快，但结果可用。
 *  所以 800~1500 这个区间对推理模型是「花了钱又没有产出」的夹层，抬到 2000 起。
 *  上限放到 15000：长文润色、政策全文这类任务 4000 明显不够，会半路截断。
 *  非推理模型不受影响（它们本来就用不到那么多）。
 */
function resolveMaxTokens(cfg) {
  var n = parseInt(cfg.aiMaxTokens, 10);
  if (!isFinite(n) || n <= 0) return 15000;
  return Math.max(2000, Math.min(15000, n));
}


// ===== 润色系统提示词 = 基础 + 风格（或自定义） =====
function polishPrompt(cfg) {
  var style = cfg.polishStyle || "通用";
  if (style === "custom") {
    return (cfg.polishCustomPrompt || "").trim() || POLISH_BASE_PROMPT;
  }
  var extra = POLISH_STYLES[style] || "";
  return extra ? POLISH_BASE_PROMPT + "\n" + extra : POLISH_BASE_PROMPT;
}

// ===== 搜索请求构造（各家请求体/认证不同，按 provider 分别处理）=====
function buildSearchRequest(cfg, query) {
  var p = cfg.searchProvider;
  if (!query) return null;
  if (p === "none") return null;
  var key = (cfg.searchKey || "").trim();

  if (p === "anysearch") {
    // 免密钥可用（匿名共享额度）；注册用户可填 key 提升到每日 1000 次独立额度
    //
    // 【为什么 format 用 markdown 而不是 json】实测同一查询下，markdown 的
    // data.results[].content 是 json 版的 1.8~2.6 倍：json 版的 content 几乎
    // 等于 snippet 的复读，而 markdown 版带小标题、URL 和 Published 行。
    // 外层响应仍是 JSON，只有 content 字段的内容形式变了。
    //
    // 【为什么 max_results 取 8】文档允许 1~10。5 条在「杭州限行」这类查询里
    // 实测漏掉了关键条款；8 条能带上交叉印证，又不至于把无关结果也吸进来。
    var hdr = { "Content-Type": "application/json" };
    var k = (cfg.searchKey || "").trim();
    // 匿名也能用（共享额度），但文档明确写了 Bearer 认证：填了 key 就必须带上，
    // 否则额度仍按匿名算，等于白填。
    if (k) hdr["Authorization"] = "Bearer " + k;
    return {
      id: "search",
      method: "POST",
      url: cfg.searchUrl || "https://api.anysearch.com/v1/search",
      headers: hdr,
      body: JSON.stringify({ query: query, max_results: SEARCH_MAX_ITEMS, format: "markdown" })
    };
  }
  if (p === "bocha") {
    return {
      id: "search",
      method: "POST",
      url: "https://api.bochaai.com/v1/web-search",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ query: query, summary: true, count: 5 })
    };
  }
  if (p === "zhipu") {
    return {
      id: "search",
      method: "POST",
      url: "https://open.bigmodel.cn/api/paas/v4/web_search",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ search_query: query, search_engine: "search_std", count: 5 })
    };
  }
  if (p === "metaso") {
    return {
      id: "search",
      method: "POST",
      url: "https://metaso.cn/api/v1/search",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ q: query, scope: "webpage", size: 5, includeSummary: false })
    };
  }
  if (p === "deepseek") {
    return {
      id: "search",
      method: "POST",
      url: "https://api.deepseek.com/v1/tools/search",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ query: query, count: 5, need_content: false })
    };
  }
  if (p === "custom") {
    // 自定义 = AnySearch 兼容接口（镜像站/自建），必须填地址
    if (!cfg.searchUrl) return null;
    var chdr = { "Content-Type": "application/json" };
    var ck = (cfg.searchKey || "").trim();
    if (ck) chdr["Authorization"] = "Bearer " + ck;
    return {
      id: "search",
      method: "POST",
      url: cfg.searchUrl,
      headers: chdr,
      body: JSON.stringify({ query: query, max_results: SEARCH_MAX_ITEMS, format: "markdown" })
    };
  }
  if (p === "searxng") {
    if (!cfg.searchUrl) return null; // SearXNG 必须填实例地址
    var q = encodeURIComponent(query);
    return {
      id: "search",
      method: "GET",
      url: cfg.searchUrl.replace(/\/+$/, "") + "/search?q=" + q + "&format=json",
      headers: {}
    };
  }

  // ══════════════════ 海外搜索提供商 ══════════════════
  //
  // 【为什么每家都要单独写】这几家的差异是三处同时不同，不是「换个地址」能通用的：
  //   ① 认证：Bearer / x-api-key / X-Subscription-Token / api_key 塞 body
  //   ② 入参：query+max_results / q+count / urls 数组 / query+numResults+contents
  //   ③ 响应：results[] / web.results[] / organic[] / data.web[] / webPages.value[]
  // 少对任何一处，用户切过去就是「静默 0 条」。所以宁可长，不可猜。
  //
  // 统一的地址策略：用户填了 searchUrl 就用它（中转站/网关场景），
  // 没填就用 SEARCH_BASE_URL 里该家的官方端点。

  if (p === "tavily") {
    // Tavily 标准：api_key 放在 **body** 里，不认 Authorization 头。
    // 端点：POST https://api.tavily.com/search
    // 入参：query（≥5 字符，短了报错）、max_results、search_depth、include_raw_content
    // 响应：{ results:[{title,url,content,raw_content,score,published_date}], answer }
    if (!key) return null;
    var tavUrl = (cfg.searchUrl || SEARCH_BASE_URL.tavily).trim();
    return {
      id: "search",
      method: "POST",
      url: tavUrl,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        query: query.length < 5 ? query + "     ".slice(0, 5 - query.length) : query,
        max_results: SEARCH_MAX_ITEMS,
        // advanced 会带回更完整的正文片段，但计费更高；这里统一用 basic，
        // 需要正文的用户开「抽取网页正文」走 /extract。
        search_depth: "basic",
        include_answer: false,
        include_raw_content: false
      })
    };
  }

  if (p === "brave") {
    // Brave：**GET** 请求，密钥放 X-Subscription-Token 头（不是 Bearer）。
    // 响应：{ web:{ results:[{title,url,description,age,page_age}] } }
    if (!key) return null;
    var brUrl = (cfg.searchUrl || SEARCH_BASE_URL.brave).trim();
    var brSep = brUrl.indexOf("?") >= 0 ? "&" : "?";
    return {
      id: "search",
      method: "GET",
      url: brUrl + brSep + "q=" + encodeURIComponent(query) +
        "&count=" + SEARCH_MAX_ITEMS + "&text_decorations=false",
      headers: {
        "Accept": "application/json",
        "X-Subscription-Token": key
      }
    };
  }

  if (p === "serper") {
    // Serper（Google 结果）：密钥用 X-API-KEY，POST body 里字段名是 **q** 不是 query。
    // 响应：{ organic:[{title,link,snippet,date}] }
    if (!key) return null;
    var spUrl = (cfg.searchUrl || SEARCH_BASE_URL.serper).trim();
    return {
      id: "search",
      method: "POST",
      url: spUrl,
      headers: { "X-API-KEY": key, "Content-Type": "application/json" },
      body: JSON.stringify({ q: query, num: SEARCH_MAX_ITEMS })
    };
  }

  if (p === "exa") {
    // Exa：密钥用 **x-api-key** 头；query 之外要靠 contents 才会带正文。
    // 入参：{query, type:"auto", numResults, contents:{text:true, highlights:true}}
    // 响应：{ results:[{title,url,text,highlights:[...],publishedDate}] }
    if (!key) return null;
    var exUrl = (cfg.searchUrl || SEARCH_BASE_URL.exa).trim();
    return {
      id: "search",
      method: "POST",
      url: exUrl,
      headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: query,
        type: "auto",
        numResults: SEARCH_MAX_ITEMS,
        contents: { text: true, highlights: true }
      })
    };
  }

  if (p === "firecrawl") {
    // Firecrawl：Bearer 认证；body 用 sources 数组 + limit。
    // 响应：{ data:{ web:[{title,url,description,markdown}], news:[...] } }
    if (!key) return null;
    var fcUrl = (cfg.searchUrl || SEARCH_BASE_URL.firecrawl).trim();
    return {
      id: "search",
      method: "POST",
      url: fcUrl,
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: query,
        sources: ["web"],
        limit: SEARCH_MAX_ITEMS
      })
    };
  }

  if (p === "jina") {
    // Jina Reader 搜索：GET https://s.jina.ai/<urlencoded query>，密钥可留空（限速）。
    // 返回的是 **Markdown 文本**而不是 JSON —— 解析分支单独处理（见 parseSearchResults）。
    var jq = encodeURIComponent(query);
    var jUrl = (cfg.searchUrl || SEARCH_BASE_URL.jina).trim().replace(/\/+$/, "");
    var jHdr = { "Accept": "text/plain" };
    if (key) jHdr["Authorization"] = "Bearer " + key;
    return { id: "search", method: "GET", url: jUrl + "/" + jq, headers: jHdr };
  }

  return null;
}

/**
 * 搜索响应 → 纯文本上下文（各家结构不同）。
 *
 * 【返回结构为什么变了】原来只返回拼接好的字符串，JSON 解析失败就 return ""，
 * 调用方无法区分三种完全不同的情况：
 *   ① 对端确实一条都没搜到（该降级、少给参考）
 *   ② 响应体被宿主截断（内容是残缺 JSON，解析必然失败）
 *   ③ 解析逻辑出错（各家字段结构变了）
 * 之前一律当成 ①，界面上显示「命中 0 条」，AI 也拿不到任何检索信息，
 * 只能用自己的知识硬答——看起来像「搜索没搜到」，实际是内容在半路丢了。
 * 现在返回 {text, count, reason}：调用方既能拿到可用文本，也能知道为什么是空的。
 */
/**
 * 解析各家「HTTP 200 + 业务错误」的响应体，返回可读错误串（没问题返回空串）。
 *
 * 【为什么必须单独做】实测这几家的失败形态完全不同，混在成功路径里解析，
 * 全都会退化成一个「命中 0 条」：
 *   metaso   → {"errCode":2005,"errMsg":"API密钥无效"}          ← HTTP 200
 *   bocha    → {"log_id":"…","message":"Invalid API KEY","code":"401"}
 *   zhipu    → {"error":{"code":"401","message":"令牌已过期或验证不正确"}}
 *   deepseek → {"error":{"message":"Authentication Fails…","code":"authentication_error"}}
 *   anysearch→ {"code":0,…} 成功；失败时 code 非 0 且有 message
 *
 * 一律取**人话 message**，不要只回 code —— code 对用户毫无意义，
 * 而「API密钥无效」能让用户立刻知道该去哪改。
 */
function bizErrorOf(p, d) {
  if (!d || typeof d !== "object") return "";
  function txt(v) {
    if (!v) return "";
    if (typeof v === "string") return v;
    return String(v.message || v.msg || v.errMsg || v.code || "");
  }
  // 秘塔：用业务码 errCode，0 与 200 都是成功。成功时必有 webpages（可能为空数组）
  if (p === "metaso") {
    if (d.errCode !== undefined && String(d.errCode) !== "0" && String(d.errCode) !== "200") {
      return "秘塔 errCode " + d.errCode + "：" + txt(d.errMsg || d.errCode);
    }
  }
  // 博查：code 是**字符串** "200" 为成功；成功必带 data
  if (p === "bocha") {
    if (d.code !== undefined && String(d.code) !== "200" && !d.data) {
      return "博查 code " + d.code + "：" + txt(d.message || d.msg);
    }
  }
  // AnySearch / 自定义兼容接口：code 是**数字**，0 为成功
  if (p === "anysearch" || p === "custom") {
    if (d.code !== undefined && Number(d.code) !== 0 &&
        !(d.data && d.data.results)) {
      return "接口 code " + d.code + "：" + txt(d.message);
    }
  }
  // 智谱 / DeepSeek / OpenAI 风格：error 对象（这三家 HTTP 码也是对的，这里兜 200 的情况）
  if (d.error) {
    var e = d.error;
    var m = (typeof e === "string") ? e : (e.message || e.msg || e.code || "");
    if (m) return txt(m);
  }
  // ── 海外几家 ──
  // Tavily / Serper 的失败形态：{ detail:{ error: "…" } } 与 { message:"…", statusCode:4xx }
  if (d.detail && (d.detail.error || d.detail.message)) {
    return txt(d.detail.error || d.detail.message);
  }
  if (d.statusCode !== undefined && Number(d.statusCode) >= 400) {
    return txt(d.message) || ("HTTP " + d.statusCode);
  }
  // Firecrawl：{ success:false, error:"…" }
  if (d.success === false && d.error) return txt(d.error);
  return "";
}

function parseSearchResults(cfg, body) {
  var empty = function (reason) { return { text: "", count: 0, reason: reason, items: [] }; };
  if (!body) return empty("empty-body");

  // 【Jina 是唯一一家返回纯文本的】s.jina.ai 直接吐 Markdown，没有 JSON 可解。
  // 不在这里拦下来，会走到 JSON.parse 失败 → bad-json → 用户看到「解析失败」，
  // 而其实内容好好地躺在 body 里。按行切成条目，过滤掉导航性噪音。
  if (cfg.searchProvider === "jina") {
    var raw = String(body).replace(/\r\n/g, "\n");
    // 报错时 Jina 也返回纯文本，且**不以 Error 开头**。实测匿名被拒时是：
    //   "AuthenticationRequiredError: You have been blocked from performing anonymous queries …"
    // 只认 /^Error:/ 会漏掉它，于是报错文本被当成正文塞进上下文。
    if (/^\s*\w*(Error|Exception)\s*[:：]/.test(raw)) {
      return empty("api-error:" + raw.split("\n")[0].substring(0, 80));
    }
    var lines = [];
    raw.split("\n").forEach(function (ln) {
      var t = ln.trim();
      if (!t) return;
      // Markdown 标题符号与图片语法对纯文本上下文没价值
      t = t.replace(/^#{1,6}\s*/, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "");
      t = t.trim();
      if (!t) return;
      if (t.length < 3) return;
      lines.push(t.length > SEARCH_SNIPPET_KEEP ? t.substring(0, SEARCH_SNIPPET_KEEP) + "…" : t);
    });
    if (!lines.length) return empty("no-hits");
    var jitems = lines.slice(0, SEARCH_MAX_ITEMS);
    return { text: jitems.join("\n"), count: jitems.length, reason: "", items: jitems };
  }

  var d;
  try {
    d = JSON.parse(body);
  } catch (e) {
    // 残缺 JSON：多半是被截断了（宿主会在响应里带 truncated 标记，但解析层
    // 也可能直接面对半截文本）。给出可区分的 reason，不要伪装成「没搜到」。
    return empty("bad-json");
  }
  try {
    var p = cfg.searchProvider;
    // 【先查业务错误，再解析结果】有几家把错误放在 **HTTP 200 + 自定义字段** 里，
    // 不先看这里就会一路走到「解析出 0 条」，界面上显示「没搜到」，
    // 而真实原因是密钥无效/额度耗尽——用户只会以为查询没命中，永远查不出问题。
    var bizErr = bizErrorOf(p, d);
    if (bizErr) return empty("api-error:" + bizErr);
    var items = [];

    // 【取值顺序：长的那份优先】原来一律 snippet || content，等于主动丢掉
    // 更完整的 content。实测 markdown 格式下 content 是 snippet 的 1.8~2.6 倍，
    // 且带小标题与 Published 行。改成 pk 取长者，两家都没给时才留空。
    function pick(a, b) {
      var x = String(a || "").trim();
      var y = String(b || "").trim();
      return y.length > x.length ? y : x;
    }
    // 单条过长会挤掉别的条目：截到 SEARCH_SNIPPET_KEEP，截断处留标记。
    function clip(t) {
      var v = String(t || "").replace(/\s+/g, " ").trim();
      if (v.length <= SEARCH_SNIPPET_KEEP) return v;
      return v.substring(0, SEARCH_SNIPPET_KEEP) + "…";
    }
    function push(title, bodyText, published) {
      var t = String(title || "").trim();
      var c = clip(bodyText);
      if (!t && !c) return;
      // 发布时间拼在最前面：模型看到 [2014-05-04] 就不会把旧闻当最新政策。
      // 各家字段名不同（published_at / publishedDate / date），统一归一化。
      var stamp = String(published || "").trim();
      var head = stamp ? "[" + stamp + "] " : "";
      items.push(head + (t || "") + ": " + c);
    }
    // 兼容各家可能用的时间字段名。
    // datePublished 是**博查**的写法（北京时间戳，如 "2024-01-01T00:00:00+08:00"）；
    // 漏了它，博查的结果就永远不带日期，模型会把旧闻当最新。
    function stampOf(o) {
      return o.published_at || o.published_date || o.publishedDate || o.publish_date || o.datePublished || o.date || o.page_age || "";
    }

    if (p === "anysearch" || p === "custom") {
      var rs = (d.data && d.data.results) || d.results || [];
      for (var i = 0; i < rs.length && i < SEARCH_MAX_ITEMS; i++) {
        push(rs[i].title, pick(rs[i].content, rs[i].snippet), stampOf(rs[i]));
      }
    } else if (p === "bocha") {
      var vs = (d.data && d.data.webPages && d.data.webPages.value) || [];
      for (var j = 0; j < vs.length && j < SEARCH_MAX_ITEMS; j++) {
        push(vs[j].name, pick(vs[j].summary, vs[j].snippet), stampOf(vs[j]));
      }
    } else if (p === "zhipu") {
      var zs = d.search_result || [];
      for (var k = 0; k < zs.length && k < SEARCH_MAX_ITEMS; k++) {
        push(zs[k].title, pick(zs[k].content, zs[k].snippet), stampOf(zs[k]));
      }
    } else if (p === "metaso") {
      var ms = d.webpages || [];
      for (var m = 0; m < ms.length && m < SEARCH_MAX_ITEMS; m++) {
        push(ms[m].name || ms[m].title, pick(ms[m].snippet, ms[m].content), stampOf(ms[m]));
      }
    } else if (p === "deepseek") {
      var ds = d.results || [];
      for (var n = 0; n < ds.length && n < SEARCH_MAX_ITEMS; n++) {
        push(ds[n].name || ds[n].title, pick(ds[n].summary, ds[n].snippet), stampOf(ds[n]));
      }
    } else if (p === "searxng") {
      var ss = d.results || [];
      for (var s = 0; s < ss.length && s < SEARCH_MAX_ITEMS; s++) {
        push(ss[s].title, pick(ss[s].content, ss[s].snippet), stampOf(ss[s]));
      }
    } else if (p === "tavily") {
      // { results:[{title,url,content,raw_content,score,published_date}] }
      // raw_content 只有开了 include_raw_content 才有；content 是稳定字段。
      var tv = d.results || [];
      for (var t1 = 0; t1 < tv.length && t1 < SEARCH_MAX_ITEMS; t1++) {
        push(tv[t1].title, pick(tv[t1].content, tv[t1].raw_content), stampOf(tv[t1]));
      }
    } else if (p === "brave") {
      // { web:{ results:[{title,url,description,age,page_age}] } }
      // 注意是 web.results，不是顶层 results —— 读错就是永远 0 条。
      var bv = (d.web && d.web.results) || [];
      for (var b1 = 0; b1 < bv.length && b1 < SEARCH_MAX_ITEMS; b1++) {
        push(bv[b1].title, bv[b1].description, stampOf(bv[b1]) || bv[b1].page_age);
      }
    } else if (p === "serper") {
      // { organic:[{title,link,snippet,date}] } —— URL 字段叫 link
      var sv = d.organic || [];
      for (var s1 = 0; s1 < sv.length && s1 < SEARCH_MAX_ITEMS; s1++) {
        push(sv[s1].title, sv[s1].snippet, stampOf(sv[s1]));
      }
    } else if (p === "exa") {
      // { results:[{title,url,text,highlights:[…],publishedDate}] }
      // highlights 是**数组**，text 才是整段正文；两者都有时取更长的 text。
      var ev = d.results || [];
      for (var e1 = 0; e1 < ev.length && e1 < SEARCH_MAX_ITEMS; e1++) {
        var hl = ev[e1].highlights;
        var hlText = Array.isArray(hl) ? hl.join(" … ") : String(hl || "");
        push(ev[e1].title, pick(ev[e1].text, hlText), stampOf(ev[e1]));
      }
    } else if (p === "firecrawl") {
      // { data:{ web:[{title,url,description,markdown}], news:[…] } }
      var fv = ((d.data && d.data.web) || []).concat((d.data && d.data.news) || []);
      for (var f1 = 0; f1 < fv.length && f1 < SEARCH_MAX_ITEMS; f1++) {
        push(fv[f1].title, pick(fv[f1].markdown, fv[f1].description), stampOf(fv[f1]));
      }
    }
    // 服务端明确报错（有的搜索 API 用 200 + error 字段表示业务失败）
    if (!items.length && d.error) {
      var em = d.error.message || d.error.msg || (typeof d.error === "string" ? d.error : "");
      return empty("api-error:" + String(em).substring(0, 80));
    }
    return { text: items.join("\n"), count: items.length, reason: items.length ? "" : "no-hits", items: items };
  } catch (e) {
    return empty("parse-fail:" + (e && e.message ? e.message : "unknown"));
  }
}

// ===== 正文抽取（/v1/extract）：把最相关的那几条页面正文取回来 =====
/**
 * 【为什么要单独一个接口】/v1/search 给的 content 是「页面摘要片段」，
 * 单条几百字，定语和限定条件经常被切掉。真问「今年政策改了没」时，
 * 模型需要读完整段落才能判断，而摘要里只有结论没有依据。
 *
 * 【为什么不抽全部】宿主单轮最多 8 个请求、总轮次 5（含改写/搜索/问答已占 3），
 * 全抽 8 条既超轮次也不划算：检索结果里真正有用的通常就前两三条。
 * 取前 EXTRACT_MAX_PAGES 条，且只对 anysearch 有效（只有它提供这个接口）。
 *
 * 【50,000 字符上限】文档口径是 Unicode 字符，超过在 HTML 场景会插
 * "...(content truncated)"、在 markdown/JSON 场景直接截断无标记。
 * 这里再截到 EXTRACT_KEEP_CHARS，因为回喂 ctx、请求体都要过字节预算。
 */
var EXTRACT_MAX_PAGES = 1;

/** 该提供商是否支持正文抽取，返回抽取端点或空串 */
function extractEndpoint(cfg) {
  var p = cfg.searchProvider;
  // 【DeepSeek 有官方抓取端点】2026-10 开放的 /v1/tools/fetch，直接返回 Markdown 全文。
  // 之前这里只认 anysearch/custom，导致选了 DeepSeek 搜索后「抽取网页正文」开关
  // 亮着却静默不抽（extractEndpoint 返回空 → buildExtractRequests 返回 []）。
  if (p === "deepseek") {
    var dUrl = (cfg.searchUrl || "").trim();
    // 允许用户把 searchUrl 填成 /v1/tools/search 之类；取 Base 再拼 fetch
    if (dUrl && /\/tools\/search$/i.test(dUrl.replace(/\/+$/, ""))) {
      return dUrl.replace(/\/+$/, "").replace(/\/search$/i, "/fetch");
    }
    return "https://api.deepseek.com/v1/tools/fetch";
  }
  // 【Tavily 有官方正文接口】POST https://api.tavily.com/extract（不是 /search/v1/extract）。
  // 之前这里只认 anysearch/custom/deepseek，用户选 Tavily 开「抽取网页正文」
  // 要么静默不抽，要么把 searchUrl 当 base 拼出 /search/v1/extract 这种
  // 不存在的路径。官方端点与 search 一样是根路径下的一级路径。
  if (p === "tavily") {
    var tvUrl = (cfg.searchUrl || SEARCH_BASE_URL.tavily).trim().replace(/\/+$/, "");
    // 用户可能填完整 search 端点 / 裸根 / 带了 /extract，都归一到官方端点
    if (/\/extract$/i.test(tvUrl)) return tvUrl;
    return tvUrl.replace(/\/search$/i, "") + "/extract";
  }
  // 【博查 / 智谱 / 秘塔 / SearXNG 没有官方正文接口】不要硬凑端点：
  // 拼一个不存在的 URL 只会白白吃掉宿主一轮请求和 8 个请求槽里的一个。
  if (p !== "anysearch" && p !== "custom") return "";
  // custom 与 anysearch 共用地址逻辑：AnySearch 兼容镜像同样有 /v1/extract
  var base = (cfg.searchUrl || "https://api.anysearch.com/v1/search").trim();
  base = base.replace(/\/+$/, "");
  // 用户可能把 searchUrl 填成完整端点或镜像根，两种情况都能推出 extract
  if (/\/v1\/search$/i.test(base)) return base.replace(/\/search$/i, "/extract");
  if (/\/v1$/i.test(base)) return base + "/extract";
  // 【防呆】custom 中转填的是 Tavily 官方地址时，别拼出 /search/v1/extract：
  // Tavily 根本没有这个端点，请求必然 404，还占一轮配额。
  if (/api\.tavily\.com/i.test(base)) {
    return base.replace(/\/search$/i, "").replace(/\/v1\/extract$/i, "") + "/extract";
  }
  return base + "/v1/extract";
}

/** 从搜索结果里挑要抽正文的 URL（去重、跳过明显无正文的） */
function extractTargets(cfg, body) {
  var cites = parseCitations(cfg, body);
  var out = [];
  for (var i = 0; i < cites.length && out.length < EXTRACT_MAX_PAGES; i++) {
    var u = cites[i].url;
    if (!/^https?:\/\//i.test(u)) continue;
    // 图片/压缩包等二进制内容 extract 不支持，直接跳过省一个请求
    if (/\.(png|jpe?g|gif|webp|svg|zip|rar|7z|mp[34]|avi|mov|pdf)(\?|#|$)/i.test(u)) continue;
    if (out.indexOf(u) < 0) out.push(u);
  }
  return out;
}

/**
 * 从用户输入里揪出第一个 http(s) 链接。
 *
 * 【为什么要这么做】用户把链接贴进来，多半是「这篇讲了什么」这类请求。
 * 此时拿整串文字去搜索引擎搜，命中的常是同题材的别的页面，而不是这一篇；
 * 链接本身就是最精确的定位，直接交给 /v1/extract 取正文，比搜索准得多，
 * 还省掉「改写 + 搜索」两轮等待。
 *
 * 末尾标点必须吃掉：中文输入里「https://a.com/x。」很常见，
 * 带着句号去请求会直接 404。
 */
function firstUrlIn(text) {
  var m = String(text || "").match(/https?:\/\/[^\s<>"'\u3000，。；：！？（）【】「」《》]+/i);
  if (!m) return "";
  return m[0].replace(/[。，、；：！？,.;:!?)\]）】」》]+$/, "");
}

/**
 * 构造正文抽取请求（一批，最多 EXTRACT_MAX_PAGES 个）。
 *
 * urls 显式传入时（链接直抓）不再走 extractTargets：用户亲手指定的链接
 * 不该被「跳过图片/压缩包」那套启发式过滤掉，抓不到也要试过才算数。
 */
function buildExtractRequests(cfg, body, urls) {
  var ep = extractEndpoint(cfg);
  if (!ep) return [];
  if (!urls) urls = extractTargets(cfg, body);
  if (!urls.length) return [];
  var hdr = { "Content-Type": "application/json" };
  var k = (cfg.searchKey || "").trim();
  if (k) hdr["Authorization"] = "Bearer " + k;
  var reqs = [];
  // 【请求体也按家分叉】各家的 extract/fetch 入参不同：
  //   anysearch/custom: {"url":"…"}
  //   deepseek        : {"url":"…", format:"markdown"}
  //   tavily          : {"urls":["…"]}  ← urls 是**数组**，且 api_key 在 body 不在头。
  //     Tavily 一次能抽多篇，这里干脆把所有 url 合并成一个请求，
  //     宿主请求槽省下 N-1 个；响应按 results[] 逐条取回。
  var p = cfg.searchProvider;
  if (p === "tavily") {
    var body = { urls: urls };
    if (k) body.api_key = k; // Tavily 认证在 body；Authorization 头它不认
    reqs.push({ id: "extract0", method: "POST", url: ep, headers: hdr, body: JSON.stringify(body) });
    return reqs;
  }
  var isDeepseek = (p === "deepseek");
  for (var i = 0; i < urls.length; i++) {
    reqs.push({
      id: "extract" + i,
      method: "POST",
      url: ep,
      headers: hdr,
      body: JSON.stringify(isDeepseek
        ? { url: urls[i], format: "markdown" }
        : { url: urls[i] })
    });
  }
  return reqs;
}

/** 正文抽取响应 → 拼进上下文的文本块（失败/空则返回空串） */
function parseExtracted(responses) {
  var parts = [];
  var total = 0;
  for (var i = 0; i < responses.length; i++) {
    var r = responses[i];
    if (!/^extract\d+$/.test(r.id || "")) continue;
    if (r.status !== 200) continue;
    var d;
    try { d = JSON.parse(r.body || ""); } catch (e) { continue; }
    // 【各家的正文包在不同层】AnySearch 放在 d.data 里，DeepSeek fetch 直接放顶层，
    // Tavily extract 放在 d.results[]（每条 {url, raw_content, content}）。
    // 原来一律读 d.data，DeepSeek 的正文会被读成空串，然后在下面的
    // `if (!content) continue;` 里被静默丢掉 —— 抽过了、也返回 200、就是没内容。
    if (Array.isArray(d.results)) {
      // Tavily extract：{ results:[{url, raw_content, content}], failed_results:[…] }
      // raw_content 只有请求时带 include_raw_content 才有，content 是截断摘要——取长者。
      for (var ri = 0; ri < d.results.length; ri++) {
        var tr = d.results[ri] || {};
        var tContent = String(tr.raw_content || tr.content || "").trim();
        if (!tContent) continue;
        var tTitle = String(tr.url || "").trim();
        tContent = tContent.replace(/\n{3,}/g, "\n\n").trim();
        if (tContent.length > EXTRACT_KEEP_CHARS) {
          tContent = tContent.substring(0, EXTRACT_KEEP_CHARS) + "\n…（正文过长已截断）";
        }
        if (total + tContent.length > EXTRACT_TOTAL_CHARS) {
          tContent = tContent.substring(0, Math.max(0, EXTRACT_TOTAL_CHARS - total));
          if (!tContent) break;
          tContent += "\n…（总预算已满，后续正文略）";
        }
        total += tContent.length;
        parts.push("【正文】" + tTitle + "\n" + tContent);
      }
      continue;
    }
    var data = (d.data && (d.data.content || d.data.title)) ? d.data : d;
    var title = String(data.title || "").trim();
    var url = String(data.url || "").trim();
    var content = String(data.content || "");
    if (!content) continue;
    // 正文里常带导航栏、页脚、广告；压掉连续空白能省一半体积
    content = content.replace(/\n{3,}/g, "\n\n").trim();
    if (content.length > EXTRACT_KEEP_CHARS) {
      content = content.substring(0, EXTRACT_KEEP_CHARS) + "\n…（正文过长已截断）";
    }
    if (total + content.length > EXTRACT_TOTAL_CHARS) {
      content = content.substring(0, Math.max(0, EXTRACT_TOTAL_CHARS - total));
      if (!content) break;
      content += "\n…（总预算已满，后续正文略）";
    }
    total += content.length;
    parts.push("【正文】" + title + "  " + url + "\n" + content);
  }
  return parts.join("\n\n");
}

/** 把带截断标记的响应翻译成给用户看的一句话（没有截断则返回空串） */
function truncationNote(resp) {
  if (!resp || !resp.truncated) return "";
  var n = resp.truncatedAt ? Math.round(resp.truncatedAt / 1024) + "KB" : "";
  return "响应过大已被截断" + (n ? "（前 " + n + "）" : "") + "，内容不完整";
}

/** 鉴权头（buildAiRequest / buildRefineRequest 共用，避免两处写法分叉） */
function buildAuthHeaders(cfg) {
  var key = (cfg.aiKey || "").trim();
  var headers = { "Content-Type": "application/json" };
  // 用户可能把 "Bearer xxx" 整个粘进来，这里剥掉前缀避免出现 "Bearer Bearer xxx"
  if (/^Bearer\s+/i.test(key)) key = key.replace(/^Bearer\s+/i, "");
  if (key) headers["Authorization"] = "Bearer " + key; // Ollama 本地可免密钥
  return headers;
}

// ===== AI chat 请求构造（OpenAI 兼容）=====
function buildAiRequest(cfg, systemPrompt, userText, searchContext, ctxLabel) {
  var url = aiEndpoint(cfg);
  if (!url) return null; // 地址缺失：由调用方给出可读错误，绝不静默换家
  var content = userText;
  if (searchContext) {
    // 标题要如实说这批上下文是从哪来的：直抓页面时还写「网络搜索到的参考信息」，
    // 模型会把一整篇正文当成检索摘要，答起来抓不到重点。
    content = (ctxLabel || "以下是网络搜索到的参考信息：") + "\n" + searchContext +
      "\n\n请参考以上信息回答：\n" + userText;
  }
  return {
    id: "ai",
    method: "POST",
    url: url,
    headers: buildAuthHeaders(cfg),
    body: JSON.stringify({
      model: resolveModel(cfg),
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: content }
      ],
      stream: false,
      temperature: 0.7,
      max_tokens: resolveMaxTokens(cfg)
    })
  };
}

// ===== AI 优化搜索词（先让 AI 把口语问句改写成检索式）=====
/**
 * 用户输入是口语化的（「明天杭州限行吗」），直接丢给搜索 API 命中率低。
 * 先让 AI 改写成检索关键词，再拿改写结果去搜，最后把搜索结果注入二次问答。
 *
 * 三轮链路（宿主 NET_ROUNDS_MAX=3，round 0..3 共 4 次渲染，够用）：
 *   round 0  refine AI 改写查询  → 返回 {type:net, requests:[refine]}
 *   round 1  拿改写结果去搜索     → 返回 {type:net, requests:[search]}
 *   round 2  搜索结果注入二次问答 → 返回 {type:net, requests:[ai]}
 *   round 3  渲染结果
 *
 * ⚠️ max_tokens 必须给推理型模型留足空间（实测 Intern-S2 思维链约 500 tokens）：
 *   给太小（如 60）会把推理过程从 reasoning_content 挤进 content，
 *   拿到 "Thinking Process: 1. Analyze the Request..." 当检索词，搜索直接跑偏。
 *   给够之后 OpenAI 兼容协议会把思维链放 message.reasoning_content，
 *   message.content 里只有干净的关键词——直接取 content 即可，无需任何后处理。
 */
// 【为什么不再写"控制在20字内"】改写是最容易被"数数字"毁掉的一步：
// 推理模型会为了凑够字数反复删词、逐字计数，既慢又容易把地名/时间这类
// 必须保留的限定信息删掉——而这正是改写唯一的价值。
// 改成"只保留核心词"，让它按语义删减，不按字数删减。
var REFINE_PROMPT = "你是搜索词优化器。把用户的口语提问改写成适合搜索引擎的检索关键词：只输出关键词本身，不要解释、引号或编号；保留地名、时间、专有名词等限定信息；去掉语气词和客套话，只留核心词；多个关键词用空格分隔。";

function buildRefineRequest(cfg, text) {
  var url = aiEndpoint(cfg);
  if (!url) return null;
  return {
    id: "refine",
    method: "POST",
    url: url,
    headers: buildAuthHeaders(cfg),
    body: JSON.stringify({
      model: resolveModel(cfg),
      messages: [
        { role: "system", content: REFINE_PROMPT },
        { role: "user", content: text }
      ],
      stream: false,
      temperature: 0,   // 改写要稳定可复现，不要创造性
      max_tokens: 800   // 推理型模型思维链约 500 tokens，留足才能不污染 content
    })
  };
}

/**
 * 从改写响应里取检索词。
 * 正常情况：message.content 就是干净关键词（思维链在 reasoning_content，已被协议分离）。
 * 防御：个别模型不分离思维链、或输出跑题时，回退原文——语义是「跳过优化」，
 * 搜索照常进行，不会因改写失败而中断整条链路。
 */
function refinedQuery(cfg, refineResp, original) {
  if (!refineResp || refineResp.status !== 200) return original;
  var t = parseAiText(refineResp.body || "");
  if (!t) return original;
  // 只保留首行：部分模型会在关键词后追加说明，首行即答案
  t = t.split("\n")[0].trim();
  // 兜底清洗（模型偶尔仍会加引号/序号）
  t = t.replace(/^[\s"'“”「」『』]+|[\s"'“”「」『』]+$/g, "")
    .replace(/^\d+[.、)）]\s*/, "")
    .replace(/^(关键词|检索词|搜索词)\s*[:：]\s*/i, "")
    .trim();
  // 未分离思维链的模型：首行是思维链特征 → 放弃改写
  if (/^(thinking|thought|analyze|analysis|reasoning|思考|分析)/i.test(t)) return original;
  if (!t || t.length > 60) return original;
  return t;
}

/**
 * 是否值得为这次输入付出一整轮 AI 改写。
 *
 * 背景：推理型模型（intern-latest / intern-s2）单次调用稳定 15~20 秒，
 * 且不能用 reasoning_effort / thinking.budget 降低（实测 low 反而 27.9s、思维链 774）。
 * AI 优化搜索词只是辅助步骤，多等 17 秒换 20 个字，对短问句不划算——
 * 「杭州明天限行吗」本身已经是很好的检索式。
 *
 * 规则：
 *  - 短问句 → 直接搜，跳过改写（省掉一整轮 AI 调用）；
 *  - 长句/口语铺陈 → 改写；
 *  - 网址 → 不改写（改写会毁掉它）。
 * 这是链路优化，不改模型行为、不碰思维链。
 */
function shouldRefine(text) {
  var t = String(text || '').trim();
  if (!t) return false;
  if (/^https?:\/\//i.test(t)) return false;
  var cn = (t.match(/[\u4e00-\u9fff]/g) || []).length;
  var total = t.replace(/\s+/g, '').length;
  if (cn === 0 && total <= 24) return false;
  if (total > 20) return true;
  if (/(我想|我要|帮我|请问|能不能|怎么样|有没有|是不是|该不该|不知道)/.test(t) && total > 12) return true;
  return false;
}

/**
 * 从 chat/completions 响应里取出**可直接给用户看**的正文。
 *
 * 【为什么不能只看 message.content】实测推理型模型（intern-latest / intern-s2）
 * 有三种会把「思考」泄漏到正文里的形态，而词典/润色模式是**直接替换输入框**，
 * 泄漏出来的思维链会真的写进用户正在打的字里：
 *   ① 思维链混进 content（reasoning_content 为空）：
 *      content = "Thinking Process:\n1. Analyze the Request: ..."
 *   ② content 为空、只有 reasoning_content —— 之前直接报「无法解析」
 *   ③ finish_reason=length（max_tokens 不够）：content 是半截的思考过程
 *
 * 返回结构 {text, reasoning, truncated, finish} 让调用方自己决定怎么兜底：
 * 词典要「宁可失败也别写进乱码」，对话要「尽力给出可用内容」。
 */
function parseAiReply(body) {
  var empty = { text: "", reasoning: "", truncated: false, finish: "", error: null };
  if (!body) return empty;
  var d;
  try {
    d = JSON.parse(body);
  } catch (e) {
    return empty;
  }
  if (d.error) {
    var em = d.error.message || d.error.msg || JSON.stringify(d.error);
    var out = Object.assign({}, empty);
    out.error = String(em || "unknown");
    return out;
  }
  var ch = (d.choices && d.choices[0]) || {};
  var m = ch.message || {};
  return {
    text: (m.content || "").trim(),
    reasoning: (m.reasoning_content || m.reasoning || "").trim(),
    truncated: ch.finish_reason === "length",
    finish: ch.finish_reason || "",
    error: null,
  };
}

/** 兼容旧调用：只要正文（拿不到就返回 null） */
function parseAiText(body) {
  var r = parseAiReply(body);
  if (r.error) return null;
  return r.text || null;
}

/**
 * 判断一段 content 是不是「思维链而非答案」。
 *
 * 思维链的特征很固定：以 Thinking/Thought/Analyze/推理/思考 开头，
 * 或者含有 "1. Analyze the Request" 这类结构化分析步骤。
 * 词典场景宁可判定为「不可用」并报错，也不能把英文思维链写进输入框——
 * 用户查一个中文词，结果输入框里出现一段英文分析，比查不到更糟。
 */
function looksLikeThinking(text) {
  var t = (text || "").trim();
  if (!t) return false;
  if (/^(thinking|thought|analyze|analysis|reasoning|思考|分析|推理)/i.test(t)) return true;
  // 结构化思维链：包含编号步骤 + Analyze/Formulate/Output 等英文分析动词
  if (/\b(analyze|formulate|determine|identify|output)\b/i.test(t) &&
      /^\s*\d+[.、)）]/m.test(t)) return true;
  return false;
}

/**
 * 清掉模型爱加的包装：markdown 代码块、"以下是释义"之类的开场、结尾客套。
 * 只做保守清理——不删正文内容，只剥壳。
 */
function stripWrap(text) {
  var t = (text || "").trim();
  // ① 整体被 ``` 包裹：允许围栏前后还有客套话（"```\n答案\n```\n以上…"），
  //    所以不能只匹配「从头到尾都是围栏」，要提取中间那段
  var fence = /```[a-zA-Z]*\s*\n([\s\S]*?)\n?```/.exec(t);
  if (fence) t = fence[1].trim();
  // ② 行内首尾的反引号
  t = t.replace(/^`+|`+$/g, "").trim();
  // ③ 残留的孤立围栏（内容里混进来的 ``` 行）
  t = t.replace(/^```[a-zA-Z]*\s*$/gm, "").trim();
  // ④ 开场白（"好的，以下是…：" / "下面是…"）
  t = t.replace(/^(好的[，,。]?\s*)?(以下是|下面是|这就为你)[^\n]{0,20}[：:]\s*\n?/, "").trim();
  // ⑤ 结尾客套：可能紧跟在上一个换行后，也可能和正文同一行，
  //    所以用"句号/感叹号后跟客套句"来切，而不是要求位于行首
  t = t.replace(/[。！!]?\s*(希望(对你|这|我的回答)?有(所)?帮助[！!。]?|以上[，,]?\s*希望[^\n]*|如需(更多|进一步)[^\n]{0,30})\s*$/,'').trim();
  return t;
}

// ===== 【新增】回答增强：可控的三项输出加工 =====
/**
 * 三个开关都作用在「系统提示词」和「结果呈现」两端：
 *
 *  ① 纯文本模式（mdSyntax=false）
 *     - 提示词追加「不要用 Markdown 语法」；
 *     - 上屏前把 **粗体**、`代码`、# 标题、- 列表符号等剥掉。
 *     为什么需要：输入法面板把结果「替换/插入到输入框」，而输入框是聊天框、
 *     搜索框这类纯文本场景——粘一坨 **加粗** 和 ### 标题进去，用户还得手删。
 *     模型天生爱输出 Markdown，只在提示词里说「别用」并不够（实测仍会冒出 **），
 *     所以提示词 + 输出清洗双管。
 *
 *  ② 联网引用（withCitations）
 *     - 提示词要求「有搜索结果时在句末标注来源编号」；
 *     - 结果页附带「参考来源」清单（标题 + URL，可点开）。
 *     为什么需要：联网答案最容易被质疑的就是「这说法哪来的」。给出 URL
 *     让用户能自己核对，也避免模型拿旧知识冒充检索结果。
 *
 *  ③ token 计数（showTokens）
 *     - 结果页「用量」页显示本次消耗与费用。
 *     为什么需要：推理型模型思维链很贵，用户看不到消耗就无法判断
 *     「这个功能值不值得开」——实测同一问题 reasoning 能占掉六成 token。
 *
 *     【两种口径必须分清，不能混成一个数字】
 *     - **API 报的**：响应体 usage 字段，服务端账单口径，最可信。
 *     - **本地估算**：按字符数折算。不是所有端点都回 usage（自建网关、
 *       Ollama、部分代理会整个省掉），这时如果照旧显示一个数字，用户会
 *       把它当真实账单；一条 2 万 token 的回答被少报成本地估算的 5000，
 *       月底对账才发现对不上，而且无从查证。所以两种来源分开标，估算必须
 *       带「约」和误差说明。
 *     【费用只能我们自己算】任何 OpenAI 兼容端点都只回 token 数，**不回价格**
 *     ——单价是账户侧的商务信息，不在 API 里。所以金额一律由本地单价 × token
 *     算出，属于估算；单价留空则只显示 token，不编一个假价格。
 */
/** Markdown 是否保留（true=保留，默认；false=输出纯文本并剥掉标记） */
function mdOn(settings) {
  return settings.mdSyntax !== "false";
}
function citationsOn(settings) {
  return settings.withCitations === "true";
}
/** 正文抽取开关。默认只对 AnySearch 有意义（它是唯一提供 /v1/extract 的提供商），
 *  其他家即使开了也 buildExtractRequests 返回空数组，不会发出无效请求。 */
function extractOn(settings) {
  return settings.extractContent === "true";
}
function tokensOn(settings) {
  return settings.showTokens === "true";
}
/** 用户自定义的「回答增强」提示词（注入 system，对所有功能生效；空=不注入） */
function enhancePromptOf(settings) {
  return ((settings && settings.enhancePrompt) || "").trim();
}
/** 按开关生成追加到 system 末尾的输出格式规则（空字符串=不加） */
function formatRules(settings) {
  var rules = [];
  // 用户自定义增强提示词放最前：它定的是「回答长什么样」的基调，
  // 格式规则只是对输出的具体约束，顺序反了会让基调被格式条款压住。
  var ep = enhancePromptOf(settings);
  if (ep) rules.push("【回答增强】" + ep);
  if (!mdOn(settings)) {
    // 纯文本场景：明确列出禁止项，否则模型会认为「加粗一下更清楚」是好意
    rules.push("【输出格式】纯文本，不要使用任何 Markdown 语法：" +
      "不要用 **加粗**、*斜体*、`反引号`、# 标题、- 或 * 列表符号、> 引用、表格。" +
      "需要分点时用「1. 2. 3.」或自然分段。");
  }
  if (citationsOn(settings)) {
    rules.push("【引用标注】若下方提供了网络搜索结果，请在用到某条信息的句子末尾" +
      "用方括号数字标注来源（如 [1]）；只标注真正用到的条目，不要凭空编号。" +
      "若没有搜索结果，则不要标注任何编号。");
  }
  return rules.join("\n");
}
/** 把格式规则拼到系统提示词末尾（避免各处重复写拼接逻辑） */
function withFormat(systemPrompt, settings) {
  var extra = formatRules(settings);
  return extra ? (systemPrompt || "") + "\n" + extra : (systemPrompt || "");
}
/**
 * 输出清洗：剥掉 Markdown 标记，得到可直接上屏的纯文本。
 * 只在「纯文本模式」（mdSyntax=false）时调用。
 * 保守处理：只剥语法符号，不删内容、不改写句子。
 */
function stripMarkdown(text) {
  var t = (text || "");
  if (!t) return t;
  // 代码围栏：```lang\n内容\n``` → 内容（围栏本身对纯文本毫无意义）
  t = t.replace(/```[a-zA-Z0-9_+-]*\s*\n?([\s\S]*?)```/g, function (m, body) {
    return body.replace(/\n+$/, "");
  });
  // 行内代码 `x` → x
  t = t.replace(/`([^`\n]+)`/g, "$1");
  // 加粗/斜体：**x** __x__ *x* _x_ → x（要求成对，避免误伤乘号和下划线标识符）
  t = t.replace(/\*\*([^*\n]+)\*\*/g, "$1");
  t = t.replace(/__([^_\n]+)__/g, "$1");
  t = t.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,，。！？]|$)/g, "$1$2");
  // 标题：### x → x
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  // 无序列表：- x / * x / + x → x（保留缩进层级用「· 」代替符号层级，避免丢结构）
  t = t.replace(/^(\s*)[-*+]\s+/gm, "$1· ");
  // 引用：> x → x
  t = t.replace(/^\s{0,3}>\s?/gm, "");
  // 水平分割线整行去掉
  t = t.replace(/^\s{0,3}([-*_])\1{2,}\s*$/gm, "");
  // 链接 [text](url) → text（url 对纯文本输入框是噪音；来源另有「参考来源」页）
  t = t.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, "$1");
  // 多余空行压缩（模型常在段落间塞两个空行）
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}
/** 从搜索响应解析「参考来源」清单（标题+URL），供结果页展示 */
function parseCitations(cfg, body) {
  if (!body) return [];
  var d;
  try {
    d = JSON.parse(body);
  } catch (e) {
    return [];
  }
  var out = [];
  var p = cfg.searchProvider;
  function add(title, url) {
    if (!url) return;
    var u = String(url).trim();
    if (!/^https?:\/\//i.test(u)) return;
    out.push({ title: String(title || u).substring(0, 80), url: u.substring(0, 300) });
  }
  try {
    if (p === "anysearch" || p === "custom") {
      var rs = (d.data && d.data.results) || d.results || [];
      for (var i = 0; i < rs.length && i < 5; i++) add(rs[i].title, rs[i].url || rs[i].link);
    } else if (p === "bocha") {
      var vs = (d.data && d.data.webPages && d.data.webPages.value) || [];
      for (var j = 0; j < vs.length && j < 5; j++) add(vs[j].name, vs[j].url);
    } else if (p === "zhipu") {
      var zs = d.search_result || [];
      for (var k = 0; k < zs.length && k < 5; k++) add(zs[k].title, zs[k].link || zs[k].url);
    } else if (p === "metaso") {
      var ms = d.webpages || [];
      for (var m = 0; m < ms.length && m < 5; m++) add(ms[m].name || ms[m].title, ms[m].link || ms[m].url);
    } else if (p === "deepseek") {
      var ds = d.results || [];
      for (var n = 0; n < ds.length && n < 5; n++) add(ds[n].name || ds[n].title, ds[n].url || ds[n].link);
    } else if (p === "searxng") {
      var ss = d.results || [];
      for (var s = 0; s < ss.length && s < 5; s++) add(ss[s].title, ss[s].url);
    } else if (p === "tavily") {
      var tv = d.results || [];
      for (var t1 = 0; t1 < tv.length && t1 < 5; t1++) add(tv[t1].title, tv[t1].url);
    } else if (p === "brave") {
      // web.results[]，URL 字段是 url
      var bv = (d.web && d.web.results) || [];
      for (var b1 = 0; b1 < bv.length && b1 < 5; b1++) add(bv[b1].title, bv[b1].url);
    } else if (p === "serper") {
      // organic[]，URL 字段叫 **link** 不是 url —— 这里读错，引用编号就全空
      var sv = d.organic || [];
      for (var s1 = 0; s1 < sv.length && s1 < 5; s1++) add(sv[s1].title, sv[s1].link);
    } else if (p === "exa") {
      var ev = d.results || [];
      for (var e1 = 0; e1 < ev.length && e1 < 5; e1++) add(ev[e1].title, ev[e1].url);
    } else if (p === "firecrawl") {
      var fv = ((d.data && d.data.web) || []).concat((d.data && d.data.news) || []);
      for (var f1 = 0; f1 < fv.length && f1 < 5; f1++) add(fv[f1].title, fv[f1].url);
    }
    // jina 是纯文本，没有结构化 URL，不参与引用编号
  } catch (e) {
    return out;
  }
  return out;
}
/** 给搜索结果文本加编号，让模型能按编号标注来源（与 parseCitations 的顺序一致） */
function numberSearchContext(cfg, body) {
  var info = parseSearchResults(cfg, body);
  if (!info.count) return info;
  var cites = parseCitations(cfg, body);
  if (!cites.length) return info; // 没解析到 URL 就不编号，避免模型标注了却无从核对
  var lines = info.text.split("\n");
  var out = [];
  for (var i = 0; i < lines.length; i++) {
    out.push("[" + (i + 1) + "] " + lines[i]);
  }
  return { text: out.join("\n"), count: info.count, reason: info.reason, items: info.items };
}
/** usage 统计 → {source, prompt, completion, total, reasoning}。
 *
 *  source 三态，调用方**必须**据此区分呈现：
 *    "api"  —— 响应体带 usage，服务端账单口径，可信；
 *    "est"  —— 响应体没有 usage，按字符数折算，只能当量级参考；
 *    ""     —— 既没 usage 也估不出来（响应体是错误页/空）。
 *  绝不把 est 伪装成 api：用户拿它跟账单对不上时，得能看出哪个是估的。
 */
function tokenUsage(body, systemText, userText, replyText) {
  var d = null;
  try { d = JSON.parse(body || ""); } catch (e) { d = null; }
  var u = d && d.usage;
  if (u) {
    var p = u.prompt_tokens || 0;
    var c = u.completion_tokens || 0;
    var t = u.total_tokens || (p + c);
    // 有些端点会回 usage:{}（全零），等同于没给——不能当「本次免费」报给用户
    if (p || c || t) {
      return {
        source: "api",
        prompt: p,
        completion: c,
        total: t,
        reasoning: (u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens) || 0
      };
    }
  }
  // ── 本地估算：没有 usage 时的兜底 ──
  // 【为什么按字符而不是按词】中文一句话十来个字符就是十来个 token 量级，
  // 按词切反而低估；混合文本用「字符数/1.6」再兜个下限更接近实测。
  var inChars = (systemText || "").length + (userText || "").length;
  var outChars = (replyText || "").length;
  if (!inChars && !outChars) return { source: "", prompt: 0, completion: 0, total: 0, reasoning: 0 };
  var est = function (n) { return n ? Math.max(1, Math.round(n / 1.6)) : 0; };
  var ep = est(inChars), ec = est(outChars);
  return { source: "est", prompt: ep, completion: ec, total: ep + ec, reasoning: 0 };
}

/** 单价（元 / 百万 token）：settings.aiPriceIn / aiPriceOut，留空则不报价 */
function priceOf(settings, which) {
  var raw = which === "out" ? (settings.aiPriceOut || "") : (settings.aiPriceIn || "");
  var v = parseFloat(String(raw).trim());
  if (!isFinite(v) || v < 0) return null;
  return v;
}

/** 费用估算：单价 × token / 1e6。单价没填 → null（不编价格）。
 *  【为什么标「估算」】API 从不返回价格，单价是用户自己填的商务数字，
 *  与实际账单可能因阶梯价/缓存价/汇率而不同，所以只报量级不报精确值。 */
function costOf(settings, usage) {
  var pin = priceOf(settings, "in");
  var pout = priceOf(settings, "out");
  if (pin === null && pout === null) return null;
  var cost = 0;
  if (pin !== null) cost += usage.prompt * pin / 1e6;
  if (pout !== null) cost += usage.completion * pout / 1e6;
  return cost;
}

/** 金额格式化：小于 0.01 元用四位小数，否则两位；附「估算」字样 */
function formatCost(cost) {
  if (cost === null || cost === undefined) return "";
  if (cost <= 0) return "≈ ¥0";
  if (cost < 0.01) return "≈ ¥" + cost.toFixed(4);
  if (cost < 1) return "≈ ¥" + cost.toFixed(3);
  return "≈ ¥" + cost.toFixed(2);
}

/** 用量文本：区分「API 报的」与「本地估算」，并附费用（单价填了才报）
 *  逐行给出，供结果页「用量」页直接展示——一行塞不下这么多口径信息。 */
function tokenNoteLines(body, systemText, userText, replyText, settings) {
  var u = tokenUsage(body, systemText, userText, replyText);
  if (!u.source) return [];
  var lines = [];
  var money = formatCost(costOf(settings, u));
  if (u.source === "api") {
    lines.push("🪙 用量（接口返回，账单口径）");
    lines.push("　输入 " + u.prompt + " · 输出 " + u.completion + " · 合计 " + u.total + " token");
    if (u.reasoning) {
      // 思维链单列：这部分钱花得最没感觉，用户看不到就无法判断值不值
      lines.push("　其中思考 " + u.reasoning + " token（计入输出）");
    }
    if (money) lines.push("　" + money + "（按你填的单价估算，接口不返回价格）");
    else lines.push("　费用未估算：插件设置里填「输入/输出单价」后可按 token 折算");
  } else {
    lines.push("🪙 用量（本地估算，接口未返回 usage）");
    lines.push("　约 " + u.total + " token（输入约 " + u.prompt + " / 输出约 " + u.completion + "）");
    lines.push("　按字符数折算，与真实计费可能差 20%~40%；该端点不返回 usage。");
    if (money) lines.push("　" + money + "（估算的估算，仅供量级参考）");
  }
  return lines;
}

/** 本次调用是否「花在了没用的地方」——失败/截断时把结论说清楚。
 *  用户看用量页最想知道的不是数字本身，而是「这笔钱买到了什么」。 */
function usageVerdict(aiResp, replyTruncated, replyText) {
  if (!aiResp) return "";
  if (aiResp.status === 0) return "⚠ 本次请求网络层失败，若服务端已计费则这部分算空花";
  if (aiResp.status !== 200) return "⚠ 本次请求返回 HTTP " + aiResp.status + "，通常不计费（以账单为准）";
  if (replyTruncated) return "⚠ 回答被截断，超出 max_tokens 的部分没有生成，可调高上限避免重复付费";
  if (!replyText) return "⚠ 没拿到正文，钱可能花在了思考过程上";
  return "";
}

// ===== 对话模式：正常问答 + 时效性/帮助提示 =====
// QuickJS 标准内置对象含 Date（JS_NewContext 只排除 libc），可直接读设备本地时间。
// 时间信息作为 system 的第一行注入——即使「联网搜索」关着，AI 也知道今天几号，
// 不会拿旧知识冒充时事；提示词仍可在插件设置自定义。
function formatNow() {
  var now = new Date();
  var pad = function (n) { return n < 10 ? "0" + n : "" + n; };
  var wd = ["日", "一", "二", "三", "四", "五", "六"][now.getDay()];
  var t = now.getFullYear() + "年" + (now.getMonth() + 1) + "月" + now.getDate() +
    "日 星期" + wd + " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
  var off = -now.getTimezoneOffset() / 60;
  var tz = (off >= 0 ? "UTC+" : "UTC") + off;
  return t + "（" + tz + "）";
}

// 【不写死字数】「控制在 150 字内」会让推理模型真的去数一遍，
// 思维链里多出几百 token 的计数过程。改用语义化描述（「简短」「两三句」），
// 模型理解意图即可——它本来就知道 150 字大概多长，不需要逐字核对。
var DEFAULT_CHAT_RULES = "你是实用的中文 AI 助手，通过输入法面板为用户答疑。回答规则：①直接给结论，再按需要补充要点，不用客套开场白；②回答要简短，两三句话说明白即可，用户可以继续输入追问；③涉及时效性信息（新闻、价格、版本、赛事等）时，说明知识可能不是最新。";

/** 联网状态对应的规则段。
 *
 *  【为什么必须按状态生成】提示词原来写死「④需要实时信息时提示用户开启联网搜索」。
 *  一旦用户真的开了搜索，这条规则就变成了反向指令——模型看到搜索结果，
 *  还被要求「提示用户去开启联网搜索」，于是回答里出现「建议你开启联网搜索」，
 *  而搜索明明已经开了。这不是模型不听话，是提示词自相矛盾。
 *  规则必须跟着实际状态走。
 *
 *  【为什么关了也**不让模型**去提示】「提示用户可以开启联网搜索」这句一旦写进
 *  提示词，模型就会把它当成回答的一部分输出——用户看到的正文里混进
 *  「建议你开启联网搜索」，既污染了答案，又把一句本该由界面负责的引导
 *  说成了 AI 的话。界面层完全有能力自己显示这条提醒（见 chatSearchHint），
 *  而且只在真的没开搜索时出现一次，比让模型每次自由发挥可靠得多。
 *
 *  所以这里两条都只约束模型「不要提搜索」，提示改由 UI 承担。
 */
function chatSearchRule(settings) {
  var on = settings.useSearch === "true";
  if (on) {
    return "④实时信息已经为你检索好并附在问题里，直接据此回答；" +
      "不要在回答里提「联网搜索」或任何检索过程。";
  }
  return "④直接用你已有的知识回答，不要在回答里提「联网搜索」「检索」等字眼，" +
    "也不要建议用户开启任何功能——需要时的引导由界面负责。";
}

/**
 * 【界面层提示】没开联网搜索时，在结果页顶部提示一句，由 UI 显示而非模型输出。
 *
 * 为什么放在 UI：
 *  - 模型输出会混进正文，用户分不清哪句是答案、哪句是系统唠叨；
 *  - 模型每次措辞都不同，还未必记得说；
 *  - UI 提示可以只在「真的没开」时出现，且用固定措辞。
 * 开了搜索就完全不出现——那时根本没什么要提醒的。
 */
function chatSearchHint(settings) {
  return settings.useSearch === "true" ? "" :
    "🌐 联网搜索未开启，以下回答仅基于模型已有知识，可能不含最新信息。";
}

/** 对话系统提示词 = 当前时间 + 用户提示词 + 联网状态规则。
 *  搜索规则由代码追加而非写死在默认值里，保证它永远反映真实的 useSearch。 */
function chatSystem(cfg) {
  // 同上：不迁移历史默认值。空值才回落默认规则，存过的值一律原样用。
  var p = (cfg.chatPrompt || "").trim() || DEFAULT_CHAT_RULES;
  // 回答增强的格式规则（纯文本/引用标注）拼在末尾，对所有功能一致生效
  return "当前时间：" + formatNow() + "\n" + p + "\n" + chatSearchRule(cfg) +
    "\n" + formatRules(cfg);
}

// ===== 回复：粘贴的可能是多段内容（10 分钟内复制过的全部文本，按时间顺序）=====
// 只给基提示词时 AI 容易把多段内容当成一整段乱码去回复。
// 明确告诉它：这是「按复制先后排列的若干段」，最后一段是当前要处理的对象，
// 前面的段是上下文——这样「先复制资料、再复制要回的那句」的用法才成立。
function replySystem(cfg) {
  var base = (cfg.replyPrompt || "").trim();
  var note = "【输入说明】下面是你复制过的文本，按复制时间从早到晚排列；" +
    "若有多段则以空行分隔。最后一段才是当前要回复的对象，" +
    "前面的段落是理解它所需的上下文。请勿把多段内容当成一段不通顺的文字。";
  return base ? base + "\n" + note : note;
}

// ===== 关键词模式：输入框开头写「ss 」「ai 」直接触发功能 =====
//
// 【为什么需要】面板要先点「AI 助手 → 对话 → 等搜索 → 等回答」，四步。
// 而用户真正频繁的动作只有两个：「搜一下这个」「问一下这个」。打字时手已经在
// 键盘上，没有理由为了这两件事离开输入框去点面板。
//
// 【两个前缀的语义】
//   ss xxx  → 搜索。**强制联网**，不管 useSearch 开没开——用户明确写了 ss，
//             就是「我要搜」，这时候还被一个全局开关拦下是荒谬的。
//   ai xxx  → 对话。**强制不搜**，同样不管 useSearch 开没开——写 ai 是要模型
//             自己的判断/知识，去搜反而把「它怎么想」变成了「别人怎么说」。
//
// 【为什么用「前缀 + 空格」而不是纯前缀】
//   纯前缀会和正常输入打架：英文里 "aime"、"ssr"、「ai写作」都是正常词。
//   要求后面跟一个空格，才算「声明式用法」，误触概率趋近于零。
//   常见中文输入法里，空格本身就是上屏第一个候选，用户打「ai 」时本来就在敲空格。
//
// 【为什么必须在插件层做】宿主把输入框全文当 query 传进来（renderPanel 第一个参数），
// 前缀在插件里解析即可，不需要改宿主、不需要额外权限、也不依赖任何输入法特性。
var KEYWORD_SS = "ss";
var KEYWORD_AI = "ai";

/**
 * 两个前缀各自一个开关（插件设置「⑧ 关键词前缀」）。
 *
 * 【为什么要有开关】前缀是「输入框里的触发词」，不是每个人都想要：
 * 有人把 ss 当写作缩写（截图 / social science），一打「ss 报告」就莫名去搜索。
 * 分成两个开关而不是一个总开关——想只留 ss、不要 ai 的人很常见，反之亦然。
 *
 * 【默认开】老用户升级后手感不该变，所以默认值与 manifest 的 defaultValue 一致。
 * 判据写成「不等于 "false" 就算开」：未设置、脏值、空串都当开，只有明确关掉才关。
 */
function kwOn(settings, which) {
  var key = which === KEYWORD_SS ? "kwSS" : "kwAI";
  return settings[key] !== "false";
}

/**
 * 解析输入框开头的关键词前缀。
 * 返回 null（没有前缀）或 {feature, text, label}。
 *
 * 【匹配规则】严格按「前缀 + 一个空格 + 任意内容」。空格只吃一个：
 * 用户写 "ss  杭州" 时，多出来的空格属于他要搜的内容（可能是刻意的）。
 * 大小写不敏感（手机键盘常首字母大写）；全角空格也认（中文输入法常见）。
 *
 * 【关掉的开关在这里就拦住】返回 null 等于「没有前缀」，输入框原文会原样走下去，
 * 首屏功能入口、直接点「对话」都不受影响。绝不能只关掉搜索、把文字吃掉——
 * 那样用户打「ss 报告」会发现内容莫名少了两个字。
 */
function parseKeyword(raw, settings) {
  var s = String(raw == null ? "" : raw);
  // 前导空白不算内容：用户可能先误敲了空格
  var lead = s.replace(/^[\s\u3000]+/, "");
  var m = /^(ss|ai)[ \u3000]([\s\S]*)$/i.exec(lead);
  if (!m) return null;
  var kw = m[1].toLowerCase();
  if (!kwOn(settings || {}, kw)) return null;
  var text = m[2].replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
  // 光写个 "ss " 没跟内容：不算触发，当作普通输入（否则会弹出空结果页）
  if (!text) return null;
  return kw === KEYWORD_SS
    ? { feature: "chat", text: text, label: "搜索", forceSearch: true }
    : { feature: "chat", text: text, label: "问 AI", forceSearch: false };
}

/** 应用关键词覆盖后的设置副本。不改原对象——同一份 settings 后面还要用来渲染界面。 */
function withSearchOverride(settings, forceSearch) {
  var out = {};
  for (var k in settings) {
    if (settings.hasOwnProperty(k)) out[k] = settings[k];
  }
  out.useSearch = forceSearch ? "true" : "false";
  return out;
}

// ===== 功能定义：feature → {promptKey 或动态, 取文本, 标签} =====
function featureDef(feature, cfg, query, clipboard) {
  if (feature === "chat") {
    return { system: chatSystem(cfg), text: query, tag: "对话" };
  }
  if (feature === "dict") {
    return { system: withFormat(dictPromptOf(cfg), cfg), text: query, tag: "词典" };
  }
  if (feature === "reply") {
    return { system: withFormat(replySystem(cfg), cfg), text: clipboard, tag: "回复" };
  }
  if (feature === "polish") {
    return { system: withFormat(polishPrompt(cfg), cfg), text: query, tag: "润色" };
  }
  return null;
}

// ===== 【实验性】识图：剪贴板图片（ctx.clipboardImages，最多两张）→ vision 模型 =====
/**
 * 识图与文本功能不同链路：图片走 chat/completions 的 content 数组
 * （text + image_url 两类 part），而不是纯 user 文本。
 * 请求构造在 buildVisionRequest；这里只算「有没有图可识」。
 *
 * 【为什么要能限成 1 张】宿主固定注入最近 2 张（剪贴板里可能躺着无关的图），
 * 两张一起发时：
 *   - vision 模型按张计费，2 张就是双倍输入；
 *   - 两张不同的图会让模型去「对比」，回答跑偏成「左图…右图…」。
 * 所以给用户一个「只发最新 1 张」的开关，默认仍 2 张（对比/找不同是常见用法）。
 */
function visionMaxImages(settings) {
  var n = parseInt((settings && settings.visionMaxImages), 10);
  if (!isFinite(n) || n < 1) return 2;
  return Math.max(1, Math.min(2, n));
}

function visionImages(ctx, settings) {
  var imgs = ctx.clipboardImages || [];
  if (!imgs.length && ctx.clipboardImage) imgs = [ctx.clipboardImage];
  return imgs.slice(0, visionMaxImages(settings));
}

/** 识图请求：OpenAI vision 兼容格式（text part + image_url part） */
function buildVisionRequest(cfg, ctx, userText) {
  var url = aiEndpoint(cfg);
  if (!url) return null;
  var imgs = visionImages(ctx, cfg);
  if (!imgs.length) return null;
  var content = [{ type: "text", text: userText || "请描述这张图片的内容" }];
  for (var i = 0; i < imgs.length; i++) {
    content.push({ type: "image_url", image_url: { url: imgs[i] } });
  }
  // 识图提示词可自定义：默认只说明「你是识别助手」，用户想让它「按表格输出」
  // 「只报品牌和型号」时改这里，不用另开一套功能。
  var sys = (cfg.visionPrompt || "").trim() ||
    "你是图片识别助手。看准图里的细节再回答，看不清就说看不清，不要编造。";
  // 回答增强提示词对识图同样生效：用户写了「先给结论再解释」，看图答话也要遵守，
  // 否则同一个助手在文本功能里一个口气、在识图里另一个口气。
  var ep = enhancePromptOf(cfg);
  if (ep) sys = sys + "\n【回答增强】" + ep;
  return {
    id: "ai",
    method: "POST",
    url: url,
    headers: buildAuthHeaders(cfg),
    body: JSON.stringify({
      model: resolveModel(cfg),
      messages: [
        { role: "system", content: sys + "\n当前时间：" + formatNow() },
        { role: "user", content: content }
      ],
      max_tokens: resolveMaxTokens(cfg)
    })
  };
}

// ===== 【实验性】生图：输入框文本 → 生图 API → 内联图片格子（宿主落盘直插）=====
/**
 * 生图走独立的 images/generations 端点（OpenAI 格式），与 chat 端点分开：
 *   POST {base}/images/generations  body: {model, prompt, n, size}
 *   响应: {data: [{b64_json | url}, ...]}
 * 返回 b64_json → 直接喂 {imageData} 格子（宿主解码缩略图 + 点按落盘直插）；
 * 返回 url → 告诉用户图片链接（生图端点回 url 时没有字节可直插）。
 *
 * 【为什么要独立的生图配置，而不是复用 aiModel】
 * 对话模型和生图模型是**两个不同的模型名**，而且在多数商那里属于不同产品线：
 *   - 豆包：对话用 doubao-*，生图必须用 doubao-seedream-* 或接入点 ep-xxx；
 *   - 智谱：对话用 glm-*，生图必须用 cogview-*；
 *   - 同一家不等于同一 key 能画图，也不等于同一路径。
 * 初版只有「生图模型名」一个输入框、地址和密钥全复用 AI 的，结果是：
 * 想用 A 家聊天 + B 家画图的人没法配；换生图商还得把整个对话配置改掉。
 * 所以给生图单独一套 商/地址/密钥/模型，每项都留「空 = 复用 AI 配置」的回落，
 * 老用户什么都不填，行为与初版完全一致。
 */
var IMG_PROVIDER = {
  reuse: { label: "复用 AI 配置", url: "", model: "" },
  zhipu: {
    label: "智谱 CogView",
    url: "https://open.bigmodel.cn/api/paas/v4/images/generations",
    model: "cogview-3-flash"
  },
  doubao: {
    label: "豆包 Seedream（方舟）",
    url: "https://ark.cn-beijing.volces.com/api/v3/images/generations",
    model: "doubao-seedream-3-0-t2i-250415"
  },
  siliconflow: {
    label: "硅基流动",
    url: "https://api.siliconflow.cn/v1/images/generations",
    model: "Kwai-Kolors/Kolors"
  },
  custom: { label: "自定义（OpenAI 兼容）", url: "", model: "" }
};

/**
 * 各家常用的生图模型名清单（面板「生图模型」屏用）。
 *
 * 【为什么不用 /models 接口拉】OpenAI 兼容的 /models 只列**对话**模型，
 * 生图模型几乎从不出现（智谱的 cogview、豆包的 seedream 都不在其中）。
 * 拉一次返回一堆 glm/ doubao 对话模型，用户点了还是不能画图——比不提供更糟。
 * 所以直接给各家的真实生图模型名，用户点即用；列表外的手填。
 */
var IMG_PRESET_MODELS = {
  reuse: [],
  zhipu: ["cogview-3-flash", "cogview-3-plus", "cogview-4", "cogview-4-250304"],
  doubao: [
    "doubao-seedream-3-0-t2i-250415",
    "doubao-seedream-4-0-250828"
  ],
  siliconflow: [
    "Kwai-Kolors/Kolors",
    "Qwen/Qwen-Image",
    "black-forest-labs/FLUX.1-schnell"
  ],
  custom: []
};

/**
 * 面板内可点的生图参数（「⑥ 图片」屏 → 点一项 → 列出可选值 → 点一下写入）。
 *
 * 【为什么做成这个结构而不是让用户填表】面板不能弹系统选择框，只能自己画格子；
 * 但「点一下轮换」在 7 个尺寸、5 类参数上根本没法用——用户点八次才回到原值，
 * 还不知道中间漏了哪个。所以每一项单独一屏，把所有选项一次列出来打勾。
 *
 * values 里第一项「不发送」是这些参数能安全存在的关键：不是每家都认
 * quality / style / watermark / prompt_extend，默认不发就不会被服务端拒绝。
 */
var IMG_PARAM_DEFS = {
  imageGenSize: {
    label: "尺寸",
    values: [
      { v: "1024x1024", t: "1024×1024　1:1 方形（默认）" },
      { v: "768x768", t: "768×768　1:1 小方图（省额度）" },
      { v: "1024x1792", t: "1024×1792　9:16 竖屏手机" },
      { v: "1792x1024", t: "1792×1024　16:9 横屏" },
      { v: "768x1024", t: "768×1024　3:4 竖版" },
      { v: "1024x768", t: "1024×768　4:3 横版" },
      { v: "1328x1328", t: "1328×1328　智谱常用方图" }
    ]
  },
  imageGenN: {
    label: "张数",
    values: [
      { v: "1", t: "1 张（默认）" },
      { v: "2", t: "2 张" },
      { v: "4", t: "4 张（部分商不支持）" }
    ]
  },
  imageGenQuality: {
    label: "画质",
    values: [
      { v: "unset", t: "不发送（兼容性最好，默认）" },
      { v: "standard", t: "standard 标准" },
      { v: "hd", t: "hd 高清（更贵）" }
    ]
  },
  imageGenStyle: {
    label: "风格",
    values: [
      { v: "unset", t: "不发送（默认）" },
      { v: "vivid", t: "vivid 鲜艳" },
      { v: "natural", t: "natural 自然" }
    ]
  },
  imageGenWatermark: {
    label: "水印",
    values: [
      { v: "unset", t: "不发送（默认）" },
      { v: "false", t: "关（不要水印）" },
      { v: "true", t: "开（带水印）" }
    ]
  },
  imageGenPromptExtend: {
    label: "提示词扩写",
    values: [
      { v: "unset", t: "不发送（默认）" },
      { v: "false", t: "关（严格按我写的画）" },
      { v: "true", t: "开（模型帮你补全描述）" }
    ]
  }
};

/** 某一项参数的当前值（未设时取第一项，即「默认」那一条） */
function imgParamValue(defKey, cfg) {
  var def = IMG_PARAM_DEFS[defKey];
  if (!def) return "";
  var raw = (cfg[defKey] || "").trim();
  if (!raw) return def.values[0].v;
  // 老值不在清单里（比如被手工改过）→ 照原样显示，别假装它是默认值
  return raw;
}

/** 面板那一行的文案：「尺寸：1024×1024 1:1 方形」 */
function imgParamRowText(defKey, cfg) {
  var def = IMG_PARAM_DEFS[defKey];
  if (!def) return defKey;
  var cur = imgParamValue(defKey, cfg);
  var t = cur;
  for (var i = 0; i < def.values.length; i++) {
    if (def.values[i].v === cur) { t = def.values[i].t; break; }
  }
  return def.label + "：" + t;
}

/**
 * 生图尺寸预设（设置页 select 用，与 IMG_PARAM_DEFS.imageGenSize 同源）。
 * 保留为独立常量是因为 manifest 的 options 是纯字符串列表，不能在运行时读 JS。
 */
var IMG_SIZE_PRESETS = IMG_PARAM_DEFS.imageGenSize.values;

/** 生图提供商 key（未知值按 reuse 处理，老配置没有这个键） */
function imgProviderKey(cfg) {
  var p = (cfg.imageGenProvider || "reuse").trim();
  return IMG_PROVIDER[p] ? p : "reuse";
}

/**
 * 生图端点：
 *   ① 用户填了「生图接口地址」→ 用它（只填到 /v1 会自动补 /images/generations）；
 *   ② 选了具体商 → 用该商默认地址；
 *   ③ 都没填（reuse）→ 拿 AI 地址把 /chat/completions 换成 /images/generations。
 */
function imageGenEndpoint(cfg) {
  var raw = (cfg.imageGenUrl || "").trim();
  if (raw) {
    var u = raw.replace(/[?#].*$/, "").replace(/\/+$/, "");
    if (/\/images\/generations$/i.test(u)) return u;
    // base_url 形式（/v1、/api/v3）：补完整路径；其余路径原样用（网关可能自定义）
    if (/\/v\d+[a-z]*$/i.test(u) || /\/api\/v\d+$/i.test(u)) return u + "/images/generations";
    return u;
  }
  var def = IMG_PROVIDER[imgProviderKey(cfg)];
  if (def && def.url) return def.url;
  var ai = aiEndpoint(cfg);
  if (!ai) return null;
  return ai.replace(/\/chat\/completions$/i, "") + "/images/generations";
}

/** 生图用的鉴权头：生图密钥留空则复用 AI 密钥（同一家的 key 本来就是同一把） */
function imageGenHeaders(cfg) {
  var key = (cfg.imageGenKey || "").trim();
  if (!key) return buildAuthHeaders(cfg);
  var headers = { "Content-Type": "application/json" };
  if (/^Bearer\s+/i.test(key)) key = key.replace(/^Bearer\s+/i, "");
  headers["Authorization"] = "Bearer " + key;
  return headers;
}

/** 生图模型名：用户填的 > 该商默认 > 回落 AI 模型名（reuse 时就是 AI 那个） */
function resolveImageGenModel(cfg) {
  var m = (cfg.imageGenModel || "").trim();
  if (m) return m;
  var def = IMG_PROVIDER[imgProviderKey(cfg)];
  if (def && def.model) return def.model;
  return resolveModel(cfg);
}

/**
 * 生图尺寸：面板里选的是预设值（见 IMG_SIZE_PRESETS）。
 *
 * 老配置里可能还留着 `custom` + `imageGenSizeCustom`（两个键已从设置页下线），
 * 这里继续认，免得升级后瞬间回到 1024×1024；新用户根本不会再碰到这两个键。
 */
function resolveImageGenSize(cfg) {
  var s = (cfg.imageGenSize || "1024x1024").trim();
  if (s === "custom") {
    var c = (cfg.imageGenSizeCustom || "").trim();
    return c || "1024x1024";
  }
  return s || "1024x1024";
}

/**
 * 生图可选参数：三项「不发送 / 开 / 关」的语义。
 *
 * 【为什么不能只做开关】这些字段各家支持不一：豆包认 prompt_extend、OpenAI 认
 * quality/style、别的商两个都不认。一律塞进请求体，不认的那家可能直接 400。
 * 所以三态是必需的：默认「不发送」= 该字段根本不出现在请求体里。
 */
/** 读一个三态参数：返回 undefined 表示不发送 */
function imgTri(cfg, key) {
  var v = (cfg[key] || "").trim();
  if (!v || v === "unset") return undefined;
  return v;
}

/** 三态参数 → 布尔（用于 watermark / prompt_extend） */
function imgBool(cfg, key) {
  var v = imgTri(cfg, key);
  if (v === undefined) return undefined;
  return v === "true" || v === "1" || v === "on";
}

/**
 * 额外参数：老配置的一行 JSON（设置页已下线，只有升级上来的用户还带着）。
 * 保留解析是为了不让这些人的参数在升级后静默失效——填过的东西不该消失。
 */
function parseImageGenExtra(cfg) {
  var raw = (cfg.imageGenExtra || "").trim();
  if (!raw) return null;
  try {
    var d = JSON.parse(raw);
    return (d && typeof d === "object" && !Array.isArray(d)) ? d : null;
  } catch (e) {
    return null;
  }
}

/** 生图张数：限 1~4（面板只有 1/2/4 三档，这里兜住被改成别的值的情况） */
function resolveImageGenN(cfg) {
  var n = parseInt(cfg.imageGenN, 10);
  if (!isFinite(n) || n < 1) return 1;
  return Math.min(4, n);
}

function buildImageGenRequest(cfg, prompt) {
  var url = imageGenEndpoint(cfg);
  if (!url) return null;
  var body = {
    model: resolveImageGenModel(cfg),
    prompt: prompt,
    n: resolveImageGenN(cfg),
    size: resolveImageGenSize(cfg),
    response_format: "b64_json"
  };
  // ── 结构化参数：没选「不发送」才进请求体 ──
  var q = imgTri(cfg, "imageGenQuality");
  if (q !== undefined) body.quality = q;
  var st = imgTri(cfg, "imageGenStyle");
  if (st !== undefined) body.style = st;
  var wm = imgBool(cfg, "imageGenWatermark");
  if (wm !== undefined) body.watermark = wm;
  var pe = imgBool(cfg, "imageGenPromptExtend");
  if (pe !== undefined) body.prompt_extend = pe;
  var seed = (cfg.imageGenSeed || "").trim();
  if (seed) {
    // 种子必须是数字：填了字就当没填，别把 "abc" 发过去换一个 400
    var sn = parseInt(seed, 10);
    if (isFinite(sn)) body.seed = sn;
  }
  var neg = (cfg.imageGenNegative || "").trim();
  if (neg) body.negative_prompt = neg;

  // 老配置的 JSON 口袋最后并入：它当初就是「覆盖同名字段」的语义，
  // 保持这个顺序，升级后行为与本机原来完全一致。
  var extra = parseImageGenExtra(cfg);
  if (extra) {
    for (var k in extra) body[k] = extra[k];
  }
  return {
    id: "imagegen",
    method: "POST",
    url: url,
    headers: imageGenHeaders(cfg),
    body: JSON.stringify(body)
  };
}

// ===== 【生图前优化提示词】=====
/**
 * 用户按一句话描述画面就能生图，但生图模型吃的是**视觉描述**，不是愿望。
 * 「一只猫」能画，可画出来的猫和你脑子里那只没关系；生图模型没有追问的机会，
 * 它只能照字面画。所以先让对话模型把这句话补成一段可见的画面描述，再交给生图。
 *
 * 【为什么由 AI 补而不是让用户自己写长】用户多半是在聊天/记事里顺手打一句就按生图，
 * 让他先手写四行描述等于把功能门槛提到只有老手能用。补描述正是语言模型的强项。
 *
 * 【为什么强调「不许换主题」】优化器的自由度一旦放开，模型很容易把「一只猫」
 * 扩写成「一只猫坐在窗台上看着雨中的城市」——那是它想画的，不是用户要的。
 * 加主体、加环境都是有价值的扩写，换题材是越权。
 */
var IMG_PROMPT_REFINE_SYSTEM =
  "你是文生图提示词优化器。把用户的一句话扩写成适合图像生成模型的一段提示词：" +
  "① 必须保住用户原本要的主体与场景，不许换主题、不许凭空增加人物或关键物件；" +
  "② 补上画面里真正看得见的信息：主体外观与材质、动作姿态、所处环境、构图与视角、光线、色调、画风与画质；" +
  "③ 只写视觉上能看见的内容，不要写评价词（如「很好看」「有氛围」），也不要写画面之外的前因后果；" +
  "④ 不要堆砌「8K、masterpiece、best quality、超高细节」这类各家支持不一的套话；" +
  "⑤ 输出一段连续的描述性文字，不要编号、不要分段标题、不要引号、不要解释你做了什么；" +
  "⑥ 语言与用户原话保持一致：用户写中文就用中文输出。";

/** 生图前优化提示词的开关（默认开；历史配置没有这个键时按开处理） */
function imgPromptRefineEnabled(cfg) {
  return (cfg.imageGenOptimizePrompt || "on") !== "off";
}

/**
 * 提示词是否值得再优化一轮。
 *
 * 用户自己已经写得很细时（四五十个字以上、把画面说清楚了），再让模型改写
 * 只会引入偏差：原文是他想要的，优化稿是模型觉得更好的。所以长稿直接放过。
 * 阈值放 80 字而不是更长，是因为真正的「详细提示词」通常远超这个长度——
 * 八十到一百多字仍属于「说了大概」，补细节还有收益。
 */
var IMG_PROMPT_OPTIMIZE_SKIP_CHARS = 80;
function shouldOptimizeImagePrompt(text) {
  var t = String(text || "").trim();
  if (!t) return false;
  return t.length <= IMG_PROMPT_OPTIMIZE_SKIP_CHARS;
}

/** 优化提示词的请求（id="imgprompt"）：走对话端点，不碰生图端点 */
function buildImagePromptRefineRequest(cfg, text) {
  var url = aiEndpoint(cfg);
  if (!url) return null;
  return {
    id: "imgprompt",
    method: "POST",
    url: url,
    headers: buildAuthHeaders(cfg),
    body: JSON.stringify({
      model: resolveModel(cfg),
      messages: [
        { role: "system", content: IMG_PROMPT_REFINE_SYSTEM },
        { role: "user", content: text }
      ],
      stream: false,
      temperature: 0.6, // 略微放开：描述丰富度靠它；主题稳定靠 system 里的①
      max_tokens: 800   // 推理型模型的思维链会吃掉几百 token，留足才不会污染正文
    })
  };
}

/** 从 netResponses 里取优化结果 */
function imgPromptRespOf(responses) {
  for (var i = 0; i < responses.length; i++) {
    if (responses[i].id === "imgprompt") return responses[i];
  }
  return null;
}

/**
 * 取最终要交给生图的提示词。
 *
 * 任何一步不理想都回落原文——优化的语义是「锦上添花」，不是「前置条件」。
 * 优化请求失败、模型回空、回的是一段解释而不是提示词，都用原话去画：
 * 画出来的图不理想可以改，但如果因为优化失败而根本画不出图，那是功能损坏。
 */
function refinedImagePrompt(cfg, resp, original) {
  var src = String(original || "").trim();
  // 没有原文就没有「优化」可言：此时任何返回都只是模型凭空造的一段话，
  // 拿它去画等于换掉了用户没写的主题。调用方本就不会在空输入时进来，
  // 这里守住这条不变量，免得将来改调用顺序时把空稿子画成别人的画。
  if (!src) return src;
  if (!resp || resp.status !== 200) return src;
  var t = parseAiText(resp.body || "");
  if (!t) return src;
  t = t.trim();
  // 去掉模型偶尔仍会加上的包装：整段引号、前缀标签、Markdown 强调符
  t = t.replace(/^```[a-z]*\s*/i, "").replace(/\s*```$/, "")
    .replace(/^["'“「『]+|["'”」』]+$/g, "")
    .replace(/^(优化后的?提示词|提示词|prompt)\s*[:：]\s*/i, "")
    .replace(/^\*\*|\*\*$/g, "")
    .trim();
  // 太长（模型写成了小作文）或太短（等于没优化）都不如原文
  if (t.length < 8 || t.length > 600) return src;
  // 未分离思维链的模型：首行是分析过程 → 放弃
  if (looksLikeThinking(t)) return src;
  return t;
}

/** 生图响应 → {b64, ext} 或 {url}（按返回形态）；失败返回 {error} */
function parseImageGen(body) {
  var d;
  try { d = JSON.parse(body || ""); } catch (e) { return { error: "生图响应无法解析" }; }
  if (d.error) {
    return { error: (d.error.message || d.error.msg || "生图接口报错") + "" };
  }
  var item = d.data && d.data[0];
  if (!item) return { error: "生图响应没有 data" };
  if (item.b64_json) return { b64: item.b64_json, ext: "png" };
  if (item.url) return { url: item.url };
  return { error: "生图响应既没有 b64_json 也没有 url" };
}

/** 从 netResponses 里取最后一条 AI 响应（vision 复用 id="ai" 链路） */
function aiRespOf(responses) {
  var last = null;
  for (var i = 0; i < responses.length; i++) {
    if (responses[i].id === "ai") last = responses[i];
  }
  return last;
}

/** 从 netResponses 里取 imagegen 响应 */
function imageGenRespOf(responses) {
  for (var i = 0; i < responses.length; i++) {
    if (responses[i].id === "imagegen") return responses[i];
  }
  return null;
}

/** 生图响应 → 面板（图片格子 / 链接 / 错误屏）
 *
 * [original] / [finalPrompt]：用户原话与最终送画的描述。两者不同说明中间经过 AI 优化，
 * 结果页要把这件事说清楚并给出原文——否则用户看到一张和输入框里那句话不大一样的图，
 * 会以为模型跑偏了，而实际上是优化器把描述补全了。
 */
/** 这一帧模型里有没有图片（imageData 或 image 文件名）。生图成功与否的唯一判据。 */
function modelHasImage(m) {
  if (!m) return false;
  var cells = (m.cells || []);
  // tabs 形态也兜一下：生图结果目前是 grid，但换个排版不该让判据失效
  if (m.tabs) {
    for (var t = 0; t < m.tabs.length; t++) {
      var body = m.tabs[t].body || {};
      cells = cells.concat(body.cells || []);
    }
  }
  for (var i = 0; i < cells.length; i++) {
    if (cells[i] && (cells[i].imageData || cells[i].image)) return true;
  }
  return false;
}

function imageGenResult(resp, original, finalPrompt) {
  var promptNote = [];
  if (finalPrompt && original && finalPrompt !== original) {
    promptNote = [
      { text: "　↳ 已用 AI 优化描述（原话：「" + String(original).slice(0, 40) +
          (String(original).length > 40 ? "…" : "") + "」）", commit: "" }
    ];
  }
  if (resp.status === 0) {
    return err("生图请求失败（网络层）：" + (resp.error || "未知") +
      "\n生图端点 = AI 地址去掉 /chat/completions 后接 /images/generations。\n" +
      "注意：不是所有提供商都有生图端点（如 DeepSeek 没有）。");
  }
  if (resp.status !== 200) {
    var gem = "";
    try {
      var gd = JSON.parse(resp.body || "");
      gem = (gd.error && (gd.error.message || gd.error.msg)) || gd.message || "";
    } catch (e) { gem = (resp.body || "").substring(0, 120); }
    return err("生图接口 HTTP " + resp.status +
      (gem ? "\n服务端：" + gem : "") +
      "\n常见：模型名不支持生图、余额不足、该提供商无生图端点。");
  }
  var gen = parseImageGen(resp.body || "");
  if (gen.error) return err(gen.error);
  if (gen.url) {
    // 对端只回链接（response_format 不被支持）：给用户链接 + 说明
    return {
      type: "grid", cols: 1,
      cells: [
        { text: "🖼️ 生图完成，对端只返回了链接（未返回图片数据）：", commit: "" },
        { text: gen.url, commit: gen.url },
        { text: "想让图片直接插到输入框：换支持 b64_json 的生图端点。", commit: "" }
      ].concat(promptNote)
    };
  }
  // b64_json：内联图片格子——缩略图直接显示，点按由宿主落盘 → commitImage 直插/分享
  return {
    type: "grid", cols: 1,
    cells: [
      { text: "🖼️ 生图完成，点按图片 = 插入输入框", commit: "" },
      { imageData: gen.b64, imageExt: gen.ext },
      { text: "（目标 App 不支持直插时自动弹分享，可保存到相册）", commit: "" }
    ].concat(promptNote)
  };
}

// ===== 连通性测试请求构造 =====
/**
 * 最小化探测请求：用用户当前配置真实发一次 POST，检查「请求到底发去哪」。
 * 与 buildAiRequest 共用 aiEndpoint / 头部构造逻辑，因此测试通过=正式请求必然通过
 * （唯一差别是 messages 内容与 max_tokens=1，不会消耗多少额度）。
 */
function buildTestRequest(cfg) {
  var url = aiEndpoint(cfg);
  if (!url) return null;
  var key = (cfg.aiKey || "").trim();
  var headers = { "Content-Type": "application/json" };
  if (/^Bearer\s+/i.test(key)) key = key.replace(/^Bearer\s+/i, "");
  if (key) headers["Authorization"] = "Bearer " + key;
  return {
    id: "test-ai",
    method: "POST",
    url: url,
    headers: headers,
    body: JSON.stringify({
      model: resolveModel(cfg),
      messages: [{ role: "user", content: "ping" }],
      stream: false,
      max_tokens: 1
    })
  };
}

/** 搜索端点探测（未开联网搜索 / 未选提供商时不测，返回 null） */
function buildTestSearchRequest(cfg) {
  if (cfg.useSearch !== "true") return null;
  var p = cfg.searchProvider;
  if (!p || p === "none") return null;
  var req = buildSearchRequest(cfg, "test");
  if (!req) return null;
  // 换 id，避免和正式流程的 "search" 响应混淆
  req.id = "test-search";
  // 连通性测试只验通道，不需要 8 条也不用 markdown：正式流程那套参数
  // 会把响应撑大，测试时反而看不出「通道通不通」这一件事。
  try {
    var b = JSON.parse(req.body);
    b.max_results = 1;
    delete b.format;
    req.body = JSON.stringify(b);
  } catch (e) { }
  return req;
}

/** 从 URL 里取出 host+path，用于在屏幕上显示「实际发往」 */
function hostOf(url) {
  var m = /^https?:\/\/([^/?#]+)([^?#]*)/i.exec(url || "");
  if (!m) return url || "(空)";
  return m[1] + m[2];
}

/** 连通性测试结果屏 */
function testScreen(settings, aiResp, searchResp) {
  var cells = [];
  var url = aiEndpoint(settings);
  var host = hostOf(url);
  var st = aiResp.status;

  if (st === 200) {
    cells.push({ text: "✅ AI 接口连通：" + host, commit: "" });
    var echo = "";
    try { echo = parseAiText(aiResp.body || ""); } catch (e) { }
    cells.push({ text: "   返回正常，模型 " + resolveModel(settings) + (echo ? "（回显：" + preview(echo, 20) + "）" : ""), commit: "" });
  } else if (st === 0) {
    cells.push({ text: "❌ 网络层失败：" + host, commit: "" });
    cells.push({ text: "   原因：" + (aiResp.error || "未知") + "\n   常见：插件联网未开启、地址打错、不走 HTTPS、局域网 IP 不通", commit: "" });
  } else {
    var em = "";
    try {
      var d = JSON.parse(aiResp.body || "");
      em = (d.error && (d.error.message || d.error.msg)) || d.message || "";
    } catch (e) { em = (aiResp.body || "").substring(0, 120); }
    cells.push({ text: "⚠️ AI 接口返回 HTTP " + st + "：" + host, commit: "" });
    if (st === 401 || st === 403) {
      cells.push({ text: "   认证失败。地址是通的，问题在密钥。\n   密钥是否填错/过期/不属于这一家？", commit: "" });
    } else if (st === 404) {
      cells.push({ text: "   路径不存在。地址对但路径错了，检查结尾是不是 /chat/completions。", commit: "" });
    } else if (st === 402) {
      cells.push({ text: "   余额不足。", commit: "" });
    } else if (st === 429) {
      cells.push({ text: "   请求过于频繁，稍后重试。", commit: "" });
    }
    if (em) cells.push({ text: "   服务端：" + preview(em, 100), commit: "" });
  }

  // 搜索通道单独一行（未开联网搜索则不显示）
  if (searchResp) {
    var sst = searchResp.status;
    var sreq = buildTestSearchRequest(settings);
    var show = sreq ? hostOf(sreq.url) : "搜索";
    if (sst === 200) {
      cells.push({ text: "✅ 搜索接口连通：" + show, commit: "" });
    } else if (sst === 0) {
      cells.push({ text: "❌ 搜索接口失败：" + show + "（" + (searchResp.error || "未知") + "）", commit: "" });
    } else {
      cells.push({ text: "⚠️ 搜索接口 HTTP " + sst + "：" + show, commit: "" });
    }
  } else if (settings.useSearch === "true") {
    cells.push({ text: "· 搜索未测试（未选提供商或缺少实例地址）", commit: "" });
  }

  cells.push({ text: "🔗 实际请求地址：" + (url || "(空)"), commit: "" });
  if (settings.aiUrl && settings.aiUrl.trim() !== url) {
    cells.push({ text: "   （你在设置里填的是 " + settings.aiUrl.trim() + "，已自动补全）", commit: "" });
  }
  cells.push({ text: "v" + PLUGIN_VERSION + " · 重测请关闭面板重开", commit: "" });
  return { type: "grid", cols: 1, cells: cells };
}

/**
 * 连通性测试入口：由宿主设置页「连通性测试」菜单调用（manifest menus type=probe）。
 *
 * 两轮形态与 renderPanel 的 net 循环一致：
 *   第 1 轮 → 返回 {type:"net",requests:[...]}（宿主转发并回喂 netResponses）
 *   第 2 轮 → 返回可读文本报告
 * 这样设置页能当场告诉你「请求实际发往哪个 host、对端回了什么」，
 * 不用再靠 401 的响应体反推地址。
 */
function probe(text, ctx) {
  // QjsEngine.call 约定是 function(text, ctx)，probe 不需要 text，取第二个参数 ctx。
  ctx = ctx || {};
  var settings = ctx.settings || {};
  var responses = ctx.netResponses || [];
  var aiResp = null, searchResp = null;
  for (var i = 0; i < responses.length; i++) {
    if (responses[i].id === "test-ai") aiResp = responses[i];
    if (responses[i].id === "test-search") searchResp = responses[i];
  }
  if (!aiResp) {
    var req = buildTestRequest(settings);
    if (!req) {
      var tp = settings.aiProvider || "deepseek";
      return (tp === "custom" || tp === "ollama")
        ? "接口地址为空，无法测试。\n请先在上面「AI 接口地址」里填写地址。"
        : "AI 接口地址解析为空，无法测试。请检查设置。";
    }
    var reqs = [req];
    var sreq = buildTestSearchRequest(settings);
    if (sreq) reqs.push(sreq);
    // QjsEngine.call 只接受字符串：返回对象必须先序列化（renderPanel 有宿主包装器，
    // probe 没有，必须在这里 JSON.stringify，否则引擎报 BAD_RESULT: result is not a string）。
    return JSON.stringify({ type: "net", requests: reqs });
  }
  return JSON.stringify(testScreen(settings, aiResp, searchResp));
}

// ===== 主入口 =====
function renderPanel(query, ctx) {
  ctx = ctx || {};
  query = (query || "").trim();
  var settings = ctx.settings || {};
  // ─── 多配置槽：把当前激活槽的值覆盖到扁平设置上 ───
  // 这一步必须在所有后续逻辑之前：之后所有 aiEndpoint/aiKey/aiModel 读取
  // 拿到的都是「激活槽」的值，请求构造代码一行都不用改。
  settings = withActiveProfile(settings);
  var action = ctx.action || null;
  var clipboard = (ctx.clipboard || "").trim();
  var responses = ctx.netResponses || [];

  // ─── 关键词模式：输入框以「ss 」或「ai 」开头 → 直接按对话跑，跳过首屏 ───
  //
  // 【为什么必须在 entryScreen 之前】这是整个功能成立的前提。用户打 "ss 杭州天气"
  // 就是想搜，如果这里还先给他看一遍功能入口列表、再让他自己点「对话」，
  // 那这个前缀等于没写——省下的步骤又被加回来了。
  //
  // 【怎么接进现有链路】把 action 合成一个 {feature:"chat"}，后面的阶段机
  // （改写 → 搜索 → 抽正文 → AI）原样复用，一行都不用改。区别只在搜索开关：
  // 前缀强制覆盖，settings 上叠一层副本，**不改用户真实设置**。
  //
  // 【开关】两个前缀各自受「⑧ 关键词前缀」里的开关管（kwSS / kwAI），默认开。
  // 关掉的那个前缀在 parseKeyword 里就返回 null，等于「没有前缀」——原文原样往下走。
  // 换句话说：这段代码在开关关掉时整段都不会生效，行为与没写这个功能时一致。
  var kw = parseKeyword(query, settings);
  var kwTag = "";
  if (kw) {
    query = kw.text;
    settings = withSearchOverride(settings, kw.forceSearch);
    if (!action) action = { feature: "chat" };
    kwTag = kw.label;
  }

  // ─── 首屏：无 action，渲染功能入口 ───
  if (!action) {
    return entryScreen(query, clipboard, settings, ctx);
  }
  // ─── 首屏动作（act）：设置类 / 选择类，与「功能」是两条独立分支 ───
  // 必须放在 featureDef 之前，否则 act 会被当成未知 feature 报错。
  if (action.act) {
    var actView = actScreen(action, query, clipboard, settings, responses, ctx);
    if (actView) return actView;
  }

var feature = action.feature;

  // ─── 【实验性】识图/生图：独立于 featureDef 的图片链路 ───
  // 响应判定优先：net 多轮里「带着响应回来」是常态，发起分支只在没有对应响应时走。
  if (feature === "vision") {
    // 响应回来时 aiResp 已在下方处理（vision 用 id="ai" 的标准响应，走 resultScreen）
    var imgs0 = visionImages(ctx, settings);
    if (!imgs0.length) {
      return err("剪贴板里没有 10 分钟内的图片。\n" +
        "三条入口：\n① 复制图片（浏览器/图库可复制的都行）\n" +
        "② 输入法面板「导入图片」→ 从相册/文件管理器选\n" +
        "③ 在其它 App 里把图片「分享」给梦输入法");
    }
    if (aiRespOf(responses)) {
      // AI 已答（vision 复用 id="ai" 链路）：结果页由下方 aiResp 分支渲染，
      // 但 featureDef 不认识 "vision"——这里用识图专用 feat 兜住
      var featV = { system: "你是图片识别助手。", text: query || "（识图）", tag: "识图" };
      return resultScreen(featV, aiRespOf(responses), null, query, settings, null, -1, [], responses);
    }
    var vreq = buildVisionRequest(settings, ctx, query || "请描述这张图片的内容");
    if (!vreq) {
      return err("AI 接口地址为空，无法识图。\n请到插件设置检查「AI 接口地址」。");
    }
    return { type: "net", waiting: "正在识别图片…", requests: [vreq] };
  }
  if (feature === "imagegen") {
    // 响应回来时：把「原话」和「最终送画的描述」一并带进结果页。
    // query 是本次渲染的输入框原文（宿主每轮都会重新注入），
    // finalPrompt 由优化响应算出来——两者不同就说明中间改写过。
    if (imageGenRespOf(responses)) {
      var oResp0 = imgPromptRespOf(responses);
      var orig0 = (query || "").trim();
      var fin0 = oResp0 ? refinedImagePrompt(settings, oResp0, orig0) : orig0;
      var imgModel = imageGenResult(imageGenRespOf(responses), orig0, fin0);
      // 生成成功才清空输入框：按「这一帧里到底有没有一张图」判断，
      // 而不是靠函数内部各分支自己记得挂——imageGenResult 有三条出口
      // （网络错误 / HTTP 错误 / 只回链接 / 回了 b64），只有后面两条算拿到东西，
      // 前两条走 err()，里面一个图片格都没有。数图片格比逐个改出口更难漏。
      //
      // 【为什么清空要在插件侧判断】开不开是用户在这个插件设置里的选择，
      // 成没成要看这一帧有没有图。宿主两样都不知道，它只负责「收到就清」。
      if (settings.clearAfterGen === "true" && modelHasImage(imgModel)) {
        imgModel.autoClear = true;
      }
      return imgModel;
    }
    var prompt = (query || "").trim();
    if (!prompt) {
      return err("输入框为空。先输入要画的内容（如「一只戴帽子的橘猫」）再打开生图。");
    }
    // ── 第一轮：把一句话补成能画出来的视觉描述 ──
    // 只在「开关开着 + 稿子还短 + 还没拿到优化结果」时走。
    // 拿到优化结果后就不再重复请求：这一轮的目的是补描述，不是反复改写。
    var optResp = imgPromptRespOf(responses);
    if (
      !optResp &&
      imgPromptRefineEnabled(settings) &&
      shouldOptimizeImagePrompt(prompt)
    ) {
      var oreq = buildImagePromptRefineRequest(settings, prompt);
      // 对话端点没配（比如只配了生图地址）：跳过优化直接生图，不能让优化挡路
      if (oreq) return { type: "net", waiting: "正在整理画面描述…", requests: [oreq] };
    }
    // ── 第二轮：用最终提示词生图 ──
    var finalPrompt = optResp ? refinedImagePrompt(settings, optResp, prompt) : prompt;
    var greq = buildImageGenRequest(settings, finalPrompt);
    if (!greq) {
      return err("AI 接口地址为空，无法生图。\n生图端点 = AI 地址去掉 /chat/completions 后接 /images/generations。");
    }
    // 文案如实说这一轮在画什么：提示词被改写过时用户有权知道，
    // 否则图出来和输入框里那句话不一样，会以为是模型跑偏。
    var waitText = (optResp && finalPrompt !== prompt) ? "正在按优化后的描述生成图片…" : "正在生成图片…";
    return { type: "net", waiting: waitText, requests: [greq] };
  }

  // ─── 普通功能（对话/词典/回复/润色）：featureDef 取提示词与文本 ───
  var feat = featureDef(feature, settings, query, clipboard);
  if (!feat) return err("未知功能：" + feature);
  // 关键词前缀改写了标签（搜索 / 问 AI），结果页的页签和标题跟着变——
  // 否则用户打了 ss，结果页却写「对话结果」，看不出这条是搜来的还是模型自己答的
  if (kwTag) feat.tag = kwTag;

  // 输入为空（词典/润色/对话没输入框内容，回复没剪贴板内容）
  if (!feat.text) {
    return err(feature === "reply"
      ? "剪贴板没有 10 分钟内复制的文本。先复制一条消息再试。"
      : "输入框为空。先输入内容再打开本功能。");
  }

  // ─── 链接直抓：输入里带了链接，就不搜了 ───
  // 用户贴链接时想知道的是「这一篇讲了什么」。拿整串文字去搜，命中的往往是
  // 同题材的别的页面，正文一多反而把真正那一篇挤掉；链接本身就是最精确的定位。
  // 所以有链接就跳过「改写 + 搜索」两轮，直接把链接交给 /v1/extract。
  //
  // 仍然挂三个前提：① 联网搜索开着（关掉就是「完全不联网」，不能偷偷发请求）；
  // ② 「抽取网页正文」开着——这是直抓的手段本身，关掉它这条捷径就不成立，
  //    免得用户关了抽取却发现还在发 extract 请求；
  // ③ 不是润色。润色是对「这段文字」改写，把它换成「这个链接的正文」是另一种活，
  //    用户贴链接要润色时，他要的仍是对那串文字本身下手。
  var directUrl = "";
  if (settings.useSearch === "true" && extractOn(settings) && feature !== "polish") {
    var cand = firstUrlIn(feat.text);
    // 端点视图：池里第一家带地址的 AnySearch/自定义优先（兼容 extract），否则用全局设置
    if (cand && extractEndpoint(extractCfgOf(settings))) directUrl = cand;
  }
  // ─── 按 netResponses 里的响应 id 判断当前阶段（跨轮状态见文件头注释）───
  // AI 响应现在带槽号（id="ai@N"），因为托底重试会让同一轮链出现多个 AI 响应。
  // 取**最后一条**：既有响应里最后回来的那条就是「最终采用」的答案。
  var aiResp = null, aiRespIdx = -1, searchResp = null, refineResp = null;
  // responses 在本函数开头已由 ctx.netResponses 取好（见前面的 var responses = …），
  // 这里不要再重新声明——曾误写成 responsesArg 导致 ReferenceError，第一轮渲染就崩。
  var attempts = aiAttempts(responses);
  if (attempts.length) {
    var lastAttempt = attempts[attempts.length - 1];
    aiResp = lastAttempt.resp;
    aiRespIdx = lastAttempt.index;
  }
  // 搜索响应：池模式的 id 是 search@N，最后一条就是最终采用的那家
  for (var r = 0; r < responses.length; r++) {
    if (responses[r].id === "search" || /^search@\d+$/.test(responses[r].id || "")) searchResp = responses[r];
    if (responses[r].id === "refine") refineResp = responses[r];
  }
  // 池模式已用掉的池序号（从已发响应的 id 收集）
  var searchUsedIdx = [];
  for (var u = 0; u < responses.length; u++) {
    var um = /^search@(\d+)$/.exec(responses[u].id || "");
    if (um) searchUsedIdx.push(parseInt(um[1], 10));
  }

  // 阶段 4：AI 响应已回喂 → 判断「要不要切托底」，否则渲染结果
  if (aiResp) {
    // 主配置失败 + 属于可换家的问题 + 用户指定了托底 → 切托底重试一次
    var fb = fallbackProfile(settings);
    var triedFallback = false;
    for (var a = 0; a < attempts.length; a++) {
      if (fb && attempts[a].index === fb.index) triedFallback = true;
    }
    if (fb && !triedFallback && shouldFailover(aiResp)) {
      var fbReq = taggedAiRequest(fb.cfg, fb.index, feat.system, feat.text, searchContext);
      if (fbReq) return { type: "net", waiting: "主配置失败，正在换用托底配置…", requests: [fbReq] };
    }
    return resultScreen(feat, aiResp, searchResp, query, settings, refineResp,
      aiRespIdx, attempts, responses, directUrl);
  }
  var useSearch = settings.useSearch === "true";
  var useRefine = useSearch && settings.refineQuery === "true";

  var skipSearch = !!directUrl;
  var searchContext = "";
  var searchInfo = null;

  // ─── 阶段 0：链接直抓 ───
  // 抽过就不重发（与阶段 3.5 同一个理由：端点部署不对会一直重试到耗完轮次）。
  if (skipSearch) {
    var directDone = false;
    for (var di = 0; di < responses.length; di++) {
      if (/^extract\d+$/.test(responses[di].id || "")) { directDone = true; break; }
    }
    if (!directDone) {
      var dReqs = buildExtractRequests(settings, "", [directUrl]);
      if (dReqs.length) return { type: "net", waiting: "正在读取链接正文…", requests: dReqs };
      skipSearch = false; // 端点推不出来（地址异常）：退回搜索链路
    }
    if (skipSearch) {
      var dText = parseExtracted(responses);
      if (dText) {
        searchContext = "以下是用户指定链接的完整正文：\n" + dText;
        searchInfo = { count: 1, text: dText };
      } else {
        searchContext = "（无法读取该链接的正文，请基于你自己的知识回答，并说明这一点）";
        searchInfo = { count: 0, text: "" };
      }
    }
  }

  // ─── 阶段 1～3：改写 / 搜索 / 抽正文（只有非直抓时才走）───
  // 阶段 1：AI 改写搜索词（未做则先做）——把口语问句变成检索式
  // 放在搜索之前，且必须有可用端点；构造失败则直接跳过，不阻塞搜索
  //
  // 【为什么短输入不改写】改写要多花一整个 AI 往返。实测推理型模型
  // （intern-latest / intern-s2）单次调用稳定 15~20 秒，且无法用
  // reasoning_effort / thinking.budget 降低（实测 low 反而 27.9s）。
  // 用户输入已经是「杭州明天限行吗」这种短问句时，直接搜命中率并不差，
  // 不值得为了改写多等 17 秒——短句跳过改写，省掉一整轮。
  // 长句/口语叙述（「我明天想开车去杭州西湖那边玩，不知道限不限号」）才值得改写。
  var needRefine = !skipSearch && useRefine && !refineResp && shouldRefine(feat.text);
  if (needRefine) {
    var rr = buildRefineRequest(settings, feat.text);
    if (rr) return { type: "net", waiting: "正在优化搜索词…", requests: [rr] };
    // 无端点（自定义/ollama 未填地址）→ 静默跳过改写，走原搜索流程
  }

  // 改写后的检索词（改写失败/未开启/被思维链污染则一律回退原文，
// 见 refinedQuery 内部的首行特征判断——语义是「跳过优化」，链路照常走）
  var searchTerm = useRefine ? refinedQuery(settings, refineResp, feat.text) : feat.text;
  var pool = parseSearchPool(settings);
  var poolHasOrder = pool.length && settings.searchStrategy === "order";
  // 阶段 2：搜索未做（useSearch 开且 searchResp 尚无）→ 发搜索请求
  if (!skipSearch && useSearch && !searchResp) {
    var sr = buildSearchRequestEx(settings, searchTerm, searchUsedIdx);
    if (sr) {
      // 池模式：顺延重试时告诉用户这一发用的是第几家，别让人以为卡住了
      var wait = poolHasOrder && searchUsedIdx.length
        ? "搜索失败，正在换下一家（第 " + (searchUsedIdx.length + 1) + " 家）…"
        : "正在联网搜索…";
      return { type: "net", waiting: wait, requests: [sr] };
    }
    // 搜索构造失败（provider=none/SearXNG 未填地址/池全试完）：静默降级为直问 AI
  }
  // ─── 阶段 2.5：池顺延——search 响应已回但**值得换家**，且池里还有没用过的家 ───
  // 只在 order 策略重试。random 的语义是分摊额度（每家平摊请求量），
  // 失败就失败、降级直答，重试另一家会变相把所有流量集中到存活的那家，
  // 分摊就名存实亡。顺延最多用遍池里每家一家一发。
  //
  // 【判据收紧了】原来是 `searchResp.status !== 200`，即任何失败都换家。
  // 现在只换「对端临时性故障」（408/429/5xx/网络层/并发上限这类），
  // 401 密钥错、402 余额尽、404 地址错一律终止并把真实原因报给用户——
  // 那些是配置问题，换家只会把原因藏起来。详见 recoverableFailureOf。
  if (!skipSearch && useSearch && searchResp && poolHasOrder &&
      searchUsedIdx.length < pool.length) {
    // 只算一次：同一个响应反复判两次没有意义，也会让两处文案不一致的风险变高
    var failWhy = recoverableFailureOf(searchCtxCfg(settings, searchResp), searchResp);
    if (failWhy) {
      var retry = buildPooledSearchRequest(settings, searchTerm, searchUsedIdx);
      if (retry) {
        return { type: "net", waiting: "搜索失败（" + failWhy + "），正在换下一家（第 " + (searchUsedIdx.length + 1) + " 家）…", requests: [retry] };
      }
    }
  }

  // 阶段 3：搜索响应已回喂（或无需搜索）→ 发正文抽取 / 正文已回喂 → 发 AI 请求
  if (searchResp && searchResp.status === 200) {
    // 池模式：响应 id 是 search@N，解析器认的是 searchProvider 的字段结构——
    // 先还原成「该家」的配置视图再解，否则按 settings 里单选的那家去解别人家的响应，必然解析不出条目。
    var srCfg = searchCtxCfg(settings, searchResp);
    searchInfo = parseSearchResults(srCfg, searchResp.body || "");
    searchContext = searchInfo.text;
    // 开了引用开关：给每条结果加 [n] 编号，模型才能按编号标注来源。
    // 编号顺序与结果页「来源」页的清单顺序一致（都来自同一份响应体）。
    if (citationsOn(settings) && searchContext) {
      var numbered = numberSearchContext(srCfg, searchResp.body || "");
      if (numbered.count) searchContext = numbered.text;
    }
    // ─── 阶段 3.5：抽正文 ───
    // 只在「有搜索结果 + 开了抽取 + 还没抽过」时发。抽过（哪怕全部失败）就不再重发，
    // 否则一旦 extract 端点部署不对，就会每轮重试直到耗完 NET_ROUNDS_MAX。
    var extractedDone = false;
    for (var ri = 0; ri < responses.length; ri++) {
      if (/^extract\d+$/.test(responses[ri].id || "")) { extractedDone = true; break; }
    }
    if (!extractedDone && extractOn(settings) && searchInfo.count > 0) {
      var exReqs = buildExtractRequests(srCfg, searchResp.body || "");
      if (exReqs.length) return { type: "net", waiting: "正在读取网页正文…", requests: exReqs };
      // 没有可抽的 URL（全是图片/压缩包）→ 直接往下走，不多耗一轮
    }

    // 正文已抽到就并到检索片段后面。正文比摘要详细，放后面是为了让模型
    // 先看到「有哪几条」，再读详情——顺序反了会先被长文淹没、忽略条目清单。
    var exText = parseExtracted(responses);
    if (exText) {
      searchContext = (searchContext ? searchContext + "\n\n" : "") +
        "以下是其中几条的完整正文，用于核对细节：\n" + exText;
    }

    // 搜索内容不可用时**必须告诉模型**，否则它会假装有参考信息在那编，
    // 或者对「以下是网络搜索到的参考信息：（空）」感到困惑而瞎猜。
    if (!searchContext) {
      searchContext = "（没有取到可用的搜索结果，请基于你自己的知识回答，并说明这一点）";
    }
  } else if (searchResp) {
    searchContext = "（搜索请求失败，请基于你自己的知识回答，并说明这一点）";
  }

  // 首次请求：发给「激活的那个配置槽」，id 带槽号，便于托底逻辑判断进度
  var activeIdx = parseInt(parseProfiles(settings).active, 10);
  if (!isFinite(activeIdx) || activeIdx < 0) activeIdx = 0;
  var aiReq = taggedAiRequest(settings, activeIdx, feat.system, feat.text, searchContext,
    directUrl ? "以下是用户指定链接的页面正文：" : "");
  if (!aiReq) {
    var prov = settings.aiProvider || "deepseek";
    if (prov === "custom") {
      return err("选了「自定义」但没填接口地址。\n请在插件设置里填完整端点，例如：\nhttps://chat.intern-ai.org.cn/api/v1/chat/completions\n（只填到 /api/v1 也可以，会自动补上 /chat/completions）");
    }
    if (prov === "ollama") {
      return err("选了 Ollama 但没填地址。\n请填电脑的局域网 IP，例如：\nhttp://192.168.1.10:11434/v1/chat/completions");
    }
    return err("AI 接口地址为空，无法发起请求。\n请到插件设置检查「AI 接口地址」。");
  }
  return { type: "net", waiting: "AI 正在回答…", requests: [aiReq] };
}

// ===== 【新增】托底模型：失败时切到用户**指定**的那一个配置 =====
/**
 * 【为什么不自动往后降】
 * 「A 失败就用 B、B 失败就用 C」听着智能，其实是替用户花钱、替用户决定：
 *   - 用户可能只想用 A，B 只是留给「某类任务」用的，被静默拿去答题就是意外计费；
 *   - 多家轮询会让账单分散，用户事后根本算不清钱花在哪；
 *   - 真正的故障（400 请求体错）换家也一样错，自动降级只会把问题藏起来。
 * 所以改为：**由用户在设置里指定一个托底配置**（fallbackSlot），
 * 只有主配置失败且确实属于「换家可能有用」的类型时，才切到那一个重试一次。
 * 没指定（0）就完全不降级，失败如实报错。
 *
 * 【哪些状态值得切托底】
 *   ✅ 0（网络层失败/超时）、401/403（密钥）、402（余额）、429（限流）、5xx（服务端）
 *   ❌ 400（请求体/参数错——换谁也错，是插件的问题，不该掩盖）
 *   ❌ 404（路径错——换家同样掩盖配置错误）
 */
function shouldFailover(resp) {
  if (!resp) return false;
  var st = resp.status;
  if (st === 200) return false;
  if (st === 0) return true;
  if (st === 401 || st === 403) return true;
  if (st === 402) return true;
  if (st === 429) return true;
  if (st >= 500) return true;
  return false;
}
/**
 * 托底配置（用户指定）。返回 {cfg, index} 或 null。
 * fallbackSlot 是 1-based 的用户序号（1=第一个配置），0/空=不启用。
 */
function fallbackProfile(cfg) {
  var want = parseInt(cfg.fallbackSlot, 10);
  if (!isFinite(want) || want <= 0) return null;   // 未指定：不降级
  var idx = want - 1;
  var active = parseInt(parseProfiles(cfg).active, 10);
  if (isFinite(active) && idx === active) return null;  // 托底不能是当前这家
  var c = profileCfgAt(cfg, idx);
  if (!c) return null;                            // 序号越界
  if (!aiEndpoint(c)) return null;                // 没地址
  var key = (c.aiKey || "").trim();
  var prov = c.aiProvider || "deepseek";
  if (!key && prov !== "ollama") return null;     // 没密钥：必然 401
  return { cfg: c, index: idx };
}
/** 从已回填的 responses 里取出「本轮 AI 请求分别发给了哪几家、结果如何」 */
function aiAttempts(responses) {
  var list = [];
  for (var i = 0; i < responses.length; i++) {
    var r = responses[i];
    var id = r.id || "";
    var m = /^ai@(\d+)$/.exec(id);
    if (m) {
      list.push({ index: parseInt(m[1], 10), resp: r });
    } else if (id === "ai") {
      // 兼容旧版本插件包发出的请求（无槽号）
      list.push({ index: -1, resp: r });
    }
  }
  return list;
}
/** 取第 idx 个槽的扁平配置（含回落），越界返回 null */
function profileCfgAt(cfg, idx) {
  var pf = parseProfiles(cfg);
  if (!pf.slots.length) {
    // 没有配置槽：槽 0 = 旧扁平配置本身，槽 1+ 不存在
    return idx === 0 ? cfg : null;
  }
  if (idx < 0 || idx >= pf.slots.length) return null;
  var s = pf.slots[idx];
  var merged = {};
  for (var k in cfg) merged[k] = cfg[k];
  if (s.provider) merged.aiProvider = s.provider;
  if (s.url) merged.aiUrl = s.url;
  if (s.key) merged.aiKey = s.key;
  if (s.model) merged.aiModel = s.model;
  merged.__profileName = s.name;
  merged.__profileIndex = String(idx);
  return merged;
}
/** 配置槽总数（无槽时视为 1：旧扁平配置就是唯一一家） */
function profileCount(cfg) {
  var n = parseProfiles(cfg).slots.length;
  return n > 0 ? n : 1;
}
/** 把一次 AI 请求包成「带槽号 id」，便于从 responses 反推这次是哪家答的 */
function taggedAiRequest(cfg, idx, systemPrompt, userText, searchContext, ctxLabel) {
  var req = buildAiRequest(cfg, systemPrompt, userText, searchContext, ctxLabel);
  if (!req) return null;
  req.id = "ai@" + idx;
  return req;
}
/** 槽的展示名（首屏/结果页用）：优先用户起的名字 */
function profileLabel(cfg, idx) {
  var pf = parseProfiles(cfg);
  var s = pf.slots[idx];
  if (s) return s.name;
  return "默认配置";
}

// ===== 面板内写设置（首屏开关 / 换提供商 / 换模型）=====
/**
 * 宿主通用「面板写设置」通道：commit = SETTINGS_PREFIX + {"set":[{key,value},...]}。
 *
 * 宿主 PluginPanelWindow 收到该前缀后：
 *   1. 校验 key 必须是本插件 manifest 声明过的设置项（防插件越权写别的键）；
 *   2. 调 PluginHost.setSetting 落盘；
 *   3. 以「无动作」重渲染首屏 —— 下一次 renderPanel 的 ctx.settings 已是新值。
 * 因此面板里的切换是**真持久化**，不是会话内临时覆盖：关掉面板重开还是新值，
 * 与「插件设置」页是同一份存储，两处互相同步。
 */
function setSettingCommit(pairs) {
  return SETTINGS_PREFIX + JSON.stringify({ set: pairs });
}

/** 单项写设置的快捷包装 */
function setOneCommit(key, value) {
  return setSettingCommit([{ key: key, value: value }]);
}

// ===== 模型列表：GET /models（OpenAI 兼容）=====
/**
 * 多数 OpenAI 兼容服务提供 GET /models 列出可用模型。
 * 把 chat/completions 端点换成 /models 即可——不用各商硬编码。
 */
function buildModelsRequest(cfg) {
  var url = aiEndpoint(cfg);
  if (!url) return null;
  var base = url.replace(/\/chat\/completions$/i, "");
  return {
    id: "models",
    method: "GET",
    url: base + "/models",
    headers: buildAuthHeaders(cfg)
  };
}

/** 从 /models 响应里解析模型名列表（兼容 {data:[{id}]} / {models:[...]} / 裸数组） */
function parseModelList(body) {
  try {
    var d = JSON.parse(body);
    var arr = d.data || d.models || (Array.isArray(d) ? d : []);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      var name = typeof it === "string" ? it : (it.id || it.name || it.model || "");
      if (name && out.indexOf(name) < 0) out.push(name);
    }
    return out;
  } catch (e) {
    return [];
  }
}

// ===== 首屏：三个功能入口（含润色风格提示）=====
function entryScreen(query, clipboard, settings, ctx) {
  // 首屏职责：**正在打字时要做的事**。可分两类，加起来不超过七八格：
  //  A. 四个功能入口（正事）
  //  B. 三个高频切换（边用边调的）：联网开关 / 换模型 / 润色文风
  // 其余（token、改写开关、提示词、托底、密钥）属于改一次就不动的配置，
  // 全部收在 App 的「插件列表 → AI 助手 → 插件设置」里。
  //
  // 【判断标准只有一条】这次打字过程中会不会再改一次？
  //   会（联网/模型/文风）→ 必须留在首屏，进设置页就来不及了；
  //   不会（密钥/提示词/token 上限）→ 设置页。
  var hasAiKey = !!(settings.aiKey || "").trim() || settings.aiProvider === "ollama";
  var style = settings.polishStyle || "通用";
  var styleLabel = style === "custom" ? "自定义" : style;
  var useSearch = settings.useSearch === "true";
  var spKey = settings.searchProvider || "";
  // 池模式：显示「池 N 家」优先于单选提供商——真正决定这次搜谁的是池
  var poolSize = parseSearchPool(settings).length;
  var spLabel = poolSize
    ? "池 " + poolSize + " 家·" + (settings.searchStrategy === "order" ? "按顺序" : "随机分摊")
    : (SEARCH_LABEL[spKey] || spKey);
  // 这家必须填密钥却空着：首屏直接标出来。
  // 不标的话，用户切到 Tavily/Exa 后点搜索只会拿到 401，还得自己猜是哪里没配。
  var spMissKey = !poolSize && SEARCH_NEEDS_KEY[spKey] && !(settings.searchKey || "").trim();
  var model = resolveModel(settings);
  var provKey = settings.aiProvider || "deepseek";
  var provLabel = PROVIDER_LABEL[provKey] || provKey;
  var cells = [];

  // ── 关键词前缀（ss / ai）──
  //
  // 首屏不再放说明行，也不再提示「缺空格」。理由：那行提示天天占一格，用户看两天
  // 就自动滤掉，真需要时反而读不到；「忘了空格」只在头几次打字时出现，为它常驻
  // 一行不划算。用法写在插件设置「⑧ 关键词前缀」里，两个开关各自带 hint。
  //
  // 唯一要守住的前提在 parseKeyword：开关关掉的前缀必须完全当普通文字返回，
  // 不能吃掉内容，也不能留下「ss 报告」少两个字的错觉。

  // ── A. 功能入口 ──
  cells.push({
    text: query ? "💬 对话：问「" + preview(query, 14) + "」" : "💬 对话（输入框为空）",
    commit: AI_PREFIX + JSON.stringify({ feature: "chat" })
  });
  cells.push({
    text: query ? "📖 词典：查「" + preview(query, 14) + "」" : "📖 词典（输入框为空）",
    commit: AI_PREFIX + JSON.stringify({ feature: "dict" })
  });
  cells.push({
    text: clipboard ? "💬 回复：分析剪贴板「" + preview(clipboard, 14) + "」"
                    : "💬 回复（剪贴板无 10 分钟内内容）",
    commit: AI_PREFIX + JSON.stringify({ feature: "reply" })
  });
  cells.push({
    text: query ? "✨ 润色【" + styleLabel + "】输入框全文"
                : "✨ 润色【" + styleLabel + "】（输入框为空）",
    commit: AI_PREFIX + JSON.stringify({ feature: "polish" })
  });

  // ── 实验性图片功能（识图读剪贴板图片，生图读输入框文本）──
  var imgCount = 0;
  try {
    imgCount = (ctx && ctx.clipboardImages) ? ctx.clipboardImages.length : 0;
  } catch (e) { imgCount = 0; }
  // 实际会发出去的张数受「识图张数」设置限制：有 2 张但只许发 1 张时，
  // 格子文案要如实写「将发 1 张」——否则用户会以为两张都发给了模型。
  var imgSend = Math.min(imgCount, visionMaxImages(settings));
  cells.push({
    text: imgCount
      ? "👁️ 识图：剪贴板有 " + imgCount + " 张图" +
        (imgSend < imgCount ? "（将发最新 " + imgSend + " 张）" : "") + " → AI 描述"
      : "👁️ 识图（剪贴板无图片，点此查看导入方法）",
    commit: AI_PREFIX + JSON.stringify({ feature: "vision" })
  });
  cells.push({
    text: query ? "🎨 生图：画「" + preview(query, 14) + "」"
                : "🎨 生图（输入框为空，先输入要画的内容）",
    commit: AI_PREFIX + JSON.stringify({ feature: "imagegen" })
  });
  // 图片导入入口：拉起系统选择器，选中的图进剪贴板库（三条入口之一）
  cells.push({
    text: "📥 导入图片：从相册 / 文件管理器选（存入剪贴板库）",
    commit: "\uE007IMPORT\uE007"
  });

  // ── B. 高频切换（一行一项，点即生效）──
  // 联网：问时事要开、查词语要关，是整个面板改得最勤的一项。
  cells.push({
    text: (useSearch ? "🌐 联网：开" : "🌐 联网：关") +
      (spKey && spKey !== "none" ? "（" + spLabel + "）" : "") +
      (spMissKey ? " ⚠️缺密钥" : "") +
      "　点此" + (useSearch ? "关" : "开"),
    commit: setOneCommit("useSearch", useSearch ? "false" : "true")
  });
  // 换模型：主力/备胎来回切（有配置槽走槽列表，没有就直接选提供商）
  var pf = parseProfiles(settings);
  var activeIdx = parseInt(pf.active, 10)
  if (!isFinite(activeIdx)) activeIdx = 0
  var slotName = (pf.slots.length && pf.slots[activeIdx]) ? pf.slots[activeIdx].name : "";
  cells.push({
    text: "🧠 " + (slotName ? slotName + " · " : "") + provLabel +
      (model ? " · " + model : "（模型名未填）") + "　点此换",
    commit: AI_PREFIX + JSON.stringify({ act: pf.slots.length ? "profiles" : "pickProvider" })
  });
  // 润色文风：同一句话发给领导还是发朋友，风格得当场改
  cells.push({
    text: "✏️ 润色风格：" + styleLabel + "　点此换",
    commit: AI_PREFIX + JSON.stringify({ act: "pickStyle" })
  });

  // ── 只在会阻断使用时才提醒（一切正常时不多占一行）──
  if (!hasAiKey) {
    cells.push({ text: "⚠️ 未填 AI 密钥 → 插件设置里填「AI 密钥」", commit: "" });
  }
  var epSource = aiEndpointSource(settings);
  if (epSource === "missing") {
    cells.push({
      text: settings.aiProvider === "ollama"
        ? "⚠️ Ollama 未填地址 → 填电脑局域网 IP（如 192.168.1.10:11434）"
        : "⚠️ 自定义提供商未填接口地址 → 插件设置里填完整端点",
      commit: ""
    });
  }
  var mismatch = modelMismatch(settings);
  if (mismatch) cells.push({ text: "⚠️ " + mismatch, commit: "" });

  // ── 历史记录入口（读 ctx.store，显示留存条数）──
  var histN = 0;
  try { histN = (ctx && ctx.store) ? ctx.store.length : 0; } catch (e) { histN = 0; }
  cells.push({
    text: "📚 历史记录" + (histN ? "（" + histN + " 条）" : "（空）") + "　点此查看",
    commit: AI_PREFIX + JSON.stringify({ act: "history" })
  });

  // ── 低频配置的唯一入口 ──
  cells.push({
    text: "⚙ 全部设置（密钥 / token / 搜索 / 引用 / 提示词 / 托底）",
    commit: AI_PREFIX + JSON.stringify({ act: "allSettings" })
  });
  cells.push({ text: "v" + PLUGIN_VERSION + " · 首屏只放常改项，其余在设置页", commit: "" });
  return { type: "grid", cols: 1, cells: cells };
}

// ===== 【新增】历史记录页：列出留存的问题/回答 =====
/**
 * 历史记录来自宿主 STORE 通道落盘的 store.json（ctx.store 数组，旧→新）。
 * 每条含 t（时间戳）/feature（功能）/model（模型）/q（问题）/a（回答）/usage（用量摘要）。
 * 列表倒序（最新在前），点按一条展开详情；「清空」走 STORE 通道 op=clear。
 */
function historyScreen(settings, ctx) {
  var hist = [];
  try { hist = (ctx && ctx.store) ? ctx.store : []; } catch (e) { hist = []; }
  var cells = [];
  if (!hist.length) {
    cells.push({ text: "📚 历史记录为空", commit: "" });
    cells.push({
      text: "每次拿到 AI 回答会自动存一条（问题/回答/模型/时间）。",
      commit: ""
    });
    cells.push({ text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
    return { type: "grid", cols: 1, cells: cells };
  }
  cells.push({
    text: "📚 共 " + hist.length + " 条（倒序，最新在前）　点条目看详情",
    commit: ""
  });
  // 倒序：最新在前
  for (var i = hist.length - 1; i >= 0; i--) {
    var h = hist[i];
    var ts = "";
    try {
      var d = new Date(h.t);
      ts = (d.getMonth() + 1) + "-" + d.getDate() + " " +
        ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    } catch (e) { }
    var q = String(h.q || "").substring(0, 24);
    var a = String(h.a || "").substring(0, 40);
    cells.push({
      text: "▸ " + ts + " " + (h.feature || "") + (h.model ? " · " + h.model : "") +
        "\n　问：" + q + (String(h.q || "").length > 24 ? "…" : "") +
        "\n　答：" + a + (String(h.a || "").length > 40 ? "…" : ""),
      commit: AI_PREFIX + JSON.stringify({ act: "histDetail", idx: i })
    });
  }
  cells.push({
    text: "🗑 清空历史记录",
    commit: "\uE008STORE\uE008" + JSON.stringify({ op: "clear" })
  });
  cells.push({ text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
  return { type: "grid", cols: 1, cells: cells };
}

/** 历史详情：展开单条的问题/回答全文 */
function histDetailScreen(settings, ctx, idx) {
  var hist = [];
  try { hist = (ctx && ctx.store) ? ctx.store : []; } catch (e) { hist = []; }
  var h = hist[idx];
  if (!h) {
    return historyScreen(settings, ctx);
  }
  var ts = "";
  try {
    var d = new Date(h.t);
    ts = d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate() + " " +
      ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  } catch (e) { }
  var cells = [];
  cells.push({ text: "📚 " + ts + " · " + (h.feature || "") + " · " + (h.model || ""), commit: "" });
  cells.push({ text: "【问题】" + String(h.q || ""), commit: "" });
  cells.push({ text: "【回答】" + String(h.a || ""), commit: "" });
  if (h.usage) cells.push({ text: "【用量】" + String(h.usage), commit: "" });
  cells.push({ text: "← 返回历史", commit: AI_PREFIX + JSON.stringify({ act: "history" }) });
  return { type: "grid", cols: 1, cells: cells };
}

// ===== 【新增】全部设置一览：把散落的开关集中到一屏，可点按直接改 =====
/**
 * 【为什么需要这一屏】面板里原本只有「模型配置」「托底」「回答增强」三处入口，
 * 而真正决定行为的十来个开关（最大 token、改写开关、提示词、自定义润色…）只能在
 * 「插件列表 → AI 助手 → 插件设置」那个系统设置页里翻。用户想看「现在到底怎么配的」
 * 得来回跳两个地方，还容易漏。
 *
 * 这一屏按「模型 / 搜索 / 回答 / 提示词」四组列出当前值和可点操作，
 * 每项点按即切换（布尔）或进入子屏（枚举/文本），全部走 SETTINGS 通道真落盘。
 * 文本类项做不了面板输入（宿主面板只有「点一下提交」，没有输入框），
 * 所以只显示当前值 + 指路到设置页，不伪造一个改不了的编辑流程。
 */
function allSettingsScreen(settings, query, clipboard) {
  // 这一屏要**对齐 manifest 的 settings 声明**：manifest 里声明的每一项在这里都能看到、
  // 能在面板里改的就在面板里改，改不了的明确写出「去哪改」。
  // 与首屏的分工：首屏只放这次打字会再动的三项（联网/模型/文风），
  // 其余配置全部在这里，顺序与 manifest 的 group 一一对应。
  var cells = [];
  var prov = settings.aiProvider || "deepseek";
  var spKey = settings.searchProvider || "";
  var useSearch = settings.useSearch === "true";
  var refineOn = settings.refineQuery === "true";
  var mdKeep = mdOn(settings);
  var citeOn = citationsOn(settings);
  var tokOn = tokensOn(settings);
  var mt = resolveMaxTokens(settings);
  var style = settings.polishStyle || "通用";
  var pf = parseProfiles(settings);
  var activeIdx = parseInt(pf.active, 10);
  if (!isFinite(activeIdx)) activeIdx = 0;
  var fbWant = parseInt(settings.fallbackSlot, 10);
  if (!isFinite(fbWant)) fbWant = 0;
  var slotName = (pf.slots.length && pf.slots[activeIdx]) ? pf.slots[activeIdx].name : "";

  // ── ① 模型与密钥（对齐 manifest group「① 模型与密钥」5 项）──
  cells.push({ text: "① 模型与密钥", commit: "" });
  cells.push({
    text: "提供商：" + (PROVIDER_LABEL[prov] || prov) + "　点此更换",
    commit: AI_PREFIX + JSON.stringify({ act: "pickProvider" })
  });
  cells.push({
    text: "模型名：" + (resolveModel(settings) || "（未填）") + "　点此拉列表选",
    commit: AI_PREFIX + JSON.stringify({ act: "listModels" })
  });
  cells.push({
    text: "接口地址：" + (aiEndpoint(settings) || "（未配 → 无法请求）")
  });
  cells.push({
    text: "密钥：" + (settings.aiKey ? "已填（…" + String(settings.aiKey).slice(-4) + "）" : "未填")
  });
  cells.push({
    text: "最大回复 token：" + mt + "　点此切（2000→3000→4000）",
    commit: setOneCommit("aiMaxTokens", String(mt >= 4000 ? 2000 : (mt >= 3000 ? 4000 : 3000)))
  });
  cells.push({
    text: "　推理型模型思维链很吃配额；低于 2000 常常「只有思考、没有正文」。",
  });

  // ── ② 多配置与托底（manifest 2 项）──
  cells.push({ text: "② 多配置与托底", commit: "" });
  cells.push({
    text: "配置槽：" + (pf.slots.length ? pf.slots.length + " 套 · 当前「" + slotName + "」" : "未启用（用上面这套）") + "　点此管理",
    commit: AI_PREFIX + JSON.stringify({ act: "profiles" })
  });
  cells.push({
    text: "托底：" + (fbWant > 0 && pf.slots[fbWant - 1]
      ? "「" + pf.slots[fbWant - 1].name + "」（主配置失败时切它）"
      : "未启用（失败直接报错）") + "　点此指定",
    commit: AI_PREFIX + JSON.stringify({ act: "pickFallback" })
  });
  cells.push({
    text: "　托底只切你指定的那一个，绝不自动往后顺延——避免替你花钱。",
  });

  // ── ③ 联网搜索（manifest 5 项）──
  cells.push({ text: "③ 联网搜索", commit: "" });
  cells.push({
    text: (useSearch ? "✓ " : "　") + "联网搜索：" + (useSearch ? "开" : "关"),
    commit: setOneCommit("useSearch", useSearch ? "false" : "true")
  });
  cells.push({
    text: "搜索提供商：" + (SEARCH_LABEL[spKey] || "未选") + "　点此更换",
    commit: AI_PREFIX + JSON.stringify({ act: "pickSearch" })
  });
  cells.push({
    text: "搜索池：" + (parseSearchPool(settings).length
      ? parseSearchPool(settings).length + " 家 · " + (settings.searchStrategy === "order" ? "按顺序（失败换下一家）" : "随机分摊（负载均衡）")
      : "未配（在插件设置「③ 联网搜索」里填）"),
    commit: ""
  });
  cells.push({
    text: "搜索密钥：" + (settings.searchKey ? "已填" : "未填（AnySearch/SearXNG 可留空）")
  });
  cells.push({
    text: "搜索地址：" + (settings.searchUrl || (spKey === "anysearch" ? "默认 api.anysearch.com" : "（未填）"))
  });
  cells.push({
    text: (refineOn ? "✓ " : "　") + "AI 优化搜索词：" + (refineOn ? "开" : "关"),
    commit: setOneCommit("refineQuery", refineOn ? "false" : "true")
  });
  cells.push({
    text: "　开：长句先改写成检索式（多一轮，慢十几秒）；短句自动跳过。",
  });

  // ── ④ 回答增强（manifest 3 项）──
  cells.push({ text: "④ 回答增强", commit: "" });
  cells.push({
    text: (mdKeep ? "✓ " : "　") + "保留 Markdown：" + (mdKeep ? "开" : "关（纯文本）"),
    commit: setOneCommit("mdSyntax", mdKeep ? "false" : "true")
  });
  cells.push({
    text: "　关 ＝ 自动剥掉 **加粗**、标题、列表符号，适合直接粘进聊天框。",
  });
  cells.push({
    text: (citeOn ? "✓ " : "　") + "联网引用编号：" + (citeOn ? "开" : "关"),
    commit: setOneCommit("withCitations", citeOn ? "false" : "true")
  });
  cells.push({
    text: "　开：回答标注 [1][2]，结果页多「来源」页可核对原始链接。",
  });
  cells.push({
    text: (tokOn ? "✓ " : "　") + "token 计数与费用：" + (tokOn ? "开" : "关"),
    commit: setOneCommit("showTokens", tokOn ? "false" : "true")
  });
  cells.push({
    text: "　开：结果页多「用量」页，显示 token 与估算金额。"
  });
  // 单价两项：API 只回 token、不回价格，金额一律本地算，所以要在这里把
  // 「现在到底会不会报价」直接说清楚——填了没填，用户从屏上就能看出来。
  var pinAll = priceOf(settings, "in");
  var poutAll = priceOf(settings, "out");
  cells.push({
    text: "输入单价：" + (pinAll === null ? "未填" : pinAll + " 元/百万") +
      " · 输出单价：" + (poutAll === null ? "未填" : poutAll + " 元/百万")
  });
  cells.push({
    text: pinAll === null && poutAll === null
      ? "　两项都未填 → 用量页只报 token，不报金额（不编价格）。"
      : "　用量页金额 = 单价 × token 的估算值（接口不返回价格）。"
  });
  cells.push({
    text: "　↳ 单价是文本项，到插件设置「④ 回答增强」里改。"
  });

  // ── ⑤ 润色与提示词（manifest 5 项）──
  cells.push({ text: "⑤ 润色与提示词", commit: "" });
  cells.push({
    text: "润色风格：" + (style === "custom" ? "自定义" : style) + "　点此换",
    commit: AI_PREFIX + JSON.stringify({ act: "pickStyle" })
  });
  cells.push({
    text: "自定义润色提示词：" + (settings.polishCustomPrompt ? "已填（" + String(settings.polishCustomPrompt).length + " 字）" : "未填")
  });
  cells.push({
    text: "对话提示词：" + (settings.chatPrompt ? "自定义（" + String(settings.chatPrompt).length + " 字）" : "默认")
  });
  cells.push({
    text: "词典提示词：" + (settings.dictPrompt ? "自定义（" + String(settings.dictPrompt).length + " 字）" : "默认")
  });
  cells.push({
    text: "回复提示词：" + (settings.replyPrompt ? "自定义（" + String(settings.replyPrompt).length + " 字）" : "默认")
  });
  // 回答增强提示词与上面三个提示词同组（manifest「⑤ 润色与提示词」），
  // 但语义不同：那三个是**各功能专属**，这项是**所有功能共用**的输出基调。
  cells.push({
    text: "回答增强提示词：" + (enhancePromptOf(settings)
      ? "已填（" + enhancePromptOf(settings).length + " 字）"
      : "未填（只用内置规则）")
  });
  cells.push({
    text: "　↑ 注入所有功能的 system 末尾；「先给结论」「多用例子」这类偏好\n　写这里，不必每次在输入框重复。与 ④ 的三个开关互补。"
  });
  cells.push({
    text: "　地址/密钥/提示词是长文本，面板没有输入框 → 到\n　「插件列表 → AI 助手 → 插件设置」里改。"
  });
  cells.push({
    text: "　↳ 打开连通性测试（真实发一次请求，看实际发往哪）",
    commit: AI_PREFIX + JSON.stringify({ act: "probe" })
  });

  // ── ⑥ 图片（manifest 10 项，实验性）──
  var vMax = visionMaxImages(settings);
  var imgProv = imgProviderKey(settings);
  cells.push({ text: "⑥ 图片（实验性）", commit: "" });
  cells.push({
    text: (settings.clipboardImage === "true" ? "✓ " : "　") + "读剪贴板图片：" +
      (settings.clipboardImage === "true" ? "开" : "关"),
    commit: setOneCommit("clipboardImage", settings.clipboardImage === "true" ? "false" : "true")
  });
  cells.push({
    text: "识图张数：" + vMax + " 张　点此切（1 ↔ 2）",
    commit: setOneCommit("visionMaxImages", vMax >= 2 ? "1" : "2")
  });
  cells.push({
    text: "　2 张 = 可对比/找不同，但按张计费；1 张 = 只发最新那张，省一半。"
  });
  cells.push({
    text: "识图提示词：" + (settings.visionPrompt ? "自定义（" + String(settings.visionPrompt).length + " 字）" : "默认")
  });
  cells.push({
    text: "生图提供商：" + ((IMG_PROVIDER[imgProv] && IMG_PROVIDER[imgProv].label) || imgProv) + "　点此换",
    commit: AI_PREFIX + JSON.stringify({ act: "pickImgProvider" })
  });
  cells.push({
    text: "生图模型：" + resolveImageGenModel(settings) + "　点此选常用",
    commit: AI_PREFIX + JSON.stringify({ act: "listImgModels" })
  });
  cells.push({
    text: "生图端点：" + (imageGenEndpoint(settings) || "（未配 → 无法生图）")
  });
  // 生图参数：每项点进去选，不再让用户手写像素或 JSON
  cells.push({
    text: "生图密钥：" + (settings.imageGenKey ? "单独填了" : "复用 AI 密钥")
  });
  // 生图前优化提示词：短句按钮就是「补一句可见的画面描述」，
  // 关掉它时生图模型只能照字面画「一只猫」，细节全靠运气。
  cells.push({
    text: (imgPromptRefineEnabled(settings) ? "✓ " : "　") +
      "生图前用 AI 优化提示词：" + (imgPromptRefineEnabled(settings) ? "开" : "关"),
    commit: setOneCommit(
      "imageGenOptimizePrompt",
      imgPromptRefineEnabled(settings) ? "off" : "on"
    )
  });
  cells.push({
    text: "　开：一句话先补成画面描述（外观/环境/构图/光线）再画；\n" +
      "　超 80 字的详细提示词不改写；优化失败一律退回原话，不会画不出图。"
  });
  for (var pk in IMG_PARAM_DEFS) {
    cells.push({
      text: imgParamRowText(pk, settings) + "　点此选",
      commit: AI_PREFIX + JSON.stringify({ act: "imgParam", key: pk })
    });
  }
  // 种子与反向提示词是自由文本，面板没有输入框 → 只显示当前值并指路
  cells.push({
    text: "随机种子：" + ((settings.imageGenSeed || "").trim() || "未填（每次都不一样）") +
      "　↳ 到设置页改"
  });
  cells.push({
    text: "反向提示词：" + ((settings.imageGenNegative || "").trim()
      ? "已填（" + String(settings.imageGenNegative).length + " 字）"
      : "未填") + "　↳ 到设置页改"
  });
  // 旧版 JSON 口袋：只在真的填过时才提一句，不占正常用户的屏
  if ((settings.imageGenExtra || "").trim() || (settings.imageGenSizeCustom || "").trim()) {
    cells.push({
      text: "　↳ 检测到旧版「额外参数 / 自定义尺寸」有值，仍会生效；想清掉去设置页清空。",
      commit: ""
    });
  }
  cells.push({
    text: "　↳ 生图地址/密钥/模型名是长文本 → 到插件设置「⑥ 图片」组改。",
    commit: ""
  });

  // ── ⑦ 历史记录（manifest 1 项）──
  var histLimit = settings.historyLimit || "100";
  cells.push({ text: "⑦ 历史记录", commit: "" });
  cells.push({
    text: "留存条数：" + (histLimit === "0" ? "关闭" : histLimit + " 条") + "　点此切",
    commit: setOneCommit("historyLimit", nextHistoryLimit(histLimit))
  });
  cells.push({
    text: "　每次拿到 AI 回答自动存一条（问题/回答/模型/时间），存插件目录，升级不丢。"
  });

  // ── ⑧ 关键词前缀（manifest 2 项）──
  // 放最后：它是「输入框里的快捷写法」，不是日常要调的东西。
  // 关掉不影响任何已有功能——那两个前缀不再被识别，内容照常当普通文字。
  var ssOn = kwOn(settings, KEYWORD_SS);
  var aiOn = kwOn(settings, KEYWORD_AI);
  cells.push({ text: "⑧ 关键词前缀", commit: "" });
  cells.push({
    text: (ssOn ? "✓ " : "　") + "「ss 内容」直接搜索：" + (ssOn ? "开" : "关"),
    commit: setOneCommit("kwSS", ssOn ? "false" : "true")
  });
  cells.push({
    text: (aiOn ? "✓ " : "　") + "「ai 内容」直接问 AI：" + (aiOn ? "开" : "关"),
    commit: setOneCommit("kwAI", aiOn ? "false" : "true")
  });
  cells.push({
    text: "　开：输入框以「前缀 + 一个空格」开头就直接跑，无视联网开关；\n　关：这两个词当普通文字，内容一个字都不少。"
  });
  cells.push({
    text: "　用法不再写在首屏了（常驻提示会被无视），只在插件设置这一组里。"
  });

  cells.push({ text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
  return { type: "grid", cols: 1, cells: cells };
}

/** 历史留存条数轮换：0→20→50→100→200→500→0（面板不能弹选择框，只能用轮换） */
function nextHistoryLimit(cur) {
  var order = ["0", "20", "50", "100", "200", "500"];
  var i = order.indexOf(String(cur || "100"));
  return order[(i < 0 ? 2 : i + 1) % order.length];
}

// ===== 首屏动作屏（act）：换提供商 / 换搜索商 / 拉模型列表 =====
/**
 * 首屏可点项的产出屏。三种动作：
 *   pickProvider  列出 AI 提供商，点按 = 写 aiProvider 并清空 aiModel
 *                 （不清空的话换商会留下上一家的模型名，必然 404/401）
 *   pickSearch    列出搜索提供商，点按 = 写 searchProvider 并打开 useSearch
 *   listModels    发 GET <base>/models，按返回渲染可选模型，点按 = 写 aiModel
 *
 * 所有「选完生效」都走 SETTINGS 通道真落盘，宿主写完会重渲染首屏，
 * 因此这里不需要自己再拼一条「回到首屏」的路径。
 */
function actScreen(action, query, clipboard, settings, responses, ctx) {
  var act = action.act;

  if (act === "pickProvider") {
    var cells = [];
    var cur = settings.aiProvider || "deepseek";
    for (var k in PROVIDER_LABEL) {
      cells.push({
        text: (k === cur ? "✓ " : "　") + PROVIDER_LABEL[k] + "（" + k + "）",
        // 换商必须同时清模型名：否则上一家的模型名会跟着走到新商，直接 404
        commit: setSettingCommit([
          { key: "aiProvider", value: k },
          { key: "aiModel", value: "" }
        ])
      });
    }
    cells.push({ text: "← 返回（当前 " + (PROVIDER_LABEL[cur] || cur) + "）", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
    return { type: "grid", cols: 1, cells: cells };
  }

  if (act === "pickSearch") {
    var scells = [];
    var scur = settings.searchProvider || "";
    for (var sk in SEARCH_LABEL) {
      scells.push({
        text: (sk === scur ? "✓ " : "　") + SEARCH_LABEL[sk] + "（" + sk + "）",
        // 选了具体提供商就顺手打开联网开关——「选了却忘了开」是最高频的困惑
        commit: sk === "none"
          ? setSettingCommit([{ key: "searchProvider", value: sk }])
          : setSettingCommit([
            { key: "searchProvider", value: sk },
            { key: "useSearch", value: "true" }
          ])
      });
    }
    scells.push({
      // 说明行：自定义与搜索池都去插件设置填，面板没有文本输入能力（commit 留空防误点）
      text: "　「自定义」在插件设置填地址；搜索池（多家负载均衡）也在那里配",
      commit: ""
    });
    var ps = parseSearchPool(settings);
    scells.push({ text: "← 返回（当前 " + (ps.length
      ? "池 " + ps.length + " 家·" + (settings.searchStrategy === "order" ? "按顺序" : "随机分摊")
      : (SEARCH_LABEL[scur] || "未选")) + "）", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
    return { type: "grid", cols: 1, cells: scells };
  }
  // ── 生图提供商：与 pickProvider 同构，但写的是 imageGen* 三个键 ──
  if (act === "pickImgProvider") {
    var icells = [];
    var icur = imgProviderKey(settings);
    for (var ik in IMG_PROVIDER) {
      icells.push({
        text: (ik === icur ? "✓ " : "　") + IMG_PROVIDER[ik].label + "（" + ik + "）",
        // 换生图商时清空生图模型名与地址：留着上一家的模型名/bin 地址必然 404。
        // 只动 imageGen* 三个键，绝不动对话配置——两者是不同产品线。
        commit: setSettingCommit([
          { key: "imageGenProvider", value: ik },
          { key: "imageGenModel", value: "" },
          { key: "imageGenUrl", value: "" }
        ])
      });
    }
    icells.push({
      text: "　「复用 AI 配置」= 用对话那套的地址与密钥，只把 /chat/completions",
      commit: ""
    });
    icells.push({
      text: "　换成 /images/generations。选了具体商会用该商默认端点。",
      commit: ""
    });
    icells.push({ text: "← 返回（当前 " + IMG_PROVIDER[icur].label + "）", commit: AI_PREFIX + JSON.stringify({ act: "allSettings" }) });
    return { type: "grid", cols: 1, cells: icells };
  }
  // ── 生图模型：给「该商常用生图模型名」清单，不发网络请求 ──
  // 【为什么不用 /models 拉】OpenAI 兼容的 /models 只列对话模型，
  // cogview / seedream / Kolors 都不在其中——拉回来全是对话模型，
  // 用户点了还是画不了图，比不给清单更糟。
  if (act === "listImgModels") {
    var mcells = [];
    var mcur = (settings.imageGenModel || "").trim();
    var ipk = imgProviderKey(settings);
    var preset = IMG_PRESET_MODELS[ipk] || [];
    mcells.push({
      text: "── " + (IMG_PROVIDER[ipk] ? IMG_PROVIDER[ipk].label : ipk) +
        " 常用生图模型（点按即切换）──",
      commit: ""
    });
    if (!preset.length) {
      mcells.push({
        text: "　该选项没有预置模型名（复用 AI 配置 / 自定义）→ 用 AI 那个模型名，",
        commit: ""
      });
      mcells.push({
        text: "　或到插件设置「⑥ 图片 → 生图模型名」手填。",
        commit: ""
      });
    }
    for (var mi = 0; mi < preset.length; mi++) {
      mcells.push({
        text: (preset[mi] === mcur ? "✓ " : "　") + preset[mi],
        commit: setOneCommit("imageGenModel", preset[mi])
      });
    }
    mcells.push({
      text: "　留空 = 用该商默认生图模型（当前会发：" + resolveImageGenModel(settings) + "）",
      commit: setOneCommit("imageGenModel", "")
    });
    mcells.push({
      text: "← 返回",
      commit: AI_PREFIX + JSON.stringify({ act: "allSettings" })
    });
    return { type: "grid", cols: 1, cells: mcells };
  }

/**
 * 生图参数选择屏：一项参数一屏，把全部可选值列出来打勾。
 *
 * 【为什么不用「点一下轮换下一个」】尺寸有 7 个候选、每个参数还有 3 档，
 * 轮换意味着用户要连点 4~7 次才回到原值，中途没有「我现在选的是哪个」的全局视野。
 * 一屏列出全部候选 + ✓ 标当前值，一次点按就到位。
 *
 * 【为什么不放进系统设置页】这些是「这次想画多大的、要不要水印」这类临时决定，
 * 每换一次都要跳出去再回来。放在面板里，画图前顺手改。
 */
if (act === "imgParam") {
  var pkey = action.key || "";
  var pdef = IMG_PARAM_DEFS[pkey];
  if (!pdef) {
    return err("未知的生图参数：" + pkey);
  }
  var pcur = imgParamValue(pkey, settings);
  var pcells = [];
  pcells.push({ text: "生图" + pdef.label + "（当前：" + pcur + "）", commit: "" });
  for (var pv = 0; pv < pdef.values.length; pv++) {
    var item = pdef.values[pv];
    pcells.push({
      text: (item.v === pcur ? "✓ " : "　") + item.t,
      commit: setOneCommit(pkey, item.v)
    });
  }
  // 尺寸额外给一句「各家支持不一」的提醒：选完报 400 时用户才知道先试回默认
  if (pkey === "imageGenSize") {
    pcells.push({
      text: "　各家支持的尺寸范围不同，被拒就换回 1024×1024 再试。",
      commit: ""
    });
  }
  if (pkey === "imageGenQuality" || pkey === "imageGenStyle" ||
    pkey === "imageGenWatermark" || pkey === "imageGenPromptExtend") {
    pcells.push({
      text: "　该字段不是每家都认：选「不发送」就完全不写进请求体。",
      commit: ""
    });
  }
  pcells.push({
    text: "← 返回生图设置",
    commit: AI_PREFIX + JSON.stringify({ act: "allSettings" })
  });
  return { type: "grid", cols: 1, cells: pcells };
}

if (act === "back") {
  return entryScreen(query, clipboard, settings, ctx);
}
  // 全部设置一览：把散落的开关集中一屏
  if (act === "allSettings") {
    return allSettingsScreen(settings, query, clipboard);
  }
  // 历史记录：列出留存的问题/回答，点按看详情
  if (act === "history") {
    return historyScreen(settings, ctx);
  }
  // 历史详情：展开单条全文
  if (act === "histDetail") {
    return histDetailScreen(settings, ctx, parseInt(action.idx, 10) || 0);
  }
  // 润色风格切换（面板内直接选，不必进系统设置页）
  if (act === "pickStyle") {
    var curStyle = settings.polishStyle || "通用";
    var styleCells = [];
    for (var st in POLISH_STYLES) {
      styleCells.push({
        text: (st === curStyle ? "✓ " : "　") + st,
        commit: setOneCommit("polishStyle", st)
      });
    }
    styleCells.push({
      text: (curStyle === "custom" ? "✓ " : "　") + "自定义（在插件设置里写提示词）",
      commit: setOneCommit("polishStyle", "custom")
    });
    styleCells.push({
      text: "← 返回（当前 " + (curStyle === "custom" ? "自定义" : curStyle) + "）",
      commit: AI_PREFIX + JSON.stringify({ act: "allSettings" })
    });
    return { type: "grid", cols: 1, cells: styleCells };
  }
  // 连通性测试：面板内也能触发（不必跳到系统设置页的菜单）
  if (act === "probe") {
    var pr = null;
    for (var pi = 0; pi < responses.length; pi++) {
      if (responses[pi].id === "panel-probe") pr = responses[pi];
    }
    if (pr) {
      // 用与 testScreen 相同的呈现逻辑，但把响应 id 对齐后再调用
      var fakeAi = { status: pr.status, body: pr.body, error: pr.error, attempts: pr.attempts, retryable: pr.retryable };
      return testScreen(settings, fakeAi, null);
    }
    var preq = buildTestRequest(settings);
    if (!preq) {
      return {
        type: "grid", cols: 1, cells: [
          { text: "❌ 接口地址为空，无法测试。", commit: "" },
          { text: "　「自定义」「Ollama」需先在插件设置里填地址。", commit: "" },
          { text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "allSettings" }) }
        ]
      };
    }
    preq.id = "panel-probe";
    return { type: "net", waiting: "正在测试连接…", requests: [preq] };
  }
  // 配置管理：多套提供商配置的切换/新建/删除
  if (act === "profiles") {
    return profilesScreen(settings, query, clipboard);
  }
  // 托底配置选择：从已有配置里指定一个作为失败兜底
  if (act === "pickFallback") {
    return fallbackPickScreen(settings, query, clipboard);
  }
  // 回答增强三项开关
  if (act === "enhance") {
    return enhanceScreen(settings, query, clipboard);
  }

  if (act === "listModels") {
    // 响应已回喂 → 渲染模型清单
    var mr = null;
    for (var i = 0; i < responses.length; i++) {
      if (responses[i].id === "models") mr = responses[i];
    }
    if (mr) return modelListScreen(mr, settings, query, clipboard);
    // 首轮：发请求
    var req = buildModelsRequest(settings);
    if (!req) {
      return {
        type: "grid", cols: 1, cells: [
          { text: "❌ 当前提供商没有可用的接口地址，无法拉取模型列表。", commit: "" },
          { text: "　（「自定义」「Ollama」需要先在插件设置里填地址）", commit: "" },
          { text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) }
        ]
      };
    }
    return { type: "net", requests: [req] };
  }

  return null;   // 未知 act：交给后续分支（按未知功能报错）
}

// ===== 【新增】配置管理屏：多套提供商配置的切换 / 新建 / 删除 =====
/**
 * 设计取舍：**不做逐字段编辑页**。
 * 宿主面板只能「点一下 = 提交一次字符串」，做不了文本框输入。
 * 与其伪造一堆不便的编辑流程，不如：
 *   1. 槽的内容 = 用户在插件设置页填好的「当前配置」快照（saveCurrent）；
 *   2. 面板里只做**切换 / 另存当前 / 删除**这三件高频事；
 *   3. 想改某个槽的密钥，就切到它 → 去设置页改 → 点「覆盖当前配置」。
 * 这样每一步都是真实落盘，且不依赖宿主提供输入框能力。
 */
function profilesScreen(settings, query, clipboard) {
  var pf = parseProfiles(settings);
  var active = parseInt(pf.active, 10);
  if (!isFinite(active)) active = 0;
  var fbWant = parseInt(settings.fallbackSlot, 10);
  if (!isFinite(fbWant)) fbWant = 0;

  var cells = [];
  cells.push({ text: "── 模型配置（点按切换）──", commit: "" });

  if (!pf.slots.length) {
    // 还没建过槽：启用旧扁平配置当唯一一家
    var cur = (settings.aiKey || "").trim() ? "已填密钥" : "未填密钥";
    cells.push({
      text: "✓ 默认配置（" + (PROVIDER_LABEL[settings.aiProvider || "deepseek"] || "?") +
        " · " + cur + "）",
      commit: ""
    });
    cells.push({
      text: "＋ 把当前设置存为第一个配置",
      commit: SETTINGS_PREFIX + JSON.stringify({
        set: [{
          key: "aiProfiles",
          value: JSON.stringify({
            active: "0",
            items: [slotFromCurrent(settings, "主配置")]
          })
        }]
      })
    });
    cells.push({ text: "　（之后可在设置页修改密钥，再回来「覆盖当前配置」）", commit: "" });
    cells.push({ text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
    return { type: "grid", cols: 1, cells: cells };
  }

  for (var i = 0; i < pf.slots.length; i++) {
    var s = pf.slots[i];
    var isActive = (i === active);
    var isFallback = (fbWant === i + 1);
    var mark = isActive ? "✓ " : "　";
    var tail = isFallback ? " ⛑托底" : "";
    // 密钥只显示尾巴四位：面板是会被旁人看到的界面，不能整串铺出来
    var k = (s.key || "").trim();
    var keyHint = k ? ("密钥…" + k.substring(Math.max(0, k.length - 4))) : "无密钥";
    cells.push({
      text: mark + (i + 1) + ". " + s.name + tail + "\n　　" +
        (PROVIDER_LABEL[s.provider] || s.provider || "?") +
        " · " + (s.model || "默认模型") + " · " + keyHint,
      // 点按 = 切换到这一槽（写 active，模型名/密钥随槽走，不会丢）
      commit: profilesCommit(pf.slots, i)
    });
  }

  cells.push({ text: "── 管理 ──", commit: "" });
  // 把「当前设置页里的值」保存成新槽：用于「复制一份再改密钥」的场景
  cells.push({
    text: "＋ 把当前设置另存为新配置",
    commit: (function () {
      var slots = pf.slots.slice(0);
      if (slots.length >= 9) return "";  // 到上限：无效 commit（宿主不会执行）
      slots.push(slotFromCurrent(settings, "配置" + (slots.length + 1)));
      return profilesCommit(slots, slots.length - 1);
    })()
  });
  // 用设置页的当前值覆盖激活槽：改完密钥后点这个，改动才落到槽里
  cells.push({
    text: "⟳ 用当前设置覆盖「" + (pf.slots[active] ? pf.slots[active].name : "?") + "」",
    commit: (function () {
      var slots = pf.slots.slice(0);
      slots[active] = slotFromCurrent(settings, slots[active].name);
      return profilesCommit(slots, active);
    })()
  });
  // 删除激活槽（至少留一个，且删完把 active 归零避免越界）
  if (pf.slots.length > 1) {
    cells.push({
      text: "🗑 删除「" + (pf.slots[active] ? pf.slots[active].name : "?") + "」",
      commit: (function () {
        var slots = pf.slots.slice(0);
        slots.splice(active, 1);
        var newActive = Math.min(active, slots.length - 1);
        return profilesCommit(slots, newActive);
      })()
    });
  }
  cells.push({ text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
  return { type: "grid", cols: 1, cells: cells };
}

// ===== 【新增】托底配置选择屏：由用户显式指定，绝不自动降级 =====
/**
 * 用户在这里点谁，谁就是托底（fallbackSlot = 序号 1-based）。
 * 点「关闭托底」写 0 —— 明确表达「失败就报错，别偷偷换家」。
 */
function fallbackPickScreen(settings, query, clipboard) {
  var pf = parseProfiles(settings);
  var active = parseInt(pf.active, 10);
  if (!isFinite(active)) active = 0;
  var fbWant = parseInt(settings.fallbackSlot, 10);
  if (!isFinite(fbWant)) fbWant = 0;

  var cells = [];
  cells.push({ text: "── 托底配置（主配置失败时切给它）──", commit: "" });
  cells.push({
    text: (fbWant === 0 ? "✓ " : "　") + "不启用托底（失败直接报错）",
    commit: setOneCommit("fallbackSlot", "0")
  });

  if (!pf.slots.length) {
    cells.push({ text: "　还没有多个配置。先到「模型配置」里保存配置。", commit: "" });
  } else {
    for (var i = 0; i < pf.slots.length; i++) {
      var s = pf.slots[i];
      var isActive = (i === active);
      var mark = (fbWant === i + 1) ? "✓ " : "　";
      cells.push({
        // 当前激活的那家不能当自己的托底：标出来并点不动
        text: mark + (i + 1) + ". " + s.name +
          (isActive ? "（当前使用中，不能选）" : " · " + (s.model || "默认模型")),
        commit: isActive ? "" : setOneCommit("fallbackSlot", String(i + 1))
      });
    }
  }
  cells.push({ text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
  return { type: "grid", cols: 1, cells: cells };
}

// ===== 【新增】回答增强设置屏：三项独立开关 =====
/**
 * 三项都是「用户能一眼看出效果」的输出加工，所以每项都写明当前状态与影响，
 * 而不是只给一个光秃秃的开关名——用户不知道「引用」是什么就不会去开。
 */
function enhanceScreen(settings, query, clipboard) {
  var mdKeep = mdOn(settings);     // true=保留 Markdown
  var citeOn = citationsOn(settings);
  var tokOn = tokensOn(settings);
  var cells = [];
  cells.push({ text: "── 回答增强（点按切换）──", commit: "" });

  cells.push({
    text: (mdKeep ? "✓ " : "　") + "Markdown 语法：" + (mdKeep ? "保留" : "已改为纯文本") +
      "\n　　" + (mdKeep
        ? "模型输出保留 **加粗**、列表等标记。适合想保留排版时。"
        : "已剥掉加粗/标题/列表符号，直接可粘贴到聊天框。"),
    commit: setOneCommit("mdSyntax", mdKeep ? "false" : "true")
  });

  cells.push({
    text: (citeOn ? "✓ " : "　") + "联网引用：" + (citeOn ? "开" : "关") +
      "\n　　" + (citeOn
        ? "回答里标注 [1][2] 来源编号，结果页附「来源」页可查原始链接。"
        : "回答不带来源编号。开启后能核对答案出处。"),
    commit: setOneCommit("withCitations", citeOn ? "false" : "true")
  });

  cells.push({
    text: (tokOn ? "✓ " : "　") + "token 计数：" + (tokOn ? "开" : "关") +
      "\n　　" + (tokOn
        ? "结果页显示本次消耗（含推理模型的思考 token）。"
        : "不显示消耗统计。开启可看清每次提问花多少。"),
    commit: setOneCommit("showTokens", tokOn ? "false" : "true")
  });

  cells.push({
    text: "　（三项互不影响，可任意组合；设置立即生效并持久保存）",
    commit: ""
  });

  // ── 单价：费用由本地结算，API 不返回价格 ──
  var pin = priceOf(settings, "in");
  var pout = priceOf(settings, "out");
  cells.push({ text: "── 费用结算（本地估算）──", commit: "" });
  cells.push({
    text: "输入单价：" + (pin === null ? "未填（不报价）" : pin + " 元 / 百万 token")
  });
  cells.push({
    text: "输出单价：" + (pout === null ? "未填（不报价）" : pout + " 元 / 百万 token")
  });
  cells.push({
    text: "　接口只回 token 数、不回价格，金额是我们按单价自己算的。\n" +
      "　两项都留空 → 用量页只显示 token，不编价格。\n" +
      "　↳ 单价是长文本项，到插件设置「④ 回答增强」里改。"
  });
  cells.push({
    text: pin === null && pout === null
      ? "　（现在开 token 计数只会看到用量，看不到金额）"
      : "　（现在开 token 计数能在用量页看到 token + 估算金额）"
  });

  cells.push({ text: "← 返回", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
  return { type: "grid", cols: 1, cells: cells };
}
/** /models 响应 → 可选模型清单；点按写入 aiModel 并回首屏 */
function modelListScreen(resp, settings, query, clipboard) {
  var cur = resolveModel(settings);
  var cells = [];
  if (resp.status === 0) {
    cells.push({ text: "❌ 拉取模型列表失败：" + (resp.error || "网络错误"), commit: "" });
    // 按根因给可执行下一步（读宿主回传的 retryable / attempts）
    var mh = netFailHint(resp).split("\n");
    for (var mi = 0; mi < mh.length; mi++) {
      cells.push({ text: "　" + mh[mi], commit: "" });
    }
  } else if (resp.status !== 200) {
    var em = "";
    try {
      var d = JSON.parse(resp.body);
      em = (d.error && (d.error.message || d.error.msg)) || d.message || "";
    } catch (e) { }
    var hint = resp.status === 401 ? "（密钥无效）"
      : resp.status === 404 ? "（该商不提供 /models 接口，请手动填模型名）" : "";
    cells.push({ text: "❌ 拉取失败（HTTP " + resp.status + "）" + hint, commit: "" });
    if (em) cells.push({ text: "　服务端：" + preview(em, 100), commit: "" });
  } else {
    var list = parseModelList(resp.body || "");
    if (!list.length) {
      cells.push({ text: "⚠️ 接口返回了空列表，请手动填模型名。", commit: "" });
    } else {
      cells.push({ text: "共 " + list.length + " 个可用模型，点按即切换：", commit: "" });
      for (var i = 0; i < list.length && i < 40; i++) {
        cells.push({
          text: (list[i] === cur ? "✓ " : "　") + list[i],
          commit: setOneCommit("aiModel", list[i])
        });
      }
      if (list.length > 40) {
        cells.push({ text: "　（仅显示前 40 个，共 " + list.length + " 个）", commit: "" });
      }
    }
  }
  cells.push({ text: "← 返回（当前 " + cur + "）", commit: AI_PREFIX + JSON.stringify({ act: "back" }) });
  return { type: "grid", cols: 1, cells: cells };
}

/** 失败时的托底说明：告诉用户「托底有没有配、有没有试过」
 *  ——没配托底却报错，用户会以为是插件不会降级；配了却因类型不符没切，也要说清楚。 */
function fallbackHint(settings, attempts) {
  var fb = fallbackProfile(settings);
  var list = attempts || [];
  if (fb) {
    // 托底本身也失败了：明确告知两家都挂了，别让用户以为托底没生效
    for (var i = 0; i < list.length; i++) {
      if (list[i].index === fb.index) {
        return "\n\n⛑ 托底配置「" + profileLabel(settings, fb.index) + "」也失败了（HTTP " +
          list[i].resp.status + "）。两家都不可用。";
      }
    }
    return "\n\n⛑ 未切托底：该错误（HTTP " + list[list.length - 1].resp.status +
      "）换家也无法解决，属配置或参数问题。";
  }
  var want = parseInt(settings.fallbackSlot, 10);
  if (!isFinite(want) || want <= 0) {
    return "\n\n💡 可在插件设置里指定「托底配置」，主配置失效时自动切换重试。";
  }
  return "\n\n⚠️ 已指定托底配置，但它的地址/密钥不完整，无法使用。";
}

// ===== 结果屏 =====
function resultScreen(feat, aiResp, searchResp, query, settings, refineResp, aiRespIdx, attempts, responses, directUrl) {
  if (aiResp.status === 0) {
    var errMsg = aiResp.error || "网络错误";
    // 按根因给「是什么问题 + 该怎么办」。宿主回传的 retryable / attempts
    // 让提示能说清「已经自动重试过 3 次仍失败」这类事实，
    // 而不是把「连接被掐断」和「联网没开」混成同一句笼统的常见原因。
    return err("请求失败：" + errMsg + "\n" + netFailHint(aiResp) + fallbackHint(settings, attempts));
  }
  if (aiResp.status !== 200) {
    var em = "";
    try {
      var d = JSON.parse(aiResp.body);
      em = (d.error && (d.error.message || d.error.msg)) || d.message || "";
    } catch (e) { }
    var hint = aiResp.status === 401 ? "（密钥无效，检查插件设置里的 AI 密钥）"
      : aiResp.status === 402 ? "（账户余额不足）"
      : aiResp.status === 429 ? "（请求过频，稍后重试）" : "";
    return err("AI 请求失败（HTTP " + aiResp.status + "）" + hint + (em ? "\n" + em : "") +
      fallbackHint(settings, attempts));
  }

  var reply = parseAiReply(aiResp.body || "");

  // ─── 决定这段 content 能不能给用户看 ───
  // 两种模式的容错边界不同，必须分开处理：
  //   词典/润色 = 结果会**直接替换输入框**，写进英文思维链比报错更糟 → 宁可失败
  //   对话/回复 = 只显示在面板里，用户能自己判断 → 尽力给出
  var riskyReplace = feat.tag === "词典" || feat.tag === "润色";
  var text = stripWrap(reply.text);
  // 纯文本模式：剥掉 Markdown 标记（上屏目标多是聊天框/搜索框，符号是噪音）
  if (!mdOn(settings)) text = stripMarkdown(text);
  var thinkLeak = looksLikeThinking(reply.text) || looksLikeThinking(text);

  if (thinkLeak) {
    // content 里是思维链，不是答案。别把它当结果，也别谎称「无法解析」。
    if (reply.reasoning) {
      // reasoning_content 有值说明思维链已被协议分离，content 应该只有答案——
      // 现在 content 还是思维链，说明模型没有正确分离，只能报错。
      return err("模型把思考过程写进了正文，这不是词典释义。\n" +
        "当前模型（" + resolveModel(settings) + "）可能不适合本功能，\n" +
        "建议换一个非推理型模型，或在插件设置里调高「最大回复 token」。");
    }
    return err("模型返回的是思考过程而非释义。\n" +
      "常见原因：最大回复 token 太小，思维链把配额吃光，答案没来得及生成。\n" +
      "当前 max_tokens=" + resolveMaxTokens(settings) +
      "，可在「插件设置 → AI 助手」调高（推理型模型建议 ≥2048）。");
  }

  if (!text) {
    // content 为空：可能是只有 reasoning_content，也可能整条响应异常
    if (reply.reasoning) {
      return err("模型只返回了思考过程，没有给出正文。\n" +
        "常见原因：最大回复 token 太小（当前 " + resolveMaxTokens(settings) + "），" +
        "思维链把配额吃光。\n请调高「最大回复 token」，推理型模型建议 ≥2048。");
    }
    return err("AI 没有返回内容。\n响应：" + (aiResp.body || "(空)").substring(0, 150));
  }

  // 被 max_tokens 截断：半截内容对「替换输入框」是灾难，对「面板查看」尚可用
  if (reply.truncated && riskyReplace) {
    return errWithPreview(
      "回答被 max_tokens 截断，内容不完整，未写入输入框。\n" +
      "当前 max_tokens=" + resolveMaxTokens(settings) + "，建议调高到 8000 以上后重试。",
      text, feat.tag + "（截断）");
  }

  // 主结果：点按 = 直接替换输入框全文（AI 输出是对原文的改写/解释，插入会与原文重复）
  // 第二格留「插入」通道给不想丢原文的场景。原文仍在「原文」页可见。
  var cells = [];
  // ── 联网状态提示（只在没开搜索时出现，且只对「对话」）──
  //
  // 放在最前面而不是塞进正文：这是界面在说明「答案的依据是什么」，
  // 属于元信息，不该混进 AI 的正文里（模型一旦自己说出来就污染了输出，
  // 而且每次措辞不同、还未必记得说）。提示词那边已经明确禁止模型提搜索，
  // 两处配合才既干净又不漏提示。
  //
  // 为什么只对 chat：词典/润色/回复问的是「这段文字怎么写」，本来就不需要
  // 联网；在那几页挂一句「未开启联网」只会让人以为功能不完整。
  // 判据用 feat.tag 而非 feature：本函数只收 feat，拿不到 feature 名，
  // 用 "对话" 这个标签等价判定（featureDef 里 chat → tag "对话"）。
  if (feat && feat.tag === "对话") {
    var hint = chatSearchHint(settings);
    if (hint) {
      cells.push({ text: hint, commit: "" });
    }
  }
  cells.push({ text: "⇄ 替换输入框全文", commit: REPLACE + text });
  cells.push({ text: "↳ 改为插入到光标处", commit: text });

  // 对话/回复被截断：不阻断（内容在面板里看得到，用户能自己判断够不够用），
  // 但必须明确标注「未写完」，否则用户会以为回答就到这里为止。
  if (reply.truncated) {
    cells.push({
      text: "⚠️ 回答被 max_tokens 截断，可能未完（当前 " + resolveMaxTokens(settings) +
        "，可在插件设置调高）",
      commit: ""
    });
  }

  // 检索透明度：AI 改写过的检索词与搜索命中数，明示在结果页
  // ——用户能判断「答案不准」是检索词偏了还是模型自身知识问题
  var tabs = [
    { label: feat.tag + "结果", body: { type: "grid", cols: 1, cells: cells } },
    {
      label: "正文",
      body: {
        type: "label",
        text: text.substring(0, 2000) + (reply.truncated ? "\n\n…（此处被截断，回答未完）" : ""),
        size: 15
      }
    },
    { label: "原文", body: { type: "label", text: (feat.text || "(空)").substring(0, 500), size: 14 } }
  ];
  var refined = refineResp ? refinedQuery(settings, refineResp, "") : "";
  var hitNote = "";
  if (directUrl) {
    // 直抓模式没有搜索响应：不动 hitNote（那条走的是「命中几条」的口径，
    // 这里根本没有检索结果可数），来源信息由下面的 trace 行承担。
  } else if (searchResp) {
    if (searchResp.status === 200) {
      // 必须用解析结果里的 reason 区分三件事：真没搜到 / 内容被截断 / 结构解析失败。
      // 只报「命中 0 条」会把后两种伪装成第一种，用户会以为搜索质量差，
      // 实际是内容在半路被切了——这是最难自己发现的一类故障。
      var srCfg2 = searchCtxCfg(settings, searchResp);
      var info = parseSearchResults(srCfg2, searchResp.body || "");
      // 池模式：写明这次实际用的哪家（响应 id search@N 反推），配了池才显示
      var viaNote = /^search@\d+$/.test(searchResp.id || "")
        ? "（" + (SEARCH_LABEL[srCfg2.searchProvider] || srCfg2.searchProvider) + "）" : "";
      var cut = truncationNote(searchResp);
      if (info.count > 0) {
        hitNote = "命中 " + info.count + " 条" + viaNote + (cut ? "（" + cut + "）" : "");
      } else if (cut) {
        hitNote = "搜索内容不完整" + viaNote + "：" + cut;
      } else if (info.reason === "bad-json") {
        hitNote = "搜索结果无法解析" + viaNote + "（响应体不完整或被对端改了结构）";
      } else if (info.reason && info.reason.indexOf("api-error:") === 0) {
        hitNote = "搜索接口报错" + viaNote + "：" + info.reason.substring(10);
      } else {
        hitNote = "搜索未返回条目" + viaNote + "，已用模型自身知识回答";
      }
    } else if (searchResp.status === 0) {
      // 搜索失败不影响回答，所以只把「是否已重试过」带进附注，
      // 完整的处置建议不在这里展开（会挤掉答案本身）。
      var sTries = (searchResp.attempts || 1);
      hitNote = "搜索失败（" + (searchResp.error || "网络错误") + "）" +
        (sTries > 1 ? "，已重试 " + sTries + " 次" : "") +
        "，已用模型自身知识回答";
    } else {
      hitNote = "搜索失败（HTTP " + searchResp.status + "），已用模型自身知识回答";
    }
  }
  // 正文抽取状态：抽了几篇、成功几篇。不写这行的话，用户无法区分
  // 「没抽」和「抽了但全失败」，也就无从判断该关掉开关还是改配置。
  var exNote = "";
  if (extractOn(settings) && (directUrl || (searchResp && searchResp.status === 200))) {
    var exTotal = 0, exOk = 0, exChars = 0;
    var rl = responses || [];
    for (var ei = 0; ei < rl.length; ei++) {
      if (!/^extract\d+$/.test(rl[ei].id || "")) continue;
      exTotal++;
      if (rl[ei].status === 200) {
        try {
          var ed = JSON.parse(rl[ei].body || "");
          var ec = String((ed.data && ed.data.content) || "");
          if (ec) { exOk++; exChars += Math.min(ec.length, EXTRACT_KEEP_CHARS); }
        } catch (e) { }
      }
    }
    if (exTotal === 0) exNote = directUrl ? "正文：未抽取（未发出抓取请求）" : "正文：未抽取（无可抽 URL）";
    else if (exOk === 0) exNote = "正文：" + exTotal + " 篇全部失败（不影响结论，仅少一层细节核对）";
    else exNote = "正文：" + exOk + "/" + exTotal + " 篇成功，约 " + exChars + " 字";
  } else if (extractOn(settings)) {
    exNote = "正文：未抽取（本次无搜索结果）";
  }

  var trace = "🔍 原问题：" + (feat.text || "").substring(0, 120);
  // 明示本次是否真的联网：用户经常记不清开关状态，而「答案看着像没搜」
  // 与「确实没搜」是两回事。把状态写出来，省掉一轮互相猜。
  //
  // 【这里曾经写错过】原先是 (searchResp ? "" : "（本次未产生检索结果）")——
  // searchResp 是「本轮拿到的搜索响应」。但走到结果页时，搜索那一轮早就过了，
  // 本轮渲染里 searchResp 恒为 null，于是**每次**都追加「本次未产生检索结果」，
  // 哪怕上面那行 hitNote 刚说完「命中 5 条」。用户看到的就是
  // 「命中 5 条」和「本次未产生检索结果」同时出现在同一屏。
  // 现在统一按 status 判断，与 hitNote 用同一个事实。
  if (settings.useSearch === "true") {
    trace += "\n🌐 联网：已开启" + (directUrl ? "（已跳过搜索，直接抓取链接）" : (searchResp ? "" : "（本轮无搜索响应）"));
  } else {
    trace += "\n🌐 联网：未开启（仅用模型自身知识）";
  }
  if (directUrl) trace += "\n🔗 直接抓取：" + directUrl;
  if (refined) trace += "\n✏️ 检索词（AI 改写）：" + refined;
  if (hitNote) trace += "\n📄 " + hitNote;
  if (exNote) trace += "\n📑 " + exNote;
  // 「检索」页现在无条件显示：它至少要告诉用户联网开没开，
  // 这信息在任何情况下都有用，不该只在「有改写词或有命中」时才出现。
  tabs.push({ label: "检索", body: { type: "label", text: trace, size: 13 } });

  // ─── 【回答增强】参考来源页：列出真实 URL，让用户能自己核对答案出处 ───
  // 只在「开了引用开关 + 本次真有搜索结果」时出现：没搜到东西还列一页空标题
  // 只会让人以为搜索坏了。
  if (citationsOn(settings) && searchResp && searchResp.status === 200) {
    var cites = parseCitations(searchCtxCfg(settings, searchResp), searchResp.body || "");
    if (cites.length) {
      var citeCells = [];
      citeCells.push({
        text: "以下 " + cites.length + " 条为本回答的检索来源（点按可复制链接）",
        commit: ""
      });
      for (var ci = 0; ci < cites.length; ci++) {
        citeCells.push({
          text: "[" + (ci + 1) + "] " + cites[ci].title + "\n" + cites[ci].url,
          // 点按 = 把 URL 插入输入框（不直接 commit 替换，避免覆盖用户正文）
          commit: cites[ci].url
        });
      }
      tabs.push({ label: "来源", body: { type: "grid", cols: 1, cells: citeCells } });
    }
  }

  // ─── 【回答增强】搜索结果页：把原始检索内容摊开给用户看 ───
  // 【为什么要这个页】检索内容现在只用来喂 AI，用户看到的是 AI 说过一遍的回答。
  // 想核对「AI 有没有理解错」「引用的这条到底写了什么」就得自己再搜一遍。
  // 摆出来让用户直接读原始片段，是最省事的自查方式。
  // 不依赖引用开关：引用开关控制的是「答案里标不标注来源编号」，
  // 与「能否看到原始检索内容」是两件事——关掉引用的人一样会想看原始片段。
  if (searchResp && searchResp.status === 200) {
    var rawInfo = parseSearchResults(searchCtxCfg(settings, searchResp), searchResp.body || "");
    if (rawInfo.count > 0) {
      var rawCells = [];
      rawCells.push({
        text: "本次检索原始结果（" + rawInfo.count + " 条）",
        commit: ""
      });
      // parseSearchResults 返回的是「标题: 摘要」逐行，每行是一条
      var rawLines = rawInfo.text.split("\n");
      for (var ri = 0; ri < rawLines.length; ri++) {
        rawCells.push({
          text: (ri + 1) + ". " + rawLines[ri],
          commit: ""
        });
      }
      var cut = truncationNote(searchResp);
      if (cut) {
        rawCells.push({ text: "⚠ " + cut, commit: "" });
      }
      tabs.push({ label: "检索结果", body: { type: "grid", cols: 1, cells: rawCells } });
    }
  }

  // ─── 【回答增强】用量页：token 与费用 ───
  // 【为什么这一页要细分口径】API 只回 token 数、从不回价格，所以：
  //   token 可能有「服务端报的」和「本地估的」两种来源，费用一定是我们自己算的。
  // 混成一个数字会让用户拿去对账单，对不上又找不出原因。
  if (tokensOn(settings)) {
    var tailLines = [];
    if (typeof reply === "object" && reply && reply.reasoning) {
      // 思维链不进正文，但它是花掉的钱，摆在用量页最上面提醒一句
      tailLines.push("📝 另含思考内容 " + String(reply.reasoning).length + " 字符（未上屏）");
    }
    var noteLines = tokenNoteLines(aiResp.body || "", feat.system, feat.text, text, settings);
    if (noteLines.length) {
      // 「用在哪」：判断金额值不值，得先知道这笔钱买了什么
      tailLines.push("功能：" + feat.tag + " · 模型：" + resolveModel(settings) +
        (settings.__profileName ? "（" + settings.__profileName + "）" : ""));
      for (var nl = 0; nl < noteLines.length; nl++) tailLines.push(noteLines[nl]);
      var verdict = usageVerdict(aiResp, reply.truncated, text);
      if (verdict) tailLines.push(verdict);
      tabs.push({ label: "用量", body: { type: "label", text: tailLines.join("\n"), size: 14 } });
    }
  }

  // ─── 【新增】AI 历史记录留存：结果页自动写入 store.json ───
  // 用户每次拿到回答都自动存一条（问题/回答/模型/功能/时间/用量），
  // 上限由 historyLimit 设置控制（宿主 applyStore 按 limit 丢最旧）。
  // autoStore 是宿主渲染前的自动指令：写入当前结果，不重开面板。
  var histEnabled = settings.historyLimit !== "0";
  var out = { type: "tabs", tabs: tabs };
  if (histEnabled) {
    var histItem = {
      t: Date.now(),
      feature: feat.tag,
      model: resolveModel(settings),
      q: String(feat.text || "").substring(0, 2000),
      a: String(text).substring(0, 6000)
    };
    // 用量摘要（如果有 token 就带上，供历史页核对花销）
    try {
      var ul = tokenNoteLines(aiResp.body || "", feat.system, feat.text, text, settings);
      if (ul.length) histItem.usage = ul[0];
    } catch (e) { }
    out.autoStore = {
      op: "push",
      limit: parseInt(settings.historyLimit, 10) || 100,
      item: histItem
    };
  }
  return out;
}

// ===== 错误屏 =====
function err(msg) {
  return {
    type: "grid",
    cols: 1,
    cells: [
      { text: "❌ " + msg, commit: "" },
      { text: "← 关闭面板重开可返回功能列表", commit: "" }
    ]
  };
}

/** 带预览的错误屏：错误说明 + 一段原文预览。
 *  用于「内容确实拿到了但不能直接用」的场景（如被 max_tokens 截断）——
 *  直接丢掉可惜，用户看看半截内容也许够用（可以手动补），
 *  但绝不能自动写进输入框。 */
function errWithPreview(msg, previewText, label) {
  var cells = [
    { text: "❌ " + msg, commit: "" },
    { text: "—— " + (label || "内容预览") + "（不可自动写入）——", commit: "" },
    // 只显示不提交：commit 留空，点按无副作用
    { text: (previewText || "").substring(0, 800), commit: "" },
    { text: "← 关闭面板重开可返回功能列表", commit: "" }
  ];
  return { type: "grid", cols: 1, cells: cells };
}

// ===== 网络失败说明 =====
/**
 * 把宿主回传的网络失败翻译成「是什么问题 + 该怎么办」。
 *
 * 宿主 NetForwarder 的失败结果带两个字段：
 *   retryable  是否值得再试（true=临时性故障，换个时刻能成）
 *   attempts   实际尝试了几次（>1 表示宿主已经自动重试过）
 * 另外 error 文案本身能区分几类根因，这里逐类给出可执行的下一步，
 * 不再把所有失败都归到「联网未开启/超时/限额」那一句。
 */
function netFailHint(resp) {
  var msg = (resp && resp.error) || "网络错误";
  var low = String(msg).toLowerCase();
  var tries = (resp && resp.attempts) || 1;
  var retryable = !!(resp && resp.retryable);
  var lines = [];

  if (low.indexOf("net disabled") >= 0) {
    // 宿主三层开关：全局 / 插件
    lines.push("插件联网被关闭了。到「插件详情页 → 允许联网」打开后重试。");
    return lines.join("\n");
  }
  if (low.indexOf("quota") >= 0) {
    lines.push("触发了宿主限额（每分钟请求数或流量上限）。等一分钟再试，");
    lines.push("或减少「联网搜索」的使用频率。");
    return lines.join("\n");
  }
  if (low.indexOf("cancelled") >= 0) {
    lines.push("请求被取消了（面板被新的操作接管，或你连点了几下）。");
    lines.push("重新发起一次即可。");
    return lines.join("\n");
  }
  if (/timeout|timed out/.test(low)) {
    // 超时有两种，处理方式相反，必须分清：
    //  - 连接阶段超时（connect timed out）：握手就没成，请求没送达，
    //    宿主会重试（retryable=true）；
    //  - 读取超时（Read timed out）：请求已送达、对端在处理，
    //    宿主刻意不重试（避免重复计费）。
    // 用 retryable 判定，而不是猜文案——文案会随 ROM 变。
    if (retryable) {
      lines.push("连接阶段超时（握手未完成，请求没有送达对端）。");
      lines.push("宿主已自动重试" + (tries > 1 ? "（共尝试 " + tries + " 次）" : "") +
        "，仍然连不上。");
      lines.push("稍后再试；反复出现请检查当前网络是否稳定、");
      lines.push("是否有代理或加速器在拦截该地址。");
    } else {
      lines.push("等待响应超时。这类超时宿主不会自动重试——");
      lines.push("因为请求已经送达、重发等于让它重复计算并重复计费。");
      lines.push("推理型模型思考较慢时，可把插件设置里的超时上限调大，");
      lines.push("或换响应更快的模型 / 关掉联网搜索减少上下文。");
    }
    return lines.join("\n");
  }
  if (low.indexOf("unexpected end of stream") >= 0 ||
      low.indexOf("connection reset") >= 0 ||
      low.indexOf("broken pipe") >= 0 ||
      low.indexOf("eof") >= 0 ||
      low.indexOf("stream was reset") >= 0) {
    // 这类已经由宿主自动重试过（见 retryable=true）
    lines.push("连接被对端提前关闭（服务端或中间链路掐断了连接）。");
    lines.push("这类故障通常是瞬时的，宿主已自动重试" +
      (tries > 1 ? "（共尝试 " + tries + " 次）" : "") + "。");
    if (retryable) {
      lines.push("再点一次大概率就能成功；若反复出现，");
      lines.push("检查是否有代理/加速器在干扰该域名，或换一个网络环境。");
    }
    return lines.join("\n");
  }
  if (low.indexOf("unable to resolve host") >= 0 ||
      low.indexOf("unknownhost") >= 0 ||
      low.indexOf("nodename nor servname") >= 0) {
    lines.push("域名解析失败。检查网络是否连通、");
    lines.push("以及接口地址里的域名是否拼写正确。");
    return lines.join("\n");
  }
  if (low.indexOf("connection refused") >= 0) {
    lines.push("对端拒绝连接。接口地址的端口可能不对，或服务没有在该地址上监听。");
    lines.push("自建服务（如 Ollama）请确认服务已启动、地址与端口填写正确。");
    return lines.join("\n");
  }
  if (low.indexOf("ssl") >= 0 || low.indexOf("certificate") >= 0 ||
      low.indexOf("certpath") >= 0 || low.indexOf("certificat") >= 0 ||
      low.indexOf("tls") >= 0) {
    lines.push("TLS/证书握手失败。可能是接口地址用了 http/https 不匹配，");
    lines.push("或网络中间有设备在拦截 HTTPS。");
    return lines.join("\n");
  }

  // 兜底：仍给分类判断 + 重试信息，而不是罗列所有可能
  if (retryable) {
    lines.push("临时性网络故障，宿主已自动重试" +
      (tries > 1 ? "（共尝试 " + tries + " 次）" : "") + "，仍然失败。");
    lines.push("稍后再试一次；持续失败请检查网络与接口地址。");
  } else {
    lines.push("网络请求失败。若刚装好该插件，先确认「允许联网」已开启；");
    lines.push("若已开启，检查接口地址、密钥以及当前网络是否可用。");
  }
  return lines.join("\n");
}

// ===== 工具 =====
function preview(s, n) {
  s = (s || "").replace(/\s+/g, " ");
  return s.length > n ? s.substring(0, n) + "…" : s;
}