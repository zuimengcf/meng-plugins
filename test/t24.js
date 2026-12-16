// link-tools 规则匹配测试：站点级规则必须走正则，不能退化成精确比对。
//
// 【为什么这条必须守住】rules.json 的 domainRules 来自 ClearURLs，里面大量是
// **模式**而不是字面量：`p[fd]_rd_[a-z]*`、`srs?`、`[a-z]*ref[a-z]*`。
// 旧实现在 cleanUrl 里把它们塞进 `bl[名字]=true` 的精确表，于是
// `key === "p[fd]_rd_[a-z]*"` 永远不成立——138 个站点的规则一条都没生效。
//
// 这个 bug 的可怕之处在于：规则文件看着是全的，加载也全加载了，
// 但实际一个参数也没剥掉，而且没有任何报错。只能靠测试盯。
const fs = require('fs');
const path = require('path');
const P = path.join(__dirname, '..', 'src', 'js-link', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const RULES_P = P.replace(/plugin\.js$/, 'rules.json');
const rules = JSON.parse(fs.readFileSync(RULES_P, 'utf8'));
const MF = P.replace(/plugin\.js$/, 'manifest.json');
const VER = JSON.parse(fs.readFileSync(MF, 'utf8')).version;
const E = new Function(src + '\n;return {cleanTransform,cleanUrl};').call({});

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

const OFF = { preserveFragment: 'true', mirrorMode: 'off' };
const clean = (u) => E.cleanTransform(u, OFF, rules, {});

console.log('=== 1. 站点级规则里的正则模式必须生效 ===');
// 这几条都依赖 [] * ? 这类正则元字符，精确比对必然失败
const regexCases = [
  ['amazon 的 p[fd]_rd_*', 'https://www.amazon.com/dp/X?pd_rd_w=v&qid=1', 'pd_rd_w'],
  ['amazon 的 pf_rd_*', 'https://www.amazon.com/dp/X?pf_rd_p=v&qid=1', 'pf_rd_p'],
  ['amazon 的 qid', 'https://www.amazon.com/dp/X?qid=1&th=2', 'qid'],
  ['taobao 的 spm', 'https://item.taobao.com/i.htm?id=1&spm=a1z10', 'spm'],
];
for (const [name, url, param] of regexCases) {
  const out = clean(url);
  ok(name + ' 被剥掉', out.indexOf(param + '=') < 0, out);
}

console.log('=== 2. 不该剥的必须留下 ===');
// id / q / t 这类是业务参数，剥了链接就打不开或丢信息
const keepCases = [
  ['taobao 的 id', 'https://item.taobao.com/i.htm?id=123&spm=a1', 'id=123'],
  ['bilibili 的 t（时间戳）', 'https://www.bilibili.com/video/BV1?t=10&vd_source=x', 't=10'],
  ['google 的 q（搜索词）', 'https://www.google.com/search?q=test&ei=x', 'q=test'],
  ['普通站全保留', 'https://example.com/p?id=1&name=x', 'name=x'],
];
for (const [name, url, expect] of keepCases) {
  const out = clean(url);
  ok(name + ' 保留', out.indexOf(expect) >= 0, out);
}

console.log('=== 3. 酷安：净化 + 镜像 ===');
const coolapkIn = 'https://www.coolapk.com/feed/72798478?s=MmNiYWU3ODkx';
ok('s= 被剥掉', clean(coolapkIn).indexOf('s=') < 0, clean(coolapkIn));
const coolapkMirror = E.cleanTransform(coolapkIn, { mirrorMode: 'replace', preserveFragment: 'true' }, rules, {});
ok('镜像为目标域名', coolapkMirror.indexOf('coolapk1s.com') >= 0, coolapkMirror);
ok('镜像后无追踪参数', coolapkMirror.indexOf('s=') < 0, coolapkMirror);
// 已是镜像站不能二次改写
const already = E.cleanTransform('https://www.coolapk1s.com/feed/1', { mirrorMode: 'replace' }, rules, {});
ok('镜像站原文不动', already === 'https://www.coolapk1s.com/feed/1', already);

console.log('=== 4. 规则数据卫生 ===');
// 所有 domainRules 的模式都必须能被 JS 编译，否则运行时会 throw（虽然已 try/catch，但那是兜底不是常态）
let badRe = [];
for (const host of Object.keys(rules.domainRules || {})) {
  for (const pat of rules.domainRules[host]) {
    try { new RegExp(pat); } catch (e) { badRe.push(host + ': ' + pat); }
  }
}
ok('domainRules 全部可编译为 JS 正则', badRe.length === 0, badRe.slice(0, 5));

let badPats = [];
for (const pat of (rules.paramPatterns || [])) {
  try { new RegExp(pat); } catch (e) { badPats.push(pat); }
}
ok('paramPatterns 全部可编译', badPats.length === 0, badPats);

// 规则规模守卫：上游生成后如果某一步解析崩了会静默变成 0 条
const domCount = Object.keys(rules.domainRules || {}).length;
ok('domainRules 站点数 >= 100（低于此数说明生成脚本解析失败）', domCount >= 100, domCount);
const mirCount = Object.keys(rules.mirrorRules || {}).length;
ok('mirrorRules 非空', mirCount > 0, mirCount);

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 （manifest v' + VER + '） ===');
process.exit(fail ? 1 : 0);