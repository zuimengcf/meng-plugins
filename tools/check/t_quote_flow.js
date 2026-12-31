#!/usr/bin/env node
/* 语录链路自测：就地页 → 选人页 → 出图页，断言三条不变量。
 *
 * 【为什么需要这个脚本】这三页之间的衔接只能靠「点一格看下一页」验，
 * 而肉眼看不出「面板写的主题」和「实际导出用的主题」是不是同一个值——
 * 早先就是面板说紫、导出给茶，靠 random 手点是发现不了的。
 * 这里把每次点击的 ACTION 真的回灌给 renderPanel，再把导出载荷拆开比。
 */
const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..", "..", "src", "telebox", "plugin");
const SRC = fs.readFileSync(path.join(DIR, "plugin.js"), "utf8");
const mod = { exports: {} };
// 宿主会先注入 PluginRuntimeLib.SOURCE（含 meng 公共库），缺它 => ReferenceError
const LIB = require("./librt").libSource();
new Function(
    "module", "exports", "require",
    LIB + "\n" + SRC + "\nmodule.exports={renderPanel,qtExportPayload,qtParse,qtPersonOf,QT_THEMES};"
)(mod, mod.exports, require);
const P = mod.exports;

const ACTION = "\uE002ACTION\uE002";
const PEOPLE = JSON.stringify({
    active: "0",
    items: [{ name: "苏东坡", badge: "东坡居士", avatar: "2", color: "#FF8E86", theme: "茶" }]
});
const CTX = { settings: { avatarSel: "1", people: PEOPLE } };
const TXT = "人生如逆旅，我亦是行人。";

function act(cell) {
    const s = cell.commit || "";
    if (s.indexOf(ACTION) < 0) return null;
    return JSON.parse(s.slice(s.indexOf(ACTION) + ACTION.length));
}
function cellsOf(panel) {
    if (panel.type === "grid") return panel.cells;
    const t = panel.tabs[0];
    return t.body.cells;
}
function tabOf(panel, label) {
    return (panel.tabs || []).find(t => t.label === label);
}

let fail = 0;
function ok(cond, msg, extra) {
    if (cond) { console.log("  ✓ " + msg); }
    else { fail++; console.log("  ✗ " + msg + (extra ? "  → " + extra : "")); }
}

// ── 1) 两个入口必须给出同一个 ACTION ────────────────────────────
console.log("[1] 两个入口是否一致");
{
    const home = P.renderPanel(TXT, CTX);
    const fromInplace = cellsOf({ type: "grid", cells: tabOf(home, "就地").body.cells })
        .find(c => (c.commit || "").indexOf("quote") >= 0 || (c.commit || "").indexOf("qtpick") >= 0);
    const fromQuote = tabOf(home, "语录").body.cells
        .find(c => /语录卡/.test(c.text || ""));
    ok(!!fromInplace && !!fromQuote, "两页都有入口格");
    ok(fromInplace.commit === fromQuote.commit,
        "两页入口的 commit 逐字相同",
        JSON.stringify([fromInplace.commit, fromQuote.commit]));
    const a = act(fromInplace);
    ok(a && a.cmd === "qtpick", "配了模板且没写名字 → 先进选人页", JSON.stringify(a));
}

// ── 2) 选人页必须保留正文 ──────────────────────────────────────
console.log("[2] 选人页");
{
    const home = P.renderPanel(TXT, CTX);
    const a1 = act(tabOf(home, "语录").body.cells
        .find(c => /语录卡/.test(c.text || "")));
    const pick = P.renderPanel("", Object.assign({}, CTX, { action: a1 }));
    const rows = cellsOf(pick).filter(c => act(c));
    ok(rows.length === 2, "有 1 个模板 + 1 个不署名", "拿到 " + rows.length + " 格");
    const su = rows.find(c => c.text.indexOf("苏东坡") >= 0);
    ok(su && act(su).arg === "苏东坡: " + TXT, "点苏东坡 → 正文原样带回",
        su && act(su).arg);
    const noname = rows.find(c => c.text.indexOf("不署名") >= 0);
    ok(noname && act(noname).arg === TXT, "点不署名 → 只有正文");
}

// ── 3) 出图页摘要 == 导出载荷 ──────────────────────────────────
console.log("[3] 摘要与导出是否同源");
{
    function check(arg, expect) {
        const q = P.qtParse(arg);
        q.person = P.qtPersonOf(CTX, q.name);
        const gen = P.renderPanel(arg, Object.assign({}, CTX, { cmd: "quote", arg }));
        const pay = P.qtExportPayload(CTX, q, "1", false);
        const nameLine = cellsOf(gen).find(c => (c.text || "").startsWith("名字：")).text;
        ok(nameLine.indexOf("主题：" + expect.theme) >= 0, arg + " → 摘要主题 " + expect.theme, nameLine);
        ok(pay.pngBg === expect.bg, arg + " → 导出底色 " + expect.bg, pay.pngBg);
        ok(pay.pngBadge === expect.badge, arg + " → 导出头衔 " + expect.badge, pay.pngBadge);
        ok(pay.pngWall === "off", arg + " → 外部透明", pay.pngWall);
        ok(!Object.prototype.hasOwnProperty.call(pay, "pngGradientAngle"),
            arg + " → 不传角度（走官方对角线）");
    }
    // 模板全接管
    check("苏东坡: " + TXT, { theme: "茶", bg: "#57493E", badge: "东坡居士" });
    // 命令行压过模板主题，头衔仍来自模板
    check("海蓝 苏东坡: " + TXT, { theme: "海蓝", bg: "#26537C", badge: "东坡居士" });
    // 命令行压过模板头衔
    check("苏东坡[子瞻]: " + TXT, { theme: "茶", bg: "#57493E", badge: "子瞻" });
}

// ── 4) 没有模板时不硬塞选人页 ──────────────────────────────────
console.log("[4] 没模板的退化行为");
{
    const empty = { settings: { avatarSel: "1", people: "" } };
    const home = P.renderPanel(TXT, empty);
    const a = act(tabOf(home, "语录").body.cells
        .find(c => /语录卡/.test(c.text || "")));
    ok(a.cmd === "quote", "没模板 → 直接进确认页，不多一道", JSON.stringify(a));
}

console.log(fail ? "\n失败 " + fail + " 项" : "\n全部通过");
process.exit(fail ? 1 : 0);
