/* ============================ Pixiv 分享卡片版式（高度自适应） ============================
 * 宽度固定（默认 1080），高度由内容逐段累加：
 *   头部（pixiv 圆标 + 标题/作者 + 「N 张」徽章）
 *   → 主图（按原比例，整张不裁切）
 *   → 标签胶囊行（超 8 个就用 …）
 *   → 底部（作品号 + 链接）
 *
 * 【为什么图一定完整】媒体框的宽高比就是原图的宽高比（mediaH = contentW * ih / iw），
 * 所以图铺进去刚好贴满，既不留黑边也不裁切。imageW/imageH 拿不到时才退回 16:9。
 */
var PX_THEME = {
  outer: "#0a0a0c", panel: "#17171b", border: "#2a2a32",
  ink: "#e9e9ee", sub: "#8b8b98", dim: "#5e5e6b",
  tagBg: "#23232c", media: "#101014", pixiv: "#0096fa"
};
function pBuildCard(card, W) {
  W = Math.max(320, Math.round(W || 1080));
  var s = W / 1080;
  var t = PX_THEME;
  /* 【可开关的段落】P 卡默认与老版完全一致；宿主设置 pCardTags/pCardFoot 为
   * "false" 时（switch 传字符串，这里显式 !== "false"，与 X 卡同规则）整段
   * 不画、高度也同步减掉，不是留白。 */
  var showTags = String(card.showTags !== undefined ? card.showTags : true) !== "false";
  var showFoot = String(card.showFoot !== undefined ? card.showFoot : true) !== "false";
  var cmds = [];
  var title = String(card.title || "（无题）");
  var author = String(card.author || "");
  var id = String(card.id || "");
  /* 【站点标记可换】定向抓取的图源不是 pixiv：foot 前缀与链接格式按来源走
   * （card.site 如 "danbooru"，card.link 为完整可点链接；不传就按 pixiv 老格式）。 */
  var site = String(card.site || "pixiv");
  var footLeft = card.foot || (site === "pixiv" ? ("pixiv \u00b7 " + id) : (site + (id ? " \u00b7 " + id : "")));
  var footRight = card.link || (site === "pixiv" ? ("pixiv.net /artworks/" + id) : "");
  var total = Math.max(0, Number(card.pageCount) || 0);
  var tags = (card.tags || []).slice(0, 8);
  var tagsMore = (card.tags || []).length > 8;
  /* 【多图】以前 P 卡只画第一张（card.image），多页作品在卡片上永远只能看到一个
   * 画面。现在 card.images 里放多张（最多 4 张），版式照 X 卡那一套：
   *   2 张 = 一行两格；3 张 = 左一右二；4 张 = 两行两格。 */
  var imgs = [];
  var _srcImgs = card.images || [];
  /* 【最多 9 张】与卡片模板一致：1 张整幅、2–3 张完整拼版、4 张 2×2、
   * 5–9 张三列方格（裁切填满）。 */
  for (var ii0 = 0; ii0 < _srcImgs.length && imgs.length < 9; ii0++) {
    if (_srcImgs[ii0]) imgs.push(String(_srcImgs[ii0]));
  }
  if (!imgs.length && card.image) imgs = [String(card.image)];
  var imgN = imgs.length;
  var imgRefs = card.imageRefs || [];
  function pImgRef(i) { return card.imageRef || imgRefs[i] || ""; }

  /* ---- 尺寸 token ---- */
  var outer = 12 * s;
  var panelW = W - 2 * outer;
  var padX = 31 * s, contentW = panelW - 2 * padX;
  var padTop = 22 * s;
  var markS = 40 * s;
  var titleS = 29 * s, bylineS = 25 * s, badgeS = 21 * s, tagS = 21 * s, footS = 23 * s;
  var titleLH = titleS * 1.3, bylineLH = bylineS * 1.3;
  var headerH = titleLH + 4 * s + bylineLH;
  if (headerH < markS) headerH = markS;
  var gapMedia = 20 * s, gapTags = 18 * s, gapFoot = 18 * s;
  var footPadTop = 22 * s, footPadBottom = 26 * s;
  var footH = footS * 1.3;

  /* ---- 徽章宽：\"4 张\" ---- */
  var badgeText = total > 1 ? (total + " 张") : "";
  var badgePadX = 14 * s;
  var badgeW = badgeText ? (xcTextW(badgeText, badgeS) + badgePadX * 2) : 0;

  /* ---- 主图高：单图按原比例；多图照 X 卡那套分格 ---- */
  var iw = Number(card.imageW) || 0, ih = Number(card.imageH) || 0;
  var mediaW = contentW;
  var mediaH = (iw > 0 && ih > 0) ? (mediaW * ih / iw) : (mediaW * 9 / 16);
  /* 【2.8.9 高度预算】Pixiv 竖图常见 2:3、1:2 甚至更长，按原比例铺满整幅宽
   * 会把画布撑到 4000+（宿主 height 上限 4000，且 ARGB_8888 位图几十 MB 直接
   * OOM → canvas 崩、图出不来）。媒体区最多 mediaW*2.2，超过就按预算封顶
   * （绘制用 contain 居中，图完整不裁切）。 */
  if (mediaH > mediaW * 2.2) mediaH = mediaW * 2.2;
  /* 多图：两列网格。2 张 = 一行两格；3 / 4 张 = 两行。
   * 格子高按首图比例定，总高同样受 mediaW*2.2 预算约束（超了整格等比缩）。 */
  var pGapM = 6 * s;
  var pCellW = (mediaW - pGapM) / 2;
  var pRows = imgN <= 2 ? 1 : 2;
  var pRefA = (iw > 0 && ih > 0) ? (iw / ih) : (2 / 3);
  var pCellH = pCellW / pRefA;
  var pBudget = mediaW * 2.2;
  var pFitH = (pBudget - pGapM * (pRows - 1)) / pRows;
  if (pCellH > pFitH) pCellH = pFitH;
  if (imgN > 1) mediaH = pRows === 1 ? pCellH : (pCellH * 2 + pGapM);
  /* 【4 张及以上：九宫格裁切】4 张 2×2、5–9 张三列方格，格高 = 格宽，
   * 末行不满靠左。与 X 卡 / 卡片模板一致，不再按首图比例撑高。 */
  var pGridCols = 0, pGridCell = 0;
  if (imgN >= 4) {
    pGridCols = imgN === 4 ? 2 : 3;
    var pGridRows = Math.ceil(imgN / pGridCols);
    pGridCell = (mediaW - pGapM * (pGridCols - 1)) / pGridCols;
    mediaH = pGridRows * pGridCell + (pGridRows - 1) * pGapM;
  }
  var hasImg = imgN > 0;

  /* ---- 标签行：按字数估计宽度折行 ---- */
  var tagRows = [];
  if (tags.length) {
    var row = [], rowW = 0;
    var tagGap = 9 * s;
    for (var ti2 = 0; ti2 < tags.length; ti2++) {
      var tw = xcTextW(tags[ti2], tagS) + 15 * s * 2;
      if (row.length && rowW + tagGap + tw > contentW) {
        tagRows.push({ items: row, w: rowW });
        row = []; rowW = 0;
      }
      if (row.length) rowW += tagGap;
      row.push({ text: tags[ti2], w: tw });
      rowW += tw;
    }
    if (tagsMore) {
      var mw = xcTextW("\u2026", tagS);
      if (row.length && rowW + tagGap + mw > contentW) {
        tagRows.push({ items: row, w: rowW });
        row = []; rowW = 0;
      }
      if (row.length) rowW += tagGap;
      row.push({ text: "\u2026", w: mw, more: true });
      rowW += mw;
    }
    if (row.length) tagRows.push({ items: row, w: rowW });
  }
  var tagChipH = tagS * 1.35 + 7 * s * 2;
  var tagGapY = 9 * s;
  var tagsH = tagRows.length
    ? (tagRows.length * tagChipH + (tagRows.length - 1) * tagGapY)
    : 0;

  /* ---- 高度逐段累加 ---- */
  var panelH = padTop + headerH
    + (hasImg ? gapMedia + mediaH : 0)
    + (showTags && tagRows.length ? gapTags + tagsH : 0)
    + (showFoot ? gapFoot + footPadTop + footH + footPadBottom : 0);
  var H = Math.round(panelH + 2 * outer);
  panelH = H - 2 * outer;

  /* ---- 背景 + 面板 ---- */
  cmds.push({ c: "clearRect", x: 0, y: 0, w: W, h: H });
  cmds.push({ c: "fillStyle", v: t.outer });
  cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });

  var panelX = outer, panelY = outer;
  var x = panelX + padX, y = panelY + padTop;
  cmds.push({ c: "fillStyle", v: t.panel });
  xPushRR(cmds, panelX, panelY, panelW, panelH, 24 * s);
  cmds.push({ c: "fill" });

  /* ---- 头部：作者头像（兜底渐变首字圆）+ 标题/作者 + 徽章 ----
   * 【不用 clip】与 X 卡同一理由：设备实测 arc+clip 块不显示。
   * 兜底圆 arc+fill，真头像 drawImage 的 r 圆形裁切。 */
  var markX = x, markY = y + (headerH - markS) / 2;
  var markCX = markX + markS / 2, markCY = markY + markS / 2;
  var avInitial = (author || "p").slice(0, 1);
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "arc", x: markCX, y: markCY, r: markS / 2, a0: 0, a1: Math.PI * 2 });
  cmds.push({ c: "fillStyle", grad: ["#0096fa", "#00c3ff"],
              x0: markX, y0: markY, x1: markX + markS, y1: markY + markS });
  cmds.push({ c: "fill" });
  cmds.push({ c: "fillStyle", v: "#ffffff" });
  cmds.push({ c: "font", size: markS * 0.52, bold: true });
  cmds.push({ c: "textAlign", v: "center" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillText", text: avInitial, x: markCX, y: markCY + 1 * s });
  if (card.avatar) {
    cmds.push({ c: "drawImage", url: card.avatar, x: markX, y: markY, w: markS, h: markS,
                fit: "cover", r: markS / 2, ref: card.avatarRef || "" });
  }

  var tx = markX + markS + 15 * s;
  var titleMax = contentW - (tx - x) - (badgeW ? badgeW + 15 * s : 0);
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillStyle", v: t.ink });
  cmds.push({ c: "font", size: titleS, bold: true });
  cmds.push({ c: "fillText", text: title, x: tx, y: y + titleLH * 0.55, maxW: titleMax });
  cmds.push({ c: "fillStyle", v: t.sub });
  cmds.push({ c: "font", size: bylineS, bold: false });
  cmds.push({ c: "fillText", text: author, x: tx, y: y + titleLH + 4 * s + bylineLH * 0.55,
              maxW: titleMax });

  if (badgeText) {
    var bx = x + contentW - badgeW;
    var bh = badgeS * 1.35 + 6 * s * 2;
    var by = y + (headerH - bh) / 2;
    cmds.push({ c: "fillStyle", v: "#1a2b38" });
    xPushRR(cmds, bx, by, badgeW, bh, bh / 2);
    cmds.push({ c: "fill" });
    cmds.push({ c: "fillStyle", v: t.pixiv });
    cmds.push({ c: "font", size: badgeS, bold: true });
    cmds.push({ c: "textAlign", v: "center" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "fillText", text: badgeText, x: bx + badgeW / 2, y: by + bh / 2 });
  }
  y += headerH;

  /* ---- 主图：单图整幅；多图按 2 列分格（照 X 卡：2 张一行、3/4 张两行）---- */
  if (hasImg) {
    y += gapMedia;
    var mx = x + (contentW - mediaW) / 2;
    if (imgN === 1) {
      cmds.push({ c: "save" });
      xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
      cmds.push({ c: "clip" });
      cmds.push({ c: "fillStyle", v: t.media });
      cmds.push({ c: "fillRect", x: mx, y: y, w: mediaW, h: mediaH });
      cmds.push({ c: "drawImage", url: imgs[0], x: mx, y: y, w: mediaW, h: mediaH,
                  fit: "contain", ref: pImgRef(0) });
      cmds.push({ c: "restore" });
      cmds.push({ c: "save" });
      xPushRR(cmds, mx, y, mediaW, mediaH, 26 * s);
      cmds.push({ c: "strokeStyle", v: t.border });
      cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
      cmds.push({ c: "stroke" });
      cmds.push({ c: "restore" });
    } else {
      var pCells;
      if (imgN === 2) pCells = [[mx, y, pCellW, pCellH], [mx + pCellW + pGapM, y, pCellW, pCellH]];
      /* 3 张照 X 卡：左一整高，右边两格上下叠 */
      else if (imgN === 3) pCells = [[mx, y, pCellW, mediaH],
                                     [mx + pCellW + pGapM, y, pCellW, pCellH],
                                     [mx + pCellW + pGapM, y + pCellH + pGapM, pCellW, pCellH]];
      else {
        /* 4 张 2×2、5–9 张三列方格，末行不满靠左。 */
        pCells = [];
        for (var pg = 0; pg < imgN; pg++) {
          pCells.push([mx + (pg % pGridCols) * (pGridCell + pGapM),
                       y + Math.floor(pg / pGridCols) * (pGridCell + pGapM),
                       pGridCell, pGridCell]);
        }
      }
      for (var pc = 0; pc < pCells.length && pc < imgN; pc++) {
        var pcl = pCells[pc];
        cmds.push({ c: "save" });
        xPushRR(cmds, pcl[0], pcl[1], pcl[2], pcl[3], 22 * s);
        cmds.push({ c: "clip" });
        cmds.push({ c: "fillStyle", v: t.media });
        cmds.push({ c: "fillRect", x: pcl[0], y: pcl[1], w: pcl[2], h: pcl[3] });
        /* 4 张及以上裁切填满（九宫格）；2–3 张仍然完整显示不裁切。 */
        cmds.push({ c: "drawImage", url: imgs[pc], x: pcl[0], y: pcl[1], w: pcl[2], h: pcl[3],
                    fit: imgN >= 4 ? "cover" : "contain", ref: pImgRef(pc) });
        cmds.push({ c: "restore" });
        cmds.push({ c: "save" });
        xPushRR(cmds, pcl[0], pcl[1], pcl[2], pcl[3], 22 * s);
        cmds.push({ c: "strokeStyle", v: t.border });
        cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
        cmds.push({ c: "stroke" });
        cmds.push({ c: "restore" });
      }
    }
    y += mediaH;
  }

  /* ---- 标签胶囊行 ---- */
  if (showTags && tagRows.length) {
    y += gapTags;
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "middle" });
    for (var ri = 0; ri < tagRows.length; ri++) {
      var tr = tagRows[ri];
      var cx2 = x;
      for (var ci2 = 0; ci2 < tr.items.length; ci2++) {
        var it = tr.items[ci2];
        if (!it.more) {
          cmds.push({ c: "fillStyle", v: t.tagBg });
          xPushRR(cmds, cx2, y, it.w, tagChipH, tagChipH / 2);
          cmds.push({ c: "fill" });
        }
        cmds.push({ c: "fillStyle", v: it.more ? t.dim : t.sub });
        cmds.push({ c: "font", size: tagS, bold: false });
        if (it.more) {
          cmds.push({ c: "textAlign", v: "left" });
          cmds.push({ c: "fillText", text: it.text, x: cx2, y: y + tagChipH / 2 });
        } else {
          cmds.push({ c: "textAlign", v: "center" });
          cmds.push({ c: "fillText", text: it.text, x: cx2 + it.w / 2, y: y + tagChipH / 2 });
        }
        cx2 += it.w + 9 * s;
      }
      y += tagChipH + tagGapY;
    }
    y -= tagGapY;
  }

  /* ---- 底部：分隔线 + 作品号 + 链接 ---- */
  if (!showFoot) return { name: title, width: W, height: H, bg: t.outer, cmds: cmds };
  y += gapFoot;
  cmds.push({ c: "strokeStyle", v: t.border });
  cmds.push({ c: "lineWidth", v: Math.max(1, 1.6 * s) });
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "moveTo", x: x, y: y });
  cmds.push({ c: "lineTo", x: x + contentW, y: y });
  cmds.push({ c: "stroke" });
  y += footPadTop;
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "fillStyle", v: t.dim });
  cmds.push({ c: "font", size: footS, bold: false });
  cmds.push({ c: "fillText", text: footLeft, x: x, y: y + footH * 0.5 });
  if (footRight) {
    cmds.push({ c: "textAlign", v: "right" });
    cmds.push({ c: "fillStyle", v: t.sub });
    cmds.push({ c: "fillText", text: footRight, x: x + contentW, y: y + footH * 0.5 });
  }

  return { name: title, width: W, height: H, bg: t.outer, cmds: cmds };
}

/** 圆角矩形 path（模板 rr()：moveTo + 四个 arcTo + closePath）。
 *
 * 【为什么不用 roundRect】宿主虽然有 roundRect，但模板的 rr() 是 arcTo 拼的。
 * 两者在 r 大于边长一半时的行为不同（arcTo 不自动夹取）。这里照模板走 arcTo，
 * 顺便验证宿主的 arcTo 是对的。
 */
function xPushRR(cmds, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "moveTo", x: x + r, y: y });
  cmds.push({ c: "arcTo", x1: x + w, y1: y, x2: x + w, y2: y + h, r: r });
  cmds.push({ c: "arcTo", x1: x + w, y1: y + h, x2: x, y2: y + h, r: r });
  cmds.push({ c: "arcTo", x1: x, y1: y + h, x2: x, y2: y, r: r });
  cmds.push({ c: "arcTo", x1: x, y1: y, x2: x + w, y2: y, r: r });
  cmds.push({ c: "closePath" });
}

/** 认证徽章：16 角星（交错半径）+ 白勾。
 *
 * 【为什么先 translate】圆心 x 是个 "@uname+21" 表达式（名字宽只有宿主知道）。
 * 宿主的 evalNum 只认 "@id±常数"，写不出 "@uname+21+14"。所以把原点搬到圆心，
 * 其余全部写成纯数字偏移——Canvas 的当前矩阵会自动作用到 drawPath 上。
 * 这也是模板 `ctx.translate` 思路的照搬。
 */
function xPushVerified(cmds, ax, y, r, badgeColor) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: ax, y: y });
  /* 徽章三色：gold（默认，金色渐变）/ blue（X 蓝）/ gray（灰）。
   * 模板 drawVerified(x, y, r, colorName)。 */
  if (badgeColor === "gold") {
    cmds.push({ c: "fillStyle", grad: ["#f7d154", "#d18800"],
                x0: -r, y0: -r, x1: r, y1: r });
  } else {
    cmds.push({ c: "fillStyle", v: badgeColor === "gray" ? "#829aab" : "#1d9bf0" });
  }
  cmds.push({ c: "beginPath" });
  for (var i = 0; i < 16; i++) {
    var a = i / 16 * Math.PI * 2, rad = (i % 2) ? r * 0.82 : r;
    var px = Math.cos(a) * rad, py = Math.sin(a) * rad;
    cmds.push({ c: i ? "lineTo" : "moveTo", x: px, y: py });
  }
  cmds.push({ c: "closePath" });
  cmds.push({ c: "fill" });
  cmds.push({ c: "strokeStyle", v: "#ffffff" });
  cmds.push({ c: "lineWidth", v: r * 0.24 });
  cmds.push({ c: "lineCap", v: "round" });
  cmds.push({ c: "lineJoin", v: "round" });
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "moveTo", x: -r * 0.42, y: r * 0.02 });
  cmds.push({ c: "lineTo", x: -r * 0.1, y: r * 0.36 });
  cmds.push({ c: "lineTo", x: r * 0.46, y: -r * 0.34 });
  cmds.push({ c: "stroke" });
  cmds.push({ c: "restore" });
}

/* ---- 六个互动图标：按新模板（10 套版）逐句译成绘制指令 ----
 * 回复是胶囊气泡（上下平直、左右半圆），底部水平段走到近中心处直角转折、
 * 竖直向下成尾巴尖，再斜边接回气泡右下；转帖是两个 L 形直角折线箭头；
 * 喜欢爱心；浏览量四根参差竖柱；书签轮廓；分享三圆点连线。
 * 24×24 坐标系，scale = size/24。 */
function xPushIcon(cmds, kind, x, y, size, color) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: x - size / 2, y: y - size / 2 });
  cmds.push({ c: "scale", x: size / 24, y: size / 24 });
  cmds.push({ c: "strokeStyle", v: color });
  cmds.push({ c: "fillStyle", v: color });
  cmds.push({ c: "lineWidth", v: 1.9 });
  cmds.push({ c: "lineCap", v: "round" });
  cmds.push({ c: "lineJoin", v: "round" });
  cmds.push({ c: "beginPath" });
  if (kind === 0) {                        // 回复：胶囊气泡，尾巴直角缺口镂空
    cmds.push({ c: "lineJoin", v: "miter" });
    cmds.push({ c: "moveTo", x: 9.7, y: 4.2 });
    cmds.push({ c: "lineTo", x: 14.3, y: 4.2 });
    cmds.push({ c: "arc", x: 14.3, y: 10.5, r: 6.3,
                a0: -Math.PI / 2, a1: Math.PI * 50 / 180 });
    cmds.push({ c: "lineTo", x: 11.1, y: 19.7 });
    cmds.push({ c: "lineTo", x: 11.1, y: 16.8 });
    cmds.push({ c: "lineTo", x: 9.7, y: 16.8 });
    cmds.push({ c: "arc", x: 9.7, y: 10.5, r: 6.3,
                a0: Math.PI / 2, a1: Math.PI * 3 / 2 });
    cmds.push({ c: "closePath" });
  } else if (kind === 1) {                 // 转帖：两个 L 形直角折线箭头
    cmds.push({ c: "lineCap", v: "butt" });
    cmds.push({ c: "lineJoin", v: "miter" });
    cmds.push({ c: "lineWidth", v: 1.85 });
    cmds.push({ c: "moveTo", x: 13.0, y: 18.4 });
    cmds.push({ c: "lineTo", x: 7.5, y: 18.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 5.4, cpy: 18.4, x: 5.4, y: 16.3 });
    cmds.push({ c: "lineTo", x: 5.4, y: 4.3 });
    cmds.push({ c: "moveTo", x: 2.3, y: 8.6 });
    cmds.push({ c: "lineTo", x: 5.4, y: 4.3 });
    cmds.push({ c: "lineTo", x: 8.5, y: 8.6 });
    cmds.push({ c: "moveTo", x: 11.0, y: 5.6 });
    cmds.push({ c: "lineTo", x: 16.5, y: 5.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 18.6, cpy: 5.6, x: 18.6, y: 7.7 });
    cmds.push({ c: "lineTo", x: 18.6, y: 19.7 });
    cmds.push({ c: "moveTo", x: 15.5, y: 15.4 });
    cmds.push({ c: "lineTo", x: 18.6, y: 19.7 });
    cmds.push({ c: "lineTo", x: 21.7, y: 15.4 });
  } else if (kind === 2) {                 // 喜欢：爱心轮廓
    cmds.push({ c: "moveTo", x: 12, y: 20.3 });
    cmds.push({ c: "bezierCurveTo", c1x: 6.2, c1y: 16.2, c2x: 3.2, c2y: 12.9,
                x: 3.2, y: 9.4 });
    cmds.push({ c: "bezierCurveTo", c1x: 3.2, c1y: 6.3, c2x: 5.4, c2y: 4.1,
                x: 8.1, y: 4.1 });
    cmds.push({ c: "bezierCurveTo", c1x: 9.7, c1y: 4.1, c2x: 11.2, c2y: 5,
                x: 12, y: 6.3 });
    cmds.push({ c: "bezierCurveTo", c1x: 12.8, c1y: 5, c2x: 14.3, c2y: 4.1,
                x: 15.9, y: 4.1 });
    cmds.push({ c: "bezierCurveTo", c1x: 18.6, c1y: 4.1, c2x: 20.8, c2y: 6.3,
                x: 20.8, y: 9.4 });
    cmds.push({ c: "bezierCurveTo", c1x: 20.8, c1y: 12.9, c2x: 17.8, c2y: 16.2,
                x: 12, y: 20.3 });
    cmds.push({ c: "closePath" });
  } else if (kind === 3) {                 // 浏览量：四根参差竖柱
    var bars = [[4.6, 12.4], [9.2, 4.6], [13.8, 14.8], [18.4, 10.2]];
    for (var bi = 0; bi < bars.length; bi++) {
      var b0 = bars[bi];
      cmds.push({ c: "fillRect", x: b0[0] - 0.95, y: b0[1], w: 1.9, h: 20 - b0[1] });
    }
    cmds.push({ c: "restore" });
    return;
  } else if (kind === 4) {                 // 书签：轮廓，底部 V 形缺口
    cmds.push({ c: "moveTo", x: 6.4, y: 20.6 });
    cmds.push({ c: "lineTo", x: 6.4, y: 5.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 6.4, cpy: 3.4, x: 8.4, y: 3.4 });
    cmds.push({ c: "lineTo", x: 15.6, y: 3.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 17.6, cpy: 3.4, x: 17.6, y: 5.4 });
    cmds.push({ c: "lineTo", x: 17.6, y: 20.6 });
    cmds.push({ c: "lineTo", x: 12, y: 16.4 });
    cmds.push({ c: "closePath" });
  } else {                                 // 分享：三圆点连线
    cmds.push({ c: "moveTo", x: 8.1, y: 10.7 });
    cmds.push({ c: "lineTo", x: 15.1, y: 7.1 });
    cmds.push({ c: "moveTo", x: 8.1, y: 13.3 });
    cmds.push({ c: "lineTo", x: 15.1, y: 16.9 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: 5.8, y: 12, r: 2.8, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: 17.9, y: 5.6, r: 3.1, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: 17.9, y: 18.4, r: 3.1, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "restore" });
    return;
  }
  cmds.push({ c: "stroke" });
  cmds.push({ c: "restore" });
}
function xPushLogo(cmds, x, y, size, color) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: x, y: y });
  cmds.push({ c: "scale", x: size / 24, y: size / 24 });
  cmds.push({ c: "fillStyle", v: color });
  cmds.push({ c: "beginPath" });
  xPushSvg(cmds, XC_LOGO);
  cmds.push({ c: "fill" });
  cmds.push({ c: "restore" });
}

/** 把 SVG 路径 d 展开成 moveTo/lineTo/closePath 命令（M m L l H h V v Z z）。 */
function xPushSvg(cmds, d) {
  var i = 0, cx = 0, cy = 0, sx = 0, sy = 0, cmd = "";
  function skip() { while (i < d.length && (d[i] === " " || d[i] === "," || d[i] === "\n" || d[i] === "\t")) i++; }
  function num() {
    skip();
    var st = i;
    if (i < d.length && (d[i] === "-" || d[i] === "+")) i++;
    var dot = false;
    while (i < d.length && ((d[i] >= "0" && d[i] <= "9") || (d[i] === "." && !dot))) {
      if (d[i] === ".") dot = true;
      i++;
    }
    return i > st ? parseFloat(d.substring(st, i)) : 0;
  }
  function has() {
    skip();
    if (i >= d.length) return false;
    var c = d[i];
    return (c >= "0" && c <= "9") || c === "-" || c === "+" || c === ".";
  }
  while (true) {
    skip();
    if (i >= d.length) break;
    if ((d[i] >= "A" && d[i] <= "Z") || (d[i] >= "a" && d[i] <= "z")) { cmd = d[i]; i++; }
    else break;
    if (cmd === "M" || cmd === "m") {
      var first = true;
      while (has()) {
        if (cmd === "M") { cx = num(); cy = num(); } else { cx += num(); cy += num(); }
        if (first) { cmds.push({ c: "moveTo", x: cx, y: cy }); sx = cx; sy = cy; first = false; }
        else cmds.push({ c: "lineTo", x: cx, y: cy });
      }
    } else if (cmd === "L") {
      do { cx = num(); cy = num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "l") {
      do { cx += num(); cy += num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "H") {
      do { cx = num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "h") {
      do { cx += num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "V") {
      do { cy = num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "v") {
      do { cy += num(); cmds.push({ c: "lineTo", x: cx, y: cy }); } while (has());
    } else if (cmd === "z" || cmd === "Z") {
      cmds.push({ c: "closePath" });
      cx = sx; cy = sy;
    } else break;
  }
}

/**
 * 正文排版：字号自动缩小 + 逐字折行 + 超限截断。
 * 与宿主 PluginCanvasDrawer.fitText 同一套规则，所以插件算出的 textH 与宿主实际排的一致。
 */
function xcFit(text, maxW, maxH, start, minSize) {
  var size = start;
  var res;
  while (size > minSize) {
    res = xcWrap(text, maxW, size);
    if (res.lines.length * size * 1.42 <= maxH) break;
    size = Math.max(minSize, size - 2 * unitOf(maxW));
  }
  res = xcWrap(text, maxW, size);
  var lh = size * 1.42;
  /* 【取整要加容差】3 行 × 56.8 = 170.39999999999998，/56.8 得 2.99999…，
   * floor 直接变成 2——字明明排得下却少一行，而且末尾平白多了个省略号。
   * 宿主那侧的 fitText 是同一道除法，所以两边同加 1e-6。 */
  var maxLines = Math.max(1, Math.floor(maxH / lh + 1e-6));
  if (res.lines.length > maxLines) res.lines = res.lines.slice(0, maxLines);
  return { size: size, lines: res.lines, lh: lh, h: res.lines.length * lh };
}
function unitOf(maxW) { return maxW > 1200 ? maxW / 1200 : 1; }
function xcWrap(text, maxW, size) {
  var out = [];
  var paras = String(text || "").split("\n");
  for (var i = 0; i < paras.length; i++) {
    var line = "";
    for (var j = 0; j < paras[i].length; j++) {
      var ch = paras[i].charAt(j);
      var closing = "\uff0c\u3002\u3001\uff1b\uff1a\uff1f\uff01\uff09\u3011\u300d\u300f\u2026\u00b7".indexOf(ch) >= 0;
      if (xcTextW(line + ch, size) > maxW && line && !closing) {
        out.push(line);
        line = ch === " " ? "" : ch;
      } else line += ch;
    }
    out.push(line);
  }
  return { lines: out };
}

/** pbs.twimg.com 的尺寸档：small 显示，orig 点按发 */
function xThumbUrl(u) {
  // 原地址形如 …/HZTWHZaa0AEPilh.jpg?name=orig，直接把查询串换掉
  return String(u).replace(/\?.*$/, "") + "?name=small";
}
function xFullUrl(u) {
  return String(u).replace(/\?.*$/, "") + "?name=orig";
}

/**
 * 万能解析：X 推文 → 正文 + 图。
 *
 * 跨轮状态同样按「ctx 里有没有 id=xt 的响应」判阶段，不用 act.step
 * （宿主多轮渲染只追加 netResponses，不推进 action，详见 parsePanel 注释）。
 *
 * 一条推文可能有多张图，一次只取「当前这一张」的缩略图：宿主单轮请求上限是 8，
 * 一次性把 4 张图全塞进去会挤掉别的请求，而且面板也不需要同时解码 4 张大图。
 */
function xPanel(ctx, act, query) {
  act = act || {};
  var raw = trim(query);
  var id = act.id || xId(raw);

  // ---- 入口：先确认认得出 ID ----
  if (!act.go) {
    var e0 = [];
    if (!raw) {
      e0.push({ text: "在输入框粘贴 X / 推特 的推文链接，或直接打推文号。", commit: "" });
      e0.push({ text: "认得的写法：x.com/用户/status/123…、twitter.com/…、fixupx.com/…、以及直接打数字。", commit: "" });
    } else if (!id) {
      e0.push({ text: "认不出推文号：", commit: "" });
      // 只显示前 90 字，且把「链接+正文」粘在一起的那种也用省略号断开——
      // 一整串四五百字符原样铺在面板上，读者既看不出哪里是链接也看不出哪里是正文。
      e0.push({ text: String(raw).slice(0, 90) + (String(raw).length > 90 ? "…" : ""), commit: "" });
      e0.push({ text: "粘贴推文页链接，或直接打数字推文号。", commit: "" });
    } else {
      // 认出来了。若用户把正文也粘在后面，这里明说「用的是推文原文」，
      // 免得他以为面板忽略了他贴的那段字。
      var sp0 = xSplitInput(raw);
      e0.push({ text: "🔗 " + xLink(id), commit: xLink(id) });
      if (sp0.rest) {
        e0.push({
          text: "（你粘的正文共 " + sp0.rest.length + " 字，出图时以推文原文为准）",
          commit: ""
        });
      }
      e0.push({ text: "⤓ 解析这条推文", commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: id }) });
    }
    /* 【2.8.9 接入手动解析】解析历史原来只在「万能解析」首屏有一格，
     * 用户从 .x 进来就再也回不到历史。现在每个入口都给一格。 */
    e0.push({ text: "🕘 解析历史（72h）", commit: ACTION + JSON.stringify({ cmd: "ahist" }) });
    e0.push(backCell());
    return { type: "tabs", tabs: [{ label: "推文解析", body: { type: "grid", cols: 1, cells: e0 } }] };
  }

  if (!id) return msgPanel("没有推文号，解析不了。", { cmd: "x" }, "推文解析");

  var page = act.page == null ? 0 : act.page;
  var back = { cmd: "x", go: 1, id: id, page: page };

  /* 【重试令牌】宿主把每轮响应**追加**进 netResponses，且 findResp 永远取
   * 第一条（宿主 mergeNetResponses 与本文件 findResp）。所以「重试」如果
   * 还叫 xtmeta，点多少次都拿回同一条旧响应——这正是「重试也没有用」的
   * 另一半原因（另一半是 api 端真的死了）。每轮重试都换新 id
   * （xtmeta-<令牌>），令牌随「↻ 重试」格子递增地挂在 act.tk 上。 */
  var tk = trim(act.tk) || "0";
  var idMeta = tk === "0" ? "xtmeta" : "xtmeta-" + tk;
  var rMeta = findResp(ctx, idMeta);
  /* 【2.8.9 历史加速】72h 内解析过同一条 → 把上次抓到的响应原样塞回
   * netResponses，整条流程直接走「已抓到」分支：零请求、立刻出结果。
   * 只在首轮（rMeta 尚无）且不是「重新抓」时生效——重抓（tk != 0）就是要
   * 新 id 去拿新数据，绝不能被缓存挡回来。 */
  if (!rMeta && tk === "0") {
    var xRec = apCacheGet(ctx, "x", id);
    if (xRec) {
      apCacheInject(ctx, xRec);
      rMeta = findResp(ctx, idMeta);
    }
  }
  // 不再有 "xtpic" 响应：缩略图改由宿主的 imageUrl 格子下载（理由同 Pixiv）

  // ---- 阶段 1：抓 fxtwitter 网页的 og 元数据 ----
  /* api.fxtwitter.com 已死（多数推文稳定 404，见 FX_WEB 注释），改抓网页。
   * 必须用 bot UA——浏览器 UA 会被 302 踢回 x.com，什么都拿不到。 */
  if (!rMeta) {
    return {
      type: "net",
      waiting: "正在取推文 " + id + "…",
      requests: [{
        id: idMeta,
        url: FX_WEB + "/i/status/" + id,
        method: "GET",
        headers: {
          "User-Agent": FX_BOT_UA,
          "Accept": "text/html",
          "Accept-Encoding": "identity"
        }
      }]
    };
  }

  var tw = xOgTweet(rMeta, id);
  if (!tw) {
    /* 没拿到 og：要么请求失败（连接层/非 200），要么页面 200 但没有元数据
     * （推文已删/受限）。两种都给「重试」格子，且递增 tk 换新 id——
     * 下一轮 findResp 找的是新 id，不会再被旧响应挡住。 */
    var nTk = String(Number(tk || "0") + 1);
    var retryBack = { cmd: "x", go: 1, id: id, page: page, tk: nTk };
    var why = rMeta.status === 200
      ? "这条推文取不到数据：可能已删除、设为私密，或 ID 不存在。"
      : "请求失败（HTTP " + rMeta.status + "）。可能是临时抽风，稍后再试。";
    return {
      type: "tabs", tabs: [{ label: "推文解析", body: { type: "grid", cols: 1, cells: [
        { text: why, commit: "" },
        { text: "↻ 重试", commit: ACTION + JSON.stringify(retryBack) },
        backCell({ cmd: "x" })
      ] } }]
    };
  }
  var au = tw.author || {};
  var name = trim(au.name) || "（佚名）";
  var handle = trim(au.screen_name) || "";
  var photos = xPhotos(tw);
  var videos = xVideos(tw);
  var total = photos.length;

  /* ---- 阶段 2：互动数 + 译文（与渲染解耦，失败只影响各自的格子）----
   * 互动数：og 页里那个 owoembed 链接带「💬 84 🔁 4.5K ❤️ 51.0K 👁️ 618.0K」
   *   这样的统计文案，互动数只有它这里有；
   * 译文：谷歌翻译免费端点（POST——GET 形式全被 google.com/sorry 风控 302，
   *   见 X_TRANS 注释）。
   * 两者都可能失败：失败时对应格子不出现，正文照常显示原文，解析不算失败。 */
  var body = xText(tw);
  var owoUrl = tw._owo || "";
  var idOwo = "xtowo" + (tk === "0" ? "" : "-" + tk);
  var idTr = "xttr" + (tk === "0" ? "" : "-" + tk);
  var rOwo = owoUrl ? findResp(ctx, idOwo) : null;
  var stats = xStatFromOwo(rOwo);
  // owo 给的是 "4.5K"/"51.0K" 这类展示串，卡片的互动行要数字——转回去再让
  // xNumShort 统一格式化（51.0K → 51000 → 51K，可接受的舍入）。
  if (stats) {
    var toNum = function (s) {
      var t = trim(String(s || ""));
      var mm = t.match(/^([\d.]+)\s*([KkMm])/);
      if (!mm) return parseInt(t, 10) || 0;
      var n = parseFloat(mm[1]);
      return Math.round(n * (mm[2].toUpperCase() === "M" ? 1000000 : 1000));
    };
    tw.replies = toNum(stats.replies);
    tw.retweets = toNum(stats.retweets);
    tw.likes = toNum(stats.likes);
    tw.views = toNum(stats.views);
  }
// 正文以汉字开头就视为中文，不再翻（日文/英文等一律送翻）。
  // 超长正文不送翻：端点实测 4500 字是上限，明知道会失败就别白占一轮。
  // 【2.8.9 修「译文=原文」】旧判据只看首字符是不是汉字——日文正文常以
  // 汉字开头（日本网友就是拿汉字写句子的），被误判成中文后整段跳过送翻，
  // 卡片正文=原文，用户看到的就是「译文和原文一模一样」。
  // 现在加平假名/片假名检测：正文里只要出现假名就是日文，必须送翻；
  // 首字符是汉字且全文无假名才视为中文不翻。
  var isJa = /[\u3040-\u30ff]/.test(body);
  var needTr = !!body && (isJa || !/^[\u4e00-\u9fff]/.test(body)) && body.length <= X_TRANS_MAX;
  var rTr = needTr ? findResp(ctx, idTr) : null;
  var tr = xTrText(rTr);
  /* 【2.8.9 译文校验】端点有时把原文原样返回（风控/语言判定成中文），
   * 或者 lang 报 zh：这种「译文」等于原文，绝不能当成译文展示——
   * 用户看到的就是「译文和原文一模一样」。同文或 zh 一律作废，回落原文。 */
  if (tr && (tr.text === trim(body) || /^zh/i.test(String(tr.lang || "")))) tr = null;
  /* 【卡片与说明文字用译文】翻译成功时，画成卡片的正文、图片/视频分享的
   * 说明文字都用译文（结果页正文格仍是原文，可点按取回）；翻译失败或
   * 本就是中文时回落原文，永不空串。 */
  var cardText = (tr && tr.text) ? tr.text : body;

  if ((owoUrl && !rOwo) || (needTr && !rTr)) {
    var reqs2 = [];
    if (owoUrl && !rOwo) {
      reqs2.push({
        id: idOwo,
        url: owoUrl,
        method: "GET",
        headers: {
          "User-Agent": FX_BOT_UA,
          "Accept": "application/json",
          "Accept-Encoding": "identity"
        }
      });
    }
    if (needTr && !rTr) {
      reqs2.push({
        id: idTr,
        url: X_TRANS,
        method: "POST",
        headers: {
          "User-Agent": X_UA,
          "Content-Type": "application/x-www-form-urlencoded",
          "Accept-Encoding": "identity"
        },
        body: "sl=auto&tl=zh-CN&q=" + encodeURIComponent(xLatinize(body))
      });
    }
    if (reqs2.length) {
      return { type: "net", waiting: "正在取互动数据与译文…", requests: reqs2 };
    }
  }

  /* ---- 阶段 3：渲染 ----
   *
   * 与 Pixiv 那处同一个道理：旧实现一轮一张，一条四图推文要看四轮。
   * 现在把缩略图交给 `imageUrl` 格子，宿主并行下载、不占 net 请求配额，
   * 一次就能铺满九张。pbs.twimg.com 不校验 Referer，所以不需要 imageRef。
   */
  /* 【结果页的排版：出处一行、正文一段、动作一块】
   *
   * 早先的顺序是「图 → 正文 → by 作者 → 时间」，一屏看下去是：
   * 九宫格 → 一大段没有出处的白字 → 作者 → 日期。读者第一眼不知道这段话
   * 是谁说的，得往下翻；正文一长，作者那行就被顶到屏外。
   *
   * 现在出处先立住（作者 + 时间 + 链接各自一行），再图，再正文，最后才是动作。
   * 【链接为什么单独一行】用户经常把「链接 + 正文」一起复制进来，中间没有
   * 空格也没有换行；链接若和正文挤在同一格，看上去就是一串没法读的长字。
   * 这里链接由推文号重新拼（不截用户原文），单独占一行，点一下就能复制。
   */
  var cells = [];
  var link = xLink(id);
  /* 【时间从推文号补】og 空壳页里没有时间，created_at 恒为空——
   * 之前时间行整行不显示就是这个原因。推文号是 snowflake，自带毫秒时间戳，
   * 所以拿它反推（见 xIdTime）。确实拿到 created_at 时优先用它。 */
  var when = xDateFmt(tw.created_at) || xIdTime(id);
  var byline = name + (handle ? "  @" + handle : "");

  // 出处第一行：作者。点一下把「作者 + 链接」上屏（引用时最常用的两样）。
  cells.push({
    text: "📝 " + byline,
    commit: byline + "\n" + link,
    span: 3
  });
  // 第二行：时间与链接分开放。链接太长会被折行，所以独占一格。
  if (when) cells.push({ text: "🕒 " + when, commit: "", span: 3 });
  cells.push({ text: "🔗 " + link, commit: link, span: 3 });

  var PAGE_SIZE = 9;
  var pages = Math.ceil(total / PAGE_SIZE) || 1;
  if (page >= pages) page = 0;
  var start = page * PAGE_SIZE;
  var end = Math.min(start + PAGE_SIZE, total);

  // 三列铺图：九张正好三行
  for (var k = start; k < end; k++) {
    var ph = photos[k];
    if (!ph || !ph.url) continue;
    cells.push({
      imageUrl: xThumbUrl(ph.url),
      imageHeight: 150,
      span: 1,
      text: "",
      // 点按发原图：缩略图与原图分开，理由同 Pixiv。
      // cap 让「直接发送」也带正文（宿主写进剪贴板），不必再回面板复制。
      commit: IMGURL + JSON.stringify({
        url: xFullUrl(ph.url),
        cap: (cardText ? cardText + "\n\n" : "") + "—— " + name +
          (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id
      })
    });
  }
  if (total) cells.push({ text: "↑ 点图发原图", commit: "", span: 3 });
  // 正文：原样保留换行与空格——推文里的空行和连写空格都是作者排版。
  // 点这一格就是把正文上屏（commit 直接等于正文，不走 ACTION 重渲染）。
  //
  // 【为什么正文前面加一道空行】面板格子里的换行会原样显示，正文紧贴上一格
  // 「↑ 点图发原图」时读起来像同一段。加一个换行等于给它留一口气。
  if (body) cells.push({ text: body, commit: body, span: 3 });
  /* 【译文层】needTr 且翻译成功才显示；失败或没送翻时这一层整个不出现，
   * 正文保持原文——翻译是加菜不是主菜，绝不能因为它失败把原文顶掉。 */
  if (tr) {
    cells.push({ text: "🌐 译文：", commit: "", span: 3 });
    cells.push({ text: tr.text, commit: tr.text, span: 3 });
  }

  // 【作者/时间/链接已经挪到最上面那块了】这里不再重复「by 作者」「时间」：
  // 一屏里同一个信息出现两次，短的推文会变成「头一块 + 正文 + 又是作者」，
  // 读者还得自己判断下面那行是不是另一个人。出处只出现一次就够。

  /* 【视频与 GIF 一律走分享】
   * 宿主的面板格子只能显示位图，播放器是另一套东西，键盘面板里也不该嵌。
   * 所以这里只给「分享」这一个动作：点一下把视频文件下载下来交给系统分享面板，
   * 用户在微信/相册/播放器里接着处理。X 的 GIF 其实是无声 mp4，一并走这条路。 */
  for (var v = 0; v < videos.length; v++) {
    var vd = videos[v];
    var cap0 = cardText ? cardText + "\n\n" : "";
    cap0 += "—— " + name + (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id;
    cells.push({
      text: "⤴ 分享" + (vd.isGif ? "GIF" : "视频") + "（" + (v + 1) + "）",
      commit: IMGSHARE + JSON.stringify({ url: vd.url, cap: cap0 }),
      span: 3
    });
  }

  // 分享：原图 + 说明（正文 + 作者 + 链接）
  // 【只在有图时给】九张图时代「分享原图」分享哪一张说不清，所以改成
  // 「分享这一屏的第 N 张」——每张图各自一个分享按钮太占地方（九张就九格），
  // 于是按当前屏给一个总按钮，指向这一屏的第一张；想发别的就点那张图直插。
  if (total) {
    var cap = cardText ? cardText + "\n\n" : "";
    cap += "—— " + name + (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id;
    /* 【多图一次发走】宿主 IMGSHARE 现在认 urls 数组（ACTION_SEND_MULTIPLE），
     * 一条推文里的图可以打包成一条消息发出去，不用逐张点。只在多图时给这一格：
     * 单图时它和下面的单张分享重复。 */
    if (total > 1) {
      var allUrls = [];
      for (var ai = 0; ai < photos.length; ai++) {
        if (photos[ai] && photos[ai].url) allUrls.push(xFullUrl(photos[ai].url));
      }
      if (allUrls.length > 1) {
        cells.push({
          text: "⤴ 分享全部 " + allUrls.length + " 张（带说明）",
          commit: IMGSHARE + JSON.stringify({
            urls: allUrls,
            cap: cap,
            name: name + "_" + id
          }),
          span: 3
        });
        cells.push({ text: "📋 复制说明文字（多图发送后粘贴）", commit: CLIP + cap, span: 3 });
        /* 【说明文字的兜底】微信/QQ 收多图时不读 EXTRA_TEXT，发过去只有图没有字。
         * 宿主改不了接收端，但它现在会在拉起分享面板前把这段文字自动放进剪贴板
         * （见 shareFilesWithCaption），发完图直接粘贴即可。这一格保留，
         * 因为剪贴板可能被别的东西顶掉，回面板还能再点一次拿到原样文本。 */
      }
    }
    var firstFull = xFullUrl(photos[start].url);
    cells.push({
      text: total > 1 ? "⤴ 分享第 " + (start + 1) + " 张（带说明）" : "⤴ 分享原图（带说明）",
      commit: IMGSHARE + JSON.stringify({ url: firstFull, cap: cap }),
      span: 3
    });
  }

  // 只要文字：贴到别处当引用时用
  if (body) {
    var txt = body + "\n\n—— " + name + (handle ? " (@" + handle + ")" : "") + "\nhttps://x.com/i/status/" + id;
    cells.push({ text: "⌨ 只取文字", commit: txt, span: 3 });
  }

  /* 画成 X 卡片：把这条推文排成一张图。
   *
   * 【版式在插件、像素在宿主】插件沙箱没有 Canvas，但「卡片长什么样」本来就不是
   * 宿主该知道的事。所以这里算好整张版式（配色、圆角、间距、配图网格、徽章位置）
   * 产出一张「绘制指令表」，宿主只负责把指令翻译成像素（见宿主 PluginCanvasDrawer）。
   * 宿主不认得「X 卡片」，它只认矩形/文字/线/路径/图片/裁剪。
   */
  /* 互动数据：四项 + 书签（模板现在是五项：评论/转发/喜欢/书签/分享）。
   *
   * 【缺项填 0 而不是整行丢掉】fxtwitter 的 views 经常不给（老推文、部分账户），
   * 上一版「有一项取不到就整行不画」的后果是：绝大多数推文的卡片上根本没有
   * 数据行——用户看到的就是「数据层不见了」。
   * 但 views 现在是时间行的一部分（「96.4万 浏览」），不再进互动行。 */
  var xcNum = function (v) { return xNumShort(v == null ? 0 : v) || "0"; };
  // 【字段名是 retweets 不是 reposts】实测 api.fxtwitter.com 的响应里只有
  // `retweets`（`reposts` 是 null），拿错字段会让转发数永远取不到。
  var xcStats = {
    reply: xcNum(tw.replies), repost: xcNum(tw.retweets),
    like: xcNum(tw.likes), bookmark: xcNum(tw.bookmarks)
  };
  // 配图：最多 4 张，取原图地址（卡片要的是画质）。
  /* 【纯视频推也要有图】没有配图时拿第一段视频的封面顶上——卡片画成
   * 「像 X 帖子」，X 自己的卡片对视频帖显示的就是封面。封面已在
   * xOgTweet 阶段挂进 videos[0].thumbnail_url（og:image 那份）。 */
  var xcImgs = [];
  /* 最多 9 张，用 large 档（1200 长边）：卡片单格不超过 360px，够清晰又下得快。 */
  for (var xk = 0; xk < photos.length && xk < 9; xk++) {
    if (photos[xk] && photos[xk].url) xcImgs.push(xThumbUrl(photos[xk].url).replace("?name=small", "?name=large"));
  }
  if (!xcImgs.length && videos.length && videos[0] && videos[0].thumb) {
    xcImgs.push(videos[0].thumb);
  }
  /* 参考宽高：单图按原比例定盒；多图在「完整显示」模式下也用它撑高格子
     （首图宽高，fxtwitter 的 photo 实测带 width/height） */
  var xcImgW = 0, xcImgH = 0;
  if (photos.length && photos[0]) {
    xcImgW = photos[0].width || 0;
    xcImgH = photos[0].height || 0;
  } else if (!photos.length && videos.length && videos[0] && videos[0].thumb) {
    xcImgW = videos[0].width || 0;
    xcImgH = videos[0].height || 0;
  }
  // 认证：实测 fxtwitter 把认证放在 author.verification.verified（顶层没有 verified 字段）
  var xcVerified = !!(au.verification && au.verification.verified) || !!au.verified;
  /* 时间行：模板要的是 4:55 · 2026年12月19日 · 96.4万 浏览。
   * when 是 xDateFmt 的输出（"2026-12-18 14:01"），含时间与日期。
   * 模板把「时间」与「日期」分两个 part（中间用 · ）、views 另带一个「浏览」。
   * 把 when 按空格拆成两半：上半是确实时间，下半是日期。 */
  var xcWhen = String(when || "");
  /* xDateFmt 输出的是 "2026-12-18 14:01"（日期在前），模板要「4:55 · 2026年12月19日」
   * （时间在前、日期中文年月日）。按空格拆开后反过来给，日期再转成中文格式。 */
  var xcTime = "", xcDate = xcWhen;
  var xcSp = xcWhen.indexOf(" ");
  if (xcSp > 0) {
    xcTime = xcWhen.slice(xcSp + 1);
    var ymd = xcWhen.slice(0, xcSp).split("-");
    xcDate = ymd.length === 3 ? (ymd[0] + "年" + parseInt(ymd[1], 10) + "月" + parseInt(ymd[2], 10) + "日") : xcWhen.slice(0, xcSp);
  }
  /* 【头像双保险】pbs.twimg.com 直连在很多网络下不通，图下载失败宿主 drawImage
   * 就什么都不画。avatar 走原图，avatarAlt 走 wsrv.nl 图片代理（同一张图），
   * xBuildCard 先画原图再画备用图，哪条通显示哪条，都不通还有渐变+首字兜底。 */
  var xcAvatar = au.avatar_url || "";
  var xcAvatarAlt = xcAvatar ? ("https://wsrv.nl/?url=" + xcAvatar.replace(/^https?:\/\//, "")) : "";
  /* 【v3 模板新增字段】模板 HTML 的 opt：avatarShape（圆角方形默认/圆形）、
   * badgeColor（gold/blue/gray 三色徽章）、showTranslation + translationText
   * （「显示翻译」行，默认文案「显示翻译」）。设置项同名透传（xCardAvatarShape /
   * xCardBadge / xCardTranslation），没配就是模板默认值，不填也不崩。 */
  var xst = (ctx.config && ctx.config.settings) || ctx.settings || {};
  /* 【switch 类型是字符串】宿主对 switch 项一律传字符串 "true"/"false"，
   * 直接 `!!xst.xCardTranslation` 会把 "false" 也当真（非空串为真）。
   * 这里显式比 "true"，只有确实开启才出「显示翻译」行。 */
  var xcShowTrans = trim(xst.xCardTranslation) === "true";
  /* 头像形状 / 徽章颜色有默认值：设置里没填（或值不认识）就用模板默认
   * rounded / gold，不把空串传给 xBuildCard 去猜。 */
  var xcShape = trim(xst.xCardAvatarShape) === "circle" ? "circle" : "rounded";
  var xcBadge = trim(xst.xCardBadge);
  if (xcBadge !== "blue" && xcBadge !== "gold" && xcBadge !== "gray") xcBadge = "gold";
  /* 【模板面板的其余可调元素】互动行/时间行开关、多图铺排、画布宽度——
   * 与模板的 showStats / hasTime / imageFit / width 滑条一一对应。 */
  var xcShowStats = trim(xst.xCardStats) !== "false";   // switch 默认 true
  var xcShowTime = trim(xst.xCardTime) !== "false";     // 同上
  var xcImageFit = trim(xst.xCardImageFit) === "contain" ? "contain" : "cover";
  /* 宽度：number 类型（宿主已按 min/max 钳制）。720–1600，与模板滑条同区间。
   * 设置了且 >1080 就用设置值（此时不再跟随首图分辨率）；没设或 ≤1080
   * 按首图宽自适应（≥1080 的原图不被降采样）。 */
  var xcWSet = parseInt(trim(xst.xCardWidth), 10);
  var xcCard = { name: name, handle: handle, verified: xcVerified,
                 text: cardText, images: xcImgs, imageW: xcImgW, imageH: xcImgH,
                 time: xcShowTime ? xcTime : "", date: xcShowTime ? xcDate : "",
                 views: (xcShowTime && tw.views != null) ? xNumShort(tw.views) : "",
                 stats: xcStats, avatar: xcAvatar, avatarAlt: xcAvatarAlt,
                 avatarShape: xcShape,
                 badgeColor: xcBadge,
                 showTranslation: xcShowTrans,
                 showStats: xcShowStats,
                 imageFit: xcImageFit,
                 translationText: "" };
  /* 【只要一个尺寸】模板只传 width，高度完全由内容累加（作者行 + 正文行数
   * + 配图高 + 时间行 + 互动行）。所以不再给「横版/方图」两个选项。 */
  /* 【画布跟随图片分辨率】同 P 卡：原图动辄 2000+ 宽，恒 1080 画布等于降采样。
   * 宽度取 max(1080, 首图宽)，封顶 2160（宿主 draw 上限）。
   * 纯视频推没有 photos，改看视频封面的宽（og:video:width 那份）。 */
  var xcFirstW = (photos[0] && photos[0].width) ||
    ((videos.length && videos[0]) ? videos[0].width : 0) || 1080;
  /* 宽度优先级：设置值（720–1600，宿主已钳制）> 首图宽自适应 > 1080。
   * 模板的宽度滑条对应设置项 xCardWidth；设了就听用户的，哪怕比首图窄。 */
  var xcCardW = (!isNaN(xcWSet) && xcWSet >= 720)
    ? Math.min(1600, xcWSet)
    : Math.min(2160, Math.max(1080, Math.round(xcFirstW)));
  /* 【主题面板内即切】设置里的 xCardTheme 是缺省，act.theme 是本页的临时覆盖
   * （点主题格 → ACTION 带 theme 重渲染 → 卡片按新主题重画，不跳设置页）。
   * 合法性：只认 XC_THEME 里有的名字。 */
  var xcTheme = (act && act.theme && XC_THEME[act.theme]) ? act.theme : xCardTheme(ctx);
  var xcSpec = xBuildCard(xcCard, xcCardW, xcTheme);
  /* 【十套主题各带一份完整指令表】预览页点色块要立刻换成本地画出来的那张。
   *
   * 【为什么不能只换颜色】「渐变」等主题不是同一版式换色：它们有渐变底
   * （三段 LinearGradient + 两枚装饰圆）、整幅大 X 水印、更大更粗的正文、
   * 正文阴影、半透明面板 + 投影、金边条……版式本身就不一样。只把
   * fillStyle 的值换掉，出来的是一张纯蓝底普通卡片（用户实测：「渐变没有
   * 这个效果」）。
   *
   * 所以十套都用 xBuildCard 生成，把「不是当前主题」的九份挂在 themes 上
   * （当前那份就是 spec 自己，不再复制一遍）。宿主点色块直接换一份 spec
   * 重画 —— 零请求、零插件往返。
   *
   * themeOrder / themeLabel 给宿主那排色块用：顺序与中文名都从插件来，
   * 宿主不写死主题名单（以前写死了四套，加主题就得改宿主）。 */
  xcSpec.theme = xcTheme;
  /* 【主题键】告诉宿主：点色块后把选中的主题名写回这个设置键（xCardTheme）。
   * 宿主会校验它在 manifest 声明白名单里才写，写完下次合成直接按它来。 */
  xcSpec.themeKey = "xCardTheme";
  /* 【其他可记住的设置项】预览页里主题行之外，再给宿主一份可点选项清单：
   * 头像形状 / 徽章色 / 多图铺排 / 翻译行 / 互动行 / 时间行 / 宽度。
   * 选项写作 "value|显示名"，宿主点一下即写回同名插件设置（走白名单校验），
   * 下次合成直接按新值来 —— 「设置被记住」不再只限主题。 */
  xcSpec.settingChips = [
    { key: "xCardAvatarShape", label: "头像", options: ["rounded|圆角", "circle|圆形"] },
    { key: "xCardBadge", label: "徽章", options: ["gold|金", "blue|蓝", "gray|灰"] },
    { key: "xCardImageFit", label: "多图", options: ["cover|铺满", "contain|完整"] },
    { key: "xCardTranslation", label: "翻译行", options: ["true|显示", "false|隐藏"] },
    { key: "xCardStats", label: "互动行", options: ["true|显示", "false|隐藏"] },
    { key: "xCardTime", label: "时间行", options: ["true|显示", "false|隐藏"] },
    { key: "xCardWidth", label: "宽度", options: ["720|720", "1080|1080", "1280|1280", "1440|1440", "1600|1600"] }
  ];
  xcSpec.themeOrder = XC_THEME_ORDER.slice();
  xcSpec.themeLabel = XC_THEME_LABEL;
  xcSpec.themes = {};
  for (var xoi = 0; xoi < XC_THEME_ORDER.length; xoi++) {
    var xtn = XC_THEME_ORDER[xoi];
    if (xtn === xcTheme) continue;
    var xsp = xBuildCard(xcCard, xcCardW, xtn);
    xsp.theme = xtn;
    xcSpec.themes[xtn] = xsp;
  }
  /* 【2.8.10 设置立刻生效】预览页里点一个设置项（头像形状/多图铺排/宽度…）后，
   * 宿主把这条 action 再送一遍，插件按新设置重算一份指令表，以 canvasSpec 返回；
   * 宿主收到就重画预览 —— 点一下「多图：完整」，眼前这张立刻就是新样子，
   * 不用等下次合成。响应走 2.8.9 存的解析缓存（apc），零网络请求。 */
  xcSpec.recompose = { cmd: "x", go: 1, id: id, rc: 1 };
  if (act.rc) return { canvasSpec: xcSpec };
  cells.push({
    text: "🖼 画成 X 卡片（" + xcSpec.width + "×" + xcSpec.height + "）",
    commit: XCARD + JSON.stringify(xcSpec),
    span: 3
  });
  /* 【主题格已撤】主题切换不再放结果页：结果页的任何 ACTION 重渲染都是
   * 全新 ctx（宿主 netResponses 不跨点击保留），点一次主题 = og/owo/译文
   * 整链重抓一遍。换色入口挪进「画成 X 卡片」的预览页（按钮行上方的主题
   * 色块行，宿主 showPngPreview）：点色块 = 同一份指令表整体换色后本地重画，
   * 零请求、零插件往返，也绝不触发送。 */
  // 翻屏条：按屏而非按张（理由同 Pixiv）
  if (pages > 1) {
    for (var p = 0; p < pages; p++) {
      var from = p * PAGE_SIZE + 1;
      var to = Math.min((p + 1) * PAGE_SIZE, total);
      cells.push({
        text: (p === page ? "● " : "○ ") + from + "–" + to,
        commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: id, page: p })
      });
    }
  }
  cells.push({
    text: "↻ 重新抓一次",
    // 令牌递增：宿主只追加响应不覆盖，旧 id 永远被 findResp 命中；
    // 不换 id 的话「重新抓」抓回来的还是旧数据。
    commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: id, page: page, tk: String(Number(tk || "0") + 1) }),
    span: 3
  });
  // 返回上一级（推文解析入口），不是主菜单：掉回首页等于把解析结果扔了
  cells.push(backCell({ cmd: "x" }));
  /* 【2.8.9 手动解析入历史】用户在面板里手动解析成功的推文，与后台自动解析
   * 走同一份 72h 储存（k:"ap"）：结果页模型带一条 autoStore（宿主渲染前执行、
   * reRender=false 不打断当前页），把这条作品按与宿主 writeRecord 相同的字段
   * push 进 store.json。摘要格式与 autoParseProbe 的 X 分支一致。 */
  var apSum = name + (handle ? " (@" + handle + ")" : "");
  var apBrief = String(cardText || body || "").replace(/\s+/g, " ").trim();
  if (apBrief.length > 80) apBrief = apBrief.slice(0, 80) + "…";
  if (apBrief) apSum += "：" + apBrief;
  else if (xcImgs.length) apSum += " · " + xcImgs.length + " 张图";
  var apItem = { k: "ap", site: "x", id: id, ts: Date.now(),
                 sum: apSum.slice(0, 200), url: "https://x.com/i/status/" + id };
  /* 【2.8.9 顺手存解析缓存】把这一轮拿到的 og / 互动 / 译文响应一起存进
   * store（k:"apc"）：下次再看同一条，apCacheGet 把它们塞回 netResponses，
   * 直接走「已抓到」分支，零请求出结果。太大（>160KB）就不存，免得
   * store.json 被整份注入每一轮时拖慢。 */
  /* 【2.8.10 译文不进缓存】旧版把空译文（[[""]]）也存进了 apc，之后 72h 内
   * findResp 永远命中那条空响应 → 译文一直「没有」。译文只占一次请求，
   * 重抓即可，不进缓存就不存在这条毒缓存。 */
  var xCache = apCacheRec("x", id, [rMeta, rOwo]);
  return {
    type: "tabs",
    autoStore: apStoreCommit(ctx, apItem, xCache),
    tabs: [{
      label: "推文 " + id,
body: { type: "grid", cols: 3, cells: cells }
    }]
  };
}

