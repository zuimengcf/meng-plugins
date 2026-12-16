// wanxiang-assistant 上屏通道回归测试：成品文本不得走 K（编码流注入）。
//
// 【为什么这条必须守住】K 通道把内容逐字符当物理按键注入编码流，让 Rime 自己算候选。
// 汉字没有键码会直接落字，所以早期看起来是好的——**但字母有键码**。
// 于是「沪A　上海市」里的 A 被当成拼音编码喂进引擎，成了候选触发键，
// 上屏结果变成「沪　上海崇明区R冀　河北石家庄AA」：相邻几条数据粘在一起。
// 这种错误不报错、不崩溃，只是安静地上错内容，只能靠测试盯。
//
// 判据：数据条目（mode=word）走 RAW；只有触发码（mode=code 且 def 以 / 开头）
// 才走 K——那一支的目的正是「把码送进引擎出候选」。
const fs = require('fs');
const path = require('path');
const P = path.join(__dirname, '..', 'src', 'wanxiang-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const VER = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8')).version;
const E = new Function(src + '\n;return {renderPanel};').call({});

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

// 通道前缀：必须与宿主 PluginPanelWindow 的常量逐字符一致，否则通道根本不触发
const K = "\uE004KEYS\uE004";
const RAW = "\uE00CRAW\uE00C";
const ACT = "\uE002ACTION\uE002";

console.log('=== 1. 通道前缀与宿主源码一致 ===');
const HOST = path.join(__dirname, '..', '..', 'meng', 'app', 'src', 'main', 'java',
  'org', 'fcitx', 'fcitx5', 'android', 'input', 'picker', 'PluginPanelWindow.kt');
let hostSrc = '';
try { hostSrc = fs.readFileSync(HOST, 'utf8'); } catch (e) { /* 无宿主源码则跳过 */ }
if (hostSrc) {
  // 宿主源码里写的是 Kotlin 转义序列字面量（"\uE00CRAW\uE00C"），
  // 不是已解码字符——所以要比对源码文本，把插件侧常量按同样写法编回去。
  const lit = (s) => s.split('').map((c) => {
    const code = c.charCodeAt(0);
    return code > 0x7E ? '\\u' + code.toString(16).toUpperCase().padStart(4, '0') : c;
  }).join('');
  ok('RAW_PREFIX 一致', hostSrc.indexOf('RAW_PREFIX = "' + lit(RAW) + '"') >= 0, lit(RAW));
  ok('KEY_PREFIX 一致', hostSrc.indexOf('KEY_PREFIX = "' + lit(K) + '"') >= 0, lit(K));
  ok('ACTION_PREFIX 一致', hostSrc.indexOf('ACTION_PREFIX = "' + lit(ACT) + '"') >= 0, lit(ACT));
} else {
  console.log('  (跳过：未找到宿主源码)');
}

// 收集 UI 树里全部格子
function allCells(node, out) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => allCells(n, out)); return out; }
  if (Array.isArray(node.cells)) node.cells.forEach((c) => out.push(c));
  if (Array.isArray(node.tabs)) node.tabs.forEach((t) => allCells(t.body, out));
  return out;
}

// renderPanel 直接返回 UI 树对象（宿主侧才做 JSON 序列化）
function render(action, results) {
  return E.renderPanel('', {
    settings: {}, actions: [], action: action, results: results || [],
  });
}

console.log('=== 2. 分组首屏：跳转按钮只走 ACTION ===');
const grp = render({ page: 'data', cat: '__cat_', q: '__cat_', title: '车牌', src: 'dict_car.txt', mode: 'word' },
  [{ word: '__cat_京', def: '京' }, { word: '__cat_粤', def: '粤' }]);
const grpCells = allCells(grp, []);
const navs = grpCells.filter((c) => c.commit && c.commit.indexOf(ACT) === 0);
ok('分组按钮走 ACTION', navs.length >= 2, navs.length);
ok('分组按钮不走上屏通道',
  grpCells.filter((c) => c.commit && (c.commit.indexOf(K) === 0 || c.commit.indexOf(RAW) === 0)).length === 0);
// 分组按钮的查询词必须是组字本身，不能是展示标签。
// 只挑「真正的分组格」：返回键也走 ACTION，但它的参数里没有 q，
// 把返回键算进来会把断言带偏（它本来就不该有 q）。
const groupNavs = navs.filter((c) => {
  const o = (() => { try { return JSON.parse(c.commit.slice(ACT.length)); } catch (e) { return null; } })();
  return o && o.cat === '__cat_';
});
const qs = groupNavs.map((c) => JSON.parse(c.commit.slice(ACT.length)).q);
ok('取到分组按钮', groupNavs.length >= 2, groupNavs.length);
ok('分组查询词是单字组字（不是「京-北京」这种标签）',
  qs.length > 0 && qs.every((q) => typeof q === 'string' && q.length === 1), qs);

console.log('=== 3. 车牌条目（mode=word）：必须走 RAW ===');
const car = render(
  { page: 'data', cat: '__cat_', q: '粤', title: '车牌', src: 'dict_car.txt', mode: 'word' },
  [{ word: '粤A', def: '广东广州' }, { word: '粤B', def: '广东深圳' }]);
const carCells = allCells(car, []).filter((c) => c.text && c.text.indexOf('粤') === 0);
ok('取到条目格', carCells.length === 2, carCells.length);
ok('走 RAW 而不是 K',
  carCells.length > 0 && carCells.every((c) => c.commit.indexOf(RAW) === 0),
  carCells.map((c) => c.commit.slice(0, 4)));
ok('上屏带释义（词 + 全角空格 + 释义）',
  carCells.length > 0 && carCells.every((c) => c.commit.indexOf('\u3000') > 0),
  carCells.map((c) => c.commit));

console.log('=== 4. 化学元素（mode=code）：仍走 K，且不带释义 ===');
const chem = render(
  { page: 'data', cat: '', q: '', title: '化学', src: 'dict_chem.txt', mode: 'code', all: true },
  [{ word: '氢', def: '/hxh' }, { word: '氦', def: '/hhh' }]);
const chemCells = allCells(chem, []).filter((c) => c.text && (c.text.indexOf('氢') === 0 || c.text.indexOf('氦') === 0));
ok('取到化学格', chemCells.length === 2, chemCells.length);
ok('触发码走 K',
  chemCells.length > 0 && chemCells.every((c) => c.commit.indexOf(K) === 0),
  chemCells.map((c) => c.commit.slice(0, 4)));
ok('触发码不带释义（拼上释义引擎一个候选都出不来）',
  chemCells.length > 0 && chemCells.every((c) => c.commit.indexOf('\u3000') < 0),
  chemCells.map((c) => c.commit));

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 （manifest v' + VER + '） ===');
process.exit(fail ? 1 : 0);