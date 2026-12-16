// text-to-file 回归测试：文件名规则 + 面板预览与宿主同口径。
//
// 【为什么这个插件最需要测试】它的文件名规则在两侧各写了一遍：
// 宿主 PluginPanelWindow.deriveFileName()（Kotlin）与插件 previewName()（JS）。
// 两边一旦不一致，面板上「文件名：xxx」就是假的——用户看到 xxx，
// 分享窗口里却是 yyy，而且没有任何报错能暴露这件事。
// 所以这里的用例表要能直接和 Kotlin 侧的注释逐条对上。
const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'text-to-file', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const VER = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8')).version;
const E = new Function(src + '\n;return {previewName,looksLikeMarkdown,looksLikeHtml,renderPanel};').call({});

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

console.log('=== 1. 文件名：普通短句 ===');
ok('十六字以内整句全用', E.previewName('今天天气不错') === '今天天气不错', E.previewName('今天天气不错'));
// 20 个汉字、无标点 -> 硬切前 16 字
ok('超长中文硬切 16 字', E.previewName('甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉') === '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳',
  E.previewName('甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉'));
ok('句读优先于长度', E.previewName('今天下午我们去了公园，然后看到了很多花') === '今天下午我们去了公园',
  E.previewName('今天下午我们去了公园，然后看到了很多花'));

console.log('=== 2. 文件名：标点断句只认 6..20 字区间 ===');
// 规则：j 从 6 开始扫（0 基），所以第 7 个字上的标点才生效；第 6 个字（index 5）不认。
ok('index 5 的标点不截（太靠前不像标题）', E.previewName('一二三四五，六七八九十一二') === '一二三四五，六七八九十一二',
  E.previewName('一二三四五，六七八九十一二'));
ok('index 6 的标点截断', E.previewName('一二三四五六，七八九十') === '一二三四五六', E.previewName('一二三四五六，七八九十'));
ok('index 10 的标点截断', E.previewName('今天下午我们去了公园，然后看到了很多花') === '今天下午我们去了公园',
  E.previewName('今天下午我们去了公园，然后看到了很多花'));
// index 20 仍在区间内（上限 20），截出 20 字而不是 16 字
ok('index 20 的标点仍生效（短语上限 20）',
  E.previewName('甲'.repeat(20) + '，尾巴') === '甲'.repeat(20), E.previewName('甲'.repeat(20) + '，尾巴'));
// index 21 超出区间 -> 退回硬切 16
ok('index 21 的标点不管（超上限转硬切）',
  E.previewName('甲'.repeat(21) + '，尾') === '甲'.repeat(16), E.previewName('甲'.repeat(21) + '，尾'));

console.log('=== 3. 文件名：结构标记剥离 ===');
ok('行首 # 剥离', E.previewName('# 我的笔记') === '我的笔记', E.previewName('# 我的笔记'));
ok('行首 > 剥离', E.previewName('> 引用的一句话') === '引用的一句话', E.previewName('> 引用的一句话'));
ok('行首 - 剥离', E.previewName('- 待办事项') === '待办事项', E.previewName('- 待办事项'));
ok('行首 1. 剥离', E.previewName('1. 第一步做什么') === '第一步做什么', E.previewName('1. 第一步做什么'));
ok('行首 HTML 标签剥离', E.previewName('<p>一段HTML</p>') === '一段HTML', E.previewName('<p>一段HTML</p>'));
ok('行尾标签必须撕掉（/ 和 > 会被清洗成下划线）', !/_/.test(E.previewName('<div>正文内容</div>')), E.previewName('<div>正文内容</div>'));
ok('跳过空行取首个非空行', E.previewName('\n\n\n真正的第一行\n第二行') === '真正的第一行', E.previewName('\n\n\n真正的第一行\n第二行'));
ok('CRLF 正常处理', E.previewName('标题一\r\n正文') === '标题一', E.previewName('标题一\r\n正文'));

console.log('=== 4. 文件名：英文按空格回退 ===');
ok('英文长句不在单词中间切断',
  E.previewName('The quick brown fox jumps over the lazy dog') === 'The quick brown', E.previewName('The quick brown fox jumps over the lazy dog'));
ok('短英文句不退回空格（退回会只剩一个词）',
  E.previewName('Python 是最好的语言吗') === 'Python 是最好的语言吗', E.previewName('Python 是最好的语言吗'));

console.log('=== 5. 文件名：纯标点/纯符号交回兜底 ===');
ok('纯中文标点返回空', E.previewName('。。。。。。') === '', E.previewName('。。。。。。'));
ok('纯符号返回空', E.previewName('★☆★☆★☆') === '', E.previewName('★☆★☆★☆'));
ok('空串返回空', E.previewName('') === '', E.previewName(''));

console.log('=== 6. 文件名：非法字符清洗 ===');
ok('斜杠变下划线', !/\//.test(E.previewName('a/b/c 的路径')), E.previewName('a/b/c 的路径'));
ok('冒号变下划线', !/[:]/.test(E.previewName('标题：副标题 说明')), E.previewName('标题：副标题 说明'));
ok('结尾下划线与空格被剥掉', !/[._ ]$/.test(E.previewName('重要!!! a/b ')), E.previewName('重要!!! a/b '));

console.log('=== 7. 格式识别 ===');
ok('MD 标题识别', E.looksLikeMarkdown('# 标题') === true);
ok('MD 表格识别', E.looksLikeMarkdown('| a | b |\n| - | - |\n| 1 | 2 |') === true);
ok('纯文本不误判', E.looksLikeMarkdown('今天天气不错，出门走走。') === false);
ok('HTML 识别', E.looksLikeHtml('<div>内容</div>') === true);
ok('纯文本不误判 HTML', E.looksLikeHtml('今天天气不错') === false);

console.log('=== 8. 面板：来源与文件名与宿主同口径 ===');
function flat(tree) {
  return (tree.cells || []).map(c => (c.text || '') + (c.commit ? ' <' + c.commit + '>' : '')).join('\n');
}
let f = flat(E.renderPanel('今天下午我们去了公园然后看到了很多花', { settings: {}, clipboard: '' }));
ok('输入框有内容 -> 标「输入框：」', /输入框：/.test(f), f.split('\n')[0]);
ok('文件名取句读处', /文件名：今天下午我们去了公园/.test(f), f.split('\n').find(l => l.indexOf('文件名') >= 0));
f = flat(E.renderPanel('', { settings: {}, clipboard: '剪贴板里的一段话' }));
ok('输入框空 -> 回退剪贴板', /剪贴板：/.test(f), f.split('\n')[0]);
ok('剪贴板内容也参与取名字', /文件名：剪贴板里的一段话/.test(f), f.split('\n').find(l => l.indexOf('文件名') >= 0));
f = flat(E.renderPanel('', { settings: {}, clipboard: '' }));
ok('两边都空 -> 显示无内容', /无内容/.test(f), f.split('\n')[0]);

console.log('=== 9. 面板：兜底前缀与宿主一致 ===');
// 宿主 exportVia()：txt=文本 / md=笔记 / html=页面
f = flat(E.renderPanel('。。。。。。', { settings: { defaultFormat: 'md' }, clipboard: '' }));
ok('MD 取不出名字 -> 兜底「笔记」', /文件名：笔记/.test(f), f.split('\n').find(l => l.indexOf('文件名') >= 0));
f = flat(E.renderPanel('。。。。。。', { settings: { defaultFormat: 'html' }, clipboard: '' }));
ok('HTML 取不出名字 -> 兜底「页面」', /文件名：页面/.test(f), f.split('\n').find(l => l.indexOf('文件名') >= 0));
f = flat(E.renderPanel('。。。。。。', { settings: { defaultFormat: 'txt' }, clipboard: '' }));
ok('TXT 取不出名字 -> 兜底「文本」', /文件名：文本/.test(f), f.split('\n').find(l => l.indexOf('文件名') >= 0));

console.log('=== 10. 面板：四个格式入口 ===');
f = flat(E.renderPanel('内容', { settings: {}, clipboard: '' }));
['"format":"txt"', '"format":"md"', '"format":"html"', '"format":"png"'].forEach(k => {
  ok('有入口 ' + k, f.indexOf(k) >= 0);
});
ok('面板版本横幅存在', f.length > 0);

console.log('=== 11. 图片参数：设置项真的传到宿主了 ===');
// 【这一节为什么必须有】宿主原本把图片尺寸/字号/行距/配色全写成 private const，
// 插件传什么都改不了。现在改成读 JSON 的 png* 键——但只有「插件侧确实拼了这些键」
// 和「宿主确实解析了这些键」两头都对上，用户的设置才真的生效。这一节守前一头。
function pngCell(settings) {
  const p = E.renderPanel('内容', { settings: settings || {}, clipboard: '' });
  return p.cells.find(c => c.commit.indexOf('"format":"png"') >= 0);
}
function pngJson(settings) {
  const c = pngCell(settings);
  return JSON.parse(c.commit.replace('\uE000EXPORT\uE000', ''));
}
ok('图片格带上了 pngWidth', pngJson({ imgWidth: '720' }).pngWidth === 720);
ok('图片格带上了 pngTextSize', pngJson({ imgFontSize: '52' }).pngTextSize === 52);
ok('图片格带上了 pngLineSpacing', pngJson({ imgLineSpacing: '1.8' }).pngLineSpacing === 1.8);
ok('图片格带上了 pngPadding', pngJson({ imgPadding: '96' }).pngPadding === 96);
ok('居中设置在 JSON 里是 center', pngJson({ imgAlign: 'center' }).pngAlign === 'center');
ok('默认是左对齐', pngJson({}).pngAlign === 'left');
// 配色：四个主题各给一对色值，且 bg/color 必须不同（同色 = 字看不见）
['light', 'dark', 'paper', 'ink'].forEach(t => {
  const j = pngJson({ imgTheme: t });
  ok('主题 ' + t + ' 有合法色值', /^#[0-9A-Fa-f]{6}$/.test(j.pngBg) && /^#[0-9A-Fa-f]{6}$/.test(j.pngColor));
  ok('主题 ' + t + ' 底色与字色不同', j.pngBg.toUpperCase() !== j.pngColor.toUpperCase());
});
ok('默认主题是白底', pngJson({}).pngBg === '#FFFFFF');
// 缺设置（旧版插件数据/首次安装）：不能崩，也不能传出 NaN
(function () {
  const j = pngJson({});
  ok('设置全空时参数取默认值', j.pngWidth === 1080 && j.pngTextSize === 42 && j.pngLineSpacing === 1.5 && j.pngPadding === 64,
    [j.pngWidth, j.pngTextSize, j.pngLineSpacing, j.pngPadding]);
})();
// 非法值：宿主会钳制，但插件这边不该先产出 NaN（JSON.stringify(NaN) → null，宿主读到 0）
(function () {
  const j = pngJson({ imgWidth: 'abc', imgFontSize: '', imgLineSpacing: 'x' });
  ok('非法值不产生 NaN', isFinite(j.pngWidth) && isFinite(j.pngTextSize) && isFinite(j.pngLineSpacing),
    [j.pngWidth, j.pngTextSize, j.pngLineSpacing]);
})();
// 【守卫】pngMinHeight 不传了——「晚安」两个字也撑 1080×475 是 bug 不是特性。
// 高度由内容决定，需要固定比例的插件应显式传 pngMinHeight。
ok('pngMinHeight 默认不传（高度跟内容走）',
  pngJson({}).pngMinHeight === undefined,
  [pngJson({}).pngMinHeight]);
ok('pngAutoFit 默认不传（自适应开）',
  pngJson({}).pngAutoFit === undefined,
  [pngJson({}).pngAutoFit]);
ok('imgFit=off 时传 pngAutoFit=off',
  pngJson({ imgFit: 'off' }).pngAutoFit === 'off',
  [pngJson({ imgFit: 'off' }).pngAutoFit]);
ok('imgFit=on 时 pngAutoFit 不传',
  pngJson({ imgFit: 'on' }).pngAutoFit === undefined,
  [pngJson({ imgFit: 'on' }).pngAutoFit]);
console.log('=== 12. 图片样式说明行不该是个按钮 ===');
(function () {
  const c = E.renderPanel('内容', { settings: { imgTheme: 'dark' }, clipboard: '' })
    .cells.find(x => x.text.indexOf('图片样式：') === 0);
  ok('说明行存在', !!c, c && c.text);
  ok('点它不上屏也不出图（commit 为空）', c && c.commit === '', c && c.commit);
  ok('说明行显示当前主题', c && /深底白字/.test(c.text), c && c.text);
})();

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 （manifest v' + VER + '） ===');
process.exit(fail ? 1 : 0);
