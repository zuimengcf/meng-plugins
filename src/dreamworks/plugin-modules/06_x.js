/* ============================ 6. X / 推特 作品解析 ============================ */

/**
 * 浏览器 UA：给翻译端点用（见 X_TRANS）。
 * 不用「MengIME 自标识」——这类公开端点不认爬虫自述。
 */
var X_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
/**
 * fxtwitter 网页域名（不是它的 API）。
 *
 * 【为什么走网页而不走 api.fxtwitter.com】api 端已全挂：/i/status/{id}、
 * /2/status/{id}、/{作者}/status/{id} 一律
 * `{"code":404,"message":"NOT_FOUND","tweet":null}`，换 UA（Chrome /
 * Twitterbot / 空）都不变，连试 6 次全 404。vxTwitter（403 挑战页）、
 * fixupx（DNS 不通）、cdn.syndication（403）、publish.oembed（403）也全灭。
 *
 * 但用户浏览器能打开 fxtwitter.com/i/status/{id} 本身——它按 UA 分流：
 * 浏览器 UA 被 302 踢回 x.com，Twitterbot/1.0 才吐出带 og 标签的空壳页。
 * 那份 og 元数据（作者名 / handle / 正文 / 原图 / 图宽高）就是现在唯一
 * 稳定的数据源，所以这里只认「网页 + bot UA」这一条路。
 */
var FX_WEB = "https://fxtwitter.com";
/** 拿 og 元数据必须用这个 UA：实测 Twitterbot/1.0 才 200，浏览器 UA 被 302 走 */
var FX_BOT_UA = "Twitterbot/1.0";
/**
 * 谷歌翻译免费端点（无 key），POST 表单。
 *
 * 【为什么是 POST 而不是最常用的 GET】
 * translate.googleapis.com/translate_a/single?client=gtx 与 clients5 的
 * GET 形式在这台机器上都会 302 到 google.com/sorry（Google 对无积分出口
 * IP 的风控挑战，换 UA、换 UA 为 curl/空 都没用、translate.google.cn 404）。
 * 同一条 clients5 路径换成 POST + 浏览器 UA 就回 200 —— POST 不在那套
 * 风控的触发条件里。响应是 [[译文, 源语言]]，只有一段。
 */
var X_TRANS = "https://clients5.google.com/translate_a/t?client=dict-chrome-ex";
/** 翻译请求的正文上限：实测 4500 字还能 200，6000 就 000 了，留足余量 */
var X_TRANS_MAX = 4000;

/**
 * 从输入框里认推文 ID。
 *
 * 用户粘过来的可能是原站也可能是各种镜像/补全域名，都收：
 *   https://x.com/user/status/2131563956326285496
 *   https://twitter.com/user/status/2131563956326285496?s=46
 *   https://fixupx.com/user/status/2131563956326285496     （镜像，常被用来转发）
 *   https://fxtwitter.com/user/status/…／vxtwitter.com/…
 *   https://x.com/i/status/2131563956326285496             （不带用户名的短链）
 *   2131563956326285496                                    （直接打号）
 *
 * 【为什么不像 pixiv 那样只要号】推文的 show 接口需要「作者名或 i」+ id，
 * 但 fxtwitter 支持 /i/status/{id} 这种不带作者名的写法，所以只要 id 就够。
 */
function xId(q) {
  var s = trim(q);
  if (!s) return "";
  var m = s.match(/(?:twitter|x|fixupx|fxtwitter|vxtwitter|fixvx)\.(?:com|net)\/[^\/\s]+\/status\/(\d{15,25})/i);
  if (!m) m = s.match(/\/i(?:^|\/)status\/(\d{15,25})/i);
  if (!m) m = s.match(/status\/(\d{15,25})/i);
  if (!m) m = s.match(/^(\d{15,25})$/);
  return m ? m[1] : "";
}

/**
 * 把推文时间裁成「2026-12-14 18:16」。
 *
 * fxtwitter 给的是 `Mon Dec 14 18:16:54 +0000 2026` 这种 C 风格字符串，
 * 整串塞进面板是第一眼最像「没处理过」的东西。这里只取有用的一半：
 * 月日与时分。年份在热榜、新闻这类场景里几乎不参与判断，留着只会挤掉正文。
 * 解析失败就原样返回——宁可难看，也不能把时间弄丢。
 */
/**
 * 【从推文号还原发帖时间】X 的推文号是 snowflake：
 *   高位（丢弃低 22 位后）就是毫秒时间戳，起点 1288834974657（2010-11-04）。
 * 为什么要它：我们只抓 fxtwitter 的 og 空壳页，那份 HTML 里**根本没有时间**
 * （xOgTweet 明确写了 created_at 给不出），所以时间行一直是空的。
 * 推文号本身带时间，能算出来，而且比任何页面字段都稳。
 *
 * 【为什么不用 BigInt】沙箱是 QuickJS，BigInt 不保证有；18–19 位的数用
 * double 直接算会丢精度。这里做十进制长除法：逐位除 4194304（2^22）拿商，
 * 商最大约 5e11，远在 double 的精确范围内。
 */
function xIdMs(id) {
  var s = String(trim(String(id == null ? "" : id))).replace(/^0+/, "");
  if (!/^\d+$/.test(s)) return 0;
  var D = 4194304, q = "", r = 0;
  for (var i = 0; i < s.length; i++) {
    r = r * 10 + (s.charCodeAt(i) - 48);
    var d = Math.floor(r / D);
    if (q.length || d) q += d;
    r -= d * D;
  }
  var n = Number(q || "0");
  if (!isFinite(n) || n <= 0) return 0;
  return n + 1288834974657;
}
/** 推文号 → 东八区「YYYY-MM-DD HH:MM」。沙箱没有 tz 库，显式加 8 小时再读 UTC 字段。 */
function xIdTime(id) {
  var ms = xIdMs(id);
  if (!(ms > 0)) return "";
  var d = new Date(ms + 8 * 3600 * 1000);
  var p = function (n) { return n < 10 ? "0" + n : "" + n; };
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) +
    " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
}
function xDateFmt(raw) {
  var t = trim(raw);
  if (!t) return "";
  var m = t.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{2}):(\d{2})/);
  if (!m) return t;
  var MON = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
              Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
  var mm = MON[m[1]] || "";
  if (!mm) return t;
  var dd = m[2].length < 2 ? "0" + m[2] : m[2];
  var yy = (t.match(/\s(\d{4})\s*$/) || [])[1] || "";
  return (yy ? yy + "-" : "") + mm + "-" + dd + " " + m[3] + ":" + m[4];
}

/**
 * 把「链接 + 紧跟的正文」拆成两半。
 *
 * 【为什么要拆】从别处复制推文时，选中范围往往把链接和正文一起带进来：
 *   https://x.com/xxx/status/2132540349994438860This week, Chat and Work…
 * 中间没有空格、没有换行，整串当成一个 URI 是坏的，当成一句话又很长。
 * 正则只认到 15–25 位数字为止，后面的所有内容都算「附带正文」。
 *
 * 【附带的正文不参与出图】正文以接口返回的为准——用户手上那份可能是
 * 复制时被截断、被加过「转自」前缀的。这里拆出来只为了两件事：
 * 一是别把那一长串当成链接显示（看着像没处理过），二是能明确告诉用户
 * 「你粘的正文我看到了，但用的是推文原文」。
 */
function xSplitInput(q) {
  var t = trim(q);
  if (!t) return { link: "", rest: "" };
  var m = t.match(/^([\s\S]*?\/status\/\d{15,25})([\s\S]*)$/i);
  if (m) return { link: trim(m[1]), rest: trim(m[2]) };
  var m2 = t.match(/^(\d{15,25})([\s\S]*)$/);
  if (m2) return { link: "", rest: trim(m2[2]) };
  return { link: "", rest: "" };
}

/** 这条推文的规范链接。
 *
 *  【为什么不用用户粘的那串】用户经常把链接和正文一起粘进来（`…/status/123正文`），
 *  那串东西既不能当链接用、显示出来又难看。ID 已经解析出来了，
 *  链接就该由 ID 重新拼，而不是把用户的原文截一段。
 */
function xLink(id) {
  return "https://x.com/i/status/" + id;
}

/** HTML 实体解码：og 里正文与作者名会带 &amp; / &#39; / &#x…; */
function xHtmlDec(s) {
  return String(s == null ? "" : s)
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/"/gi, "\"").replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) {
      var n = parseInt(h, 16);
      return (n > 0xffff && String.fromCodePoint) ? String.fromCodePoint(n) : String.fromCharCode(n);
    })
    .replace(/&#(\d+);/g, function (_, d) {
      var n = parseInt(d, 10);
      return (n > 0xffff && String.fromCodePoint) ? String.fromCodePoint(n) : String.fromCharCode(n);
    });
}
/**
 * 把 <meta> 抓成一张表（键名小写）。
 *
 * 【为什么不用现成 HTML 解析】插件沙箱没有 DOM，而且我们要的只是 head 里
 * 那十来条标签：实测 fxtwitter 的空壳页 3.5KB，og 全在 head 一行里。
 * property 与 content 谁在前不一定，name 与 property 也混用（twitter:* 用
 * name 的站更多），所以两种都试。同键只认第一条——og:image 与 twitter:image
 * 同值时不必被后者覆写。
 */
function xOgTags(html) {
  var out = {};
  var re = /<meta\b[^>]*>/gi;
  var t;
  while ((t = re.exec(html))) {
    var tag = t[0];
    var p = tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i);
    var c = tag.match(/content\s*=\s*"([^"]*)"/i) || tag.match(/content\s*=\s*'([^']*)'/i);
    if (!p || !c) continue;
    var k = String(p[1]).toLowerCase();
    if (!out[k]) out[k] = xHtmlDec(c[1]);
  }
  return out;
}
/** 头像：fxtwitter 把作者头像挂在 apple-touch-icon 上（页面里唯一不是自家 logo 的图标） */
function xOgAvatar(html) {
  var s = String(html || "");
  var m = s.match(/rel\s*=\s*"apple-touch-icon"[^>]*href\s*=\s*"([^"]+)"/i)
       || s.match(/href\s*=\s*"([^"]+)"[^>]*rel\s*=\s*"apple-touch-icon"/i);
  return m ? m[1] : "";
}
/** og 页里的 owoembed 链接：互动数据（评论/转发/喜欢/浏览）只在它这里 */
function xOgOwoUrl(html) {
  var m = String(html || "").match(/href\s*=\s*"([^"]*owoembed[^"]*)"/i);
  return m ? xHtmlDec(m[1]) : "";
}
/**
 * 从 fxtwitter 的空壳页（og 标签）拼出一个「像 fxtwitter JSON」的对象。
 *
 * 【为什么还要拼成旧结构】xPanel 后面那一大段渲染（出处 / 图 / 正文 / 分享 /
 * 卡片 / 分屏）几十行全是按 fxtwitter 的 tweet 形状写的（author.name、
 * media.photos[]、views、created_at…）。这里把 og 里的字段摆回那个形状，
 * 渲染层一行不用动；摆不出来的（没有视频列表、没有精确时间、只有一张图）
 * 留空即可——渲染层本来就会跳过空字段。
 *
 * og 页能给的：
 *   og:title = "名字 (@handle)"    → author.name / screen_name
 *   og:description                  → text（正文）
 *   og:image + og:image:width/height → 一张原图（多图推文也只给第一张）
 *   apple-touch-icon                → 头像
 * 给不出的：created_at（页面里没有时间）、多图、视频、转推/回复结构。
 */
function xOgTweet(r, id) {
  if (!r || r.status !== 200) return null;
  var html = String(r.body || "");
  if (html.indexOf("og:") < 0) return null;
  var m = xOgTags(html);
  var title = trim(m["og:title"] || m["twitter:title"] || "");
  var desc = trim(m["og:description"] || m["twitter:description"] || "");
  var img = trim(m["og:image"] || m["twitter:image"] || "");
  if (!title && !desc && !img) return null;
  var name = title, handle = "";
  // og:title 形如「カントク (@kantoku_5th)」；名字里本身可能带括号，所以从最后一个 (@ 切
  var at = title.lastIndexOf("(@");
  if (at > 0 && title.charAt(title.length - 1) === ")") {
    name = trim(title.slice(0, at));
    handle = trim(title.slice(at + 2, title.length - 1));
  }
  // 兜底：og:url 是 https://x.com/用户/status/…
  if (!handle) {
    var mu = String(m["og:url"] || "").match(/x\.com\/([A-Za-z0-9_]+)\/status\//i);
    if (mu) handle = mu[1];
  }
  if (!name) name = handle || "（佚名）";
  // twitter:image 有时是占位符 "0"（带视频的推文就是这样），不是地址就不要
  if (!/^https?:\/\//i.test(img)) img = "";
  /* 【纯文字帖没有配图】summary 样式的 og:image 是**作者头像**
   * （pbs.twimg.com/profile_images/…，实测 2134267106304913438）。
   * 头像另有 apple-touch-icon 供应，把头像认作配图会让无图推文
   * 凭空画出一大块媒体框，必须按地址特征过滤掉。 */
  if (img.indexOf("/profile_images/") >= 0) img = "";
  var imgW = parseInt(m["og:image:width"] || m["twitter:image:width"] || "0", 10) || 0;
  var imgH = parseInt(m["og:image:height"] || m["twitter:image:height"] || "0", 10) || 0;
  /* 视频：og:video 就是那条最高码率的 mp4 直链（实测形如
   *   https://video.twimg.com/amplify_video/…/vid/avc1/1176x1764/xxx.mp4?tag=29
   * 与 api 返回的 media.videos[0].url 是同一个）。
   * 这时 og:image 不是配图而是**视频封面**（pbs.twimg.com/amplify_video_thumb/…jpg），
   * 所以它要挂在 video.thumb 上，不能当普通配图放进 photos——否则「↑ 点图发原图」
   * 会把一张封面当原图发出去，而视频本身反而没了。 */
  var vidUrl = trim(m["og:video"] || m["og:video:secure_url"] || m["twitter:player:stream"] || "");
  var vidW = parseInt(m["og:video:width"] || m["twitter:player:width"] || "0", 10) || 0;
  var vidH = parseInt(m["og:video:height"] || m["twitter:player:height"] || "0", 10) || 0;
  var videos = [], photos = [];
  /* 【2.8.10 多图：从 mosaic 地址还原原始照片】多图推文的 og:image 不是某一张原图，
   * 而是 fxtwitter 拼好的合成图：
   *   https://mosaic.fxtwitter.com/jpeg/<tweetId>/<photoKey1>/<photoKey2>/...
   * 以前只把这一张合成图塞进 photos（1 张图），于是「多图」永远退化成单图：
   * 卡片里看到的是那张小合成图，四张原图根本不存在。
   * 这里按路径里的 photoKey 拆开，还原成每张原图的 pbs 地址（与原 API 的
   * media.photos[].url 完全一致：https://pbs.twimg.com/media/<key>.jpg?name=orig）。 */
  if (img.indexOf("mosaic.fxtwitter.com") >= 0) {
    var mp = String(img).replace(/^https?:\/\/[^\/]+\//, "").split("?")[0].split("/");
    // mp[0] 是格式（jpeg/webp），mp[1] 是 tweetId，之后全是 photoKey
    for (var mi = 2; mi < mp.length; mi++) {
      var pk = trim(mp[mi]);
      if (!pk || !/^[A-Za-z0-9_-]+$/.test(pk)) continue;
      photos.push({
        type: "photo",
        url: "https://pbs.twimg.com/media/" + pk + ".jpg?name=orig",
        width: imgW, height: imgH
      });
    }
  }
  if (vidUrl && /\.mp4(\?|$)/i.test(vidUrl)) {
    // variants 只放这一条（og 只给一个地址）；xVideos 会按 URL 里的分辨率挑最大，正好
    videos.push({
      type: "video",
      url: vidUrl,
      variants: [{ url: vidUrl }],
      // 封面：og:image 那份（是 amplify_video_thumb，不是普通配图）
      thumbnail_url: img || "",
      width: vidW, height: vidH,
      isGif: false
    });
  } else if (img && !photos.length) {
    photos.push({ type: "photo", url: img, width: imgW, height: imgH });
  }
  return {
    text: desc,
    author: {
      name: name,
      screen_name: handle,
      avatar_url: xOgAvatar(html),
      verification: { verified: false }
    },
    // 注意 all 的顺序：先图后视频（渲染层按 photos / videos 各自取，互不干扰）
    media: { photos: photos, videos: videos, all: photos.concat(videos) },
    created_at: "",
    _owo: xOgOwoUrl(html)
  };
}
/** 互动数（owoembed 的 author_name）：形如「💬 84   🔁 4.5K   ❤️ 51.0K   👁️ 618.0K」 */
function xStatFromOwo(r) {
  if (!r || r.status !== 200) return null;
  var o;
  try { o = JSON.parse(String(r.body || "")); } catch (e) { return null; }
  var s = String((o && o.author_name) || "");
  // 不带 text 参数的 owoembed 只会回 "Twitter"，那是没数据
  if (!s || s === "Twitter") return null;
  var seg = s.split(/\s{2,}/);
  var got = { replies: "", retweets: "", likes: "", views: "" };
  for (var i = 0; i < seg.length; i++) {
    var one = trim(seg[i]);
    var parts = one.split(/\s+/);
    var v = parts.length > 1 ? parts[parts.length - 1] : "";
    if (!v) continue;
    if (one.indexOf("\ud83d\udcac") >= 0) got.replies = v;        // 💬
    else if (one.indexOf("\ud83d\udd01") >= 0) got.retweets = v;   // 🔁
    else if (one.indexOf("\u2764") >= 0) got.likes = v;            // ❤️
    else if (one.indexOf("\ud83d\udc41") >= 0) got.views = v;      // 👁️
  }
  return got;
}
/**
 * 谷歌翻译的返回（clients5 的 POST 形状）：[[译文, 源语言]]。
 * 失败一律返 null——上层据此「不显示译文这一层」，不是把原文顶掉。
 */
/**
 * 【2.8.10 小型大写字母 → 普通拉丁】不少推文用 ᴛᴏ ꜰᴇᴇʟ 这种「小型大写字母」
 * （Unicode 1D00 区 / 小写大写字母）排版。谷歌翻译对这类字符**整段返回空串**
 * （实测 q=ᴛᴏ ꜰᴇᴇʟ ᴛᴏ ᴀᴄʜᴇ → [[""]]；换成普通字母就正常翻译）。
 * 送翻前把这类字母折回 a-z，译文才有东西；显示用的原文不动。
 */
var X_SC_FROM = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ";
var X_SC_TO   = "abcdefghijklmnoprstuvwyz";
function xLatinize(s) {
  var t = String(s == null ? "" : s);
  var out = "";
  for (var i = 0; i < t.length; i++) {
    var ch = t.charAt(i);
    var k = X_SC_FROM.indexOf(ch);
    out += (k >= 0 && k < X_SC_TO.length) ? X_SC_TO.charAt(k) : ch;
  }
  return out;
}
function xTrText(r) {
  if (!r || r.status !== 200) return null;
  var o;
  try { o = JSON.parse(String(r.body || "")); } catch (e) { return null; }
  var txt = "", lang = "";
  if (o && o.length) {
    var f = o[0];
    if (f && f.length) {
      txt = String(f[0] == null ? "" : f[0]);
      lang = String(f[1] == null ? "" : f[1]);
    } else if (typeof f === "string") {
      txt = f;
      lang = String(o[1] == null ? "" : o[1]);
    }
  }
  txt = trim(String(txt).replace(/\r\n/g, "\n"));
  if (!txt) return null;
  return { text: txt, lang: lang };
}

/**
 * 把 fxtwitter 的正文还原成可读文本。
 *
 * 【为什么不用 tweet.text】fxtwitter 给了两个字段：
 *   - `text` 已经是替换过短链的版本（t.co → 真实地址，换行保留）；
 *   - `raw_text.text` 是原样（含 t.co 短链）。
 * 用前者。`display_text_range` 在有转推/回复时裁掉了前缀，但我们要的是
 * 完整正文，所以只按 text 取，不按 range 切。
 */
function xText(tw) {
  var s = String((tw && tw.text) || "").replace(/\r\n/g, "\n");
  // 去掉首尾空行，但保留行内/行首空格（用户原文排版就是内容）
  return s.replace(/^\n+/, "").replace(/\n+$/, "");
}

/** 取图片列表：photos 是纯图，all 含视频（视频没有静态原图可用） */
function xPhotos(tw) {
  var m = tw && tw.media;
  if (!m) return [];
  var arr = m.photos || m.all || [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var p = arr[i];
    if (!p || p.type !== "photo" || !p.url) continue;
    out.push(p);
  }
  return out;
}

/**
 * 取视频列表（含 GIF 转的视频）。
 *
 * 【为什么单列一个函数】视频与图片的用途完全不同：图片能进面板当缩略图，
 * 视频只能「交给分享」——宿主不解码、不预览，直接把文件送进系统分享面板。
 * 混在一个数组里会让调用处到处判 type。
 *
 * 【fxtwitter 的两处不一致，都要吃下来】
 *  1. 视频地址在 `url`，但老数据里还有 `thumbnail_url` + `variants[]`
 *     （多码率，通常最后一项是最高清）。优先取 variants 里最大的那个，
 *     拿不到再退回 url——只取 url 会在部分视频上拿到 480p 的预览档。
 *  2. X 的「GIF」其实是无声 mp4，type 标成 "gif"。这里不做区分：
 *     一律当视频走分享，接收端会自己按扩展名播放。
 */
function xVideos(tw) {
  var m = tw && tw.media;
  if (!m) return [];
  var arr = m.videos || m.all || [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var v = arr[i];
    if (!v) continue;
    if (v.type !== "video" && v.type !== "gif") continue;
    var best = "";
    var bestArea = 0;
    var vars = v.variants || [];
    for (var j = 0; j < vars.length; j++) {
      // 只认 mp4：m3u8 是流清单，分享出去是一段文本
      var vu = vars[j] && vars[j].url;
      if (!vu || !/\.mp4(\?|$)/i.test(vu)) continue;
      /* 按 URL 里的分辨率挑最大：X 的地址形如
       *   …/amplify_video/…/vid/avc1/720x1280/xxxx.mp4
       * 数组顺序**不是**按清晰度排的（实测同一推文的 480p 有时在最后），
       * 所以不能靠「取最后一项」。取不到分辨率的老格式就把面积记作 0，
       * 让它只在没有带分辨率的候选时被选中。 */
      var mm = vu.match(/\/(\d{2,5})x(\d{2,5})\//);
      var area = mm ? (parseInt(mm[1], 10) * parseInt(mm[2], 10)) : 0;
      if (vu && area >= bestArea) {
        best = vu;
        bestArea = area;
      }
    }
    if (!best) best = v.url || "";
    if (!best) continue;
    out.push({
      url: best,
      thumb: v.thumbnail_url || "",
      type: v.type,
      // 尺寸：og:video:width/height（或 api 的 video.width/height）。
      // 纯视频推画卡片时画布宽就看它。
      width: v.width || 0,
      height: v.height || 0,
      // GIF 在 X 上就是无声 mp4，标出来只是为了给用户一句准确的说明
      isGif: v.type === "gif"
    });
  }
  return out;
}

/**
 * 互动数据缩写：1280 → "1.3K"、128000 → "128K"、1280000 → "1.3M"。
 *
 * 【为什么不原样显示】X 自己的界面就是缩写，原样铺一串 128000 在卡片上又长又难读；
 * 卡片是「像 X 帖子」，数字的写法也该像。
 * 不足 1000 原样；千位进到 100.0 时去掉多余的 .0（"100K" 而不是 "100.0K"）。
 */
function xNumShort(n) {
  var v = Number(n);
  if (!isFinite(v) || v < 0) return "";
  if (v < 1000) return String(Math.round(v));
  function one(x, unit) {
    var s = (x >= 100 ? x.toFixed(0) : x.toFixed(1));
    // 99.95 会被 toFixed(1) 抬成 "100.0"，这里顺手去掉 .0 再补单位
    if (s.indexOf(".") >= 0) s = s.replace(/\.0$/, "");
    return s + unit;
  }
  if (v < 1000000) return one(v / 1000, "K");
  return one(v / 1000000, "M");
}

/**
 * 卡片的配色主题，取自插件设置 xCardTheme。
 * 认不出就回 black —— 与宿主 XCardDrawer 的缺省一致（深色是 X 的默认皮肤）。
 */
function xCardTheme(ctx) {
  var st = (ctx && ((ctx.config && ctx.config.settings) || ctx.settings)) || {};
  var v = trim(st.xCardTheme);
  /* 十套主题（老设置里的 white/navy/gradient 照样认）。认不出就回 black。 */
  if (XC_THEME[v]) return v;
  return "black";
}

