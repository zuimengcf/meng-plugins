// API 控制台：通用请求转发。
/* ═════════════ 接口地址（编码存放）═════════════
 *
 * 【为什么要编码】这些是公开免 Key 的接口，地址直接写在源码里，任何人
 * 解开 .meng（本质是 zip）就能原样抄走。抄走本身不算大事，但被拿去刷量
 * 会把接口刷挂——公开接口没人维护，一挂就永久失效。地址藏起来不是防
 * 决心要抄的人（真要跟响应头抓包总能看出来），而是让「顺手复制粘贴」
 * 抄到一个用不了的空壳。
 *
 * 编码方式极简：每个字符码位异或 0x5B，再写成两位十六进制。
 * 不做加密算法、不加校验，就一层异或——够挡住肉眼识别与字符串搜索即可。
 * u() 是解码器，所有用到的地址都从这里取。
 */
var _EK = 0x5B;
function u(h) {
  var out = "";
  for (var i = 0; i < h.length; i += 2) {
    out += String.fromCharCode(parseInt(h.substr(i, 2), 16) ^ _EK);
  }
  return out;
}
var _P = {
  cat: "332f2f2b286174743a2b32752f333e383a2f3a2b3275383436742d6a7432363a3c3e2874283e3a293833",
  cataas: "332f2f2b28617474383a2f3a3a287538343674383a2f",
  acg: "332f2f2b286174742d697523233a2b32753835743a2b3274293a353f34361a383c0b323864293e2f2e29356631283435",
  ys: "332f2f2b286174742d697523233a2b32753835743a2b32742228",
  yscos: "332f2f2b286174742d697523233a2b32753835743a2b32742228383428",
  jk: "332f2f2b286174742d697523233a2b32753835743a2b32743130",
  baisi: "332f2f2b286174742d697523233a2b32753835743a2b3274393a322832",
  heisi: "332f2f2b286174742d697523233a2b32753835743a2b3274333e322832",
  mzt: "332f2f2b2861747432363c3a2b3275383574383428752b332b64293e2f2e29356631283435",
  anime: "332f2f2b2861747432363c3a2b32753835743a2b32752b332b64293e2f2e29356631283435",
  news: "332f2f2b28617474353e2c2835342c75392e28322232752c3429373f743a2b32742864323f66",
  newsref: "332f2f2b28617474353e2c2835342c75392e28322232752c3429373f74",
  music: "332f2f2b28617474362e283238756a6d6875383436743a2b3274283e3a293833743c3e2f742c3e39",
  musicref: "332f2f2b28617474362e283238756a6d687538343674",
  musicurl: "332f2f2b28617474362e283238756a6d6875383436743a2b32742834353c743e35333a35383e742b373a223e29742e2937",
  musicouter: "332f2f2b28617474362e283238756a6d6875383436742834353c74363e3f323a74342e2f3e29742e293764323f66",
  musicdetail: "332f2f2b28617474362e283238756a6d6875383436743a2b32742834353c743f3e2f3a323774",
  script: "332f2f2b286174743a2b32753c293e3a28223d3429307534293c74213376181574283829322b2f287531283435642a66",
  mcpdw: "332f2f2b2861747436382b753f3e3e2b2c323032753834367436382b",
  mcpctx: "332f2f2b2861747436382b753834352f3e232f6c753834367436382b",
  hitokoto: "332f2f2b286174742d6a7533322f3430342f3475383574643e3538343f3e6631283435",
  catfact: "332f2f2b28617474383a2f3d3a382f75353235313a743d3a382f",
  advice: "332f2f2b286174743a2b32753a3f2d32383e2837322b75383436743a3f2d32383e",
  useless: "332f2f2b286174742e283e373e28283d3a382f287531282b33752b37743a2b32742d69743d3a382f2874293a353f3436",
  zen: "332f2f2b286174743a2b32753c322f332e397538343674213e35",
  wttr: "332f2f2b286174742c2f2f2975323574",
  gtrans: "332f2f2b286174742f293a3528373a2f3e753c34343c373e3a2b322875383436742f293a3528373a2f3e043a742832353c373e643837323e352f663c2f237d2837663a2e2f347d2f376621337618157d3f2f662f7d2a66",
  gtransen: "332f2f2b286174742f293a3528373a2f3e753c34343c373e3a2b322875383436742f293a3528373a2f3e043a742832353c373e643837323e352f663c2f237d2837663a2e2f347d2f37663e357d3f2f662f7d2a66",
  picsum: "332f2f2b286174742b3238282e36752b33342f342874283e3e3f74",
  placehold: "332f2f2b286174742b373a383e3334373f75383474",
  httpbin: "332f2f2b28617474332f2f2b3932357534293c742b34282f",
  ua: "1634213237373a746e756b7b731732352e23607b1a353f2934323f7b6a68727b1a2b2b373e0c3e3910322f746e686c75686d7b18332934363e746a696b7b16343932373e7b083a3d3a2932746e686c75686d"
};

/** 桌面 UA：几个公开接口在空 UA 下会被 CDN 直接挡（实测带 UA 稳定） */
var UA = u("1634213237373a746e756b7b731732352e23607b1a353f2934323f7b6a68727b1a2b2b373e0c3e3910322f746e686c75686d7b18332934363e746a696b7b16343932373e7b083a3d3a2932746e686c75686d");

//
// 【定位】插件不预置任何第三方接口，只提供「组装请求 → 发出 → 显示响应」
// 的框架。地址、方法、请求头、请求体全部来自用户在设置页里填的值。
// 因此不存在「我们该不该信任某个 API」的问题：请求是用户自己要发的。
//
// 【两条取文本的路径】
//   bodyFromEditor  ：输入框全文原样作为 body（发自己拼好的 JSON 时用）
//   bodyTemplate    ：模板占位符替换，{text} 原样、{text:json} 已转义
// queryFromEditor   ：GET 时把输入框塞进 ?q=，省得手写模板。
//
// 【多轮状态】net 通道是「发一次、回喂一次」的模型。这里用 ctx.action
// 区分「刚打开」与「要发请求」，避免一开面板就自动发请求（用户可能只想改设置）。

var ACTION_SEND = "\uE002ACTION\uE002";
/** 写设置通道：面板里改配置走它，宿主只校验 key 属于本插件 */
var SETTINGS_PREFIX = "\uE003SETTING\uE003";
/** 原样覆盖输入框（导出复制用）：不按模板求值，JSON 里的 { } 必须原样出去 */

var OPEN_URL = "\uE00FOPENURL\uE00F";

// 宿主通道前缀（与 PluginPanelRenderer / PluginPanelWindow 对齐）
var SOUND = "\uE00ESOUND\uE00E";
/* 写剪贴板通道（与宿主 PluginPanelWindow.CLIPBOARD_PREFIX 逐字符一致）。
 * 前缀之后的原文直接进系统剪贴板，不上屏、也不经过占位符求值。
 *
 * 【什么时候用它】内容本身就是「要拿去粘到别处」的东西：长地址、
 * 一整段原始响应、歌名＋直链。这类文本上屏会把输入框冲掉，
 * 而且用户下一步动作本来就是「切到别的 App 粘贴」——上屏再复制是白走一趟。 */
var CLIP = "\uE016CLIP\uE016";

/**
 * 预置接口表：一批「不用配置、点一下就能用」的公开接口。
 *
 * 【为什么不塞进 apis 设置项】apis 是用户自己维护的清单，升级插件时
 * 我们会整份替换这个默认值（口令覆盖语义）。预置条目混进去会产生两种后果：
 *   ① 用户删除某条预置，下次升级又长回来；
 *   ② 用户自己配的接口与预置重名，口令去重按指纹判断，名字撞了只改名不合并，
 *      列表里立刻出现两条「猫图」。
 * 所以预置是一份**代码里的常量**：永远在、不占用户配置、也不被用户改坏。
 * 用户真要改，就把「复制成我的接口」那条按钮点一下，落进 apis 里再改。
 *
 * 字段与 apis 条目同构，外加两个仅预置需要的键：
 *   key   别名（输入框里打 .cat 就触发）
 *   panel 用哪种渲染器（image / news / script / music / text）
 *
 * 【端点都是实测过的】填进来之前逐条 curl 看过返回形状，
 * 拿不到数据的（例如 vkeys 的 qq 路径回 404）没有收录。
 */
/**
 * 预置接口表。字段：
 *   key       别名（输入框 `.cat`）
 *   name      面板上显示的名字
 *   panel     用哪个渲染器（image / news / music / script / mcp）
 *   endpoint  地址，支持占位符 {arg} / {arg:url} / {arg:json} / {limit}
 *   pickPath  从响应里取图地址的路径
 *   needArg   是否必须带参数才发得出去（`.music 周杰伦`）
 *   argHint   面板上给用户的参数提示
 *   defaultLimit / maxLimit  一次显示多少条
 *   params    可调参数：每个参数一组按钮，值直接拼进查询串
 *              { key, label, q, opts:[[值, 显示名], ...] }
 *
 * 【params 只写「接口真的认」的东西】每一条都实测过。
 * 但具体哪家认哪个键，这里不写明——这些是免 Key 的公开接口，源码被抄走
 * 刷量就会把接口刷挂。想核对就看面板上的参数按钮，那是用户唯一接触到的面。
 * 只有两条硬约束值得记：分页参数无效（所以不给分页按钮），
 * 条数接口不认（所以一律本地裁剪）。
 */
var PRESETS = [
  // ---- 图片 ----
  {
    key: "cat", name: "猫图", panel: "image",
    endpoint: u(_P.cat),
    pickPath: "0.url",
    multi: true, defaultLimit: 1, maxLimit: 10,
    params: [
      { key: "limit", label: "张数", q: "limit", opts: [["1", "1 张"], ["3", "3 张"], ["6", "6 张"], ["10", "10 张"]] },
      { key: "size", label: "尺寸", q: "size", opts: [["", "默认"], ["small", "小"], ["med", "中"], ["full", "原图"]] },
      { key: "mime", label: "格式", q: "mime_types", opts: [["", "全部"], ["jpg", "JPG"], ["png", "PNG"], ["gif", "GIF"]] }
    ]
  },
  {
    key: "cataas", name: "猫图（CATAAS）", panel: "image",
    endpoint: u(_P.cataas)+"{tagPath}?json=true",
    pickPath: "url",
    params: [
      { key: "type", label: "尺寸", q: "type", opts: [["", "原图"], ["medium", "中"], ["small", "小"], ["square", "方形"]] },
      { key: "tag", label: "标签", q: "", opts: [["", "随机"], ["orange", "橘猫"], ["tabby", "虎斑"], ["black", "黑猫"], ["white", "白猫"]] }
    ]
  },
  {
    key: "acg", name: "二次元", panel: "image",
    endpoint: u(_P.acg),
    pickPath: "data",
    params: [
      { key: "type", label: "画幅", q: "type", opts: [["pc", "电脑端"], ["wap", "手机端"]] }
    ]
  },
  {
    key: "ys", name: "原神", panel: "image",
    endpoint: u(_P.ys),
    pickPath: "data"
  },
  {
    key: "yscos", name: "原神 COS", panel: "image",
    endpoint: u(_P.yscos),
    pickPath: "data"
  },
  {
    key: "jk", name: "JK 制服", panel: "image",
    endpoint: u(_P.jk),
    pickPath: "data"
  },
  {
    key: "baisi", name: "白丝", panel: "image",
    endpoint: u(_P.baisi),
    pickPath: "data"
  },
  {
    key: "heisi", name: "黑丝", panel: "image",
    endpoint: u(_P.heisi),
    pickPath: "data"
  },
  {
    key: "mzt", name: "COS（喵糖映画）", panel: "image",
    endpoint: u(_P.mzt),
    pickPath: "imgurl",
    params: [
      { key: "cats", label: "分类", q: "cats", opts: [["", "随机"], ["jk", "JK"], ["xinggan", "性感"], ["dongman", "动漫"]] }
    ]
  },
  {
    key: "anime", name: "动漫图片", panel: "image",
    // api.php 直接 302 到图片字节（Content-Type: image/jpeg），
    // 宿主会把 image/* 响应转成 data URI，所以这条走 base64 直插通道。
    endpoint: u(_P.anime),
    params: [
      { key: "fl", label: "分类", q: "fl", opts: [["", "随机"], ["dongman", "动漫"], ["fengjing", "风景"], ["meizi", "妹子"]] }
    ]
  },
  // ---- 资讯 ----
  {
    key: "news", name: "新闻热榜", panel: "news",
    // 源由 arg 决定（`.news weibo` / 面板里「换源」）；不写 arg 时插件默认 zhihu，
    // 所以这里必须留占位符，写死 id=zhihu 会让「换源」按钮变成摆设。
    endpoint: u(_P.news)+"{arg:url}&latest=true",
    defaultLimit: 30, maxLimit: 50
  },
  // ---- 音乐 ----
  {
    key: "music", name: "音乐搜索", panel: "music", needArg: true,
    argHint: "歌名或歌手", defaultLimit: 10, maxLimit: 30,
    /* 【只用网易一家】原先是自己搭的聚合站 + 两个曲库，那个站现在整站挂了
     * （根路径都回 521，CF 报源站不可达），换回网易官方接口。
     * 官方接口必须带 Referer，否则被当成爬虫——见 musicHeaders()。 */
    endpoint: u(_P.music) + "?s={arg:url}&type=1&limit={limit}"
  },
  // ---- 脚本 ----
  {
    key: "script", name: "油猴脚本搜索", panel: "script", needArg: true,
    argHint: "关键词", defaultLimit: 15, maxLimit: 50,
    endpoint: u(_P.script)+"{arg:url}"
  },
  // ---- 一言（分类用参数轮换，不写六条）----
  {
    /* 【为什么一条带分类参数，而不是六条各写一遍】
     *
     * 一言的「精选 / 诗词 / 网易云 / 哲学 / 抖机灵」本质是同一个接口换 c 值。
     * 写成六条会有三个坏处：占用六格位置、六个名字要用户记、
     * 想加一个分类就得再加一条。
     * 参数按钮轮换「分类：精选 ▸」就够了，一次请求只发当前选中的那一类。
     *
     * c 值语义（官方文档）：a 动画 b 漫画 c 游戏 d 文学 e 原创
     *   f 来自网络 g 其他 h 影视 i 诗词 j 网易云 k 哲学 l 抖机灵
     */
    key: "hitokoto", name: "一言", panel: "text",
    endpoint: u(_P.hitokoto) + "&c={cat}",
    pickPath: "hitokoto",
    commitTemplate: "「{text}」\n　　—— {from|佚名}",
    params: [
      { key: "cat", label: "分类", q: "", opts: [
        ["i", "诗词"], ["a", "动画"], ["b", "漫画"], ["c", "游戏"],
        ["d", "文学"], ["h", "影视"], ["j", "网易云"], ["k", "哲学"],
        ["l", "抖机灵"]
      ] }
    ]
  },
  // ---- 生活小接口 ----
  {
    key: "fact", name: "冷知识", panel: "text",
    endpoint: u(_P.catfact), pickPath: "fact"
  },
  {
    key: "advice", name: "随机建议", panel: "text",
    endpoint: u(_P.advice), pickPath: "slip.advice"
  },
  {
    key: "useless", name: "无用事实", panel: "text",
    endpoint: u(_P.useless), pickPath: "text"
  },
  {
    key: "zen", name: "GitHub 哲言", panel: "text",
    endpoint: u(_P.zen)
  },
  // ---- 天气 ----
  {
    key: "weather", name: "天气", panel: "text",
    argHint: "城市（留空=自动定位）",
    /* wttr.in 的 UA 必须像 curl / 普通客户端。带浏览器 UA 它会以为是浏览器，
     * 回一整页 HTML 而不是 format=3 那一行清爽文本——见 textHeaders()。 */
    endpoint: u(_P.wttr) + "{arg:url}?format=3"
  },
  // ---- 翻译 ----
  {
    key: "tr", name: "翻译成中文", panel: "text",
    argHint: "要翻译的文字",
    endpoint: u(_P.gtrans) + "{text:url}",
    // 谷歌翻译回的是嵌套数组 [[[译文,原文,...]],...]，取第一段译文
    pickPath: "0.0.0"
  },
  {
    key: "tre", name: "翻译成英文", panel: "text",
    argHint: "要翻译的文字",
    endpoint: u(_P.gtransen) + "{text:url}",
    pickPath: "0.0.0"
  },
  // ---- 占位图 ----
  {
    key: "pic", name: "随机图片", panel: "image",
    argHint: "种子词（留空=纯随机）",
    endpoint: u(_P.picsum) + "{randSeed}/900/600",
    pickPath: ""
  },
  {
    key: "ph", name: "占位图", panel: "image",
    argHint: "图片上的文字",
    endpoint: u(_P.placehold) + "800x450/png?text={arg:url}",
    pickPath: ""
  },
  // ---- MCP ----
  //
  // 【MCP 是通用能力，不是给 news 特制的】一条 MCP 预置就是「一个 streamable
  // HTTP 端点」：面板先 tools/list 拿到工具清单，点一个再 tools/call。
  // 换服务只换 endpoint 一行。news 那个站没有 MCP 端点（官方 server 是本地
  // npx 包，内部也走 REST），所以 news 还是走上面的 REST 面板。
  {
    key: "deepwiki", name: "MCP · DeepWiki", panel: "mcp", needArg: true,
    argHint: "owner/repo 问题",
    endpoint: u(_P.mcpdw)
  },
  {
    key: "context7", name: "MCP · Context7", panel: "mcp", needArg: true,
    argHint: "库名 问题",
    endpoint: u(_P.mcpctx)
  }
];

/** 按别名找预置条目（大小写不敏感） */
function presetOf(key) {
  var k = String(key || "").toLowerCase();
  for (var i = 0; i < PRESETS.length; i++) {
    if (PRESETS[i].key === k) return PRESETS[i];
  }
  return null;
}

/**
 * 认出输入框里的「点命令」。
 *
 * 形如 `.cat` 或 `.news`，可带参数：`.news weibo`。
 * 【只看第一行】用户很可能在输入框里写了一大段话，第一行是 `.cat` 想看图，
 * 后面全是要发给别人的正文。整段拿去匹配别名会把正文一起当成参数。
 * 具体参数取「第一行 .xxx 之后的部分」，正文里那些行不参与。
 *
 * 返回 {key, arg} 或 null。
 */
function pointCmd(text) {
  var s = String(text == null ? "" : text);
  var nl = s.indexOf("\n");
  var first = nl < 0 ? s : s.slice(0, nl);
  var m = rtrim(first).match(/^\.([a-zA-Z][a-zA-Z0-9_]*)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  return { key: m[1].toLowerCase(), arg: rtrim(m[2] || "") };
}


function rtrim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }

/** JSON 字符串转义（沙箱有 JSON，直接用） */
function jsonEscape(s) {
  try { return JSON.stringify(String(s)).slice(1, -1); }
  catch (e) { return String(s); }
}

/** 解析用户填的请求头。支持两种写法，**优先按行解析**：
 *
 *   Authorization: Bearer xxx        ← 一行一个，冒号分隔（推荐，不用打引号）
 *   Content-Type: application/json
 *
 *   {"Content-Type": "application/json"}   ← 旧格式，仍然认（老配置不用改）
 *
 * 【为什么改】原先只认 JSON：用户要加一个鉴权头，得自己补双引号、逗号和花括号，
 * 少一个引号整条请求就发不出去，而错误提示只能说「不是合法 JSON」——把存储格式
 * 暴露给用户不是界面。按行写头本来就是 HTTP 的原生写法，谁也写不错。
 */
function headersOf(raw) {
  var txt = rtrim(raw);
  if (!txt) return { "Content-Type": "application/json" };
  // JSON 对象：以 { 开头才走 JSON 分支，避免误判「Cookie: {a=1}」这类头值
  if (txt.charAt(0) === "{") {
    try {
      var o = JSON.parse(txt);
      if (!o || typeof o !== "object") return { "Content-Type": "application/json" };
      var out = {};
      for (var k in o) {
        if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
        // 头值必须是字符串；数字/布尔统一转串，别让宿主收到非法类型
        out[k] = typeof o[k] === "string" ? o[k] : String(o[k]);
      }
      return out;
    } catch (e) {
      return null; // 交给调用方报错，而不是悄悄丢掉用户的字符
    }
  }
  // 按行解析：Name: Value。冒号后面允许空格；# 开头的行当注释忽略。
  var res = {};
  var lines = txt.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = rtrim(lines[i]);
    if (!line || line.charAt(0) === "#") continue;
    var at = line.indexOf(":");
    if (at <= 0) return null;   // 没有冒号的行说明用户写错了，报错而不是猜
    var name = rtrim(line.slice(0, at));
    var val = rtrim(line.slice(at + 1));
    if (!name) return null;
    res[name] = val;
  }
  for (var any in res) {
    if (Object.prototype.hasOwnProperty.call(res, any)) return res;
  }
  return { "Content-Type": "application/json" };
}

/** 按点号路径取字段：choices.0.message.content */
function pickByPath(obj, path) {
  var segs = String(path).split(".");
  var cur = obj;
  for (var i = 0; i < segs.length; i++) {
    if (cur == null) return undefined;
    var k = segs[i];
    if (Array.isArray(cur)) {
      var idx = parseInt(k, 10);
      if (!(idx >= 0 && idx < cur.length)) return undefined;
      cur = cur[idx];
    } else if (typeof cur === "object") {
      if (!Object.prototype.hasOwnProperty.call(cur, k)) return undefined;
      cur = cur[k];
    } else {
      return undefined;
    }
  }
  return cur;
}

/**
 * 上屏模板求值：模板里可以引用响应 JSON 的**任意字段路径**。
 *
 * 【为什么单独做一套，不复用 applyVars】applyVars 服务的是请求侧：
 * {text} / {text:url} / {text:json} 指的是「输入框内容」，含义固定。
 * 而上屏模板要引用的是**响应体里的字段**——一言的 {from}、AI 的
 * {choices.0.message.content}。两套占位符语义完全不同，混在一处迟早打架。
 *
 * 【支持写法】
 *   {text}           pickPath 取到的那个值（没填 pickPath 时为整个响应）
 *   {字段路径}        直接按点号路径从响应 JSON 里取，如 {from}、{choices.0.message.content}
 *   {字段路径|默认}   取不到（或为 null）时用默认值，如 {from_who|佚名}
 *
 * 【取不到时怎么办】保持原样不动（跟宿主 PluginPanelEvaluator 的策略一致）：
 * 猜一个空串会让用户看到「——」却不知道为什么，而原样留着 {from} 一眼就能
 * 看出是字段名写错了。唯一例外是写了 | 默认值的，那是用户明确表达了兜底意图。
 *
 * @param tpl  模板原文
 * @param value pickPath 取到的值（作 {text}）
 * @param root  整个响应体解析出的对象（供字段路径取值）
 */
function fillCommit(tpl, value, root) {
  var t = String(tpl == null ? "" : tpl);
  if (t.indexOf("{") < 0) return t;
  var out = "";
  var i = 0;
  while (i < t.length) {
    var c = t.charAt(i);
    if (c !== "{") { out += c; i++; continue; }
    var end = t.indexOf("}", i);
    if (end < 0) { out += t.slice(i); break; }
    var token = t.slice(i + 1, end);
    // 默认值分隔：取第一个 | 之前的当路径，之后整段当默认值（默认值里允许再有 |）
    var pipe = token.indexOf("|");
    var path = pipe >= 0 ? token.slice(0, pipe) : token;
    var fallback = pipe >= 0 ? token.slice(pipe + 1) : null;
    path = path.replace(/^\s+|\s+$/g, "");
    var got;
    if (path === "text") {
      got = value;
    } else if (root == null) {
      got = undefined;
    } else {
      got = pickByPath(root, path);
    }
    if (got === undefined || got === null) {
      if (fallback != null) {
        out += fallback;
      } else {
        // 原样保留：让写错的字段名看得见
        out += "{" + token + "}";
      }
    } else if (typeof got === "string") {
      out += got;
    } else {
      out += JSON.stringify(got);
    }
    i = end + 1;
  }
  return out;
}
function prettyJson(s) {
  try { return JSON.stringify(JSON.parse(s), null, 2); }
  catch (e) { return s; }
}

/** 剥掉 CDATA 包裹：<title><![CDATA[x]]></title> → x */
function unwrapCdata(s) {
  var t = String(s == null ? "" : s).replace(/^\s+|\s+$/g, "");
  var m = t.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return m ? m[1] : t;
}

/** XML 实体解码（RSS 里常见 &amp; &lt; 等五种预定义实体） */
function decodeXml(s) {
  return String(s == null ? "" : s)
    .split("&lt;").join("<")
    .split("&gt;").join(">")
    .split("&quot;").join(String.fromCharCode(34))
    .split("&apos;").join(String.fromCharCode(39))
    .split("&#39;").join(String.fromCharCode(39))
    .split("&amp;").join("&"); // amp last
}

/** 取某标签首个内容（支持属性，如 <link href="..."/> 自闭合） */
function xmlTag(xml, tag) {
  var m = xml.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i"));
  if (m) return decodeXml(unwrapCdata(m[1]));
  // 自闭合 <link href="..."/>：Atom 的 link 是属性形式
  m = xml.match(new RegExp("<" + tag + "\\s[^>]*href\\s*=\\s*[\"']([^\"']+)[\"'][^>]*/?>", "i"));
  if (m) return decodeXml(m[1]);
  return "";
}

/**
 * RSS 2.0 / Atom 解析。正常解析即可：不追求覆盖全部扩展字段，
 * 拿到标题、链接、时间、摘要四件套就够面板展示。
 * 返回 {title, items:[{title, link, date, desc}]} 或 null（不是 feed）。
 */
function parseFeed(xml) {
  var head = xml.slice(0, 512);
  if (!/<rss[\s>]/i.test(head) && !/<feed[\s>]/i.test(head)) return null;

  // feed 整体标题（channel/title 或 feed/title）
  var feedTitle = xmlTag(xml, "title");

  var items = [];
  // RSS 的 <item>…</item>；Atom 的 <entry>…</entry>
  var blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (var i = 0; i < blocks.length; i++) {
    var b = blocks[i];
    var it = {
      title: xmlTag(b, "title"),
      link: xmlTag(b, "link"),
      date: xmlTag(b, "pubDate") || xmlTag(b, "updated") || xmlTag(b, "published"),
      desc: xmlTag(b, "description") || xmlTag(b, "summary") || xmlTag(b, "content")
    };
    // 摘要剥掉残留 HTML 标签，压成单行纯文本
    it.desc = it.desc.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    if (it.title || it.link) items.push(it);
  }
  return { title: feedTitle, items: items };
}

/** 组装本次请求（不发送），返回 {url, method, headers, body} 或 {error} */
/**
 * 读出用户配置的多套 API 条目。
 *
 * 存储由宿主 profiles 编辑器保证：{"active":"0","items":[{...},{...}]}。
 * 插件不解析 UI，只读这个字符串——字段名由 manifest 的 fields 声明决定。
 *
 * 【兼容旧配置】改版前是扁平的 endpoint/method/headers/bodyTemplate 四个单项，
 * 老用户升级后这些值还在存储里。这里把它们当成「唯一的第 0 条」，
 * 用户升级后不会突然发现地址空了要重填。
 */
function readApis(st) {
  var raw = st.apis;
  var list = [];
  var active = 0;
  if (raw) {
    try {
      var o = JSON.parse(raw);
      var arr = (o && o.items) || [];
      for (var i = 0; i < arr.length; i++) {
        var row = arr[i];
        if (!row || typeof row !== "object") continue;
        list.push({
          name: rtrim(row.name) || ("接口 " + (list.length + 1)),
          endpoint: rtrim(row.endpoint),
          method: rtrim(row.method || "GET").toUpperCase(),
          headers: row.headers == null ? "" : String(row.headers),
          bodyTemplate: row.bodyTemplate == null ? "" : String(row.bodyTemplate),
          // 解析配置逐条独立：每个接口返回的形状都不一样，全局一份必然互相踩。
          // 空串代表「这一条不取字段 / 不美化」，是合法值，所以不能用 || 兜默认。
          pickPath: row.pickPath == null ? "" : String(row.pickPath),
          pretty: row.pretty == null ? "true" : String(row.pretty),
          // 上屏模板：把取到的值做一次加工（如加书名号、只留前 N 字）。
          // 留空 = 原样上屏。
          commitTemplate: row.commitTemplate == null ? "" : String(row.commitTemplate)
        });
      }
      var a = parseInt(o && o.active, 10);
      if (a >= 0 && a < list.length) active = a;
    } catch (e) { /* 坏 JSON 当没配 */ }
  }
  // 旧扁平配置：只在没有任何 profile 时接过来，避免盖掉用户新配的
  if (list.length === 0 && rtrim(st.endpoint)) {
    list.push({
      name: "默认接口",
      endpoint: rtrim(st.endpoint),
      method: rtrim(st.method || "GET").toUpperCase(),
      headers: st.headers == null ? "" : String(st.headers),
      bodyTemplate: st.bodyTemplate == null ? "" : String(st.bodyTemplate),
      // 解析配置没有全局版留新版：pickPath/pretty 已彻底下移到每个接口条目。
      // 旧配置里那两个全局键即使还留在存储里也不会被读到——manifest 已不再声明它们，
      // 宿主下发的 settings 里就没有这两个键，读到的永远是 undefined。
      // 与其留着一段「读不到也可能有效」的迁移代码，不如让迁移只搬家请求侧字段，
      // 解析侧让用户在新版里按接口各填一次（旧值是全局一份，本来也无法判断该给哪条）。
      pickPath: "",
      pretty: "true",
      commitTemplate: ""
    });
  }
  return { list: list, active: active };
}

/**
 * 组装一次请求（不发送）。
 *
 * @param api   readApis 里的一个条目
 * @param st    全局设置（queryFromEditor / bodyFromEditor 等仍按全局生效）
 * @param editorText 输入框全文
 * @return {url, method, headers, body} 或 {error}
 */
/**
 * 模板变量替换：输入框文本直接变成请求里的变量。
 *
 * 【可用变量】（三处模板通用：地址、请求头、请求体）
 *   {text}       输入框全文原样替换（适合 URL 参数、JSON 字符串值外的位置）
 *   {text:json}  输入框全文转义成合法 JSON 字符串字面量（含引号与转义）——
 *                模板里写 "q":"{text:json}" 就能把任意文本安全塞进 JSON body
 *   {text:url}   URL 编码（适合把文本拼进 URL 路径/查询参数，中文会转 %E4…）
 *
 * 【为什么地址和请求头也要支持】只让 body 认变量时，「按输入框查词」这类接口
 * 只能靠 queryFromEditor 的固定 ?q= 追加，路径带参数的接口（如 /word/{text:url}）
 * 完全没法用。变量替换做在三处，模板能写在哪、文本就能流到哪。
 */
function applyVars(tpl, editorText) {
  var t = String(tpl == null ? "" : tpl);
  if (t.indexOf("{") < 0) return t;
  return t
    .split("{text:json}").join(jsonEscape(editorText))
    .split("{text:url}").join(encodeURIComponent(editorText))
    .split("{text}").join(editorText);
}
/** 请求头模板：变量替换后再解析 JSON（值里也能用 {text} / {text:url}） */
function headersOfTpl(raw, editorText) {
  return headersOf(applyVars(raw, editorText));
}
function buildRequest(api, st, editorText) {
  var url = rtrim(applyVars(api.endpoint, editorText));
  if (!url) return { error: "这个接口还没填地址。点插件设置 → 接口列表 → 编辑它。" };
  if (!/^https?:\/\//i.test(url)) return { error: "地址必须以 http:// 或 https:// 开头。" };
  var method = rtrim(api.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST" && method !== "PUT" && method !== "DELETE") {
    method = "GET";
  }
  var headers = headersOfTpl(api.headers, editorText);
  // 两套写法都会走到这里：按行写法报「某行缺冒号」比报「不是合法 JSON」有用得多
  if (headers === null) {
    return { error: "请求头写错了：一行一个「名称: 值」，中间要有英文冒号。\n例如 Content-Type: application/json" };
  }
  // 输入框内容**只从模板变量流入**，不做任何隐式追加。
  //
  // 【为什么删掉 queryFromEditor / bodyFromEditor 两个开关】它们会让「地址和模板都
  // 没写变量」的接口也自动带上输入框内容：一个查天气的接口，只因为用户在输入框里
  // 留了半句话，就会被追加 ?q=半句话；一个 POST 接口会被整段输入框顶掉 body。
  // 用户看不出是谁加的，只能以为接口坏了。
  // 现在的规则只有一条：**模板里写了 {text} 才会拼，写成什么样就发成什么样**。
  // 拼接方式完全归用户（{text} / {text:url} / {text:json}），插件不替他决定。
  var body;
  if (method === "GET" || method === "DELETE") {
    body = undefined;
  } else {
    var tpl = String(api.bodyTemplate == null ? "" : api.bodyTemplate);
    // 没模板就发空体：发一段猜的内容比什么都不发更糟
    body = rtrim(tpl) ? applyVars(tpl, editorText) : "";
  }
  return { url: url, method: method, headers: headers, body: body };
}
/** 请求摘要（一条 label，让用户发之前看清要打哪儿） */
function summaryLabel(req) {
  var line = req.method + " " + req.url;
  if (line.length > 120) line = line.slice(0, 117) + "…";
  return { text: line, commit: "" };
}

/**
 * 从响应中提取图片（base64 或 URL）。
 * 返回 {kind:"data", data, ext} | {kind:"url", url} | null。
 *
 * 【为什么不做万能猜测】只认两种确定性高的形态：
 *   1. base64 数据串：长 base64 且解码头是图片魔数（iVBOR=png、/9j/=jpg、R0lGOD=gif）
 *   2. 图片 URL：路径以图片扩展名结尾，或 URL 参数是常见图床形态
 * 其余一律当文本——误报比漏报更烦（用户点了「图片」却上屏一串乱码）。
 */
function detectImage(raw) {
  var s = String(raw == null ? "" : raw).replace(/^\s+|\s+$/g, "");
  if (!s) return null;

  // 纯 base64 串（允许 data URI 前缀）
  var m = s.match(/^(?:data:image\/(png|jpe?g|webp|gif);base64,)?([A-Za-z0-9+/=]{200,})$/);
  if (m) {
    var head = m[2].slice(0, 8);
    if (head.indexOf("iVBOR") === 0) return { kind: "data", data: m[2], ext: "png" };
    if (head.indexOf("/9j/") === 0) return { kind: "data", data: m[2], ext: "jpg" };
    if (head.indexOf("R0lGOD") === 0) return { kind: "data", data: m[2], ext: "gif" };
    if (head.indexOf("UklGR") === 0) return { kind: "data", data: m[2], ext: "png" };  /* webp → png：接收端不认 webp */
    // 前缀对不上图片魔数就不猜——base64 不一定是图
  }

  // data URI 中间被 JSON 转义（带 \n）也认
  if (s.indexOf("data:image/") === 0 && s.indexOf("base64,") > 0) {
    var b64 = s.slice(s.indexOf("base64,") + 7).replace(/\\n|\s/g, "");
    return { kind: "data", data: b64, ext: (s.match(/data:image\/(png|jpe?g|webp|gif)/) || [])[1] === "webp" ? "png" : ((s.match(/data:image\/(png|jpe?g|webp|gif)/) || [])[1] || "png") };
  }

  // 整个响应就是一个图片 URL
  if (/^https?:\/\/\S+\.(png|jpe?g|webp|gif)(\?\S*)?$/i.test(s)) {
    return { kind: "url", url: s };
  }
  return null;
}

/** 从 JSON 响应里找常见字段名的图片值（一层浅搜，不深递归） */
function findImageInJson(obj) {
  if (!obj || typeof obj !== "object") return null;
  var keys = ["image", "image_url", "imageUrl", "img", "url", "data", "b64_json", "thumbnail", "cover"];
  for (var i = 0; i < keys.length; i++) {
    var v = obj[keys[i]];
    if (typeof v !== "string" || !v) continue;
    var got = detectImage(v);
    if (got) return got;
  }
  // 数组浅搜一层（如 {data:[{url:...}]}）
  for (var k in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
    var arr = obj[k];
    if (Array.isArray(arr) && arr.length && typeof arr[0] === "object") {
      var got2 = findImageInJson(arr[0]);
      if (got2) return got2;
    }
  }
  return null;
}
function feedPanel(feed, resp) {
  var cells = [];
  var head = "HTTP " + resp.status + " · RSS/Atom" +
    (feed.title ? " · " + feed.title : "") + " · " + feed.items.length + " 条";
  cells.push({ text: head, commit: "" });
  var MAXI = feed.items.length > 30 ? 30 : feed.items.length;
  for (var i = 0; i < MAXI; i++) {
    var it = feed.items[i];
    var line = (i + 1) + ". " + it.title;
    if (it.date) line += "  (" + it.date.slice(0, 16) + ")";
    // 标题行：点按上屏「标题 + 链接」；再给一个「浏览器打开」的独立按钮
    cells.push({ text: line, commit: it.title + (it.link ? " " + tidyUrl(it.link) : ""), span: 1 });
    if (it.link) {
      cells.push({
        text: "↗ 打开",
        commit: OPEN_URL + it.link
      });
    }
    if (it.desc) {
      var d = it.desc.length > 120 ? it.desc.slice(0, 117) + "…" : it.desc;
      cells.push({ text: "　" + d, commit: it.desc });
    }
  }
  if (feed.items.length > MAXI) {
    cells.push({ text: "…其余 " + (feed.items.length - MAXI) + " 条未显示（面板一次最多 30 条）", commit: "" });
  }
  return {
    type: "tabs",
    tabs: [{ label: "订阅", body: { type: "grid", cols: 1, cells: cells } }]
  };
}

/** 图片结果面板：base64 走 imageData 直插通道，URL 走 imageUrl 下载预览通道 */
function imagePanel(img, resp, raw) {
  var head = "HTTP " + resp.status + " · 图片 (" + (img.ext || (img.kind === "url" ? "远程" : "?")) + ")";
  var cell;
  if (img.kind === "data") {
    cell = { imageData: img.data, imageExt: img.ext || "png", imageHeight: 210, commit: "" };
  } else {
    cell = { imageUrl: img.url, imageHeight: 210, commit: "" };
  }
  return {
    type: "tabs",
    tabs: [{
      label: "图片",
      body: {
        type: "grid", cols: 1, cells: [
          { text: head, commit: "" },
          cell,
          { text: "↑ 点按图片直插输入框", commit: "" },
          { text: "查看原始响应", commit: raw.length > 4000 ? raw.slice(0, 3997) + "…" : raw }
        ]
      }
    }]
  };
}

/**
 * 文字口令：在输入框里写一段 JSON，插件直接把它注册成接口配置。
 *
 * 【为什么是口令而不是设置页里的文本框】接口配置本质是「一堆规则」。
 * 规则这东西可能是别人写好发给你的、也可能是从旧设备搬来的，用户手上
 * 拿到的就是一段文本。让人开着设置页逐字抄进十个字段，是把存储格式当界面用。
 * 所以入口就在输入框：粘进去、点面板、成了。
 *
 * 【口令长什么样】
 *   #api {"name":"一言","endpoint":"https://...","pickPath":"hitokoto"}
 *   #api [{"name":"A","endpoint":"..."},{"name":"B","endpoint":"..."}]
 * 前缀 `#api` 是「我要建接口」的宣告。没有前缀就不动配置——
 * 输入框里的文本常常是正要发给别人的消息，不能看到花括号就当配置吃掉。
 */
var CMD_PREFIX = "#api";
var API_FIELDS = ["name", "endpoint", "method", "headers", "bodyTemplate",
                  "pickPath", "pretty", "commitTemplate"];
/**
 * 从输入框全文里认出证据口令。
 *
 * 返回 {kind:"none"} | {kind:"bad", reason} | {kind:"ok", items, append}
 *
 * append 由前缀后的 `+` 控制：
 *   #api {...}     覆盖（默认）
 *   #api + {...}   追加
 * 覆盖是默认的理由：口令最常用于「把这份配置装上」，不是「再加一条」。
 * 真要追加时明确写 `+`，比默认追加后惊讶地发现旧配置被清掉安全。
 */
function parseCmd(text) {
  var s = String(text == null ? "" : text);
  var at = s.indexOf(CMD_PREFIX);
  if (at < 0) return { kind: "none" };
  var rest = rtrim(s.slice(at + CMD_PREFIX.length));
  var append = false;
  if (rest.charAt(0) === "+") { append = true; rest = rtrim(rest.slice(1)); }
  if (!rest) return { kind: "bad", reason: "口令后面没有内容。写成： #api {\"name\":…,\"endpoint\":…}" };
  var obj = tryJsonLoose(rest);
  if (obj == null) {
    return { kind: "bad", reason: "口令后面不是合法的 JSON。检查引号、逗号，或换个空行重写。" };
  }
  // 两种形状：单条对象 / 对象数组 / {items:[...]}
  var arr;
  if (obj instanceof Array) arr = obj;
  else if (obj.items instanceof Array) arr = obj.items;
  else arr = [obj];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var row = arr[i];
    if (!row || typeof row !== "object") continue;
    var ep = rtrim(row.endpoint || row.url);
    if (!ep) continue;
    var item = {};
    for (var k = 0; k < API_FIELDS.length; k++) {
      var key = API_FIELDS[k];
      item[key] = row[key] == null ? "" : String(row[key]);
    }
    item.endpoint = ep;
    if (!rtrim(item.name)) item.name = "接口 " + (out.length + 1);
    if (!rtrim(item.method)) item.method = "GET";
    if (!rtrim(item.pretty)) item.pretty = "true";
    out.push(item);
  }
  if (!out.length) {
    return { kind: "bad", reason: "从句子里没读到带地址的接口。至少要有一个 endpoint（或 url）。" };
  }
  return { kind: "ok", items: out, append: append };
}
/**
 * 宽松解析：整段先试；不行就从第一个 { 或 [ 截到最后对应的括号。
 * 用户粘进来的常常是「配置如下：{…} 试试看」这种带前后语的话。
 */
function tryJsonLoose(s) {
  var direct = tryJson(s);
  if (direct != null) return direct;
  var cut = -1, close = "}";
  var iBrace = s.indexOf("{");
  var iBracket = s.indexOf("[");
  if (iBrace < 0 && iBracket < 0) return null;
  if (iBrace >= 0 && (iBracket < 0 || iBrace < iBracket)) { cut = iBrace; close = "}"; }
  else { cut = iBracket; close = "]"; }
  var end = s.lastIndexOf(close);
  if (end <= cut) return null;
  return tryJson(s.slice(cut, end + 1));
}
function tryJson(s) {
  try {
    var o = JSON.parse(s);
    return (o && typeof o === "object") ? o : null;
  } catch (e) { return null; }
}
/**
 * 把口令里的条目合进现有配置。
 *
 * 去重是「改名」不是「跳过」：口语令建配置常常就是要「两份几乎一样的，
 * 其中一份换个参数」。内容照收，只把名字改到不撞（重名 → 「xxx 2」）。
 */
/**
 * 接口的「身份指纹」：地址 + 方法 + 请求体 + 取值路径。
 *
 * 为什么不算名字：名字是给人看的标签，同一份配置在不同人手里叫法不同。
 * 为什么会算请求体而不算请求头：请求头里的 token/UA 常被换掉，
 * 换了 token 仍然是「同一个接口」；地址与方法一致、体一样，就是同一个调用。
 */
function apiFingerprint(a) {
  return [rtrim(a.endpoint).toLowerCase(), rtrim(a.method || "GET").toUpperCase(),
          rtrim(a.bodyTemplate), rtrim(a.pickPath)].join("\u0001");
}
/**
 * 把口令里的条目合进现有配置。
 *
 * 【两层去重，各管各的事】
 *   ① 内容判重：指纹（地址+方法+体+取值路径）已在配置里的，整条跳过。
 *      这是「重复粘一次口令」最常见的后果——不跳过的话，17 条配置粘两遍
 *      就变成 34 条，其中 17 条是同一样东西，列表直接变得没法看。
 *   ② 名字去重：指纹不同但名字撞了的，改名（重名 → 「xxx 2」）而不是丢掉。
 *      因为「两份几乎一样的、其中一份换个参数」是正常需求（同一个站点的
 *      两个分类、同一个翻译地址换目标语言），名字撞了不代表内容重复。
 *
 * 返回 {active, items, added, skipped}：added/skipped 让确认页能如实说
 * 「新增 N 条、跳过 M 条重复」，而不是把跳过的那几条也列出来让用户误以为都写进去了。
 */
function mergeApis(cfg, incoming, append) {
  var base = append ? cfg.list.concat([]) : [];
  var seen = {};
  var i;
  for (i = 0; i < base.length; i++) seen[apiFingerprint(base[i])] = true;

  var merged = base.concat([]);
  var added = 0;
  var skipped = 0;
  for (i = 0; i < incoming.length; i++) {
    var fp = apiFingerprint(incoming[i]);
    // 口令内部本身也可能有重复（拼了半天两段一样的），一并去掉
    if (seen[fp]) { skipped++; continue; }
    seen[fp] = true;
    merged.push(incoming[i]);
    added++;
  }

  var used = {};
  for (i = 0; i < merged.length; i++) {
    var want = rtrim(merged[i].name) || ("接口 " + (i + 1));
    var name = want;
    var n = 2;
    while (used[name]) { name = want + " " + n; n++; }
    used[name] = true;
    merged[i].name = name;
  }
  if (merged.length > 50) merged = merged.slice(0, 50);
  var active = append ? cfg.active : 0;
  if (!(active >= 0 && active < merged.length)) active = 0;
  return { active: active, items: merged, added: added, skipped: skipped };
}
/**
 * 口令确认页。
 *
 * 【为什么还要确认一次】口令是「一条指令」，不是「一次点击」。
 * 直接生效的话，输入框里那句 `#api {...}` 会连同后面的话一起被吃掉，
 * 而用户往往只是想先看看这串东西能建成什么。
 * 确认页把「要新建哪几条、叫什么名字、打哪个地址」先摆出来，
 * 点一下才写盘；写盘用的是最终名字，不会出现「预览一个名、写进去另一个名」。
 */
function cmdPanel(cfg, cmd) {
  if (cmd.kind === "bad") {
    return { type: "tabs", activeTab: "口令", tabs: [
      { label: "口令", body: { type: "grid", cols: 1, cells: [
        { text: "⚠ 口令没读懂：" + cmd.reason },
        { text: "写法：\n#api {\"name\":\"一言\",\"endpoint\":\"https://api.example.com/q\",\"pickPath\":\"hitokoto\"}\n\n多条就写成数组 [ {…}, {…} ]；追加到现有配置后面就在 #api 后加个 + 号。" },
        { text: "← 返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) }
      ] } }
    ] };
  }
  var merged = mergeApis(cfg, cmd.items, cmd.append);
  var payload = JSON.stringify({ active: String(merged.active), items: merged.items });
  var cells = [];

  // 全部重复：没什么可写的。这里不给「写入」按钮，
  // 因为点了也只会把一模一样的配置再写一遍——用户会以为又加了一层。
  if (merged.added === 0) {
    cells.push({ text: "口令里这 " + cmd.items.length + " 条，现有配置里都已经有了，不用重复添加。" });
    if (!cmd.append) {
      cells.push({ text: "覆盖式口令也一样：配置里已有的不会重复写进去。只想加新条目就再用 + 号发一次。" });
    }
    cells.push({ text: "← 返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) });
    return { type: "tabs", activeTab: "口令", tabs: [
      { label: "口令", body: { type: "grid", cols: 1, cells: cells } }
    ] };
  }

  var from = cmd.append ? cfg.list.length : 0;
  var head = (cmd.append ? "追加 " : "新建 ") + merged.added + " 条";
  if (merged.skipped > 0) head += "，跳过 " + merged.skipped + " 条重复的";
  head += "，写入后共 " + merged.items.length + " 条：";
  cells.push({ text: head });
  for (var i = from; i < merged.items.length; i++) {
    var a = merged.items[i];
    cells.push({ text: "· " + a.name + "\n" + a.method + " " + a.endpoint });
  }
  cells.push({
    text: "⤓ 写入 " + merged.items.length + " 条接口（点这一下就生效）",
    commit: SETTINGS_PREFIX + JSON.stringify({ set: [
      { key: "apis", value: payload }
    ] })
  });
  cells.push({ text: "← 不写，返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) });
  return { type: "tabs", activeTab: "口令", tabs: [
    { label: "口令", body: { type: "grid", cols: 1, cells: cells } }
  ] };
}

/* ═══════════════════════ 预置接口：面板流程 ═══════════════════════
 *
 * 【为什么预置单独一套流程，不复用「我的接口」那条路】
 * 用户接口是「一次请求 + 一次取字段」，形状统一，全走同一个结果页。
 * 预置里却什么形状都有：猫图是一条图 URL，热榜是二十条标题，音乐是
 * 「搜出列表 → 点一首再取播放地址」两步，MCP 是「列工具 → 调工具」两步。
 * 硬塞进同一个结果页只能靠 pickPath 拼字符串，用户看到的是一坨 JSON。
 * 所以按 panel 字段分派到各自的渲染器，各管各的形状。
 *
 * 【预置一个字节都不读输入框正文】
 * 用户接口靠 {text} 把输入框内容送进请求；预置只用「点命令后面那一截」(arg)。
 * 理由很实际：输入框里那几十个字往往正是要发给别人的消息，把它们拼进
 * 猫图接口的 URL 只会更糟。搜歌搜脚本确实需要关键词，那就明写在别名后面：
 * `.music 周杰伦`。
 */

/* ─────────── 通用小件 ─────────── */

/** 一次点击的令牌。
 *
 *  【为什么必须有】netResponses 是**累积**的（宿主 mergeNetResponses 只追加）。
 *  面板第二次渲染时，历史里已经躺着一条 id 相同的响应，用 id 判断「有没有收到」
 *  就永远为真——第二次点「再来一张」会立刻显示上一张图，请求根本发不出去。
 *  令牌由**点击那一刻**生成并写进 commit，渲染时从 ctx.action 读回：
 *  同一轮里稳定，跨轮次不同。 */
function newTok() { return String(Math.floor(Math.random() * 1000000000)); }

/** 读回令牌。没有（第一次由输入框里的点命令触发）就用 "0"，仍是个稳定的键 */
function tokOf(act) {
  var q = act && act.q != null ? String(act.q) : "";
  return q || "0";
}

/** 动作 JSON：令牌统一在这里补，免得每个 commit 各写一遍 */
function actWith(o) {
  var c = {};
  for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; }
  c.q = newTok();
  return ACTION_SEND + JSON.stringify(c);
}

/** 「只改显示、不发请求」的动作：**沿用当前令牌**。
 *
 *  【为什么需要】
 *  令牌是「这一轮点击」的标识，换令牌就等于宣告「上一批响应作废、重新要数据」。
 *  于是「把条数从 10 改成 20」这种纯本地裁剪的按钮，一旦用 actWith 就会
 *  触发一次真网络请求——用户只是想把列表多看几条，却付了一次往返。
 *
 *  这里沿用 tokOf(act)（当前轮的令牌），渲染时 findResp 立刻命中已有响应，
 *  面板直接用同一份数据重绘，一个包都不发。
 *
 *  【只能用于「不改变请求 URL」的参数】条数、显示密度这类纯裁剪参数可以用；
 *  分类、曲库、尺寸这些会进 URL 的必须重新请求，走 optsPanel 让用户明确确认。
 */
function actKeep(o, act) {
  var c = {};
  for (var k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; }
  c.q = tokOf(act);
  return ACTION_SEND + JSON.stringify(c);
}

/** 取**最后一条**同 id 响应。
 *
 *  累积数组里最新的那个才是本轮的；取第一条等于永远读上次的缓存。 */
function findResp(list, id) {
  var hit = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === id) hit = list[i];
  }
  return hit;
}

/** 最近一条 id 以 prefix 开头的响应（MCP 回查 tools/list 用） */
function latestByPrefix(list, prefix) {
  var hit = null;
  for (var i = 0; i < list.length; i++) {
    var id = list[i] && list[i].id != null ? String(list[i].id) : "";
    if (id.indexOf(prefix) === 0) hit = list[i];
  }
  return hit;
}

function netOne(req) { return { type: "net", requests: [req] }; }
/* 并发发多条请求：面板下次渲染时 findResp 各按自己的 id 取。 */
function netMany(reqs) { return { type: "net", requests: reqs }; }

function reqOf(id, url, method, headers, body) {
  var o = { id: id, url: url, method: method || "GET" };
  if (headers) o.headers = headers;
  if (body != null) o.body = body;
  return o;
}



function plainHeaders() { return { "User-Agent": UA }; }

/** MCP 的请求头：Accept 必须同时声明 json 与 event-stream，
 *  少了 event-stream 会被 streamable HTTP 端点拒（406）。 */
function jsonHeaders() {
  return {
    "User-Agent": UA,
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream"
  };
}

/**
 * 读回当前选中参数。
 *
 * 每个参数的默认值就是 opts 里第一项，所以「没选过」和「选了第一项」
 * 是同一个状态，不需要额外记忆。
 */
function optsOf(p, act) {
  var chosen = {};
  var raw = act && act.opts != null ? String(act.opts) : "";
  if (raw) {
    try {
      var j = JSON.parse(raw);
      if (j && typeof j === "object") chosen = j;
    } catch (e) { /* 坏值当没选 */ }
  }
  var list = p.params || [];
  for (var i = 0; i < list.length; i++) {
    var pm = list[i];
    var v = chosen[pm.key];
    var ok = false;
    for (var k = 0; k < pm.opts.length; k++) {
      if (pm.opts[k][0] === v) { ok = true; break; }
    }
    if (!ok) chosen[pm.key] = pm.opts[0][0];
  }
  return chosen;
}

/** 音乐接口的头：官方接口不带 Referer 会被当成爬虫，回空 body。 */
function musicHeaders() {
  return { "User-Agent": UA, "Referer": u(_P.musicref) };
}

/**
 * 纯文本接口的头。
 *
 * 【UA 不能用浏览器串】wttr.in 看到浏览器 UA 会以为你要的是网页，
 * 回一整页 HTML；只有像 curl 这样的客户端 UA 才给 format=3 的那一行文本。
 * 所以走 textPanel 的接口统一拟一个简单客户端 UA。
 */
function textHeaders() {
  return { "User-Agent": "curl/8.5.0" };
}

/** 预置地址里的参数替换（arg = 点命令后面那一截，如 `.music 周杰伦`） */
function presetUrl(p, arg, limit, chosen) {
  var a = arg == null ? "" : String(arg);
  var lim = limit == null ? "" : String(limit);
  var c = chosen || {};

  // 标签在这家是**路径**而不是查询串，空标签时整段去掉（否则 404）。
  // 空标签时整段去掉，不能留 /cat/?json=true（实测 404）。
  var tag = c.tag == null ? "" : String(c.tag);
  var tagPath = tag ? "/" + encodeURIComponent(tag) : "";

  /* 【{randSeed} = 有词用词，没词抽一个随机 seed】picsum 的 /seed/<x>/ 路径在 x 为空时
     会把空串当成同一个固定种子——用户留空想「纯随机」，结果每次都是同一张图。
     所以留空时现抽一个数字，让每次请求都落到不同的 seed 上。 */
  var randSeed = a ? encodeURIComponent(a) : String(Math.floor(Math.random() * 1000000));
  var url = rtrim(String(p.endpoint || "")
    .split("{tagPath}").join(tagPath)
    .split("{randSeed}").join(randSeed)
    .split("{arg:json}").join(jsonEscape(a))
    .split("{arg:url}").join(encodeURIComponent(a))
    .split("{arg}").join(a)
    .split("{limit}").join(lim));

  /* 【{键} 通用替换】参数除了拼查询串，也可以直接写进地址里。
   * 一言的分类就是这样：endpoint 里写 `&c={cat}`，参数按钮换的是 c 的值。
   * 这样「同一个位置换值」就不必塞成 `?c=i`，也不会因为 q 为空被跳过。
   * 放在 arg 替换之后，避免参数值里恰好含有 {arg} 时被二次替换。 */
  var list0 = p.params || [];
  for (var t = 0; t < list0.length; t++) {
    var pv = list0[t];
    var val = c[pv.key];
    if (val == null) val = "";
    url = url.split("{" + pv.key + "}").join(encodeURIComponent(String(val)));
  }

  // 其余参数一律拼进查询串；值为空串表示「用接口默认」，直接不发这个键
  var list = p.params || [];
  for (var i = 0; i < list.length; i++) {
    var pm = list[i];
    if (!pm.q) continue;               // 走路径的参数（tag）不拼查询串
    var v = c[pm.key];
    if (v == null || v === "") continue;
    url += (url.indexOf("?") >= 0 ? "&" : "?") + pm.q + "=" + encodeURIComponent(String(v));
  }
  return url;
}

/**
 * 条数：动作里带的优先，其次预置默认，最后兜底 30。
 *
 * 【为什么放在面板里而不是写成参数语法】`.news weibo 10` 看着自然，
 * 但 `.music 王菲 匆匆那年` 里那个「那年」也会被数成条数吗？一旦允许
 * 「空格 + 数字」，搜索词本身就可能是数字（`.music 1989`）。所以条数
 * 走面板按钮，不走输入框：按钮点一下就是明确的一个数，没有歧义。
 */
function limitOf(act, p, dflt) {
  var raw = act && act.limit != null ? String(act.limit) : "";
  var n = parseInt(raw, 10);
  if (!(n > 0)) n = parseInt(p && p.defaultLimit, 10);
  if (!(n > 0)) n = dflt;
  if (n < 5 && !(p && p.multi)) n = 5;
  if (n < 1) n = 1;
  var cap = parseInt(p && p.maxLimit, 10);
  if (!(cap > 0)) cap = 50;
  if (n > cap) n = cap;
  return n;
}

/** 条数切换按钮：10 → 20 → 30 → 10，标签上直接写现在的数。
 *
 *  【act】必须传入当前轮的 act：条数走 actKeep 沿用旧令牌，
 *  不传就拿不到令牌，会退化成「换新令牌 → 重新请求」。 */
function limitCycle(p, arg, cur, extra, act) {
  var nxt = cur >= 30 ? 10 : (cur >= 20 ? 30 : 20);
  var o = { p: p.key, arg: arg, limit: nxt };
  if (extra) {
    for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) o[k] = extra[k]; }
  }
  // 条数只是「少看几条/多看几条」，接口一次给多少条是固定的，本地裁剪即可。
  // 所以这里沿用当前令牌【不重新请求】——findResp 命中同一份数据，
  // 面板按新条数重绘一遍就完事。
  return { text: "条数 " + cur + " ▸", commit: actKeep(o, act) };
}

/**
 * 参数按钮：每个参数一个按钮，点一下就轮到下一个可选值。
 *
 * 【为什么是「轮换」而不是「摊开」】猫图有三个参数（张数/尺寸/格式），
 * 摊开就是十几个按钮，把结果图挤到屏幕外。轮换每个参数占一格，
 * 按钮文字直接写「尺寸：小」，当前值一眼可见，点错也只要再点两下。
 *
 * 【关键：点参数不发请求，只改选择】
 *
 *  旧实现用 actWith 写 commit，每点一次参数就换一个新令牌 —— 新令牌意味着
 *  「上一批响应不认了，重新要」，于是 findResp 落空、立刻又发一次请求。
 *  用户想「先把尺寸从小改成大、再改格式，最后看结果」，却每改一项都跑一趟网络：
 *  一分钟内连点三项 = 三次请求，前两次的结果全白扔。更糟的是分类参数
 *  （cats/fl）会让每点一次都拉一张新图，页面不停跳。
 *
 *  现在：点参数只记进 act.opts，沿用当前令牌（actKeep）→ 不产生新请求；
 *  面板会显示「待查询」状态，由用户点那颗明确的「查询」按钮（reqCell）才发。
 *  这样「先配好、再发一次」成了唯一路径，也顺带省下一半以上的流量。
 *
 * @param p       预置接口
 * @param arg     参数（搜歌关键词等）
 * @param cur     当前条数
 * @param chosen  当前已选参数（optsOf 的结果）
 * @param act     当前轮动作（取令牌用，必传）
 */
function paramCells(p, arg, cur, chosen, act) {
  var out = [];
  var list = p.params || [];
  for (var i = 0; i < list.length; i++) {
    var pm = list[i];
    var at = 0;
    for (var k = 0; k < pm.opts.length; k++) {
      if (pm.opts[k][0] === chosen[pm.key]) { at = k; break; }
    }
    var next = pm.opts[(at + 1) % pm.opts.length];
    var nc = {};
    for (var kk in chosen) {
      if (Object.prototype.hasOwnProperty.call(chosen, kk)) nc[kk] = chosen[kk];
    }
    nc[pm.key] = next[0];
    // 只改选择：令牌沿用当前的，所以渲染时不会触发新请求
    var o = { p: p.key, arg: arg, limit: cur, opts: JSON.stringify(nc), pick: 1 };
    out.push({ text: pm.label + "：" + pm.opts[at][1] + " ▸", commit: actKeep(o, act) });
  }
  return out;
}

/**
 * 「查询」按钮：把当前所有选择真正发出去。
 *
 * 这是参数面板里**唯一**会发请求的格子。上面的参数按钮只改选择，
 * 用户全部配好之后点这里，才换新令牌去要数据。
 *
 * @param hint 可选的差异提示，如「尺寸：大 · 格式：PNG」
 */
function reqCell(p, arg, lim, chosen, act, hint) {
  var o = { p: p.key, arg: arg, limit: lim };
  if (p.params && p.params.length) o.opts = JSON.stringify(chosen);
  /* 【go:1 = 这是「我确认了，去发」】不能只靠新令牌区分。
   *
   *  光换令牌还不够：首帧与查询页在渲染时都处于"没有响应"状态，
   *  若只看 !r 就回准备页，用户点了查询也永远发不出去（新令牌同样 !r）。
   *  所以要一个显式的「用户已确认」标记，渲染时据此决定是停在选择页、
   *  还是真的发请求。参数按钮带 pick:1（只改选择），查询按钮带 go:1（发）。
   */
  o.go = 1;
  var label = "查询";
  if (hint) label += "（" + hint + "）";
  return { text: label + " ▸", commit: actWith(o) };
}

/** 把 chosen 拼成「尺寸：大 · 格式：PNG」这样的一行，用于确认页/查询按钮 */
function chosenBrief(p, chosen) {
  var list = p.params || [];
  var parts = [];
  for (var i = 0; i < list.length; i++) {
    var pm = list[i];
    var v = chosen[pm.key];
    for (var k = 0; k < pm.opts.length; k++) {
      if (pm.opts[k][0] === v) {
        // 默认值不必念出来，只列出改过的
        if (k > 0) parts.push(pm.label + "：" + pm.opts[k][1]);
        break;
      }
    }
  }
  return parts.join(" · ");
}

/** URL 里的空格与中文按 UTF-8 编码。
 *
 *  图床给的地址形如 `…/白银81 – 军阀夫人/01.jpg`，
 *  HttpURLConnection 见到空格会直接抛 IllegalArgumentException。
 *  已编码的 %XX 都是 ASCII，这个正则不动它们，所以重复调用是安全的。 */
function safeUrl(u) {
  var s = String(u == null ? "" : u).replace(/^\s+|\s+$/g, "");
  if (!s) return s;
  return s.replace(/[^\x21-\x7E]/g, function (ch) {
    try { return encodeURIComponent(ch); } catch (e) { return ch; }
  });
}

/* ─────────── 上屏链接的净化与转码 ─────────── */

/* 【为什么这件事必须由本插件自己做】
 *
 * 热榜、RSS、脚本商店这几个面板的上屏字符串是**本插件拼出来的**
 * （标题 + 链接）。宿主只负责把这段字打进输入框，它不认识「哪个参数是
 * 追踪参数」，也不该替某个插件猜。用户复制走的是我们给的那串原文——
 * 脏数据从哪来，就得从哪清。
 *
 * 早先的实现是 commit: title + " " + url 直接上屏，于是微博热榜发给别人的
 * 每条都是
 *   https://…/weibo?q=%E7%94%98%E8%82%83…&band_rank=27&Refer=top
 * —— 一屏乱码般的 %XX，外加三个只说明「我是从热榜第 27 位点进来的」
 * 的参数。这里补上两步：先转码成可读中文，再剥掉来源标记。
 */

/** 只用来标记「从哪来」的参数，删掉链接照旧能打开 */
var TRACK_KEY_PATTERNS = [
  /^utm_/, /^mtm_/, /^pk_/, /^ga_/, /^hsa_/, /^spm/, /^scm$/,
  /^fbclid$/i, /^gclid$/i, /^msclkid$/i, /^yclid$/i, /^dclid$/i,
  /^igshid$/i, /^ref$/i, /^ref_/i, /^refer$/i, /^referer$/i, /^referrer$/i
];

/** 站点专属的来源参数：键名太普通（t / c / s），不敢进全局表，
 *  只在这个域下生效。微博热榜链接的尾巴就是这个形状：
 *  ?q=…&t=31&band_rank=27&Refer=top */
function siteTrackKeys(host) {
  var h = String(host || "").toLowerCase();
  if (/(^|\.)weibo\.(com|cn)$/.test(h)) {
    return { t: 1, band_rank: 1, refer: 1, c: 1, isnew: 1, sudaref: 1 };
  }
  return {};
}

function hostOfUrl(u) {
  var m = /^https?:\/\/([^\/?#]+)/i.exec(String(u == null ? "" : u));
  return m ? m[1] : "";
}

/** 一段连续 %XX 全量解码。
 *
 *  【为什么不保留 %23 %26 %3D】
 *  这一串是给人看的：上屏到输入框、复制发出去。看到 `q=%23%E7%94%98%E8%82%83…%23`
 *  等于让收的人猜这串码是什么。所以一律换成真字符——
 *  `%23` → `#`、`%26` → `&`、`中文` → 中文。
 *
 *  代价是解码后字面 `#` 会被浏览器当成锚点、字面 `&` 会被当成新参数。
 *  这是接受了的：面板里「↗」那一格用的是**原始地址**（OPEN_URL + 原 url），
 *  点开照样能正确打开；这份净化文本只负责「看得懂、发得出去」。
 *  也正因为如此，剥追踪参数必须发生在解码**之前**（在原编码上切分 &
 *  才可靠），顺序一旦反过来，解出来的 `&` 会被当成新参数。 */
function decodeRunFull(seq) {
  var out = "", buf = "", trips = 0;
  for (var k = 0; k < seq.length; k += 3) {
    buf += seq.substr(k, 3);
    trips++;
    var ch = null;
    try { ch = decodeURIComponent(buf); } catch (e) { ch = null; }
    if (ch !== null) {
      out += ch;
      buf = "";
      trips = 0;
    } else if (trips >= 4) {
      // 四字节还凑不成合法字符 = 非法序列（截断的 UTF-8 / GBK），
      // 吐出头一个继续，别让后面本来合法的字符一起喂死
      out += buf.substr(0, 3);
      buf = buf.substring(3);
      trips--;
    }
  }
  return out + buf;
}

/** 把 URL 里的 %XX 全部转成可读字符 */
function decodeUrlReadable(url) {
  if (url.indexOf('%') < 0) return url;
  var out = "";
  var i = 0;
  while (i < url.length) {
    if (url.charAt(i) !== '%' || !/^[0-9A-Fa-f]{2}$/.test(url.substr(i + 1, 2))) {
      out += url.charAt(i);
      i++;
      continue;
    }
    var j = i, seq = "";
    while (j < url.length && url.charAt(j) === '%' && /^[0-9A-Fa-f]{2}$/.test(url.substr(j + 1, 2))) {
      seq += url.substr(j, 3);
      j += 3;
    }
    out += decodeRunFull(seq);
    i = j;
  }
  return out;
}

/** 剥掉追踪参数；一个都不剩时连问号一起去掉 */
function stripTrackParams(url) {
  var q = url.indexOf('?');
  if (q < 0) return url;
  var base = url.substring(0, q);
  var rest = url.substring(q + 1);
  var fragIdx = rest.indexOf('#');
  var frag = fragIdx >= 0 ? rest.substring(fragIdx) : "";
  var query = fragIdx >= 0 ? rest.substring(0, fragIdx) : rest;
  var parts = query.split('&');
  var site = siteTrackKeys(hostOfUrl(url));
  var kept = [];
  for (var i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    var eq = parts[i].indexOf('=');
    var key = eq >= 0 ? parts[i].substring(0, eq) : parts[i];
    if (site[key.toLowerCase()]) continue;
    var hit = false;
    for (var p = 0; p < TRACK_KEY_PATTERNS.length; p++) {
      if (TRACK_KEY_PATTERNS[p].test(key)) { hit = true; break; }
    }
    if (!hit) kept.push(parts[i]);
  }
  if (kept.length === parts.length) return url;
  return base + (kept.length ? '?' + kept.join('&') : '') + frag;
}

/** 上屏 / 复制的链接：先转码再净化。非 http 的（纯文本、裸域名）原样返回。
 *
 *  只处理「整段就是一个链接」的情形：文本里只要出现空白（空格、换行），
 *  说明它是"标题 + 链接"或者一段话，不是链接本身，原样放行——
 *  否则一条多行文本会被按查询串切开重组，把用户正文改坏。
 *  需要拼链接的地方（热榜/RSS）都在调用方单独对 url 变量调本函数。 */
function tidyUrl(url) {
  var u = rtrim(url);
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) return u;
  if (/\s/.test(u)) return u;
  // 【顺序不能反：先剥参数，再解码】
  // 剥参数要在**原编码串**上按 & 切分。若先解码，链接里那些 %26 会变成字面 &
  // 被当成分隔符，参数边界就错了——该剥的剥不掉，该留的反而被切碎。
  return decodeUrlReadable(stripTrackParams(u));
}

/** 预置的分组：面板里按组摆，一排到底会看不出哪些是一类 */
function groupOf(p) {
  if (p.group) return p.group;
  if (p.panel === "image") return "图片";
  if (p.panel === "news") return "资讯";
  if (p.panel === "music") return "音乐";
  if (p.panel === "script") return "脚本";
  if (p.panel === "mcp") return "工具";
  /* 纯文本面板按性质再分一次：一言/哲言/冷知识/建议这类是「一句」，
   * 天气/翻译是「有用」，混在一页会显得杂。 */
  if (p.panel === "text") {
    var k = String(p.key || "");
    if (k === "weather" || k === "tr" || k === "tre") return "实用";
    return "一句";
  }
  return "其他";
}

/* ─────────── 提示 / 错误页 ─────────── */

function backCell() { return { text: "← 回主页", commit: actWith({ back: 1 }) }; }

function hintPanel(title, lines) {
  var cells = [{ text: title, commit: "" }];
  var arr = lines || [];
  for (var i = 0; i < arr.length; i++) cells.push({ text: arr[i], commit: "" });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "提示", body: { type: "grid", cols: 1, cells: cells } }] };
}

/** 网络失败的统一说明页。
 *
 *  宿主的 NetForwarder 已经把人话写进 code/hint 了（"quota exceeded"、
 *  "net disabled for plugin"…），插件再猜一遍只会更差，所以原样摆出来。 */
function errPanel(to, r, p) {
  var cells = [{ text: "⚠ " + to, commit: "" }];
  if (p && p.name) cells.push({ text: p.name, commit: "" });
  if (r) {
    var line = "status " + r.status;
    if (r.code) line += " · " + r.code;
    cells.push({ text: line, commit: "" });
    if (r.error) cells.push({ text: String(r.error), commit: "" });
    if (r.hint) cells.push({ text: String(r.hint), commit: "" });
    var body = r.body == null ? "" : String(r.body);
    if (body) cells.push({
      text: body.length > 600 ? body.slice(0, 597) + "…" : body,
      commit: body
    });
  }
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "出错", body: { type: "grid", cols: 1, cells: cells } }] };
}

/* ─────────── 图片 ─────────── */

/** 从图片接口的响应里取图地址：先按 pickPath，再退回通用探测。 */
function imageUrlOf(raw, pickPath) {
  var pick = rtrim(pickPath);
  if (pick) {
    try {
      var got = pickByPath(JSON.parse(raw), pick);
      if (typeof got === "string" && got) return safeUrl(got);
      if (got && typeof got === "object") {
        var inner = findImageInJson(got);
        if (inner && inner.kind === "url") return safeUrl(inner.url);
      }
    } catch (e) { /* 非 JSON：落到下面的通用探测 */ }
  }
  var d = detectImage(raw);
  if (d && d.kind === "url") return safeUrl(d.url);
  try {
    var f = findImageInJson(JSON.parse(raw));
    if (f && f.kind === "url") return safeUrl(f.url);
  } catch (e2) { /* not json */ }
  return "";
}

/**
 * 一次响应里能拿到几张图。
 *
 * 【顺序很重要】先看「根就是数组」，再看 pickPath。
 *  有的图床回的是 [{url:...},{url:...}]，而 pickPath 写的是
 * `0.url`——它的意思是「数组第 0 个的 url」，只能取到一张。若先按 pickPath
 * 取，用户选了 3 张也只看到 1 张，参数等于白点。所以数组优先：
 * 根是数组就逐项找图，pickPath 只在「结构不是数组」时才用于定位。
 */
function imageListOf(raw, pickPath) {
  var root = null;
  try { root = JSON.parse(raw); } catch (e) { root = null; }

  if (root instanceof Array) {
    var out = [];
    for (var i = 0; i < root.length; i++) {
      var u = "";
      if (typeof root[i] === "string") u = safeUrl(root[i]);
      else {
        var inner = findImageInJson(root[i]);
        if (inner && inner.kind === "url") u = safeUrl(inner.url);
      }
      if (u) out.push(u);
    }
    if (out.length) return out;
  }

  var pick = rtrim(pickPath);
  if (pick && root) {
    var got = pickByPath(root, pick);
    if (got instanceof Array) {
      var arr = [];
      for (var j = 0; j < got.length; j++) {
        var v = "";
        if (typeof got[j] === "string") v = safeUrl(got[j]);
        else {
          var iv = findImageInJson(got[j]);
          if (iv && iv.kind === "url") v = safeUrl(iv.url);
        }
        if (v) arr.push(v);
      }
      if (arr.length) return arr;
    }
  }

  var one = imageUrlOf(raw, pickPath);
  return one ? [one] : [];
}

function imageFlow(p, arg, act, nr) {
  var tok = tokOf(act);
  var rid = "r" + tok;
  var chosen = optsOf(p, act);
  var lim = limitOf(act, p, 1);
  var r = findResp(nr, rid);

  /* 【有参数的面板：第一屏只给选择，一个包都不发】
   *
   * 图片接口的参数（分类/尺寸/格式/张数）会进 URL，改一次就是另一个请求。
   * 旧实现在没有响应时直接拿默认参数把请求发出去，于是用户一进「COS（喵糖映画）」
   * 就已经拉了一张「随机」图——他还没说要哪一类呢。等他把分类改成 JK，
   * 又拉一张；再改性感，再拉一张。他想看的 JK 那张，中间被两张白拉的图挤掉了。
   *
   * 现在：带 params 的接口首帧进「准备页」（optsPanel），把可选项摆出来，
   * 用户配好点「查询」才发第一个请求。无参数接口（原神/白丝/JK 那几个固定地址）
   * 没有可配项，保持「进来就取一张」——它们没什么好选的，多一屏反而碍事。
   */
  /* 【准备页 vs 真发：靠 act.go 区分】
   *
   *  !r（还没有响应）有两种情况，必须分开：
   *    ① 刚进来，用户还没配参数        → 停在 optsPanel，不发
   *    ② 用户点了「查询」             → 立刻发
   *  两者都满足 !r，只靠这一点分不出来。act.go 是「查询」按钮专用的确认标记
   *  （见 reqCell），有它才放行。参数按钮带的是 pick:1，因此点参数只会重绘。 */
  if (!r && !act.go && p.params && p.params.length) {
    return optsPanel(p, arg, lim, chosen, act);
  }

  if (!r) {
    // 张数参数其实已经在 URL 里（limit=3 就是三张），所以这里不再自己拼 limit
    var url = presetUrl(p, arg, lim, chosen);
    if (!/^https?:\/\//i.test(url)) {
      return hintPanel("⚠ 这个预置的地址不对", [url || "(空)"]);
    }
    return netOne(reqOf(rid, url, "GET", plainHeaders()));
  }
  if (r.status !== 200) return errPanel("接口没回成功（HTTP " + r.status + "）", r, p);

  var raw = r.body == null ? "" : String(r.body);

  // 【二进制图床走另一条通道】有的图床直接 302 到图片字节，
  // 宿主把 image/* 响应转成 data URI 回喂。这类不能当 URL 显示（imageUrl
  // 只认 http/https），要走 imageData：base64 已经在手上，直接落盘上屏。
  var dataUri = raw.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (dataUri) {
    var ext = dataUri[1].toLowerCase().replace("jpeg", "jpg");
    if (!/^(png|jpg|gif)$/.test(ext)) ext = "png";  /* webp 也归 png */
    var cellsD = [
      { text: p.name + " · 点图片直插原图", commit: "", span: 2 },
      { imageData: dataUri[2].replace(/\s/g, ""), imageExt: ext, imageHeight: 220, span: 2 }
    ];
    var pmD = paramCells(p, arg, lim, chosen, act);
    for (var jd = 0; jd < pmD.length; jd++) {
      if (jd === 0) pmD[jd].span = 2;
      cellsD.push(pmD[jd]);
    }
    // 参数全选完，这里才发下一次请求
    if (pmD.length) cellsD.push(reqCell(p, arg, lim, chosen, act, chosenBrief(p, chosen)));
    cellsD.push({ text: "↻ 再来一张", commit: actWith({ p: p.key, arg: arg, opts: JSON.stringify(chosen) }) });
    cellsD.push(backCell());
    return { type: "tabs", tabs: [{ label: "图片", body: { type: "grid", cols: 2, cells: cellsD } }] };
  }

  var imgs = imageListOf(raw, p.pickPath);
  if (!imgs.length) {
    return hintPanel("⚠ 没从这个接口认出图片地址", [
      p.name + " 这次返回的不是图片。",
      raw.length > 500 ? raw.slice(0, 497) + "…" : raw
    ]);
  }

  var cells = [];
  var head = p.name;
  if (imgs.length > 1) head += " · " + imgs.length + " 张";
  else head += " · 点图片直插原图";
  cells.push({ text: head, commit: "", span: 2 });

  for (var i = 0; i < imgs.length; i++) {
    // 不填 commit：默认走 IMAGE_URL 通道（宿主下载 → 落盘 → 直插输入框）
    cells.push(imgs.length > 1
      ? { imageUrl: imgs[i], imageHeight: 150 }
      : { imageUrl: imgs[i], imageHeight: 220, span: 2 });
  }

  var pm = paramCells(p, arg, lim, chosen, act);
  for (var j = 0; j < pm.length; j++) {
    if (j === 0) pm[j].span = 2;   // 第一个参数占满一行，第二个起并排
    cells.push(pm[j]);
  }
  // 参数配好之后，真正去要图的就是这一格（参数按钮本身不发请求）
  if (pm.length) cells.push(reqCell(p, arg, lim, chosen, act, chosenBrief(p, chosen)));

  cells.push({ text: "↻ 再来一张", commit: actWith({ p: p.key, arg: arg, opts: JSON.stringify(chosen) }) });
  if (imgs[0]) cells.push({ text: "↗ 打开原图", commit: OPEN_URL + imgs[0] });
  if (imgs[0]) cells.push({ text: "📋 复制地址", commit: CLIP + imgs[0] });
  if (imgs.length > 1) {
    /* 【多地址必须走剪贴板】一条地址就是一行，三张图就是三行 URL。
     * 上屏会把这段话塞进输入框，用户还得全选再复制一遍；直接用剪贴板通道，
     * 点一下就能切到聊天窗粘出去。 */
    cells.push({ text: "📋 复制全部 " + imgs.length + " 条地址", commit: CLIP + imgs.join("\n") });
  }
  cells.push(backCell());

  return { type: "tabs", tabs: [{ label: "图片", body: { type: "grid", cols: 2, cells: cells } }] };
}

/**
 * 带参数接口的「准备页」：只摆参数和一颗「查询」，不发任何请求。
 *
 * 存在的意义是把「选」和「发」两个动作分开。用户可以在这一页慢慢轮换
 * 分类/尺寸/格式，每点一次只是面板重绘（令牌不变），不会产生网络请求。
 */
function optsPanel(p, arg, lim, chosen, act) {
  var cells = [
    {
      text: p.name + "\n选好参数再点「查询」——现在不会发请求",
      commit: "", span: 2
    }
  ];

  var pm = paramCells(p, arg, lim, chosen, act);
  for (var i = 0; i < pm.length; i++) {
    if (i === 0) pm[i].span = 2;
    cells.push(pm[i]);
  }

  // 参数多于一个时，把当前组合念一遍，免得用户不知道点了些什么
  if (p.params.length > 1) {
    var brief = chosenBrief(p, chosen);
    cells.push({
      text: brief ? "当前：" + brief : "当前：全部默认",
      commit: "", span: 2
    });
  }

  var q = reqCell(p, arg, lim, chosen, act, "");
  q.span = 2;
  cells.push(q);

  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: p.name, body: { type: "grid", cols: 2, cells: cells } }] };
}

/* ─────────── 资讯热榜 ─────────── */

/** 实测可用的源（2026-12 复测）。
 *  36kr / jianshu 仍回 500，故不收录；douyin 间歇 500，留着但会说清失败原因。
 *  另外这站对请求头敏感，只带 UA 不带 Referer 可能被当成盗链——两个都要给，
 *  见 newsHeaders()。 */
var NEWS_SOURCES = [
  { id: "zhihu", name: "知乎热榜" },
  { id: "weibo", name: "微博热搜" },
  { id: "baidu", name: "百度热搜" },
  { id: "toutiao", name: "今日头条" },
  { id: "ithome", name: "IT 之家" },
  { id: "v2ex", name: "V2EX 热议" },
  { id: "github-trending-today", name: "GitHub 趋势" },
  { id: "douyin", name: "抖音热点", flaky: true }
];

function newsSourceOf(id) {
  for (var i = 0; i < NEWS_SOURCES.length; i++) {
    if (NEWS_SOURCES[i].id === id) return NEWS_SOURCES[i];
  }
  return null;
}

/** 热榜站的头：这站对空 UA / 无 Referer 一律 403，
 *  只带 UA 不带 Referer 也可能被当成盗链，两个一起给最稳。 */
function newsHeaders() {
  return { "User-Agent": UA, "Referer": u(_P.newsref) };
}

function newsSourcePanel() {
  var cells = [{ text: "选一个源（也可以直接敲 .news weibo）", commit: "", span: 2 }];
  for (var i = 0; i < NEWS_SOURCES.length; i++) {
    var src = NEWS_SOURCES[i];
    cells.push({
      // 标出会间歇失败的源，别让用户以为是自己网络的问题
      text: src.name + (src.flaky ? "（不稳）" : ""),
      commit: actWith({ p: "news", arg: src.id })
    });
  }
  cells.push({ text: "← 回主页", commit: actWith({ back: 1 }), span: 2 });
  return { type: "tabs", tabs: [{ label: "源", body: { type: "grid", cols: 2, cells: cells } }] };
}

function newsFlow(p, arg, act, nr) {
  if (rtrim(act.stage) === "src") return newsSourcePanel();

  // 【为什么空参数不再默认知乎】以前 arg 为空直接取 "zhihu"，看起来「能用」，
  // 实际是把「选哪个源」这个决定替用户做了——面板上的「换源」按钮成了唯一
  // 的出口，用它的人永远是先看到一堆知乎标题才想起来能换。改成没指定源时
  // 先进选源页：`.news` 是「我要看热榜」，`.news weibo` 才是「我要看微博」。
  var srcId = rtrim(arg);
  if (!srcId) return newsSourcePanel();
  var src = newsSourceOf(srcId);
  var lim = limitOf(act, p, 30);
  var tok = tokOf(act), rid = "n" + tok;
  var r = findResp(nr, rid);
  if (!r) return netOne(reqOf(rid, presetUrl(p, srcId, lim), "GET", newsHeaders()));
  if (r.status !== 200) {
    var nm0 = src ? src.name : srcId;
    if (r.status === 403) {
      return hintPanel("⚠ " + nm0 + " 被挡了（HTTP 403）", [
        "这个站对请求头敏感，403 通常不是「源挂了」而是被当成爬虫。",
        "换个源试试；如果全部 403，说明整站都在收紧。"
      ]);
    }
    if (r.status >= 500 && src && src.flaky) {
      return hintPanel("⚠ " + nm0 + " 暂无数据（HTTP " + r.status + "）", [
        "这个源本身间歇性失败，不是你的网络问题。",
        "换一个源，或过几分钟再刷。"
      ]);
    }
    return errPanel("热榜没拉到（HTTP " + r.status + "）", r, p);
  }

  var raw = r.body == null ? "" : String(r.body);
  var o = tryJson(raw);
  if (!o || !(o.items instanceof Array)) {
    return hintPanel("⚠ 返回的不是热榜结构", [
      raw.length > 500 ? raw.slice(0, 497) + "…" : raw
    ]);
  }
  var items = o.items;
  // 这个接口一次最多给 30 条（知乎 20、GitHub 趋势 12），要得再多也拿不到。
  // 所以条数按钮是「少看几条」而不是「多看几条」，超出可用量时如实说明。
  var avail = items.length;
  var n = avail > lim ? lim : avail;
  var cells = [{
    text: (src ? src.name : srcId) + " · 显示 " + n + "/" + avail + " 条 · 点标题上屏",
    commit: "", span: 3
  }];
  for (var i = 0; i < n; i++) {
    var it = items[i] || {};
    var title = String(it.title == null ? "" : it.title);
    if (!title) continue;
    var url = String(it.url == null ? "" : it.url);
    var meta = it.extra && it.extra.info ? String(it.extra.info) : "";
    cells.push({
      // 标题 + 链接。链接走上屏前的净化：RSS 源经常把追踪参数和 %XX 一起塞进 link
      text: (i + 1) + ". " + title + (meta ? "  · " + meta : ""),
      /* 【两行一条 + 行尾换行】
       *
       * 面板上屏是「追加」语义，用户会一口气点三四条。原来的 commit 是
       * 「标题 链接」不带分隔，连点就粘成「标题A链接A标题B链接B」——
       * 标题和链接互相吞掉，看不出哪条是哪个。
       *
       * 排成两行：标题单独一行、链接单独一行，末尾再补一个换行收尾。
       * 于是连点 N 条得到的就是整齐的 N 组「标题/链接」段落，
       * 而且第一次点击时末尾那个换行不会额外产生空行。
       */
      commit: title + (url ? "\n" + tidyUrl(url) : "") + "\n",
      span: 2
    });
    cells.push({ text: "↗", commit: url ? OPEN_URL + url : "" });
  }
  if (avail > n) {
    cells.push({ text: "…还有 " + (avail - n) + " 条（点「条数」可多显示）", commit: "", span: 3 });
  }
  cells.push(limitCycle(p, srcId, lim, null, act));
  cells.push({ text: "↻ 刷新", commit: actWith({ p: p.key, arg: srcId, limit: lim }) });
  cells.push({ text: "换源", commit: actWith({ p: p.key, stage: "src" }) });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "热榜", body: { type: "grid", cols: 3, cells: cells } }] };
}

/* ─────────── 音乐 ─────────── */

/**
 * 拿不到播放地址时的说明页。
 *
 * 【为什么不直接报错】「没有公开外链」不等于「这首歌不存在」。
 * 用户要的是这首歌，所以除了说明原因，还要给他一条能走的路：
 * 网页版能正常听，把 id 复制去任何音乐 App 也能搜到。
 *
 * @param why 具体是哪种失败（HTTP 码 / 没拿到跳转地址）
 */
/* 歌曲的网页版地址：成功页与失败页都给，用户至少有一条能走的路。 */
function musicWebUrl(sid) {
  return u(_P.musicref) + "#/song?id=" + encodeURIComponent(sid);
}
function urlFailPanel(p, q, lim, chosen, act, sid, why) {
  var cellsU = [
    { text: String(act.sname || "（未知曲目）"), commit: "" },
    { text: String(act.sartist || ""), commit: "" },
    {
      text: "⚠ 这首拿不到直链（" + why + "）\n" +
        "网易对外链管得严：会员曲目（fee=1）和大量版权曲一律不给。\n" +
        "网页版不受影响，点下面的按钮直接听。",
      commit: "", span: 2
    },
    { text: "↗ 网页版听这一首", commit: OPEN_URL + musicWebUrl(sid), span: 2 },
    { text: "📋 复制网页链接", commit: CLIP + musicWebUrl(sid), span: 2 },
    { text: "📋 复制曲目 id：" + sid, commit: CLIP + sid }
  ];
  cellsU.push({
    text: "← 回搜索结果",
    commit: actWith({ p: p.key, arg: q, limit: lim, opts: JSON.stringify(chosen) })
  });
  cellsU.push(backCell());
  return { type: "tabs", tabs: [{ label: "播放", body: { type: "grid", cols: 2, cells: cellsU } }] };
}

function musicFlow(p, arg, act, nr) {
  var stage = rtrim(act.stage) || "search";
  var q = rtrim(arg);
  var chosen = optsOf(p, act);
  var lim = limitOf(act, p, 10);

  // ── 第二步：拿播放地址 ──
  if (stage === "url") {
    var sid = rtrim(act.sid);
    if (!sid) return hintPanel("⚠ 丢了歌曲 id", ["回列表重点一首。"]);
    var tokU = tokOf(act), ridU = "u" + tokU;
    var rU = findResp(nr, ridU);
    if (!rU) {
      /* 【两层拿直链：enhance API 优先，outer/url 兜底】
       *
       * 第一层 /api/song/enhance/player/url：实测匿名可调（只要 Referer 对），
       * 返回 JSON 里 data[0].url 就是 CDN 直链，还能拿到码率/体积/格式。
       * code=200 且 url 非空 = 成功；code=-110 / 404 = 这首不给外链。
       *
       * 第二层 /song/media/outer/url?id=<id>.mp3：302 跳 CDN，作为兜底——
       * 少数歌 enhance 不给但 outer 给（反之亦然），两层互补。
       *
       * 【坑：outer 的 302 可能跳到 /404，宿主跟随后终态是 200 + HTML】
       * 所以解析时必须排除「跳转链含 /404」和「body 以 <!DOCTYPE 开头」两种假成功。 */
      return netMany([
        reqOf(ridU, u(_P.musicurl) + "?id=" + encodeURIComponent(sid) +
          "&ids=%5B" + encodeURIComponent(sid) + "%5D&br=320000", "GET", musicHeaders()),
        reqOf("o" + tokU, u(_P.musicouter) + encodeURIComponent(sid) + ".mp3",
          "GET", musicHeaders())
      ]);
    }
    /* ── 解析第一层 enhance API ──
     * code===200 且 url 非空才认；HTTP 非 200 或解析不出对象都当「这首不给」。
     * 成功时顺带留 br/type/size，分享文件名与面板说明都用得上。 */
    var play = "", playBr = 0, playType = "";
    if (rU.status === 200) {
      var jE = tryJson(rU.body == null ? "" : String(rU.body));
      var dE = jE && jE.data instanceof Array && jE.data.length ? jE.data[0] : null;
      if (dE && dE.code === 200 && dE.url) {
        play = String(dE.url);
        playBr = parseInt(dE.br, 10) || 0;
        playType = String(dE.type || "");
      }
    }
    /* ── 第二层 outer/url：仅当 enhance 没给时才看 ──
     * 宿主手动跟随 302 后 redirectedFrom 记着每一跳。终态 200 但 body 是 HTML、
     * 或跳转链末站是 /404，都是「网易不给外链」的假成功，必须剔除。 */
    if (!play) {
      var rO = findResp(nr, "o" + tokU);
      if (rO && rO.status === 200) {
        var bodyO = rtrim(rO.body == null ? "" : String(rO.body));
        var hit404 = bodyO.indexOf("<!DOCTYPE") === 0 || bodyO.indexOf("<html") === 0;
        var chain = rO.redirectedFrom;
        if (chain && chain.length) {
          for (var ci = chain.length - 1; ci >= 0; ci--) {
            if (String(chain[ci] || "").indexOf("/404") >= 0) { hit404 = true; break; }
          }
        }
        if (!hit404) {
          if (chain && chain.length) {
            for (var cj = chain.length - 1; cj >= 0; cj--) {
              var hop = String(chain[cj] || "");
              if (hop.indexOf("outer/url") >= 0) continue;
              if (/^https?:\/\//i.test(hop)) { play = hop; break; }
            }
          }
          if (!play && /^https?:\/\/\S+$/i.test(bodyO)) play = bodyO;
        }
      }
    }
    if (!play) {
      /* 两层都没给：如实报原因。enhance 回过 -110/404 的是「网易不给」，
       * 连响应都没有的是「网络失败」——两种失败用户能做的事不一样。 */
      var jF = tryJson(rU.body == null ? "" : String(rU.body));
      var dF = jF && jF.data instanceof Array && jF.data.length ? jF.data[0] : null;
      if (dF && dF.code) return urlFailPanel(p, q, lim, chosen, act, sid, "网易不给外链 code " + dF.code);
      return urlFailPanel(p, q, lim, chosen, act, sid, rU.status ? "HTTP " + rU.status : "两层通道都没响应");
    }
    var cellsU = [
      { text: String(act.sname || "（未知曲目）"), commit: "" },
      { text: String(act.sartist || "") + (playBr ? "\n" + Math.round(playBr / 1000) + "k · " + (playType || "mp3") : ""), commit: "" }
    ];
    /* 【上屏内容 = 歌名 + 歌手 + 直链 + 网页链接】
     * 直链是带签名的长地址，发到聊天里对方能直接点开听；网页链接是稳定入口，
     * 直链过期（expi=1200 秒）后仍能走。两行都进剪贴板。 */
    var share = String(act.sname || "") +
      (act.sartist ? " —— " + String(act.sartist) : "") + "\n" + play + "\n" + musicWebUrl(sid);
    /* 歌名 + 直链 + 网页链接是典型的「拿去粘到别处」：进聊天窗发给别人、或粘进备忘录。 */
    cellsU.push({ text: "📋 复制「歌名 + 播放地址 + 网页链接」", commit: CLIP + share, span: 2 });
    cellsU.push({ text: "▶ 打开直链直接播放", commit: OPEN_URL + play, span: 2 });
    /* 【把音频文件本身分享出去】
     *
     * 复制链接只能「点开听」，要真正发给别人还得是文件。宿主已有
     * IMGSHARE 通道（下载远端媒体 → 落盘 → 拉起系统分享面板），
     * 它按魔数认格式、流式写盘、上限 64MB，正是这里需要的。
     *
     * name 字段是文件名：用户明确过「歌名 + 歌手基本不可能重复」，
     * 宿主直接用「歌名 —— 歌手」落盘并分享，接收方看到的就是歌名
     * 而不是一串哈希。cap 走 EXTRA_TEXT，接收端能显示在消息里。 */
    cellsU.push({
      text: "📤 分享这首歌（下载后发出去）", span: 2,
      commit: "\uE008IMGSHARE\uE008" + JSON.stringify({
        url: play,
        ref: u(_P.musicref),
        cap: String(act.sname || "") + (act.sartist ? " —— " + String(act.sartist) : "") +
          "\n" + musicWebUrl(sid),
        name: (String(act.sname || "") + (act.sartist ? " —— " + String(act.sartist) : "")) +
          (playBr ? " " + Math.round(playBr / 1000) + "k" : ""),
        /* 【ID3 标签】宿主在落盘后写进 mp3：歌名/歌手/专辑。
         * 不写的话接收方看到的是网易 CDN 原始标签（常常是空或英文别名）。 */
        meta: {
          title: String(act.sname || ""),
          artist: String(act.sartist || ""),
          album: String(act.salbum || "")
        }
      })
    });
    cellsU.push({ text: "↗ 网页版听这一首", commit: OPEN_URL + musicWebUrl(sid), span: 2 });
    cellsU.push({ text: "📋 复制网页链接", commit: CLIP + musicWebUrl(sid) });
    cellsU.push({ text: "📋 只复制地址", commit: CLIP + play });
    cellsU.push({
      text: "← 回搜索结果",
      commit: actWith({ p: p.key, arg: q, limit: lim, opts: JSON.stringify(chosen) })
    });
    cellsU.push(backCell());
    return { type: "tabs", tabs: [{ label: "播放", body: { type: "grid", cols: 2, cells: cellsU } }] };
  }

  // ── 第一步：搜索 ──
  if (!q) {
    return hintPanel("要搜什么歌？", [
      "在输入框里写：",
      ".music 周杰伦",
      "（点命令后面的字就是搜索词，后面的正文不参与）"
    ]);
  }
  var tok = tokOf(act), rid = "s" + tok;
  var r = findResp(nr, rid);
  if (!r) return netOne(reqOf(rid, presetUrl(p, q, lim, chosen), "GET", musicHeaders()));
  if (r.status !== 200) return errPanel("搜索失败（HTTP " + r.status + "）", r, p);

  var raw = r.body == null ? "" : String(r.body);
  var root = tryJson(raw);

  /* 【两种返回形状都要认】
   *   官方接口：{result:{songs:[…], songCount:N}}
   *   第三方聚合：直接一个数组
   * 之前只认数组，换成官方接口后会解析成空 → 面板显示「没搜到」，
   * 明明接口回了 273 条。这里先试对象、再退数组。 */
  var arr = null, total = 0;
  if (root && root.result && root.result.songs instanceof Array) {
    arr = root.result.songs;
    total = parseInt(root.result.songCount, 10) || arr.length;
  } else if (root instanceof Array) {
    arr = root;
    total = arr.length;
  }
  if (!arr || !arr.length) {
    if (!raw) return hintPanel("接口回了空内容", ["可能被限流了，过一会儿再试。"]);
    return hintPanel("没搜到「" + q + "」", ["换个写法试试：只留歌手名，或去掉标点。"]);
  }

  var gotCount = arr.length;
  var shownCount = gotCount > lim ? lim : gotCount;
  var cells = [{
    text: "「" + q + "」· " + (total > shownCount
      ? "显示 " + shownCount + "/" + total
      : shownCount + " 首"),
    commit: "", span: 2
  }];
  for (var i = 0; i < shownCount; i++) {
    var s = arr[i] || {};
    /* 歌手字段两家写法不同：官方是 artists[{name}]，聚合站是 artist 字符串/数组。
     * 一首歌可能有多个歌手，统一拼成 a / b。 */
    var artist = "";
    if (s.artists instanceof Array) {
      var names = [];
      for (var ai = 0; ai < s.artists.length; ai++) {
        var an = s.artists[ai] && s.artists[ai].name;
        if (an) names.push(String(an));
      }
      artist = names.join(" / ");
    } else if (s.artist instanceof Array) {
      artist = s.artist.join(" / ");
    } else if (s.artist != null) {
      artist = String(s.artist);
    } else if (s.singer != null) {
      artist = String(s.singer);
    }
    // 歌名：官方是 name，第三方有的写 song
    var name = String(s.name != null ? s.name : (s.song != null ? s.song : "?"));
    // 专辑：官方是 album 对象，第三方是字符串
    var alb = "";
    if (s.album && typeof s.album === "object") alb = String(s.album.name == null ? "" : s.album.name);
    else if (s.album != null) alb = String(s.album);
    cells.push({
      text: (i + 1) + ". " + name + "\n" + artist + (alb ? " · " + alb : ""),
      commit: actWith({
        p: p.key, stage: "url", arg: q, limit: lim, opts: JSON.stringify(chosen),
        sid: String(s.id == null ? "" : s.id), sname: name, sartist: artist, salbum: alb
      }),
      span: 2
    });
  }
  var pm = paramCells(p, q, lim, chosen, act);
  for (var j = 0; j < pm.length; j++) {
    if (j === 0) pm[j].span = 2;
    cells.push(pm[j]);
  }
  if (pm.length) cells.push(reqCell(p, q, lim, chosen, act, chosenBrief(p, chosen)));
  cells.push(limitCycle(p, q, lim, { opts: JSON.stringify(chosen) }, act));
  cells.push({ text: "↻ 重搜", commit: actWith({ p: p.key, arg: q, limit: lim, opts: JSON.stringify(chosen) }) });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "音乐", body: { type: "grid", cols: 2, cells: cells } }] };
}

/* ─────────── 油猴脚本 ─────────── */

function scriptFlow(p, arg, act, nr) {
  var q = rtrim(arg);
  if (!q) {
    return hintPanel("搜什么脚本？", [
      "在输入框里写：",
      ".script bilibili",
      "（结果里点名字复制「名称 + 安装页地址」）"
    ]);
  }
  var tok = tokOf(act), rid = "g" + tok;
  var lim = limitOf(act, p, 15);
  var r = findResp(nr, rid);
  if (!r) return netOne(reqOf(rid, presetUrl(p, q, lim), "GET", plainHeaders()));
  if (r.status !== 200) return errPanel("脚本搜索失败（HTTP " + r.status + "）", r, p);

  var arr = tryJson(r.body == null ? "" : String(r.body));
  if (!(arr instanceof Array) || !arr.length) return hintPanel("没搜到「" + q + "」的脚本", []);

  // 接口一次给 100 条，接口不带条数参数，所以这里只是「少看几条」。
  var avail = arr.length;
  var n = avail > lim ? lim : avail;
  var cells = [{ text: "「" + q + "」· 显示 " + n + "/" + avail + " 个 · 点名字上屏", commit: "", span: 3 }];
  for (var i = 0; i < n; i++) {
    var s = arr[i] || {};
    var name = String(s.name == null ? "?" : s.name);
    var url = String(s.url == null ? "" : s.url);
    var meta = [];
    if (s.daily_installs != null) meta.push(s.daily_installs + " 日装");
    if (s.fan_score) meta.push(s.fan_score + " 分");
    cells.push({
      text: name + (meta.length ? "\n" + meta.join(" · ") : ""),
      // 与热榜同一套：标题一行、链接一行、末尾换行收尾，连点多条不会粘成一串
      commit: name + (url ? "\n" + tidyUrl(url) : "") + "\n",
      span: 2
    });
    cells.push({ text: "↗", commit: url ? OPEN_URL + url : "" });
  }
  if (avail > n) {
    cells.push({ text: "…还有 " + (avail - n) + " 个（点「条数」可多显示）", commit: "", span: 3 });
  }
  cells.push(limitCycle(p, q, lim, null, act));
  cells.push({ text: "↻ 重搜", commit: actWith({ p: p.key, arg: q, limit: lim }) });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "脚本", body: { type: "grid", cols: 3, cells: cells } }] };
}

/* ─────────── MCP ───────────
 *
 * 【协议】streamable HTTP：POST 一个 JSON-RPC，响应是 text/event-stream，
 * 每个事件一行 `data: {…}`。宿主 NetForwarder 把非 image/* 的响应按字符串读出，
 * SSE 原样到得了这里，所以插件自己切包。
 *
 * 【跳过 initialize】initialize 只是协商协议版本与能力，服务端并不强制。
 * 实测 DeepWiki 与 Context7 直接收 tools/list 和 tools/call——少一来回，
 * 少一个会话头要维护。真要遇到必须先握手的服务，届时再加。
 */

/** SSE / 纯 JSON 两种响应都拆成 JSON-RPC 对象数组 */
function mcpParse(raw) {
  var s = String(raw == null ? "" : raw);
  var out = [];
  var buf = [];
  function flush() {
    if (!buf.length) return;
    var one = buf.join("\n");
    buf = [];
    var o = tryJson(one);
    if (o) out.push(o);
  }
  var lines = s.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var L = lines[i];
    if (L.indexOf("data:") === 0) { buf.push(L.slice(5).replace(/^ /, "")); continue; }
    if (!rtrim(L)) flush();
  }
  flush();
  if (!out.length) {
    var whole = tryJson(s);
    if (whole) out.push(whole);
  }
  return out;
}

/** 取 result；没有 result 就把协议层 error 包成 {__error} 让上层显示 */
function rpcResult(objs) {
  var i;
  for (i = 0; i < objs.length; i++) {
    if (objs[i] && objs[i].result !== undefined) return objs[i].result;
  }
  for (i = 0; i < objs.length; i++) {
    if (objs[i] && objs[i].error) return { __error: objs[i].error };
  }
  return null;
}

function mcpToolsOf(raw) {
  var res = rpcResult(mcpParse(raw));
  if (!res || res.__error || !(res.tools instanceof Array)) return null;
  return res.tools;
}

/** tools/call 的返回：content 里一堆 {type:"text",text:"…"}，拼起来就是答案 */
function mcpText(res) {
  if (!res) return "";
  if (res.__error) return "协议错误：" + JSON.stringify(res.__error);
  if (res.content instanceof Array && res.content.length) {
    var parts = [];
    for (var i = 0; i < res.content.length; i++) {
      var c = res.content[i];
      if (!c) continue;
      if (typeof c.text === "string") parts.push(c.text);
      else parts.push("[" + (c.type || "非文本内容") + "]");
    }
    return parts.join("\n\n");
  }
  return JSON.stringify(res, null, 2);
}

function mcpRequired(tool) {
  var sc = tool && tool.inputSchema;
  if (!sc || !(sc.required instanceof Array)) return [];
  return sc.required;
}

/** 按 required 顺序把 arg 拆成参数。
 *
 *  最后一个参数吃掉剩下的全部：`.deepwiki facebook/react 这个仓库做什么`
 *  要的是 repoName="facebook/react"、question="这个仓库做什么"，
 *  而不是把问题按空格切成四个词。 */
function splitArgs(arg, required) {
  var out = {};
  var rest = String(arg == null ? "" : arg).replace(/^\s+|\s+$/g, "");
  if (!required.length) return out;
  for (var i = 0; i < required.length; i++) {
    var name = required[i];
    if (i === required.length - 1) { out[name] = rest; break; }
    var sp = rest.indexOf(" ");
    if (sp < 0) { out[name] = rest; rest = ""; }
    else { out[name] = rest.slice(0, sp); rest = rstripSpace(rest.slice(sp + 1)); }
  }
  return out;
}

function rstripSpace(s) { return String(s).replace(/^\s+/, ""); }

function mcpFlow(p, arg, act, nr) {
  var stage = rtrim(act.stage) || "tools";
  var tok = tokOf(act);
  var toolName = rtrim(act.tool);

  // ── 第二步：调工具 ──
  if (stage === "call") {
    if (!toolName) return hintPanel("⚠ 丢了工具名", ["回工具列表重新点。"]);
    var ridC = "c" + tok;
    var rC = findResp(nr, ridC);

    // 参数名从哪来：
    //   ① 列工具时已把 required 写进 commit（act.req）——首选，不依赖历史
    //   ② 兜底回查历史里那条 tools/list 的 inputSchema
    //
    // 【为什么首选 act.req】netResponses 虽说是累积的，但宿主在超限时会把
    // 历史条目截成 2000 字的摘要（NET_STALE_BODY_KEEP），tools/list 的响应
    // 动辄几 KB，被截了就再也解析不出 inputSchema。参数名是点选那一刻
    // 就已知的事实，跟着 commit 走比从可能被截断的历史里翻可靠。
    var required = null;
    if (act.req) {
      try {
        var rr = JSON.parse(String(act.req));
        if (rr instanceof Array) required = rr;
      } catch (eRq) { required = null; }
    }
    if (!required) {
      var listResp = latestByPrefix(nr, "t");
      var tools = listResp ? mcpToolsOf(listResp.body == null ? "" : String(listResp.body)) : null;
      var tool = null;
      if (tools) {
        for (var i = 0; i < tools.length; i++) {
          if (tools[i] && tools[i].name === toolName) tool = tools[i];
        }
      }
      required = mcpRequired(tool);
    }

    if (!rC) {
      var args = splitArgs(arg, required);
      var missing = [];
      for (var m = 0; m < required.length; m++) {
        if (!rtrim(args[required[m]])) missing.push(required[m]);
      }
      if (missing.length) {
        var usage = "." + p.key;
        for (var u2 = 0; u2 < required.length; u2++) usage += " <" + required[u2] + ">";
        return hintPanel("这个工具还要参数：" + missing.join("、"), [
          "在输入框里写：",
          usage,
          "（最后一个参数吃掉剩下的全部文字）"
        ]);
      }
      var bodyC = JSON.stringify({
        jsonrpc: "2.0", id: 2, method: "tools/call",
        params: { name: toolName, arguments: args }
      });
      return netOne(reqOf(ridC, p.endpoint, "POST", jsonHeaders(), bodyC));
    }
    if (rC.status !== 200) return errPanel("调用失败（HTTP " + rC.status + "）", rC, p);

    var text = mcpText(rpcResult(mcpParse(rC.body == null ? "" : String(rC.body))));
    if (!text) text = "(工具没有返回内容)";
    var MAXT = 4000;
    var cut = text.length > MAXT;
    var cellsC = [
      { text: p.name + " · " + toolName, commit: "" },
      {
        text: cut ? text.slice(0, MAXT) + "\n…（共 " + text.length + " 字符，点按取全文）" : text,
        commit: text
      },
      { text: cut ? "↑ 点按上屏全文" : "↑ 点按上屏", commit: "" },
      { text: "↻ 再调一次", commit: actWith({ p: p.key, stage: "call", tool: toolName, arg: arg }) },
      { text: "← 换个工具", commit: actWith({ p: p.key, arg: arg }) },
      backCell()
    ];
    return { type: "tabs", tabs: [{ label: "结果", body: { type: "grid", cols: 1, cells: cellsC } }] };
  }

  // ── 第一步：列工具 ──
  var rid = "t" + tok;
  var r = findResp(nr, rid);
  if (!r) {
    var body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    return netOne(reqOf(rid, p.endpoint, "POST", jsonHeaders(), body));
  }
  if (r.status !== 200) return errPanel("列工具失败（HTTP " + r.status + "）", r, p);

  var raw = r.body == null ? "" : String(r.body);
  var arr = mcpToolsOf(raw);
  if (!arr) {
    return hintPanel("⚠ 这个地址没回工具列表", [
      "可能不是 streamable HTTP 端点，或它要求先 initialize。",
      raw.length > 400 ? raw.slice(0, 397) + "…" : raw
    ]);
  }
  var cells = [{ text: p.name + " · " + arr.length + " 个工具 · 点一个来调", commit: "" }];
  for (var k = 0; k < arr.length; k++) {
    var t = arr[k] || {};
    var tname = String(t.name == null ? "" : t.name);
    if (!tname) continue;
    var req2 = mcpRequired(t);
    var desc = String(t.description == null ? "" : t.description).replace(/\s+/g, " ");
    if (desc.length > 90) desc = desc.slice(0, 87) + "…";
    var line = tname + "\n" + desc;
    if (req2.length) line += "\n参数：" + req2.join(", ");
    // required 跟着 commit 走：下一步要靠它把输入拆成参数，
    // 而 tools/list 的响应可能在历史里被截断（见 mcpFlow 里的说明）。
    var actCell = { p: p.key, stage: "call", tool: tname, arg: arg };
    if (req2.length) actCell.req = JSON.stringify(req2);
    cells.push({ text: line, commit: actWith(actCell) });
  }
  cells.push({ text: "↻ 重新列工具", commit: actWith({ p: p.key, arg: arg }) });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "工具", body: { type: "grid", cols: 1, cells: cells } }] };
}

/** 按 panel 分派 */
function presetFlow(p, arg, act, ctx) {
  /* 【ctx 读法已分层】netResponses 是宿主回喂的易变缓存，归 ctx.cache。
   * 先读分层路径再回退顶层旧名。 */
  var nr = (ctx.cache && ctx.cache.netResponses) || ctx.netResponses || [];
  var panel = rtrim(p.panel);
  if (panel === "mcp") return mcpFlow(p, arg, act, nr);
  if (panel === "news") return newsFlow(p, arg, act, nr);
  if (panel === "music") return musicFlow(p, arg, act, nr);
  if (panel === "script") return scriptFlow(p, arg, act, nr);
  if (panel === "text") return textFlow(p, arg, act, nr);
  return imageFlow(p, arg, act, nr);
}

/* ─────────── 纯文本接口（一言 / 天气 / 翻译 / 冷知识…）───────────
 *
 * 【为什么单独一套】这类接口回的就一句话，没有图、没有列表、不分页。
 * 套 imageFlow 会去解析图片地址（解析不到就报「没认出图片地址」），
 * 套 newsFlow 又要求 items 数组。它们需要的是最简单的：
 * 点一下 → 拿回来一句 → 显示，点文字就上屏。
 *
 * 【参数面板同样是「先选后发」】一言有分类、天气有城市，
 * 都在这里走 optsPanel / 参数按钮，最后一颗「查询」才发请求。
 */
function textFlow(p, arg, act, nr) {
  var tok = tokOf(act);
  var rid = "x" + tok;
  var chosen = optsOf(p, act);
  var r = findResp(nr, rid);

  var hasParams = !!(p.params && p.params.length);
  var needArg = !!p.needArg || !!p.argHint;

  /* 【首屏】带参数或要参数的、还没确认过的，先给准备页。
   * act.go 是「查询」按钮的确认标记（见 reqCell），有它才真发。 */
  if (!r && !act.go && (hasParams || needArg)) {
    return textOptsPanel(p, arg, chosen, act);
  }

  if (!r) {
    var url = presetUrl(p, arg, 0, chosen);
    if (!/^https?:\/\//i.test(url)) {
      return hintPanel("⚠ 这个预置的地址不对", [url || "(空)"]);
    }
    return netOne(reqOf(rid, url, "GET", textHeaders()));
  }
  if (r.status !== 200) return errPanel("接口没回成功（HTTP " + r.status + "）", r, p);

  var raw = r.body == null ? "" : String(r.body);

  /* 【取正文】给了 pickPath 就按路径取（一言取 hitokoto、翻译取 0.0.0）；
   * 没给就整体当文本。JSON 取不到值时退回原文，至少让用户看见接口回了什么，
   * 而不是一个空面板。 */
  var body = raw;
  var pick = rtrim(p.pickPath);
  if (pick) {
    var got = pickByPath(tryJson(raw), pick);
    if (got != null) body = String(got);
  }

  /* 【上屏模板】commitTemplate 里 {text} 是本段正文、{路径|兜底} 取别的字段。
   * 一言要的是「正文 + 出处」，套模板才能把 from 一起带出来。 */
  var out = body;
  var tpl = rtrim(p.commitTemplate);
  if (tpl) {
    var src = tryJson(raw) || {};
    out = tpl.replace(/\{([^}|]+)(?:\|([^}]*))?\}/g, function (m0, path, dflt) {
      if (rtrim(path) === "text") return body;
      var v = pickByPath(src, rtrim(path));
      if (v == null || v === "") return dflt == null ? "" : dflt;
      return String(v);
    });
  }

  var cells = [];
  if (!rtrim(body)) {
    cells.push({ text: "⚠ 接口回了空内容", commit: "" });
    /* 【原始响应正是剪贴板通道的教科书用法】
     *
     * 这里是「接口回了空内容」的排障态：用户要的是把整段响应发给开发者。
     * 原来截前 800 字上屏，一是长、二是被截断的那半截正是最要紧的错误堆栈。
     * 走剪贴板之后全文都能给出去，也不再占用输入框。 */
    cells.push({
      text: "📋 复制原始响应（" + raw.length + " 字）",
      commit: CLIP + raw
    });
  } else {
    /* 【一格就是结果】点这段文字 = 上屏（带模板的话带出处）。
     * 不额外加「点按上屏」的提示行——文字本身就是那个按钮。 */
    cells.push({ text: out, commit: out, span: 2 });
  }

  if (hasParams) {
    var pm = paramCells(p, arg, 0, chosen, act);
    for (var i = 0; i < pm.length; i++) cells.push(pm[i]);
    cells.push(reqCell(p, arg, 0, chosen, act, chosenBrief(p, chosen)));
  } else {
    cells.push({ text: "↻ 再来一条", commit: actWith({ p: p.key, arg: arg }) });
  }
  cells.push(backCell());

  return {
    type: "tabs",
    tabs: [{ label: p.name, body: { type: "grid", cols: 2, cells: cells } }]
  };
}

/** 纯文本接口的准备页：参数 + 城市/关键词输入提示 + 一颗「查询」。 */
function textOptsPanel(p, arg, chosen, act) {
  var cells = [];
  var tip = p.name;
  if (p.argHint) {
    // 用户已经敲过参数时的文案与「没敲」要分开：一种是把参数显示给他确认，
    // 一种是告诉他「留空也能用」——后者对天气（自动定位）才是常态。
    tip += "\n" + (rtrim(arg)
      ? "将用「" + arg + "」查询"
      : p.argHint);
  }
  cells.push({ text: tip + "\n选好后点「查询」——现在不会发请求", commit: "", span: 2 });

  var pm = paramCells(p, arg, 0, chosen, act);
  for (var i = 0; i < pm.length; i++) cells.push(pm[i]);

  if (p.params && p.params.length > 1) {
    var brief = chosenBrief(p, chosen);
    cells.push({ text: brief ? "当前：" + brief : "当前：全部默认", commit: "", span: 2 });
  }

  var q = reqCell(p, arg, 0, chosen, act, "");
  q.span = 2;
  cells.push(q);
  cells.push(backCell());

  return {
    type: "tabs",
    tabs: [{ label: p.name, body: { type: "grid", cols: 2, cells: cells } }]
  };
}

/* ═══════════════════ 用户自己配的接口（原有流程） ═══════════════════ */

/** 一次请求 / 解析的完整往返：确认页 → 发送 → 解析展示。 */
function userApiFlow(cfg, idx, st, editorText, act, nr) {
  var api = cfg.list[idx];

  // 确认页：不自动发，用户可能只想看看要打哪儿
  if (!act.send) {
    var preview = buildRequest(api, st, editorText);
    var pc = [];
    if (preview.error) {
      pc.push({ text: "⚠ " + preview.error, commit: "" });
    } else {
      pc.push({ text: api.name, commit: "" });
      pc.push(summaryLabel(preview));
      if (preview.body !== undefined) {
        var b = preview.body.length > 200 ? preview.body.slice(0, 197) + "…" : preview.body;
        pc.push({ text: "body: " + (b || "(空)"), commit: "" });
      }
      pc.push({ text: "▶ 发送请求", commit: actWith({ send: 1, index: idx }) });
    }
    pc.push({ text: "← 换个接口", commit: ACTION_SEND + JSON.stringify({ back: 1 }) });
    return { type: "tabs", tabs: [{ label: "请求", body: { type: "grid", cols: 1, cells: pc } }] };
  }

  var req = buildRequest(api, st, editorText);
  if (req.error) {
    return {
      type: "tabs", tabs: [{ label: "请求", body: { type: "grid", cols: 1, cells: [
        { text: "⚠ " + req.error, commit: "" },
        { text: "← 返回接口列表", commit: ACTION_SEND + JSON.stringify({ back: 1 }) }
      ] } }]
    };
  }

  // 令牌同样要带上：不然第二次点「发送」会直接读到上次的响应
  var tok = tokOf(act);
  var rid = "r" + tok;
  if (!findResp(nr, rid)) {
    var one = { id: rid, url: req.url, method: req.method, headers: req.headers };
    if (req.body !== undefined) one.body = req.body;
    return { type: "net", requests: [one] };
  }

  // ── 拿到响应后解析展示 ──
  var resp = findResp(nr, rid);
  var raw = resp.body == null ? "" : String(resp.body);
  var shown = raw;

  // RSS/Atom 自动检测：响应是 feed 就直接出订阅列表，不要求用户配 pickPath
  var feed = parseFeed(raw);
  if (feed && feed.items.length > 0) return feedPanel(feed, resp);

  // 图片检测（base64 / URL）
  var img = null;
  var pickHint = rtrim(api.pickPath);
  if (pickHint) {
    try {
      var pv = pickByPath(JSON.parse(raw), pickHint);
      if (typeof pv === "string") img = detectImage(pv);
    } catch (e2) { /* 非 JSON，走下面通用检测 */ }
  }
  if (!img) {
    img = detectImage(raw);
    if (!img) {
      try { img = findImageInJson(JSON.parse(raw)); } catch (e3) { /* not json */ }
    }
  }
  if (img) return imagePanel(img, resp, raw);

  // 视频/媒体链接：转发浏览器
  var media = raw.match(/^https?:\/\/\S+\.(mp4|webm|mkv|mov|m3u8)(\?\S*)?$/i);
  if (media) {
    return {
      type: "tabs",
      tabs: [{ label: "媒体", body: { type: "grid", cols: 1, cells: [
        { text: "HTTP " + resp.status + " · 视频链接", commit: "" },
        { text: raw, commit: raw },
        { text: "▶ 用浏览器/播放器打开", commit: OPEN_URL + raw }
      ] } }]
    };
  }

  // pickPath：JSON 取值；取不到就显示原文并说明原因
  //
  // 【为什么这里读 api.pickPath 而不是全局的那一份】
  // 每个接口返回的形状都不一样：一言是 {"hitokoto":"…"}，AI 接口是
  // {"choices":[{"message":{"content":"…"}}]}，图片接口干脆不是 JSON。
  // 全局只留一份取值路径时，配好一言的 hitokoto，再去用 AI 接口就取不到任何东西；
  // 改成 choices.0.message.content，一言那条又只剩一串「路径不存在」。
  // 所以解析配置跟着接口条目走：一条接口记一套，互不相干。
  var pick = rtrim(api.pickPath);
  if (pick && raw) {
    try {
      var got = pickByPath(JSON.parse(raw), pick);
      if (got === undefined) {
        shown = "(路径 " + pick + " 不存在)\n\n" + raw;
      } else if (typeof got === "string") {
        shown = got;
      } else {
        shown = JSON.stringify(got, null, 2);
      }
    } catch (e) {
      shown = "(响应不是 JSON，无法取字段 " + pick + ")\n\n" + raw;
    }
  } else if (api.pretty === "true") {
    shown = prettyJson(raw);
  }
  if (!shown) shown = "(响应为空)";

  // 上屏内容与显示内容分开：显示可以截断 + 带提示语，上屏必须是干净的值
  var commitText = shown;
  if (rtrim(api.commitTemplate)) {
    var rootForTpl = null;
    if (raw) {
      try { rootForTpl = JSON.parse(raw); } catch (eR) { rootForTpl = null; }
    }
    commitText = fillCommit(api.commitTemplate, shown, rootForTpl);
  }
  // 上屏前过一遍净化：接口直接吐一条链接时（返回体本身就是 URL 的接口很常见），
  // 用户在输入框里看到的就是干净可读的那份。多行文本 / 非链接文本原样返回，
  // 不会因为这次净化被改动一个字符。
  commitText = tidyUrl(commitText);
  var head = "HTTP " + resp.status + " · " + req.method + " · " + api.name;
  var MAX = 4000;
  var truncated = shown.length > MAX;
  var display = truncated ? shown.slice(0, MAX) + "\n…（共 " + shown.length + " 字符，点按上屏取全文）" : shown;
  return {
    type: "tabs",
    tabs: [{
      label: "响应",
      body: {
        type: "grid", cols: 1, cells: [
          { text: head, commit: "" },
          { text: display, commit: commitText, span: 1 },
          { text: truncated ? "↑ 点按上屏全文" : "↑ 点按上屏", commit: "" },
          { text: "↻ 再发一次", commit: actWith({ send: 1, index: idx }) },
          { text: "← 换个接口", commit: ACTION_SEND + JSON.stringify({ back: 1 }) }
        ]
      }
    }]
  };
}

/* ═══════════════════════════ 主页 ═══════════════════════════ */

/** 主页：预置按组摆开 + 用户自己的接口。
 *
 *  【为什么预置摆在这里而不是一个设置页】预置的意义就是「打开就能点」。
 *  放进设置页让用户先启用再回面板点，等于把两下变四下。
 *  也不需要「启用/禁用」：预置是代码里的常量，不占配置、不会被改坏，
 *  真嫌某条碍眼也不会因为它多占一行就影响使用。 */
function homePanel(cfg, editorText) {
  var n = rtrim(editorText);
  var head = {
    text: n ? "输入框：" + (n.length > 36 ? n.slice(0, 33) + "…" : n) : "点一项就发请求，不用配置",
    commit: "", span: 2
  };

  /* 【按组拆成 tab，而不是一长条往下滚】
   *
   * 之前这里把所有东西——25 个内置接口 + 我的接口——压进同一个 grid，只留一个
   * 名为「接口」的 tab。结果是一列长得看不到头的格子：想找「我的接口」得先
   * 划过十个图片站；内置和自建两套东西还挤在一起，排版上下不一致，
   * 分不清哪些是插件给的、哪些是自己加的。
   *
   * 现在分成：每个内置分组一个 tab + 「我的接口」单独一个 tab。
   * 用户要找自建接口不用再滚，内置分类也短到一屏能看完。
   */
  var groups = [];
  var i, j, k;
  for (i = 0; i < PRESETS.length; i++) {
    var g = groupOf(PRESETS[i]);
    var found = false;
    for (j = 0; j < groups.length; j++) {
      if (groups[j].name === g) { found = true; break; }
    }
    if (!found) groups.push({ name: g, items: [] });
  }
  for (k = 0; k < groups.length; k++) {
    for (i = 0; i < PRESETS.length; i++) {
      if (groupOf(PRESETS[i]) === groups[k].name) groups[k].items.push(PRESETS[i]);
    }
  }

  var tabs = [];
  for (var a = 0; a < groups.length; a++) {
    var its = groups[a].items;
    var cells = [];
    // 每页首格都交代输入框现状，切到哪页都知道「现在会拿什么去发」
    cells.push(head);
    for (var b = 0; b < its.length; b++) {
      var p = its[b];
      var label = p.name + "\n." + p.key;
      if (p.needArg) label += " " + (p.argHint || "参数");
      cells.push({ text: label, commit: actWith({ p: p.key }) });
    }
    tabs.push({
      label: groups[a].name,
      body: { type: "grid", cols: 2, cells: cells }
    });
  }

  /* 「我的接口」单独一页：这里的条目是自建的，宽度按一行一条给（地址很长，
     两列会挤成省略号）。这也顺带解决了「内置和自己加的排版不一样」——
     不是把两者统一成同一种格子，而是让它们各自待在自己的页里。 */
  var mine = [head];
  if (cfg.list.length) {
    for (var c = 0; c < cfg.list.length; c++) {
      var it = cfg.list[c];
      mine.push({
        text: (c === cfg.active ? "● " : "") + it.name + "\n" + it.method + " " + (it.endpoint || "（未填地址）"),
        commit: ACTION_SEND + JSON.stringify({ index: c }),
        span: 2
      });
    }
  } else {
    mine.push({
      text: "还没有。在输入框里写口令就能建一条：\n" +
        "#api {\"name\":\"一言\",\"endpoint\":\"https://api.example.com/q\",\"pickPath\":\"hitokoto\"}",
      commit: "", span: 2
    });
  }
  tabs.push({ label: "我的接口", body: { type: "grid", cols: 2, cells: mine } });

  return { type: "tabs", tabs: tabs };
}

/* ═════════════════════════ 面板入口 ═════════════════════════ */

/**
 * 面板主入口。
 *
 * 【交互模型：点 a 发 a】
 *   ① 输入框里有 `#api …`  → 建接口口令，先给确认页再落盘
 *   ② 输入框第一行是 `.别名` → 直接跑那个预置
 *   ③ 点了「我的接口」里某一条 → 确认页 → 发送 → 解析
 *   ④ 都不是               → 主页（预置按组 + 我的接口）
 *
 * 点命令只看**第一行**：用户很可能第一行写 `.cat` 想看图，后面十几行
 * 是正要发给别人的正文。整段匹配会把正文一起当成参数。
 */
function renderPanel(query, ctx) {
  try {
    /* 【agent 适配】显式读 ctx.arg，不再靠 query 恰好等于参数。 */
    if (ctx && ctx.arg != null && String(ctx.arg) !== "") query = String(ctx.arg);
    /* 【ctx 读法已分层】三类字段各归其位：
     *   settings     → config（用户配置，跨调用不变）
     *   netResponses → cache（宿主回喂，按需填充）
     *   action       → input（本次点按带回来的入参，每次点都不同）
     * action 这层留了回退：宿主 CtxLayout 的归类表里原本漏了它，那一版宿主上
     * 只有顶层 ctx.action 可用；插件先读 input.action 再回退顶层，两边都能跑。 */
    var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
    var editorText = query || "";
    var act = (ctx.input && ctx.input.action) || ctx.action || {};
    var nr = (ctx.cache && ctx.cache.netResponses) || ctx.netResponses || [];
    var cfg = readApis(st);

    // ① 口令优先
    var cmd = parseCmd(editorText);
    if (cmd.kind !== "none") return cmdPanel(cfg, cmd);

    // ② 「回主页」要能真的回到主页
    //
    // 不看输入框：用户可能第一行还留着 `.cat`，若这时候再解析点命令，
    // 点「← 回主页」会被判成「又要一张猫图」，永远回不去。
    if (act.back) return homePanel(cfg, editorText);

    // ③ 显式动作（点了面板里某一项）优先于点命令
    //
    // 【为什么必须压过 pointCmd】输入框里的 `.cat` 是「上次打开面板的入口」，
    // 它不会因为用户在面板里点了别的东西而消失。若让它保持优先，
    // 点「我的接口」第 1 条会被解析成猫图，点 MCP 工具会被解析成音乐——
    // 一切都能被那一个字符带偏。规则改成：**动作里带意图就只听动作**，
    // 点命令只在「刚打开面板、还没点过任何东西」时决定进哪一页。
    var pKey = rtrim(act.p);
    var idx = -1;
    if (act.index !== undefined && act.index !== null && act.index !== "") {
      idx = parseInt(act.index, 10);
    }
    if (!(idx >= 0 && idx < cfg.list.length)) idx = -1;

    if (!pKey && idx < 0) {
      var pc = pointCmd(editorText);
      if (pc) pKey = pc.key;
    }

    if (pKey) {
      var preset = presetOf(pKey);
      if (!preset) {
        var names = [];
        for (var z = 0; z < PRESETS.length; z++) names.push("." + PRESETS[z].key);
        return hintPanel("没有 ." + pKey + " 这个别名", ["现有别名：", names.join("  ")]);
      }
      // arg 的优先级：动作里带了就用动作里的；否则用点命令后面那一截
      var pArg = "";
      if (act.p && act.arg != null) pArg = String(act.arg);
      else if (pc && pc.key === pKey) pArg = pc.arg;
      // 点了主页里「要参数的」那一项，而输入框里已经写了内容（且不是点命令）：
      // 拿它当参数。用户在输入框打「周杰伦」再点「音乐搜索」是最自然的用法，
      // 否则他得重新去输入框里敲一遍 `.music 周杰伦`。
      if (!pArg && act.p && preset.needArg) {
        var line1 = String(editorText).split("\n")[0];
        if (line1 && !pointCmd(line1)) pArg = rtrim(line1);
      }
      return presetFlow(preset, pArg, act, ctx);
    }

    // ④ 用户自己的接口
    if (idx >= 0) return userApiFlow(cfg, idx, st, editorText, act, nr);

    // ⑤ 主页
    return homePanel(cfg, editorText);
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
  return '';
};
