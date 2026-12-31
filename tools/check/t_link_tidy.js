#!/usr/bin/env node
/* api-console 上屏链接净化自测（t_link_tidy.js）
 *
 * 【为什么需要这个脚本】热榜 / RSS / 脚本商店的上屏文本是插件自己拼出来的
 * （标题 + 链接），宿主不会替它猜哪个参数是追踪参数。这段逻辑一旦回退，
 * 用户发出去或复制走的每条微博链接又会变成一屏 %XX 加三个来源参数——
 * 而这一点在面板上看不出来：面板显示的是标题，不是那条链接。
 *
 * 断言四组：
 *   ① 微博热榜链接：%XX 一个不剩、中文可读、t/band_rank/Refer 剥净
 *   ② 通用追踪参数（utm_*、fbclid）在别的站也生效
 *   ③ 干净的链接一个字符都不变（含 # 锚点）
 *   ④ 非链接文本 / 「标题+链接」组合不被误伤
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "../..");
const src = fs.readFileSync(path.join(root, "src/api-console/plugin/plugin.js"), "utf8");

const sandbox = { console, JSON, Math, Date, URL };
vm.createContext(sandbox);
// 宿主注入的公共库（api-console 里也有 meng.invoke = ...），缺它 ReferenceError
vm.runInContext(require("./librt").libSource(), sandbox, { filename: "lib" });
vm.runInContext(src, sandbox);
const tidyUrl = sandbox.tidyUrl;

if (typeof tidyUrl !== "function") {
  console.error("✗ 没找到 tidyUrl：上屏净化函数不见了");
  process.exit(1);
}

let fail = 0;
function eq(name, got, want) {
  if (got === want) {
    console.log("  ✓ " + name);
  } else {
    fail++;
    console.log("  ✗ " + name);
    console.log("      want: " + JSON.stringify(want));
    console.log("      got : " + JSON.stringify(got));
  }
}

// ── ① 微博热榜：真实接口返回的形状 ──────────────────────────────
console.log("[1] 微博热榜");
const weiboIn =
  "https://s.weibo.com/weibo?q=%23%E7%94%98%E8%82%83%E4%BC%9A%E5%AE%81%E5%9C%B0%E9%9C%87%E6%95%91%E6%8F%B4%E4%B8%80%E7%BA%BF%23&t=31&band_rank=27&Refer=top";
const weiboOut = tidyUrl(weiboIn);
eq("中文转成可读", weiboOut, "https://s.weibo.com/weibo?q=#甘肃会宁地震救援一线#");
if (/%[0-9A-Fa-f]{2}/.test(weiboOut)) {
  fail++;
  console.log("  ✗ 输出里还剩 %XX：" + weiboOut);
} else {
  console.log("  ✓ 输出里没有任何 %XX");
}
if (/[?&](t|band_rank|Refer)=/.test(weiboOut)) {
  fail++;
  console.log("  ✗ 来源参数没剥净：" + weiboOut);
} else {
  console.log("  ✓ t / band_rank / Refer 已剥净");
}

// ── ② 通用追踪参数 ────────────────────────────────────────────
console.log("[2] 通用追踪参数");
eq(
  "utm_* 与 fbclid 全剥，keepFrag 不受影响",
  tidyUrl("https://www.zhihu.com/question/12345678?utm_source=wechat&utm_medium=social&fbclid=abc"),
  "https://www.zhihu.com/question/12345678"
);
eq(
  "只剩追踪参数时连问号一起去掉",
  tidyUrl("https://example.com/a?spm_id_from=333.1007"),
  "https://example.com/a"
);

// ── ③ 不该改动的链接 ──────────────────────────────────────────
console.log("[3] 干净链接一个字都不改");
eq(
  "普通带参链接",
  tidyUrl("https://example.com/a?x=1&y=2"),
  "https://example.com/a?x=1&y=2"
);
eq(
  "带锚点的链接",
  tidyUrl("https://example.com/p?a=1#sec"),
  "https://example.com/p?a=1#sec"
);
eq(
  "路径里的中文会转码，query 里的 %26 也解成字面 &",
  tidyUrl("https://example.com/%E4%B8%AD%E6%96%87/path?q=%26admin%3D1"),
  "https://example.com/中文/path?q=&admin=1"
);

// ── ④ 不该被当成链接的文本 ────────────────────────────────────
console.log("[4] 非链接文本原样放行");
eq("纯文本", tidyUrl("just plain text"), "just plain text");
eq("空串", tidyUrl(""), "");
eq(
  "标题 + 链接的组合不在本函数处理范围（调用方单独拼）",
  tidyUrl("标题 https://s.weibo.com/weibo?q=%23A%23&band_rank=5"),
  "标题 https://s.weibo.com/weibo?q=%23A%23&band_rank=5"
);

console.log(fail ? "\n有 " + fail + " 条断言失败" : "\n全部通过");
process.exit(fail ? 1 : 0);
