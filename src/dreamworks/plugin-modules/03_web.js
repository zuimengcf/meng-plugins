/* ============================ 3. 网页抓取 ============================ */

/** 从 HTML 里剥出正文：去脚本/样式/标签，压空白 */
function htmlToText(html) {
  var s = String(html || "");
  // 先整体去掉 head（title/meta/里面残留的 style script 一锅端），正文只留 body
  var mBody = s.match(/<body[^>]*>[\s\S]*<\/body>/i);
  if (mBody) s = mBody[0];
  // 去 script/style/noscript/svg 整块
  s = s.replace(/<script[\s\S]*?<\/script>/gi, " ");
  s = s.replace(/<style[\s\S]*?<\/style>/gi, " ");
  s = s.replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
  s = s.replace(/<svg[\s\S]*?<\/svg>/gi, " ");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  // 块级标签转换行，行内标签去掉
  s = s.replace(/<\/(p|div|section|article|li|h[1-6]|tr|br|blockquote)>/gi, "\n");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<[^>]+>/g, "");
  // 头部页面元信息也剥掉（head 里只剩 title，避免正文开头混入噪音）
  s = s.replace(/<head[\s\S]*?<\/head>/gi, " ");
  // 实体
  s = s.replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"").replace(/&#39;/gi, "'").replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–").replace(/&hellip;/gi, "…");
  s = s.replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); });
  // 压空白：行内多空白合一，连续空行合一
  s = s.replace(/[ \t\u00a0]+/g, " ");
  s = s.replace(/\n\s*\n+/g, "\n\n");
  return trim(s);
}

function webPanel(query, ctx, act) {
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  var url = trim(query);
  // 抓取门：输入框只放链接，点面板按钮才真正发请求
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses) && (!act || !act.fetch)) {
    var cells0 = [
      { text: url ? "输入框链接：" + url : "在输入框里粘贴网址，再点「抓取」。", commit: "" },
      { text: "⤓ 抓取此页", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
      backCell()
    ];
    return { type: "tabs", tabs: [{ label: "网页抓取", body: { type: "grid", cols: 1, cells: cells0 } }] };
  }
  if (!((ctx.cache && ctx.cache.netResponses) || ctx.netResponses)) {
    if (!url) {
      var cells1 = [
        { text: "先在输入框粘贴网址，再点「抓取」。", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
        backCell()
      ];
      return { type: "tabs", tabs: [{ label: "网页抓取", body: { type: "grid", cols: 1, cells: cells1 } }] };
    }
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    return {
      type: "net",
      requests: [{
        id: "web",
        url: url,
        method: "GET",
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          // 不少站点对无 UA 请求直接 403
          "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
          // 宿主 net 通道按 UTF-8 字符串读响应体，gzip 会让它拿到乱码——明确要求不压缩
          "Accept-Encoding": "identity"
        }
      }]
    };
  }
  var r = findResp(ctx, "web");
  if (!r) return { type: "label", text: "抓取请求未发出" };
  // 人机验证检测（CF Turnstile / reCAPTCHA / 硬盾 403）：这些页面只有真浏览器
  // 环境能通过——切 webviewUrl 格子，把挑战页本身渲染进面板，用户点一下勾选框，
  // WebView 的 Cookie 由宿主代收，页面就绪即回喂重渲染，本函数下一轮自动重抓。
  var bodyHead = String(r.body || "").slice(0, 4000);
  var isChallenge = r.status === 403 || r.status === 503 ||
    /cf-turnstile|challenges\.cloudflare\.com|Just a moment|Attention Required|recaptcha\/api\.js/i.test(bodyHead);
  if (isChallenge) {
    var _ck = (ctx.cache && ctx.cache.cookie) || ctx.cookie;
    var passed = _ck && String(_ck).indexOf("cf_clearance") >= 0;
    var wvCells = [
      { text: passed ? "已通过验证，正在重新抓取…" : "该站有人机验证，请在下方勾选通过：", commit: "" },
      { text: "⤓ 验证后重试抓取", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
      backCell()
    ];
    if (!passed) {
      wvCells.splice(1, 0, { webviewUrl: url || (trim(query) ? "https://" + trim(query).replace(/^https?:\/\//i, "") : "https://www.google.com"), webviewHeight: 300 });
    }
    return { type: "tabs", tabs: [{ label: "网页抓取", body: { type: "grid", cols: 1, cells: wvCells } }] };
  }
  if (r.status !== 200) {
    // 抓取页同样不能显示「HTTP 0」：那表示请求在网络层就没走完，
    // 用户需要知道是权限、网络还是站点在拒绝，而不是一个假状态码。
    if (r.status === 0) {
      return netFail(r, "网页抓取", { cmd: "web", fetch: 1 });
    }
    return {
      type: "tabs", tabs: [{
        label: "网页抓取",
        body: { type: "grid", cols: 1, cells: [
          { text: "HTTP " + r.status + "（站点拒绝了这次请求）", commit: "" },
          { text: String(r.body || "").slice(0, 200), commit: "" },
          { text: "↻ 重试", commit: ACTION + JSON.stringify({ cmd: "web", fetch: 1 }) },
          backCell()
        ] }
      }]
    };
  }
  var body = String(r.body || "");
  // 页面是 JSON 时直接格式化，别把 JSON 当 HTML 剥成一行
  var isJson = /^\s*[\[{]/.test(body);
  var text = isJson ? (function () {
    try { return JSON.stringify(JSON.parse(body), null, 2); } catch (e) { return body; }
  })() : htmlToText(body);

  if (!text) {
    return {
      type: "tabs", tabs: [{
        label: "网页抓取",
        body: { type: "grid", cols: 1, cells: [{ text: "抓到的页面没有可读正文（可能是纯前端渲染）。", commit: "" }, backCell()] }
      }]
    };
  }
  var MAX = 4000;
  var truncated = text.length > MAX;
  var shown = truncated ? text.slice(0, MAX) + "\n…（共 " + text.length + " 字符）" : text;
  return {
    type: "tabs", tabs: [{
      label: "网页抓取",
      body: {
        type: "grid", cols: 1, cells: [
          { text: "正文 " + text.length + " 字符" + (truncated ? "（显示前 " + MAX + "）" : ""), commit: "" },
          { text: shown, commit: text, span: 1 },
          { text: truncated ? "↑ 点按上屏全文" : "↑ 点按上屏", commit: "" },
          backCell()
        ]
      }
    }]
  };
}

