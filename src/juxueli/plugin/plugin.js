/**
 * 橘雪莉 · GIF 表情包面板
 *
 * 【设计取舍】
 * 图片全部是 GIF 而不是 Lottie(.tgs)：GIF 由系统 BitmapFactory + ImageView
 * 原生解码，面板里缩略图直接自己播；发送出去的动图微信/QQ/浏览器都能显示。
 * tgs 只有 Telegram 一类对端认得，通用性差，这里不用。
 *
 * 【本次修复的坑（与 auto-pair 同一类）】
 * 宿主 qjs.call(fn, text, ctxJson, timeout) 按位置传两个实参：
 *   args[0] = 文本（面板里是 query），args[1] = ctx（含 settings）。
 * 所以入口函数必须写成 `renderPanel(query, ctx)`。只写一个形参的话，
 * 拿到的是 query 而不是 ctx，settings 全部丢失（表现为设置不生效）。
 *
 * 【渲染契约】
 * 每个格子只给 { image: "文件名" }，宿主渲染器按扩展名分流到 BitmapFactory，
 * gif 自动播放；点按走 IMAGE_COMMIT 前缀 → 宿主拼插件目录绝对路径 →
 * commitImage 直插，失败时按 shareFallback 设置弹系统分享。
 * 脚本本身没有文件系统访问，图片清单靠宿主注入的 __DATA__（data.json）。
 */
function renderPanel(query, ctx) {
  var settings = (ctx && ctx.settings) || {};
  var data = {};
  try {
    data = (typeof __DATA__ !== "undefined" && __DATA__) || {};
    if (typeof data === "string") data = JSON.parse(data);
  } catch (e) {
    data = {};
  }

  var packs = (data.stickers && data.stickers.packs) || [];
  var total = 0;
  for (var i = 0; i < packs.length; i++) {
    total += (packs[i].images || []).length;
  }
  if (!total) {
    return {
      type: "label",
      text: "表情包为空：把 GIF 放进插件目录，并在 data.json 的 stickers.packs 里声明文件名。",
      size: 15
    };
  }

  // 列数由设置控制；越界或不合法时回落默认 4 列
  var cols = parseInt(settings.cols || "4", 10);
  if (!isFinite(cols) || cols < 2 || cols > 6) cols = 4;

  var tabs = packs.map(function (p) {
    var images = p.images || [];
    return {
      label: p.label + "（" + images.length + "）",
      body: {
        type: "grid",
        cols: cols,
        cells: images.map(function (name) {
          // 只给 image：宿主按扩展名分流，gif 会动
          return { image: name };
        })
      }
    };
  });

  // 说明页：收紧开关后才出现，且每个格子 commit 为空（点了不上屏）
  if (settings.showHelp !== "false") {
    var helpCells = [
      { text: "共 " + total + " 个 GIF 动图贴纸", commit: "" },
      { text: "点按贴纸 = 把动图发到当前输入框", commit: "" },
      { text: "面板缩略图就是动图本身，会自己播放", commit: "" },
      { text: "目标 App 不支持直插时：看设置「直插失败时分享兜底」", commit: "" }
    ];
    tabs.push({ label: "说明", body: { type: "grid", cols: 1, cells: helpCells } });
  }

  return { type: "tabs", tabs: tabs };
}