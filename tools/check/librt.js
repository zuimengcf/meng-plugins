// 把宿主的插件公共库（PluginRuntimeLib.SOURCE）取出来给审计脚本用。
//
// 【为什么要有这一步】宿主编译时会把 `$VERSION` 这类 Kotlin 字符串模板替换成真值，
// 再把 SOURCE 拼在插件源码**之前**注入。审计脚本若只 eval 插件源码，遇到
// `meng.invoke = function...` 那行就会 ReferenceError —— 不是因为插件坏了，
// 是因为缺了宿主本该先注入的那段。
//
// 【为什么缓存到 /tmp】这段源有近万字符，每次审计重写一遍没必要；但 /tmp 会被清，
// 所以这里做成「缺了就重新抽，抽完落盘」——不依赖上一次运行留下的东西。
const fs = require('fs');
const path = require('path');

const KT = path.join(
  __dirname, '..', '..', '..',
  'meng', 'app', 'src', 'main', 'java', 'org', 'fcitx', 'fcitx5', 'android', 'plugin',
  'PluginRuntimeLib.kt'
);
const CACHE = '/tmp/p3test/lib.js';

/** 从 Kotlin 源码里切出 SOURCE 的那段三引号内容，并代掉 $VERSION。 */
function extract() {
  const s = fs.readFileSync(KT, 'utf8');
  const ver = /const val VERSION = (\d+)/.exec(s);
  const head = 'val SOURCE: String = """';
  const start = s.indexOf(head);
  if (start < 0) throw new Error('PluginRuntimeLib.kt 里找不到 SOURCE');
  const from = start + head.length;
  const to = s.indexOf('""".trimIndent()', from);
  if (to < 0) throw new Error('SOURCE 缺少 """ 收尾');
  let body = s.slice(from, to);
  // 宿主 compile 时 Kotlin 会把 $VERSION 插成数字；这里照做，否则插件读 meng.version 会炸
  body = body.split('$VERSION').join(ver ? ver[1] : '1');
  return body;
}

function libSource() {
  if (fs.existsSync(CACHE)) return fs.readFileSync(CACHE, 'utf8');
  const body = extract();
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, body, 'utf8');
  return body;
}

module.exports = { libSource, extract, CACHE };
