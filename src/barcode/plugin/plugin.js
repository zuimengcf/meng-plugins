// 二维码与条码面板：生成码图 / 识别图片里的码 / 样式自定义。
//
// 【分工】本脚本只做界面与点按，真正的编解码全在宿主（ZXing）。
// 原因：插件跑在 QuickJS 沙箱里，没有位图、没有文件系统、没有 base64——
// 「把一段文字画成码」「从一张图里读出内容」都必须宿主侧完成。
//
// 【通道】三个前缀（宿主 PluginPanelWindow.handleAction 里分流）：
//   CODE  = 编解码指令，参数 JSON {op:"encode"|"decode", ...}
//           回执喂在 ctx.action.code 里，本脚本据此渲染结果页。
//   SET   = 写插件设置（宿主只校验 key 属于本插件 manifest 声明的项），
//           写完以「无 action」重渲染 → 结果页被清掉，回到首屏。
//   RAW   = 原样上屏（跳过宿主占位符求值）。扫码结果是别人写好的数据，
//           里面可能就有 {count}/{editor} 这类字面文本，求值会上屏成别的东西。
//   IMPORT= 拉起系统图片选择器，选中的图进剪贴板库（输入法没有相机权限、
//           也没有 ActivityResult，这是唯一普适的导图入口）。
//
// 【为什么不用相机】用户明确要求：不要相机权限。故只做「剪切板 / 导入图片」。
var P_CODE = "\uE00BCODE\uE00B";
var P_SET = "\uE003SETTING\uE003";
var P_IMPORT = "\uE007IMPORT\uE007";
// ASSET= 拉起系统图片选择器，选中的图**直接落进插件目录并把文件名写回指定设置键**。
//
// 【与 IMPORT 的区别】IMPORT 是"给我一张要识别的图"，图进剪贴板库供识图读；
// ASSET 是"给我一张要当素材用的图"，图直接变成设置值（logo / 背景图），
// 回到面板就能看到效果，不需要用户再去设置页手打文件名。
var P_ASSET = "\uE00DASSET\uE00D";
var P_RAW = "\uE00CRAW\uE00C";
/* 写剪贴板通道（与宿主 PluginPanelWindow.CLIPBOARD_PREFIX 逐字符一致）。
 * 前缀之后的原文直接进系统剪贴板，不上屏。
 *
 * 【为什么条码插件比谁都需要它】码里的内容天生就是「拿去别处用」：
 * 扫到一个 WiFi 密码、一段 vCard、一个网址，用户下一步一定是切到目标
 * App 粘进去。上屏再长按复制是白走一趟，而且 P_RAW 会直接把输入框冲掉。 */
var P_CLIP = "\uE016CLIP\uE016";

// ===== 码制兜底表 =====
// 正常情况下码制清单来自 ctx.formats（宿主按 ZXing 实际能力注入，升级后自动多出码制）。
// 这里只留一份「宿主没注入时」的兜底，避免面板一片空白。
// 注意：必须声明在使用点之前——var 有提升，但赋值不会提前，写在后面会拿到 undefined。
var FALLBACK_FORMATS = [
  { id: "qrcode", label: "二维码", encode: true, decode: true },
  { id: "aztec", label: "Aztec", encode: true, decode: true },
  { id: "datamatrix", label: "Data Matrix", encode: true, decode: true },
  { id: "pdf417", label: "PDF417", encode: true, decode: true },
  { id: "code128", label: "Code 128", encode: true, decode: true },
  { id: "code39", label: "Code 39", encode: true, decode: true },
  { id: "code93", label: "Code 93", encode: true, decode: true },
  { id: "codabar", label: "Codabar", encode: true, decode: true },
  { id: "ean13", label: "EAN-13", encode: true, decode: true },
  { id: "ean8", label: "EAN-8", encode: true, decode: true },
  { id: "upca", label: "UPC-A", encode: true, decode: true },
  { id: "upce", label: "UPC-E", encode: true, decode: true },
  { id: "itf", label: "ITF", encode: true, decode: true },
  { id: "maxicode", label: "MaxiCode", encode: false, decode: true }
];

// ===== 码制说明 =====
// 【为什么要写这一页文字】码制清单是宿主按 ZXing 能力注入的，名字全是英文缩写，
// 面板上只列一堆「Aztec / PDF417 / ITF」，没人知道它们是干什么用的、该在什么场合选。
// 更危险的是：一维码和二维码的字符集完全不同——用户拿中文去生成 Code 39，
// 会得到「生成失败」而不是「这个码制装不了中文」。所以这里按「能装什么」写清楚。
var FORMAT_NOTES = {
  qrcode: "方形二维码。能装网址、整段中文、任意文字，容量最大（约 2900 字节），手机相机直接扫。日常就用这个。",
  aztec: "方形，中心有同心圆牛眼。不需要空白边就能扫，票根、登机牌、车票上常见。能装文字，容量不如二维码。",
  datamatrix: "小方块。适合很小的标签（零件、药盒、芯片），同样面积装得比二维码多。能装文字。",
  pdf417: "又宽又扁的多行条码，身份证、登机牌背面那种。能装约 1KB 文字，但只适合横向扫。",
  code128: "一维条码，最通用的一种。能装数字、大小写字母和符号，快递单、资产标签都用它。装不了中文。",
  code39: "一维条码，老式工业/仓储标签。只能数字、大写字母和 -.$/+%空格，同内容比 Code 128 长。",
  code93: "Code 39 的紧凑版：字符集差不多，但同样内容更短，密度更高。",
  codabar: "一维条码，只有数字和 -$:/.+ 这几个符号。老图书馆卡、血库标签、快递单用。",
  ean13: "超市商品条码，13 位数字（最后一位是校验位）。扫码枪读的就是它。只认数字。",
  ean8: "EAN-13 的小号版，8 位数字，口香糖那种小包装用。只认数字。",
  upca: "北美商品条码，12 位数字。和 EAN-13 基本是一回事（补个 0 就能互转）。",
  upce: "UPC-A 的压缩版，8 位数字，小包装商品用。",
  itf: "交叉二五码，只有数字，必须成对出现。外箱、托盘这种物流标签用，能远距离扫。",
  maxicode: "UPS 用的方形码，固定尺寸。本机只支持识别，不能生成。"
};

// 首屏「常用码制」：日常真的会用到的四种。
//
// 【凭什么这四个算常用】Code 128 是快递/资产标签的通用一维码，EAN-13 与 UPC-A 是
// 商品条码（超市、北美），ITF 是外箱物流标签。剩下的 Aztec / Data Matrix / PDF417
// 是票务与工业标签（得专用设备印）、Code 39/93/Codabar 是老系统遗留、
// EAN-8/UPC-E 是小包装商品——个人用户一辈子也未必用一次，全铺在首屏只是噪音。
var COMMON_FORMATS = ["code128", "ean13", "upca", "itf"];

// 首屏按钮第二行用的极短提示：只写「能装什么」，两个字到六个字。
//
// 【为什么不直接用 FORMAT_NOTES】那段是为失败页写的解释，一行塞进按钮会撑成四行，
// 十几个按钮各撑四行，首屏就得滑两屏才能看到「外观」在哪——说明反而把功能埋了。
// 这里只要回答一件事：这个码制能不能装我手上的内容。
var SHORT_NOTES = {
  qrcode: "任意文字",
  aztec: "文字·票根",
  datamatrix: "小标签·文字",
  pdf417: "文字·证件",
  code128: "数字+字母",
  code39: "数字+大写字母",
  code93: "数字+大写字母",
  codabar: "纯数字",
  ean13: "13 位数字",
  ean8: "8 位数字",
  upca: "12 位数字",
  upce: "8 位数字",
  itf: "偶数位数字"
};

// ===== 配色方案（一键套用）=====
// 取自 qr-code-styling / QRBTF 里最常见、且实测仍能被扫出来的几组搭配。
// 共同点：前景与背景的明度差足够大。深色底浅色码也能扫，但两者亮度必须相反。
var PRESETS = [
  { name: "经典黑白", fg: "#000000", fg2: "", bg: "#FFFFFF", bg2: "", gradient: "none", angle: "0", shape: "square", eyeFrame: "square", eyeBall: "square" },
  { name: "渐变紫夜", fg: "#7C4DFF", fg2: "#E040FB", bg: "#FFFFFF", bg2: "", gradient: "linear", angle: "45", shape: "rounded", eyeFrame: "rounded", eyeBall: "dot" },
  { name: "霓虹深色", fg: "#00E5FF", fg2: "#2979FF", bg: "#0B1020", bg2: "", gradient: "linear", angle: "90", shape: "dot", eyeFrame: "dot", eyeBall: "dot" },
  { name: "日落暖橙", fg: "#FF5252", fg2: "#FFB300", bg: "#FFFDF7", bg2: "", gradient: "radial", angle: "0", shape: "extra-rounded", eyeFrame: "extra-rounded", eyeBall: "square" },
  { name: "薄荷森林", fg: "#00695C", fg2: "#43A047", bg: "#F4FFF8", bg2: "", gradient: "linear", angle: "90", shape: "classy-rounded", eyeFrame: "rounded", eyeBall: "dot" },
  { name: "樱花粉", fg: "#D81B60", fg2: "#FF80AB", bg: "#FFFFFF", bg2: "", gradient: "linear", angle: "30", shape: "classy", eyeFrame: "extra-rounded", eyeBall: "dot" }
];

// ===== 小工具 =====

/** 生成码制的 JSON 指令（用 JSON.stringify：内容里的引号/换行由它转义） */
function j(o) { return JSON.stringify(o); }

function num(v, d) {
  var n = parseInt(v, 10);
  return isNaN(n) ? d : n;
}

/** 截断显示：面板格子放不下整段，但点按上屏的永远是完整内容 */
function brief(s, n) {
  s = String(s == null ? "" : s);
  var max = n || 14;
  s = s.replace(/[\r\n\t]+/g, " ");
  if (s.length <= max) return s;
  return s.slice(0, max) + "…";
}

/**
 * 整段摊开：每 n 字折一行，一个字都不丢。
 *
 * 【为什么和 brief 同时存在】brief 是给按钮/列表用的——那里只要认得出是哪条就行，
 * 省略号是必要的。但「这张码里到底是什么内容」是核对场景，省略就等于没写：
 * 用户拿手机扫自己刚生成的码，结果和面板上看到的不一样，就彻底没法查了。
 * 所以这里只折行不截断，原有的换行也保留（内容自带的多行结构不能抹平）。
 */
function wrapText(s, n) {
  s = String(s == null ? "" : s).replace(/\r\n?/g, "\n");
  var max = n > 0 ? n : 30;
  var src = s.split("\n");
  var out = [];
  for (var i = 0; i < src.length; i++) {
    var line = src[i];
    if (line.length <= max) {
      out.push(line);
    } else {
      for (var p = 0; p < line.length; p += max) out.push(line.slice(p, p + max));
    }
  }
  return out.join("\n");
}

/** 当前设置（宿主注入的配置，值一律是字符串）
 *  【ctx 读法已分层】source/format/ec/尺寸这些都是设置页的持久配置，归
 *  ctx.config.settings。先读分层路径、再回退顶层旧名（旧宿主上只有后者）。 */
function settingsOf(ctx) {
  var s = ((ctx && ctx.config && ctx.config.settings) || (ctx && ctx.settings)) || {};
  var base = {
    source: s.source || "inputbox",
    format: s.format || "qrcode",
    ec: s.ec || "M",
    // 尺寸：老设置里可能存着 "1024"（旧面板的独立档位）。把它归一成 "0"（推荐档），
    // 否则面板上三格里没有一格会被勾上，用户看到的是「当前没选尺寸」。
    size: s.size === "1024" ? "0" : (s.size || "0"),
    // 码外白边（静区）宽度，单位模块。合法 1~4；非法/空一律回落到 2
    // （和宿主 margin 的默认分支一致：宿主收到 0~16 取 max(值,1)，其余给 2）。
    //
    // 【为什么插件侧也要归一一次】宿主那边虽然能兜底，但兜底结果不区分
    // 「用户选了 2」和「用户填了个废值」：面板上的勾选态是拿 st 比对的，
    // 不归一就会出现「四格里一格都没勾上」——用户看不出当前是几。
    margin: marginOf(s.margin),
    fg: s.fg == null ? "" : s.fg,
    bg: s.bg == null ? "" : s.bg,
    fg2: s.fg2 == null ? "" : s.fg2,
    bg2: s.bg2 == null ? "" : s.bg2,
    gradient: s.gradient || "none",
    angle: s.angle || "0",
    shape: s.shape || "square",
    eyeFrame: s.eyeFrame || "square",
    eyeBall: s.eyeBall || "square",
    eyeColor: s.eyeColor == null ? "" : s.eyeColor,
    // 定位角白环不透明度（40~100）。归一在这里做一次：面板勾选态是拿 st 比对的，
    // 不归一就会出现「五格里一格都没勾上」——与 margin 那里同一个理由。
    eyeRingAlpha: ringAlphaOf(s.eyeRingAlpha),
    logo: s.logo == null ? "" : s.logo,
    logoScale: s.logoScale || "22",
    logoMargin: s.logoMargin || "8",
    // 背景图（照片铺满）：插件目录里的图片文件名，空 = 不用背景图。
    //
    // 【为什么复用 ctx.images 而不是另开一个通道】宿主的图片通道只有一条——
    // 插件目录下的文件名列表。logo 已经用它选图，背景图同样是「插件目录里的一张图」，
    // 另开通道意味着宿主再加一个设置键 + 一套路径校验，收益为零。
    bgImage: s.bgImage == null ? "" : s.bgImage,
    // 照片强度 0~100：0 = 不用背景图；>0 时照片始终全对比度铺满，
    // 这一项只控制中心载码块的明暗间隔（越大间隔越宽、越稳）。
    // 注意这是字符串（设置项一律是字符串），下发时才转数字。
    bgStrength: s.bgStrength || "0",
    // 码下文字：是否把编码内容印在图里，以及字号档位。
    // 默认关——不印是最稳的形态；用户明确要「发出去一眼能看懂」时才开。
    caption: s.caption === "true" ? "true" : "false",
    captionSize: s.captionSize || "中",
    // 冷门码制是否露出。设置里是 switch，值只可能是 "true"/"false" 两种字符串，
    // 默认 true——不设这个默认值的话，老用户进来会发现一整排码制凭空消失了。
    showRare: s.showRare === "false" ? "false" : "true",
    // ── 素材与存档位 ──
    // logoRaw / bgImageRaw 是「直连值」（用户直接点选的那张图），
    // logo / bgImage 是「当前生效值」（可能被存档位覆盖）。
    // 两个都要留：flattenSlot 每次从直连值出发重算，否则反复调用会一层层叠加，
    // 切回槽 1 时拿到的还是槽 2 的图。
    logo: s.logo == null ? "" : s.logo,
    logoRaw: s.logo == null ? "" : s.logo,
    bgImage: s.bgImage == null ? "" : s.bgImage,
    bgImageRaw: s.bgImage == null ? "" : s.bgImage,
    slot: String(s.slot == null ? "1" : s.slot)
  };
  // 三个槽位里的文件名原样带过来，flattenSlot 要用
  for (var si = 1; si <= 3; si++) {
    base["slot" + si + "Logo"] = s["slot" + si + "Logo"] || "";
    base["slot" + si + "Bg"] = s["slot" + si + "Bg"] || "";
  }
  return flattenSlot(base);
}

/**
 * 【存档位】把 slotN 里存着的 logo / 背景图，摊平进当前生效设置。
 *
 * 三个槽位各存一对文件名（slot1Logo/slot1Bg …）。选中某个槽位时，
 * 该槽的 logo/bgImage 覆盖生效值——下游（styleMsg、styleOf、结果页）
 * 一行都不用改，它们照旧读 st.logo / st.bgImage。
 *
 * 【为什么用「覆盖」而不是「另加一套字段」】logo 与 bgImage 的消费点散布在
 * 预览、出图、结果页重画三处，每处都改成「先看槽位再看直连」等于把同一个
 * 判断抄三遍。摊平一次，其余代码零感知。
 *
 * 【必须幂等】每次调用都从 logoRaw/bgImageRaw 重新出发，不读上一次的
 * logo/bgImage。否则 styleMsg 里连续合并两次（一次切槽、一次改图）
 * 会把结果叠成"槽 2 的图 + 槽 1 的图"这种不存在的组合。
 *
 * slot = "0" 时不覆盖：直连 logo/bgImage，给「只有一组图、不想管存档位」的用户。
 */
function flattenSlot(m) {
  var slot = (m.slot === "2" || m.slot === "3") ? m.slot : (m.slot === "0" ? "0" : "1");
  m.slot = slot;
  var lg = m.logoRaw || "";
  var bg = m.bgImageRaw || "";
  if (slot !== "0") {
    // 空串 = 该槽位这一项没存过东西，此时回落到直连值而不是清空。
    // 回落地意义：用户第一次切到槽 2 时看到的是他当前正在用的图，
    // 而不是「突然什么都没有了」——后者会让人以为把配置弄丢了。
    var sl = m["slot" + slot + "Logo"];
    if (sl) lg = sl;
    var sb = m["slot" + slot + "Bg"];
    if (sb) bg = sb;
  }
  m.logo = lg;
  m.bgImage = bg;
  return m;
}

/** 槽位号（"0".."3"）→ 显示名 */
function slotName(n) {
  return n === "0" ? "关闭" : ("存档位 " + n);
}

/**
 * 「把当前 logo + 背景存入槽 N」的指令。
 *
 * 存的是**当前生效值**（st.logo / st.bgImage，已经过 flattenSlot 摊平），
 * 不是 raw——否则用户在槽 1 里配好一套、直接点存入槽 2 时，
 * 存进去的会是 raw 里那对儿跟他眼前看到的图不一致的值。
 *
 * 三个键一次写完（slotNLogo / slotNBg），所以走一次 code 通道的 save，
 * 顺带重画预览——用户按下就能立刻看到"这一槽现在长这样"。
 * 若该槽为空则存空串，等于把这个槽也清掉，语义一致。
 */
function slotSaveMsg(st, sample) {
  var n = st.slot;
  var pairs = {};
  pairs["slot" + n + "Logo"] = st.logo || "";
  pairs["slot" + n + "Bg"] = st.bgImage || "";
  return styleMsg(pairs, sample, st, 4);
}

/** 「清空槽 N」：把该槽两件素材都置空，当前生效值也随之回落 */
function slotClearMsg(st, sample) {
  var n = st.slot;
  var pairs = {};
  pairs["slot" + n + "Logo"] = "";
  pairs["slot" + n + "Bg"] = "";
  return styleMsg(pairs, sample, st, 4);
}

/**
 * 实际下发给宿主的图片边长。
 *
 * 【为什么要在插件侧算，而不是交给宿主的自适应】宿主的自适应是
 * 「短文本 512、中文本 768」——这个取值在「本机看」没问题，但二维码
 * 最常见的用法是生成后发出去让别人扫。而接收端（Telegram 等）对短边
 * 小于 800 的图片会走「压成缩略图」那条路：PNG 被重编码成有损格式，
 * 模块边缘长出振铃伪影。图看着完好，对方相机却读不出来，而且失败现象
 * 看起来像「码本身有问题」，排查时根本想不到是尺寸引起的。
 *
 * 所以这里一律不低于 1024。代价可以忽略：纯色块 PNG 的压缩率极高，
 * 1024² 的码图通常只有 8~20KB，比一张照片小两个数量级。
 *
 * 【为什么上限是 1024】宿主 CodeMaker 的 MAX_EDGE 就是 1024，
 * 传更大的值会被当成「非法值」而落回宿主自适应——那正好又回到 512。
 */
function sizeOf(st) {
  var n = num(st.size, 0);
  if (!n || n < 256) return 1024;   // "0" = 自适应 → 直接给最大值
  return n > 1024 ? 1024 : n;
}

/** 设置 → 样式对象（宿主 CodeMaker.Style 的字段名） */
function styleOf(st) {
  return {
    fg: st.fg,
    bg: st.bg,
    fg2: st.fg2,
    bg2: st.bg2,
    gradient: st.gradient,
    angle: num(st.angle, 0),
    shape: st.shape,
    eyeFrame: st.eyeFrame,
    eyeBall: st.eyeBall,
    eyeColor: st.eyeColor,
    // 定位角白环不透明度。数字型字段，宿主 Style.eyeRingAlpha 是 Int，
    // 与 bgStrength 同理：传字符串过去 optInt 能读，但传空会变 0（= 全透，扫不动），
    // 所以在插件侧先归一成 40~100 的整数。
    eyeRingAlpha: ringAlphaOf(st.eyeRingAlpha),
    logo: st.logo,
    logoScale: num(st.logoScale, 22),
    logoMargin: num(st.logoMargin, 8),
    // 背景图（照片铺满）。宿主只认插件目录里的文件名，不接路径。
    //
    // 【为什么带一个 strengthOf】bgStrength 存的是字符串（设置项一律字符串），
    // 而宿主 Style.bgStrength 是 Int。直接传 "60" 过去会被 optInt 读成 60 没错，
    // 但传 "" 或 "abc" 就会读成 0——用户明明设了强度却像没开。
    // 在这里一次性把字符串转成合法整数，下游不用再各自兜底。
    bgImage: st.bgImage == null ? "" : st.bgImage,
    bgStrength: strengthOf(st.bgStrength)
  };
}

/**
 * 码下文字要印什么。
 *
 * 开关关着 → 空串（宿主据此完全不画）。
 * 开关开着 → 就是这次要编码的那段文本本身，原样给宿主。
 *
 * 【为什么不在这里截断】截断规则是「放不下就不画」，而「放不放得下」
 * 取决于字号和成图宽度——两者都只有宿主知道。插件在这里截一刀，
 * 宿主那边还是可能放不下，等于白截；更糟的是截了之后宿主判定「放得下」，
 * 于是印出半截链接，比不印更误导人。
 * 所以插件只负责「印什么」（完整文本），「印不印」交给宿主按实际宽度决定。
 */
function captionOf(st, text) {
  if (st.caption !== "true") return "";
  return String(text == null ? "" : text);
}
/**
 * 照片强度：0~100，非法/空 → 0（= 不使用背景图）。
 *
 * 【为什么上限是 100 而不是 80】100 时中心载码块是纯黑/纯白，间隔 255 最稳；
 * 100 这一档同时也是「照片最完整」的那一档（照片始终全对比度铺满，强度只管
 * 中心块间隔）。所以不存在「照片更清楚但更难扫」的取舍，推荐值就是 100。
 */
function strengthOf(v) {
  var n = num(v, 0);
  if (n < 0) return 0;
  return n > 100 ? 100 : n;
}

/**
 * 码外白边（静区）宽度：1~4 模块，非法/空 → 2。
 *
 * 【为什么上限是 4】4 是 QR 规范值，再宽只是白边更厚、码更小，没有可扫性收益。
 * 下限为什么是 1 而不是 0：宿主那句 `if (margin in 0..16) maxOf(margin, 1)`
 * 会把 0 抬成 1——静区彻底为 0 时扫描器经常找不到码的边界（码紧贴图边、
 * 或被贴到深色背景上时尤其明显）。所以除非要手工出图，0 不是一个可选项。
 *
 * 【实测依据】123 条内容 × qz=1/2/3/4 × 五档后处理，标准码 492 次全过；
 * 固定 scale 的照片模式也全过。所以四档都能用，默认取 2 是「安全 + 码够大」的平衡。
 */
function marginOf(v) {
  var n = num(v, 2);
  if (n < 1) return 1;
  return n > 4 ? 4 : n;
}

/**
 * 定位角白环不透明度：40~100，非法/空 → 100（= 完全不透明，最稳）。
 *
 * 【为什么要在这里收口，而不是交给宿主】宿主那边也收（CodeMaker 里有
 * coerceIn(40, 100)），但两边都收才有意义：宿主保的是「不会画出扫不动的图」，
 * 这里保的是「面板勾选态不会一格都点不亮」。用户在设置页手打过 30 或 200，
 * 不归一就会出现「五格里没有任何一格被勾上」——与 margin 同一个坑。
 *
 * 【为什么下限是 40 而不是 0】白环是外框黑环与内心 3×3 之间唯一的隔断。
 * 它退到与黑环同一亮度时，回字的三层结构就并成一块，扫码器沿中心线扫不到
 * 「黑 白白白 黑黑黑 白 黑」的 1:1:3:1:1 节奏，直接定位失败。
 */
function ringAlphaOf(v) {
  var n = num(v, 100);
  if (!n) return 100;
  if (n < 40) return 40;
  return n > 100 ? 100 : n;
}

/** 剪贴板最后一条文本：ctx.clipboard 是「旧→新」用空行拼起来的多条
 *  【分层】剪贴板内容归 cache（宿主每次渲染现取）。 */
function clipText(ctx) {
  if (!ctx) return "";
  var raw = (ctx.cache && ctx.cache.clipboard) || ctx.clipboard || "";
  var c = raw ? String(raw) : "";
  if (!c) return "";
  var parts = c.split("\n\n");
  return parts[parts.length - 1] || "";
}

/** 当前生效的码制清单（宿主注入优先）
 *  【分层】formats 是宿主填的「可用码制表」，归 cache（宿主按需填，没填就 undefined）。 */
function formatsOf(ctx) {
  var f = (ctx && ctx.cache && ctx.cache.formats) || (ctx && ctx.formats) || null;
  if (f && f.length) return f;
  return FALLBACK_FORMATS;
}

function labelOfFormats(ctx, id) {
  var list = formatsOf(ctx);
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) return list[i].label;
  }
  return id;
}

/** 写设置指令：pairs 是 {key: value} */
function setMsg(pairs) {
  var arr = [];
  for (var k in pairs) {
    if (!pairs.hasOwnProperty(k)) continue;
    arr.push({ key: k, value: String(pairs[k]) });
  }
  return P_SET + j({ set: arr });
}

/**
 * 生成指令。
 * over 是「本次临时覆盖」的样式字段——结果页试配色用它，
 * 不动设置里的默认值（试完不满意不用改回来）。
 */
function encodeMsg(text, format, st, over, preview) {
  var style = styleOf(st);
  if (over) {
    for (var k in over) {
      if (over.hasOwnProperty(k)) style[k] = over[k];
    }
  }
  var p = {
    op: "encode",
    text: String(text == null ? "" : text),
    format: format,
    // 边长由插件决定：低于 1024 会被接收端压成有损缩略图，码就扫不动了
    size: sizeOf(st),
    // 码外白边：原先写死 -1（走宿主默认 2 模块），设置里没法调。
    // 现在由设置项决定，marginOf 已归一，不用再在这里兜底。
    margin: marginOf(st.margin),
    // 带 logo 的码必须高冗余：正式生成走这条路径时同样兜一层
    ec: ecForLogo(over && typeof over.logo === "string" ? over.logo : style.logo, st.ec),
    // 码下文字：开关关着时 captionOf 返回空串，宿主据此完全不画。
    // 放在这里（而不是只塞进 style）是为了保证它和 text 永远同源——
    // 印出来的必须就是这段码里存的那段，不能是上一次的残留。
    caption: captionOf(st, text),
    captionSize: st.captionSize || "中"
  };
  // 预览标记：样式页调参时用「预览中的文字」画一张，留在样式页看效果。
  // 不打这个标记，宿主会把它当正式生成，插件就会把用户弹去结果页。
  if (preview) p.preview = true;
  for (var s in style) {
    if (style.hasOwnProperty(s)) p[s] = style[s];
  }
  return P_CODE + j(p);
}

/** 识别指令 */
function decodeMsg() {
  return P_CODE + j({ op: "decode", source: "clipboard" });
}

/** 小标题（不可点）：commit 给空串，宿主 commitText("") 无副作用 */
function head(text, span) {
  return { text: text, commit: "", span: span || 4 };
}

/**
 * 有 logo 时纠错等级至少 H。
 *
 * 【为什么在插件侧兜】宿主只管「按请求画」，它不知道「这张图是要拿去扫的」。
 * 而用户加了 logo 却忘了调等级，得到的是**一张能生成、扫不出来的图**——
 * 面板不会报错，等到对方扫不动时才发现，代价已经付出去了。
 * 唯一的例外是用户明确选了 H（无需改动），其余等级一律抬到 H。
 */
function ecForLogo(logo, ec) {
  var e = String(ec == null ? "M" : ec).toUpperCase();
  if (!logo) return e;
  return e === "H" ? e : "H";
}

/** 选择项：当前值加勾 */
function pick(cur, val, label, key, span) {
  var m = (cur === val) ? "✔ " : "";
  var pairs = {};
  pairs[key] = val;
  return { text: m + label, commit: setMsg(pairs), span: span || 1 };
}

/**
 * 样式页的选择项：**一次点按同时「写设置」和「重画预览」**。
 *
 * 【为什么必须合并成一个指令】宿主一次点按只按一个前缀分流：
 * 走 SETTINGS 就只写设置（写完重渲染首屏，预览还是旧的）；
 * 走 CODE 就只画图（设置没变，改完颜色下次进来又还原）。
 * 两条都发做不到——commit 只有一个字符串。
 * 所以让 CODE 指令自己带一个 save 字段：宿主先按白名单写设置，再用新值画图。
 * 一次点按、一次渲染、预览立刻反映当前设置。
 */
function styleMsg(pairs, sample, st, span) {
  // 加 logo 时自动把纠错等级提到 H。
  //
  // 【为什么必须替用户做】logo 是压在数据模块上的，M 级只有 15% 冗余，
  // 22% 大小的 logo 直接顶不住 —— 用户按提示选了 logo、图也生成了，
  // 但扫不出来，他只会得出「这个功能坏了」。
  // 事后仍可手动点回别的等级（设置照旧能被覆盖）。
  var logoEff = (pairs && typeof pairs.logo === "string") ? pairs.logo : st.logo;
  var ecEff = (pairs && pairs.ec) ? pairs.ec : st.ec;
  ecEff = ecForLogo(logoEff, ecEff);
  if (logoEff && ecEff !== ((pairs && pairs.ec) ? pairs.ec : st.ec)) {
    if (!pairs) pairs = {};
    pairs.ec = ecEff;
  }
  var p = {
    op: "encode",
    text: String(sample == null ? "" : sample),
    format: st.format,
    // 预览与正式生成用同一套尺寸规则：预览看着小、出图却大，
    // 用户在预览里量不出「这张码发出去还扫得动吗」
    size: sizeOf(st),
    // 与正式生成同源：预览的白边必须和出图一致，否则「预览看着刚好、
    // 出图却多一圈白」这种偏差会让人以为设置没生效。
    // 注意 pairs 里若点了 margin 档位，这次预览就要用新值——
    // 而不是 st 里那条旧值。
    margin: marginOf(pairs && pairs.margin !== undefined ? pairs.margin : st.margin),
    ec: ecEff,
    preview: true,
    save: pairs,
    // 预览图也要带文字：样式页调参时才能看出「开了文字后长什么样」。
    // 用的是这次预览实际编码的那段 sample，与正文同源。
    caption: captionOf(st, sample),
    captionSize: st.captionSize || "中"
  };
  var style = styleOf(st);
  for (var k in pairs) {
    if (pairs.hasOwnProperty(k)) style[k] = pairs[k];
  }
  // 切槽位 / 换直连图之后必须重算生效值。
  //
  // 【为什么不能只靠 styleOf(st)】st 是「页面渲染时」的设置快照；这次点按
  // 刚写进 pairs 的 slot / logo / bgImage 还没反映到 st 上。例如切到槽 2：
  // st 里的 logo 仍是槽 1 的图，直接用就会给出一张"新槽号 + 旧图"的预览。
  // 这里把 pairs 里可能带的槽位相关键同步进 style，再摊平一次。
  if (pairs) {
    for (var sk in pairs) {
      if (!pairs.hasOwnProperty(sk)) continue;
      // 点选 logo/bgImage 时它是「直连值」，同时也要更新 Raw
      if (sk === "logo") style.logoRaw = pairs[sk];
      if (sk === "bgImage") style.bgImageRaw = pairs[sk];
    }
  }
  // 【必须把 st 的 raw 也搬进 style】styleOf(st) 只输出 logo/bgImage（生效值），
  // 不含 logoRaw/bgImageRaw；而 flattenSlot 是从 Raw 出发重算的。
  // 少了这一步，Raw 在 style 里是 undefined，flattenSlot 一律算出空串——
  // 于是「点一下 40% 强度」这种与图无关的调参也会把 logo 和背景图抹掉，
  // 用户看到的就是「切个强度，图全没了」。
  // 只在没有被 pairs 覆盖时才取 st 的（覆盖逻辑在上一段，别把它盖回去）。
  if (style.logoRaw == null) style.logoRaw = st.logoRaw != null ? st.logoRaw : (st.logo || "");
  if (style.bgImageRaw == null) style.bgImageRaw = st.bgImageRaw != null ? st.bgImageRaw : (st.bgImage || "");
  // 【槽位键同理】flattenSlot 还要读 slot 与 slotNLogo/slotNBg，styleOf 一样不输出。
  // 不带过来时：切到存了图的槽 2，flattenSlot 读不到 slot2Logo，槽里的图
  // 永远不会出现在预览里——和上面的 raw 是同一个洞的第二层。
  // pairs 点了切槽时 style.slot 已在上面被覆盖，这里的 == null 兜底不会盖掉它。
  if (style.slot == null) style.slot = st.slot != null ? String(st.slot) : "1";
  for (var si = 1; si <= 3; si++) {
    var lk = "slot" + si + "Logo", bk = "slot" + si + "Bg";
    if (style[lk] == null) style[lk] = st[lk] != null ? String(st[lk]) : "";
    if (style[bk] == null) style[bk] = st[bk] != null ? String(st[bk]) : "";
  }
  // 【点直连图 = 现在就要用这张图】用户在槽位生效中点了直连选择器
  // （或点了「不加 logo」/「不用背景图」），如果当前槽还存着旧图，
  // flattenSlot 会拿槽里的图把用户刚点的选择盖回去——预览不变，
  // 看起来就是「点了没反应」。所以这里把当前槽的这一项清空，
  // 让生效值回落到用户刚点的直连值。清空也要进 save（pairs），
  // 否则这次预览对了、设置里槽还存着，下次进来又弹回去。
  if (pairs && (pairs.logo !== undefined || pairs.bgImage !== undefined)) {
    var curSlot = String(style.slot);
    if (curSlot === "1" || curSlot === "2" || curSlot === "3") {
      if (pairs.logo !== undefined) {
        var ck = "slot" + curSlot + "Logo";
        style[ck] = "";
        pairs[ck] = "";
      }
      if (pairs.bgImage !== undefined) {
        var cbk = "slot" + curSlot + "Bg";
        style[cbk] = "";
        pairs[cbk] = "";
      }
    }
  }
  flattenSlot(style);
  for (var s2 in style) {
    if (style.hasOwnProperty(s2)) p[s2] = style[s2];
  }
  // 【必须在合并之后再归一一次】上面这段把 style 摊平进 p，而 style 里的
  // margin 是字符串（设置项一律字符串），摊平会把我刚写进去的数字盖成 "3"。
  // 宿主用 optInt 读字符串也能读成 3，所以这一行不是为了修眼前的可见故障——
  // 是为了不让「用户的废值」变成 -1：margin 设成 "abc" 时 optInt("abc")
  // 回落 -1，宿主再走默认分支，看上去没坏，实际是两处各有一套默认值，
  // 改一边就会对不上。
  p.margin = marginOf(p.margin);
  return P_CODE + j(p);
}

/**
 * 样式页格子：勾选态 + 合并指令。
 *
 * swatch 给了颜色就在宿主侧画成色块（宿主 v1.4 的 color 格子），
 * 「#C62828」这种格子光看十六进制猜不出是什么颜色。
 */
function pickSt(cur, val, label, key, sample, st, span, swatch) {
  var pairs = {};
  pairs[key] = val;
  var m = (String(cur) === String(val)) ? "✔ " : "";
  var cell = { text: m + label, commit: styleMsg(pairs, sample, st), span: span || 1 };
  if (swatch) cell.color = swatch;
  return cell;
}

// ===== 生成页 =====

function buildGenerate(query, ctx, st, res) {
  var cells = [];
  var list = formatsOf(ctx);
  var encodable = [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].encode) encodable.push(list[i]);
  }

  // ── 结果页 ──
  if (res) {
    if (!res.ok) {
      cells.push(head("生成失败：" + (res.error || "未知原因")));
      // 失败时同样要把内容摊开：用户要判断的是「是内容太长/字符不支持，还是别的原因」，
      // 光看一句 brief 截断的前缀判断不了。
      var ftext = res.text || "";
      cells.push(head("— 要编码的内容 —"));
      cells.push({
        text: ftext ? wrapText(ftext.slice(0, 240), 30) : "（空）",
        span: 4
      });
      cells.push(head("共 " + ftext.length + " 字"));
      // 失败最常见的原因不是「内容太长」，而是码制根本不认这些字符——
      // 一维码只收数字/大写字母，中文一律进不去。这里把该码制能装什么写出来，
      // 用户才知道该「删短」还是该「换码制」，而不是反复点重新生成。
      var fnote = FORMAT_NOTES[res.format || st.format];
      if (fnote) cells.push(head(labelOfFormats(ctx, res.format || st.format) + "：" + fnote, 4));
      // 本来就是二维码失败（比如内容超容量）时不必给「换成二维码」，那等于原地重画
      if ((res.format || st.format) !== "qrcode") {
        cells.push({ text: "换成二维码重画（能装任意文字）", commit: encodeMsg(ftext, "qrcode", st), span: 4 });
      }
      cells.push({ text: "重新生成", commit: encodeMsg(ftext, res.format || st.format, st), span: 4 });
      cells.push({ text: "上屏这段文字", commit: P_RAW + ftext, span: 4 });
      return { type: "grid", cols: 4, cells: cells };
    }
    var text = res.text || "";
    // 图片格子：点按即把这张码图插入输入框（宿主 IMAGE 通道）
    cells.push({ image: res.file, imageHeight: 210, span: 4, commit: "" });
    cells.push(head("已生成 " + labelOfFormats(ctx, res.format) + " · 点图片插入输入框"));
    // ── 自检警告 ──
    // 【为什么图照给、只是加一段提示】宿主在生成后自己解码验证了一次；
    // 没读回原内容说明这张码的对比度偏低（通常是背景照片太暗/太密）。
    // 这种情况下把「生成失败」抛给用户是错的：图已经在上面了、也确实是他要的图，
    // 只是可能需要调一下强度。所以走 warning 独立通道，语气是「建议」不是「出错」。
    if (res.warning) {
      cells.push(head("⚠ 这张码可能不好扫"));
      cells.push({ text: res.warning, span: 4 });
    }

    // ── 复核：这张码里装的是什么 ──
    // 【为什么必须显式写出来】码图是给人扫的，做码的人自己看不出内容——
    // 尤其是从剪贴板取的、或长文本被 brief 截断过的场景，生成完必须能一眼确认
    // 「我扫出来会是什么」。这里不放 brief 的省略号，按 30 字换行整段摊开，
    // 短内容全文可见，长内容也能看清开头结尾，不必再去点「上屏文字」才知道。
    cells.push(head("— 这张码的内容 —"));
    // 【为什么要设这个上限】wrapText 不截断，一段 900 字的内容摊开就是 30 行，
    // 一格里塞这么多，面板会撑得翻不到底——「复核」反而变成负担。
    // 240 字（8 行）足够看清开头和结构；更长时说明还有多少，并指向「上屏」，
    // 因为比这更细的核对注定要在输入框里做，面板上摊满也没用。
    var SHOW_MAX = 240;
    var shown;
    if (!text) {
      shown = "（空）";
    } else if (text.length > SHOW_MAX) {
      shown = wrapText(text.slice(0, SHOW_MAX), 30)
        + "\n… 还有 " + (text.length - SHOW_MAX) + " 字，点上屏看全文";
    } else {
      shown = wrapText(text, 30);
    }
    cells.push({ text: shown, span: 4 });
    cells.push(head("共 " + text.length + " 字 · 点下面可把文字拿走或上屏核对"));
    /* 【复制排在「上屏」前面】
     *
     * 码内容的用途九成是「粘到别处」：WiFi 密码贴进设置页、vCard 贴进通讯录、
     * 网址贴进浏览器。上屏会让这段长内容占满输入框，用户还得全选再复制一遍。
     * 所以把「复制」放第一格，「上屏」降为核对用的第二选择。 */
    cells.push({ text: "📋 复制其中的文字", commit: P_CLIP + text, span: 4 });
    cells.push({ text: "上屏其中的文字", commit: P_RAW + text, span: 4 });

    // 换码制：用同一段文字与同一套外观，只换码制重画
    // 当前码制不重复列——它已经在上面「已生成 XX」写着了，再放一格只会挤位置。
    // 跟随 showRare：首屏收起冷门码制时，这里也不把它们重新铺出来，否则
    // 「设置里关了」在结果页又全部冒出来，等于没关。
    var others2 = [];
    for (var a = 0; a < encodable.length; a++) {
      if (encodable[a].id === res.format) continue;
      if (st.showRare === "false" && COMMON_FORMATS.indexOf(encodable[a].id) < 0) continue;
      others2.push(encodable[a]);
    }
    if (others2.length) {
      cells.push(head("— 换个码制重画（内容不变）—"));
      for (var a2 = 0; a2 < others2.length; a2++) {
        var f = others2[a2];
        cells.push({
          text: f.label,
          commit: encodeMsg(text, f.id, st, styleOfSafe(res, st))
        });
      }
    }

    // 试配色：直接带覆盖样式重画，不改默认设置
    cells.push(head("— 试一套配色（内容不变）—"));
    for (var b = 0; b < PRESETS.length; b++) {
      var p = PRESETS[b];
      cells.push({
        text: p.name,
        span: 2,
        color: p.fg2 || p.fg,
        commit: encodeMsg(text, res.format || st.format, st, {
          fg: p.fg, fg2: p.fg2, bg: p.bg, bg2: p.bg2,
          gradient: p.gradient, angle: p.angle,
          shape: p.shape, eyeFrame: p.eyeFrame, eyeBall: p.eyeBall
        })
      });
    }

    // 退出结果页：写一个「值不变的设置」，宿主写完以无 action 重渲染 → 回到首屏。
    // 没有专用的「刷新」通道，而 ACTION 通道会先显示 AI 等待态，用在这里是错的。
    cells.push(head("— 关闭结果 —"));
    cells.push({ text: "返回生成页", commit: setMsg({ format: st.format }), span: 4 });
    var resModel = { type: "grid", cols: 4, cells: cells };
    // 生成成功才清空输入框。这里是唯一“图已经画出来”的出口（上面失败分支
    // 提前 return 掉了），所以挂在这里就够，不用再数图片格。
    //
    // 默认关：码图往往要连着生成几张挑一张（换码制、试配色），清了就没得选了。
    if (st.clearAfterGen === "true") resModel.autoClear = true;
    return resModel;
  }

  // ── 首屏 ──
  var src = st.source === "clipboard" ? "clipboard" : "inputbox";
  var content = src === "clipboard" ? clipText(ctx) : (query || "");

  cells.push(head("— 内容来自 —"));
  cells.push(pick(st.source, "inputbox", "输入框", "source", 2));
  cells.push(pick(st.source, "clipboard", "剪贴板", "source", 2));

  if (!content) {
    cells.push(head(src === "clipboard"
      ? "剪贴板里没有可用文字（只有图片或在别处复制过才为空）"
      : "输入框是空的：先在键盘上打几个字，或改成「剪贴板」"));
  } else {
    cells.push(head("将编码 " + content.length + " 字：" + brief(content, 22)));
  }

  // ── 主按钮：二维码独占一行 ──
  // 【为什么必须是二维码而不是「当前默认码制」】上一版把主按钮绑在 st.format 上，
  // 于是用户在结果页点过一次 EAN-8，下次进来大按钮就变成「▶ 生成 EAN-8」——
  // 而 EAN-8 只认 8 位数字，他打的中文内容一按就失败。主功能被一个副选项顶掉了。
  // 二维码是本插件的主用途，永远占这一行；其它码制一律降级到底下的次级列表。
  cells.push({
    text: content
      ? "▶ 生成二维码\n" + brief(content, 18)
      : "▶ 生成二维码\n先在上面选内容来源",
    span: 4,
    commit: content ? encodeMsg(content, "qrcode", st) : setMsg({ format: "qrcode" })
  });

  // ── 其它码制 ──
  // 每个格子第二行写「能装什么」：一维码只认数字/大写字母是硬限制，
  // 光列名字的话，用户会拿中文去打 Code 39，然后拿到一句「生成失败」。
  // 二维码已在上面的主按钮上，这里不再重复列。
  //
  // 【分常用/冷门两档】13 个码制全铺出来，首屏要占四行、还没到底就已经翻不到「外观」
  // 那一页的入口——功能越全，主操作越难找。因此默认只放 COMMON_FORMATS 这四个
  // （快递单、商品条码、物流箱这三种场景覆盖了绝大多数人），其余收进「冷门码制」。
  // 设置里 showRare 打开时才全部列出。
  var others = [];
  for (var c = 0; c < encodable.length; c++) {
    if (encodable[c].id === "qrcode") continue;
    if (st.showRare === "false" && COMMON_FORMATS.indexOf(encodable[c].id) < 0) continue;
    others.push(encodable[c]);
  }
  if (others.length) {
    cells.push(head(st.showRare === "false"
      ? "— 常用条码（点一下用它生成）—"
      : "— 其它码制（点一下用它生成）—"));
    for (var d2 = 0; d2 < others.length; d2++) {
      var e2 = others[d2];
      var hint = SHORT_NOTES[e2.id] || "";
      cells.push({
        text: e2.label + (hint ? "\n" + hint : ""),
        span: 2,
        commit: content ? encodeMsg(content, e2.id, st) : setMsg({ format: e2.id })
      });
    }
  }
  if (st.showRare === "false") {
    // 收起了就要说清去哪儿找：用户找不到会比看到一屏码制更糟。
    cells.push(head("Aztec / Data Matrix / PDF417 / Code 39 / Code 93 / Codabar / EAN-8 / UPC-E 已收起，"
      + "可在键盘设置 → 插件 → 二维码与条码 → 「首屏显示冷门码制」里打开"));
  }

  if (content && content.length > 900) {
    cells.push(head("内容较长：二维码容量有限（约 2900 字节），超了会生成失败，可换成 PDF417 或 Data Matrix"));
  }

  // ── 自定义入口 ──
  // 生成完想改外观时，用户得知道去哪儿。写清楚路径，而不是让他自己翻页签。
  cells.push(head("— 想改颜色 / 形状 / 加 logo —"));
  cells.push(head("切到上方的「外观」页：那里有 6 套一键配色、模块形状、定位角造型、中心 logo，"
    + "调每一下都会即时重画预览，满意了再点「生成这张」", 4));
  return { type: "grid", cols: 4, cells: cells };
}

/** 结果里带了当时的样式就沿用（换码制时不突然变回黑白） */
function styleOfSafe(res, st) {
  var s = res && res.style ? res.style : null;
  if (!s) return null;
  var out = {};
  for (var k in s) {
    if (!s.hasOwnProperty(k)) continue;
    // 只接受宿主认识的字段；空串也要带上（空=默认色）
    out[k] = s[k];
  }
  return out;
}

// ===== 识别页 =====

function buildScan(ctx, res) {
  var cells = [];
  if (res) {
    if (!res.ok) {
      cells.push(head("没识别出来：" + (res.error || "未知原因")));
      cells.push(head("建议：图片要清晰、码不要太小或被裁掉边角；竖着拍的条码会自动转 90° 再试一次"));
      cells.push({ text: "重新从剪贴板识别", commit: decodeMsg(), span: 4 });
      cells.push({ text: "换一张图", commit: P_IMPORT, span: 4 });
      return { type: "grid", cols: 4, cells: cells };
    }
    var items = res.items || [];
    cells.push(head("识别到 " + items.length + " 个码 · 点按复制内容"));
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var t = it.text == null ? "" : String(it.text);
      cells.push({
        text: "📋 " + brief(t, 20) + "   [" + labelOfFormats(ctx, it.format) + "]",
        /* 扫码结果最常见的用途是「把内容拿去用」，不是「把它打进当前输入框」：
         * 扫 URL 要开浏览器、扫地址要导航、扫 Wi-Fi 要填密码——全都得先复制。
         * 所以点按改为写剪贴板；要看全文/核对再走下面的「上屏」入口。
         *
         * 内容仍然原样搬运：剪贴板通道不过占位符求值，与 RAW 同一条口径。 */
        commit: P_CLIP + t,
        span: 4
      });
    }
    // 多个码时也给一个整包入口：一组条码往往是一整个清单（多张快递单、多件货）
    if (items.length > 1) {
      var allT = [];
      for (var ai2 = 0; ai2 < items.length; ai2++) {
        var at = items[ai2].text == null ? "" : String(items[ai2].text);
        if (at) allT.push(at);
      }
      if (allT.length > 1) {
        cells.push({ text: "📋 复制全部 " + allT.length + " 个码的内容", commit: P_CLIP + allT.join("\n"), span: 4 });
      }
    }
    cells.push({ text: "再扫一张", commit: decodeMsg(), span: 2 });
    cells.push({ text: "换一张图", commit: P_IMPORT, span: 2 });
    return { type: "grid", cols: 4, cells: cells };
  }

  cells.push(head("从图片识别（不申请相机权限，不联网）"));
  cells.push({ text: "① 选一张图片", commit: P_IMPORT, span: 4 });
  cells.push(head("选完图会回到这里，图片已存进剪贴板库；再点下面这一步"));
  cells.push({ text: "② 从剪贴板识别", commit: decodeMsg(), span: 4 });

  // 支持哪些码制：直接读宿主能力表，宿主升级 ZXing 后这里自动变长
  var list = formatsOf(ctx);
  var dec = [];
  for (var d = 0; d < list.length; d++) {
    if (list[d].decode) dec.push(list[d].label);
  }
  cells.push(head("可识别：" + dec.join("、")));
  cells.push(head("提示：微信/QQ 里长按图片没有「复制」，请用①导入；网页或相册截图可直接复制后点②"));
  return { type: "grid", cols: 4, cells: cells };
}

// ===== 样式页 =====

function buildStyle(st, ctx, query, preview) {
  var cells = [];

  // ── 预览区 ──
  // 放在最上方：调颜色/形状的意义就是「看着改」，看不见效果的开关等于盲调。
  //
  // 【取文优先级】输入框全文 → 剪贴板最新一条 → 固定示例串。
  // 输入框排第一是因为那才是用户这次真正要编码的内容；剪贴板只是兜底
  // （用户可能刚复制了要出码的链接就打开面板）。
  //
  // 三档各记一个来源标记，页面上写出来：同一串字到底是「我打的」还是
  // 「复制的」还是「系统示例」，只看文字本身分不出来。用户调颜色时发现
  // 预览变了文字，会以为是 bug——写明来源它才知道该去哪改。
  var sample = (query || "").replace(/^\s+|\s+$/g, "");
  var sampleFrom = "输入框";
  if (!sample) {
    sample = clipText(ctx);
    sampleFrom = "剪贴板";
  }
  if (!sample) {
    sample = "扫码预览";
    sampleFrom = "示例";
  }
  if (sample.length > 60) sample = sample.slice(0, 60);

  if (preview && preview.ok && preview.file) {
    cells.push({ image: preview.file, imageHeight: 190, span: 4, commit: "" });
    cells.push(head("预览 · " + labelOfFormats(ctx, preview.format || st.format) + " · " + brief(sample, 16)));
    // 预览图本身可点：直接拿去用（上屏文字或去正式生成页）
    cells.push({ text: "生成这张（去结果页）", commit: encodeMsg(sample, preview.format || st.format, st, styleOfSafe(preview, st), false), span: 4 });
  } else {
    cells.push(head("预览文字（来自" + sampleFrom + "）：" + brief(sample, 18)));
    cells.push({ text: "▶ 生成预览图", commit: encodeMsg(sample, st.format, st, null, true), span: 4 });
    cells.push(head("调下面的选项会立即重画；没有预览图时说明当前设置还没画过"));
    if (preview && !preview.ok && preview.error) cells.push(head("预览失败：" + preview.error));
  }

  cells.push(head("— 一键配色方案 —"));
  for (var i = 0; i < PRESETS.length; i++) {
    var p = PRESETS[i];
    cells.push({
      text: p.name,
      span: 2,
      // 方案名配上前景色块：名字是「午夜霓虹」还是「糖果」看不出实际颜色，色块一眼可辨
      color: p.fg2 || p.fg,
      commit: styleMsg({
        fg: p.fg, fg2: p.fg2, bg: p.bg, bg2: p.bg2,
        gradient: p.gradient, angle: p.angle,
        shape: p.shape, eyeFrame: p.eyeFrame, eyeBall: p.eyeBall
      }, sample, st)
    });
  }

  cells.push(head("— 模块形状 —"));
  var shapes = [
    ["square", "方块"], ["rounded", "圆角"], ["extra-rounded", "大圆角"],
    ["dot", "圆点"], ["classy", "连片圆"], ["classy-rounded", "连片大圆"]
  ];
  for (var s = 0; s < shapes.length; s++) {
    cells.push(pickSt(st.shape, shapes[s][0], shapes[s][1], "shape", sample, st));
  }

  cells.push(head("— 定位角外框 —"));
  var frames = [["square", "方"], ["rounded", "圆角"], ["extra-rounded", "大圆角"], ["dot", "圆环"]];
  for (var f = 0; f < frames.length; f++) {
    cells.push(pickSt(st.eyeFrame, frames[f][0], frames[f][1], "eyeFrame", sample, st));
  }
  cells.push(head("— 定位角内点 —"));
  cells.push(pickSt(st.eyeBall, "square", "方", "eyeBall", sample, st, 2));
  cells.push(pickSt(st.eyeBall, "dot", "圆", "eyeBall", sample, st, 2));

  cells.push(head("— 前景色 —"));
  // 颜色格子：中文色名 + 色块。只写十六进制的话用户得先记住 #C62828 是深红，
  // 面板里又不能长按查色——所以名字给人看，色块给眼认，色值照旧随指令走。
  var fgs = [
    ["#000000", "黑"], ["#10203A", "墨蓝"], ["#C62828", "正红"], ["#6A1B9A", "紫"],
    ["#00695C", "墨绿"], ["#EF6C00", "橙"], ["#D81B60", "玫红"], ["#FFFFFF", "白"]
  ];
  for (var g = 0; g < fgs.length; g++) {
    cells.push(pickSt(st.fg, fgs[g][0], fgs[g][1], "fg", sample, st, 1, fgs[g][0]));
  }
  cells.push(head("— 背景色 —"));
  var bgs = [
    ["", "白(默认)", "#FFFFFF"], ["#FFFFFF", "纯白", "#FFFFFF"], ["#FFF8E7", "米白", "#FFF8E7"],
    ["#F2F2F2", "浅灰", "#F2F2F2"], ["#E8F5E9", "浅绿", "#E8F5E9"],
    ["#0B1020", "深夜蓝", "#0B1020"], ["#000000", "黑", "#000000"]
  ];
  for (var bg = 0; bg < bgs.length; bg++) {
    cells.push(pickSt(st.bg, bgs[bg][0], bgs[bg][1], "bg", sample, st, 1, bgs[bg][2]));
  }
  cells.push(head("— 定位角颜色 —"));
  cells.push(pickSt(st.eyeColor, "", "同前景", "eyeColor", sample, st, 2));
  cells.push(pickSt(st.eyeColor, "#FFB300", "金", "eyeColor", sample, st, 1, "#FFB300"));
  cells.push(pickSt(st.eyeColor, "#FFFFFF", "白", "eyeColor", sample, st, 1, "#FFFFFF"));

  // ── 定位角白环透明度 ──
  //
  // 【为什么和「定位角颜色」挨着】两者管的是同一个几何对象的两层：
  // eyeColor 管外框和中心那两块，eyeRingAlpha 管它们之间的那道白环。
  // 调完颜色顺手就能调环，不用滚到别的段落去找。
  //
  // 【为什么值得给五档】白环是照片码和深色底上最扎眼的部分——它是一块实心
  // 背景色。降到 70 时环变成浅灰、黑环仍在，肉眼上三个角就"软"下来了，
  // 但 1:1:3:1:1 的宽度比例一点没变，扫得动。40 是下限，再低回字就并成一块。
  cells.push(head("— 定位角白环透明度 —"));
  cells.push(head("三个回字中间那圈白环的覆盖强度。越低越透，角的颜色会透上来，视觉更柔和；最低 40，再低回字会糊成一块、扫不出来", 4));
  var ringAlphas = [["100", "不透明"], ["85", "略透"], ["70", "中透"], ["50", "较透"], ["40", "最透"]];
  for (var ra = 0; ra < ringAlphas.length; ra++) {
    cells.push(pickSt(st.eyeRingAlpha, ringAlphas[ra][0], ringAlphas[ra][1], "eyeRingAlpha", sample, st));
  }

  cells.push(head("— 渐变 —"));
  cells.push(pickSt(st.gradient, "none", "不渐变", "gradient", sample, st, 4));
  cells.push(pickSt(st.gradient, "linear", "线性", "gradient", sample, st, 2));
  cells.push(pickSt(st.gradient, "radial", "径向", "gradient", sample, st, 2));
  cells.push(head("渐变第二色（前景渐变时必须设，否则看不出渐变）"));
  var fg2s = [
    ["#E040FB", "品红", "#E040FB"], ["#2979FF", "亮蓝", "#2979FF"], ["#FFB300", "金", "#FFB300"],
    ["#43A047", "绿", "#43A047"], ["#FF80AB", "粉", "#FF80AB"], ["", "无", ""]
  ];
  for (var h = 0; h < fg2s.length; h++) {
    cells.push(pickSt(st.fg2, fg2s[h][0], fg2s[h][1], "fg2", sample, st, 1, fg2s[h][2]));
  }
  cells.push(head("— 渐变角度 —"));
  var angles = ["0", "45", "90", "135", "180", "225", "270", "315"];
  for (var a = 0; a < angles.length; a++) {
    cells.push(pickSt(st.angle, angles[a], angles[a] + "°", "angle", sample, st));
  }

  // ── 素材区：存档位 + logo + 背景图 ──
  //
  // 【为什么三者挨在一起】它们解决的是同一件事的三个面：用哪组图（存档位）、
  // 中间放什么（logo）、底下铺什么（背景图）。分散在页面两端时，用户换完
  // 存档位要滚半天才发现 logo 没变——其实是变了，只是没在同一屏里看到。
  /* 【分层】存档位里的图由宿主扫插件目录列出，归 cache.images。 */
  var imgs = (ctx && ctx.cache && ctx.cache.images) || (ctx && ctx.images) || [];

  /** 图片文件名 → 面板上的短标签（去掉扩展名，超长截断） */
  function imgLabel(name) {
    var base = String(name).replace(/\.[^.]+$/, "");
    return base.length > 10 ? base.slice(0, 10) + "…" : base;
  }

  /**
   * 素材导入格子：拉起系统选择器，选中后落盘并写回 key，即选即生效。
   *
   * 【为什么要带 also】宿主把文件名写进「直连键」logo/bgImage 后，若当前
   * 处于某个存档槽位，槽位里存的旧图会在 flattenSlot 时盖住新导入的图
   * （生效值按槽位取）。所以开着存档位时，把当前槽位的键一起传过去，
   * 让宿主把同一个文件名同时写进直连键和槽位键——导入即生效，
   * 而且这一槽的存档也顺手更新成了新图。
   */
  function importCell(key, label, span) {
    var also = [];
    if (st.slot !== "0") {
      also.push("slot" + st.slot + (key === "logo" ? "Logo" : "Bg"));
    }
    return {
      text: label,
      commit: P_ASSET + j({ key: key, also: also }),
      span: span || 2
    };
  }

  cells.push(head("— 存档位（logo + 背景图，各存三套）—"));
  cells.push(head("切一下就是另一整套图和背景。换图不会覆盖别的槽位，可以按场合切换"));
  cells.push(pickSt(st.slot, "0", "不用存档", "slot", sample, st, 1));
  for (var sl = 1; sl <= 3; sl++) {
    var slKey = String(sl);
    // 槽位标签带上「这一槽存了什么」，否则三个"存档位 1/2/3"看不出区别
    var slLogo = st["slot" + sl + "Logo"] || "";
    var slBg = st["slot" + sl + "Bg"] || "";
    var slHint = [];
    if (slLogo) slHint.push("logo");
    if (slBg) slHint.push("背景");
    var slLabel = "槽" + sl + (slHint.length ? "（" + slHint.join("+") + "）" : "（空）");
    cells.push(pickSt(st.slot, slKey, slLabel, "slot", sample, st, 1));
  }
  if (st.slot !== "0") {
    // 「存入本槽」把当前生效的 logo + 背景一起快照进这一槽。
    // 单独拆成两格（只存 logo / 只存背景）会让"我刚配好的一套"变成两次点按，
    // 而且中间那次重渲染后用户容易忘。一次存两个更符合"存档"这个动作的语义。
    cells.push({
      text: "⬇ 把当前的 logo + 背景存入槽 " + st.slot,
      commit: slotSaveMsg(st, sample),
      span: 4
    });
    cells.push({
      text: "🧹 清空槽 " + st.slot,
      commit: slotClearMsg(st, sample),
      span: 4
    });
  } else {
    cells.push(head("存档关闭时，下面的 logo / 背景直接生效（只有一套图的用法）"));
  }

  // ── 中心 logo ──
  cells.push(head("— 中心 logo —"));
  cells.push(head("不知道选哪张？点下面直接导入一张，选完即生效，不用管文件名"));
  cells.push(importCell("logo", "📷 导入一张图作为 logo", 4));
  if (imgs.length) {
    cells.push(head("点一下用这张图（来自插件目录，最多列 30 张）"));
    cells.push(pickSt(st.logoRaw, "", "不加 logo", "logo", sample, st, 2));
    for (var im = 0; im < imgs.length; im++) {
      cells.push(pickSt(st.logoRaw, String(imgs[im]), imgLabel(imgs[im]), "logo", sample, st, 2));
    }
  } else {
    cells.push(head("插件目录里还没有图片。用上面的「导入」加一张，或把 png/jpg 放进 files/plugins/barcode/"));
  }
  cells.push(head("尺寸（占码图短边百分比，越大越容易扫不出）"));
  var scales = ["10", "16", "22", "28"];
  for (var sc = 0; sc < scales.length; sc++) {
    cells.push(pickSt(st.logoScale, scales[sc], scales[sc] + "%", "logoScale", sample, st));
  }
  cells.push(head("留白（logo 周围补一圈底色，避免与模块贴在一起）"));
  var margins = ["0", "8", "16", "24"];
  for (var mg = 0; mg < margins.length; mg++) {
    cells.push(pickSt(st.logoMargin, margins[mg], margins[mg] + "%", "logoMargin", sample, st));
  }

  // ── 背景图（照片铺满）──
  //
  // 【这一段放这么靠后】开了之后中心会多出一层载码块，画面必然不如纯照片干净。
  // 放在配色/形状之后，用户是「已经调好一套看着满意的样子，想再进一步」时才遇到它，
  // 而不是一进外观页就被一张"能放照片"的开关勾走。
  cells.push(head("— 背景图（照片铺满）—"));
  cells.push(head("照片整张铺满码区，二维码直接生成在照片上面：每个模块只在中心盖一小块，其余都是原样照片"));
  cells.push(head("要求：照片要有明暗层次。纯色图铺上去也行，只是照片本身没内容"));
  cells.push(importCell("bgImage", "📷 导入一张照片作为背景", 4));
  if (imgs.length) {
    cells.push(pickSt(st.bgImageRaw, "", "不用背景图", "bgImage", sample, st, 4));
    for (var bi = 0; bi < imgs.length; bi++) {
      cells.push(pickSt(st.bgImageRaw, String(imgs[bi]), imgLabel(imgs[bi]), "bgImage", sample, st, 2));
    }
  } else {
    cells.push(head("插件目录里还没有图片。用上面的「导入」加一张，或把 png/jpg 放进 files/plugins/barcode/"));
  }
  cells.push(head("照片强度（只影响中心载码块的明暗间隔，照片本身始终全对比度）"));
  // 0 单独成一格：它是「关」。中间 40/60/80/100 是四档实际强度。
  // 不做成 0~100 连续可调——面板没有滑杆，铺 101 个格子等于让用户点一百下。
  //
  // 【档位说明为什么是现在这样】实测（2 类照片 × 模块边长 9~27px × 原图/缩800/
  // 缩800+模糊）中心块亮度间隔 255 / 215 / 175 三档全部可解，145 档模糊后失手。
  // 所以 100（间隔 255）是既最稳、照片又最完整的那一档——推荐值就是 100，
  // 低档只是让中心块更融图，不是让照片更清楚。
  cells.push(pickSt(st.bgStrength, "0", "关", "bgStrength", sample, st, 2));
  var bgs2 = ["40", "60", "80", "100"];
  for (var bs = 0; bs < bgs2.length; bs++) {
    cells.push(pickSt(st.bgStrength, bgs2[bs], bgs2[bs] + "%", "bgStrength", sample, st, 1));
  }
  cells.push(head("推荐 100%：中心块纯黑/纯白，最稳。降低只是让中心块更贴照片的亮度，不会让照片更清楚"));
  cells.push(head("生成后会本机自解一次：读不回来就在结果页提示调高，图照样给你"));

  // ── 图上印出码的内容 ──
  //
  // 放在背景图之后、生成参数之前：它和背景图同属「让这张码更像一张卡片」
  // 的外观项，而不是生成逻辑的一部分。
  //
  // 【为什么这一格要说清「太长不显示」】用户开了之后发现某些内容没印字，
  // 如果没提前讲明白，会以为是功能坏了。宁可先讲清楚这是设计选择。
  cells.push(head("— 图上印出码的内容 —"));
  cells.push(head("开了之后，码下面会印一行内容，图发出去对方不用扫就知道是什么"));
  cells.push(head("太长（一行放不下）就不印——不截断不折行，半截链接比不印更误导"));
  cells.push(pickSt(st.caption === "true" ? "true" : "false", "true",
    "印出内容", "caption", sample, st, 2));
  cells.push(pickSt(st.caption === "true" ? "true" : "false", "false",
    "不印", "caption", sample, st, 2));
  if (st.caption === "true") {
    cells.push(head("文字大小"));
    var capSizes = ["小", "中", "大"];
    for (var cs = 0; cs < capSizes.length; cs++) {
      cells.push(pickSt(st.captionSize, capSizes[cs], capSizes[cs], "captionSize", sample, st));
    }
  }

  cells.push(head("— 生成参数 —"));
  // 显示的是「实际会用的等级」而不是设置里存的值：加了 logo 时插件会自动抬到 H，
  // 若这里照旧勾着 M，用户会以为 H 没生效，再点一次 M 又以为改回来了。
  var ecShown = ecForLogo(st.logo, st.ec);
  cells.push(head(st.logo
    ? "纠错等级（已加 logo，自动用 H；想让 logo 更大也不掉识别率就保持 H）"
    : "纠错等级（越高越耐遮挡，同等内容需要更多像素；加 logo 会自动切到 H）"));
  var ecs = ["L", "M", "Q", "H"];
  for (var e = 0; e < ecs.length; e++) {
    cells.push(pickSt(ecShown, ecs[e], ecs[e], "ec", sample, st));
  }
  cells.push(head("图片尺寸（1024 以下发到聊天软件会被压成有损缩略图，码可能扫不动）"));
  // 只留三档：1024（=自适应/推荐）、512、768。
  // 不再单列一个「1024」选项——它和「1024（推荐）」下发的值是同一个，
  // 并排放两格会让人以为有区别，还会让勾选态只落在其中一格上。
  // 512/768 保留：本机自己扫、或只插入输入框不发送时，小图更省。
  var sizes = ["0", "512", "768"];
  for (var z = 0; z < sizes.length; z++) {
    var sizeLabel = sizes[z] === "0"
      ? "1024（推荐）"
      : sizes[z] + "（易被压缩）";
    cells.push(pickSt(st.size, sizes[z], sizeLabel, "size", sample, st));
  }

  // ── 码外白边（静区） ──
  //
  // 【为什么这一项值得单独给个开关】它是「码占画面多少」的直接旋钮：
  // 33 模块的码从静区 4 收到 1，白边从 264px 降到 66px，同样的 1024 画布
  // 里码本身能大将近 30%。想要「码尽量显眼」和想要「贴在海报上不突兀」
  // 是两种真实需求，原先写死 2 模块两头都照顾不到。
  cells.push(head("— 码外白边（静区）—"));
  cells.push(head("二维码四周留白的宽度，按模块算。留白越少，码在同样尺寸的图里占得越大", 4));
  cells.push(head("规范要求 4 模块。实测 1~4 都能扫（本机自解 492 次全过），差别在观感和贴图", 4));
  var qzs = ["1", "2", "3", "4"];
  for (var qz = 0; qz < qzs.length; qz++) {
    var qzLabel = qzs[qz] === "1" ? "1 最窄"
      : qzs[qz] === "4" ? "4 规范" : qzs[qz] + " 模块";
    cells.push(pickSt(st.margin, qzs[qz], qzLabel, "margin", sample, st));
  }
  cells.push(head("2 是默认：安全与码够大的平衡点。选 1 时码最大，但别把它贴到深色背景上"
    + "——白边就那么一圈，周围颜色一深，相机就分不清码的边界在哪", 4));

  cells.push(head("— 恢复 —"));
  cells.push({
    text: "恢复经典黑白",
    span: 4,
    // 恢复默认同时重画预览：恢复完还要再点一次「生成预览」的话，用户会以为没生效
    commit: styleMsg({
      fg: "", fg2: "", bg: "", bg2: "", gradient: "none", angle: "0",
      shape: "square", eyeFrame: "square", eyeBall: "square", eyeColor: "", eyeRingAlpha: "100",
      logo: "", logoScale: "22", logoMargin: "8", ec: "M", size: "0",
      // 静区也归位：它和 ec / size 一样是「生成参数」。留着一个用户早先
      // 为了别处设的 1 模块，下次用这个按钮当「回到能扫的默认」时会意外偏窄。
      margin: "2",
      // 背景图也算「外观」的一部分：恢复经典黑白却留着照片，用户会发现
      // 「恢复了但还是花的」，而这正是最容易困惑的组合。
      bgImage: "", bgStrength: "0",
      // 码下文字同理：它也是叠加在码上的一层装饰。只清图不清字，
      // 「恢复」之后码下面还挂着一行文字，看着像没恢复干净。
      caption: "false", captionSize: "中"
    }, sample, st)
  });
  return { type: "grid", cols: 4, cells: cells };
}

// ===== 入口 =====

function renderPanel(query, ctx) {
  ctx = ctx || {};
  var st = settingsOf(ctx);
  var act = (ctx.input && ctx.input.action) || ctx.action || {};
  var code = act.code || null;
  var op = code && code.op ? code.op : "";

  var gen = buildGenerate(query, ctx, st, op === "encode" && !(code && code.preview) ? code : null);
  var scan = buildScan(ctx, op === "decode" ? code : null);
  var style = buildStyle(st, ctx, query, op === "encode" && code && code.preview ? code : null);

  // 页签顺序：生成 → 外观 → 识别。
  //
  // 【为什么外观排第二】本插件的差异点就在自定义能力（配色/形状/定位角/logo），
  // 识别只是一次性动作。原来顺序是「生成 → 识别 → 外观」，外观被挤到最后一格，
  // 用户根本注意不到这个插件还能改样式——功能再全也等于没有。
  //
  // 【位置必须固定】宿主 tabState 对根层用下标记忆（PluginPanelRenderer 里
  // `ts.set("", i)` 按页签名反查下标后存的是 i）。页序一变，记住的下标就
  // 指向别的页——用户调完颜色回来会落在「识别」页。所以顺序一旦定下就不再动。
  //
  // 「该看哪一页」用 activeTab 声明，宿主渲染时切过去。
  // 只有「产生了结果」才声明：写设置后的重渲染不带 action，此时**不能**声明，
  // 否则用户在「外观」页调一个颜色就被弹回「生成」页，调第二项又要手动点回来。
  // 空串 = 不干预，沿用宿主记住的当前页。
  var active = "";
  if (op === "decode") active = "识别";
  // 预览不回生成页：用户正在外观页调参，要留在原地看效果
  else if (op === "encode" && code && !code.preview) active = "生成";
  else if (op === "encode" && code && code.preview) active = "外观";

  return {
    type: "tabs",
    activeTab: active,
    tabs: [
      { label: "生成", body: gen },
      { label: "外观", body: style },
      { label: "识别", body: scan }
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
