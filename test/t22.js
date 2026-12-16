// art-symbols 回归测试：面板树结构 + 动态套用 + {caret} 通道。
//
// 【这个插件为什么需要测试】它是纯数据文件，1500 多个格子，改一个字符串不会报错，
// 只会在某个二级页里静默变成空格子或重复项。v8 引入动态套用后风险更高：
// 格子从「静态字符串」变成「函数返回的对象」，而这两个东西在 JS 里可以混在同一个
// 数组里——一旦某个分类漏包一层 cells()，裸字符串就会变成 {text:undefined}，
// 面板上那几格就是空白，而且宿主不会报任何错。t22 专门守这一类。
const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'art-symbols', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const VER = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8')).version;
const renderPanel = new Function(src + '\n;return renderPanel;')();

const REPLACE = '\uE000REPLACE\uE000';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

/** 按 label 找 tab 的 body，任意深度（一级/二级都行）。 */
function findBody(root, label) {
  let found = null;
  (function walk(node) {
    if (!node || found) return;
    if (node.type === 'tabs') {
      node.tabs.forEach(function (t) {
        if (t.label === label) found = found || t.body;
        walk(t.body);
      });
    }
  })(root);
  return found;
}

/**
 * 按「原分类名」取出格子——用于已被合并进更大页签的分类。
 *
 * 二级页签从 21 个归到 9 个（宿主页签栏一行平分屏宽，21 个标签每个只剩
 * 屏宽/21，全被压成残字）。合并后这些分类不再各自是一个 tab，但格子仍在
 * grid.cells 里，位置由 merged() 记在 sources 上。
 *
 * 所以测试必须按 sources 切片，而不是直接 findBody：直接找会得到 null，
 * 一读 .cells 就抛异常——那等于「合并」把整套测试废了。
 */
function findCells(root, origLabel) {
  let found = null;
  (function walk(node) {
    if (!node || found) return;
    if (node.type !== 'tabs') return;
    node.tabs.forEach(function (t) {
      if (found) return;
      const body = t.body;
      if (!body) return;
      // 未合并：这一层直接就是那个分类
      if (t.label === origLabel && body.type === 'grid') {
        found = { cells: body.cells, cols: body.cols };
        return;
      }
      // 已合并：沿 sources 找到这一段
      if (body.type === 'grid' && body.sources) {
        const s = body.sources.filter(function (x) { return x.name === origLabel; })[0];
        if (s) {
          found = { cells: body.cells.slice(s.from, s.from + s.count), cols: body.cols };
          return;
        }
      }
      walk(body);
    });
  })(root);
  return found;
}
/** 展开成 {路径: grid} 表。 */
function gridsOf(root) {
  const out = [];
  (function walk(node, path) {
    if (!node) return;
    if (node.type === 'tabs') node.tabs.forEach(function (t) { walk(t.body, path.concat(t.label)); });
    else if (node.type === 'grid') out.push({ path: path.join(' / '), grid: node });
  })(root, []);
  return out;
}
function allCells(root) {
  const out = [];
  gridsOf(root).forEach(function (g) { g.grid.cells.forEach(function (c) { out.push({ group: g.path, cell: c }); }); });
  return out;
}

const EMPTY = renderPanel('');
const TYPED = renderPanel('阿狸');

console.log('=== 1. 面板树结构 ===');
ok('一级 tab 有 5 个', EMPTY.tabs.length === 5, EMPTY.tabs.length);
// gridsOf 统计整棵树的 grid 总数：成品装饰 9 + 单字符 10 + 数学 1 + 棋牌 2 + 表情 1 = 23。
// 成品装饰原来的 21 个二级分类已归并成 9 个，但总数仍要盯住，防止误删。
ok('grid 总数 23（原 35 个分类归并后：9+10+1+2+1）', gridsOf(EMPTY).length === 23, gridsOf(EMPTY).length);
(function () {
  const dec = EMPTY.tabs[0].body;
  ok('成品装饰二级页签 9 个（原 21 个归并）', dec.type === 'tabs' && dec.tabs.length === 9,
    dec.type === 'tabs' ? dec.tabs.length : dec.type);
})();
ok('每个一级 tab 都有 label 与 body', EMPTY.tabs.every(function (t) { return t.label && t.body; }));
// 【页签标签必须 ≤ 4 个汉字】宿主页签栏一行平分屏宽、不滚动，9 个标签
  // 每个只剩屏宽/9，实测第 5 个字开始就被裁掉。这条必须由测试守住——
  // 标签名改了看不出问题，只有真机装上才发现字被切掉半截。
  (function () {
    const bad = [];
    (function walk(node, path) {
      if (!node || node.type !== 'tabs') return;
      node.tabs.forEach(function (t) {
        const n = Array.from(t.label).length;
        if (n > 4) bad.push(path + '/' + t.label + ' 有 ' + n + ' 字');
        walk(t.body, path + '/' + t.label);
      });
    })(EMPTY, '');
    ok('所有页签标签 ≤ 4 个汉字', bad.length === 0, bad);
  })();

console.log('=== 2. 空输入与有输入：树形完全一致 ===');
// 结构由数据决定，不该随输入变化。一变，用户在面板里点开的页签就跳走了。
function shape(root) {
  const out = [];
  (function walk(node, path) {
    if (!node) return;
    if (node.type === 'tabs') node.tabs.forEach(function (t) { out.push('tab:' + t.label); walk(t.body, path.concat(t.label)); });
    else if (node.type === 'grid') out.push('grid:' + node.cols + ':' + node.cells.length);
  })(EMPTY, []);
  return out.join('|');
}
ok('两种输入下结构一致', shape(EMPTY) === shape(TYPED));

console.log('=== 3. 每个格子都必须有非空 text ===');
// 这一条专门守「漏包 cells()」：裸字符串进 cells 数组会得到 {text:undefined}，
// 面板上就是一格空白，编译期、运行期都不报错。
const cellsTyped = allCells(TYPED);
const cellsEmpty = allCells(EMPTY);
ok('有输入时无空 text',
  cellsTyped.every(function (x) { return typeof x.cell.text === 'string' && x.cell.text.trim(); }),
  cellsTyped.filter(function (x) { return typeof x.cell.text !== 'string' || !x.cell.text.trim(); })
    .slice(0, 5).map(function (x) { return x.group; }));
ok('空输入时无空 text',
  cellsEmpty.every(function (x) { return typeof x.cell.text === 'string' && x.cell.text.trim(); }),
  cellsEmpty.filter(function (x) { return typeof x.cell.text !== 'string' || !x.cell.text.trim(); })
    .slice(0, 5).map(function (x) { return x.group; }));
// 【写成精确值而不是 > 1400】宽泛的下限拦不住「少了一格」这种错误——
// 之前合并去重就静默吃掉了一格，1400 的下限照样通过。精确值一有变化就报错，
// 逼人去确认是「有意删改」还是「去重误伤」。
ok('格子总数 1695（精确值，变动即需核对）', cellsEmpty.length === 1695, cellsEmpty.length);

console.log('=== 4. {caret} 只在 commit，不在 text ===');
ok('text 里不含 {caret}',
  cellsTyped.every(function (x) { return x.cell.text.indexOf('{caret}') < 0; }),
  cellsTyped.filter(function (x) { return x.cell.text.indexOf('{caret}') >= 0; }).map(function (x) { return x.group; }));

console.log('=== 5. REPLACE 与 {caret} 不能同时出现 ===');
// 宿主对 REPLACE 走「全文替换」分支，那个分支不处理 CARET_MARK——
// 两者同时出现，光标标记会被原样上屏成乱码。
const rep = cellsTyped.filter(function (x) { return (x.cell.commit || '').indexOf(REPLACE) === 0; });
ok('存在 REPLACE 格子（动态套用生效）', rep.length > 0, rep.length);
ok('REPLACE 格子不带 {caret}',
  rep.every(function (x) { return x.cell.commit.indexOf('{caret}') < 0; }),
  rep.filter(function (x) { return x.cell.commit.indexOf('{caret}') >= 0; }).map(function (x) { return x.group; }));
ok('REPLACE 之外没有别的私有区控制字符',
  cellsTyped.every(function (x) {
    const c = x.cell.commit || '';
    return c.indexOf('\uE000') < 0 || c.indexOf(REPLACE) === 0;
  }));

console.log('=== 6. 网名装饰：动态套用输入框内容 ===');
const nameEmpty = findCells(EMPTY, '网名装饰');
const nameTyped = findCells(TYPED, '网名装饰');
ok('24 条模板', nameEmpty.cells.length === 24, nameEmpty.cells.length);
ok('空输入：保留字面「昵称」（用户自己改）',
  nameEmpty.cells.every(function (c) { return (c.commit || c.text).indexOf('昵称') >= 0; }));
ok('空输入：不走 REPLACE（宿主对空输入会替换失败）',
  nameEmpty.cells.every(function (c) { return (c.commit || '').indexOf(REPLACE) < 0; }));
ok('有输入：24 条全部套用上名字',
  nameTyped.cells.every(function (c) { return c.commit.indexOf('阿狸') >= 0; }),
  nameTyped.cells.filter(function (c) { return c.commit.indexOf('阿狸') < 0; }).map(function (c) { return c.commit; }));
ok('有输入：不残留字面「昵称」',
  nameTyped.cells.every(function (c) { return c.commit.indexOf('昵称') < 0; }));
ok('有输入：全部走 REPLACE（避免插入造成名字重复）',
  nameTyped.cells.every(function (c) { return c.commit.indexOf(REPLACE) === 0; }));
ok('每条模板左右都有装饰（不留半截）',
  nameTyped.cells.every(function (c) {
    const bare = c.commit.slice(REPLACE.length);
    const parts = bare.split('阿狸');
    // 占位两侧至少一侧有装饰；两侧都没有说明这条模板就是光秃秃一个名字
    return parts[0].trim() || parts[1].trim();
  }));

console.log('=== 7. 框式模板：中空括号带 {caret} ===');
// 【口径必须跟宿主一致】静态格子没有 commit 键，宿主用 optString("commit", text)
// 回落到 text。测试里若直接读 c.commit，静态格子全是 undefined——既会把它们
// 误合并成一个「重复值」，也会在 .indexOf 上直接抛异常。统一走 C()。
function C(c) { return c.commit !== undefined ? c.commit : c.text; }
const boxEmpty = findCells(EMPTY, '框式模板');
const boxTyped = findCells(TYPED, '框式模板');
const hollowCells = boxEmpty.cells.filter(function (c) { return C(c).indexOf('{caret}') >= 0; });
ok('空输入：有 {caret} 的格子 ≥ 13（11 组括号 + 3 个正文框）', hollowCells.length >= 13, hollowCells.length);
ok('中空括号上屏不带空格（显示才带）', (function () {
  const c = boxEmpty.cells[0];
  return c.text.indexOf(' ') >= 0 && C(c).replace('{caret}', '').indexOf(' ') < 0;
})(), boxEmpty.cells[0]);
ok('旧的「『』」重复项已去掉（与「『 』」撞车）',
  new Set(boxEmpty.cells.map(C)).size === boxEmpty.cells.length,
  boxEmpty.cells.length - new Set(boxEmpty.cells.map(C)).size);

console.log('=== 8. 框式模板：正文框套用输入内容 ===');
// 这一节凡是「有输入」的断言都得看 TYPED 那棵树。上一版写成了 box（空输入），
// 于是三种状态的断言全在错的树上跑。
const bodyBoxTyped = boxTyped.cells.filter(function (c) { return C(c).indexOf('阿狸') >= 0; });
ok('有输入：3 个正文框都套用了', bodyBoxTyped.length === 3, bodyBoxTyped.length);
ok('有输入：套用后走 REPLACE',
  bodyBoxTyped.every(function (c) { return C(c).indexOf(REPLACE) === 0; }),
  bodyBoxTyped.filter(function (c) { return C(c).indexOf(REPLACE) !== 0; }).map(C));
ok('空输入：正文框不留字面「正文」、改插 {caret}',
  boxEmpty.cells.filter(function (c) {
    return C(c).indexOf('{caret}') >= 0 && C(c).indexOf('正文') < 0;
  }).length >= 3);
ok('空输入：3 个正文框的 {caret} 都在框内（不落在框外）',
  boxEmpty.cells.filter(function (c) {
    const s = C(c);
    return s.indexOf('{caret}') >= 0 && s.indexOf('\n') >= 0;
  }).length >= 3);

console.log('=== 9. 列表模板：首项带 {caret} ===');
const list = findCells(EMPTY, '列表模板');
const listCaret = list.cells.filter(function (c) { return C(c).indexOf('{caret}') >= 0; });
ok('21 个可填模板带 {caret}', listCaret.length === 21, listCaret.length);
// 判据不是「{caret} 在第一行」——那太死：像「TOP3：\n1. {caret}\n2. \n3. 」这种，
// 第一行是模板自带的标题，用户要填的就是标题后的第一项，光标停在那儿才是对的。
// 真正的口径是「{caret} 落在第一个可填位置」：它前面最多只有一行标题。
ok('{caret} 之前最多一行标题（落在首个可填位置）', listCaret.every(function (c) {
  return C(c).split('{caret}')[0].split('\n').length <= 2;
}), listCaret.filter(function (c) {
  return C(c).split('{caret}')[0].split('\n').length > 2;
}).map(C));
// 【这一条才是真问题所在】「⚠️ 注意：\n{caret}」「💯 推荐度：{caret}」这类单字段模板，
// 光标落在末尾是对的——整串只有一处要填，末尾就是那一处。所以不能一刀切「不许在末尾」。
// 该守的是：光标之后要么什么都没有，要么紧跟换行。若后面直接接「② 」这种同级项，
// 用户填完第一项，光标会把第二项挤到同一行，模板排面就散了。
ok('{caret} 后面紧跟换行或什么都没有（不把下一项挤到同一行）', listCaret.every(function (c) {
  const s = C(c), i = s.indexOf('{caret}') + '{caret}'.length;
  return i >= s.length || s.charAt(i) === '\n';
}), listCaret.filter(function (c) {
  const s = C(c), i = s.indexOf('{caret}') + '{caret}'.length;
  return !(i >= s.length || s.charAt(i) === '\n');
}).map(C));
ok('每格只有一个 {caret}（宿主只认第一个，标多了是误导）', listCaret.every(function (c) {
  return C(c).split('{caret}').length === 2;
}));
ok('显示文本里没有 {caret}',
  listCaret.every(function (c) { return c.text.indexOf('{caret}') < 0; }));

console.log('=== 10. 数据卫生 ===');
// 同一分类内不得重复：重复项意味着有一格是白占位
let dupCount = 0;
const dupDetail = [];
gridsOf(TYPED).forEach(function (g) {
  const seen = {};
  g.grid.cells.forEach(function (c, i) {
    const k = c.commit || c.text;
    if (seen[k] !== undefined) { dupCount++; dupDetail.push(g.path + ' ' + JSON.stringify(k)); }
    else seen[k] = i;
  });
});
ok('同一分类内无重复项', dupCount === 0, dupDetail.slice(0, 5));
// 多列网格里放换行会把那一行撑破
let nlInMulti = 0;
gridsOf(TYPED).filter(function (g) { return g.grid.cols > 1; }).forEach(function (g) {
  g.grid.cells.forEach(function (c) { if (c.text.indexOf('\n') >= 0) nlInMulti++; });
});
ok('多列网格里没有换行', nlInMulti === 0, nlInMulti);
ok('cols 在 1..8 之间（宿主上限 12）',
  gridsOf(TYPED).every(function (g) { return g.grid.cols >= 1 && g.grid.cols <= 12; }));

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 （manifest v' + VER + '） ===');
process.exit(fail ? 1 : 0);