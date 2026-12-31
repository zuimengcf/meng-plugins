#!/usr/bin/env node
// text-to-file 颜色指令专项：全文扫描语义（不是只看首行）
//
// 规则（定稿）：
//   ① 第一个词是颜色 → 整张图背景色（有且只有一个）
//   ② 其它颜色词 → 它前面那段的文字色（可重复出现，一段一色）
//   ③ 末尾一个颜色词 → 管它前面全部内容
//   ④ 没有颜色词的文本 → 全局色
//
// 这是纯本地插件，零 net 请求；断言直接看 EXPORT 的 pngSpans / pngBg。

var fs = require('fs');
var path = require('path');

var srcPath = path.join(__dirname, '..', '..', 'src', 'text-to-file', 'plugin', 'plugin.js');
var js = require(path.join(__dirname, '..', 'check', 'librt')).libSource() + '\n' + fs.readFileSync(srcPath, 'utf8');
var renderPanel = new Function(js + '\nreturn renderPanel;')();

var pass = 0, fail = 0;

function pngParams(text, settings) {
  var ctx = { settings: settings || {}, store: [], clipboard: '' };
  var model = renderPanel(text, ctx);
  if (!model || !model.cells) return null;
  for (var i = 0; i < model.cells.length; i++) {
    var c = model.cells[i];
    if (!/png/i.test(c.text || '')) continue;
    var commit = c.commit || '';
    var brace = commit.indexOf('{');
    if (brace < 0) continue;
    try { return JSON.parse(commit.slice(brace)); } catch (e) { return null; }
  }
  return null;
}

function report(name, ok, detail) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  ← ' + detail : '')); }
}

// ① 用户给的例子：白底 + 红段 + 黑段
(function () {
  var o = pngParams('white 白色背景-红色三个字 red 。-黑色五个字 black');
  report('用户例·白底',
    o && o.pngBg === '#FFFFFF' && !o.pngBgGradient,
    o ? 'bg=' + o.pngBg : '面板为空');
  report('用户例·红黑两段',
    o && o.pngSpans && o.pngSpans.length === 2 &&
    o.pngSpans[0].c === '#FF0000' && o.pngSpans[1].c === '#000000',
    o && o.pngSpans ? JSON.stringify(o.pngSpans) : '无 spans');
  report('用户例·正文不留颜色词',
    o && o.text === '白色背景-红色三个字 。-黑色五个字',
    o ? 'text=' + JSON.stringify(o.text) : '');
})();

// ② 句首色 = 背景（不是文字色）
(function () {
  var o = pngParams('red 今天下雨了');
  report('句首色作背景', o && o.pngBg === '#FF0000',
    o ? 'bg=' + o.pngBg : '');
  report('句首色·正文无颜色词', o && o.text === '今天下雨了', o ? o.text : '');
  report('句首色·单段无段色', o && o.pngSpans.length === 1 && !o.pngSpans[0].c && !o.pngSpans[0].g,
    o && o.pngSpans ? JSON.stringify(o.pngSpans) : '');
})();

// ③ 多个尾色分段
(function () {
  var o = pngParams('hello red world blue');
  report('多段·两段色',
    o && o.pngSpans && o.pngSpans.length === 2 &&
    o.pngSpans[0].c === '#FF0000' && o.pngSpans[1].c === '#0000FF',
    o && o.pngSpans ? JSON.stringify(o.pngSpans) : '');
  report('多段·不留双空格', o && o.text === 'hello world', o ? JSON.stringify(o.text) : '');
})();

// ④ 一个尾色管全部
(function () {
  var o = pngParams('第一行\n第二行\nblue');
  report('尾色管全部',
    o && o.pngSpans && o.pngSpans.length === 1 && o.pngSpans[0].c === '#0000FF' &&
    o.pngSpans[0].t === '第一行\n第二行',
    o && o.pngSpans ? JSON.stringify(o.pngSpans) : '');
})();

// ⑤ 没有颜色词 → 无段色，走全局色
(function () {
  var o = pngParams('普通文字');
  report('无颜色词·不误判',
    o && o.pngSpans && o.pngSpans.length === 1 && !o.pngSpans[0].c && !o.pngSpans[0].g &&
    o.text === '普通文字',
    o && o.pngSpans ? JSON.stringify(o.pngSpans) : '');
})();

// ⑥ 句首渐变 = 背景渐变（不是文字色）
(function () {
  var o = pngParams('red/blue 你好');
  report('句首渐变作背景', o && o.pngBgGradient === '#FF0000/#0000FF',
    o ? String(o.pngBgGradient) : '');
  report('句首渐变·单段无段色', o && o.pngSpans.length === 1 && !o.pngSpans[0].c && !o.pngSpans[0].g,
    o && o.pngSpans ? JSON.stringify(o.pngSpans) : '');
})();

// ⑦ 文字渐变（段尾渐变）
(function () {
  var o = pngParams('你好 red/blue');
  report('段尾渐变=文字渐变',
    o && o.pngSpans && o.pngSpans[0] && o.pngSpans[0].g === '#FF0000/#0000FF',
    o && o.pngSpans ? JSON.stringify(o.pngSpans) : '');
})();

// ⑧ 变量色管全部（背景 + 一段尾色）
(function () {
  var o = pngParams('#fff red 你好 blue');
  report('背景+尾色',
    o && o.pngBg === '#FFFFFF' && o.pngSpans.length === 1 &&
    o.pngSpans[0].c === '#0000FF' && o.text === '你好',
    o ? JSON.stringify({ bg: o.pngBg, spans: o.pngSpans, text: o.text }) : '');
})();

// ⑨ 净空保护：全是颜色词 → 不崩，正文退回可读文本
(function () {
  var o = pngParams('red blue');
  report('双色无正文·不崩', o !== null, o === null ? '面板为空' : '');
})();

// ⑩ 嵌在正文里的色名不算（必须独立 token）
(function () {
  var o = pngParams('abcRed 内容');
  report('词内色名不误判',
    o && o.pngSpans && o.pngSpans.length === 1 && !o.pngSpans[0].c &&
    o.text === 'abcRed 内容',
    o ? JSON.stringify({ spans: o.pngSpans, text: o.text }) : '');
})();

console.log('');
console.log(pass + ' 通过, ' + fail + ' 失败');
process.exit(fail === 0 ? 0 : 1);
