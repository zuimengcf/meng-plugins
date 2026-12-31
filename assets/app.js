// 梦键盘主题展示站：数据来自 themes.json，以序号 ID 为主键，中文名为展示字段。
// 详情路由 #/theme/<id>；列表缩略图懒加载 + 分批渲染；原图/键帽只在详情加载。
(function () {
  "use strict";
  var PAGE = 36;
  var themes = [], byId = {}, filtered = [], rendered = 0;
  var category = "全部";
  if (!document.getElementById("grid")) {
    // 非首页（tri-lab 等试验页）：没有列表/详情 DOM，首页接线全部跳过，
    // 只保留工具函数与 buildKeyboard 导出（见各 isIndex 分支与 load 段）。
  }
  function heatOf(t) { var v = Number(t.heat); return isFinite(v) && v > 0 ? v : 0; }
  var lastRandomId = null, randomTimer = null;
  function randomTheme(btn) {
    if (!themes.length || randomTimer) return;
    var pool = themes.filter(function (t) { return t.id !== lastRandomId; });
    var pick = pool[Math.floor(Math.random() * pool.length)] || themes[0];
    lastRandomId = pick.id;
    var old = btn ? btn.textContent : "", ticks = 0;
    if (btn) btn.disabled = true;
    randomTimer = setInterval(function () {
      ticks++;
      if (btn) btn.textContent = "抽取中… " + themes[Math.floor(Math.random() * themes.length)].name;
      if (ticks >= 8) {
        clearInterval(randomTimer); randomTimer = null;
        if (btn) { btn.textContent = old; btn.disabled = false; }
        location.hash = "#/theme/" + pick.id;
        if (currentTheme && currentTheme.id === pick.id) openDetail(pick);
      }
    }, 70);
  }

  var grid = document.getElementById("grid");
  var empty = document.getElementById("empty");
  var search = document.getElementById("search");
  var sortSelect = document.getElementById("sort");
  var tabs = document.getElementById("category-tabs");
  var count = document.getElementById("result-count");
  // 非首页（如 tri-lab 试验页）没有这些节点：跳过首页 UI 接线，键盘能力照常导出
  var isIndex = !!(grid && document.getElementById("detail"));

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function fmtSize(bytes) {
    if (!bytes) return "";
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.round(bytes / 1024) + " KB";
  }

  // ---------- 主题色与氛围背景 ----------
  // 从配色里挑最有代表性的主色：候选标号/强调键面/字母色里饱和度最高者，
  // 提亮到适合深色底光晕的范围；页面底色不变深，文字对比度不受影响。
  function parseArgb(hex) {
    if (!hex) return null;
    var h = hex.replace("#", "");
    if (h.length === 8) h = h.slice(2);
    if (h.length !== 6) return null;
    return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
  }
  function accentRgb(t) {
    var c = t.colors || {}, best = null, bestScore = -1;
    ["candidateLabelColor","accentKeyBackgroundColor","keyTextColor","candidateTextColor"].forEach(function (k) {
      var rgb = parseArgb(c[k]); if (!rgb) return;
      var mx = Math.max.apply(null, rgb), mn = Math.min.apply(null, rgb);
      var sat = mx === 0 ? 0 : (mx - mn) / mx;
      var score = sat * 2 + (mx / 255) * 0.4;
      if (score > bestScore) { bestScore = score; best = rgb; }
    });
    if (!best) return [138, 95, 232];
    // 归一化亮度：太暗提亮、太亮压一点，保证光晕可见又不刺眼
    var mx2 = Math.max.apply(null, best) || 1;
    var f = mx2 < 150 ? 175 / mx2 : (mx2 > 235 ? 225 / mx2 : 1);
    return best.map(function (v) { return Math.max(0, Math.min(255, Math.round(v * f))); });
  }
  function rgba(rgb, a) { return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a + ")"; }
  var ambientLayers = document.querySelectorAll(".ambient i"), ambientFlip = false;
  // 光晕不再用单段 "颜色 → transparent"：浏览器把 transparent 当 rgba(0,0,0,0)，
  // 末段会向黑插值，加上单一 62% 停点形成一圈硬边。这里用同色多段 alpha
  // 衰减（近似高斯衰减），到 0 的最后一档 alpha 已接近 0，看不出边界。
  // 高斯衰减采样：32 档同色 alpha，末尾贴 0。
  // 用正圆（circle）而非椭圆 —— 椭圆的等照度线是椭圆弧，大屏上会被看出「椭圆光斑」；
  // 正圆 + 32 档平滑衰减 + 半径足够大，边界落到屏外。
  function softGlow(x, y, r, rgb, a) {
    var n = 32, out = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      var al = a * Math.exp(-3.6 * t * t) * (1 - t * t);
      out.push(rgba(rgb, Math.max(0, Math.round(al * 1000) / 1000)) + " " + (Math.round(t * 1000) / 10) + "%");
    }
    return "radial-gradient(circle " + r + "px at " + x + " " + y + "," + out.join(",") + ")";
  }
  function setAmbient(rgb, strength) {
    if (!ambientLayers || ambientLayers.length < 2) return;
    ambientFlip = !ambientFlip;
    var on = ambientLayers[ambientFlip ? 1 : 0], off = ambientLayers[ambientFlip ? 0 : 1];
    var rgb2 = [rgb[2], rgb[0], rgb[1]]; // 通道轮换出第二团光，层次更丰富
    on.style.background =
      softGlow("6%", "-18%", 900, rgb, .55) + "," +
      softGlow("96%", "-10%", 780, rgb2, .34) + "," +
      softGlow("50%", "118%", 940, rgb, .30);
    on.style.setProperty("--glow-strength", strength);
    on.classList.add("on"); off.classList.remove("on");
  }
  var DEFAULT_GLOW = [138, 95, 232];
  setAmbient(DEFAULT_GLOW, .5);

  function applyFilter() {
    var kw = search.value.trim().toLowerCase();
    filtered = themes.filter(function (t) {
      if (category !== "全部" && t.category !== category) return false;
      if (!kw) return true;
      var hay = [t.id, t.name, t.category, t.effect, t.keycapLabel].concat(t.tags || []).join(" ").toLowerCase();
      return hay.indexOf(kw) !== -1;
    });
    filtered.sort(function (a, b) {
      if (sortSelect.value === "heat") return heatOf(b) - heatOf(a) || a.id - b.id;
      return sortSelect.value === "name"
        ? String(a.name).localeCompare(String(b.name), "zh-CN") || a.id - b.id
        : a.id - b.id;
    });
    grid.textContent = "";
    rendered = 0;
    grid.classList.remove("list-enter"); void grid.offsetWidth; grid.classList.add("list-enter");
    empty.hidden = filtered.length !== 0;
    count.textContent = "共 " + filtered.length + " 套";
    renderMore();
  }

  function renderMore() {
    var slice = filtered.slice(rendered, rendered + PAGE);
    slice.forEach(function (t, idx) {
      var card = el("div", "card");
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.style.setProperty("--d", Math.min(idx, 14) * 45 + "ms");
      var rgb = accentRgb(t);
      card.style.setProperty("--card-accent", rgba(rgb, .95));
      card.addEventListener("mouseenter", function () { if (detail.hidden) setAmbient(rgb, .62); });
      card.addEventListener("focus", function () { if (detail.hidden) setAmbient(rgb, .62); });
      card.addEventListener("mouseleave", function () { if (detail.hidden) setAmbient(DEFAULT_GLOW, .5); });
      card.addEventListener("blur", function () { if (detail.hidden) setAmbient(DEFAULT_GLOW, .5); });
      var img = el("img");
      img.src = t.thumb; img.alt = t.name; img.loading = "lazy"; img.decoding = "async";
      card.appendChild(img);
      var badge = el("span", "card-badge" + (t.builtin ? " builtin" : ""), "No." + t.id + (t.builtin ? " · 内置" : ""));
      card.appendChild(badge);
      var info = el("div", "card-info");
      info.appendChild(el("div", "card-name", t.name));
      info.appendChild(el("div", "card-meta", [t.effect,
        t.backgroundSecond ? (t.backgroundThird ? "含三背景" : "含第二背景") : ""
      ].filter(Boolean).join(" · ")));
      card.appendChild(info);
      var heatBox = el("div", "card-heat");
      var heatVal = el("span", "heat-val", String(heatOf(t)));
      heatBox.appendChild(el("span", "heat-label", "热度"));
      heatBox.appendChild(heatVal);
      card.appendChild(heatBox);
      card.addEventListener("click", function () { location.hash = "#/theme/" + t.id; });
      card.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); location.hash = "#/theme/" + t.id; }
      });
      grid.appendChild(card);
    });
    rendered += slice.length;
  }

  if (isIndex) {
    new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting && rendered < filtered.length) renderMore();
    }, { rootMargin: "600px" }).observe(document.getElementById("sentinel"));

    search.addEventListener("input", applyFilter);
    sortSelect.addEventListener("change", applyFilter);
    document.getElementById("random-theme").addEventListener("click", function () { randomTheme(this); });
    document.getElementById("detail-random").addEventListener("click", function () { randomTheme(this); });
  }

  // ---------- detail ----------
  var detail = document.getElementById("detail");
  var detailBg = document.getElementById("detail-bg");
  var detailBgVideo = document.getElementById("detail-bg-video");
  var bgMain = document.getElementById("bg-main");
  var bgSecond = document.getElementById("bg-second");
  var bgThird = document.getElementById("bg-third");
  var currentTheme = null, currentSecond = false;
  var detailBgFade = document.getElementById("detail-bg-fade"), bgSeq = 0;
  /** 背景切换：0 = 主背景、1 = 第二背景、2 = 第三背景。
   *  第三背景是 2.11 新增的（五套主题多带一张备选版），老主题没有就隐藏按钮。 */
  function setBg(slot, instant) {
    var n = Number(slot) || 0;
    currentSecond = n === 1;
    var src = n === 2 ? currentTheme.backgroundThird
            : (n === 1 ? currentTheme.backgroundSecond : currentTheme.background);
    var seq = ++bgSeq;
    bgMain.classList.toggle("active", n === 0);
    bgSecond.classList.toggle("active", n === 1);
    bgThird.classList.toggle("active", n === 2);
    if (window.__kbSetBg) window.__kbSetBg(src);
    if (instant || !detailBg.getAttribute("src")) {
      detailBg.src = src; detailBgFade.classList.remove("on"); detailBgFade.removeAttribute("src"); return;
    }
    var pre = new Image();
    pre.onload = function () {
      if (seq !== bgSeq) return;
      detailBgFade.src = src;
      requestAnimationFrame(function () {
        if (seq !== bgSeq) return;
        detailBgFade.classList.add("on");
        setTimeout(function () {
          if (seq !== bgSeq) return;
          detailBg.src = src;
          detailBgFade.classList.remove("on");
          detailBgFade.removeAttribute("src");
        }, 580);
      });
    };
    pre.src = src;
  }
  /** 视频背景主题（t.video）：在静态底图上叠一层静音循环视频。
   *  没有 video 字段 → 把 video 清掉藏起来（否则上一套的视频会残留在新主题上）。 */
  function setVideoBg(t) {
    if (!detailBgVideo) return;
    if (t && t.video) {
      if (detailBgVideo.getAttribute("src") !== t.video) detailBgVideo.src = t.video;
      detailBgVideo.hidden = false;
      var p = detailBgVideo.play();
      if (p && p.catch) p.catch(function () {});
    } else {
      try { detailBgVideo.pause(); } catch (e) {}
      detailBgVideo.removeAttribute("src");
      detailBgVideo.hidden = true;
    }
  }
  if (isIndex) bgMain.addEventListener("click", function () { setBg(0); });
  if (isIndex) bgSecond.addEventListener("click", function () { setBg(1); });
  if (isIndex) bgThird.addEventListener("click", function () { setBg(2); });
  if (isIndex) document.getElementById("detail-back").addEventListener("click", function () { location.hash = "#/"; });

  // 告示：右上角图标 → 弹窗
  (function () {
    var modal = document.getElementById("notice");
    var fab = document.getElementById("notice-fab");
    if (!modal || !fab || !isIndex) return;
    function open() { modal.hidden = false; }
    function close() { modal.hidden = true; }
    fab.addEventListener("click", open);
    modal.addEventListener("click", function (e) {
      if (e.target === modal || e.target.getAttribute("data-close")) close();
    });
    document.getElementById("notice-close").addEventListener("click", close);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !modal.hidden) close();
    });
  })();
  document.addEventListener("keydown", function (e) {
    if (isIndex && e.key === "Escape" && detail && !detail.hidden) location.hash = "#/";
  });

  var COLOR_LABELS = {
    backgroundColor: "背景", barColor: "顶栏", keyboardColor: "键盘底",
    keyBackgroundColor: "键面", keyTextColor: "字母", candidateTextColor: "候选",
    candidateLabelColor: "候选标号", altKeyBackgroundColor: "功能键面",
    altKeyTextColor: "功能键字", accentKeyBackgroundColor: "强调键面",
    accentKeyTextColor: "强调键字", spaceBarColor: "空格", popupBackgroundColor: "弹窗",
    popupTextColor: "弹窗字", keyPressHighlightColor: "按压高亮"
  };

  function openDetail(t) {
    currentTheme = t;
    document.getElementById("detail-name").textContent = t.name;
    document.getElementById("detail-meta").textContent =
      ["No." + t.id, t.category, t.keycapLabel, t.effect].filter(Boolean).join(" · ");
    var dl = document.getElementById("detail-download");
    dl.href = t.download;
    dl.textContent = "下载 .meng" + (t.downloadSize ? "（" + fmtSize(t.downloadSize) + "）" : "");
    var heatText = document.getElementById("detail-heat");
    heatText.textContent = String(heatOf(t));
    // 主题信息卡（作者 / 简介 / 版本等），数据来自 themes.json 的 info 块
    var info = t.info || null;
    var infoBox = document.getElementById("detail-info");
    var authorEl = document.getElementById("detail-author");
    var descEl = document.getElementById("detail-desc");
    var srcEl = document.getElementById("detail-source");
    var chipEl = document.getElementById("detail-themeid");
    var avatarEl = document.getElementById("detail-avatar-fallback");
    var avatarImg = document.getElementById("detail-avatar");
    var metaList = document.getElementById("detail-meta-list");
    var fbEl = document.getElementById("detail-feedback");
    if (info && (info.author || info.description || info.sourceUrl || info.version)) {
      var author = info.author || "官方";
      authorEl.textContent = author;
      if (avatarEl) avatarEl.textContent = author.slice(0, 1);
      if (avatarImg) {
        var avatarBox = avatarEl ? avatarEl.parentNode : infoBox.querySelector(".info-avatar");
        avatarImg.onload = function () { if (avatarBox) avatarBox.classList.add("has-img"); };
        avatarImg.onerror = function () {
          if (avatarBox) avatarBox.classList.remove("has-img");
          avatarImg.removeAttribute("src");
        };
        if (info.authorAvatar) {
          avatarImg.src = info.authorAvatar;
          avatarImg.alt = author + " 头像";
          if (info.authorUrl) {
            avatarImg.style.cursor = "pointer";
            avatarImg.onclick = function () { window.open(info.authorUrl, "_blank", "noopener"); };
          }
        } else {
          avatarImg.removeAttribute("src");
          if (avatarBox) avatarBox.classList.remove("has-img");
        }
      }
      descEl.textContent = info.description || "";
      descEl.hidden = !info.description;
      chipEl.textContent = "No." + (info.themeId || t.id);
      if (info.sourceUrl) {
        srcEl.href = info.sourceUrl;
        srcEl.hidden = false;
      } else {
        srcEl.removeAttribute("href");
        srcEl.hidden = true;
      }
      if (fbEl) {
        if (info.feedbackUrl) { fbEl.href = info.feedbackUrl; fbEl.hidden = false; }
        else fbEl.hidden = true;
      }
      // 版本 / 最低版本 / 备注 / 许可 / 更新日期
      metaList.textContent = "";
      function addMeta(label, value, isLink) {
        if (!value) return;
        var row = document.createElement("div");
        var dt = document.createElement("dt");
        dt.textContent = label;
        var dd = document.createElement("dd");
        if (isLink) {
          var a = document.createElement("a");
          a.href = value; a.target = "_blank"; a.rel = "noopener"; a.textContent = value;
          dd.appendChild(a);
        } else {
          dd.textContent = value;
        }
        row.appendChild(dt); row.appendChild(dd);
        metaList.appendChild(row);
      }
      addMeta("版本", info.version);
      addMeta("要求", info.minAppVersion ? "梦输入法 " + info.minAppVersion + " 及以上" : "");
      addMeta("许可", info.license);
      addMeta("备注", info.note || info.remark);
      addMeta("更新", info.updatedAt);
      infoBox.hidden = false;
    } else {
      infoBox.hidden = true;
    }
    bgSecond.hidden = !t.backgroundSecond;
    bgThird.hidden = !t.backgroundThird;
    detailBg.alt = t.name;

    var kc = document.getElementById("detail-keycaps");
    kc.textContent = "";
    // 增强包不带键帽（keycaps 为空）：整块面板连同标题一起藏掉，别留个空框
    var kcPanel = kc.parentNode;
    var hasKeycaps = !!(t.keycaps && t.keycaps.length);
    if (kcPanel) kcPanel.hidden = !hasKeycaps;
    // 纯增强包（无配色 / 无背景 / 无键帽）：这三块整块藏掉，页面只剩增强说明
    var hasColors = !!(t.colors && Object.keys(t.colors).length);
    var bgPanel = document.getElementById("detail-bg-panel");
    var kbPanel = document.getElementById("detail-kb-panel");
    var colPanel = (document.getElementById("detail-colors") || {}).parentNode;
    if (bgPanel) bgPanel.hidden = !t.background;
    if (kbPanel) kbPanel.hidden = !hasColors;
    if (colPanel) colPanel.hidden = !hasColors;
    ["字母键", "宽键", "强调键", "空格键"].forEach(function (label, i) {
      if (!t.keycaps[i]) return;
      var fig = el("figure");
      fig.style.setProperty("--d", i * 80 + "ms");
      var img = el("img");
      img.src = t.keycaps[i]; img.alt = label; img.loading = "lazy";
      fig.appendChild(img);
      fig.appendChild(el("figcaption", null, label));
      kc.appendChild(fig);
    });

    // 自带增强（sfx 声效 / anim 动画 / interact 互动）：三件互相独立，可选叠加
    var enhBox = document.getElementById("detail-enhance");
    var enhPanel = document.getElementById("detail-enhance-panel");
    if (enhBox) {
      enhBox.textContent = "";
      var ENH_LABEL = {
        sfx: ["声效", "按键声音"],
        anim: ["动画", "动态资源"],
        interact: ["互动", "桌宠 / 效果等行为"]
      };
      var enh = t.enhance || [];
      enh.forEach(function (k) {
        var pair = ENH_LABEL[k] || [k, ""];
        var chip = el("span", "enh-chip");
        chip.appendChild(el("b", null, pair[0]));
        if (pair[1]) chip.appendChild(el("i", null, pair[1]));
        enhBox.appendChild(chip);
      });
      if (enhPanel) enhPanel.hidden = !enh.length;
      // interact 带桌宠的包：给一个直通 pet-lab 的入口（能真播帧、能点、能打字喂）
      if (enhBox && enh.indexOf("interact") !== -1) {
        var labLink = el("a", "enh-lab-link", "在桌宠预览里试 →");
        labLink.href = "pet-lab.html#/pet/" + t.id;
        labLink.target = "_blank";
        labLink.rel = "noopener";
        enhBox.appendChild(labLink);
      }
    }

    var colors = document.getElementById("detail-colors");
    colors.textContent = "";
    Object.keys(COLOR_LABELS).forEach(function (key, ci) {
      var v = t.colors && t.colors[key];
      if (!v) return;
      var sw = el("div", "swatch");
      sw.style.setProperty("--d", ci * 35 + "ms");
      var i = el("i");
      i.style.background = argbToCss(v);
      i.title = COLOR_LABELS[key] + " " + v;
      sw.appendChild(i);
      sw.appendChild(el("span", null, COLOR_LABELS[key]));
      colors.appendChild(sw);
    });

    var rgb = accentRgb(t);
    setAmbient(rgb, .9);
    detail.style.setProperty("--accent", rgba(rgb, 1));
    detail.hidden = false;
    detail.classList.remove("closing", "opening"); void detail.offsetWidth; detail.classList.add("opening");
    detail.querySelector(".detail-scroll").scrollTop = 0;
    if (hasColors) buildKeyboard(document.getElementById("kb-root"), t);
    else document.getElementById("kb-root").textContent = "";
    if (t.background) setBg(0, true);
    else { detailBg.removeAttribute("src"); detailBgFade.removeAttribute("src"); detailBgFade.classList.remove("on"); }
    setVideoBg(t);
  }

  // ---- 随机抽一套（给 README 的链接用：/ 站 + #/random）----
  // 只负责“打开时抽一套并跳详情”，不往页面里再加任何区块。
  function pickRandomTheme() {
    if (!themes.length) return;
    var pool = themes.filter(function (t) { return t.id !== lastRandomId; });
    var pick = pool[Math.floor(Math.random() * pool.length)] || themes[0];
    lastRandomId = pick.id;
    location.replace("#/theme/" + pick.id);
  }
  function route() {
    if (location.hash === "#/random") { pickRandomTheme(); return; }
    var m = location.hash.match(/^#\/theme\/(\d+)$/);
    var fab = document.getElementById("notice-fab");
    if (fab) fab.hidden = !!(m && byId[m[1]]);
    if (m && byId[m[1]]) openDetail(byId[m[1]]);
    else if (!detail.hidden) {
      detail.classList.remove("opening"); detail.classList.add("closing");
      setAmbient(DEFAULT_GLOW, .5);
      setVideoBg(null);   // 关详情：视频停播，别在后台一直跑
      setTimeout(function () { detail.hidden = true; detail.classList.remove("closing"); }, 190);
      currentTheme = null;
    }
  }
  if (isIndex) window.addEventListener("hashchange", route);

  // ---------- colors ----------
  function argbToCss(hex) { // #AARRGGBB -> rgba()
    if (!hex) return "transparent";
    var h = hex.replace("#", "");
    if (h.length === 8) {
      var a = parseInt(h.slice(0, 2), 16) / 255;
      var r = parseInt(h.slice(2, 4), 16), g = parseInt(h.slice(4, 6), 16), b = parseInt(h.slice(6, 8), 16);
      return "rgba(" + r + "," + g + "," + b + "," + a.toFixed(3) + ")";
    }
    return hex;
  }
  function shade(hex, f) { // multiply rgb by f, keep alpha
    var h = (hex || "#FF888888").replace("#", "");
    if (h.length === 6) h = "FF" + h;
    var a = parseInt(h.slice(0, 2), 16) / 255;
    var c = [2, 4, 6].map(function (i) {
      return Math.max(0, Math.min(255, Math.round(parseInt(h.slice(i, i + 2), 16) * f)));
    });
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a.toFixed(3) + ")";
  }

  // ---------- trial keyboard ----------
  // 布局对齐 qm 提供的 keyboard-sim（真实 Kotlin 渲染）：顶栏 40dp、键高 50、
  // 行距/键距 3、字母键圆角 12 / 功能 8 / 强调 10 / 空格 14、下标在键面正下方。
  var TOOLBAR = [
    ["撤销", "M12.5,8c-2.65,0 -5.05,0.99 -6.9,2.6L2,7v9h9l-3.62,-3.62c1.39,-1.16 3.16,-1.88 5.12,-1.88 3.54,0 6.55,2.31 7.6,5.5l2.37,-0.78C21.08,11.03 17.15,8 12.5,8z"],
    ["重做", "M18.4,10.6C16.55,8.99 14.15,8 11.5,8c-4.65,0 -8.58,3.03 -9.96,7.22L3.9,16c1.05,-3.19 4.05,-5.5 7.6,-5.5 1.95,0 3.73,0.72 5.12,1.88L13,16h9V7l-3.6,3.6z"],
    ["光标", ["m17,16 l4,-4L17,8Z", "m7,8 l-4,4 4,4z", "m8,3v2h3.0137V19H8v2h3.0137,2H16V19H13.0137V5H16V3h-2.9863,-2z"]],
    ["剪贴板", "M12,1C10.7,1 9.5997,1.84 9.1797,3L5,3C3.9,3 3,3.9 3,5L3,20C3,21.1 3.9,22 5,22L19,22C20.1,22 21,21.1 21,20L21,5C21,3.9 20.1,3 19,3L14.8203,3C14.4003,1.84 13.3,1 12,1zM12,3A0.75,0.75 0,0 1,12.75 3.75A0.75,0.75 0,0 1,12 4.5A0.75,0.75 0,0 1,11.25 3.75A0.75,0.75 0,0 1,12 3zM5,5L7,5L7,7L17,7L17,5L19,5L19,20L5,20L5,5zM7,8.5L7,10.5L17,10.5L17,8.5L7,8.5zM7,12.5L7,14.5L17,14.5L17,12.5L7,12.5zM7,16.5L7,18.5L14,18.5L14,16.5L7,16.5z"],
    ["密码", "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"],
    ["更多", "M6,10c-1.1,0 -2,0.9 -2,2s0.9,2 2,2 2,-0.9 2,-2 -0.9,-2 -2,-2zM18,10c-1.1,0 -2,0.9 -2,2s0.9,2 2,2 2,-0.9 2,-2 -0.9,-2 -2,-2zM12,10c-1.1,0 -2,0.9 -2,2s0.9,2 2,2 2,-0.9 2,-2 -0.9,-2 -2,-2z"]
  ];
  var GLYPH = {
    backspace: "M22 3H7c-.69 0-1.23.35-1.59.88L0 12l5.41 8.11c.36.53.9.89 1.59.89h15c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-3 12.59L17.59 17 14 13.41 10.41 17 9 15.59 12.59 12 9 8.41 10.41 7 14 10.59 17.59 7 19 8.41 15.41 12 19 15.59z",
    enter: "M19 8v5c0 .55-.45 1-1 1H6.83l2.54-2.54L8 10.46 3.46 15 8 19.54l1.37-1.37L6.83 15.7H19c1.66 0 3-1.34 3-3V8h-3z",
    emoji: "M11.99,2C6.47,2 2,6.48 2,12s4.47,10 9.99,10C17.52,22 22,17.52 22,12S17.52,2 11.99,2zM12,20c-4.42,0 -8,-3.58 -8,-8s3.58,-8 8,-8 8,3.58 8,8 -3.58,8 -8,8zM15.5,11c0.83,0 1.5,-0.67 1.5,-1.5S16.33,8 15.5,8 14,8.67 14,9.5s0.67,1.5 1.5,1.5zM8.5,11c0.83,0 1.5,-0.67 1.5,-1.5S9.33,8 8.5,8 7,8.67 7,9.5 7.67,11 8.5,11zM12,17.5c2.33,0 4.31,-1.46 5.11,-3.5L6.89,14c0.8,2.04 2.78,3.5 5.11,3.5z",
    globe: "M11.99,2C6.47,2 2,6.48 2,12s4.47,10 9.99,10C17.52,22 22,17.52 22,12S17.52,2 11.99,2zM18.92,8h-2.95c-0.32,-1.25 -0.78,-2.45 -1.38,-3.56 1.84,0.63 3.37,1.91 4.33,3.56zM12,4.04c0.83,1.2 1.48,2.53 1.91,3.96h-3.82c0.43,-1.43 1.08,-2.76 1.91,-3.96zM4.26,14C4.1,13.36 4,12.69 4,12s0.1,-1.36 0.26,-2h3.38c-0.08,0.66 -0.14,1.32 -0.14,2 0,0.68 0.06,1.34 0.14,2L4.26,14zM5.08,16h2.95c0.32,1.25 0.78,2.45 1.38,3.56 -1.84,-0.63 -3.37,-1.9 -4.33,-3.56zM8.03,8L5.08,8c0.96,-1.66 2.49,-2.93 4.33,-3.56C8.81,5.55 8.35,6.75 8.03,8zM12,19.96c-0.83,-1.2 -1.48,-2.53 -1.91,-3.96h3.82c-0.43,1.43 -1.08,2.76 -1.91,3.96zM14.34,14L9.66,14c-0.09,-0.66 -0.16,-1.32 -0.16,-2 0,-0.68 0.07,-1.35 0.16,-2h4.68c0.09,0.65 0.16,1.32 0.16,2 0,0.68 -0.07,1.34 -0.16,2zM14.59,19.56c0.6,-1.11 1.06,-2.31 1.38,-3.56h2.95c-0.96,1.65 -2.49,2.93 -4.33,3.56zM16.36,14c0.08,-0.66 0.14,-1.32 0.14,-2 0,-0.68 -0.06,-1.34 -0.14,-2h3.38c0.16,0.64 0.26,1.31 0.26,2s-0.1,1.36 -0.26,2h-3.38z"
  };
  function svgIcon(d, size, color) {
    var paths = (typeof d === "string" ? [d] : d).map(function (p) { return '<path d="' + p + '"/>'; }).join("");
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="currentColor" style="color:' + color + '">' + paths + "</svg>";
  }

  var TONES = { a: "āáǎà", e: "ēéěè", i: "īíǐì", o: "ōóǒò", u: "ūúǔù", v: "ǖǘǚǜ" };

  var ROWS = [
    "qwertyuiop".split("").map(function (c, i) { return { label: c, sub: String((i + 1) % 10), type: "letter" }; }),
    "asdfghjkl".split("").map(function (c, i) { return { label: c, sub: "@*+-=/#()"[i], type: "letter" }; }),
    [{ label: "'", type: "function", flex: 1, action: "punct", value: "'" }]
      .concat("zxcvbnm".split("").map(function (c, i) { return { label: c, sub: "':\"?!~."[i], type: "letter" }; }))
      .concat([{ glyph: "backspace", type: "function", flex: 1.5, action: "backspace" }]),
    [
      { label: "?123", type: "function", flex: 1.5, action: "symbols" },
      { glyph: "emoji", label: ",", type: "function", flex: 1, action: "punct", value: "，" },
      { glyph: "globe", type: "function", flex: 1, action: "lang" },
      { label: "中州韵", type: "space", flex: 4, action: "space" },
      { label: ".", type: "function", flex: 1, action: "punct", value: "。" },
      { glyph: "enter", type: "accent", flex: 1.5, action: "enter" }
    ]
  ];
  var SYMBOL_ROWS = [
    "1234567890".split("").map(function (c) { return { label: c, type: "letter", action: "punct", value: c }; }),
    "@#¥%&*+-=()".split("").map(function (c) { return { label: c, type: "letter", action: "punct", value: c }; }),
    [{ label: "ABC", type: "function", flex: 1, action: "symbols" }]
      .concat("，。？！、：；“”".split("").map(function (c) { return { label: c, type: "letter", action: "punct", value: c }; }))
      .concat([{ glyph: "backspace", type: "function", flex: 1.5, action: "backspace" }]),
    ROWS[3]
  ];


  // ---------- 按压/长按动画（.meng advanced 特效名驱动，两层分离） ----------
  // 按压层：按下瞬间触发，13 种形态（见 makePressFxLayer），500–700ms 播完
  // 不被松手截断，连点可叠加（每键最多 3 层）。
  // 长按层：160ms holding（光池呼吸 + 扩散环 + 家族路径描绘 + 确定性粒子，
  // 与空间设计页同一套，保持不变）→ 420ms 下标弹窗弹性弹出。
  // 确定性粒子布局（与设计页同思路：写死位置/延迟/大小/漂移，非随机）
  var FX_PARTICLES = [
    [18,72,0,7,-6],[34,84,120,5,4],[50,78,60,8,-3],[66,86,180,5,6],
    [82,70,90,6,-5],[26,58,240,4,3],[74,56,300,4,-4]
  ];
  var FX_GLYPH = { star:"✦", heart:"♥", bubble:"○", petal:"❀", ember:"•" };
  // ---------- 按压特效层（与长按层分离） ----------
  // 13 种形态，按现有 pressEffect 名显式映射（与 .meng advanced 同名，不改名、
  // 不新增特效名；jade 两套同名共用 swirl）。未映射名字才兜底 starburst。
  // 每种形态环数/轨迹/方向/缩放曲线各异，不是只换粒子 glyph：
  // ripple 椭圆水环+水滴弧落 / bubble 气泡上浮摇摆 / starburst 射线+星芒 /
  // petal 花瓣外飘下落旋转 / ember 火星上窜 / ink 墨晕+笔触描绘 /
  // frost 六向冰晶生长 / heart 爱心弹跳上浮 / note 音符蹦跳 /
  // bolt 闪电折线闪烁 / swirl 光尘绕转汇聚 / slash 斜斩光痕 /
  // coin 光币向中心汇聚再弹开。500–700ms 播完，连点叠加（每键最多 3 层）。
  // 各形态总时长（ms，含最大延迟）。纯时长常量，随形态走，不是特效配置。
  // 按压形态时长只认主题包：advanced.effects.<家族>.pressTtl[形态名]。
  // app / 网页都不内置「形态→时长」表，新形态、新主题改包即可生效；
  // 包里没写就统一用同一个兜底常量。
  var PRESS_TTL_FALLBACK = 900;
  function pressTtlOf(shape, def) {
    var m = def && def.pressTtl;
    var v = m && m[shape];
    return (typeof v === "number" && v > 0) ? v : PRESS_TTL_FALLBACK;
  }
  var pressReducedMotion = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)");
  // 多形态主题当前选用的那一套（null = 用 pressShape 里第一个）。
  // 站点 / app 都可通过设置改它；每次按下重新读，不用重建键盘。
  var pressFxShapePick = null;

  // 按压层取色：mid=候选标号/强调键面，hi=按压高亮；hi 多为低 alpha 或
  // 黑/白灰（无色相）时用 mid 提亮版，保证两色都看得见。长按层取色不变。
  function pressFxColors(colors, def) {
    var midRgb = (def && parseArgb(def.mid)) ||
      parseArgb(colors.candidateLabelColor) ||
      parseArgb(colors.accentKeyBackgroundColor) || [138, 95, 232];
    var hiRgb = def ? null : parseArgb(colors.keyPressHighlightColor);
    if (hiRgb) {
      var mx = Math.max.apply(null, hiRgb), mn = Math.min.apply(null, hiRgb);
      if (mx === 0 || (mx - mn) / mx < 0.18) hiRgb = null; // 黑/灰/白：无色相
    }
    if (!hiRgb) hiRgb = midRgb.map(function (v) { return Math.round(v + (255 - v) * 0.55); });
    return { mid: rgba(midRgb, 0.95), hi: rgba(hiRgb, 0.95) };
  }
  // 粒子/构件小助手：以层中心为原点，vars 写成 CSS 变量供 keyframes 用
  function pfxAdd(layer, cls, w, h, vars, delay, style) {
    var n = el("i", "pfx-el " + cls);
    n.style.width = w + "px"; n.style.height = h + "px";
    n.style.marginLeft = (-w / 2) + "px"; n.style.marginTop = (-h / 2) + "px";
    if (vars) Object.keys(vars).forEach(function (k) { n.style.setProperty(k, vars[k]); });
    if (delay) n.style.animationDelay = delay + "ms";
    if (style) Object.keys(style).forEach(function (k) { n.style[k] = style[k]; });
    layer.appendChild(n);
    return n;
  }
  function pfxGlyph(layer, cls, glyph, size, vars, delay, color) {
    var n = pfxAdd(layer, cls, size, size, vars, delay,
      { fontSize: size + "px", color: color });
    n.textContent = glyph;
    return n;
  }
  function pfxSvg(layer, cls, inner, stretch) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("class", "pfx-svg " + cls);
    // stretch：墨晕/电光按特效层宽高拉满（app 端 drawPolyline/at 也是按 w/h 拉伸的）
    if (stretch) svg.setAttribute("preserveAspectRatio", "none");
    svg.innerHTML = inner;
    layer.appendChild(svg);
    return svg;
  }
  // 确定性方向表（角度°/距离），不用随机，连点靠整层微旋区分
  var PFX_DIRS = [[-90,30],[-45,34],[0,30],[45,32],[90,28],[135,32],[180,30],[-135,34],[20,38]];
  function pfxXY(dir, scale) {
    var a = dir[0] * Math.PI / 180, r = dir[1] * (scale || 1);
    return [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)];
  }
  // 随机辅助：每次触发都重新摇 —— 数量/大小/位置/延迟有自然差异
  function pfxRnd(a, b) { return a + Math.random() * (b - a); }
  function pfxRint(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }

  var boltSeq = 0;
  var NEW_PRESS_SHAPES = {
    collapse: 1, rewind: 1, shatter: 1, dragonbreath: 1, fullbloom: 1,
    stormcloud: 1, wavecrash: 1, gostone: 1, spotlight: 1, sunset: 1
  };
  var RADIAL8 = [0, 45, 90, 135, 180, 225, 270, 315];
  var BURST_PTS = [[-19,-15],[17,-18],[22,3],[12,17],[-14,16],[-23,-2]];
  var pfxUidSeq = 0; // SVG 渐变 id 按层唯一，连点叠层不串色
  function lighten(hex, f) { // 向白色提亮
    var h = hex.replace("#", "");
    var c = [0, 2, 4].map(function (i) {
      var v = parseInt(h.slice(i, i + 2), 16);
      return Math.round(v + (255 - v) * f).toString(16).padStart(2, "0").toUpperCase();
    });
    return "#" + c.join("");
  }
  function darken(hex, f) { // 向深色压暗
    var h = hex.replace("#", "");
    var c = [0, 2, 4].map(function (i) {
      var v = parseInt(h.slice(i, i + 2), 16);
      return Math.round(v * (1 - f)).toString(16).padStart(2, "0").toUpperCase();
    });
    return "#" + c.join("");
  }
  function mixHex(a, b, f) { // 两色混合
    var pa = a.replace("#", ""), pb = b.replace("#", "");
    var c = [0, 2, 4].map(function (i) {
      var va = parseInt(pa.slice(i, i + 2), 16);
      var vb = parseInt(pb.slice(i, i + 2), 16);
      return Math.round(va + (vb - va) * f).toString(16).padStart(2, "0").toUpperCase();
    });
    return "#" + c.join("");
  }
  function newShapeColors(def) {
    var pal = def && def.palette;
    var primary = pal ? pal.main : (def && def.mid) || "#8A5FE8";
    var secondary = lighten(primary, 0.55);
    var accent = pal ? pal.sub : secondary;
    var deep = pal ? pal.deep : (def && def.stroke) || primary;
    var colors = pal
      ? [pal.main, pal.sub, lighten(pal.main, 0.35), lighten(pal.sub, 0.3), "#FFFFFF"]
      : (def && def.pcolors && def.pcolors.length ? def.pcolors : [primary, secondary]);
    return {
      mid: primary, hi: secondary, primary: primary, secondary: secondary,
      accent: accent, deep: deep,
      pick: function (i) { return colors[i % colors.length] || primary; }
    };
  }
  // 负 margin 居中的 SVG 构件（空间 box() 同构）
  function pfxSvgBox(layer, cls, viewBox, w, h, inner, style, delay) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "pfx-el " + cls);
    svg.style.width = w + "px"; svg.style.height = h + "px";
    svg.style.marginLeft = (-w / 2) + "px"; svg.style.marginTop = (-h / 2) + "px";
    if (delay) svg.style.animationDelay = delay + "ms";
    if (style) Object.keys(style).forEach(function (k) { svg.style[k] = style[k]; });
    svg.innerHTML = inner;
    layer.appendChild(svg);
    return svg;
  }
  /* ---- 画布动画形态：shatter 疑问满天 / wavecrash 浪花飞溅 ----
     与空间 key-fx.tsx QuestionSkyFx / FoamSplashFx 同一套 draw
     逻辑机械移植：700ms 窗口内播完，挂载即起、层移除即停；
     减少动态效果时只画一帧静止画面。内部形态名不变。 */
  function hexRgb(hex) {
    const h = hex.replace("#", "");
    return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16); });
  }
  var clamp01 = function (v) { return Math.min(1, Math.max(0, v)); };
  var lerp = function (a, b, f) { return a + (b - a) * f; };
  function seededRng(seedStart) {
    let seed = seedStart;
    return function () {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
  }
  function fxReducedMotion() {
      return !!(pressReducedMotion && pressReducedMotion.matches);
    }
  var easeOutCubic = function (f) { return 1 - (1 - clamp01(f)) ** 3; };
  var easeInCubic = function (f) { return clamp01(f) ** 3; };
  var easeInOutCubic = function (f) {
    const c = clamp01(f);
    return c < 0.5 ? 4 * c * c * c : 1 - ((-2 * c + 2) ** 3) / 2;
  };
  var easeOutBack = function (f) {
    const c = clamp01(f);
    const s = 1.9;
    return 1 + (s + 1) * (c - 1) ** 3 + s * (c - 1) ** 2;
  };
  var smoothstep = function (f) {
    const c = clamp01(f);
    return c * c * (3 - 2 * c);
  };
  function runCanvasFx(draw, staticT) {
    if (fxReducedMotion()) { draw(staticT); return; }
    var start = performance.now();
    draw(0);
    var frame = function (now) {
      var t = now - start;
      draw(t);
      if (t < 700) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  /* 疑问满天：按下瞬间一颗大问号带回弹从键心弹起（脚下三颗
     思考泡泡点），几十颗问号随即喷涌而出——远的细小半透、
     近的大而实，上升时左右摇摆、钟摆倾斜，有的还翻面转身；
     背景层另有一片小问号在天上闪烁，凑满「满天」。最后整片
     问号继续上飘、逐颗淡出，大问号收尾。取色走主题色阶，
     每颗带深色描边与投影，贴纸式立体感。 */
  function questionSkyFx(layer, col) {
    var primary = col.primary, secondary = col.secondary,
        accent = col.accent, deep = col.deep;
    var canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "pfx-canvas";
    canvas.width = 450; canvas.height = 348;
    canvas.style.width = "150px"; canvas.style.height = "116px";
    canvas.style.marginLeft = "-75px"; canvas.style.marginTop = "-58px";
    layer.appendChild(canvas);
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
  const W = 150, H = 116, SCALE = 3;
  const CX = 75, CY = 64;
  /* 每次触发重新摇种子：布局全随机（不再是固定构图） */
  const rnd = seededRng(Math.floor(Math.random() * 0x7fffffff));
  /* 问号只穿主题主/辅两色（由乃洋红紫、祥子蓝、露露卡金粉）。 */
  const palette = [primary, accent, secondary, lighten(primary, 0.3), lighten(accent, 0.3), "#FFFFFF"];
  const pickColor = () => palette[Math.floor(rnd() * palette.length)] ?? primary;
  /* 喷涌层：从键心向外上方喷出，景深决定大小/速度/透明度。 */
  const qs = Array.from({ length: 34 + Math.floor(Math.random() * 20) }, () => {
    const depth = rnd();
    const ang = -Math.PI / 2 + (rnd() - 0.5) * 2.55;
    const speed = 42 + rnd() * 88 + depth * 34;
    return {
      x0: CX + (rnd() - 0.5) * 38,
      y0: CY + 8 + (rnd() - 0.5) * 14,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed - 26,
      size: 10.5 + depth * 22 + rnd() * 7,
      delay: (rnd() ** 1.5) * 230,
      phase: rnd() * Math.PI * 2,
      rot: (rnd() - 0.5) * 0.7,
      color: pickColor(),
      depth,
      flip: rnd() < 0.38,
      glyph: rnd() < 0.2 ? "？" : "?",
      fadeLead: rnd() * 130,
    };
  }).sort((a, b) => a.depth - b.depth);
  /* 满天层：散布在上方的小问号，逐颗亮起、闪烁。 */
  const sky = Array.from({ length: 13 + Math.floor(Math.random() * 15) }, () => ({
    x0: 8 + rnd() * (W - 16),
    y0: 6 + rnd() * 52,
    vx: 0, vy: -4 - rnd() * 7,
    size: 8 + rnd() * 11,
    delay: 90 + rnd() * 260,
    phase: rnd() * Math.PI * 2,
    rot: (rnd() - 0.5) * 0.8,
    color: pickColor(),
    depth: rnd() * 0.4,
    flip: rnd() < 0.3,
    glyph: "?",
    fadeLead: rnd() * 90,
  }));
  const heroColor = primary;
  const drawGlyph = (glyph, x, y, size, rot, flipX, color, alpha) => {
    if (alpha <= 0.003 || size <= 0.5) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(flipX, 1);
    ctx.font = `900 ${size}px "Arial Rounded MT Bold", "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    /* 投影 + 深色描边 + 纵向渐变填充：贴纸立体感。 */
    ctx.globalAlpha = alpha * 0.3;
    ctx.fillStyle = deep;
    ctx.fillText(glyph, size * 0.045, size * 0.07);
    ctx.globalAlpha = alpha;
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1, size * 0.11);
    ctx.strokeStyle = darken(color, 0.42);
    ctx.strokeText(glyph, 0, 0);
    const g = ctx.createLinearGradient(0, -size * 0.55, 0, size * 0.55);
    g.addColorStop(0, lighten(color, 0.42));
    g.addColorStop(0.55, color);
    g.addColorStop(1, darken(color, 0.16));
    ctx.fillStyle = g;
    ctx.fillText(glyph, 0, 0);
    ctx.restore();
  };
  const drawQ = (q, t, skyLayer) => {
    const lt = (t - q.delay) / 1000;
    if (lt < 0) return;
    const pop = easeOutBack((t - q.delay) / 170);
    if (pop <= 0) return;
    const drift = skyLayer
      ? lt
      : (1 - Math.exp(-2.1 * lt)) / 2.1;
    const x = q.x0 + q.vx * drift +
      Math.sin(t * 0.0058 + q.phase) * (2 + q.depth * 3.4);
    const y = q.y0 + q.vy * (skyLayer ? lt : lt * (0.72 + 0.28 * Math.exp(-lt))) -
      (skyLayer ? 0 : 15 * lt * lt);
    const fadeIn = clamp01((t - q.delay) / 70);
    const fadeOut = clamp01((700 - q.fadeLead - t) / 170);
    let alpha = fadeIn * fadeOut * (skyLayer ? 0.78 : 0.58 + q.depth * 0.42);
    if (skyLayer) alpha *= 0.72 + 0.28 * Math.sin(t * 0.011 + q.phase * 2);
    const rot = q.rot + Math.sin(t * 0.0046 + q.phase) * 0.24;
    const flipX = q.flip
      ? Math.sign(Math.cos(t * 0.0042 + q.phase)) *
        Math.max(0.16, Math.abs(Math.cos(t * 0.0042 + q.phase)))
      : 1;
    drawGlyph(q.glyph, x, y, q.size * pop, rot, flipX, q.color, alpha);
  };
  const draw = (t) => {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const envelope = clamp01(t / 40);
    if (envelope <= 0) return;
    ctx.globalAlpha = envelope;
    /* 柔光底晕：主题色的疑问氛围，不抢问号。 */
    const glow = ctx.createRadialGradient(CX, CY - 8, 4, CX, CY - 8, 66);
    const [gr, gg, gb] = hexRgb(primary);
    glow.addColorStop(0, `rgba(${gr},${gg},${gb},${0.3 * clamp01(t / 160) * clamp01((700 - t) / 160)})`);
    glow.addColorStop(1, `rgba(${gr},${gg},${gb},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    for (const q of sky) drawQ(q, t, true);
    for (const q of qs) drawQ(q, t, false);
    /* 大问号：回弹弹起、钟摆摇晃，后段上飘淡出。 */
    const heroPop = easeOutBack(t / 250);
    const heroRise = smoothstep((t - 440) / 260) * 18;
    const heroAlpha = clamp01((700 - t) / 130);
    const heroSize = 56 * heroPop * (1 + 0.035 * Math.sin(t * 0.014));
    const heroY = CY - 6 - heroRise + Math.sin(t * 0.009) * 1.6;
    const heroRot = Math.sin(t * 0.0075) * 0.09 * Math.exp(-t / 420) +
      Math.sin(t * 0.005) * 0.03;
    /* 扩散光环：弹起瞬间一圈。 */
    const ringF = clamp01((t - 30) / 330);
    if (ringF > 0 && ringF < 1) {
      ctx.beginPath();
      ctx.ellipse(CX, CY - 4, 12 + ringF * 46, 9 + ringF * 36, 0, 0, Math.PI * 2);
      const [ar, ag, ab] = hexRgb(accent);
      ctx.strokeStyle = `rgba(${ar},${ag},${ab},${0.75 * (1 - ringF)})`;
      ctx.lineWidth = 2.4 - ringF * 1.4;
      ctx.stroke();
    }
    /* 思考泡泡点：大问号脚下三颗，逐颗弹出。 */
    const dotFade = clamp01((700 - t) / 180);
    [[-13, 30, 3.4], [-20, 39, 2.5], [-25, 46, 1.7]].forEach(([dx, dy, r], i) => {
      const pop = easeOutBack((t - 120 - i * 70) / 160);
      if (pop <= 0 || dotFade <= 0) return;
      ctx.beginPath();
      ctx.arc(CX + (dx ?? 0), CY + (dy ?? 0) - heroRise * 0.4, (r ?? 2) * pop, 0, Math.PI * 2);
      ctx.fillStyle = lighten(accent, 0.25);
      ctx.globalAlpha = envelope * dotFade * 0.9;
      ctx.fill();
      ctx.globalAlpha = envelope;
    });
  drawGlyph("?", CX, heroY, heroSize, heroRot, 1, heroColor, heroAlpha);
    ctx.globalAlpha = 1;
  };
    runCanvasFx(draw, 400);
  }
  /* 浪花飞溅（小一号 · 真实质感）：不要大浪，只聚焦浪花本身，
     整体占位比上一版缩小约四分之一，不抢主题键帽。质感走真实
     海沫路线，不再用卡通沫团拼接：脚下是一汪半透明海水（不规
     则水边、焦散微光），沫层由几百颗大小不一的细密气泡成片
     堆出、带孔洞与沫影；溅起的是半透明水膜舌片，边缘缀细沫；
     飞溅水滴是透明球体——透光、亮边、底部折射弧、一点高光，
     外加一层细雾。时序：0–200ms 水膜舌片溅起 + 水滴喷出；
     200–450ms 舌片塌回、水滴划弧落回、沫层向外铺开冒泡；
     330ms 一次小回溅；450–700ms 沫层摊平、气泡破裂、淡出。 */
  function foamSplashFx(layer, col) {
    var primary = col.primary, secondary = col.secondary,
        accent = col.accent, deepHex = col.deep;
    var canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "pfx-canvas";
    canvas.width = 468; canvas.height = 354;
    /* 占位小一号：116×88（上一版 156×118），不抢主题键帽。 */
    canvas.style.width = "116px"; canvas.style.height = "88px";
    canvas.style.marginLeft = "-58px"; canvas.style.marginTop = "-44px";
    layer.appendChild(canvas);
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
  const W = 156, H = 118, SCALE = 3;
  const CX = 78, CY = 84;
  /* 每次触发重新摇种子：浪花构图全随机 */
  const rnd = seededRng(Math.floor(Math.random() * 0x7fffffff));
  /* 海水色阶按各自主题配色：水体主色（大乔青蓝/DS 宝蓝/
     乌贼娘天蓝）只向海蓝校准一层、保留主题色相，沫影同理；
     辅色只点在焦散与少数水滴上（锦鲤橙/电光青/粉），
     浪花仍是真实海沫、不变成彩色泡沫。 */
  const deep = hexRgb(mixHex(deepHex, "#124E7C", 0.35));
  const mid = hexRgb(mixHex(primary, "#2E86C1", 0.38));
  const pale = hexRgb(mixHex(secondary, "#BFE6F7", 0.45));
  const foamShade = hexRgb(mixHex(primary, "#8FB8D4", 0.55));
  const accentRgb = hexRgb(accent);
  const rgbaC = (c, a) =>
    `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const gauss = () => (rnd() + rnd() + rnd()) / 3 - 0.5;

  /* 一颗细沫气泡：右下沫影 + 白沫面，大颗再加一点高光；
     ring 型只画泡膜边，混在实沫里显真实。 */
  const foamBit = (x, y, r, alpha, ring) => {
    if (r <= 0.18 || alpha <= 0.004) return;
    if (ring) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.85})`;
      ctx.lineWidth = Math.max(0.45, r * 0.32);
      ctx.stroke();
      return;
    }
    ctx.beginPath();
    ctx.arc(x + r * 0.28, y + r * 0.34, r, 0, Math.PI * 2);
    ctx.fillStyle = rgbaC(foamShade, alpha * 0.78);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.fill();
    if (r > 2.1) {
      ctx.beginPath();
      ctx.arc(x - r * 0.34, y - r * 0.38, r * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${alpha * 0.9})`;
      ctx.fill();
    }
  };

  /* 沫层：几十片沫斑成片堆叠，每片十余颗细气泡，斑与斑
     之间留孔洞；扩散前锋扫到哪片哪片冒出来。 */
  const foamLayer = [];
  const patchN = 40 + Math.floor(Math.random() * 26);
  for (let p = 0; p < patchN; p++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd());
    const px = CX + Math.cos(a) * d * 60;
    const py = CY + 4 + Math.sin(a) * d * 14.5;
    const patchR = 3.5 + rnd() * 6.5;
    const n = 7 + Math.floor(rnd() * 11);
    for (let i = 0; i < n; i++) {
      foamLayer.push({
        x: px + gauss() * patchR * 1.7,
        y: py + gauss() * patchR * 0.72,
        r: 0.5 + rnd() ** 1.8 * 2.5,
        dist: d + gauss() * 0.14,
        alpha: 0.48 + rnd() * 0.52,
        phase: rnd() * Math.PI * 2,
        ring: rnd() < 0.12,
      });
    }
  }
  foamLayer.sort((a, b) => a.y - b.y);

  /* 中央沫堆：穹形轮廓内密布细气泡，逐颗冒起、个别破裂，
     后段摊平融入沫层。 */
  const mound = Array.from({ length: 160 + Math.floor(Math.random() * 100) }, () => {
    const dx = gauss() * 58;
    const dome = Math.max(0, 1 - (dx / 32) ** 2);
    return {
      x: CX + dx,
      y: CY - 1 - rnd() ** 1.4 * 17 * dome - rnd() * 2,
      r: 0.5 + rnd() ** 1.75 * 2.6,
      delay: rnd() * 150,
      alpha: 0.52 + rnd() * 0.48,
      phase: rnd() * Math.PI * 2,
      ring: rnd() < 0.1,
      popAt: rnd() < 0.3 ? 380 + rnd() * 240 : 9999,
    };
  }).sort((a, b) => a.y - b.y);

  /* 水膜舌片：溅起的半透明水舌，中央高、两侧低，高低错落；
     每片边缘缀一串细沫，塌回时舌尖先坠。 */
  const jetN = 9 + Math.floor(Math.random() * 6);
  const jets = Array.from({ length: jetN }, (_, i) => {
    const f = i / (jetN - 1);
    const center = Math.sin(f * Math.PI);
    return {
      x: CX + (f - 0.5) * 62 + gauss() * 5,
      lean: (f - 0.5) * 30 + gauss() * 7,
      h: 14 + center * 26 + rnd() * 10,
      w: 4.6 + center * 4.2 + rnd() * 1.8,
      delay: Math.abs(f - 0.5) * 80 + rnd() * 35,
      phase: rnd() * Math.PI * 2,
      bits: Array.from({ length: 13 }, () => ({
        s: rnd() ** 0.75,
        side: gauss() * 1.7,
        r: 0.4 + rnd() ** 1.8 * 1.7,
        alpha: 0.4 + rnd() * 0.55,
      })),
    };
  }).sort((a, b) => a.h - b.h);

  /* 水滴：透明球体飞溅，主喷一波 + 330ms 回溅一波；
     细雾是更小更淡的一层，衬出溅射的空气感。 */
  const drops = [];
  const mist = [];
  const spray = (n, born0, power, into, rMax) => {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + gauss() * 2.1;
      const sp = (130 + rnd() * 230) * power;
      into.push({
        x: CX + gauss() * 34,
        y: CY - 3 + gauss() * 7,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 60 * power,
        r: 0.5 + rnd() ** 1.7 * rMax,
        born: born0 + rnd() * 90,
        tint: rnd() < 0.22,
      });
    }
  };
  const R = () => Math.random();
  spray(Math.round(56 + R() * 40), 0, 1, drops, 2.7);
  spray(Math.round(20 + R() * 20), 330, 0.52, drops, 2.1);
  spray(Math.round(100 + R() * 60), 0, 0.92, mist, 0.55);
  spray(Math.round(28 + R() * 34), 330, 0.5, mist, 0.5);

  /* 水中气泡：从沫层里升起，摇摆上浮，末尾破裂成小环。 */
  const bubbles = Array.from({ length: 15 + Math.floor(Math.random() * 15) }, () => ({
    x: CX + gauss() * 66,
    y: CY + 2 + gauss() * 10,
    r: 1.1 + rnd() * 2.9,
    born: 70 + rnd() * 300,
    phase: rnd() * Math.PI * 2,
    rise: 20 + rnd() * 38,
  }));

  /* 焦散微光：水面下几道缓移的亮弧。 */
  const caustics = Array.from({ length: 5 + Math.floor(Math.random() * 6) }, () => ({
    x: CX + gauss() * 84,
    y: CY + 3 + gauss() * 13,
    r: 5 + rnd() * 11,
    phase: rnd() * Math.PI * 2,
  }));

  const drawDrop = (d, t, envelope, misty) => {
    const lt = (t - d.born) / 1000;
    if (lt < 0) return;
    const drag = 1 - Math.exp(-1.15 * lt);
    const x = d.x + d.vx * drag / 1.15;
    const y = d.y + d.vy * lt + 0.5 * 920 * lt * lt;
    const vyNow = d.vy + 920 * lt;
    if (y > CY + 8 && vyNow > 0) return;
    if (x < -6 || x > W + 6 || y < -8) return;
    const fade = envelope * clamp01((CY + 9 - y) / 15 + 0.4);
    if (misty) {
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = d.tint
        ? rgbaC(accentRgb, fade * 0.5)
        : `rgba(235,248,255,${fade * 0.68})`;
      ctx.fill();
      return;
    }
    /* 透明水滴：沿速度方向微拉长，透光体 + 亮边 +
       底部折射亮弧 + 左上高光点。 */
    const ang = Math.atan2(vyNow, d.vx);
    const stretch = 1 + Math.min(0.55, Math.hypot(d.vx, vyNow) / 900);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(stretch, 1 / Math.sqrt(stretch));
    ctx.beginPath();
    ctx.arc(0, 0, d.r, 0, Math.PI * 2);
    ctx.fillStyle = d.tint
      ? rgbaC(accentRgb, fade * 0.42)
      : rgbaC(pale, fade * 0.48);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${fade * 0.75})`;
    ctx.lineWidth = Math.max(0.4, d.r * 0.22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, d.r * 0.78, Math.PI * 0.15, Math.PI * 0.85);
    ctx.strokeStyle = d.tint
      ? rgbaC(accentRgb, fade * 0.8)
      : rgbaC(mid, fade * 0.55);
    ctx.lineWidth = Math.max(0.4, d.r * 0.26);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-d.r * 0.36, -d.r * 0.4, Math.max(0.32, d.r * 0.24), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${fade * 0.95})`;
    ctx.fill();
    ctx.restore();
  };

  const draw = (t) => {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const envelope = clamp01(t / 35) * clamp01((700 - t) / 110);
    if (envelope <= 0) return;
    const settle = smoothstep((t - 430) / 270);
    const front = easeOutCubic((t - 30) / 440);

    /* 一汪海水：不规则水边向外漫开，纵向由深到浅的
       半透明渐变，边缘一道沫线。 */
    const rx = 16 + front * 54;
    const ry = rx * 0.255;
    const poolPath = () => {
      ctx.beginPath();
      for (let i = 0; i <= 44; i++) {
        const a = (i / 44) * Math.PI * 2;
        const wob = 1 + 0.045 * Math.sin(a * 3 + t * 0.004)
          + 0.03 * Math.sin(a * 5 - t * 0.0031 + 1.7);
        const x = CX + Math.cos(a) * rx * wob;
        const y = CY + 4.5 + Math.sin(a) * ry * wob;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    const poolGrad = ctx.createLinearGradient(0, CY - ry, 0, CY + ry + 6);
    poolGrad.addColorStop(0, rgbaC(pale, 0.52 * envelope));
    poolGrad.addColorStop(0.45, rgbaC(mid, 0.6 * envelope));
    poolGrad.addColorStop(1, rgbaC(deep, 0.7 * envelope));
    /* 水边羽化：同形三层由外向内渐浓，不留硬椭圆边。 */
    for (const [sc, al] of [[1, 0.32], [0.93, 0.55], [0.84, 0.8]]) {
      ctx.save();
      ctx.translate(CX, CY + 4.5);
      ctx.scale(sc, sc);
      ctx.translate(-CX, -(CY + 4.5));
      ctx.globalAlpha = al;
      poolPath();
      ctx.fillStyle = poolGrad;
      ctx.fill();
      ctx.restore();
    }
    poolPath();
    ctx.strokeStyle = `rgba(255,255,255,${0.3 * envelope * front})`;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    /* 焦散微光在水面下缓移。 */
    ctx.save();
    poolPath();
    ctx.clip();
    for (const c of caustics) {
      const a = 0.17 * envelope * front
        * (0.6 + 0.4 * Math.sin(t * 0.006 + c.phase));
      if (a <= 0.004) continue;
      ctx.beginPath();
      ctx.ellipse(
        c.x + Math.sin(t * 0.0022 + c.phase) * 3.5, c.y,
        c.r, c.r * 0.32, 0, Math.PI * 1.08, Math.PI * 1.92,
      );
      ctx.strokeStyle = rgbaC(accentRgb, a * 1.6);
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.restore();

    /* 沫层铺开：前锋扫过处细气泡成片冒出，微微呼吸。 */
    for (const b of foamLayer) {
      const appear = smoothstep((front * 1.12 - b.dist) / 0.2);
      if (appear <= 0) continue;
      const breathe = 1 + Math.sin(t * 0.007 + b.phase) * 0.08;
      foamBit(
        b.x, b.y, b.r * appear * breathe,
        envelope * b.alpha * appear * (1 - settle * 0.22), b.ring,
      );
    }

    /* 水膜舌片溅起塌回：半透明水舌 + 边缘细沫。 */
    for (const j of jets) {
      const grow = easeOutCubic((t - j.delay) / 165);
      const fall = smoothstep((t - 235 - j.delay * 0.6) / 235);
      const lift = grow * (1 - fall * 0.92);
      if (lift <= 0.02) continue;
      const tipX = j.x + j.lean * grow + fall * j.lean * 0.35
        + Math.sin(t * 0.01 + j.phase) * 1.1 * lift;
      const tipY = CY - 3 - j.h * lift;
      const baseY = CY + 1;
      const wBase = j.w * (0.55 + grow * 0.45) * (1 - fall * 0.35);
      const wTip = Math.max(0.7, wBase * 0.34);
      const midX = (j.x + tipX) / 2 + j.lean * 0.12;
      const midY = (baseY + tipY) / 2;
      const grad = ctx.createLinearGradient(0, baseY, 0, tipY);
      grad.addColorStop(0, rgbaC(mid, 0.58 * envelope * lift));
      grad.addColorStop(0.7, rgbaC(pale, 0.5 * envelope * lift));
      grad.addColorStop(1, `rgba(255,255,255,${0.58 * envelope * lift})`);
      ctx.beginPath();
      ctx.moveTo(j.x - wBase, baseY);
      ctx.quadraticCurveTo(midX - wBase * 0.72, midY, tipX - wTip, tipY + wTip * 0.6);
      ctx.quadraticCurveTo(tipX, tipY - wTip * 1.15, tipX + wTip, tipY + wTip * 0.6);
      ctx.quadraticCurveTo(midX + wBase * 0.72, midY, j.x + wBase, baseY);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      /* 受光侧一道亮边，水膜的厚度感。 */
      ctx.beginPath();
      ctx.moveTo(j.x - wBase * 0.82, baseY - 1);
      ctx.quadraticCurveTo(midX - wBase * 0.6, midY, tipX - wTip * 0.8, tipY + wTip * 0.5);
      ctx.strokeStyle = `rgba(255,255,255,${0.72 * envelope * lift})`;
      ctx.lineWidth = 0.85;
      ctx.stroke();
      for (const b of j.bits) {
        const s = b.s * lift;
        if (s <= 0.03) continue;
        const bx = lerp(lerp(j.x, midX, s), lerp(midX, tipX, s), s)
          + b.side * wBase * (1 - s * 0.55);
        const by = lerp(lerp(baseY, midY, s), lerp(midY, tipY, s), s);
        foamBit(bx, by, b.r, envelope * b.alpha * lift, false);
      }
    }

    /* 中央沫堆：细气泡逐颗冒起，个别破裂成环，后段摊平。 */
    for (const b of mound) {
      const pop = easeOutBack((t - b.delay) / 175);
      if (pop <= 0) continue;
      const bob = Math.sin(t * 0.01 + b.phase) * 0.9 * (1 - settle);
      const y = b.y + bob + settle * 5.5;
      if (t > b.popAt) {
        const ringF = (t - b.popAt) / 105;
        if (ringF >= 1) continue;
        ctx.beginPath();
        ctx.arc(b.x, y, b.r * (1 + ringF * 0.85), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - ringF) * envelope})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();
        continue;
      }
      foamBit(
        b.x + settle * (b.x - CX) * 0.16, y,
        b.r * pop * (1 + settle * 0.15),
        envelope * b.alpha * (1 - settle * 0.18), b.ring,
      );
    }

    /* 细雾在下、水滴在上，划弧落回沫面。 */
    for (const d of mist) drawDrop(d, t, envelope, true);
    for (const d of drops) drawDrop(d, t, envelope, false);

    /* 气泡升起破裂：薄泡膜 + 弧形高光。 */
    for (const b of bubbles) {
      const age = t - b.born;
      if (age < 0) continue;
      const life = 320;
      const x = b.x + Math.sin(t * 0.0085 + b.phase) * 2.2;
      const y = b.y - easeOutCubic(age / life) * b.rise;
      if (age > life) {
        const ringF = (age - life) / 100;
        if (ringF >= 1) continue;
        ctx.beginPath();
        ctx.arc(x, y, b.r * (1 + ringF * 0.8), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.65 * (1 - ringF) * envelope})`;
        ctx.lineWidth = 0.85;
        ctx.stroke();
        continue;
      }
      const pop = easeOutBack(age / 115);
      const r = b.r * pop * (1 + Math.sin(t * 0.012 + b.phase) * 0.05);
      if (r <= 0.25) continue;
      const a = envelope * clamp01(age / 55);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = rgbaC(pale, a * 0.22);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.85})`;
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.72, Math.PI * 1.05, Math.PI * 1.52);
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.95})`;
      ctx.lineWidth = Math.max(0.65, r * 0.22);
      ctx.lineCap = "round";
      ctx.stroke();
    }
  };
    runCanvasFx(draw, 300);
  }

  // 花开全屏的固定花形表：瓣数 / 半径 / 瓣长宽 / 角度偏移全是定数，
  // 每次随机只在表里挑一形 + 换花瓣配色（不破坏花的结构）。
  var BLOOM_SHAPES = [
    { // ① 五瓣：圆润单层感，内层三瓣点缀
      outN: 5, outR: 30, outW: 19, outH: 40, outRot: 0,
      inN: 3, inR: 17, inW: 12, inH: 25, inRot: 36, inDelay: 70
    },
    { // ② 六瓣：对称饱满，内层三瓣插缝
      outN: 6, outR: 30, outW: 18, outH: 38, outRot: 0,
      inN: 3, inR: 18, inW: 12, inH: 24, inRot: 30, inDelay: 70
    },
    { // ③ 八瓣：满开，内层五瓣
      outN: 8, outR: 29, outW: 15, outH: 35, outRot: 22.5,
      inN: 5, inR: 17, inW: 11, inH: 22, inRot: 22.5, inDelay: 75
    },
    { // ④ 十二瓣细：重瓣山茶感，内层七瓣
      outN: 10, outR: 28, outW: 12, outH: 31, outRot: 18,
      inN: 6, inR: 16, inW: 9, inH: 20, inRot: 18, inDelay: 80
    }
  ];
  var PRESS_FX_BUILD = {
    ripple: function (layer, col) {
      // 水环重数 2~3，水滴 4~7 颗，位置/大小/延迟均抖动
      var rings = pfxRint(2, 3);
      for (var r = 0; r < rings; r++) {
        pfxAdd(layer, "pfx-ripple-ring", 36, 36, null, Math.round(r * pfxRnd(56, 82)),
          { borderColor: r % 2 ? col.hi : col.mid });
      }
      var drops = pfxRint(4, 7);
      for (var i = 0; i < drops; i++) {
        var dir = PFX_DIRS[pfxRint(0, 7)];
        var xy = pfxXY([dir[0] - 18 + pfxRnd(-10, 10), dir[1] * pfxRnd(.8, 1.15)], 0.85);
        var ds = Math.round(pfxRnd(4, 8));
        pfxAdd(layer, "pfx-drop", ds, ds,
          { "--dx": xy[0] + "px", "--dy": Math.min(xy[1], 8) + "px" },
          Math.round(pfxRnd(30, 170)), { background: i % 2 ? col.mid : col.hi });
      }
    },
    bubble: function (layer, col) {
      // 气泡 5~8 个，位置/大小/摆幅/延迟随机
      var n = pfxRint(5, 8);
      for (var i = 0; i < n; i++) {
        var sz = Math.round(pfxRnd(6, 15));
        pfxAdd(layer, "pfx-bubble", sz, sz,
          { "--x": Math.round(pfxRnd(-28, 28)) + "px",
            "--sway": (Math.round(pfxRnd(3, 7)) * (i % 2 ? -1 : 1)) + "px" },
          Math.round(pfxRnd(0, 140)), { borderColor: i % 2 ? col.hi : col.mid });
      }
    },
    starburst: function (layer, col) {
      // 八向射线角度/长度抖动 + 中心星 + 3~5 颗随机星芒
      for (var i = 0; i < 8; i++) {
        pfxAdd(layer, "pfx-ray", Math.round(pfxRnd(24, 36)), 3,
          { "--a": (i * 45 + pfxRnd(-7, 7)).toFixed(1) + "deg" }, 0,
          { background: "linear-gradient(90deg," + col.hi + "," + col.mid + " 55%,transparent)" });
      }
      pfxGlyph(layer, "pfx-star-core", "✦", 24, null, 0, col.hi);
      var sn = pfxRint(3, 5);
      for (var k = 0; k < sn; k++) {
        var xy = pfxXY([pfxRnd(0, 360), pfxRnd(26, 44)]);
        pfxGlyph(layer, "pfx-star-mini", "✦", Math.round(pfxRnd(8, 14)),
          { "--dx": xy[0] + "px", "--dy": xy[1] + "px" },
          Math.round(pfxRnd(50, 160)), k % 2 ? col.mid : col.hi);
      }
    },
    petal: function (layer, col) {
      // 樱花 🌸：片数、角度、半径、大小、下落距、翻转矩、延迟全随机
      var n = pfxRint(6, 9);
      for (var i = 0; i < n; i++) {
        var a = (i * 360 / n + pfxRnd(-14, 14)) * Math.PI / 180;
        var r = pfxRnd(26, 44);
        var dx = Math.round(Math.cos(a) * r);
        var dy = Math.round(Math.sin(a) * r * pfxRnd(.62, .92));
        var drop = Math.round(pfxRnd(26, 60));
        var rot = (Math.random() < .5 ? -1 : 1) * Math.round(pfxRnd(120, 330));
        var size = Math.round(pfxRnd(10, 19));
        pfxGlyph(layer, "pfx-petal", "🌸", size,
          { "--dx": dx + "px", "--dy": dy + "px",
            "--drop": drop + "px", "--rot": rot + "deg" },
          Math.round(i * 24 + pfxRnd(0, 14)), null);
      }
    },
    flame: function (layer, col) {
      // 火焰：纯燃烧本体（热红固定色）——余烬床 + 软边火舌（由大到小、舔动、逐渐熄灭）
      var HOT = { hi: "#FF9B3D", mid: "#E0281C" };
      var hot = { "--fx-hi": HOT.hi, "--fx-mid": HOT.mid };
      pfxAdd(layer, "pfx-ember-bed", 66, 42, hot, 0, null);
      var tn = pfxRint(5, 7);
      for (var t = 0; t < tn; t++) {
        var k = tn > 1 ? t / (tn - 1) : 0;               // 0 最大 → 1 最小
        var w = Math.round(30 - k * 18 + pfxRnd(-3, 3));
        var h = Math.round(46 - k * 23 + pfxRnd(-3, 4));
        pfxAdd(layer, "pfx-burn", w, h,
          { "--x": Math.round(pfxRnd(-16, 16)) + "px",
            "--sway": (Math.round(pfxRnd(3, 6)) * (t % 2 ? -1 : 1)) + "px",
            "--rise": Math.round(-22 - (1 - k) * 22 + pfxRnd(-3, 3)) + "px",
            "--fx-hi": HOT.hi, "--fx-mid": HOT.mid },
          Math.round(k * 260 + pfxRnd(0, 30)), null);
      }
    },
    ember: function (layer, col) {
      // 火花：机甲焐花（热红固定色）——下沿熔光 + 焊花火星 + 径向拉丝 + 上飘细火星
      var HOT = { hi: "#FF9B3D", mid: "#E0281C" };
      var hot = { "--fx-hi": HOT.hi, "--fx-mid": HOT.mid };
      pfxAdd(layer, "pfx-ember-flash", 58, 54, hot, 0, null);
      var en = pfxRint(6, 8);
      for (var e = 0; e < en; e++) {
        var es = Math.round(pfxRnd(3, 5));
        pfxAdd(layer, "pfx-ember-dot", es, es,
          { "--x": Math.round(pfxRnd(-24, 24)) + "px",
            "--dx": Math.round(pfxRnd(-9, 9)) + "px",
            "--rise": Math.round(pfxRnd(-34, -18)) + "px",
            "--fx-hi": HOT.hi, "--fx-mid": HOT.mid },
          Math.round(pfxRnd(0, 300)),
          { background: e % 2 ? HOT.mid : HOT.hi });
      }
      for (var r = 0; r < 3; r++) {
        var ang = Math.round(pfxRnd(-64, 64));
        pfxAdd(layer, "pfx-ember-streak", 3, Math.round(pfxRnd(18, 26)),
          { "--x": Math.round(pfxRnd(-16, 16)) + "px",
            "--dx": Math.round(pfxRnd(-8, 8)) + "px",
            "--rise": Math.round(pfxRnd(-46, -30)) + "px",
            "--a": ang + "deg",
            "--fx-hi": HOT.hi, "--fx-mid": HOT.mid },
          Math.round(60 + r * pfxRnd(40, 90)), null);
      }
      var sn = pfxRint(3, 5);
      for (var s2 = 0; s2 < sn; s2++) {
        pfxAdd(layer, "pfx-ember-spark", 3, 3,
          { "--x": Math.round(pfxRnd(-20, 22)) + "px",
            "--rise": Math.round(pfxRnd(-56, -36)) + "px",
            "--sway": (Math.round(pfxRnd(4, 7)) * (s2 % 2 ? 1 : -1)) + "px",
            "--fx-hi": HOT.hi, "--fx-mid": HOT.mid },
          Math.round(pfxRnd(140, 300)), { background: s2 % 2 ? HOT.mid : HOT.hi });
      }
    },
    ink: function (layer, col) {
      // 墨晕：墨团 4~6 团随机位置/大小/圆角/旋转 + 墨幕 + 墨点 3~6 颗
      pfxAdd(layer, "pfx-ink-veil", 96, 90, null, 0, null);
      var radii = ["58% 42% 55% 45%/48% 56% 44% 52%", "45% 55% 48% 52%/56% 44% 58% 42%",
                   "52% 48% 42% 58%/44% 52% 48% 56%", "48% 52% 56% 44%/52% 48% 44% 56%",
                   "50% 50% 46% 54%/52% 48% 44% 56%"];
      var bn = pfxRint(4, 6);
      for (var b = 0; b < bn; b++) {
        var sz = Math.round((40 - b * 6) + pfxRnd(-3, 4));
        var n = pfxAdd(layer, "pfx-ink-blob", sz, sz,
          { "--x": Math.round(pfxRnd(-13, 13)) + "px",
            "--y": Math.round(pfxRnd(-13, 13)) + "px",
            "--rot": Math.round(pfxRnd(-24, 24)) + "deg" },
          Math.round(b * 42 + pfxRnd(0, 24)), null);
        n.style.borderRadius = radii[pfxRint(0, radii.length - 1)];
      }
      var dn = pfxRint(3, 6);
      for (var i = 0; i < dn; i++) {
        var dir = PFX_DIRS[pfxRint(1, 7)];
        var xy = pfxXY(dir, pfxRnd(.9, 1.3));
        var dsz = Math.round(pfxRnd(3, 6));
        pfxAdd(layer, "pfx-ink-dot", dsz, dsz,
          { "--dx": xy[0] + "px", "--dy": xy[1] + "px" },
          Math.round(pfxRnd(80, 200)), { background: i % 2 ? col.hi : col.mid });
      }
    },
    frost: function (layer, col) {
      // 冰晶 5~7 支，角度均分后抖动，宽高随机；冰粒 4~7 颗
      var n = pfxRint(5, 7);
      for (var i = 0; i < n; i++) {
        pfxAdd(layer, "pfx-crystal", Math.round(pfxRnd(5, 8)), Math.round(pfxRnd(26, 38)),
          { "--a": (i * (360 / n) + pfxRnd(-8, 8)).toFixed(1) + "deg" },
          Math.round(i * pfxRnd(14, 22)),
          { background: "linear-gradient(180deg," + col.hi + "," + col.mid + ")" });
      }
      pfxGlyph(layer, "pfx-snow-core", "❄", Math.round(pfxRnd(17, 23)), null, 0, col.hi);
      var dn = pfxRint(4, 7);
      for (var j = 0; j < dn; j++) {
        var xy = pfxXY([pfxRnd(0, 360), pfxRnd(26, 42)]);
        var ds = Math.round(pfxRnd(3, 6));
        pfxAdd(layer, "pfx-ice-dot", ds, ds,
          { "--dx": xy[0] + "px", "--dy": xy[1] + "px" },
          Math.round(pfxRnd(70, 190)), { background: col.hi });
      }
    },
    heart: function (layer, col) {
      // 大心大小随机，小心 4~7 颗随机位置/大小/摆幅
      pfxGlyph(layer, "pfx-heart-core", "♥", Math.round(pfxRnd(22, 30)), null, 0, col.mid);
      var n = pfxRint(4, 7);
      for (var i = 0; i < n; i++) {
        pfxGlyph(layer, "pfx-heart-mini", "♥", Math.round(pfxRnd(8, 16)),
          { "--x": Math.round(pfxRnd(-26, 26)) + "px",
            "--sway": (Math.round(pfxRnd(3, 7)) * (i % 2 ? -1 : 1)) + "px" },
          Math.round(pfxRnd(30, 160)), i % 2 ? col.hi : col.mid);
      }
    },
    note: function (layer, col) {
      // 音符 4~7 个，符号随机 ♪ / ♫，大小位置随机
      var n = pfxRint(4, 7);
      for (var i = 0; i < n; i++) {
        pfxGlyph(layer, "pfx-note", Math.random() < .5 ? "♪" : "♫", Math.round(pfxRnd(12, 21)),
          { "--x": Math.round(pfxRnd(-26, 26)) + "px",
            "--sway": (Math.round(pfxRnd(3, 7)) * (i % 2 ? -1 : 1)) + "px" },
          Math.round(pfxRnd(0, 150)), i % 2 ? col.hi : col.mid);
      }
    },
    bolt: function (layer, col) {
      // 电光：一律自上向下劈的锯齿弯雷（从键顶劈到底部），分「轮」落：
      // 每轮两三道一起劈，中间留空 → 一轮接一轮地砸下来。
      // 轮次骨架固定，每道的拐折幅/半宽带 ±10% 抖动，电火花位置随机。
      var ROUNDS = [0, 300, 600, 890];
      ROUNDS.forEach(function (t, i) {
        pfxAdd(layer, "pfx-bolt-flash", 44 - i * 5, 44 - i * 5, null, t, null);
      });
      var uid = "bg" + (++boltSeq);
      // 把中心线 + 每点半宽 变成闭合填充多边形
      function ribbon(pts, hw) {
        var L = [], R = [], i;
        for (i = 0; i < pts.length; i++) {
          var pa = pts[Math.max(0, i - 1)], pb = pts[Math.min(pts.length - 1, i + 1)];
          var dx = pb[0] - pa[0], dy = pb[1] - pa[1];
          var m = Math.sqrt(dx * dx + dy * dy) || 1;
          var nx = -dy / m, ny = dx / m, w = hw[i];
          L.push([pts[i][0] + nx * w, pts[i][1] + ny * w]);
          R.push([pts[i][0] - nx * w, pts[i][1] - ny * w]);
        }
        var d = "M" + L[0][0].toFixed(1) + "," + L[0][1].toFixed(1);
        for (i = 1; i < L.length; i++) d += " L" + L[i][0].toFixed(1) + "," + L[i][1].toFixed(1);
        for (i = R.length - 1; i >= 0; i--) d += " L" + R[i][0].toFixed(1) + "," + R[i][1].toFixed(1);
        return d + " Z";
      }
      // 锯龄中线：从(x,y)向下劈 len。variant 选形态，每种雷形状都不一样：
      //  0 = S 蛇形  1 = 大锯齿  2 = 直劈 + 尾钩  3 = 双折鼓包
      function jagPts(x, y, len, amp, seed, variant) {
        var pts = [[x, y]], n = 6, i, t, lat;
        var v = (variant === undefined ? 0 : variant) % 4;
        if (v === 0) {                       // S 蛇形：正弦左右摆
          n = 7;
          for (i = 1; i < n; i++) {
            t = i / n;
            lat = amp * Math.sin(seed * 1.1 + i * 1.9) * Math.sin(t * Math.PI);
            pts.push([x + lat, y + len * t]);
          }
          pts.push([x + amp * 0.18, y + len]);
        } else if (v === 1) {                // 大锯齿：节点少、幅大、硬折
          n = 5;
          for (i = 1; i < n; i++) {
            t = i / n;
            lat = amp * (i % 2 ? 1.15 : -1.0) * (0.6 + 0.4 * Math.sin(seed + i));
            pts.push([x + lat, y + len * t]);
          }
          pts.push([x - amp * 0.35, y + len]);
        } else if (v === 2) {                // 直劈 + 尾钩
          n = 5;
          for (i = 1; i < n - 1; i++) {
            t = i / n;
            lat = amp * 0.28 * Math.sin(seed + i * 2.4);
            pts.push([x + lat, y + len * t]);
          }
          pts.push([x + amp * 1.35, y + len * 0.94]);
          pts.push([x + amp * 1.15, y + len]);
        } else {                             // 双折鼓包
          n = 6;
          for (i = 1; i < n; i++) {
            t = i / n;
            lat = amp * (t < 0.45 ? -1.0 : 1.15) * Math.abs(Math.sin(seed * 0.9 + i * 1.6));
            pts.push([x + lat, y + len * t]);
          }
          pts.push([x + amp * 0.15, y + len]);
        }
        return pts;
      }
      // 半宽表：根部粗 → 尖端细
      function taper(w, n) {
        var a = [], i;
        for (i = 0; i < n; i++) {
          var t = i / (n - 1);
          a.push(i === n - 1 ? 0.4 : w * Math.pow(1 - t, 0.7));
        }
        return a;
      }
      // 雷霆按轮分组：[顶点x, 顶点y, 长度, 半宽, 拐折幅, 轮内偏移ms, 形态]
      var ROUND_BOLTS = [
        [[22, 2, 78, 2.5, 6.2, 0, 0], [52, 0, 84, 2.7, 6.8, 45, 1], [78, 4, 74, 2.3, 5.6, 85, 3]],
        [[32, 22, 58, 2.1, 5.0, 0, 2], [70, 20, 62, 2.2, 4.6, 42, 0]],
        [[24, 26, 60, 2.0, 4.4, 0, 3], [57, 34, 52, 1.8, 3.9, 40, 1], [82, 30, 56, 1.9, 4.2, 78, 0]],
        [[40, 52, 42, 1.6, 3.4, 0, 2], [66, 62, 32, 1.3, 2.8, 42, 3]]
      ];
      var subD = "";
      ROUND_BOLTS.forEach(function (grp, ri) {
        var base = ROUNDS[ri];
        grp.forEach(function (f, gi) {
          var x = f[0], y = f[1], len = f[2], w = f[3], amp = f[4], dl = base + f[5];
          var pts = jagPts(x, y, len, amp, ri * 3 + gi + 1, f[6]);
          var jit = pfxRnd(0.9, 1.1);
          subD += '<path class="pfx-bolt-arc" d="' + ribbon(pts, taper(w * jit, pts.length)) +
            '" style="transform-origin:' + x + 'px ' + y + 'px;animation-delay:' + dl + 'ms"/>';
          if (gi === 0) {
            var fk = jagPts(pts[3][0] + amp * 0.5, pts[3][1], len * 0.44, amp * 0.9, ri + 9, (f[6] || 0) + 1);
            subD += '<path class="pfx-bolt-arc pfx-bolt-fork" d="' + ribbon(fk, taper(w * 0.62, fk.length)) +
              '" style="transform-origin:' + fk[0][0] + 'px ' + fk[0][1] + 'px;animation-delay:' + (dl + 70) + 'ms"/>';
          }
        });
      });
      var inner =
        '<defs>' +
        '<radialGradient id="' + uid + '" cx="50%" cy="50%" r="50%">' +
        '<stop offset="0%" stop-color="' + col.hi + '"/>' +
        '<stop offset="55%" stop-color="' + col.hi + '" stop-opacity=".92"/>' +
        '<stop offset="100%" stop-color="' + col.mid + '" stop-opacity=".38"/>' +
        '</radialGradient>' +
        '</defs>' +
        '<g class="pfx-bolt-glow">' +
        '<g fill="' + col.hi + '">' + subD + '</g>' +
        '<g fill="#fff" opacity=".5">' + subD + '</g>' +
        '</g>' +
        '<g fill="url(#' + uid + ')">' + subD + '</g>';
      pfxSvg(layer, "pfx-bolt-svg", inner);
      // 电火花：每轮 1~2 颗，位置随机
      ROUNDS.forEach(function (t, ri) {
        var kn = pfxRint(1, 2);
        for (var k = 0; k < kn; k++) {
          var xy = pfxXY([pfxRnd(84, 112), pfxRnd(24, 32)], 1.04);
          pfxAdd(layer, "pfx-spark", 4, 4,
            { "--dx": xy[0] + "px", "--dy": xy[1] + "px",
              "--jx": (Math.round(pfxRnd(3, 6)) * (k % 2 ? -1 : 1)) + "px" },
            t + 20, { background: k % 2 ? col.mid : col.hi });
        }
      });
    },
    swirl: function (layer, col) {
      // 光尘 6~10 点，角度均分后抖动，半径/大小/延迟随机
      var n = pfxRint(6, 10);
      for (var i = 0; i < n; i++) {
        var ds = Math.round(pfxRnd(4, 8));
        pfxAdd(layer, "pfx-swirl-dot", ds, ds,
          { "--a": (i * (360 / n) + pfxRnd(-10, 10)).toFixed(1) + "deg",
            "--r": Math.round(pfxRnd(22, 36)) + "px" },
          Math.round(pfxRnd(0, 110)), { background: i % 2 ? col.hi : col.mid });
      }
      var cs = Math.round(pfxRnd(18, 26));
      pfxAdd(layer, "pfx-swirl-core", cs, cs, null, 0, null);
    },
    slash: function (layer, col) {
      // 主斩光痕长度/粗细随机 + 0.75 概率出副痕 + 碎光 4~7 片随机
      pfxAdd(layer, "pfx-slash-blade", Math.round(pfxRnd(62, 74)), Math.round(pfxRnd(4, 6)),
        { "--ox": "0px", "--oy": "0px" }, 0,
        { background: "linear-gradient(90deg,transparent," + col.hi + " 32%,#fff 50%," + col.mid + " 74%,transparent)" });
      if (Math.random() < 0.75) {
        pfxAdd(layer, "pfx-slash-blade pfx-slash-blade2", Math.round(pfxRnd(44, 56)), 2,
          { "--ox": Math.round(pfxRnd(-9, -5)) + "px", "--oy": Math.round(pfxRnd(7, 11)) + "px" },
          Math.round(pfxRnd(50, 110)),
          { background: "linear-gradient(90deg,transparent," + col.mid + " 40%," + col.hi + " 60%,transparent)" });
      }
      var n = pfxRint(4, 7);
      for (var i = 0; i < n; i++) {
        var dir = PFX_DIRS[pfxRint(0, 7)];
        var xy = pfxXY([dir[0] - 38 + pfxRnd(-8, 8), dir[1] * pfxRnd(.75, 1.15)], 0.8);
        pfxAdd(layer, "pfx-shard", Math.round(pfxRnd(5, 9)), Math.round(pfxRnd(2, 4)),
          { "--dx": xy[0] + "px", "--dy": xy[1] + "px", "--rot": Math.round(pfxRnd(0, 340)) + "deg" },
          Math.round(pfxRnd(50, 150)), { background: i % 2 ? col.mid : col.hi });
      }
    },
    coin: function (layer, col) {
      // 金币雨：固定金色。金币 5~8 枚，x / 尺寸 / 落距 / 圈数 / 延迟随机
      var GOLD = { hi: "#FFE79A", mid: "#D9A018" };
      var n = pfxRint(5, 8);
      for (var i = 0; i < n; i++) {
        var sz = Math.round(pfxRnd(9, 15));
        pfxAdd(layer, "pfx-coin-fall", sz, sz,
          { "--x": Math.round(pfxRnd(-28, 28)) + "px",
            "--spin": (pfxRint(1, 2) * 360) + "deg",
            "--fall": Math.round(pfxRnd(78, 102)) + "px",
            "--drift": (Math.round(pfxRnd(3, 6)) * (i % 2 ? 1 : -1)) + "px",
            "--turn": (i % 2 ? -1 : 1),
            "--fx-hi": GOLD.hi, "--fx-mid": GOLD.mid },
          Math.round(pfxRnd(0, 210)),
          { background: "linear-gradient(102deg, " + GOLD.mid + " 0%, #FFF8DC 28%, " +
              GOLD.hi + " 54%, #E8B921 76%, " + GOLD.mid + " 100%)",
            boxShadow: "inset 0 0 0 1px #FFF8DC, inset 0 0 0 2.5px " + GOLD.hi +
              ", 0 1px 0 rgba(0,0,0,.28)" });
      }
    },
    collapse: function (layer, col) {
      // 键面塌陷：键面虚影扭曲吸入黑洞，吸积盘旋绕，星光拉成光丝坠入，回弹余波环
      var primary = col.primary, secondary = col.secondary, accent = col.accent, deep = col.deep;
      pfxAdd(layer, "pfx2-warp", Math.round(pfxRnd(32, 42)), Math.round(pfxRnd(42, 52)), null, 0, {
        background: "linear-gradient(160deg, " + accent + "66, " + primary + "40)",
        border: "1.5px solid " + accent,
        boxShadow: "0 0 12px " + primary + "80", borderRadius: "9px"
      });
      var nStreak = pfxRint(5, 9);
      for (var si = 0; si < nStreak; si++) {
        var sa = (si * (360 / nStreak) + pfxRnd(-14, 14)).toFixed(1);
        pfxAdd(layer, "pfx2-streak", Math.round(pfxRnd(14, 24)), pfxRnd(2, 3.4).toFixed(1),
          { "--a": sa + "deg" }, Math.round(pfxRnd(0, 90)), {
            background: "linear-gradient(90deg, transparent, " + col.pick(si) + ")"
          });
      }
      var acs = Math.round(pfxRnd(50, 66));
      pfxAdd(layer, "pfx2-accretion", acs, acs, null, 0, {
        borderWidth: "3px", borderStyle: "dashed", borderColor: secondary,
        boxShadow: "0 0 10px " + primary
      });
      var hsz = Math.round(pfxRnd(24, 36));
      pfxAdd(layer, "pfx2-hole", hsz, hsz, null, 0, {
        background: "radial-gradient(circle, " + deep + " 0 42%, " + primary + " 68%, " + accent + "00 100%)",
        boxShadow: "0 0 16px " + primary + ", inset 0 0 8px #000"
      });
      var rsz = Math.round(pfxRnd(38, 52));
      pfxAdd(layer, "pfx2-rebound", rsz, rsz, null, Math.round(pfxRnd(340, 420)), {
        border: "2px solid " + accent
      });
    },
    rewind: function (layer, col) {
      // 时间倒流重制：实体表盘（刻度/罗马数字/玻璃高光）+ 指针逐格逆跳带
      // 回弹与拖尾残影 + 粒子沿弧线散开、悬停、再被吸回拉长
      var primary = col.primary, secondary = col.secondary, accent = col.accent, deep = col.deep;
      var ticks = "";
      for (var ti = 0; ti < 12; ti++) {
        var ta = ti * Math.PI / 6, tlong = ti % 3 === 0, r1 = tlong ? 23.5 : 25.5;
        ticks += '<line x1="' + (31 + r1 * Math.sin(ta)) + '" y1="' + (31 - r1 * Math.cos(ta)) +
          '" x2="' + (31 + 28 * Math.sin(ta)) + '" y2="' + (31 - 28 * Math.cos(ta)) +
          '" stroke="' + deep + '" stroke-width="' + (tlong ? 2.4 : 1.3) +
          '" stroke-linecap="round" opacity="' + (tlong ? 0.95 : 0.65) + '"/>';
      }
      var numerals = [["XII", 31, 15.5], ["III", 47.5, 34], ["VI", 31, 52], ["IX", 14.5, 34]]
        .map(function (n) {
          return '<text x="' + n[1] + '" y="' + n[2] + '" text-anchor="middle" ' +
            'font-family="Georgia, \'Times New Roman\', serif" font-size="7.5" ' +
            'font-weight="700" fill="' + deep + '">' + n[0] + "</text>";
        }).join("");
      function hand(w, h, angle, color, extra) {
        var style = {
          marginTop: (-h * 0.7) + "px",
          background: "linear-gradient(180deg, " + lighten(color, 0.35) + ", " + color +
            " 55%, " + darken(color, 0.3) + ")",
          clipPath: "polygon(50% 0, 100% 72%, 64% 100%, 36% 100%, 0 72%)",
          filter: "drop-shadow(0 1px 2px rgba(10,6,20,.55))"
        };
        var vars = { "--a": angle + "deg" };
        if (extra) {
          if (extra.filter) style.filter = extra.filter;
          if (extra.ghost != null) vars["--ghost"] = String(extra.ghost);
        }
        return pfxAdd(layer, "pfx3-hand", w, h, vars, 0, style);
      }
      pfxAdd(layer, "pfx3-time-vignette", 124, 98, null, 0, {
        background: "radial-gradient(ellipse, transparent 34%, " + deep + "59 72%, " + deep + "8C 100%)"
      });
      pfxSvgBox(layer, "pfx3-time-arcs", "0 0 88 88", 88, 88,
        '<path d="M14 30 A34 34 0 0 1 44 10" fill="none" stroke="' + secondary +
          '" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="46 14" opacity="0.85"/>' +
        '<path d="M74 58 A34 34 0 0 1 44 78" fill="none" stroke="' + primary +
          '" stroke-width="2" stroke-linecap="round" stroke-dasharray="38 16" opacity="0.7"/>' +
        '<path d="M10 52 A36 36 0 0 0 30 76" fill="none" stroke="' + accent +
          '" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="26 12" opacity="0.55"/>',
        { overflow: "visible" });
      var fsz = Math.round(pfxRnd(56, 68));
      var face = pfxAdd(layer, "pfx3-clock-face", fsz, fsz, null, 0, {
        background: "radial-gradient(circle at 34% 28%, #FFFFFFE6 0%, " + lighten(accent, 0.45) +
          "B3 26%, " + accent + "8C 58%, " + darken(accent, 0.28) + "B3 100%)",
        border: "2.5px solid " + deep,
        boxShadow: "0 5px 16px rgba(12,8,28,.5), 0 0 18px " + primary +
          "73, inset 0 0 0 1.5px #FFFFFF99, inset 0 -7px 12px " + darken(accent, 0.4) +
          "80, inset 0 5px 9px #FFFFFF80"
      });
      var faceSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      faceSvg.setAttribute("viewBox", "0 0 62 62");
      faceSvg.setAttribute("aria-hidden", "true");
      faceSvg.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
      faceSvg.innerHTML =
        '<circle cx="31" cy="31" r="21.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="1"/>' +
        ticks + numerals;
      face.appendChild(faceSvg);
      var gloss = el("span");
      gloss.setAttribute("aria-hidden", "true");
      gloss.style.cssText = "position:absolute;left:14%;top:7%;width:52%;height:30%;" +
        "border-radius:9999px;transform:rotate(-24deg);pointer-events:none;" +
        "background:linear-gradient(180deg, rgba(255,255,255,.85), rgba(255,255,255,0));" +
        "mix-blend-mode:screen";
      face.appendChild(gloss);
      // 指针起始角每次不同（每次转回的角度也不一样）
      var baseA = Math.round(pfxRnd(0, 359));
      var handL = Math.round(pfxRnd(24, 29));
      var handW = pfxRnd(4.4, 5.6).toFixed(1);
      // 分针拖尾残影（角度滞后两档）
      hand(handW, handL, baseA + 26, primary, { filter: "blur(1.2px)", ghost: 0.34 });
      hand(handW, handL, baseA + 52, primary, { filter: "blur(2px)", ghost: 0.16 });
      hand(pfxRnd(7, 8.4).toFixed(1), Math.round(pfxRnd(17, 22)), baseA + 165, deep);
      hand(handW, handL, baseA, primary);
      pfxAdd(layer, "pfx3-clock-cap", 9, 9, null, 0, {
        background: "radial-gradient(circle at 36% 30%, #FFFFFF, " + accent + " 45%, " + deep + " 100%)",
        boxShadow: "0 1px 4px rgba(10,6,20,.6), 0 0 8px " + primary
      });
      var nMote = pfxRint(6, 12);
      for (var mi = 0; mi < nMote; mi++) {
        var ma = Math.round(mi * (360 / nMote) + pfxRnd(-12, 12));
        var mr = Math.round(pfxRnd(30, 46));
        var ms = Math.round(pfxRnd(3, 7));
        pfxAdd(layer, "pfx3-time-mote", ms, ms,
          { "--a": ma + "deg", "--r": mr + "px" }, Math.round(pfxRnd(0, 110)), {
            background: "radial-gradient(circle at 36% 32%, #FFFFFF, " + col.pick(mi) + " 62%, " + primary + ")",
            boxShadow: "0 0 8px " + primary + ", 0 0 3px #FFFFFF"
          });
      }
      var irs = Math.round(pfxRnd(48, 66));
      pfxAdd(layer, "pfx3-implode-ring", irs, irs, null, Math.round(pfxRnd(400, 460)), {
        border: "2.5px solid " + accent,
        boxShadow: "0 0 14px " + primary + ", inset 0 0 10px " + primary + "80"
      });
      var tcs = Math.round(pfxRnd(12, 19));
      pfxAdd(layer, "pfx3-time-core", tcs, tcs, null, Math.round(pfxRnd(480, 530)), {
        background: "radial-gradient(circle, #FFFFFF 0%, " + secondary + " 42%, " + primary + "00 78%)",
        mixBlendMode: "screen"
      });
    },
    shatter: function (layer, col) {
      // 疑问满天画布动画（见 questionSkyFx）：大问号弹起，满天问号带景深漂浮摇摆翻面
      questionSkyFx(layer, col);
    },
    dragonbreath: function (layer, col) {
      // 龙息喷涌：龙头虚影自左上探出，张口喷三层光焰横贯键面，火星疾射
      var primary = col.primary, accent = col.accent, deep = col.deep;
      pfxAdd(layer, "pfx2-flame-cone", Math.round(pfxRnd(50, 66)), Math.round(pfxRnd(30, 42)), { "--ty": Math.round(pfxRnd(-2, 5)) + "px" }, Math.round(pfxRnd(120, 180)), {
        background: "linear-gradient(90deg, #FFFFFF 0%, #FFFFFF 22%, " + accent +
          " 48%, " + primary + " 78%, " + primary + "00)"
      });
      pfxAdd(layer, "pfx2-flame-cone", Math.round(pfxRnd(38, 54)), Math.round(pfxRnd(18, 28)), { "--ty": Math.round(pfxRnd(-11, -3)) + "px" }, Math.round(pfxRnd(180, 230)), {
        background: "linear-gradient(90deg, #FFFFFF, " + lighten(accent, 0.3) + " 45%, " + primary + "00)"
      });
      pfxAdd(layer, "pfx2-flame-cone", Math.round(pfxRnd(34, 50)), Math.round(pfxRnd(14, 24)), { "--ty": Math.round(pfxRnd(7, 15)) + "px" }, Math.round(pfxRnd(210, 260)), {
        background: "linear-gradient(90deg, " + accent + ", " + primary + " 55%, " + primary + "00)"
      });
      var nEm = pfxRint(3, 7);
      for (var ei = 0; ei < nEm; ei++) {
        var es = Math.round(pfxRnd(3, 7));
        pfxAdd(layer, "pfx2-ember-fly", es, es,
          { "--dx": Math.round(pfxRnd(40, 76)) + "px", "--dy": Math.round(pfxRnd(-22, 22)) + "px" },
          Math.round(pfxRnd(170, 290)), {
            background: col.pick(ei), boxShadow: "0 0 7px " + primary
          });
      }
      pfxSvgBox(layer, "pfx2-dragon", "0 0 84 64", 84, 64,
        '<path d="M8 2 L24 16 L12 12 L20 24 L6 24 L18 32 L8 44 L22 42 L16 56 L30 48 ' +
          'C38 56 48 56 54 50 L70 54 L60 45 L80 42 L66 36 L78 30 L62 30 C64 20 58 13 48 12 ' +
          'L46 2 L38 12 C28 7 16 4 8 2 Z" fill="' + lighten(primary, 0.12) +
          '" fill-opacity="0.95" stroke="' + deep + '" stroke-width="1.4" stroke-linejoin="round"/>' +
        '<path d="M24 22 C32 16 42 16 50 20 M20 42 C28 48 38 49 47 45" fill="none" stroke="' +
          accent + '" stroke-width="2" stroke-linecap="round"/>' +
        '<circle cx="48" cy="28" r="3.2" fill="#FFFFFF"/>' +
        '<circle cx="49" cy="28" r="1.5" fill="' + deep + '"/>' +
        '<path d="M62 44 L65 50 L69 44 L72 49 L74 43" fill="#FFFFFF"/>',
        { overflow: "visible", filter: "drop-shadow(0 0 6px " + primary + ")" });
    },
    fullbloom: function (layer, col) {
      // 花开全屏：从 4 个固定花形里随机抽一形，瓣数/半径/瓣形/角度都不变，
      // 只随机花色（主色 / 辅色 / 双色 / 提亮）—— 花的结构每次都是完整的。
      var primary = col.primary, accent = col.accent;
      var sh = BLOOM_SHAPES[pfxRint(0, BLOOM_SHAPES.length - 1)];
      // 花色方案（只影响颜色，不影响形态）
      var pal = pfxRint(0, 3);
      var outCols, inCols;
      if (pal === 0) {          // 主色系：提亮主 -> 主
        outCols = [lighten(primary, 0.45), primary];
        inCols = ["#FFFFFF", lighten(primary, 0.3)];
      } else if (pal === 1) {   // 辅色系
        outCols = [lighten(accent, 0.45), accent];
        inCols = ["#FFFFFF", lighten(accent, 0.3)];
      } else if (pal === 2) {   // 主辅双色
        outCols = [lighten(accent, 0.3), primary];
        inCols = ["#FFFFFF", lighten(accent, 0.4)];
      } else {                  // 深浅反置（花心更亮）
        outCols = [lighten(primary, 0.6), accent];
        inCols = ["#FFFFFF", primary];
      }
      var d0 = Math.round(pfxRnd(0, 30));
      // ── 外层大瓣
      for (var oi = 0; oi < sh.outN; oi++) {
        pfxAdd(layer, "pfx2-bloom-petal", sh.outW, sh.outH,
          { "--a": (oi * (360 / sh.outN) + sh.outRot) + "deg", "--r": sh.outR + "px" },
          d0 + oi * 8, {
            background: "linear-gradient(180deg, " + outCols[0] + ", " + outCols[1] + ")",
            boxShadow: "0 0 8px " + primary + "66"
          });
      }
      // ── 内层小瓣（角插外层瓣缝）
      for (var ii = 0; ii < sh.inN; ii++) {
        pfxAdd(layer, "pfx2-bloom-petal pfx2-bloom-in", sh.inW, sh.inH,
          { "--a": (ii * (360 / sh.inN) + sh.inRot) + "deg", "--r": sh.inR + "px" },
          d0 + sh.inDelay + ii * 8, {
            background: "linear-gradient(180deg, " + inCols[0] + ", " + inCols[1] + ")",
            boxShadow: "0 0 6px " + accent + "80"
          });
      }
      // 花粉：围绕花心小圈飘散
      var nPol = 6;
      for (var pi = 0; pi < nPol; pi++) {
        var pa = (pi / nPol) * Math.PI * 2;
        pfxAdd(layer, "pfx2-pollen", 4.5, 4.5,
          { "--dx": (Math.cos(pa) * 34).toFixed(1) + "px",
            "--dy": (Math.sin(pa) * 34 - 14).toFixed(1) + "px" },
          d0 + sh.inDelay + 40 + pi * 20, {
            background: pi % 2 ? accent : primary, boxShadow: "0 0 6px " + accent
          });
      }
      pfxAdd(layer, "pfx2-bloom-core", 16, 16, null, 0, {
        background: "radial-gradient(circle at 38% 34%, #FFFFFF, " + accent + " 55%, " + primary + ")",
        boxShadow: "0 0 12px " + primary
      });
    },
    stormcloud: function (layer, col) {
      // 雷云压顶重制：一整朵云剪影（浅灰蓝受光面到石板灰云底，后层同形
      // 放大错位垫景深）聚拢下压蓄势、云内闷闪，分支闪电三层描边双击
      // 落点，冲击光圈+火花+双层雨丝，云再抬升消散
      var primary = col.primary, secondary = col.secondary, accent = col.accent, deep = col.deep;
      var uid = ++pfxUidSeq;
      var cloudPath =
        "M26 52 C15 52 7 45 8 36 C9 28 15 23 22 23 C24 14 32 7 43 7 " +
        "C48 2 58 0 66 4 C75 1 86 6 90 15 C99 15 107 21 108 30 " +
        "C109 40 103 47 95 49 C90 53 82 54 75 52 C68 55 58 55 51 52 " +
        "C44 55 34 55 26 52 Z";
      var cloudTop = mixHex(primary, "#F2F5FC", 0.66);
      var cloudMid = mixHex(primary, "#93A2C0", 0.4);
      var cloudBot = mixHex(deep, "#55637F", 0.32);
      var cloudBack = mixHex(deep, "#46536E", 0.38);
      var boltMain = "M21 0 L12 23 L17.5 23 L10 45 L15 45 L7 64";
      var boltBranches = [
        "M13.5 27 L4 39 L7.5 40 L1.5 52",
        "M11.5 43 L23 53 L19.5 54.5 L26 62",
        "M16 14 L27 22 L23.5 23.5 L30 31"
      ];
      pfxAdd(layer, "pfx3-storm-dark", 118, 92, null, 0, {
        background: "radial-gradient(ellipse at 50% 26%, " + deep + "59 0%, " + deep + "2E 52%, transparent 78%)"
      });
      pfxSvgBox(layer, "pfx3-cloud-back", "0 0 116 58", 128, 64,
        '<path d="' + cloudPath + '" fill="' + cloudBack + '"/>',
        { marginTop: "-58px", overflow: "visible", filter: "blur(2.2px)" });
      pfxSvgBox(layer, "pfx3-cloud-front", "0 0 116 58", 116, 58,
        "<defs>" +
          '<linearGradient id="cloud-' + uid + '" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" stop-color="' + cloudTop + '"/>' +
            '<stop offset="52%" stop-color="' + cloudMid + '"/>' +
            '<stop offset="100%" stop-color="' + cloudBot + '"/>' +
          "</linearGradient>" +
          '<clipPath id="cloudclip-' + uid + '"><path d="' + cloudPath + '"/></clipPath>' +
        "</defs>" +
        '<path d="' + cloudPath + '" fill="url(#cloud-' + uid + ')"/>' +
        '<g clip-path="url(#cloudclip-' + uid + ')">' +
          '<ellipse cx="46" cy="10" rx="34" ry="13" fill="#FFFFFF" fill-opacity="0.5" style="filter:blur(5px)"/>' +
          '<ellipse cx="58" cy="56" rx="52" ry="14" fill="' + deep + '" fill-opacity="0.38" style="filter:blur(5px)"/>' +
          '<ellipse cx="58" cy="34" rx="40" ry="17" fill="' + accent + '" class="pfx3-cloud-glow" ' +
            'style="filter:blur(7px);mix-blend-mode:screen;animation-delay:118ms"/>' +
        "</g>" +
        '<path d="' + cloudPath + '" fill="none" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="1.4"/>',
        { marginTop: "-50px", overflow: "visible",
          filter: "drop-shadow(0 6px 10px rgba(20,26,46,.4)) drop-shadow(0 0 9px " + primary + "59)" });
      pfxAdd(layer, "pfx3-cloud-shadow", 82, 20, null, 0, {
        marginTop: "-12px",
        background: "radial-gradient(ellipse, " + deep + "73 0%, " + deep + "00 72%)",
        filter: "blur(3px)"
      });
      var boltInner = '<g fill="none" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="' + boltMain + '" stroke="' + primary + '" stroke-width="8" opacity="0.5" style="filter:blur(3px)"/>' +
        boltBranches.map(function (d) {
          return '<path d="' + d + '" stroke="' + primary + '" stroke-width="5" opacity="0.4" style="filter:blur(2.5px)"/>';
        }).join("") +
        '<path d="' + boltMain + '" stroke="' + secondary + '" stroke-width="3.8"/>' +
        boltBranches.map(function (d) {
          return '<path d="' + d + '" stroke="' + secondary + '" stroke-width="2.2" opacity="0.9"/>';
        }).join("") +
        '<path d="' + boltMain + '" stroke="#FFFFFF" stroke-width="1.7"/>' +
        boltBranches.map(function (d) {
          return '<path d="' + d + '" stroke="#FFFFFF" stroke-width="0.9" opacity="0.95"/>';
        }).join("") + "</g>";
      pfxSvgBox(layer, "pfx3-bolt", "0 0 34 64", Math.round(pfxRnd(28, 40)), Math.round(pfxRnd(58, 72)),
        boltInner,
        { marginTop: "-38px", overflow: "visible",
          marginLeft: Math.round(pfxRnd(-20, -8)) + "px" }, Math.round(pfxRnd(270, 330)));
      pfxAdd(layer, "pfx3-strike-flash", 62, 26, null, 322, {
        marginTop: "12px",
        background: "radial-gradient(ellipse, #FFFFFF 0%, " + accent + "B3 40%, " + primary + "00 74%)",
        mixBlendMode: "screen"
      });
      pfxAdd(layer, "pfx3-strike-ring", 52, 22, null, 330, {
        marginTop: "13px", border: "2.5px solid " + accent,
        boxShadow: "0 0 12px " + primary
      });
      var nSpk = pfxRint(5, 11);
      for (var ki = 0; ki < nSpk; ki++) {
        var ks = pfxRnd(2.6, 5.8).toFixed(1);
        pfxAdd(layer, "pfx3-spark", ks, ks,
          { "--dx": Math.round(pfxRnd(-36, 36)) + "px",
            "--dy": Math.round(pfxRnd(-28, -2)) + "px" },
          Math.round(pfxRnd(310, 400)), {
            marginTop: "24px",
            background: "radial-gradient(circle at 40% 36%, #FFFFFF, " + col.pick(ki) + " 70%)",
            boxShadow: "0 0 7px " + primary
          });
      }
      var nRain = pfxRint(6, 11);
      for (var ri = 0; ri < nRain; ri++) {
        pfxAdd(layer, "pfx3-rain", pfxRnd(1.6, 2.8).toFixed(1), Math.round(pfxRnd(8, 17)),
          { "--x": Math.round(pfxRnd(-36, 34)) + "px",
            "--fall": Math.round(pfxRnd(26, 52)) + "px" },
          Math.round(pfxRnd(320, 420)), {
            background: "linear-gradient(180deg, transparent, " + col.pick(ri) + "E6)"
          });
      }
      var nRb = pfxRint(2, 6);
      for (var bi = 0; bi < nRb; bi++) {
        pfxAdd(layer, "pfx3-rain pfx3-rain-back", pfxRnd(1.2, 2).toFixed(1), Math.round(pfxRnd(6, 11)),
          { "--x": Math.round(pfxRnd(-32, 30)) + "px", "--fall": Math.round(pfxRnd(22, 38)) + "px" },
          Math.round(pfxRnd(340, 430)), {
            background: "linear-gradient(180deg, transparent, " + accent + "99)"
          });
      }
    },
    wavecrash: function (layer, col) {
      // 浪花飞溅画布动画（见 foamSplashFx）：不要大浪、小一号，只聚焦
      // 真实浪花——细密气泡沫层、水膜舌片与透明水滴
      foamSplashFx(layer, col);
    },
    gostone: function (layer, col) {
      // 棋盘落子：棋盘格扩散，黑白两子先后坠落砸键弹跳，影子随落点胀缩
      var primary = col.primary, accent = col.accent, deep = col.deep;
      var gridInner = [12, 32, 52, 72].map(function (v) {
        return '<g stroke="' + primary + '" stroke-width="2" stroke-linecap="round" opacity="0.9">' +
          '<path d="M' + v + ' 8 L' + v + ' 76" fill="none"/>' +
          '<path d="M8 ' + v + ' L76 ' + v + '" fill="none"/></g>';
      }).join("") + [[32,32],[52,52],[52,32],[32,52]].map(function (c) {
        return '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="2.6" fill="' + accent + '"/>';
      }).join("");
      pfxSvgBox(layer, "pfx2-board", "0 0 84 84", 84, 84, gridInner, { overflow: "visible" });
      var s1x = Math.round(pfxRnd(-24, -6)), s1y = Math.round(pfxRnd(-16, 0));
      var s2x = Math.round(pfxRnd(6, 24)), s2y = Math.round(pfxRnd(4, 18));
      var ssz = Math.round(pfxRnd(19, 28));
      var s2d = Math.round(pfxRnd(130, 230));
      pfxAdd(layer, "pfx2-stone-shadow", ssz, Math.round(ssz * 0.38), { "--x": s1x + "px", "--y": s1y + "px" }, 0, {
        background: "rgba(8,10,20,.55)", filter: "blur(2px)"
      });
      pfxAdd(layer, "pfx2-stone-shadow", ssz, Math.round(ssz * 0.38), { "--x": s2x + "px", "--y": s2y + "px" }, s2d, {
        background: "rgba(8,10,20,.55)", filter: "blur(2px)"
      });
      pfxAdd(layer, "pfx2-stone", ssz, ssz, { "--x": s1x + "px", "--y": s1y + "px" }, 0, {
        background: "radial-gradient(circle at 35% 30%, " + lighten(deep, 0.42) + ", " +
          deep + " 58%, " + darken(deep, 0.45) + ")",
        boxShadow: "inset 0 0 0 1.5px " + accent + "CC, 0 0 9px " + primary + "80"
      });
      pfxAdd(layer, "pfx2-stone", ssz, ssz, { "--x": s2x + "px", "--y": s2y + "px" }, s2d, {
        background: "radial-gradient(circle at 35% 30%, #FFFFFF, " + lighten(accent, 0.55) +
          " 58%, " + lighten(accent, 0.18) + ")",
        boxShadow: "inset 0 0 0 1.5px " + primary + "CC, 0 0 9px " + accent + "99"
      });
      var brs = Math.round(pfxRnd(38, 54));
      pfxAdd(layer, "pfx2-board-ring", brs, brs, null, Math.round(pfxRnd(220, 300)), {
        border: "2px solid " + accent
      });
      // 落子溅起的星屑：数量/位置/大小/延迟随机
      var nChip = pfxRint(2, 5);
      for (var ci = 0; ci < nChip; ci++) {
        var cs = Math.round(pfxRnd(3, 6));
        pfxAdd(layer, "pfx2-pollen", cs, cs,
          { "--dx": Math.round(pfxRnd(-34, 34)) + "px",
            "--dy": Math.round(pfxRnd(-30, -8)) + "px" },
          s2d + Math.round(pfxRnd(0, 60)), {
            background: ci % 2 ? accent : primary, boxShadow: "0 0 6px " + accent
          });
      }
    },
    spotlight: function (layer, col) {
      // 舞台追光：暗场压下，追光锥横扫键面，光池随扫，星尘在光中浮起
      var primary = col.primary, secondary = col.secondary, accent = col.accent, deep = col.deep;
      pfxAdd(layer, "pfx2-stage-dark", 114, 94, null, 0, {
        background: "radial-gradient(circle, " + deep + "00 0 27%, " + deep + "8C 60%, " + deep + "CC 100%)"
      });
      pfxAdd(layer, "pfx2-cone", Math.round(pfxRnd(46, 62)), Math.round(pfxRnd(62, 78)), null, Math.round(pfxRnd(0, 50)), {
        background: "linear-gradient(180deg, rgba(255,255,255,.92), " + secondary + "B3 45%, " + primary + "59)",
        filter: "drop-shadow(0 0 9px " + primary + "99)"
      });
      pfxAdd(layer, "pfx2-pool", Math.round(pfxRnd(44, 60)), Math.round(pfxRnd(16, 24)), null, 0, {
        background: "radial-gradient(ellipse, #FFFFFFE6 0%, " + accent + "B3 46%, " + primary + "00 74%)"
      });
      var nDust = pfxRint(4, 9);
      for (var di = 0; di < nDust; di++) {
        var dsz = Math.round(pfxRnd(5, 11));
        pfxAdd(layer, "pfx2-dust", dsz, dsz,
          { "--dx": Math.round(pfxRnd(-26, 26)) + "px" }, Math.round(pfxRnd(50, 190)), {
            background: col.pick(di), filter: "drop-shadow(0 0 5px " + accent + ")"
          });
      }
    },
    sunset: function (layer, col) {
      // 夕阳余晖重制：羽化边缘的天幕交叉淡化，落日带光晕沉入山脊线后
      // （触线压扁），水面倒影碎光闪烁；云带带受光上缘反向漂移遮日，
      // 归鸟振翅掠过，暮色里星子亮起。天幕/落日/云带/山脊/归鸟全部按
      // 各自主题 palette 派生，不再三套共用同一片橙紫天
      var primary = col.primary, accent = col.accent, deep = col.deep;
      var ac = hexRgb(accent), pr = hexRgb(primary);
      var feather = "radial-gradient(ellipse 66% 62% at 50% 50%, #000 46%, transparent 96%)";
      var bandFeather = "linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent)";
      function bird(w, left, top, delay, opacity) {
        var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 22 10");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("class", "pfx3-bird");
        svg.style.cssText = "left:" + left + "px;top:" + top + "px;width:" + w +
          "px;height:" + (w * 0.45) + "px;opacity:" + opacity +
          ";overflow:visible;animation-delay:" + delay + "ms";
        svg.innerHTML = '<path d="M1 8 Q6 1.5 11 6.5 Q16 1.5 21 8" fill="none" stroke="' +
          deep + '" stroke-width="2.1" stroke-linecap="round"/>';
        return svg;
      }
      pfxAdd(layer, "pfx3-sky-gold", 122, 90, null, 0, {
        borderRadius: "22px", maskImage: feather, WebkitMaskImage: feather,
        background: "linear-gradient(180deg, " + lighten(accent, 0.62) + " 0%, " +
          lighten(accent, 0.25) + " 34%, " + accent + " 62%, " + primary + " 100%)"
      });
      pfxAdd(layer, "pfx3-sky-dusk", 122, 90, null, 0, {
        borderRadius: "22px", maskImage: feather, WebkitMaskImage: feather,
        background: "linear-gradient(180deg, " + mixHex(deep, primary, 0.45) + " 0%, " +
          primary + " 38%, " + mixHex(primary, accent, 0.55) + " 68%, " + accent + " 100%)"
      });
      var nStar = pfxRint(3, 8);
      for (var sti = 0; sti < nStar; sti++) {
        var stx = Math.round(pfxRnd(-48, 46)), sty = Math.round(pfxRnd(-40, -14));
        var sts = pfxRnd(2.4, 5.2).toFixed(1);
        pfxAdd(layer, "pfx3-dusk-star", sts, sts, null, Math.round(pfxRnd(380, 470)), {
          marginLeft: (stx - sts / 2) + "px", marginTop: (sty - sts / 2) + "px",
          background: lighten(accent, 0.65),
          filter: "drop-shadow(0 0 4px " + accent + ")"
        });
      }
      pfxAdd(layer, "pfx3-afterglow", 104, 12, null, 210, {
        marginTop: "-26px", filter: "blur(4px)", mixBlendMode: "screen",
        background: "linear-gradient(90deg, transparent, " + accent + "CC 30%, " + primary + "CC 62%, transparent)"
      });
      pfxAdd(layer, "pfx3-afterglow", 92, 10, null, 300, {
        marginTop: "-10px", filter: "blur(4px)", mixBlendMode: "screen",
        background: "linear-gradient(90deg, transparent, " + primary + "99 34%, " + accent + "99 66%, transparent)"
      });
      pfxAdd(layer, "pfx3-sun-halo", 78, 78, null, 0, {
        background: "radial-gradient(circle, rgba(" + ac[0] + "," + ac[1] + "," + ac[2] +
          ",.95) 0%, rgba(" + pr[0] + "," + pr[1] + "," + pr[2] + ",.55) 42%, rgba(" +
          pr[0] + "," + pr[1] + "," + pr[2] + ",0) 72%)",
        filter: "blur(5px)", mixBlendMode: "screen"
      });
      pfxAdd(layer, "pfx3-sun-disc", 39, 39, null, 0, {
        background: "linear-gradient(180deg, " + lighten(accent, 0.72) + " 0%, " +
          lighten(accent, 0.35) + " 30%, " + accent + " 62%, " + primary + " 100%)",
        boxShadow: "0 0 22px rgba(" + pr[0] + "," + pr[1] + "," + pr[2] +
          ",.9), inset 0 -6px 10px " + darken(primary, 0.25) + "8C"
      });
      pfxAdd(layer, "pfx3-cloud-band", Math.round(pfxRnd(56, 70)), Math.round(pfxRnd(8, 12)),
        { "--from": Math.round(pfxRnd(-26, -16)) + "px", "--to": Math.round(pfxRnd(12, 22)) + "px" },
        Math.round(pfxRnd(0, 40)), {
        marginTop: "-30px",
        background: "linear-gradient(180deg, " + lighten(accent, 0.5) + " 0%, " +
          mixHex(accent, deep, 0.45) + " 34%, " + mixHex(deep, primary, 0.35) + " 100%)",
        filter: "blur(2.2px)", maskImage: bandFeather, WebkitMaskImage: bandFeather
      });
      pfxAdd(layer, "pfx3-cloud-band", Math.round(pfxRnd(42, 54)), pfxRnd(7.5, 9.5).toFixed(1),
        { "--from": Math.round(pfxRnd(18, 30)) + "px", "--to": Math.round(pfxRnd(-24, -14)) + "px" },
        Math.round(pfxRnd(20, 70)), {
        marginTop: "-13px",
        background: "linear-gradient(180deg, " + lighten(accent, 0.42) + " 0%, " +
          mixHex(primary, deep, 0.4) + " 38%, " + deep + " 100%)",
        filter: "blur(2.2px)", maskImage: bandFeather, WebkitMaskImage: bandFeather
      });
      pfxAdd(layer, "pfx3-cloud-band", Math.round(pfxRnd(66, 82)), Math.round(pfxRnd(10, 13)),
        { "--from": Math.round(pfxRnd(-32, -22)) + "px", "--to": Math.round(pfxRnd(16, 26)) + "px" },
        Math.round(pfxRnd(50, 110)), {
        marginTop: "2px",
        background: "linear-gradient(180deg, " + lighten(accent, 0.35) + " 0%, " +
          mixHex(primary, deep, 0.5) + " 40%, " + darken(deep, 0.15) + " 100%)",
        filter: "blur(2.2px)", maskImage: bandFeather, WebkitMaskImage: bandFeather
      });
      pfxAdd(layer, "pfx3-horizon-hill", 112, 22, null, 0, {
        marginTop: "13px",
        borderRadius: "50% 50% 14px 14px / 100% 100% 14px 14px",
        background: "linear-gradient(180deg, " + accent + " 0%, " + mixHex(primary, deep, 0.45) +
          " 16%, " + mixHex(deep, primary, 0.3) + " 52%, " + deep + " 100%)",
        maskImage: "linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)",
        WebkitMaskImage: "linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)"
      });
      pfxAdd(layer, "pfx3-sun-reflect", 22, 30, null, 286, {
        marginTop: "17px",
        background: "repeating-linear-gradient(180deg, rgba(" + ac[0] + "," + ac[1] + "," + ac[2] +
          ",.95) 0 2.5px, rgba(" + pr[0] + "," + pr[1] + "," + pr[2] + ",.25) 2.5px 5.5px)",
        maskImage: "linear-gradient(180deg, #000, transparent 92%)",
        WebkitMaskImage: "linear-gradient(180deg, #000, transparent 92%)",
        filter: "blur(.7px)", mixBlendMode: "screen"
      });
      var flock = pfxAdd(layer, "pfx3-bird-flock", Math.round(pfxRnd(52, 66)), Math.round(pfxRnd(22, 30)), null, 0, null);
      var nBird = pfxRint(2, 4);
      for (var bdi = 0; bdi < nBird; bdi++) {
        var bw = Math.round(pfxRnd(9, 21));
        flock.appendChild(bird(bw, Math.round(pfxRnd(0, 44)), Math.round(pfxRnd(0, 14)),
          Math.round(pfxRnd(0, 120)), pfxRnd(0.6, 0.98).toFixed(2)));
      }
      pfxAdd(layer, "pfx3-dusk-vignette", 122, 90, null, 0, {
        borderRadius: "22px", maskImage: feather, WebkitMaskImage: feather,
        background: "radial-gradient(ellipse at 50% 58%, transparent 42%, " + deep + "8C 100%)"
      });
    }
  };

  // pressShape 可以写多个形态（"flame ember"）：它们是**可选方案**（一个主题带几套
  // 按压形态，一次只用其中一套，可切换）。默认用第一个；网上站点的 theme-select
  // 与 fx-lab 演示页以它为准，app 端同理取首个。
  function pressShapes(def) {
    var raw = def.pressShape == null ? "" : String(def.pressShape);
    var list = raw.split(/[\s,]+/).filter(function (v) { return !!v && !!PRESS_FX_BUILD[v]; });
    return list.length ? list : ["starburst"];
  }
  // 选中某一套（默认第一套）
  function pressShapeOf(def, pick) {
    var list = pressShapes(def);
    return (pick && list.indexOf(pick) >= 0) ? pick : list[0];
  }
  // 供站点/演示页切换：同一主题的多个按压形态互相切换（不是叠加）
  window.__kbSetPressShape = function (name) { pressFxShapePick = name || null; };
  window.__kbGetPressShape = function () { return pressFxShapePick; };
  function makePressFxLayer(name, colors, def) {
    if (!def) return null; // 主题包里没这个家族的特效定义：不出特效
    var shapes = pressShapes(def);
    var shape = pressShapeOf(def, pressFxShapePick);   // 只放一套，不叠加
    // reduced-motion：不建层；但画布两式（shatter/wavecrash）只画一帧静止画面
    if (pressReducedMotion && pressReducedMotion.matches &&
        shape !== "shatter" && shape !== "wavecrash") return null;
    // 十种新形态按主题 palette 取色（main/sub/deep），其余用 mid/hi 体系
    var col = NEW_PRESS_SHAPES[shape] ? newShapeColors(def) : pressFxColors(colors || {}, def);
    var layer = el("span", "kb-fx kb-press-fx pfx-" + shape);
    layer.setAttribute("aria-hidden", "true");
    layer.dataset.family = shape;
    layer.dataset.shapes = shapes.join(" ");
    layer.dataset.ttl = pressTtlOf(shape, def);
    layer.style.setProperty("--fx-mid", col.mid);
    layer.style.setProperty("--fx-hi", col.hi);
    PRESS_FX_BUILD[shape](layer, col);
    return layer;
  }

  // 长按层：光池 + 扩散环 + 家族纹样 paths（或 sheen 光带）+ 粒子，
  // 全部取主题包 effects[家族名] 的定义（paths / mid / stroke / pcolors / particle）。
  function makeLongFxLayer(name, colors, longHold, def){
    if (!def) return null; // 主题包没定义这个家族：不出长按特效
    var mid = def.mid || argbToCss(colors.candidateLabelColor) ||
      argbToCss(colors.accentKeyBackgroundColor) || "#8a5fe8";
    var line = def.stroke || mid;
    var hi  = def.pcolors && def.pcolors.length ? def.pcolors[0] : mid;
    var layer = el("span", "kb-fx" + (longHold ? " kb-fx-long" : ""));
    layer.setAttribute("aria-hidden","true");
    layer.style.setProperty("--fx-mid", mid);
    layer.style.setProperty("--fx-hi", hi);
    var pool = el("i","kb-fx-pool"); layer.appendChild(pool);
    var ring = el("i","kb-fx-ring"); layer.appendChild(ring);
    var paths = def.paths || [];
    if (paths.length) {
      var svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 100 100"); svg.setAttribute("class","kb-fx-draw");
      svg.setAttribute("preserveAspectRatio","none");
      svg.setAttribute("fill","none");
      svg.setAttribute("stroke", line);
      svg.setAttribute("stroke-width","2.4");
      svg.setAttribute("stroke-linecap","round");
      svg.style.filter = "drop-shadow(0 0 3px " + mid + "D9)";
      paths.forEach(function(d,i){
        var path = document.createElementNS("http://www.w3.org/2000/svg","path");
        path.setAttribute("d",d);
        path.style.animationDelay = [0,80,150,220,290,340,390][i] + "ms";
        svg.appendChild(path);
      });
      layer.appendChild(svg);
    } else if (def.sheen && def.sheen.length) {
      // 没有纹样而有光带（gold / jade）：光带持续扫过
      var sh = el("i", "kb-fx-sheen");
      sh.style.animationDuration = "900ms";
      sh.style.animationIterationCount = "infinite";
      // 用主题包 sheen 色标（位置:#AARRGGBB）拼渐变，未给则退回 CSS 默认
      var stops = (def.sheen || []).map(function (v) {
        var i = v.indexOf(":");
        return i > 0 ? argbToCss(v.slice(i + 1)) + " " + (Number(v.slice(0, i)) * 100) + "%" : null;
      }).filter(Boolean);
      if (stops.length) sh.style.background = "linear-gradient(90deg, transparent, " + stops.join(", ") + ", transparent)";
      layer.appendChild(sh);
    }
    var kind = def.particle || "star";
    var count = longHold ? 7 : 5;
    var cols = def.pcolors || [mid];
    for (var i=0;i<count;i++){
      var pt = FX_PARTICLES[i];
      var sp = el("span","kb-fx-particle kb-fx-"+kind, FX_GLYPH[kind] || FX_GLYPH.star);
      sp.style.left = pt[0]+"%"; sp.style.top = pt[1]+"%";
      sp.style.animationDelay = pt[2]+"ms";
      sp.style.fontSize = (pt[3]+ (longHold?3:0))+"px";
      sp.style.setProperty("--drift", pt[4]+"px");
      sp.style.color = i%2 ? (cols[i % cols.length] || mid) : (cols[0] || mid);
      layer.appendChild(sp);
    }
    return layer;
  }
  function buildKeyboard(root, t) {
    root.textContent = "";
    var c = t.colors || {};
    var keyText = argbToCss(c.keyTextColor), altText = argbToCss(c.altKeyTextColor);
    var accentText = argbToCss(c.accentKeyTextColor), candText = argbToCss(c.candidateTextColor);
    var capOpacity = (t.keycapOpacity != null ? t.keycapOpacity : 65) / 100;

    var output = el("textarea", "kb-output");
    output.placeholder = "在这里试打…";
    output.rows = 2;
    output.readOnly = true;
    output.setAttribute("inputmode", "none");
    root.appendChild(output);

    var panel = el("div", "kb-panel");
    panel.style.background = "transparent";
    var bgimg = el("img", "bgimg"); bgimg.alt = "";
    var bgimg2 = el("img", "bgimg"); bgimg2.alt = ""; bgimg2.style.opacity = "0";
    var bgwrap = el("div", "kb-bgwrap");
    bgwrap.appendChild(bgimg); bgwrap.appendChild(bgimg2);
    panel.appendChild(bgwrap);
    var kbFlip = false, kbSeq = 0;
    window.__kbSetBg = function (src) {
      var seq = ++kbSeq;
      if (!bgimg.getAttribute("src")) { bgimg.src = src; bgimg.style.opacity = "1"; return; }
      var pre = new Image();
      pre.onload = function () {
        if (seq !== kbSeq) return;
        kbFlip = !kbFlip;
        var show = kbFlip ? bgimg2 : bgimg, hide = kbFlip ? bgimg : bgimg2;
        show.src = src;
        requestAnimationFrame(function () {
          if (seq !== kbSeq) return;
          show.style.opacity = "1"; hide.style.opacity = "0";
        });
      };
      pre.src = src;
    };

    // 顶栏无条件透背景图：不铺底色/遮罩/模糊，只保留工具行
    var bar = el("div", "kb-bar");
    bar.style.background = "transparent";
    var menuBtn = el("div", "btn-icon");
    menuBtn.title = "工具栏";
    menuBtn.innerHTML = svgIcon("M15.41,7.41L14,6l-6,6 6,6 1.41,-1.41L10.83,12z", 22, candText);
    var toolbarBtns = el("div", "toolbar-btns");
    TOOLBAR.forEach(function (b) {
      var d = el("div", "tbtn");
      d.title = b[0];
      d.innerHTML = svgIcon(b[1], 22, candText);
      toolbarBtns.appendChild(d);
    });
    var hideBtn = el("span", "btn-icon kb-hide-decor");
    hideBtn.setAttribute("aria-hidden", "true");
    hideBtn.innerHTML = svgIcon("M7,10l5,5 5,-5z", 22, candText);
    bar.appendChild(menuBtn); bar.appendChild(toolbarBtns); bar.appendChild(hideBtn);
    panel.appendChild(bar);

    var kb = el("div", "kb");
    kb.style.background = "transparent";
    panel.appendChild(kb);
    root.appendChild(panel);

    var state = { english: false, symbols: false };

    function insert(text) {
      var s = output.selectionStart != null ? output.selectionStart : output.value.length;
      var e = output.selectionEnd != null ? output.selectionEnd : s;
      output.value = output.value.slice(0, s) + text + output.value.slice(e);
      output.focus();
      output.setSelectionRange(s + text.length, s + text.length);
    }

    function keyStyle(key) {
      var radius = { letter: 12, function: 8, accent: 10, space: 14 }[key.type] || 12;
      var base = key.type === "accent" ? c.accentKeyBackgroundColor
        : key.type === "function" ? c.altKeyBackgroundColor
        : key.type === "space" ? c.spaceBarColor : c.keyBackgroundColor;
      return "border-radius:" + radius + "px;background:linear-gradient(155deg," +
        shade(base, 1.18) + "," + argbToCss(base) + " 55%," + shade(base, 0.82) + ");" +
        "box-shadow:0 4px 8px rgba(0,0,0,.28)";
    }
    function capFor(key) {
      return key.type === "accent" ? t.keycaps[2]
        : key.type === "space" ? t.keycaps[3]
        : key.type === "function" ? t.keycaps[1] : t.keycaps[0];
    }

    var popup = null;
    function closePopup() { if (popup) { popup.remove(); popup = null; } }
    function openPopup(keyEl, options) {
      closePopup();
      popup = el("div", "kb-popup");
      popup.style.background = argbToCss(c.popupBackgroundColor) || "#fff";
      popup.style.color = argbToCss(c.popupTextColor) || "#222";
      options.forEach(function (opt, oi) {
        var b = el("button", "kb-option-fly", opt);
        b.style.animationDelay = (oi * 45) + "ms";
        b.type = "button";
        b.addEventListener("click", function () { insert(opt); closePopup(); });
        popup.appendChild(b);
      });
      panel.appendChild(popup);
      var pr = panel.getBoundingClientRect(), kr = keyEl.getBoundingClientRect();
      popup.style.left = Math.max(4, Math.min(kr.left - pr.left + kr.width / 2 - popup.offsetWidth / 2, pr.width - popup.offsetWidth - 4)) + "px";
      popup.style.top = Math.max(2, kr.top - pr.top - popup.offsetHeight - 6) + "px";
    }
    document.addEventListener("click", function (e) {
      if (popup && !popup.contains(e.target)) closePopup();
    });

    function press(key) {
      closePopup();
      try { window.dispatchEvent(new CustomEvent("mengkey", { detail: { action: key.action, label: key.label, type: key.type } })); } catch (e) {}
      switch (key.action) {
        case "backspace": {
          var s = output.selectionStart, e2 = output.selectionEnd;
          if (s != null && s === e2 && s > 0) {
            output.value = output.value.slice(0, s - 1) + output.value.slice(s);
            output.focus(); output.setSelectionRange(s - 1, s - 1);
          } else if (s != null && s !== e2) insert("");
          break;
        }
        case "enter": insert("\n"); break;
        case "space": insert(" "); break;
        case "symbols": state.symbols = !state.symbols; renderKeys(); break;
        case "lang": state.english = !state.english; renderKeys(); break;
        case "punct": insert(key.value); break;
        default: insert(key.label); break; // 字母直接上屏，无拼音/候选模拟
      }
    }

    function renderKeys() {
      kb.textContent = "";
      (state.symbols ? SYMBOL_ROWS : ROWS).forEach(function (row, ri) {
        var rowEl = el("div", "row");
        row.forEach(function (key, ki) {
          var k = el("div", "k " + key.type);
          k.style.setProperty("--d", (ri * 55 + ki * 16) + "ms");
          k.style.cssText = keyStyle(key);
          k.style.flexGrow = key.flex || 1;
          var cap = capFor(key);
          if (cap) {
            var img = el("img");
            img.src = cap; img.alt = ""; img.style.opacity = capOpacity;
            k.appendChild(img);
          }
          var textColor = key.type === "accent" ? accentText : key.type === "function" ? altText : keyText;
          if (key.type === "letter" && key.sub) {
            var main = el("div", "main");
            var label = el("span", "label", key.label);
            label.style.color = textColor;
            label.style.textShadow = "0 1px 3px rgba(0,0,0,.35)";
            var sub = el("span", "sub", key.sub);
            sub.style.color = candText;
            main.appendChild(label); main.appendChild(sub);
            k.appendChild(main);
          } else if (key.glyph && key.label) {
            var stacked = el("div", "stacked");
            var g = el("span", "glyph");
            g.innerHTML = svgIcon(GLYPH[key.glyph], 20, textColor);
            var lb = el("span", "label", key.label);
            lb.style.color = textColor;
            stacked.appendChild(g); stacked.appendChild(lb);
            k.appendChild(stacked);
          } else if (key.glyph) {
            var g2 = el("span", "glyph");
            g2.innerHTML = svgIcon(GLYPH[key.glyph], 20, textColor);
            k.appendChild(g2);
          } else {
            var lb2 = el("span", "label", key.type === "space" ? (state.english ? "English" : key.label) : key.label);
            lb2.style.color = textColor;
            lb2.style.textShadow = "0 1px 3px rgba(0,0,0,.35)";
            k.appendChild(lb2);
          }

          var longTimer = null, holdTimer = null, repeatTimer = null, longFired = false, repeated = false;
          var sfxHoldT = null;
          var pressLayers = [], pressSeq = 0, longLayer = null;
          function syncFxOn() {
            k.classList.toggle("kb-fx-on", pressLayers.length > 0 || !!longLayer);
          }
          function clearFxTimers() {
            if (longTimer) clearTimeout(longTimer);
            if (holdTimer) clearTimeout(holdTimer);
            if (repeatTimer) { clearTimeout(repeatTimer); clearInterval(repeatTimer); }
            longTimer = holdTimer = repeatTimer = null;
          }
          function endHold() {
            clearFxTimers();
            k.classList.remove("kb-holding");
            if (longLayer) { longLayer.remove(); longLayer = null; }
            syncFxOn(); // 按压层不随松手移除，播完自毁
          }
          k.addEventListener("contextmenu", function (e) { e.preventDefault(); });
          k.addEventListener("pointerdown", function () {
            longFired = false; repeated = false;
            // 按压特效按下瞬间触发，播完自毁不被松手截断；连点叠加，
            // 每键最多同时 3 层（超限只摘最旧一层防性能堆积）
            var pressName = t.pressEffect || t.longPressEffect;
            var pressLayer = makePressFxLayer(pressName, c, (t.effects || {})[pressName]);
            if (pressLayer) {
              pressSeq++;
              // 连点整层微旋/微缩放，叠起来也看得出是几次点击
              pressLayer.style.transform = "rotate(" + ((pressSeq % 3) - 1) * 5 +
                "deg) scale(" + (0.96 + (pressSeq % 3) * 0.04) + ")";
              while (pressLayers.length >= 3) pressLayers.shift().remove();
              pressLayers.push(pressLayer);
              k.appendChild(pressLayer); syncFxOn();
              setTimeout(function () {
                pressLayer.remove();
                var idx = pressLayers.indexOf(pressLayer);
                if (idx !== -1) pressLayers.splice(idx, 1);
                syncFxOn();
              }, Number(pressLayer.dataset.ttl) || 680);
            }
            if (key.action === "backspace") {
              // 退格不走长按动画：400ms 后每 70ms 连删
              repeatTimer = setTimeout(function () {
                repeatTimer = setInterval(function () { repeated = true; press(key); }, 70);
              }, 400);
              return;
            }
            // 160ms 进入 holding 长按动画（比 420ms 弹窗早 260ms 扩散）
            holdTimer = setTimeout(function () {
              k.classList.add("kb-holding", "kb-fx-on");
              try { window.dispatchEvent(new CustomEvent("mengkey", { detail: { action: "hold", label: key.label, type: key.type } })); } catch (e2) {}
              var longName = t.longPressEffect || t.pressEffect;
              longLayer = makeLongFxLayer(longName, c, true, (t.effects || {})[longName]);
              if (longLayer) { k.appendChild(longLayer); syncFxOn(); }
            }, 160);
            if (key.type === "letter" && key.sub) {
              longTimer = setTimeout(function () {
                longFired = true;
                var opts = [key.sub];
                if (TONES[key.label]) opts = opts.concat(TONES[key.label].split(""));
                opts.push(key.label.toUpperCase());
                openPopup(k, opts);
              }, 420);
            }
          });
          ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) {
            k.addEventListener(ev, endHold);
          });
          k.addEventListener("click", function (e) {
            if (longFired || repeated) { e.stopPropagation(); return; }
            press(key);
          });
          rowEl.appendChild(k);
        });
        kb.appendChild(rowEl);
      });
    }
    renderKeys();
  }
  // 供 tri-lab 等试验页复用站点键盘
  window.mengBuildKeyboard = buildKeyboard;

  // ---------- load ----------
  fetch("themes.json")
    .then(function (r) { return r.json(); })
    .then(function (data) {
      themes = data.themes || [];
      themes.forEach(function (t) { byId[t.id] = t; });
      try { window.mengThemeList = themes; window.dispatchEvent(new Event("mengthemes")); } catch (e) {}
      if (!isIndex) return; // 非首页到此为止，主题列表已可供试验页取用
      if (data.title) {
        document.title = data.title;
        document.getElementById("site-title").textContent = data.title;
      }
      document.getElementById("site-subtitle").textContent = data.subtitle || "";
      document.getElementById("footer-text").textContent = data.footer || "";
      var dlAll = document.getElementById("download-all");
      dlAll.hidden = !data.downloadAll;
      if (data.downloadAll) dlAll.href = data.downloadAll;

      ["全部", "编号主题", "视频主题", "增强主题", "内置"].forEach(function (cat) {
        var b = el("button", cat === category ? "active" : "", cat);
        b.type = "button";
        b.addEventListener("click", function () {
          category = cat;
          tabs.querySelectorAll("button").forEach(function (x) { x.classList.toggle("active", x === b); });
          applyFilter();
        });
        tabs.appendChild(b);
      });
      applyFilter();
      route();   // #/random 在 route() 里就地抽一套并改写 hash
    })
    .catch(function () {
      if (isIndex) {
        empty.hidden = false;
        empty.textContent = "themes.json 加载失败";
      }
    });
})();
