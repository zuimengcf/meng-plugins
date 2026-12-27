// 模拟宿主装载流程，验证 17 个插件都能通过 meng.invoke 正常调用。
//
// 宿主实际做的事（ScriptPlugin.buildSource）：
//   1. 注入公共库 PluginRuntimeLib.SOURCE（建立 meng 对象 + __meng_dispatch__ + __meng_probe__）
//   2. 拼上插件源码
//   3. 面板型插件再拼一段 wrapper（把 meng.invoke 的返回值 JSON.stringify）
//
// 这里逐个重现，并真的调用一次 panel/transform/keySounds，确认：
//   - __meng_probe__ 返回 '1'（宿主装载期校验的正是这个）
//   - 返回结果是字符串（引擎硬要求）
//   - 面板型返回的字符串是合法 JSON UI 树
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
// 公共库由宿主 PluginRuntimeLib 注入，这里从源码里抽（见 librt.js）——
// 不再依赖手工落盘的 /tmp 文件，换机器、清 /tmp 都能直接跑。
const { libSource } = require('./librt');
const LIB = libSource();

// 与 ScriptPlugin.buildSource 里那段 wrapper 逐字对应
const WRAP = "\nif (typeof __meng_panel_wrap__ === 'undefined') {\n" +
  "  __meng_panel_wrap__ = 1;\n" +
  "  if (meng && typeof meng.invoke === 'function') {\n" +
  "    var __meng_orig_invoke__ = meng.invoke;\n" +
  "    meng.invoke = function(payload) {\n" +
  "      var r = __meng_orig_invoke__(payload);\n" +
  "      if (payload && (payload.action === 'panel' || payload.action === 'probe') &&\n" +
  "          r !== null && typeof r === 'object') return JSON.stringify(r);\n" +
  "      return r;\n" +
  "    };\n" +
  "  }\n" +
  "}";

let pass = 0;
const failures = [];
function ok(name) { pass += 1; }
function bad(name, why) { failures.push(name + ' :: ' + why); }

const srcRoot = path.join(ROOT, 'src');
const dirs = fs.readdirSync(srcRoot).sort();
// test/ 下的自检套件不进 zip，但指令声明同样要被审计
const testMf = path.join(ROOT, 'test', 'plugin-selftest', 'plugin', 'manifest.json');
if (fs.existsSync(testMf)) dirs.push('../'+path.join('test','plugin-selftest'));
let total = 0;

for (const name of dirs) {
  const dir = path.join(srcRoot, name, 'plugin');
  const mf = path.join(dir, 'manifest.json');
  if (!fs.existsSync(mf)) continue;
  total += 1;
  const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const id = man.id;
  const js = fs.readFileSync(path.join(dir, 'plugin.js'), 'utf8');

  // 数据头（宿主会把 rules.json / pinyin.json / data.json 注入成全局变量）
  let head = '';
  for (const [file, gv] of [['rules.json', '__RULES__'], ['pinyin.json', '__PINYIN__'], ['data.json', '__DATA__']]) {
    const p = path.join(dir, file);
    if (fs.existsSync(p)) head += 'var ' + gv + '=' + fs.readFileSync(p, 'utf8') + ';\n';
  }

  const ctx = vm.createContext({});
  try {
    vm.runInContext(LIB, ctx, { filename: id + '/lib' });
    vm.runInContext(head + js, ctx, { filename: id + '/plugin.js' });
    if (man.action === 'panel') vm.runInContext(WRAP, ctx, { filename: id + '/wrap' });
  } catch (e) {
    bad(id, '加载失败: ' + e.message);
    continue;
  }

  // ① 装载期校验：宿主 engine() 里就是这么判的
  let probe;
  try {
    probe = String(vm.runInContext('__meng_probe__()', ctx));
  } catch (e) {
    bad(id, 'probe 抛错: ' + e.message);
    continue;
  }
  if (probe !== '1') { bad(id, '__meng_probe__ 返回 ' + probe + '，应为 1'); continue; }
  ok(id + ' probe');

  // ② 真调一次，模拟宿主 callEntry
  const action = man.action === 'panel' ? 'panel' : (man.action === 'keysound' ? 'keySounds' : 'transform');
  const firstArg = action === 'transform' ? '测试文本 hello' : '';
  const ctxObj = { __action__: action, settings: {}, env: { pkg: 'com.test' } };
  let out;
  try {
    out = vm.runInContext(
      '__meng_dispatch__(' + JSON.stringify(firstArg) + ', ' + JSON.stringify(JSON.stringify(ctxObj)) + ')',
      ctx);
  } catch (e) {
    bad(id, 'dispatch 抛错: ' + e.message);
    continue;
  }
  if (typeof out !== 'string') { bad(id, '返回不是字符串，而是 ' + typeof out); continue; }
  ok(id + ' 返回字符串');

  // ③ 面板型：返回的必须是合法 JSON
  if (man.action === 'panel') {
    try {
      const tree = JSON.parse(out);
      if (!tree || typeof tree !== 'object') throw new Error('不是对象');
      ok(id + ' JSON 合法');
    } catch (e) {
      bad(id, '返回不是合法 JSON: ' + e.message + ' / ' + out.slice(0, 120));
    }
  }
}

console.log('');
for (const f of failures) console.log('  FAIL ' + f);
console.log('\n' + total + ' 个插件 / ' + pass + ' 项断言通过 / ' + failures.length + ' 项失败');
process.exit(failures.length ? 1 : 0);
