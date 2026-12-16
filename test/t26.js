// text-to-file 颜色设置回归测试：色名 / 色值解析、覆盖预设、非法值降级、面板文案。
//
// 【为什么必须守这条】颜色是「用户改了却看不出生效」的高危项：
// 宿主 PngStyle 解析失败会静默退回预设色，面板若也不提示，
// 用户只会觉得「设了没用」反复试。所以两侧都必须能判出「填了但格式不对」。
//
// 覆盖：
//   1. 色名解析（英文大小写、中文别名、带空格）
//   2. 十六进制解析（#RRGGBB / RRGGBB / #AARRGGBB）
//   3. 自定义覆盖预设、留空回落预设
//   4. 非法值降级 + 面板告警
//   5. manifest 自检（颜色项必须是 text 且有 hint）
const fs = require('fs');
const path = require('path');
const P = path.join(__dirname, '..', 'src', 'text-to-file', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const manifest = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8'));
const E = new Function(src + '\n;return {renderPanel};').call({});
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}
function png(s) {
  const r = E.renderPanel('测试', { settings: s, clipboard: '' });
  const c = r.cells.find(x => x.commit.includes('pngWidth'));
  return JSON.parse(c.commit.slice(c.commit.indexOf('{')));
}
function brief(s) {
  const r = E.renderPanel('测试', { settings: s, clipboard: '' });
  return r.cells.map(c => c.text).find(t => t.startsWith('图片样式：')) || '';
}

const WHITE = '#FFFFFF', INK = '#202024';

console.log('=== 1. 色名解析 ===');
const nameCases = [
  [{ imgTextColor: 'yellow' }, '#FFD700'],
  [{ imgTextColor: 'red' }, '#FF0000'],
  [{ imgTextColor: 'RED' }, '#FF0000'],
  [{ imgTextColor: 'Red' }, '#FF0000'],
  [{ imgTextColor: 'green' }, '#008000'],
  [{ imgTextColor: 'blue' }, '#0000FF'],
  [{ imgTextColor: 'orange' }, '#FFA500'],
  [{ imgTextColor: 'pink' }, '#FFC0CB'],
  [{ imgTextColor: 'brown' }, '#A52A2A'],
  [{ imgTextColor: 'gray' }, '#808080'],
  [{ imgTextColor: 'grey' }, '#808080'],
];
for (const [s, want] of nameCases) {
  ok(`色名 ${JSON.stringify(s.imgTextColor)} → ${want}`, png(s).pngColor === want, png(s).pngColor);
}
// 大小写/空格容错
ok('色名带首尾空格', png({ imgTextColor: ' beige ' }).pngColor === '#F5F5DC');
// 「light blue」不在色名表里（表只收单词色名），应降级为预设而非误判成别的颜色
ok('未收录的多词色名降级为预设', png({ imgTextColor: 'light blue' }).pngColor === INK);

console.log('=== 2. 中文色名 ===');
const cnCases = [
  ['红', '#FF0000'], ['深红', '#8B0000'], ['黄', '#FFD700'], ['绿', '#008000'],
  ['蓝', '#0000FF'], ['深蓝', '#000080'], ['紫', '#800080'], ['黑', '#000000'],
  ['白', '#FFFFFF'], ['米色', '#F5F5DC'], ['橙', '#FFA500'], ['粉', '#FFC0CB'],
];
for (const [name, want] of cnCases) {
  ok(`中文色名「${name}」→ ${want}`, png({ imgTextColor: name }).pngColor === want, png({ imgTextColor: name }).pngColor);
}

console.log('=== 3. 十六进制 ===');
ok('#RRGGBB 带井号', png({ imgTextColor: '#112233' }).pngColor === '#112233');
ok('RRGGBB 不带井号', png({ imgTextColor: '112233' }).pngColor === '#112233');
ok('小写十六进制转大写', png({ imgTextColor: '#aabbcc' }).pngColor === '#AABBCC');
ok('#AARRGGBB 带透明度', png({ imgBgColor: '#80FF0000' }).pngBg === '#80FF0000');

console.log('=== 4. 覆盖与回落 ===');
const def = png({});
ok('都没填 → 用预设白底深字', def.pngBg === WHITE && def.pngColor === INK, [def.pngBg, def.pngColor]);
const onlyFg = png({ imgTextColor: 'yellow' });
ok('只改文字色 → 背景仍用预设', onlyFg.pngBg === WHITE && onlyFg.pngColor === '#FFD700');
const onlyBg = png({ imgBgColor: 'navy' });
ok('只改背景色 → 文字仍用预设', onlyBg.pngBg === '#000080' && onlyBg.pngColor === INK);
// 预设切换仍然生效（未自定义时）
ok('选深色预设 → 深底浅字', png({ imgTheme: 'dark' }).pngBg === '#1B1B1F');
ok('深色预设 + 自定义文字色 → 背景仍是预设深色',
  (() => { const o = png({ imgTheme: 'dark', imgTextColor: 'yellow' }); return o.pngBg === '#1B1B1F' && o.pngColor === '#FFD700'; })());

console.log('=== 5. 非法值降级 + 告警 ===');
const bad = png({ imgBgColor: 'XYZ' });
ok('非法色名降级为预设', bad.pngBg === WHITE, bad.pngBg);
ok('面板明确告警格式不对', /格式不对/.test(brief({ imgBgColor: 'XYZ' })), brief({ imgBgColor: 'XYZ' }));
ok('#123（三位简写）展开成 #112233', png({ imgTextColor: '#123' }).pngColor === '#112233');
ok('合法色不出现告警', !/格式不对/.test(brief({ imgTextColor: 'yellow' })));

console.log('=== 6. 面板文案 ===');
ok('自定义生效时显示实际色值',
  /#FFD700/.test(brief({ imgTextColor: 'yellow' })) && /自定义/.test(brief({ imgTextColor: 'yellow' })),
  brief({ imgTextColor: 'yellow' }));
ok('未自定义时显示预设名',
  /白底深字/.test(brief({})) && /预设/.test(brief({})), brief({}));

console.log('=== 7. manifest 自检 ===');
for (const k of ['imgBgColor', 'imgTextColor']) {
  const s = manifest.settings.find(x => x.key === k);
  ok(`${k} 存在且为 text`, !!s && s.type === 'text', s && s.type);
  ok(`${k} 有 hint 且提到色名`, !!s && /yellow|red|白|红/.test(s.hint || ''));
}
// select 必须有 options（searchStrategy 曾漏写导致空下拉框）
for (const s of manifest.settings) {
  if (s.type === 'select') ok(`select「${s.key}」有 options`, Array.isArray(s.options) && s.options.length > 0);
  if (s.type === 'number') ok(`number「${s.key}」有 min/max`, s.min !== undefined && s.max !== undefined);
}

console.log('=== 8. 首行颜色指令 ===');
// 【语法】只看首行首尾词是不是颜色：`red 正文 blue` = 红底蓝字。
// 误判代价是图里少几个字，所以面板必须显示剥出来的正文供自查。
function pngOf(q, s) {
  const r = E.renderPanel(q, { settings: s || {}, clipboard: '' });
  const c = r.cells.find(x => x.commit.includes('pngWidth'));
  return JSON.parse(c.commit.slice(c.commit.indexOf('{')));
}
ok('red 你好 blue → 红底蓝字，正文「你好」',
  (() => { const o = pngOf('red 你好 blue'); return o.pngBg === '#FF0000' && o.pngColor === '#0000FF' && o.text === '你好'; })(),
  pngOf('red 你好 blue'));
ok('navy 晚安 snow → 深蓝底雪白字',
  (() => { const o = pngOf('navy 晚安 snow'); return o.pngBg === '#000080' && o.pngColor === '#FFFAFA' && o.text === '晚安'; })());
ok('red 今天下雨了 → 只改文字色',
  (() => { const o = pngOf('red 今天下雨了'); return o.pngColor === '#FF0000' && o.text === '今天下雨了' && o.pngBg === WHITE; })());
ok('今天下雨了 blue → 只改文字色',
  (() => { const o = pngOf('今天下雨了 blue'); return o.pngColor === '#0000FF' && o.text === '今天下雨了'; })());
ok('色值形式也能用',
  (() => { const o = pngOf('#1B1B1F 正文 #FFD700'); return o.pngBg === '#1B1B1F' && o.pngColor === '#FFD700' && o.text === '正文'; })());
ok('中文色名 红 你好 蓝',
  (() => { const o = pngOf('红 你好 蓝'); return o.pngBg === '#FF0000' && o.pngColor === '#0000FF' && o.text === '你好'; })());
// 不当指令的情形
ok('普通文本原样', pngOf('今天天气真好').text === '今天天气真好');
ok('两个颜色词无正文（red blue）→ 普通文本', pngOf('red blue').text === 'red blue');
ok('单个词（red）→ 普通文本', pngOf('red').text === 'red');
// 多行：只吃首行，后面原样
ok('多行只处理首行',
  (() => { const o = pngOf('red 第一行\n第二行内容'); return o.text === '第一行\n第二行内容' && o.pngColor === '#FF0000'; })(),
  pngOf('red 第一行\n第二行内容'));
// 优先级：指令 > 设置页自定义 > 预设
ok('指令覆盖设置页自定义色',
  (() => { const o = pngOf('red 你好 blue', { imgBgColor: 'green', imgTextColor: 'pink' }); return o.pngBg === '#FF0000' && o.pngColor === '#0000FF'; })());
// 三种文本格式也要剥掉指令词
ok('导出 txt 也带剥后正文',
  (() => {
    const r = E.renderPanel('red 你好 blue', { settings: {}, clipboard: '' });
    const c = r.cells.find(x => x.commit.includes('"txt"'));
    return !!c && c.commit.includes('"text":"你好"');
  })());
// 面板要能自查
ok('面板显示「首行按颜色指令处理」',
  E.renderPanel('red 你好 blue', { settings: {}, clipboard: '' }).cells.map(c => c.text).join('|').includes('首行按颜色指令处理'));
ok('文件名不含颜色词',
  (() => {
    const t = E.renderPanel('red 你好世界我是一个标题 blue', { settings: {}, clipboard: '' }).cells.map(c => c.text).join('|');
    return t.includes('文件名：你好世界');
  })());

console.log('=== 9. 渐变与背景图 ===');
// 【写法】`起色/止色`，与用户给的例子一致：red/blue、#ffffff/#f111ff
ok('首词渐变 → 渐变底，正文剥净',
  (() => { const o = pngOf('red/blue 你好'); return o.pngBgGradient === '#FF0000/#0000FF' && o.text === '你好'; })(),
  pngOf('red/blue 你好'));
ok('色值渐变（用户例子）#ffffff/#f111ff',
  (() => { const o = pngOf('#ffffff/#f111ff 你好'); return o.pngBgGradient === '#FFFFFF/#F111FF' && o.text === '你好'; })(),
  pngOf('#ffffff/#f111ff 你好'));
ok('首尾双渐变：背景渐变 + 文字渐变',
  (() => {
    const o = pngOf('red/blue 你好 #000/#fff');
    return o.pngBgGradient === '#FF0000/#0000FF' && o.pngTextGradient === '#000000/#FFFFFF' && o.text === '你好';
  })(),
  pngOf('red/blue 你好 #000/#fff'));
ok('渐变底 + 纯色字', (() => {
  const o = pngOf('red/blue 你好 金');
  return o.pngBgGradient === '#FF0000/#0000FF' && o.pngColor === '#FFD700';
})(), pngOf('red/blue 你好 金'));
ok('纯色底 + 渐变字', (() => {
  const o = pngOf('red 你好 #000/#fff');
  return o.pngBg === '#FF0000' && o.pngTextGradient === '#000000/#FFFFFF';
})(), pngOf('red 你好 #000/#fff'));
ok('中文色名渐变 深蓝/金', (() => {
  const o = pngOf('深蓝/金 你好');
  return o.pngBgGradient === '#000080/#FFD700';
})(), pngOf('深蓝/金 你好'));
// 渐变角度
ok('渐变默认角度 90', pngOf('red/blue 你好').pngGradientAngle === 90, pngOf('red/blue 你好').pngGradientAngle);
ok('角度可设 45',
  (() => { const o = pngOf('red/blue 你好', { imgGradientAngle: '45' }); return o.pngGradientAngle === 45; })(),
  pngOf('red/blue 你好', { imgGradientAngle: '45' }).pngGradientAngle);
ok('角度非法值退回 90',
  (() => { const o = pngOf('red/blue 你好', { imgGradientAngle: 'abc' }); return o.pngGradientAngle === 90; })());
ok('没渐变时不传角度（少一个无用键）',
  (() => { const o = pngOf('你好'); return o.pngGradientAngle === undefined; })());
// 设置页也能填渐变
ok('设置页背景填渐变也生效',
  (() => { const o = pngOf('你好', { imgBgColor: 'red/blue' }); return o.pngBgGradient === '#FF0000/#0000FF'; })(),
  pngOf('你好', { imgBgColor: 'red/blue' }));
ok('设置页文字填渐变也生效',
  (() => { const o = pngOf('你好', { imgTextColor: '#000/#fff' }); return o.pngTextGradient === '#000000/#FFFFFF'; })());
// 半截渐变
ok('半截渐变 red/ 不认，整段当普通文本',
  (() => { const o = pngOf('red/ 你好'); return o.pngBgGradient === undefined && o.pngColor === '#202024' && o.text === 'red/ 你好'; })(),
  pngOf('red/ 你好'));
ok('渐变任一端非法 → 整条不生效',
  (() => { const o = pngOf('red/zzz 你好'); return o.pngBgGradient === undefined; })(),
  pngOf('red/zzz 你好'));
// 背景图
ok('设了背景图就传文件名',
  (() => { const o = pngOf('你好', { imgBgImage: 'imgBgImage.png' }); return o.pngBgImage === 'imgBgImage.png'; })(),
  pngOf('你好', { imgBgImage: 'imgBgImage.png' }));
ok('面板显示背景图名', (() => {
  const t = E.renderPanel('你好', { settings: { imgBgImage: 'a.png' }, clipboard: '' })
    .cells.map(c => c.text).join('|');
  return t.includes('背景图 a.png');
})());
ok('面板有「选择背景图」入口（走 ASSET 通道）', (() => {
  const r = E.renderPanel('你好', { settings: {}, clipboard: '' });
  const c = r.cells.find(x => x.commit.indexOf('ASSET') >= 0);
  return !!c && c.commit.includes('"key":"imgBgImage"');
})());
ok('设了背景图时有「去掉」入口（清空设置项）', (() => {
  const r = E.renderPanel('你好', { settings: { imgBgImage: 'a.png' }, clipboard: '' });
  const c = r.cells.find(x => x.text.indexOf('去掉背景图') >= 0);
  return !!c && c.commit.includes('"value":""');
})());
ok('没设背景图时不显示「去掉」', (() => {
  const r = E.renderPanel('你好', { settings: {}, clipboard: '' });
  return !r.cells.some(x => x.text.indexOf('去掉背景图') >= 0);
})());
ok('面板显示渐变时带角度', (() => {
  const t = E.renderPanel('red/blue 你好', { settings: {}, clipboard: '' }).cells.map(c => c.text).join('|');
  return t.includes('渐变') && t.includes('角度 90°');
})());
ok('填了渐变不误报「格式不对」', (() => {
  const t = E.renderPanel('你好', { settings: { imgBgColor: 'red/blue' }, clipboard: '' }).cells.map(c => c.text).join('|');
  return !t.includes('格式不对');
})());
ok('填了乱码仍然报「格式不对」', (() => {
  const t = E.renderPanel('你好', { settings: { imgBgColor: 'zzz!' }, clipboard: '' }).cells.map(c => c.text).join('|');
  return t.includes('格式不对');
})());

console.log('=== 10. 空白与换行原样保留 ===');
// 宿主侧曾对正文 trim / isNotBlank，导致「前导空格、尾部空行」被吞。
// 插件这一层要保证：不管传进来什么，text 字段必须与原串逐字节一致。
const exact = (q) => pngOf(q).text;

ok('前导空格原样给宿主', exact('     你好') === '     你好', JSON.stringify(exact('     你好')));
ok('五个空格 + 正文，与直接正文的差别只在空格',
  exact('     你好') !== exact('你好') && exact('     你好').length === exact('你好').length + 5);
ok('尾部空行原样保留', exact('只有\n\n\n') === '只有\n\n\n', JSON.stringify(exact('只有\n\n\n')));
ok('前导空行原样保留', exact('\n\n只有') === '\n\n只有', JSON.stringify(exact('\n\n只有')));
ok('中间空行原样保留', exact('A\n\n\nB') === 'A\n\n\nB', JSON.stringify(exact('A\n\n\nB')));
ok('行首缩进原样保留', exact('A\n   B') === 'A\n   B', JSON.stringify(exact('A\n   B')));
ok('纯空格也是内容，不被当成空',
  (() => { const r = E.renderPanel('   ', { settings: {}, clipboard: 'xxx' }); return r.cells[0].text.indexOf('输入框') === 0; })(),
  E.renderPanel('   ', { settings: {}, clipboard: 'xxx' }).cells[0].text);
ok('纯回车也是内容', exact('\n') === '\n', JSON.stringify(exact('\n')));
// 颜色指令不该吃掉正文里的缩进与尾部空行
ok('指令后的正文保留尾部空行',
  (() => { const o = pngOf('red 你好 blue\n\n\n'); return o.text === '你好\n\n\n'; })(),
  JSON.stringify(pngOf('red 你好 blue\n\n\n').text));
ok('指令与正文间多空格不影响，正文内部空格不压缩',
  (() => { const o = pngOf('red    a  b   blue'); return o.text === 'a  b'; })(),
  JSON.stringify(pngOf('red    a  b   blue').text));
// 全角空格也是空白字符（\s 匹配 U+3000），所以它被当成分隔符而不是缩进——
// 这符合直觉：用户打全角空格就是为了隔开词。
ok('单侧颜色词剥掉，正文内部缩进仍在',
  (() => { const o = pngOf('red a   b'); return o.text === 'a   b'; })(),
  JSON.stringify(pngOf('red a   b').text));

console.log('=== 11. 指令与设置页色的优先级 ===');
// 【曾经的 bug】句尾单侧渐变被塞进背景色 → 用户写 `你好 blue` 看到底色变了、字没变。
// 正确的分层：指令 > 设置页 > 预设，且纯色与渐变必须互斥（否则指令纯色会被
// 设置页的渐变键盖掉——宿主见渐变就按渐变画）。

const SET = { imgTextColor: 'green', imgBgColor: 'beige' };
const bgSet = (q, s) => pngOf(q, s).pngBg;
const fgSet = (q, s) => pngOf(q, s).pngColor;
const bgGradSet = (q, s) => pngOf(q, s).pngBgGradient;
const fgGradSet = (q, s) => pngOf(q, s).pngTextGradient;

// 1) 句尾 = 文字色（核心 bug）
ok('句尾纯色是文字色（不受设置页影响）', fgSet('你好 blue', SET) === '#0000FF', fgSet('你好 blue', SET));
ok('句尾纯色不改背景（设置页的米色仍在）', bgSet('你好 blue', SET) === '#F5F5DC', bgSet('你好 blue', SET));
ok('句尾渐变也是文字色，不落到背景', fgGradSet('你好 #000/#fff', SET) === '#000000/#FFFFFF', fgGradSet('你好 #000/#fff', SET));
ok('句尾渐变时背景不产生渐变', bgGradSet('你好 #000/#fff', SET) === undefined, bgGradSet('你好 #000/#fff', SET));

// 2) 首尾双色：指令完全压过设置页
ok('双色指令覆盖设置页文字色', fgSet('red 你好 blue', SET) === '#0000FF');
ok('双色指令覆盖设置页背景色', bgSet('red 你好 blue', SET) === '#FF0000');
ok('双色指令覆盖设置页文字渐变',
  (() => { const s = { imgTextColor: '#111/#999' }; const o = pngOf('red 你好 blue', s); return o.pngColor === '#0000FF' && o.pngTextGradient === undefined; })(),
  pngOf('red 你好 blue', { imgTextColor: '#111/#999' }));

// 3) 纯色/渐变互斥：指令纯色 + 设置页渐变，不能两个都留着
ok('设置页文字渐变被指令纯色顶掉（不留渐变键）',
  (() => {
    const s = { imgTextColor: '#111/#999' };
    const o = pngOf('你好 blue', s);
    return o.pngColor === '#0000FF' && o.pngTextGradient === undefined;
  })(),
  pngOf('你好 blue', { imgTextColor: '#111/#999' }));
// 指令没指定背景时，设置页的背景渐变理应照旧生效——不能因为「指令用过」就全盘清空。
ok('指令只管文字色时，设置页背景渐变仍生效',
  (() => {
    const s = { imgBgColor: '#111/#999' };
    const o = pngOf('red 你好', s);
    return o.pngColor === '#FF0000' && o.pngBgGradient === '#111111/#999999';
  })(),
  pngOf('red 你好', { imgBgColor: '#111/#999' }));
// 但指令一旦给了背景纯色，设置页的背景渐变就必须让位（两者互斥）
ok('指令给背景纯色时，设置页背景渐变被顶掉',
  (() => {
    const s = { imgBgColor: '#111/#999' };
    const o = pngOf('navy 你好 blue', s);
    return o.pngBg === '#000080' && o.pngBgGradient === undefined;
  })(),
  pngOf('navy 你好 blue', { imgBgColor: '#111/#999' }));

// 4) 只在设置页填色（无指令）时照旧生效
ok('无指令时设置页文字色生效', fgSet('你好', SET) === '#008000', fgSet('你好', SET));
ok('无指令时设置页背景色生效', bgSet('你好', SET) === '#F5F5DC');
ok('无指令时设置页渐变生效', bgGradSet('你好', { imgBgColor: 'red/blue' }) === '#FF0000/#0000FF');

// 5) 单侧渐变当底色（句首），仍要给设置页文字色让位
ok('句首渐变当底色，文字色取设置页',
  (() => { const o = pngOf('red/blue 你好', SET); return o.pngBgGradient === '#FF0000/#0000FF' && o.pngColor === '#008000' && o.pngTextGradient === undefined; })(),
  pngOf('red/blue 你好', SET));

// 6) 面板文案要能看出谁在生效
ok('面板显示（首行指令）与最终色',
  (() => {
    const t = E.renderPanel('你好 blue', { settings: SET, clipboard: '' }).cells.map(c => c.text).join('|');
    return t.includes('首行指令') && t.includes('#0000FF');
  })());

console.log('===');
console.log(fail === 0 ? 'ALL PASS (' + pass + ')' : 'FAIL ' + fail + ' / ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);