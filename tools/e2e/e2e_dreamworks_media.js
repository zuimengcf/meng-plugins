#!/usr/bin/env node
/*
 * 多图 / GIF / 视频：离线断言。
 *
 * 【为什么不发真实 HTTP】这份用例验的是「拿到数据之后怎么排版」，不是「接口通不通」。
 * 真发请求会让断言依赖 Pixiv 上某个作品还在不在、X 上某条推文有没有被删——
 * 那种测试今天绿明天红，最后没人看。
 *
 * 所以这里直接伪造 ctx.netResponses：形态严格照抄实测响应（Pixiv web ajax
 * 的 body[]、fxtwitter 的 tweet.media）。只要接口形状没变，这份用例就一直有效。
 *
 * 核心断言只有一条：**图/视频都不许再走 net 请求**。
 * 九张图 = 9 个请求会撞上宿主单轮 8 条的上限（超限整条 net 指令作废），
 * 所以它们必须全部走 imageUrl 格子（宿主后台下载，不占配额）。
 */
var fs = require('fs');
var path = require('path');
var SRC = path.join(__dirname, '..', '..', 'src', 'dreamworks', 'plugin', 'plugin.js');
// 宿主先注入公共库（插件源码里有 meng.invoke 等）
var js = require(path.join(__dirname, '..', 'check', 'librt')).libSource() + '\n' + fs.readFileSync(SRC, 'utf8');

// 取出需要的内部函数与常量（与宿主契约一致的字面量）
var hooks = new Function(js + '\nreturn {' +
  'renderPanel: renderPanel,' +
  'IMGURL: IMGURL,' +
  'IMGSHARE: IMGSHARE,' +
  'ACTION: ACTION,' +
  'xVideos: xVideos,' +
  'xPhotos: xPhotos' +
  '};')();
var renderPanel = hooks.renderPanel;

var PASS = 0, FAIL = 0;
function ok(name) { PASS++; console.log('ok   ' + name); }
function bad(name, why) { FAIL++; console.log('FAIL ' + name + ' — ' + why); }
function check(name, cond, why) { cond ? ok(name) : bad(name, why); }

/** 从 renderPanel 结果里取出格子数组 */
function cellsOf(out) {
  return (out && out.tabs && out.tabs[0] && out.tabs[0].body && out.tabs[0].body.cells) || [];
}
function cellsWith(cells, key) {
  return cells.filter(function (c) { return c && c[key]; });
}

/* ---------------- 伪造数据 ---------------- */

/** Pixiv web ajax 的分页表：body[{urls:{small,regular,original}}] */
function pixivPages(n) {
  var arr = [];
  for (var i = 0; i < n; i++) {
    arr.push({
      urls: {
        thumb_mini: 'https://i.pximg.net/c/128x128/img-master/img/2026/12/12/11/00/29/153134808_p' + i + '_square1200.jpg',
        small: 'https://i.pximg.net/c/540x540_70/img-master/img/2026/12/12/11/00/29/153134808_p' + i + '_master1200.jpg',
        regular: 'https://i.pximg.net/img-master/img/2026/12/12/11/00/29/153134808_p' + i + '_master1200.jpg',
        original: 'https://i.pximg.net/img-original/img/2026/12/12/11/00/29/153134808_p' + i + '.jpg'
      }
    });
  }
  return arr;
}

function pixivMeta(pageCount, extra) {
  var body = {
    illustId: '153134808',
    illustTitle: '光 / Hikari',
    userName: '某画师',
    userId: 126018703,
    pageCount: pageCount,
    illustType: 0,
    urls: {
      small: 'https://i.pximg.net/c/540x540_70/img-master/img/2026/12/12/11/00/29/153134808_p0_master1200.jpg',
      regular: 'https://i.pximg.net/img-master/img/2026/12/12/11/00/29/153134808_p0_master1200.jpg',
      original: 'https://i.pximg.net/img-original/img/2026/12/12/11/00/29/153134808_p0.jpg'
    },
    tags: ['オリジナル', '女の子', '光']
  };
  if (extra) for (var k in extra) body[k] = extra[k];
  return { error: false, message: '', body: body };
}

/** 伪造一条已取到元数据与分页表的 ctx 响应数组 */
function pixivResp(pageCount, extra) {
  return [
    { id: 'meta', status: 200, body: JSON.stringify(pixivMeta(pageCount, extra)) },
    { id: 'pages', status: 200, body: JSON.stringify({ error: false, message: '', body: pixivPages(pageCount) }) }
  ];
}

function tweet(media) {
  return {
    code: 200,
    message: 'OK',
    tweet: {
      id: '1840000000000000001',
      url: 'https://x.com/someone/status/1840000000000000001',
      text: '测试推文正文\n第二行',
      created_at: 'Tue Oct 01 12:00:00 +0000 2024',
      author: { name: '某人', screen_name: 'someone' },
      media: media
    }
  };
}

function xResp(media) {
  return [{ id: 'xtmeta', status: 200, body: JSON.stringify(tweet(media)) }];
}

function photo(i) {
  return {
    type: 'photo',
    url: 'https://pbs.twimg.com/media/PHOTO' + i + '.jpg?name=orig',
    width: 1200,
    height: 1600
  };
}

function video(isGif) {
  /* 【顺序是故意排乱的】高清在前、低清在后。
   * 真实 fxtwitter 的 variants 顺序**不**按清晰度排（实测同一推文的 480p
   * 有时排在最后），如果测试数据按「低清→高清」这种顺眼顺序摆，
   * 「取最后一个 mp4」这种错误实现也会恰好通过——变异测试实测确认了这个陷阱：
   * 把挑选逻辑退回「取最后一个」，用例全绿。所以这里必须把最差的放最后，
   * 让「按分辨率挑」与「按位置挑」在这份数据上得出不同答案。 */
  return {
    type: isGif ? 'gif' : 'video',
    url: 'https://video.twimg.com/amplify_video/1/vid/avc1/480x270/FALLBACK.mp4?tag=14',
    thumbnail_url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/THUMB.jpg',
    variants: [
      { bitrate: 2176000, url: 'https://video.twimg.com/amplify_video/1/vid/avc1/1280x720/HIGH.mp4?tag=14' },
      { bitrate: 0, url: 'https://video.twimg.com/amplify_video/1/pl/PLAYLIST.m3u8' },
      { bitrate: 256000, url: 'https://video.twimg.com/amplify_video/1/vid/avc1/480x270/LOW.mp4?tag=14' }
    ]
  };
}

/* ---------------- 用例 ---------------- */

var DONE = 0;
function run(name, fn) { try { fn(); } catch (e) { bad(name, '异常 ' + e.message); } DONE++; }

/* 1) Pixiv 九页作品：一次铺满九张，且一个 net 请求都不发 */
run('Pixiv 九图', function () {
  var act = { cmd: 'parse', go: 1, id: '153134808' };
  var out = renderPanel('', { settings: {}, action: act, netResponses: pixivResp(9) });

  if (out && out.type === 'net') {
    return bad('Pixiv 九图', '仍返回 net 指令（会撞 8 请求上限）：' + JSON.stringify(out.requests.map(function (r) { return r.id; })));
  }
  var cells = cellsOf(out);
  var imgs = cellsWith(cells, 'imageUrl');
  check('Pixiv 九图 · 九张图一次上屏', imgs.length === 9, '实际 ' + imgs.length + ' 张');

  var withRef = imgs.filter(function (c) { return c.imageRef === 'https://www.pixiv.net/'; });
  check('Pixiv 九图 · 每张都带 Referer', withRef.length === 9, '实际 ' + withRef.length + '/9 带 imageRef');

  var commits = imgs.filter(function (c) {
    return typeof c.commit === 'string' && c.commit.indexOf(hooks.IMGURL) === 0;
  });
  check('Pixiv 九图 · 点按发原图', commits.length === 9, '实际 ' + commits.length + '/9 走 IMGURL');

  // commit 里的 url 必须是 original 档，不是缩略图
  var origCount = 0;
  commits.forEach(function (c) {
    var payload = JSON.parse(c.commit.slice(hooks.IMGURL.length));
    if (/img-original/.test(payload.url) && payload.ref === 'https://www.pixiv.net/') origCount++;
  });
  check('Pixiv 九图 · commit 指向原图并带 ref', origCount === 9, '实际 ' + origCount + '/9');

  var thumbs = imgs.map(function (c) { return c.imageUrl; });
  var distinct = thumbs.filter(function (u, i) { return thumbs.indexOf(u) === i; });
  check('Pixiv 九图 · 九张缩略图各不相同', distinct.length === 9, '去重后 ' + distinct.length + ' 张');

  var cols = out.tabs[0].body.cols;
  check('Pixiv 九图 · 三列版面', cols === 3, 'cols=' + cols);
});

/* 2) 十二页作品：第一屏九张 + 两屏翻页条 */
run('Pixiv 十二图', function () {
  var act = { cmd: 'parse', go: 1, id: '153134808' };
  var out = renderPanel('', { settings: {}, action: act, netResponses: pixivResp(12) });
  var cells = cellsOf(out);
  var imgs = cellsWith(cells, 'imageUrl');
  check('Pixiv 十二图 · 首屏九张', imgs.length === 9, '实际 ' + imgs.length);

  // 翻页按钮：commit 里带 cmd=parse 且有 page 字段。
  // 【为什么还要看文案】「↻ 重新抓一次」的 commit 同样带 page，只按 JSON 判会把
  // 它算成翻页按钮（实测多算 1 个）。翻页条的特征是文案形如「● 1–9」/「○ 10–12」，
  // 所以用「区间标号」这层语义来认，而不是继续给 commit 加字段。
  var nav = cells.filter(function (c) {
    return typeof c.commit === 'string' && c.commit.indexOf(hooks.ACTION) === 0 &&
      /"page":/.test(c.commit) && /[–]/.test(c.text || '');
  });
  check('Pixiv 十二图 · 两屏翻页条', nav.length === 2, '实际 ' + nav.length + ' 个翻页按钮');

  // 第一屏按钮应标 1–9，第二屏标 10-12
  var labels = nav.map(function (c) { return c.text; });
  check('Pixiv 十二图 · 页码标注区间',
    labels.some(function (t) { return /1–9/.test(t); }) &&
    labels.some(function (t) { return /10–12/.test(t); }),
    '实际 ' + JSON.stringify(labels));

  // 翻到第二屏：page=1 → 只有三张
  var out2 = renderPanel('', {
    settings: {}, action: { cmd: 'parse', go: 1, id: '153134808', page: 1 },
    netResponses: pixivResp(12)
  });
  var imgs2 = cellsWith(cellsOf(out2), 'imageUrl');
  check('Pixiv 十二图 · 第二屏三张', imgs2.length === 3, '实际 ' + imgs2.length);
});

/* 3) 单页作品：一张，且不出现翻页条 */
run('Pixiv 单图', function () {
  var act = { cmd: 'parse', go: 1, id: '153134808' };
  var out = renderPanel('', { settings: {}, action: act, netResponses: pixivResp(1) });
  var cells = cellsOf(out);
  check('Pixiv 单图 · 一张', cellsWith(cells, 'imageUrl').length === 1,
    '实际 ' + cellsWith(cells, 'imageUrl').length);
  var nav = cells.filter(function (c) {
    return typeof c.commit === 'string' && c.commit.indexOf(hooks.ACTION) === 0 &&
      /"page":/.test(c.commit) && /[–]/.test(c.text || '');
  });
  check('Pixiv 单图 · 无翻页条', nav.length === 0, '实际 ' + nav.length);
});

/* 4) 动图作品：标动图 + 给作品页链接（帧序列不直接分享） */
run('Pixiv 动图', function () {
  var act = { cmd: 'parse', go: 1, id: '153134808' };
  var out = renderPanel('', {
    settings: {}, action: act,
    netResponses: pixivResp(2, { illustType: 2 })
  });
  var cells = cellsOf(out);
  var all = cells.map(function (c) { return c.text || ''; }).join('|');
  check('Pixiv 动图 · 有动图标记', /动图/.test(all), '实际 ' + all.slice(0, 120));
  var link = cells.filter(function (c) {
    return typeof c.commit === 'string' && /pixiv\.net\/artworks\/153134808/.test(c.commit);
  });
  check('Pixiv 动图 · 给作品页链接', link.length >= 1, '实际 ' + link.length);
});

/* 5) X 四图推文：四张一次上屏，不占 net 请求 */
run('X 四图', function () {
  var act = { cmd: 'x', go: 1, id: '1840000000000000001' };
  var out = renderPanel('', {
    settings: {}, action: act,
    netResponses: xResp({ photos: [photo(1), photo(2), photo(3), photo(4)] })
  });
  if (out && out.type === 'net') return bad('X 四图', '仍返回 net 指令');
  var cells = cellsOf(out);
  var imgs = cellsWith(cells, 'imageUrl');
  check('X 四图 · 四张一次上屏', imgs.length === 4, '实际 ' + imgs.length);

  // 缩略图必须是 name=small，点按必须是 name=orig
  check('X 四图 · 缩略图用小档',
    imgs.every(function (c) { return /name=small$/.test(c.imageUrl); }),
    '实际 ' + imgs.map(function (c) { return c.imageUrl; }).join(','));
  var origs = imgs.filter(function (c) {
    var p = c.commit && c.commit.indexOf(hooks.IMGURL) === 0
      ? JSON.parse(c.commit.slice(hooks.IMGURL.length)) : null;
    return p && /name=orig$/.test(p.url);
  });
  check('X 四图 · 点按发原图', origs.length === 4, '实际 ' + origs.length + '/4');

  check('X 四图 · 三列版面', out.tabs[0].body.cols === 3, 'cols=' + out.tabs[0].body.cols);
});

/* 6) 推文视频：走分享，挑最高清 mp4，不挑 m3u8 */
run('X 视频', function () {
  var act = { cmd: 'x', go: 1, id: '1840000000000000001' };
  var out = renderPanel('', {
    settings: {}, action: act,
    netResponses: xResp({ videos: [video(false)] })
  });
  var cells = cellsOf(out);
  var shares = cells.filter(function (c) {
    return typeof c.commit === 'string' && c.commit.indexOf(hooks.IMGSHARE) === 0;
  });
  check('X 视频 · 有分享按钮', shares.length >= 1, '实际 ' + shares.length);

  var best = shares[0];
  var payload = JSON.parse(best.commit.slice(hooks.IMGSHARE.length));
  check('X 视频 · 分享地址是 mp4', /\.mp4(\?|$)/.test(payload.url), '实际 ' + payload.url);
  check('X 视频 · 挑了 720p 而不是 480p', /1280x720/.test(payload.url), '实际 ' + payload.url);
  check('X 视频 · 不是 m3u8', !/\.m3u8/.test(payload.url), '实际 ' + payload.url);
  check('X 视频 · 按钮文案说明是视频', /视频/.test(best.text), '实际 ' + best.text);
  check('X 视频 · 带说明文字', payload.cap && payload.cap.length > 0, '实际 ' + JSON.stringify(payload.cap));

  // 视频不该进 imageUrl（宿主画不了视频）
  check('X 视频 · 不塞进图片格子', cellsWith(cells, 'imageUrl').length === 0,
    '实际 ' + cellsWith(cells, 'imageUrl').length);
});

/* 7) X 的 GIF：类型是 gif、其实是无声 mp4，文案要说 GIF */
run('X GIF', function () {
  var act = { cmd: 'x', go: 1, id: '1840000000000000001' };
  var out = renderPanel('', {
    settings: {}, action: act,
    netResponses: xResp({ videos: [video(true)] })
  });
  var cells = cellsOf(out);
  var shares = cells.filter(function (c) {
    return typeof c.commit === 'string' && c.commit.indexOf(hooks.IMGSHARE) === 0;
  });
  check('X GIF · 有分享按钮', shares.length >= 1, '实际 ' + shares.length);
  check('X GIF · 文案说是 GIF', shares.length > 0 && /GIF/.test(shares[0].text),
    '实际 ' + (shares[0] && shares[0].text));
  var payload = shares.length ? JSON.parse(shares[0].commit.slice(hooks.IMGSHARE.length)) : null;
  check('X GIF · 地址仍是可分享的 mp4',
    payload && /\.mp4(\?|$)/.test(payload.url), '实际 ' + (payload && payload.url));
});

/* 8) 图 + 视频混合推文：两样都要出现 */
run('X 图文视频混合', function () {
  var act = { cmd: 'x', go: 1, id: '1840000000000000001' };
  var out = renderPanel('', {
    settings: {}, action: act,
    netResponses: xResp({ photos: [photo(1), photo(2)], videos: [video(false)] })
  });
  var cells = cellsOf(out);
  check('X 混合 · 两张图', cellsWith(cells, 'imageUrl').length === 2,
    '实际 ' + cellsWith(cells, 'imageUrl').length);
  var vshare = cells.filter(function (c) {
    return typeof c.commit === 'string' && c.commit.indexOf(hooks.IMGSHARE) === 0 && /视频/.test(c.text || '');
  });
  check('X 混合 · 一条视频分享', vshare.length === 1, '实际 ' + vshare.length);
});

/* 9) 图片格子的 commit 契约：宿主只认 IMGURL + {url, ref} */
run('格子契约', function () {
  var act = { cmd: 'parse', go: 1, id: '153134808' };
  var out = renderPanel('', { settings: {}, action: act, netResponses: pixivResp(3) });
  var imgs = cellsWith(cellsOf(out), 'imageUrl');
  var allParsed = imgs.every(function (c) {
    if (typeof c.commit !== 'string' || c.commit.indexOf(hooks.IMGURL) !== 0) return false;
    var p;
    try { p = JSON.parse(c.commit.slice(hooks.IMGURL.length)); } catch (e) { return false; }
    return p && typeof p.url === 'string' && /^https?:\/\//.test(p.url);
  });
  check('格子契约 · commit 是合法 IMGURL JSON', allParsed, '有格子不符合');

  // imageRef 只允许 http(s)
  var refOk = imgs.every(function (c) {
    return c.imageRef === undefined || /^https?:\/\//.test(c.imageRef);
  });
  check('格子契约 · imageRef 是 http(s)', refOk, '有格子 imageRef 不合法');
});

/* 10) xVideos 单元：m3u8 与空地址都要被丢掉 */
run('xVideos 过滤', function () {
  var vs = hooks.xVideos({
    media: {
      videos: [
        { type: 'video', url: '', variants: [] },                                  // 无地址 → 丢
        { type: 'video', url: 'https://a/x/9x9/A.m3u8', variants: [{ url: 'https://a/x/9x9/A.m3u8' }] }, // 只有清单 → 兜底 url 仍是 m3u8
        { type: 'photo', url: 'https://a/notvideo.jpg' },                          // 图 → 丢
        null                                                                        // 脏数据 → 丢
      ]
    }
  });
  check('xVideos 过滤 · 丢图与空项', vs.length <= 2, '实际 ' + vs.length);
  check('xVideos 过滤 · 不产出空 url',
    vs.every(function (v) { return !!v.url; }), '有空 url');
});

/* 11) xPhotos 与 xVideos 不互相污染 */
run('图与片分离', function () {
  var tw = { media: { photos: [photo(1)], videos: [video(false)] } };
  var ps = hooks.xPhotos(tw);
  var vs = hooks.xVideos(tw);
  check('图与片分离 · 图片一个', ps.length === 1, '实际 ' + ps.length);
  check('图与片分离 · 视频一个', vs.length === 1, '实际 ' + vs.length);
  check('图与片分离 · 视频不进图片', ps.every(function (p) { return p.type === 'photo'; }), '混进了非图片');

  // all 数组混合时的分离（fxtwitter 有时只给 all）
  var tw2 = { media: { all: [photo(1), video(false), photo(2)] } };
  check('图与片分离 · all 里挑图', hooks.xPhotos(tw2).length === 2,
    '实际 ' + hooks.xPhotos(tw2).length);
  check('图与片分离 · all 里挑片', hooks.xVideos(tw2).length === 1,
    '实际 ' + hooks.xVideos(tw2).length);
});

/* 12) 首轮 net 指令的请求数必须 ≤ 8
 *
 * 宿主 NetForwarder.MAX_REQUESTS_PER_ROUND = 8，且 parseDirective 里
 * `arr.length() > 8` 是**整条指令返回 null**（不是截断成 8 条）。
 * 也就是说插件一旦发出 9 条，宿主什么都不做，插件拿到空 netResponses，
 * 面板只能显示「还在等」或干脆空白——这类故障在现场极难认出根因。
 * 所以把它写成断言，而不是靠注释提醒。
 */
run('首轮请求不超限', function () {
  var MAX = 8;
  var cases = [
    { name: 'Pixiv', act: { cmd: 'parse', go: 1, id: '153134808' }, q: '' },
    { name: 'X', act: { cmd: 'x', go: 1, id: '1840000000000000001' }, q: '' }
  ];
  cases.forEach(function (c) {
    var out = renderPanel(c.q, { settings: {}, action: c.act });
    if (!out || out.type !== 'net') {
      return bad('首轮请求不超限 · ' + c.name, '首轮没有返回 net 指令');
    }
    check('首轮请求不超限 · ' + c.name, out.requests.length <= MAX,
      '发了 ' + out.requests.length + ' 条，上限 ' + MAX);
  });
});

console.log('\n' + PASS + ' 通过, ' + FAIL + ' 失败');
process.exit(FAIL ? 1 : 0);
