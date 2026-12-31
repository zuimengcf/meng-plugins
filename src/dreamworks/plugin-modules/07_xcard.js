/* ============================ X 分享卡片版式 ============================ */

/* 十套配色，对齐 X 自己皮肤与十款模板
 * （black 黑色经典 / white 纯白简洁 / navy 大字金句 / gradient 蓝紫渐变 /
 *   dim 暗色 / paper 暖纸 / mint 薄荷 / sakura 樱花 / sunset 落日 / violet 紫夜）。
 *
 * 每套不只有颜色：还带正文尺寸 size、字重 weight、行高比 lh，以及
 * grad（渐变底）、markLogo（整幅 X 水印）、shadow（投影+描边）、bar（金边条）、
 * av（兜底头像渐变色）。所以「换主题」是整套版式重画，不是只换颜色值——
 * 只换颜色的话渐变主题会变成一张纯蓝底普通卡片（用户实测过）。 */
var XC_THEME = {
  black:    { outer: "#000000", panel: "#000000", ink: "#e7e9ea", sub: "#71767b",
              line: "#2f3336", media: "#16181c", mark: "rgba(255,255,255,.05)",
              accent: "#1d9bf0", link: "#1d9bf0", av: ["#1d9bf0", "#7856ff"],
              size: 35, weight: 500, lh: 1.32 },
  white:    { outer: "#ffffff", panel: "#ffffff", ink: "#0f1419", sub: "#536471",
              line: "#d8e2ea", media: "#eff3f4", mark: "rgba(15,20,25,.045)",
              accent: "#1d9bf0", link: "#1d9bf0", av: ["#1d9bf0", "#7856ff"],
              size: 35, weight: 500, lh: 1.32 },
  navy:     { outer: "#081423", panel: "#0d1b2e", ink: "#f2f6fb", sub: "#93a7bd",
              line: "#22364f", media: "#16283f", mark: "rgba(255,255,255,.055)",
              accent: "#f5b942", link: "#5eb2f2", av: ["#f5b942", "#e07b39"],
              size: 52, weight: 700, lh: 1.34,
              bar: true, markLogo: true, shadow: true },
  gradient: { outer: "#1d9bf0", panel: "rgba(10,10,40,.30)", ink: "#ffffff",
              sub: "rgba(255,255,255,.85)", line: "rgba(255,255,255,.38)",
              media: "rgba(0,0,0,.22)", mark: "rgba(255,255,255,.13)", accent: "#ffffff",
              link: "#cfeaff", av: ["#ffffff", "#ffd6f2"],
              size: 46, weight: 800, lh: 1.34,
              grad: ["#1d9bf0", "#7856ff", "#f91880"], markLogo: true, shadow: true },
  dim:      { outer: "#15202b", panel: "#15202b", ink: "#f7f9f9", sub: "#8b98a5",
              line: "#38444d", media: "#1e2732", mark: "rgba(255,255,255,.05)",
              accent: "#1d9bf0", link: "#1d9bf0", av: ["#1d9bf0", "#00ba7c"],
              size: 35, weight: 500, lh: 1.32 },
  paper:    { outer: "#f0e4cf", panel: "#fffaf0", ink: "#2b2118", sub: "#756552",
              line: "#e0d0b4", media: "#f0e6d2", mark: "rgba(120,85,30,.06)",
              accent: "#b7791f", link: "#1473b8", av: ["#c98a2d", "#8a5a2b"],
              size: 35, weight: 500, lh: 1.32, shadow: true },
  mint:     { outer: "#d7f2e4", panel: "#f7fffb", ink: "#0e2a1f", sub: "#47695a",
              line: "#b9e2cd", media: "#e1f3ea", mark: "rgba(10,110,70,.06)",
              accent: "#0f9d6c", link: "#0b7ea4", av: ["#12b981", "#0b7ea4"],
              size: 35, weight: 500, lh: 1.32, shadow: true },
  sakura:   { outer: "#fbdce8", panel: "#fff8fb", ink: "#33141f", sub: "#85566a",
              line: "#f0c6d8", media: "#fce7ef", mark: "rgba(190,60,110,.06)",
              accent: "#e7548c", link: "#1473b8", av: ["#f472b6", "#a855f7"],
              size: 35, weight: 500, lh: 1.32, shadow: true },
  sunset:   { outer: "#f59e0b", panel: "rgba(70,12,24,.30)", ink: "#ffffff",
              sub: "rgba(255,255,255,.88)", line: "rgba(255,255,255,.40)",
              media: "rgba(0,0,0,.22)", mark: "rgba(255,255,255,.13)", accent: "#ffffff",
              link: "#ffedbe", av: ["#ffffff", "#ffe3b3"],
              size: 42, weight: 700, lh: 1.34,
              grad: ["#f59e0b", "#ef4444", "#ec4899"], markLogo: true, shadow: true },
  violet:   { outer: "#17102b", panel: "#211740", ink: "#f1ecff", sub: "#b3a6d9",
              line: "#3a2d63", media: "#2a1f4d", mark: "rgba(255,255,255,.06)",
              accent: "#a78bfa", link: "#7dd3fc", av: ["#a78bfa", "#ec4899"],
              size: 35, weight: 500, lh: 1.32, shadow: true }
};
/* 主题的中文名与展示顺序（宿主预览页那排色块按这个顺序排、这样取标签）。 */
var XC_THEME_LABEL = {
  black: "深黑", white: "白底", navy: "藏青", gradient: "渐变",
  dim: "暗色", paper: "暖纸", mint: "薄荷", sakura: "樱花",
  sunset: "落日", violet: "紫夜"
};
var XC_THEME_ORDER = ["black", "white", "navy", "gradient", "dim",
                      "paper", "mint", "sakura", "sunset", "violet"];
/** X 的徽标（24×24 视口）。形状是固定数据，拼不出来，只能给路径。 */
var XC_LOGO = "M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68" +
              "l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z";

/**
 * 粗略量一行字宽（单位：倍字号）。
 *
 * 【为什么只能估】插件沙箱量不到字宽（没有 Canvas 的 measureText）。但版式需
 * 要知道「昵称多宽、徽章放哪、正文几行」——所以按码点类型估算：CJK/全角算 1 个
 * 字宽，拉丁字母与数字算 0.5，标点算 0.45。宿主真正绘制时还会按实测再折行，
 * 这里只用于「摆位置」的粗排（比如徽章偏一点不致命，但挤到文字上就难看）。
 * 徽章位置交给宿主的 after 锚点精确对，**不依赖**这个估算。
 */
function xcTextW(s, size) {
  var w = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0x1100 && (c <= 0x115f || c === 0x2329 || c === 0x232a ||
        (c >= 0x2e80 && c <= 0xa4cf && c !== 0x303f) || (c >= 0xac00 && c <= 0xd7a3) ||
        (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) ||
        (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6))) w += 1;
    else if (c === 32) w += 0.28;
    else if (c > 0x2000) w += 0.9;
    else w += 0.52;
  }
  return w * size;
}

/** 按宽度估行数（与宿主同一套「逐字折行」的近似）。 */
function xcEstLines(text, maxW, size, lineH) {
  var lh = size * lineH;
  var lines = 0;
  var paras = String(text || "").split("\n");
  for (var i = 0; i < paras.length; i++) {
    var n = Math.max(1, Math.ceil(xcTextW(paras[i], size) / maxW));
    lines += n;
  }
  return { lines: lines, h: Math.max(1, lines) * lh };
}

/**
 * 把一份推文数据排成「绘制指令表」。
 *
 * 【为何要算版式而不是直接把字段丢给宿主】宿主只该有一支笔。版式（列宽、圆角、
 * 间距、配图怎么分格、数据行怎么等分）都是这张卡片自己的事，留在插件里，
 * 下一个插件要画别的卡片就不用改宿主。
 *
 * @param card  {name, handle, date, verified, text, images[], stats[], avatar}
 * @param W/H   画布尺寸
 * @param theme 配色名
 */
/* ============================ X 分享卡片版式（高度自适应） ============================
 * 布局照 X 帖子详情页：作者行 / 正文 / 配图 / 时间行 / 互动行。
 * 【高度不预设】只定宽度，高度由内容逐段累加（正文实际行数、配图实际高度、
 * 算完的 timeH/statsH 各自有或没有）。所以：不裁切、不留大片空白、不为凑
 * 比例缩字号或压图。
 *
 * 【为什么行数由插件算】画布高 = 全部内容之和，站点在于「正文占几行」。
 * 插件只能估字宽（xcTextW），宿主才能精确量。所以：插件用 xcWrap 算行数定高度，
 * 再把行数组交给宿主用 fillTextLines 画——**宿主不重算折行**，两边一套规则。
 * 估得稍不准时也只是差几个像素的内边距，不会像重算那样差一整行。
 */
function xBuildCard(card, W, theme) {
  W = Math.max(320, Math.round(W || 1080));
  var themeName = (XC_THEME[theme] ? theme : "black");
  var t = XC_THEME[themeName];
  var s = W / 1080;                      // 排版单位：以 1080 宽为基准
  var name0 = String(card.name || "昵称");
  var handle0 = "@" + String(card.handle || "handle").replace(/^@+/, "");
  var body = String(card.text || "");
  /* 【最多 9 张】与 X 自己一致：1 张整宽、2–3 张按旧拼法、4 张 2×2、5–9 张三列。 */
  var imgs = (card.images || []).slice(0, 9);
  var stats = card.stats || null;
  var hasMedia = imgs.length > 0;
  var withImg = !!(card.time || card.date || card.views);
  var showStats = !!stats && card.showStats !== false;
  /* 展示用正文。card.translation（译文）在时，正文下面多一行「显示翻译」——
   * 模板 opt.showTranslation + opt.translationText。 */
  var showTranslation = !!card.showTranslation;
  var cmds = [];

  /* ---- 尺寸 token（全部乘 s）---- */
  var outer = 12 * s;
  var panelW = W - 2 * outer;
  var padX = 31 * s, contentW = panelW - 2 * padX;
  var padY = 26 * s;
  var headerH = 64 * s, avatarR = headerH / 2;
  var gapA = 20 * s, gapB = 20 * s, gapMedia = 20 * s;
  var transH = showTranslation ? 30 * s : 0;
  var gapTrans = showTranslation ? 12 * s : 0;
  var timeH = withImg ? 28 * s : 0;
  var gapStats = 18 * s;
  var statsH = showStats ? 68 * s : 0;
  var padBottom = showStats ? 14 * s : padY;
  var weight = t.weight;
  var textSize = t.size * s;
  var lh = textSize * t.lh;
  var textLines = xcWrap(body, contentW, textSize).lines;
  var textH = textLines.length * lh;

    /* 配图高：单图按原比例；多图「铺满」用 16:9，多图「完整显示」按图比例撑高 ---- */
  var mediaW = 0, mediaH = 0;
  var mediaGap = 2 * s;
  if (hasMedia) {
    mediaW = contentW;
    if (imgs.length === 1) {
      var iw0 = card.imageW || 0, ih0 = card.imageH || 0;
      var aspect = (iw0 && ih0) ? iw0 / ih0 : 16 / 9;
      mediaH = mediaW / aspect;
    } else if (imgs.length >= 4) {
      /* 【4 张及以上：九宫格裁切，不完整展示】4 张 2×2，5–9 张三列；
       * 格高 = 格宽（方格），末行不满就靠左留空，不拉伸。
       * 与卡片模板一致：不再按原图比例撑高，竖图也不会把卡撑爆。 */
      var gCols = imgs.length === 4 ? 2 : 3;
      var gRows = Math.ceil(imgs.length / gCols);
      var gCell = (mediaW - mediaGap * (gCols - 1)) / gCols;
      mediaH = gRows * gCell + (gRows - 1) * mediaGap;
    } else if (card.imageFit === "contain") {
      /* 【尺寸未知也走这条】og 页没有 og:image:width/height，mosaic 里拆出来的
       * 原图 width/height 是 0——以前 `&& card.imageW > 0` 把这条挡住，直接掉进
       * 16:9 扁格，竖图 contain 进去就缩成小小一块（用户：「高度和宽度不够」）。
       * 没尺寸时按 X 竖图常见的 2:3 估一个比例，格子按它撑高。 */
      var refAspect = (card.imageW > 0 && card.imageH > 0) ? (card.imageW / card.imageH) : (2 / 3);
      /* 【完整显示时按图比例撑高格子】多图默认 16:9 扁格：竖图 contain 进去会被
       * 等比缩到几乎只剩一条（用户看到的就是「完整显示 → 图变小」）。
       * 这里用参考图（首图）的宽高比反推格高：格宽 = 半幅宽，格高 = 格宽 / 比例，
       * 让 contain 的图刚好铺满格子。2 张 = 一行，3/4 张 = 两行。
       * 【2.8.9 高度上限收紧】之前单格上限 0.9×整幅宽（2160 画布 × 2 行 ≈
       * 3900px 高），整卡 ARGB_8888 位图逼近 30MB，再加 4 张全尺寸原图解码，
       * Bitmap.createBitmap 直接 OOM——canvas 崩了，宿主 catch 住返回 null，
       * 用户看到的就是「多图卡片整张不出来」。
       * 现在总高预算按画布宽收紧：mediaW*2.2 封顶（1080 画布 ≈ 2376，
       * 2160 画布 ≈ 4752），单格 = (预算 - gap)/行数。竖图最多撑到这里，
       * 超过就让 contain 缩一点（比整张卡画不出来好得多）。 */
      var budget = mediaW * 2.2;
      var rows = (imgs.length === 2) ? 1 : 2;
      var cellH = (budget - mediaGap * (rows - 1)) / rows;
      var fitH = (mediaW - mediaGap) / 2 / refAspect;
      cellH = Math.min(cellH, fitH);
      mediaH = imgs.length === 2 ? cellH : cellH * 2 + mediaGap;
    } else mediaH = mediaW * 9 / 16;
  }

  /* ---- 高度逐段累加 ---- */
  var panelH = padY + headerH + gapTrans + transH + gapA + textH
    + (hasMedia ? gapB + mediaH : 0)
    + (withImg ? (hasMedia ? gapMedia : gapB) + timeH : 0)
    + (showStats ? (withImg ? gapStats : gapB) + statsH : 0)
    + padBottom;
  var H = Math.round(panelH + 2 * outer);
  panelH = H - 2 * outer;                 // 取整差额并入下边距

  /* ---- 背景：有 grad 就渐变底 + 两枚装饰圆，否则纯色 ---- */
  cmds.push({ c: "clearRect", x: 0, y: 0, w: W, h: H });
  if (t.grad) {
    cmds.push({ c: "fillStyle", grad: t.grad, stops: [0, 0.55, 1],
                x0: 0, y0: 0, x1: W, y1: H });
    cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });
    cmds.push({ c: "fillStyle", v: "rgba(255,255,255,.10)" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: W * 0.96, y: 0, r: W * 0.42, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fill" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: W * 0.02, y: H, r: W * 0.34, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fill" });
  } else {
    cmds.push({ c: "fillStyle", v: t.outer });
    cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });
  }
  /* 背景大水印 X（navy / gradient / sunset ...） */
  if (t.markLogo) {
    xPushLogo(cmds, (W - W * 0.92) / 2, (H - W * 0.92) / 2, W * 0.92, t.mark);
  }

  var panelX = outer, panelY = outer;
  var x = panelX + padX, y = panelY + padY;

  /* ---- 帖子面板 ---- */
  cmds.push({ c: "save" });
  if (t.shadow) {
    cmds.push({ c: "shadow", color: "rgba(0,0,0,.28)", blur: 34 * s, dy: 12 * s });
  }
  cmds.push({ c: "fillStyle", v: t.panel });
  xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
  cmds.push({ c: "fill" });
  cmds.push({ c: "restore" });
  if (t.bar) {                            // 大字金句的金色边条
    cmds.push({ c: "save" });
    xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
    cmds.push({ c: "clip" });
    cmds.push({ c: "fillStyle", v: t.accent });
    cmds.push({ c: "fillRect", x: panelX, y: panelY, w: 9 * s, h: panelH });
    cmds.push({ c: "restore" });
  }
  if (t.shadow) {
    cmds.push({ c: "save" });
    xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.8 * s) });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
  }

  /* ---- 作者行：头像 + 昵称/认证、@username 两行 + 右侧··· ----
   * 头像两形状：rounded（方形圆角，默认）/ circle（圆形）。
   * 【为什么用 clip + drawImage 而不是 drawImage 的 r】模板画的是
   * rr()+clip() 或 arc()+clip()，这里照搬——r 只能做圆角矩形。 */
  var cx = x + avatarR, cy = y + avatarR;
  var avatarRad = avatarR * 0.44;
  var avatarCircle = card.avatarShape === "circle";
  function xcAvatarPath() {
    if (avatarCircle) {
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "arc", x: cx, y: cy, r: avatarR, a0: 0, a1: Math.PI * 2 });
      cmds.push({ c: "closePath" });
    } else {
      xPushRR(cmds, x, y, 2 * avatarR, 2 * avatarR, avatarRad);
    }
  }
  cmds.push({ c: "save" });
  xcAvatarPath();
  cmds.push({ c: "clip" });
  /* 真头像先画（cover 铺满），没下到就露出兜底渐变块 + 首字。 */
  if (card.avatar) {
    cmds.push({ c: "drawImage", url: card.avatar, x: x, y: y,
                w: 2 * avatarR, h: 2 * avatarR, fit: "cover" });
  }
  if (card.avatarAlt) {
    cmds.push({ c: "drawImage", url: card.avatarAlt, x: x, y: y,
                w: 2 * avatarR, h: 2 * avatarR, fit: "cover" });
  }
  if (!card.avatar && !card.avatarAlt) {
    cmds.push({ c: "fillStyle", grad: t.av,
                x0: cx - avatarR, y0: cy - avatarR, x1: cx + avatarR, y1: cy + avatarR });
    cmds.push({ c: "fillRect", x: x, y: y, w: 2 * avatarR, h: 2 * avatarR });
    var initial = String(card.initial || name0.slice(0, 1)).slice(0, 2);
    cmds.push({ c: "fillStyle", v: t.grad ? "#333" : "#ffffff" });
    cmds.push({ c: "textAlign", v: "center" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "font", size: avatarR * (initial.length > 1 ? 0.62 : 0.92), bold: true });
    cmds.push({ c: "fillText", text: initial, x: cx, y: cy + avatarR * 0.04 });
  }
  cmds.push({ c: "restore" });
  /* 头像描边圈 */
  cmds.push({ c: "save" });
  xcAvatarPath();
  cmds.push({ c: "strokeStyle", v: t.line });
  cmds.push({ c: "lineWidth", v: Math.max(1, 1.5 * s) });
  cmds.push({ c: "stroke" });
  cmds.push({ c: "restore" });

  var tx = x + 2 * avatarR + 15 * s;
  var availW = contentW - (tx - x) - 56 * s;   // 右侧给「···」留位
  var nameRowY = y + headerH * 0.27;
  var handleRowY = y + headerH * 0.74;
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillStyle", v: t.ink });
  cmds.push({ c: "font", size: 29 * s, bold: true });
  /* id="uname"：量完把右边缘写进 vars，徽章用 "@uname+21s" 定位。 */
  cmds.push({ c: "fillText", id: "uname", text: name0, x: tx, y: nameRowY,
              maxW: card.verified ? availW - 38 * s : availW });
  if (card.verified) {
    xPushVerified(cmds, "@uname+" + (21 * s), nameRowY, 14 * s, card.badgeColor || "gold");
  }
  cmds.push({ c: "fillStyle", v: t.sub });
  cmds.push({ c: "font", size: 25 * s, bold: false });
  cmds.push({ c: "fillText", text: handle0, x: tx, y: handleRowY, maxW: availW });
  /* 作者行最右侧的灰色「···」 */
  cmds.push({ c: "fillStyle", v: t.sub });
  for (var di = 0; di < 3; di++) {
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: x + contentW - 4 * s - (2 - di) * 12 * s, y: nameRowY,
                r: 3.4 * s, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fill" });
  }
  y += headerH;

  /* ---- 「显示翻译」行（可选）：地球小图标 + 文字 ---- */
  if (showTranslation) {
    y += gapTrans;
    var trMid = y + transH / 2, gr = 11 * s;
    cmds.push({ c: "save" });
    cmds.push({ c: "strokeStyle", v: t.link });
    cmds.push({ c: "lineWidth", v: Math.max(1.4, 2.2 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: x + gr, y: trMid, r: gr, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "ellipse", x: x + gr, y: trMid, rx: gr * 0.45, ry: gr,
                a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: x, y: trMid });
    cmds.push({ c: "lineTo", x: x + 2 * gr, y: trMid });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
    cmds.push({ c: "fillStyle", v: t.link });
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "font", size: 24 * s, bold: false });
    cmds.push({ c: "fillText", text: String(card.translationText || "显示翻译"),
                x: x + 2 * gr + 9 * s, y: trMid + s });
    y += transH;
  }
  y += gapA;

  /* ---- 正文：整宽，不缩进；行数组已经算好 ---- */
  cmds.push({ c: "fillStyle", v: t.ink });
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "alphabetic" });
  cmds.push({ c: "font", size: textSize, bold: weight >= 700 });
  if (t.grad) {
    cmds.push({ c: "shadow", color: "rgba(0,0,0,.18)", blur: 14 * s, dy: 3 * s });
  }
  cmds.push({ c: "fillTextLines", lines: textLines, x: x, y: y + textSize,
              lineHeight: lh });
  if (t.grad) cmds.push({ c: "shadow" });
  y += textH;

  /* ---- 配图 ---- */
  if (hasMedia) {
    y += gapB;
    var mx = x + (contentW - mediaW) / 2;
    var gap = mediaGap, hw = (mediaW - gap) / 2, hh = (mediaH - gap) / 2;
    var n = imgs.length;
    var cells = n === 1 ? [[mx, y, mediaW, mediaH]]
      : n === 2 ? [[mx, y, hw, mediaH], [mx + hw + gap, y, hw, mediaH]]
      : n === 3 ? [[mx, y, hw, mediaH], [mx + hw + gap, y, hw, hh],
                   [mx + hw + gap, y + hh + gap, hw, hh]]
      : (function () {
          /* 4 张 2×2；5–9 张三列方格，末行不满靠左。格高 = 格宽（裁切显示）。 */
          var cols = n === 4 ? 2 : 3;
          var cell = (mediaW - gap * (cols - 1)) / cols;
          var out = [];
          for (var ci0 = 0; ci0 < n; ci0++) {
            out.push([mx + (ci0 % cols) * (cell + gap),
                      y + Math.floor(ci0 / cols) * (cell + gap), cell, cell]);
          }
          return out;
        })();
    cmds.push({ c: "save" });
    xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
    cmds.push({ c: "clip" });
    cmds.push({ c: "fillStyle", v: t.media });
    cmds.push({ c: "fillRect", x: mx, y: y, w: mediaW, h: mediaH });
    for (var ci = 0; ci < cells.length && ci < imgs.length; ci++) {
      var cell = cells[ci];
      cmds.push({ c: "save" });
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "rect", x: cell[0], y: cell[1], w: cell[2], h: cell[3] });
      cmds.push({ c: "clip" });
      cmds.push({ c: "fillStyle", v: t.media });
      cmds.push({ c: "fillRect", x: cell[0], y: cell[1], w: cell[2], h: cell[3] });
      /* 4 张及以上一律裁切填满（九宫格），不受 imageFit 影响。 */
      var fitOpt = n >= 4 ? "cover" : (n === 1 || card.imageFit === "contain") ? "contain" : "cover";
      cmds.push({ c: "drawImage", url: imgs[ci], x: cell[0], y: cell[1],
                  w: cell[2], h: cell[3], fit: fitOpt });
      cmds.push({ c: "restore" });
    }
    cmds.push({ c: "restore" });
    cmds.push({ c: "save" });
    xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
    y += mediaH;
  }

  /* ---- 完整时间行：4:55 · 2026年12月19日 · 96.4万 浏览 ---- */
  var timeParts = [];
  if (card.time) timeParts.push({ text: String(card.time), bold: false });
  if (card.date) timeParts.push({ text: String(card.date), bold: false });
  if (card.views) {
    timeParts.push({ text: String(card.views), bold: true });
    timeParts.push({ text: "浏览", bold: false, tight: true });
  }
  if (withImg) y += hasMedia ? gapMedia : gapB;
  var timeSize = 25 * s;
  function xcTimeW(sz) {
    var w = 0;
    for (var i = 0; i < timeParts.length; i++) {
      if (i) w += xcTextW(timeParts[i].tight ? " " : " \u00b7 ", sz);
      w += xcTextW(timeParts[i].text, sz);
    }
    return w;
  }
  while (timeParts.length && xcTimeW(timeSize) > contentW && timeSize > 16 * s) timeSize -= s;
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  /* 【逐段链式定位：用宿主实测的右边缘，不再累加估算字宽】
   * 模板是 ctx.measureText(每段).width 一路累加出来的真实宽度；
   * 插件这边的 xcTextW 只是「按字符类别估」，粗体数字、`·`、空格都估不准，
   * 误差逐段累积到后面 → 「96.4万 浏览」上一段多出一截空、数字和「浏览」贴在一起。
   * 宿主的 fillText 支持 id：量完把「右边缘绝对 x」写进 vars，下一段用
   * "@id" 当起点即可——等价于模板的 cursorX += measureText().width。 */
  var timeCur = x;           // 下一段的起点：初值是内容左边界，之后是上一段实测右边缘
  var timeId = "";
  for (var ti = 0; ti < timeParts.length; ti++) {
    var tp = timeParts[ti];
    if (ti) {
      var sep = tp.tight ? " " : " \u00b7 ";
      var sepId = "tc" + ti + "s";
      cmds.push({ c: "fillStyle", v: t.sub });
      cmds.push({ c: "font", size: timeSize, bold: false });
      cmds.push({ c: "fillText", id: sepId, text: sep, x: timeCur, y: y + timeH / 2 });
      timeCur = "@" + sepId;
    }
    var tid = "tc" + ti;
    cmds.push({ c: "fillStyle", v: tp.bold ? t.ink : t.sub });
    cmds.push({ c: "font", size: timeSize, bold: !!tp.bold });
    cmds.push({ c: "fillText", id: tid, text: tp.text, x: timeCur, y: y + timeH / 2 });
    timeCur = "@" + tid;
    timeId = tid;
  }
  y += timeH;
  /* ---- 分隔线 + 六项互动行 ---- */
  if (showStats) {
    y += withImg ? gapStats : gapB;
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: x, y: y });
    cmds.push({ c: "lineTo", x: x + contentW, y: y });
    cmds.push({ c: "stroke" });
    /* 回复 / 转帖 / 喜欢 / 浏览量带数字，书签 / 分享只有图标；
     * 浏览量与时间行共用 card.views（stats.views 可单独覆盖）。 */
    var values = [stats.reply, stats.repost, stats.like,
                  (stats.views !== undefined && stats.views !== null)
                    ? stats.views : card.views, null, null];
    var iconSize = 29 * s, midY = y + statsH / 2;
    var slot = (contentW - iconSize) / 5;
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "middle" });
    for (var vi = 0; vi < 6; vi++) {
      var ix = x + iconSize / 2 + vi * slot;
      xPushIcon(cmds, vi, ix, midY, iconSize, t.sub);
      var v = values[vi];
      if (v !== null && v !== undefined && v !== "") {
        /* 值太宽就缩字号（模板 while fs > 15s && measureText > slot-iconSize-14s） */
        var fs = 26 * s;
        while (fs > 15 * s && xcTextW(String(v), fs) > slot - iconSize - 14 * s) fs -= s;
        cmds.push({ c: "fillStyle", v: t.sub });
        cmds.push({ c: "font", size: fs, bold: false });
        cmds.push({ c: "fillText", text: String(v),
                    x: ix + iconSize / 2 + 5 * s, y: midY + 1.5 * s });
      }
    }
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: x, y: y + statsH });
    cmds.push({ c: "lineTo", x: x + contentW, y: y + statsH });
    cmds.push({ c: "stroke" });
  }

  return { name: name0, width: W, height: H, bg: t.outer, cmds: cmds,
           theme: themeName };
}
