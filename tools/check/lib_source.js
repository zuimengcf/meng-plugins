// 从宿主 Kotlin 源码里提取 PluginRuntimeLib.SOURCE，供 Node 侧审计脚本使用。
//
// 【为什么解析 Kotlin 而不是在 JS 里再抄一份】
// 公共库只有一份真相，就在 PluginRuntimeLib.kt 里。审计脚本如果自己带一份副本，
// 迟早会和宿主跑的那份不一致——于是「本地全绿、真机白屏」，这类问题最难查。
// 这里直接把源码里的字符串抽出来，注入给插件，保证本地审计跑的就是宿主注入的。
//
// 【为什么自己实现 trimIndent】Kotlin 的 trimIndent 规则固定且简单：去掉
// 首尾空行，再按「最短缩进」整体左移。这里照实现，省掉一个 Kotlin 编译依赖。
const fs = require('fs');
const path = require('path');

const KOTLIN_REL = path.join('app', 'src', 'main', 'java', 'org', 'fcitx',
  'fcitx5', 'android', 'plugin', 'PluginRuntimeLib.kt');

function trimIndent(body) {
  const lines = body.split('\n');
  if (lines.length && lines[0].trim() === '') lines.shift();
  if (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  let indent = -1;
  for (const line of lines) {
    if (!line.trim()) continue;
    const n = line.length - line.trimStart().length;
    if (indent < 0 || n < indent) indent = n;
  }
  if (indent < 0) indent = 0;
  return lines.map((l) => (l.trim() ? l.slice(indent) : '')).join('\n');
}

function readLibSource(mengRepoRoot) {
  const p = path.join(mengRepoRoot, KOTLIN_REL);
  if (!fs.existsSync(p)) {
    throw new Error('找不到 PluginRuntimeLib.kt：' + p +
      '\n（审计脚本需要靠它取公共库源码；请确认 meng 仓库与 plugin-packages 同级）');
  }
  const text = fs.readFileSync(p, 'utf8');
  const m = /val SOURCE: String = """([\s\S]*?)"""\.trimIndent\(\)/.exec(text);
  if (!m) throw new Error('PluginRuntimeLib.kt 里没找到 SOURCE 的原始字符串字面量');

  let body = m[1];
  // Kotlin 源码里 VERSION 是模板插值 "$VERSION"，审计侧取常量值即可。
  const ver = /const val VERSION = (\d+)/.exec(text);
  body = body.replace(/\$VERSION/g, ver ? ver[1] : '0');
  return trimIndent(body);
}

module.exports = { readLibSource };
