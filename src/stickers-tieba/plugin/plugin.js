// 贴吧表情包面板：93 张 webp 直接平铺展示（无 tab 头），点按直插发送。
// 图片文件放插件安装目录（files/plugins/stickers-tieba/），声明放 data.json 的 stickers.packs。
// 渲染：图片格子 {image: 文件名}（宿主 v1.1 渲染器支持），点按走 IMAGE_COMMIT 前缀 →
// 宿主窗口层拼绝对路径 → commitImage 图片直插。
function renderPanel(query, ctx) {
  var data = {};
  try {
    data = (typeof __DATA__ !== "undefined" && __DATA__) || {};
    if (typeof data === "string") data = JSON.parse(data);
  } catch (e) { data = {}; }
  var packs = (data.stickers && data.stickers.packs) || [];
  var images = [];
  packs.forEach(function (p) {
    images = images.concat(p.images || []);
  });
  if (!images.length) {
    return {
      type: "label",
      text: "贴纸包为空：把图片放进插件目录，并在 data.json 的 stickers.packs 里声明",
      size: 15
    };
  }
  // 表情包：整包平铺一个 grid，不显示 tab 头
  return {
    type: "grid",
    cols: 4,
    cells: images.map(function (name) {
      return { image: name };
    })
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
