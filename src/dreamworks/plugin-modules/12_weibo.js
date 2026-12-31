/* ============================ 12. 微博解析 + 微博卡片 ============================
 *
 * 【接口】m.weibo.cn/statuses/show?id=<bid|数字id> 返回 {ok, data:{...}}；
 *   字段：user.screen_name / user.avatar_hd / user.verified / verified_type、
 *         text（HTML，话题 @ 链接都在里面）、pics[].large.url、
 *         created_at、source、region_name、reposts_count / comments_count / attitudes_count、
 *         retweeted_status（转发原微博）。
 *   接口对 UA 挑剔：iPhone 版 m.weibo.cn UA + Referer https://m.weibo.cn/ 才 200；
 *   空 UA / 桌面 UA 会 432 或 302。与 Pixiv 一样只带自己的头，不去动 Cookie。
 *
 * 【链接形态】
 *   https://m.weibo.cn/status/QyKfXc9pG
 *   https://m.weibo.cn/detail/5000000000000000
 *   https://weibo.com/1234567890/N7xYz12Ab
 *   https://weibo.com/detail/5000000000000000
 *   https://weibo.com/1234567890/5000000000000000
 *   纯数字 mid 或 9–10 位 bid 也能直接认。
 *
 * 【卡片】版式照微博 App 详情页截图（1080 宽基准）：
 *   头像 108 圆形 + 认证角标、昵称 42（橙V/金V 橙字）、时间/来源 32、正文 44、
 *   配图最多 9 张（1 张完整、2–3 拼版、4 张 2×2、5–9 三列）、
 *   转发原文灰底通栏、底栏三等分（转发/评论/赞）图标 + 数字。
 */
var WB_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
var WB_REF = "https://m.weibo.cn/";

var WB_THEME = {
  panel: "#ffffff", ink: "#2b2b2b", nameOrange: "#f26d21",
  sub: "#939393", line: "#ededed", media: "#f2f2f2", accent: "#ff8200",
  link: "#507daf", rtBg: "#f4f4f4", statsInk: "#555555"
};

/** 从输入里认微博 id：返回 {id, kind} 或 null。kind = "mid"(数字) / "bid"(短码)。 */
function wbParseId(input) {
  var v = trim(String(input == null ? "" : input));
  if (!v) return null;
  if (/^\d{10,20}$/.test(v)) return { id: v, kind: "mid" };
  if (/^[A-Za-z0-9]{8,10}$/.test(v)) return { id: v, kind: "bid" };
  var m = v.match(/(?:m\.)?weibo\.c(?:n|om)\/(?:status|detail)\/([A-Za-z0-9]+)/i)
       || v.match(/weibo\.com\/\d+\/([A-Za-z0-9]+)/i)
       || v.match(/[?&](?:id|mid|bid)=([A-Za-z0-9]+)/i);
  if (!m) return null;
  var hit = m[1];
  if (/^\d{10,20}$/.test(hit)) return { id: hit, kind: "mid" };
  return { id: hit, kind: "bid" };
}

function wbHeaders() {
  return {
    "User-Agent": WB_UA,
    "Referer": WB_REF,
    "Accept": "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
    "MWeibo-Pwa": "1",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
}

/** 微博正文是 HTML：<br> 转换行，其余标签剥掉，实体还原。 */
function wbStrip(html) {
  var s = String(html == null ? "" : html);
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<a[^>]*>/gi, "").replace(/<\/a>/gi, "");
  s = s.replace(/<[^>]+>/g, "");
  s = s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
       .replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;/g, "'");
  return trim(s);
}

/** 微博配图地址。老字段 pics[].large.url；新接口只给 pic_ids + pic_infos（实测
 *  2026 年末的 statuses/show 已经不带 pics 了，得从 pic_infos 按 pic_ids 顺序取）。
 *  顺手把 /thumb180|orj360|bmiddle|mw690|thumbnail/ 换回 /large/（原图档）。 */
function wbPicsOf(wbs) {
  var out = [], arr = (wbs && wbs.pics) || [];
  for (var i = 0; i < arr.length && out.length < 9; i++) {
    var p = arr[i];
    if (!p) continue;
    var u = (p.large && p.large.url) || p.url || "";
    if (u) out.push(String(u));
  }
  if (!out.length && wbs && wbs.pic_infos) {
    var ids = (wbs.pic_ids && wbs.pic_ids.length) ? wbs.pic_ids : Object.keys(wbs.pic_infos);
    for (var j = 0; j < ids.length && out.length < 9; j++) {
      var info = wbs.pic_infos[ids[j]];
      if (!info) continue;
      var uu = (info.largest && info.largest.url) || (info.large && info.large.url)
            || (info.original && info.original.url) || "";
      if (uu) out.push(String(uu));
    }
  }
  for (var k = 0; k < out.length; k++) {
    out[k] = out[k].replace(/\/(thumb180|orj360|bmiddle|mw690|thumbnail)\//, "/large/");
    /* /orj480/ 是同一套 CDN 的中档档位（长边 480），也一并提到 large。 */
    out[k] = out[k].replace(/\/orj480\//, "/large/");
  }
  return out;
}

/** 微博数字：1.2万 / 12.4亿，无就空串。 */
function wbNum(n) {
  if (n === null || n === undefined || n === "") return "";
  n = Number(n);
  if (!isFinite(n)) return "";
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, "") + "亿";
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, "") + "万";
  return String(Math.round(n));
}

/** 微博时间：created_at 形如 "Thu Dec 25 20:11:02 +0800 2026" → "2026-12-25 20:11"。 */
function wbTime(s) {
  var t = String(s || "").trim();
  if (!t) return "";
  var d = new Date(t);
  if (isNaN(d.getTime())) return "";
  function p2(n) { return String(n).padStart(2, "0"); }
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) +
    " " + p2(d.getHours()) + ":" + p2(d.getMinutes());
}

function wbVerifiedType(u) {
  if (!u) return "none";
  if (u.verified_type === 220) return "gold";
  if (u.verified_type === 1 || u.verified_type === 2 || u.verified_type === 3) return "blue";
  return u.verified ? "orange" : "none";
}

/* ---------------- 微博卡片版式（Canvas 2D 指令流） ---------------- */

/**
 * 微博卡片。card = {
 *   name, verified, time, source, location, text, retweet, stats{repost,comment,like},
 *   images[], imageRef, avatar, avatarRef, imageW, imageH
 * }
 * 版式照微博 App 详情页：白底平铺无卡框，边距 38、头像 108、昵称 42、时间 32、
 * 正文 44、底栏 36。4 张配图只占两列宽靠左（与微博一致），5–9 张三列方格。
 */
function wbBuildCard(card, W) {
  W = Math.max(320, Math.round(W || 1080));
  var s = W / 1080, t = WB_THEME;
  var cmds = [];
  var name0 = String(card.name || "微博用户");
  var text = String(card.text || "").trim();
  var rt = String(card.retweet || "").trim();
  var verified = card.verified || "orange";
  var timeS = String(card.time || "");
  var source = String(card.source || "");
  var location = String(card.location || "").trim();
  var showStats = card.showStats !== false;
  var imgs = (card.images || []).slice(0, 9);
  var imgN = imgs.length;
  var padX = 38 * s, contentW = W - 2 * padX;
  var padTop = 34 * s, avatarD = 108 * s;
  var headerH = location ? 150 * s : avatarD;
  var textS = 44 * s, textLH = textS * 1.46;
  var rtS = 39 * s, rtLH = rtS * 1.46, rtPad = 24 * s;
  var statsH = showStats ? 104 * s : 0;

  var textLines = text ? xcWrap(text, contentW, textS).lines : [];
  var textH = textLines.length * textLH;
  var rtLines = rt ? xcWrap(rt, contentW - 2 * rtPad, rtS).lines : [];
  var rtTextH = rtLines.length * rtLH;

  /* 配图几何：与卡片模板一致 —— 1 张完整、2–3 拼版、4 张 2×2 靠左、5–9 三列。 */
  var mediaW = contentW, mediaH = 0, wGap = 9 * s;
  var cellsImg = null, gridMode = false;
  if (imgN === 1) {
    var iw = Number(card.imageW) || 0, ih = Number(card.imageH) || 0;
    var asp = (iw > 0 && ih > 0) ? iw / ih : 16 / 9;
    mediaH = mediaW / asp;
    if (mediaH > contentW * 2.2) { mediaH = contentW * 2.2; mediaW = mediaH * asp; }
    cellsImg = [[0, 0, mediaW, mediaH]];
  } else if (imgN >= 4) {
    /* 4 张：与微博 App 一致——2×2 靠左，格宽与三列同宽（右侧空一列留白），
     * 不把格子放大到半幅宽（那样两行就是 2×500 的巨块）。5–9 张三列铺满。 */
    var cols = imgN === 4 ? 2 : 3;
    var rows = Math.ceil(imgN / cols);
    /* 格宽统一按三列算：4 张也用它，只是只排两列（右侧空一列）。 */
    var cell = (contentW - wGap * 2) / 3;
    mediaH = rows * cell + (rows - 1) * wGap;
    cellsImg = [];
    for (var g = 0; g < imgN; g++) {
      cellsImg.push([(g % cols) * (cell + wGap), Math.floor(g / cols) * (cell + wGap), cell, cell]);
    }
    gridMode = true;
  } else if (imgN > 1) {
    /* 2–3 张：等高拼版——一排铺满内容宽，格高 = 排宽 / (张数 × 单张宽高比)。
     * 默认按 16:9 横图估（微博多图绝大多数是横图）；没有真实尺寸时这就是近似，
     * 真实比例在时按它算。原来写成 contentW / (2/3) 把一整排当成一张竖图扛高，
     * 两张图能排出 1500px 的格子，卡高到离谱——这里按张数分摊宽度修掉。 */
    var refA = (Number(card.imageW) > 0 && Number(card.imageH) > 0)
      ? (Number(card.imageW) / Number(card.imageH)) : (16 / 9);
    var hh = (contentW - wGap * (imgN - 1)) / (imgN * refA);
    if (hh > contentW * 1.2) hh = contentW * 1.2;
    mediaH = hh;
    cellsImg = [];
    var cwn = (contentW - wGap * (imgN - 1)) / imgN;
    for (var m2 = 0; m2 < imgN; m2++) cellsImg.push([m2 * (cwn + wGap), 0, cwn, hh]);
    gridMode = true;
  }

  var rtH = rt ? (rtTextH + (imgN ? 20 * s + mediaH : 0) + 2 * rtPad) : 0;
  var gapText = textH ? 28 * s : 0, gapRt = rtH ? 22 * s : 0;
  var gapMedia = (imgN && !rtH) ? 22 * s : 0;
  var gapStats = showStats ? 28 * s : 0;
  var padBottom = showStats ? 0 : 40 * s;
  var H = Math.round(padTop + headerH + gapText + textH + gapRt + rtH
    + gapMedia + (rtH ? 0 : mediaH) + gapStats + statsH + padBottom);

  /* 背景 */
  cmds.push({ c: "clearRect", x: 0, y: 0, w: W, h: H });
  cmds.push({ c: "fillStyle", v: t.panel });
  cmds.push({ c: "fillRect", x: 0, y: 0, w: W, h: H });

  var x = padX, y = padTop;
  /* 头像圆 + 兜底渐变首字 */
  var acx = x + avatarD / 2, acy = y + avatarD / 2;
  cmds.push({ c: "save" });
  cmds.push({ c: "beginPath" });
  cmds.push({ c: "arc", x: acx, y: acy, r: avatarD / 2, a0: 0, a1: Math.PI * 2 });
  cmds.push({ c: "fillStyle", grad: ["#ffb347", "#ff8200"],
              x0: x, y0: y, x1: x + avatarD, y1: y + avatarD });
  cmds.push({ c: "fill" });
  cmds.push({ c: "clip" });
  if (card.avatar) {
    cmds.push({ c: "drawImage", url: card.avatar, x: x, y: y, w: avatarD, h: avatarD,
                fit: "cover", ref: card.avatarRef || "" });
  } else {
    cmds.push({ c: "fillStyle", v: "#ffffff" });
    cmds.push({ c: "textAlign", v: "center" });
    cmds.push({ c: "textBaseline", v: "middle" });
    cmds.push({ c: "font", size: avatarD * 0.44, bold: true });
    cmds.push({ c: "fillText", text: name0.slice(0, 1), x: acx, y: acy + 2 * s });
  }
  cmds.push({ c: "restore" });

  /* 认证角标 */
  if (verified !== "none") {
    var vr = 20 * s, vx = x + avatarD - vr * 0.72, vy = y + avatarD - vr * 0.72;
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: vx, y: vy, r: vr + 3 * s, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fillStyle", v: "#ffffff" });
    cmds.push({ c: "fill" });
    var vg = verified === "gold" ? ["#f02a1d", "#c40000"]
           : verified === "blue" ? ["#35a6e8", "#1677c8"]
           : ["#ffb400", "#ff8200"];
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "arc", x: vx, y: vy, r: vr, a0: 0, a1: Math.PI * 2 });
    cmds.push({ c: "fillStyle", grad: vg, x0: vx - vr, y0: vy - vr, x1: vx + vr, y1: vy + vr });
    cmds.push({ c: "fill" });
    if (verified === "gold") {
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "arc", x: vx, y: vy, r: vr - 1.6 * s, a0: 0, a1: Math.PI * 2 });
      cmds.push({ c: "strokeStyle", v: "#ffd23c" });
      cmds.push({ c: "lineWidth", v: 3.2 * s });
      cmds.push({ c: "stroke" });
    }
    /* V 形 */
    cmds.push({ c: "fillStyle", v: verified === "gold" ? "#ffe9a8" : "#ffffff" });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: vx - vr * 0.57, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx - vr * 0.19, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx, y: vy + vr * 0.02 });
    cmds.push({ c: "lineTo", x: vx + vr * 0.19, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx + vr * 0.57, y: vy - vr * 0.42 });
    cmds.push({ c: "lineTo", x: vx + vr * 0.13, y: vy + vr * 0.50 });
    cmds.push({ c: "lineTo", x: vx - vr * 0.13, y: vy + vr * 0.50 });
    cmds.push({ c: "closePath" });
    cmds.push({ c: "fill" });
  }

  /* 昵称 + 时间/来源 + 发布地 */
  var tx = x + avatarD + 24 * s;
  var nameMax = contentW - (tx - x) - 72 * s;
  cmds.push({ c: "textAlign", v: "left" });
  cmds.push({ c: "textBaseline", v: "middle" });
  cmds.push({ c: "fillStyle", v: (verified === "orange" || verified === "gold") ? t.nameOrange : t.ink });
  cmds.push({ c: "font", size: 42 * s, bold: false });
  cmds.push({ c: "fillText", text: name0, x: tx, y: y + 31 * s, maxW: nameMax });
  var subLine = [timeS, source ? "来自 " + source : ""].filter(function (z) { return !!z; }).join("  ");
  cmds.push({ c: "fillStyle", v: t.sub });
  cmds.push({ c: "font", size: 32 * s, bold: false });
  if (subLine) cmds.push({ c: "fillText", text: subLine, x: tx, y: y + 79 * s, maxW: nameMax });
  if (location) cmds.push({ c: "fillText", text: "发布于 " + location, x: tx, y: y + 123 * s, maxW: nameMax });
  y += headerH;

  /* 正文 */
  function drawText(lines, size, lh, startY, color, maxW, indent) {
    cmds.push({ c: "fillStyle", v: color });
    cmds.push({ c: "textAlign", v: "left" });
    cmds.push({ c: "textBaseline", v: "alphabetic" });
    cmds.push({ c: "font", size: size, bold: false });
    cmds.push({ c: "fillTextLines", lines: lines, x: x + (indent || 0), y: startY + size,
                lineHeight: lh });
  }
  function drawMedia(topY, indent) {
    if (!cellsImg) return;
    var baseX = x + (indent || 0);
    for (var ci = 0; ci < cellsImg.length && ci < imgN; ci++) {
      var cl = cellsImg[ci];
      cmds.push({ c: "save" });
      xPushRR(cmds, baseX + cl[0], topY + cl[1], cl[2], cl[3], 9 * s);
      cmds.push({ c: "clip" });
      cmds.push({ c: "fillStyle", v: t.media });
      cmds.push({ c: "fillRect", x: baseX + cl[0], y: topY + cl[1], w: cl[2], h: cl[3] });
      cmds.push({ c: "drawImage", url: imgs[ci], x: baseX + cl[0], y: topY + cl[1],
                  w: cl[2], h: cl[3], fit: gridMode ? "cover" : "contain",
                  ref: card.imageRef || "" });
      cmds.push({ c: "restore" });
    }
  }
  if (textH) {
    y += gapText;
    drawText(textLines, textS, textLH, y, t.ink, contentW, 0);
    y += textH;
  }
  if (rtH) {
    y += gapRt;
    cmds.push({ c: "fillStyle", v: t.rtBg });
    cmds.push({ c: "fillRect", x: 0, y: y, w: W, h: rtH });
    drawText(rtLines, rtS, rtLH, y + rtPad, t.ink, contentW, rtPad);
    if (imgN) drawMedia(y + rtPad + rtTextH + 20 * s, rtPad);
    y += rtH;
  } else if (imgN) {
    y += gapMedia;
    drawMedia(y, 0);
    y += mediaH;
  }

  /* 底栏：转发 / 评论 / 赞 */
  if (showStats) {
    y += gapStats;
    cmds.push({ c: "strokeStyle", v: t.line });
    cmds.push({ c: "lineWidth", v: Math.max(1, 1.4 * s) });
    cmds.push({ c: "beginPath" });
    cmds.push({ c: "moveTo", x: 0, y: y });
    cmds.push({ c: "lineTo", x: W, y: y });
    cmds.push({ c: "stroke" });
    var stt = card.stats || {};
    var items = [
      { kind: "repost", label: stt.repost || "转发" },
      { kind: "comment", label: stt.comment || "评论" },
      { kind: "like", label: stt.like || "赞" }
    ];
    var midY = y + statsH / 2, iconS = 50 * s;
    for (var di = 1; di <= 2; di++) {
      cmds.push({ c: "strokeStyle", v: "#e3e3e3" });
      cmds.push({ c: "lineWidth", v: Math.max(1, 1.4 * s) });
      cmds.push({ c: "beginPath" });
      cmds.push({ c: "moveTo", x: W * di / 3, y: midY - 23 * s });
      cmds.push({ c: "lineTo", x: W * di / 3, y: midY + 23 * s });
      cmds.push({ c: "stroke" });
    }
    cmds.push({ c: "font", size: 36 * s, bold: false });
    for (var si = 0; si < 3; si++) {
      var it = items[si];
      var lw = xcTextW(String(it.label), 36 * s);
      var groupW = iconS + 14 * s + lw;
      var gx = W * (si + 0.5) / 3 - groupW / 2;
      wbPushIcon(cmds, it.kind, gx + iconS / 2, midY, iconS, t.statsInk);
      cmds.push({ c: "fillStyle", v: t.statsInk });
      cmds.push({ c: "textAlign", v: "left" });
      cmds.push({ c: "textBaseline", v: "middle" });
      cmds.push({ c: "fillText", text: String(it.label), x: gx + iconS + 14 * s, y: midY + s });
    }
  }

  return { name: name0, width: W, height: H, bg: t.panel, cmds: cmds };
}

/** 微博底栏三图标：方框斜箭头（转发）/ 三横线气泡（评论）/ 大拇指（赞）。
 *  直接照模板 drawWbIcon 的 24×24 坐标翻译成指令流。 */
function wbPushIcon(cmds, kind, cx, cy, size, color) {
  cmds.push({ c: "save" });
  cmds.push({ c: "translate", x: cx - size / 2, y: cy - size / 2 });
  cmds.push({ c: "scale", x: size / 24, y: size / 24 });
  cmds.push({ c: "strokeStyle", v: color });
  cmds.push({ c: "fillStyle", v: color });
  cmds.push({ c: "lineWidth", v: 1.95 });
  cmds.push({ c: "lineCap", v: "round" });
  cmds.push({ c: "lineJoin", v: "round" });
  cmds.push({ c: "beginPath" });
  if (kind === "repost") {
    cmds.push({ c: "moveTo", x: 11.0, y: 4.8 });
    cmds.push({ c: "lineTo", x: 4.7, y: 4.8 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 4.8, x: 3.4, y: 6.1 });
    cmds.push({ c: "lineTo", x: 3.4, y: 18.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 19.9, x: 4.7, y: 19.9 });
    cmds.push({ c: "lineTo", x: 19.3, y: 19.9 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.6, cpy: 19.9, x: 20.6, y: 18.6 });
    cmds.push({ c: "lineTo", x: 20.6, y: 14.4 });
    cmds.push({ c: "moveTo", x: 8.6, y: 16.3 });
    cmds.push({ c: "lineTo", x: 20.6, y: 4.8 });
    cmds.push({ c: "moveTo", x: 16.0, y: 4.8 });
    cmds.push({ c: "lineTo", x: 20.6, y: 4.8 });
    cmds.push({ c: "lineTo", x: 20.6, y: 9.4 });
    cmds.push({ c: "stroke" });
  } else if (kind === "comment") {
    cmds.push({ c: "moveTo", x: 5.8, y: 5.6 });
    cmds.push({ c: "lineTo", x: 18.2, y: 5.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.6, cpy: 5.6, x: 20.6, y: 8 });
    cmds.push({ c: "lineTo", x: 20.6, y: 14.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.6, cpy: 16.8, x: 18.2, y: 16.8 });
    cmds.push({ c: "lineTo", x: 12.8, y: 16.8 });
    cmds.push({ c: "lineTo", x: 10.4, y: 19.9 });
    cmds.push({ c: "lineTo", x: 8.8, y: 16.8 });
    cmds.push({ c: "lineTo", x: 5.8, y: 16.8 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 16.8, x: 3.4, y: 14.4 });
    cmds.push({ c: "lineTo", x: 3.4, y: 8 });
    cmds.push({ c: "quadraticCurveTo", cpx: 3.4, cpy: 5.6, x: 5.8, y: 5.6 });
    cmds.push({ c: "closePath" });
    cmds.push({ c: "stroke" });
    cmds.push({ c: "beginPath" });
    var ds = [6.9, 10.7, 14.5];
    for (var i = 0; i < ds.length; i++) {
      cmds.push({ c: "moveTo", x: ds[i], y: 11.2 });
      cmds.push({ c: "lineTo", x: ds[i] + 2.1, y: 11.2 });
    }
    cmds.push({ c: "stroke" });
  } else {
    cmds.push({ c: "moveTo", x: 3.8, y: 20.2 });
    cmds.push({ c: "lineTo", x: 3.8, y: 11.4 });
    cmds.push({ c: "lineTo", x: 7.4, y: 11.4 });
    cmds.push({ c: "lineTo", x: 7.4, y: 20.2 });
    cmds.push({ c: "closePath" });
    cmds.push({ c: "moveTo", x: 7.4, y: 20.2 });
    cmds.push({ c: "lineTo", x: 17.4, y: 20.2 });
    cmds.push({ c: "quadraticCurveTo", cpx: 19.2, cpy: 20.2, x: 19.5, y: 18.4 });
    cmds.push({ c: "lineTo", x: 20.5, y: 13.2 });
    cmds.push({ c: "quadraticCurveTo", cpx: 20.7, cpy: 11.2, x: 18.8, y: 11.2 });
    cmds.push({ c: "lineTo", x: 13.9, y: 11.2 });
    cmds.push({ c: "lineTo", x: 14.9, y: 6.6 });
    cmds.push({ c: "quadraticCurveTo", cpx: 15.1, cpy: 4.5, x: 13.1, y: 4.4 });
    cmds.push({ c: "quadraticCurveTo", cpx: 12, cpy: 4.4, x: 11.5, y: 5.6 });
    cmds.push({ c: "lineTo", x: 7.4, y: 12.4 });
    cmds.push({ c: "stroke" });
  }
  cmds.push({ c: "restore" });
}

/* ---------------- 微博面板 ---------------- */

/** 微博解析面板：act.go 未开时给入口提示；开了就按 ctx 里有没有 wbmeta 分阶段。 */
function weiboPanel(ctx, act, query) {
  act = act || {};
  var raw = trim(query);
  var hit = wbParseId(act.id || raw);
  var id = act.id || (hit ? hit.id : "");

  if (!act.go || !id) {
    var e0 = [];
    if (!raw) {
      e0.push({ text: "在输入框粘贴微博链接，或直接打微博 ID。", commit: "" });
      e0.push({ text: "认得的写法：m.weibo.cn/status/QyKfXc9pG、weibo.com/1234567890/N7xYz12Ab、weibo.com/detail/5000000000000000。", commit: "" });
    } else if (!id) {
      e0.push({ text: "认不出微博 ID：", commit: "" });
      e0.push({ text: String(raw).slice(0, 90), commit: "" });
      e0.push({ text: "粘贴微博链接（或直接打 9–10 位短码 / 纯数字 mid）。", commit: "" });
    } else {
      e0.push({ text: "微博 ID " + id, commit: "" });
      e0.push({ text: "⤓ 解析这条微博", commit: ACTION + JSON.stringify({ cmd: "weibo", go: 1, id: id }) });
    }
    e0.push(backCell());
    return { type: "tabs", tabs: [{ label: "微博解析", body: { type: "grid", cols: 1, cells: e0 } }] };
  }

  /* 【重试令牌】宿主每轮把响应**追加**进 netResponses，而 findResp 永远取
     第一条。所以「重新抓」若还叫 wbmeta，点多少次都拿回旧响应（同 P 卡的
     xtmeta 问题）。每轮重试换新 id（wbmeta-<令牌>），令牌挂在 act.tk 上递增。 */
  var tk = trim(act.tk) || "0";
  var idMeta = tk === "0" ? "wbmeta" : "wbmeta-" + tk;
  var nTk = String(Number(tk || "0") + 1);
  var back = { cmd: "weibo", go: 1, id: id, tk: nTk };
  var rMeta = findResp(ctx, idMeta);
  if (!rMeta) {
    return {
      type: "net",
      waiting: "正在取微博 " + id + "…",
      requests: [{
        id: idMeta,
        url: "https://m.weibo.cn/statuses/show?id=" + encodeURIComponent(id),
        method: "GET",
        headers: wbHeaders()
      }]
    };
  }
  if (rMeta.status === 432 || rMeta.status === 403) {
    return msgPanel(
      "微博接口拒绝了这次请求（HTTP " + rMeta.status + "）。\n" +
      "多半是接口限流或 UA 被挡，稍后点「↻ 重试」再试一次。",
      back, "微博解析");
  }
  if (rMeta.status !== 200) return netFail(rMeta, "微博接口", back);

  var jm = null;
  try { jm = JSON.parse(rMeta.body); } catch (e) { jm = null; }
  var wbst = jm && (jm.data || jm.status || jm);
  if (!wbst || (!wbst.text && !wbst.user && !wbst.idstr && !wbst.mid)) {
    return msgPanel("这条微博取不到：可能已删除、设为私密，或 ID 不对。", back, "微博解析");
  }

  var user = wbst.user || {};
  var name = trim(user.screen_name) || "微博用户";
  var verified = wbVerifiedType(user);
  var text = wbStrip(wbst.text || wbst.raw_text || "");
  var rts = wbst.retweeted_status;
  var rtText = rts ? ("@" + (trim((rts.user || {}).screen_name) || "原博") + "：" + wbStrip(rts.text || "")) : "";
  var pics = wbPicsOf(wbst);
  if (!pics.length && rts) pics = wbPicsOf(rts);
  var avatar = user.avatar_hd || user.profile_image_url || "";
  var when = wbTime(wbst.created_at);
  var src = wbStrip(wbst.source || "");
  var loc = wbStrip(wbst.region_name || "").replace(/^发布于\s*/, "");
  var stats = {
    repost: wbNum(wbst.reposts_count),
    comment: wbNum(wbst.comments_count),
    like: wbNum(wbst.attitudes_count)
  };

  var cells = [];
  cells.push({ text: "📝 " + name + (verified === "none" ? "" : (verified === "gold" ? " · 金V" : verified === "blue" ? " · 蓝V" : " · 橙V")), commit: "", span: 3 });
  if (when) cells.push({ text: "🕒 " + when + (src ? "  " + src : "") + (loc ? "  发布于 " + loc : ""), commit: "", span: 3 });
  if (text) cells.push({ text: text, commit: text, span: 3 });
  if (rtText) cells.push({ text: rtText, commit: rtText, span: 3 });
  for (var k = 0; k < pics.length; k++) {
    cells.push({
      imageUrl: pics[k],
      imageRef: WB_REF,
      imageHeight: 150,
      span: 1,
      text: "",
      commit: IMGURL + JSON.stringify({
        url: pics[k], ref: WB_REF,
        cap: (text ? text + "\n\n" : "") + "—— " + name + "\nhttps://m.weibo.cn/detail/" + (wbst.mid || wbst.idstr || id)
      })
    });
  }
  if (pics.length) cells.push({ text: "↑ 点图发原图", commit: "", span: 3 });
  if (stats.repost || stats.comment || stats.like) {
    cells.push({
      text: "转发 " + (stats.repost || "0") + "　评论 " + (stats.comment || "0") + "　赞 " + (stats.like || "0"),
      commit: "", span: 3
    });
  }

  /* 画成微博卡片 */
  var wbCardSpec = wbBuildCard({
    name: name, verified: verified, time: when, source: src, location: loc,
    text: text, retweet: rtText, stats: stats,
    images: pics, imageRef: WB_REF,
    avatar: avatar, avatarRef: "https://weibo.com/",
    imageW: 0, imageH: 0
  }, 1080);
  cells.push({
    text: "🖼 画成微博卡片（" + wbCardSpec.width + "×" + wbCardSpec.height + "）",
    commit: XCARD + JSON.stringify(wbCardSpec),
    span: 3
  });
  cells.push({
    text: "🔗 微博链接",
    commit: "https://m.weibo.cn/detail/" + (wbst.mid || wbst.idstr || id),
    span: 3
  });
  cells.push({
    text: "↻ 重新抓一次",
    commit: ACTION + JSON.stringify({ cmd: "weibo", go: 1, id: id, tk: nTk }),
    span: 3
  });
  cells.push(backCell({ cmd: "weibo" }));

  return {
    type: "tabs",
    tabs: [{
      label: "微博 " + id,
      body: { type: "grid", cols: 3, cells: cells }
    }]
  };
}
