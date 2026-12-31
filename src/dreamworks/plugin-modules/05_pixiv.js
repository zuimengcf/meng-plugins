/* ============================ 5. 解析 · Pixiv ============================ */

/* ---- 图站通用：把宿主的 data URI 响应拆成 {ext, b64} ---- */

/**
 * 宿主 net 通道遇到 `Content-Type: image/*` 时不会给字符串，
 * 而是塞一个 `data:image/jpeg;base64,xxxx` 回来（见 NetForwarder 的二进制分支）。
 * 这里把它拆开——`imageData` 格子要的正是裸 base64 与 ext 两段。
 */
function splitDataUri(body) {
  var m = String(body == null ? "" : body).match(/^data:image\/([a-z0-9+.\-]+);base64,([\s\S]+)$/i);
  if (!m) return null;
  var ext = m[1].toLowerCase();
  if (ext === "jpeg") ext = "jpg";
  /* 【网页/图床给的 webp 一律当 png】接收端不认 webp 后缀，发给它等于发碎图 */
  if (ext === "webp") ext = "png";
  if (ext === "svg+xml") return null;
  return { ext: ext, b64: m[2] };
}

/**
 * 一张图 → 一个 ``imageData`` 格子。
 *
 * 【为什么不用 imageUrl 格子】imageUrl 那条通道由宿主自己去下载，它写死
 * `User-Agent: Mozilla/5.0 (MengIME plugin panel)` 且**不带 Referer**。
 * Pixiv 的图床对无 Referer 请求一律 403——直接把图片地址塞进 imageUrl，
 * 用户只会看到一片空白框，还以为图挂了。走 net 通道自己下、拿到 base64
 * 再交给 imageData，才带得上 Referer。
 */
function picCell(d, height) {
  return {
    imageData: d.b64,
    imageExt: d.ext,
    imageHeight: height || 220,
    span: 1,
    text: "",
    commit: ""
  };
}

/** 宿主「带说明分享」通道前缀（与 PluginPanelRenderer.IMAGE_SHARE_COMMIT_PREFIX 一致） */
var IMGSHARE = "\uE008IMGSHARE\uE008";
/** 宿主「网络图片提交」通道前缀（与 PluginPanelRenderer.IMAGE_URL_COMMIT_PREFIX 一致） */
var IMGURL = "\uE007IMGURL\uE007";
/* 写剪贴板通道（与宿主 PluginPanelWindow.CLIPBOARD_PREFIX 逐字符一致）。
 * 前缀之后的原文直接进系统剪贴板，不上屏。
 *
 * 【为什么「复制说明文字」必须走它】说明文字是「图发完要粘上去的那段」。
 * 原来这一格 commit 直接给文字 = 上屏，用户还得全选再复制；而面板上屏
 * 是追加语义，点两下就得到两份一模一样的说明。走剪贴板就只动剪贴板，
 * 输入框里那几张图不受影响。 */
var CLIP = "\uE016CLIP\uE016";
/* X 分享卡片通道（与宿主 PluginPanelWindow.XCARD_PREFIX 逐字符一致）。
 * 前缀之后是 JSON：{theme,name,handle,date,verified,text,images,imageFit,stats,avatar,width,height}
 *
 * 【为什么不在插件里画】插件跑在 QuickJS 沙箱里：没有 Canvas、没有图片解码，
 * 只能产出声明式面板模型。而「帖子面板 + 头像 + 徽章 + 配图网格 + 数据行」
 * 是任意几何，面板原语排不出来。所以插件只给数据，几何由宿主算。 */
var XCARD = "\uE017XCARD\uE017";

/**
 * 缩略图 + 原图 两段式图片格。
 *
 * 【为什么面板里显示的图和点按发出去的图不是同一张】
 *   - 面板里：只要够看清是哪个画面。`?name=small` / master1200 已经够，
 *     几百 KB 的缩略图在键盘里解码快、几十张也不炸内存。
 *   - 点按：用户要的是那张作品的画质。解析类工具的价值就在「省掉自己去
 *     图站下载」这一步，发一张缩略图等于白解析。
 *
 * 格子的 `commit` 字段覆盖默认行为（由宿主支持，见 PluginPanelRenderer
 * 里 imageData / imageUrl 两处的 dataCommit / urlCommit）。
 *
 * @param thumb  缩略图 { b64, ext }，来自 net 通道（带 Referer 抓下来的）
 * @param fullUrl 原图地址，点按后由宿主下载
 * @param ref    下载原图时要带的 Referer（Pixiv 必备；X 的 pbs 不需要，传空）
 */
function thumbCell(thumb, fullUrl, ref, height) {
  var cell = {
    imageData: thumb.b64,
    imageExt: thumb.ext,
    imageHeight: height || 220,
    span: 1,
    text: "",
    commit: ""
  };
  if (fullUrl) {
    var payload = { url: fullUrl };
    if (ref) payload.ref = ref;
    cell.commit = IMGURL + JSON.stringify(payload);
  }
  return cell;
}

/** Pixiv 的 UA：空 UA 或默认 UA 会被 CDN 当爬虫挡掉 */
var PIXIV_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
/** Pixiv 图床与 ajax 接口都把 Referer 当必填项：不带 Referer 的请求回 403 */
var PIXIV_REF = "https://www.pixiv.net/";

/**
 * 从输入框里认作品号。
 *
 * Pixiv 的作品链接有一大堆历史写法，用户复制过来的往往是浏览器地址栏的原样，
 * 让他自己删掉前面的域名再打一遍作品号是没道理的：
 *   https://www.pixiv.net/artworks/153134808        （现行）
 *   https://www.pixiv.net/i/153134808               （旧版短链）
 *   https://www.pixiv.net/member_illust.php?illust_id=153134808
 *   https://i.pximg.net/img-original/img/…/153134808_p0.jpg  （图床直链）
 *   153134808                                       （直接打号）
 */
function pixivId(q) {
  var s = trim(q);
  if (!s) return "";
  var m = s.match(/artworks\/(\d{5,12})/);
  if (!m) m = s.match(/\/i\/(\d{5,12})/);
  if (!m) m = s.match(/illust_id=(\d{5,12})/);
  if (!m) m = s.match(/\/(\d{5,12})_p\d+\.(?:jpg|jpeg|png|gif|webp)/i);
  if (!m) m = s.match(/^(\d{5,12})$/);
  return m ? m[1] : "";
}

/** Pixiv 请求头：网页 ajax，登录态 = Cookie（PHPSESSID，长期有效）。
 *  不做 access_token：oauth 端点实测 918 封禁，短效 token 只会「老失效」。 */
function pixivHeaders() {
  var h = {
    "Referer": PIXIV_REF,
    "User-Agent": PIXIV_UA,
    "Accept": "application/json",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
  var ck = cookieFor("www.pixiv.net");
  if (ck) h["Cookie"] = ck;
  return h;
}
/** Pixiv 作品元数据地址（网页 ajax） */
function pixivMetaUrl(id) {
  return "https://www.pixiv.net/ajax/illust/" + id;
}
/** 分页表地址（网页 ajax） */
function pixivPagesUrl(id) {
  return "https://www.pixiv.net/ajax/illust/" + id + "/pages";
}

/**
 * Pixiv 的 ajax 接口统一包一层 {error, message, body}，这里统一拆包
 */
function pixivJson(r) {
  if (!r) return null;
  if (r.status !== 200) return null;
  var o;
  try { o = JSON.parse(r.body); } catch (e) { return null; }
  if (!o || o.error) return null;
  return o;
}

/**
 * 把两条通道的返回统一成一个形状。
 *
 * 【为什么必须归一化】两条通道不是「同一个接口换个域名」，而是两套完全
 * 不同的字段命名：
 *
 *   web ajax  {error:false, body:{ illustTitle, userName, pageCount,
 *                                  urls:{small,regular,original}, tags:["a","b"] }}
 *             分页在 /ajax/illust/{id}/pages 的 body[{urls:{…}}]
 *
 *   app-api   {illust:{ title, user:{name}, page_count,
 *                        image_urls:{square_medium,medium,large},
 *                        meta_single_page:{original_image_url},
 *                        meta_pages:[{image_urls:{…original}}],
 *                        tags:[{name:"a"}] }}
 *             没有 /pages 端点，多页就在 meta_pages 里
 *
 * 不归一化的话，渲染层要为每种通道写一遍取字段的代码，且任何一处漏改
 * 就是「有 token 反而什么都不显示」。这里统一成 web 那套命名，
 * 后面 800 行只认一套字段。
 */
function pixivNorm(jm) {
  if (!jm) return null;
  if (jm.body) return jm.body;                       // web ajax 原样
  var il = jm.illust;
  if (!il) return null;                              // 认不出的形状，交给上层报错
  // tags：app-api 是 [{name}]，web 是 ["a"]
  var tgs = [];
  if (il.tags && il.tags.length) {
    for (var i = 0; i < il.tags.length; i++) {
      var nm = il.tags[i] && il.tags[i].name;
      if (nm) tgs.push(nm);
    }
  }
  var iu = il.image_urls || {};
  var msp = il.meta_single_page || {};
  var mp = il.meta_pages || jm.meta_pages || [];
  return {
    illustTitle: il.title || "",
    userName: (il.user && il.user.name) || "",
    pageCount: il.page_count || mp.length || 1,
    urls: {
      small: iu.square_medium || iu.medium || "",
      regular: iu.medium || iu.large || "",
      original: msp.original_image_url || iu.large || ""
    },
    meta_pages: mp,
    tags: tgs
  };
}

/** 缩略图档：web 的 small、app 的 square_medium，谁有取谁 */
function pxThumb(u) {
  u = u || {};
  return u.small || u.square_medium || u.regular || u.medium || u.large || u.original || "";
}

/** 原图档：一定优先 original，退到 large/regular 是没办法的降级 */
function pxFull(u) {
  u = u || {};
  return u.original || u.large || u.regular || u.medium || u.small || u.square_medium || "";
}

/**
 * 把 i.pximg.net 的地址改写成指定尺寸档。
 *
 * 【为什么能这样改】pximg 的地址结构是
 *     https://i.pximg.net /c/<尺寸段>/ <目录>/img/<日期>/<作品号>_p<页>_<后缀>.<ext>
 * 尺寸段与文件名后缀是两个独立的开关，服务端按路径取对应的预生成文件：
 *     /c/250x250_80_a2/ … _square1200.jpg   → 250 方图（搜索列表默认给这个）
 *     /c/540x540_70/    … _master1200.jpg   → 长边 540（实测 360x540，59KB）
 *     /                 … _master1200.jpg   → 长边 1200（实测 800x1200，1.6MB）
 * 这三档都实测 200。
 *
 * 【但目录不是只有一种】搜索列表里混着两种目录：
 *     …/img-master/img/…    普通作品，后缀 _square1200（要改成 _master1200）
 *     …/custom-thumb/img/…  作者自定义封面，后缀 _custom1200
 * 后者**不能**把后缀改成 _master1200——实测 404；只换尺寸段、
 * 保留 _custom1200 才是 200（540 档 60KB / 1200 档 337KB）。
 * 所以下面先按目录判断要不要改后缀，不搞一刀切。
 *
 * spec 为空串表示去掉 /c/ 整段。
 */
function pxFit(u, spec) {
  var s = String(u || "");
  if (!s) return "";
  s = s.replace(/\/c\/[^\/]+\//, spec ? "/c/" + spec + "/" : "/");
  // custom-thumb 的自定义封面：尺寸段能换，文件名动不得
  if (s.indexOf("/custom-thumb/") >= 0) return s;
  // 普通作品：把 _square1200 / _1200x1200 之类统一成 _master1200
  s = s.replace(/_[^_\/]+\.(jpg|jpeg|png|gif|webp)$/i, "_master1200.$1");
  return s;
}

/** 面板显示档（540 长边，普通作品约 60KB、自定义封面约 60KB） */
function pxThumbUrl(u) {
  return pxFit(u, "540x540_70");
}

/** 点按发图档（普通作品去 /c/ 拿 master1200；自定义封面拿 1200 框） */
function pxBig(u) {
  // 自定义封面没有 master1200 这一档，只能给 1200x1200 框（实测 337KB）
  if (String(u || "").indexOf("/custom-thumb/") >= 0) return pxFit(u, "1200x1200");
  return pxFit(u, "");
}

/**
 * 解析总入口：只看链接，自己判断该走哪条链路。
 *
 * 【为什么不问用户「这是哪个站」】pixivId 与 xId 两条正则已经把这件事判完了：
 * Pixiv 作品号 5–12 位、X 推文号 15–25 位，区间不重叠，所以「先 X 后 Pixiv」
 * 这个顺序不会误判。让用户先选站再粘链接，是让他替代码做一次它本来就会做的
 * 判断，多一步还会点错。
 *
 * 【认站优先看输入框】用户可能停在结果页不动、直接换掉输入框里的链接再点入口，
 * 此时宿主送上来的 action 还是上一轮那一份（cmd/go/id 都是旧的）。若让 act.id
 * 抢先，他就会一直看到旧作品——所以 raw 非空时以 raw 为准，raw 空才用 act.id
 * （翻页、重抓这类点按本身不带输入，走的就是这条）。
 *
 * 【认出来就直接发请求】不再走「作品号 123456 → ⤓ 解析这个作品」那次确认。
 * 他粘链接这个动作已经表达了「解析它」，再点一次是同义反复。
 */
function autoParsePanel(ctx, act, query) {
  act = act || {};
  var raw = trim(query);
  var probe = raw || trim(act.id);
  if (probe) {
    /* 【严格纯链接】整条输入必须是「一条 URL」且域名在白名单里才认站。
       带正文、带引号/书名号/括号、带空格、非白名单域名一律不解析——
       这是 2.8.7 起的硬规则（host 逐段精确匹配，不再从长文本里捞 ID）。 */
    var hit = strictLinkId(probe);
    if (hit && hit.site === "x") {
      var ax = cloneAct(act);
      ax.cmd = "x"; ax.go = 1; ax.id = hit.id;
      return xPanel(ctx, ax, raw);
    }
    if (hit && hit.site === "pixiv") {
      var ap = cloneAct(act);
      ap.cmd = "parse"; ap.go = 1; ap.id = hit.id;
      return parsePanel(ctx, ap, raw);
    }
    if (hit && hit.site === "weibo") {
      var aw = cloneAct(act);
      aw.cmd = "weibo"; aw.go = 1; aw.id = hit.id;
      return weiboPanel(ctx, aw, raw);
    }
    /* 【微博并入万能解析后的「裸 ID」兜底】
       原先 `.微博 5000000000000000` 能直接抓，现在只剩 parse 这一个入口，
       所以这里补一条：**整段就是一个 ID**（一个 token，无空白/正文）才认。
       一并处理 X 的裸数字号（15–25 位）与微博短码（含字母的 8–10 位）：
         · 含字母的 8–10 位 → 只可能是微博短码（bid）
         · 纯数字 10–15 位 → 微博 mid（X 不会这么短）
         · 纯数字 20–25 位 → X 推文号（微博 mid 没这么长）
         · 纯数字 16–19 位 → 两边都可能，**不猜**，给一格让用户自己选。
       不猜的理由：猜错就是拿另一个站的接口去查，最后得到一句「取不到」。
       多一次点按比一次静默的错解析诚实。 */
    if (!hit && !/\s/.test(raw) && raw.length <= 25) {
      var pick = null;
      if (/^[A-Za-z0-9]{8,10}$/.test(raw) && /[A-Za-z]/.test(raw)) pick = "weibo";
      else if (/^\d{10,15}$/.test(raw)) pick = "weibo";
      else if (/^\d{20,25}$/.test(raw)) pick = "x";
      if (pick === "weibo") {
        var aw2 = cloneAct(act);
        aw2.cmd = "weibo"; aw2.go = 1; aw2.id = raw;
        return weiboPanel(ctx, aw2, raw);
      }
      if (pick === "x") {
        var ax2 = cloneAct(act);
        ax2.cmd = "x"; ax2.go = 1; ax2.id = raw;
        return xPanel(ctx, ax2, raw);
      }
      if (/^\d{16,19}$/.test(raw)) {
        /* 【用户敲的是 .微博 / .x 就按他说的来】长度撞车时最后的仲裁不是正则，
           是他刚敲的那个词：`.wb <号>` 就是要微博，`.推文 <号>` 就是要推文。
           两个都没说（从面板「万能解析」进的）才问一遍。 */
        var typed = "";
        try {
          typed = String(((ctx && ctx.input && ctx.input.cmdTyped) || (ctx && ctx.cmdTyped) || "")).toLowerCase();
        } catch (eT) { typed = ""; }
        var preferWb = typed === "wb" || typed === "weibo" || typed === "微博";
        var preferX = typed === "x" || typed === "tweet" || typed === "推特";
        if (preferWb) {
          var aw3 = cloneAct(act);
          aw3.cmd = "weibo"; aw3.go = 1; aw3.id = raw;
          return weiboPanel(ctx, aw3, raw);
        }
        if (preferX) {
          var ax3 = cloneAct(act);
          ax3.cmd = "x"; ax3.go = 1; ax3.id = raw;
          return xPanel(ctx, ax3, raw);
        }
        return { type: "tabs", tabs: [{ label: "万能解析", body: { type: "grid", cols: 1, cells: [
          { text: "这个数字号两边都像：微博 mid / X 推文号都在这个长度。点是哪一个？", commit: "" },
          { text: "按微博解析 " + raw, commit: ACTION + JSON.stringify({ cmd: "weibo", go: 1, id: raw }) },
          { text: "按推文解析 " + raw, commit: ACTION + JSON.stringify({ cmd: "x", go: 1, id: raw }) },
          backCell()
        ] } }] };
      }
    }
  }
  var e0 = [];
  if (!raw) {
    e0.push({ text: "在输入框粘贴一条纯链接（整段只有链接本身），认出是哪家就走哪条路。", commit: "" });
    e0.push({ text: "Pixiv：pixiv.net/artworks/123456、/i/123456、?illust_id=123456、i.pximg.net 图床直链", commit: "" });
    e0.push({ text: "X / 推特：x.com/…/status/123…、twitter.com/…、/i/status/…，以及 fixupx、fxtwitter、vxtwitter、fixvx 镜像", commit: "" });
    e0.push({ text: "微博：m.weibo.cn/status/短码、m.weibo.cn/detail/数字、weibo.com/uid/短码", commit: "" });
    e0.push({ text: "⚠ 只认纯链接：带正文的复合内容或非白名单域名不会被解析。", commit: "" });
  } else {
    e0.push({ text: "不是可解析的纯链接：", commit: "" });
    e0.push({ text: String(raw).slice(0, 90), commit: "" });
    e0.push({ text: "请只粘贴 X / Pixiv / 微博 的纯链接（整段只有链接，不要带正文或其它字符）。", commit: "" });
  }
  e0.push({ text: "🕘 解析历史（72h）", commit: ACTION + JSON.stringify({ cmd: "ahist" }) });
  e0.push(backCell());
  return { type: "tabs", tabs: [{ label: "万能解析", body: { type: "grid", cols: 1, cells: e0 } }] };
}

/** 浅拷一份 act。转交前必须拷贝：下游面板会往 act 里写 page 之类的字段。 */
function cloneAct(a) {
  var o = {};
  for (var k in a) {
    if (Object.prototype.hasOwnProperty.call(a, k)) o[k] = a[k];
  }
  return o;
}

/**
 * 万能解析：Pixiv 作品 → 图。
 *
 * 【为什么走官方 ajax 而不是扒页面 HTML】Pixiv 的作品页是纯前端渲染，
 * HTML 里根本没有图片地址（全靠 JS 拼 ajax）；而 `/ajax/illust/{id}`
 * 是页面自己也在用的同一个接口，字段稳定、无需登录即可读公开作品。
 * 扒 DOM 只能拿到骨架，解析官方接口拿到的才是全套数据。
 *
 * 【跨轮状态同样从 netResponses 推】理由见 girlPanel 顶部的说明：
 * 宿主每轮拿同一份 action 重调 renderPanel，act.page 之类的字段改不动
 * 下一轮。所以这里的分支判据是「ctx 里有没有 meta / pages / pic 的响应」。
 * 页码由用户点按产生（每次都写在 commit 里），不靠跨轮递增。
 */
function parsePanel(ctx, act, query) {
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  act = act || {};
  var raw = trim(query);
  var id = act.id || pixivId(raw);

  // ---- 入口：先看清输入框里是什么，别急着发请求 ----
  if (!act.go) {
    var e0 = [];
    if (!raw) {
      e0.push({ text: "在输入框粘贴 Pixiv 作品链接，或直接打作品号。", commit: "" });
      e0.push({
        text: "认得的写法：pixiv.net/artworks/123456、/i/123456、illust_id=123456、以及 i.pximg.net 的图床直链。",
        commit: ""
      });
    } else if (!id) {
      e0.push({ text: "认不出作品号：", commit: "" });
      e0.push({ text: String(raw).slice(0, 90), commit: "" });
      e0.push({ text: "粘贴作品页链接，或直接打数字作品号。", commit: "" });
    } else {
      e0.push({ text: "作品号 " + id, commit: "" });
      e0.push({ text: "⤓ 解析这个作品", commit: ACTION + JSON.stringify({ cmd: "parse", go: 1, id: id }) });
    }
    e0.push(backCell());
    return { type: "tabs", tabs: [{ label: "万能解析", body: { type: "grid", cols: 1, cells: e0 } }] };
  }

  if (!id) return msgPanel("没有作品号，解析不了。", { cmd: "parse" }, "万能解析");

  var page = act.page == null ? 0 : act.page;
  var back = { cmd: "parse", go: 1, id: id };

  var rMeta = findResp(ctx, "meta");
  var rPages = findResp(ctx, "pages");
  /* 【2.8.9 历史加速】72h 内解析过这个作品 → 把上次的 meta/pages 响应塞回
   * netResponses，阶段 1 直接跳过（零请求）。「重新抓」没有独立令牌，
   * 由 act.go 重进即可；想强制重抓用「↻」那格（act.rf=1）。 */
  if (!rMeta && !act.rf) {
    var pRec = apCacheGet(ctx, "pixiv", id);
    if (pRec) {
      apCacheInject(ctx, pRec);
      rMeta = findResp(ctx, "meta");
      rPages = findResp(ctx, "pages");
    }
  }
  // 不再有 "pic" 响应：缩略图改由宿主的 imageUrl 格子下载（见下面阶段 2 的说明）

  // ---- 阶段 1：还没有元数据 → 一次把元数据与分页表都取回来 ----
  if (!rMeta) {
    var hdr = pixivHeaders();
    /* 【网页 ajax 的返回结构】{error:false, body:{...}}，分页在 /pages 的
     * body[]。meta 与 pages 两条一起发。 */
    return {
      type: "net",
      waiting: "正在取 Pixiv 作品 " + id + "…",
      requests: [
        { id: "meta", url: pixivMetaUrl(id), method: "GET", headers: hdr },
        { id: "pages", url: pixivPagesUrl(id), method: "GET", headers: hdr }
      ]
    };
  }

  if (rMeta.status === 403 || rMeta.status === 503) {
    var hasCk = !!cookieFor("www.pixiv.net");
    if (!hasCk) {
      return msgPanel(
        "Pixiv 挡住了这次请求（HTTP " + rMeta.status + "）。\n" +
        "未配登录态。可点下方按钮在面板里直接登录 Pixiv，或去设置里填 PHPSESSID。\n" +
        "⤓ 面板内登录 Pixiv：",
        back, "万能解析",
        { webviewUrl: "https://www.pixiv.net/login.php", webviewHeight: 340 }
      );
    }
    /* 【已登录仍 403：多半是 Pixiv 账号的「閲覧制限」没放开】
     * Pixiv 把 R-18 作品对「未在设置里选显示」的账号整页挡掉（网页也是 403），
     * 不是 Cookie 读不到、也不是接口参数写错——登录态是好的，是账号设置里
     * 那两档「R-18(18歳以上)」「R-18G」还停在「表示しない」。
     * 所以这里不写「拿不到」，直接把人送到 Pixiv 的閲覧制限设置页去打开开关：
     * 这一个页面里两个开关一起勾上，回面板点「↻ 重试」即可。 */
    return msgPanel(
      "Pixiv 挡住了这次请求（HTTP " + rMeta.status + "）。\n" +
      "登录态是好的，但 Pixiv 账号的「閲覧制限」里 R-18 还停在「表示しない」——\n" +
      "站方对没打开这个开关的账号整页拦掉（网页打开也是 403）。\n\n" +
      "去下面这个页面，把「R-18(18歳以上)」「R-18G」都改成「表示する」，\n" +
      "再回面板点「↻ 重试」：\n" +
      "⤓ 打开 Pixiv 閲覧制限设置：",
      back, "万能解析",
      { webviewUrl: "https://www.pixiv.net/settings/viewing", webviewHeight: 380 }
    );
  }
  if (rMeta.status !== 200) return netFail(rMeta, "Pixiv 接口", back);

  var jm = pixivJson(rMeta);
  var b = pixivNorm(jm);
  if (!b || !trim(b.illustTitle)) {
    // 接口用 200 回 {"error":true,"message":""} 表示作品不存在，别当成网络故障
    /* 【「取不到」也分两种】已删除/ID 不存在 → 无解；限制级作品 → 是账号
     * 「閲覧制限」没开，所以顺带给一格直达设置页，别只丢一句「可能是限制级」。 */
    return msgPanel(
      "作品 " + id + " 取不到数据。\n" +
      "可能是作品已删除、ID 不存在，或属于限制级作品。\n" +
      "若是限制级：把 Pixiv「閲覧制限」里的 R-18 两档改成「表示する」再重试。\n" +
      "⤓ 打开 Pixiv 閲覧制限设置：",
      back, "万能解析",
      { webviewUrl: "https://www.pixiv.net/settings/viewing", webviewHeight: 380 }
    );
  }
  var title = trim(b.illustTitle) || "（无题）";
  var author = trim(b.userName) || "（佚名）";
  var total = b.pageCount || 1;

  // 分页表：拿不到就退回封面（单页作品常常就是这条 404）
  // 【缩略图与原图分两列存】面板里要缩略图（快、省内存），点按要原图（画质）。
  // Pixiv 恰好两样都给：urls.small / urls.regular 是缩好的，
  // urls.original 是原图。以前只取 regular 一档，点按发出去的也是那张 1200px 的
  // 压缩图——用户以为「解析=拿原图」，实际拿到的是缩略图的放大版。
  //
  // 【两个来源取分页】web 走 /pages 的 body[]，app 走 meta_pages[]
  // （pixivNorm 已把它塞进 b.meta_pages）。谁有就用谁，单页作品两处都空，
  // 落到 b.urls 的封面。
  var thumbs = [];
  var fulls = [];
  /* 卡片用中档（regular 1200 长边，约 200–400KB）：原图动辄 5–8MB，
   * 卡片要下 9 张，用原图既慢又容易撞 24MB 上限 / OOM 变成黑块。 */
  var mids = [];
  /* 每页的原始像素宽高：卡片按它算图框高度（框=原比例，图绝不裁切）。
   * web 的 /pages body[] 每项带 width/height；app 的 meta_pages 没这两个字段，
   * 那就留 0，由下方退回 b.width/b.height（作品封面尺寸），再不行才 16:9。 */
  var pageWH = [];
  var list = [];
  var jp = pixivJson(rPages);
  if (jp && jp.body && jp.body.length) {
    list = jp.body;
  } else if (b.meta_pages && b.meta_pages.length) {
    list = b.meta_pages;
  }
  for (var i = 0; i < list.length; i++) {
    var uu = (list[i] && (list[i].urls || list[i].image_urls)) || {};
    thumbs.push(pxThumb(uu));
    fulls.push(pxFull(uu));
    /* 中档：web 的 regular（1200 长边）/ app 的 image_urls.large */
    mids.push(uu.regular || uu.large || uu.medium || uu.original || pxFull(uu));
    pageWH.push({ w: Number(list[i] && list[i].width) || 0,
                  h: Number(list[i] && list[i].height) || 0 });
  }
  if (!thumbs.length) {
    thumbs.push(pxThumb(b.urls));
    fulls.push(pxFull(b.urls));
    mids.push((b.urls && (b.urls.regular || b.urls.large)) || pxFull(b.urls));
    pageWH.push({ w: Number(b.width) || 0, h: Number(b.height) || 0 });
  }

  // 两列长度必须一致，否则页码会串位
  if (thumbs.length !== fulls.length) fulls = thumbs.slice();
  var urls = thumbs;
  urls = urls.filter(function (u) { return !!u; });
  if (!urls.length) return msgPanel("这个作品没有可取到的图片地址。", back, "万能解析");
  if (page >= urls.length) page = 0;

  /* ---- 阶段 2：渲染（不再每轮只取一张） ----
   *
   * 【为什么删掉了「先发 net 请求取缩略图」这一段】
   * 旧实现每轮只取当前那一页的缩略图，于是 n 页作品要看 n 轮：点页码 → 重新
   * renderPanel → 又发一个请求。用户说的「一个链接里有 9 张图，我要一次看到 9 张」
   * 正是这个行为的反面。
   *
   * 旧路线的硬约束是宿主单轮请求上限 8 条，而 9 张图需要 9 条，且超限时整条
   * net 指令会被丢弃（不是截断）。所以「加请求」这条路走不通。
   *
   * 新路线绕开 net 通道：缩略图交给 `imageUrl` 格子，由宿主在渲染时各自后台
   * 下载——这些下载不占 net 配额，9 张、20 张都只花 0 个请求。
   * 曾经走不通的原因是 `imageUrl` 那条下载路径不带 Referer，而 pximg 无 Referer
   * 必回 403；宿主已补上 `imageRef` 字段（PluginPanelRenderer v1.12），
   * 实测同一张图：无 Referer 403、带 Referer 200（45KB）。
   *
   * 点按仍然发原图：格子的 `commit` 走 IMGURL + ref，宿主下载原图再直插。
   */

  // ---- 阶段 3：渲染 ----
  var cells = [];

  /* 【一次铺多少张】9 张是用户明确的上限（三行三列，好数好看）。
   * 多于此的作品不再用「翻页看一张」，而是「这一屏 9 张 + 换下一屏 9 张」。 */
  var PAGE_SIZE = 9;
  var pages = Math.ceil(urls.length / PAGE_SIZE);
  if (page >= pages) page = 0;
  var start = page * PAGE_SIZE;
  var end = Math.min(start + PAGE_SIZE, urls.length);

  /* 【动图（ugoira）单独说明】
   * Pixiv 的动图作品在静态接口里也是一串静态帧，真正的帧序列是 zip 包，
   * 须转码才能播放。插件不做转码（要把整包下下来再编码，键盘面板里也不该干这事），
   * 所以照常显示帧图，另给一格作品页链接——点过去能看到真的动。 */
  var isUgoira = (b.illustType === 2);

  // 三列铺图：九张正好三行，一眼数得清
  cells.push({ text: "═══ " + title + " ═══", commit: "", span: 3 });
  cells.push({
    text: "作者 " + author + "　作品号 " + id + (isUgoira ? "　🎞 动图" : ""),
    commit: "",
    span: 3
  });
  if (total > 1) {
    var range = urls.length > PAGE_SIZE
      ? "，本屏第 " + (start + 1) + "–" + end + " 张"
      : "";
    cells.push({ text: "共 " + total + " 张" + range, commit: "", span: 3 });
  }

  /* 【九张图一次上屏】
   * 每格给 `imageUrl`（缩略图档，540 长边约 45KB）+ `imageRef`（Referer 必填，
   * 否则 pximg 回 403），宿主会各自后台下载、不占 net 请求配额。
   * `commit` 覆盖点按行为：发原图（original 档），带 Referer 抓下来再直插。
   * 缩略图与原图分开，是因为「看着挑」和「发出去的画质」是两件事。 */
  for (var k = start; k < end; k++) {
    var thumb = urls[k];
    var full = fulls[k] || thumb;
    if (!thumb) continue;
    cells.push({
      imageUrl: thumb,
      imageRef: PIXIV_REF,
      imageHeight: 150,
      span: 1,
      text: "",
      /* cap 让「点图发原图」也带上作品说明：图插进输入框后，宿主会把这段
       * 写进剪贴板，用户按发送前粘一下就成一条完整内容（详见宿主 IMGURL 通道）。 */
      commit: IMGURL + JSON.stringify({
        url: full, ref: PIXIV_REF,
        cap: title + (author ? " —— " + author : "") +
          "\nhttps://www.pixiv.net/artworks/" + id
      })
    });
  }
  cells.push({ text: "↑ 点图发原图", commit: "", span: 3 });

  /* 【一次分享这一屏的全部图】
   * 点图发原图只能一张一张发，而 Pixiv 一个作品动辄好几张。宿主 IMGSHARE 现已
   * 支持 urls 数组（ACTION_SEND_MULTIPLE），一屏的图可以打包成一条消息发走。
   * 说明里带上标题与作者，接收端能看出这是谁的作品。pximg 无 Referer 必 403，
   * 所以 ref 必须传——和 imageRef 用的是同一个来源。 */
  var shareList = [];
  for (var sk = start; sk < end; sk++) {
    var sf = fulls[sk] || urls[sk];
    if (sf) shareList.push(sf);
  }
  if (shareList.length > 1) {
    var pcap = title + (author ? " —— " + author : "") + "\nhttps://www.pixiv.net/artworks/" + id;
    cells.push({
      text: "⤴ 分享这一屏 " + shareList.length + " 张",
      commit: IMGSHARE + JSON.stringify({
        urls: shareList,
        ref: PIXIV_REF,
        cap: pcap,
        name: title + "_" + id
      }),
      span: 3
    });
    /* 宿主会在分享前把这段自动放进剪贴板；这里留一格手动兜底，理由同 X 面板。 */
    cells.push({ text: "📋 复制说明文字（多图发送后粘贴）", commit: CLIP + pcap, span: 3 });
  } else if (shareList.length === 1) {
    var pcap1 = title + (author ? " —— " + author : "") + "\nhttps://www.pixiv.net/artworks/" + id;
    cells.push({
      text: "⤴ 分享这张（带说明）",
      commit: IMGSHARE + JSON.stringify({
        url: shareList[0],
        ref: PIXIV_REF,
        cap: pcap1,
        name: title + "_" + id
      }),
      span: 3
    });
  }

  // 标签：Pixiv 的 tag 常常几十个，取前 8 个够看出这是什么作品
  /* 【tags 三种形状】web 的 body.tags 是对象 {authorId,isLocked,tags:[{tag}]}；
   * app 归一化后是字符串数组；老版 web 直接是数组。统一压平成字符串数组，
   * 否则对象一路传进 pBuildCard，(card.tags||[]).slice 直接 not a function。 */
  var tags = b.tags || [];
  if (!tags.length && tags.tags) tags = tags.tags;
  if (tags.length && typeof tags[0] !== "string") {
    var _tg = [];
    for (var _ti = 0; _ti < tags.length; _ti++) {
      var _tn = tags[_ti] && (tags[_ti].tag || tags[_ti].name);
      if (_tn) _tg.push(String(_tn));
    }
    tags = _tg;
  }
  if (tags.length) {
    cells.push({
      text: "标签：" + tags.slice(0, 8).join("、") + (tags.length > 8 ? " …" : ""),
      commit: "",
      span: 3
    });
  }

  // 作品页链接：动图必须给（帧序列没法直接发），静态图也给一份便于溯源
  cells.push({
    text: "🔗 作品页链接" + (isUgoira ? "（动图请在这里看）" : ""),
    commit: "https://www.pixiv.net/artworks/" + id,
    span: 3
  });
  /* ---- 画成 Pixiv 卡片 ----
   * 版式全在插件里算（配色、圆角、间距、标签折行、图框高度），宿主只负责把指令
   * 翻成像素 —— 与 X 卡片同一套协议（PluginCanvasDrawer 的 Canvas 2D 命令流）。
   * 图用缩略图档（540 长边）而不是原图：原图宽 3000px 上下、单张几 MB，宿主的
   * 下载上限会直接拒掉而变成空框。pxThumbUrl 同样要 Referer 才能下（pximg 规则）。
   */
  /* 【直接用缩略图档，别再改写】fulls 是原图（/img-original/…_p0.jpg），
   * pxThumbUrl 的改写规则是给 /img-master/ 目录用的：把原图改写出的
   * …/img-original/…_master1200.jpg 是个 404 地址——面板缩略图用的是
   * thumbs（本来就是 540 档）所以正常，卡片图源却 404，媒体区只剩黑底。 */
  /* 【卡片用原图档】之前修「黑块」时换成了 thumbs[0]（540px 小图），结果图不黑了
   * 却糊了——1080 宽的卡片拉一张 540 宽的图正好模糊一倍。黑块的真正原因是
   * pxThumbUrl 对原图路径的无效改写，直接用原图地址本身完全可达（实测 200，
   * 6MB 级也在宿主 24MB 下载上限内），带 ref（Referer）即可。 */
  var pCardImg = fulls[0] || thumbs[0] || urls[0] || "";
  var pWH = pageWH[0] || { w: 0, h: 0 };
  if (!pWH.w || !pWH.h) pWH = { w: Number(b.width) || 0, h: Number(b.height) || 0 };
  /* 【多图进卡片】以前 P 卡只放第一张，多页作品在卡片上只能看到一个画面。
   * 现在把前 4 张原图（拿不到就退回缩略图）一起给 pBuildCard，版式照 X 卡
   * 分格：2 张一行两格、3 张左一右二、4 张两行两格。 */
  var pCardImgs = [];
  var pCardRefs = [];
  /* 【最多 9 张 · 用中档】原图改中档（1200 长边）后单张 200–400KB，九张一起下也
   * 不会拖慢到黑屏；分辨率对 1080 宽卡片（最多三列，单格 ≤360px）绰绰有余。 */
  for (var pi4 = 0; pi4 < 9; pi4++) {
    var pu4 = mids[pi4] || fulls[pi4] || thumbs[pi4] || urls[pi4] || "";
    if (!pu4) break;
    pCardImgs.push(pu4);
    pCardRefs.push(PIXIV_REF);
  }
  if (!pCardImgs.length) pCardImgs.push(pCardImg);
  /* 【画布跟随图片分辨率】图是原档（动辄 2000+ 宽），画布却恒 1080 宽，
   * 宿主把原图缩进 1080 框等于白白丢了分辨率。画布宽度取「max(1080, 图宽)」，
   * 封顶 2160（宿主 draw 的 width 上限）；排版按 s=W/1080 等比缩，任意宽度成立。
   * 1080 下限保文字观感：小图作品不该把作者行缩成一团。 */
  var pCardW = Math.min(2160, Math.max(1080, Math.round(pWH.w || 1080)));
  var pCardSpec = pBuildCard({
    id: id, title: title, author: author, pageCount: total,
    tags: tags, image: pCardImg, imageRef: PIXIV_REF,
    /* 【P 卡可开关段落】设置里 pCardTags/pCardFoot 为 "false" 时整段不画
     * （switch 传字符串，pBuildCard 里显式比 "false"，与 X 卡同规则）。 */
    showTags: st.pCardTags, showFoot: st.pCardFoot,
    /* 作者头像：meta 顶层没有 profileImageUrl，它藏在 userIllusts 里
     * （多数项为 null，翻到第一个非空取其 profileImageUrl，_50.jpg）。
     * 升到 _170.jpg 更清晰（实测两档都 200），下不到还有 pBuildCard 里的首字渐变兜底。 */
    avatar: (function () {
      var ui = b.userIllusts || {};
      for (var k in ui) {
        if (ui[k] && ui[k].profileImageUrl) return String(ui[k].profileImageUrl).replace("_50.jpg", "_170.jpg");
      }
      return "";
    })(),
    avatarRef: PIXIV_REF,
    imageW: pWH.w, imageH: pWH.h,
    images: pCardImgs, imageRefs: pCardRefs
  }, pCardW);
  /* 【预览页设置抽屉】与 X 卡同一协议：宿主 showPngPreview 渲染 settingChips
   * 成「⚙ 设置」抽屉，点选项写回同名插件设置（manifest 白名单里已声明
   * pCardTags/pCardFoot），下次合成按新值。选项写作 "value|显示名"。 */
  pCardSpec.settingChips = [
    { key: "pCardTags", label: "标签行", options: ["true|显示", "false|隐藏"] },
    { key: "pCardFoot", label: "链接行", options: ["true|显示", "false|隐藏"] }
  ];
  /* 【2.8.10 设置立刻生效】同 X 卡：点设置项后宿主把这条 action 再送一遍，
   * 直接返回新的指令表，宿主重画预览（走 2.8.9 的解析缓存，零请求）。 */
  pCardSpec.recompose = { cmd: "parse", go: 1, id: id, rc: 1 };
  if (act.rc) return { canvasSpec: pCardSpec };
  cells.push({
    text: "🖼 画成 Pixiv 卡片（" + pCardSpec.width + "×" + pCardSpec.height + "）",
    commit: XCARD + JSON.stringify(pCardSpec),
    span: 3
  });

  /* 翻屏条：按「屏」而非按「张」。
   * 旧版一屏一张图，所以页码条是逐张的；现在一屏 9 张，逐张页码会有几十个按钮，
   * 一屏放不下也没人愿意数。改成每屏一个按钮，命中已有 PAGE_SIZE 语义。 */
  if (pages > 1) {
    for (var p = 0; p < pages; p++) {
      var from = p * PAGE_SIZE + 1;
      var to = Math.min((p + 1) * PAGE_SIZE, urls.length);
      cells.push({
        text: (p === page ? "● " : "○ ") + from + "–" + to,
        commit: ACTION + JSON.stringify({ cmd: "parse", go: 1, id: id, page: p })
      });
    }
  }
  cells.push({
    text: "↻ 重新抓一次",
    // rf=1 跳过解析缓存，强制重新联网（同 X 的 tk 递增）
    commit: ACTION + JSON.stringify({ cmd: "parse", go: 1, id: id, page: page, rf: 1 }),
    span: 3
  });
  // 返回上一级（万能解析入口），不是主菜单
  cells.push(backCell({ cmd: "parse" }));
  /* 【2.8.9 手动解析入历史 + 存缓存】与 X 面板同一套：这次解析成功就把作品
   * 写进 72h 解析历史（k:"ap"），并把 meta/pages 响应存成 k:"apc" 供下次
   * 直接复用。autoStore 由宿主在渲染前静默执行（reRender=false），
   * 不会打断当前这一页。 */
  var pSum = title + (author ? " —— " + author : "");
  var pItem = { k: "ap", site: "pixiv", id: id, ts: Date.now(),
                sum: pSum.slice(0, 200), url: "https://www.pixiv.net/artworks/" + id };
  var pCache = apCacheRec("pixiv", id, [rMeta, rPages]);
  return {
    type: "tabs",
    autoStore: apStoreCommit(ctx, pItem, pCache),
    tabs: [{
      label: "解析 " + id,
      body: { type: "grid", cols: 3, cells: cells }
    }]
};
}

