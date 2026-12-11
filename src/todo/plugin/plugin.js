// 待办提醒插件：到期提醒 + 每日任务。
// 纯本地插件（net.enabled=false）：一切数据走 ctx.store / STORE 通道，无网络请求。
//
// 数据模型（store.json 单数组）：
//   { type:"reminder", id, title, at:毫秒时间戳, notified:false }        到期提醒
//   { type:"daily",    id, title, auto:true, pkg:"com.x", doneDate:"2026-12-11" } 每日任务
//
// 交互模型：首轮只出菜单（无 action 不改数据）；所有变更都经面板点选触发，
// 变更统一走 STORE_SET 指令全量写回（宿主 store.json 一个 JSON 数组）。

var STORE_SET = "\uE008STORE\uE008";   // 复用 STORE 前缀；op:"setAll" 由宿主 v1.6 支持
var ACTION = "\uE002ACTION\uE002";
var COMMIT = "\uE000REPLACE\uE000";
var FORM = "\uE011TODOFORM\uE011";     // v1.6 表单通道：宿主拉起 TodoFormActivity，参数 {kind}

function trim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }
function today() {
  var d = new Date();
  return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
}
function uid(p) { return p + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }
function fmtDur(ms) {
  if (ms < 0) return "已到期";
  var m = Math.floor(ms / 60000);
  if (m < 1) return "不到 1 分钟";
  if (m < 60) return m + " 分钟";
  var h = Math.floor(m / 60), mm = m % 60;
  if (h < 48) return h + " 小时" + (mm ? " " + mm + " 分" : "");
  return Math.floor(h / 24) + " 天" + (h % 24 ? " " + (h % 24) + " 小时" : "");
}
function fmtAt(ts) {
  var d = new Date(ts);
  return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
}
/** 把 store 数组转数组对象（ctx.store 可能是 JSONArray 序列化成的对象数组） */
function items(ctx) {
  var s = ctx.store;
  if (Array.isArray(s)) return s;
  if (s && typeof s.length === "number") { // 类数组
    var a = []; for (var i = 0; i < s.length; i++) a.push(s[i]); return a;
  }
  return [];
}
/** 全量写回（宿主 op=setAll） */
function save(list) {
  return STORE_SET + JSON.stringify({ op: "setAll", items: list });
}
function nextId(list) {
  var n = 1;
  for (var i = 0; i < list.length; i++) {
    var m = /^([rd])(\d+)$/.exec(String(list[i].id || ""));
    if (m && parseInt(m[2], 10) >= n) n = parseInt(m[2], 10) + 1;
  }
  return "";
}
function backCell() { return { text: "‹ 返回", commit: ACTION + JSON.stringify({ cmd: "menu" }) }; }

/* ========= 快速生成：时间解析（提醒） ========= */
// 「开会 3小时」「21:30」「明天9点」「30分钟」「N天」 → { at } 或 null
function parseWhen(text) {
  var now = Date.now();
  var m;
  if ((m = /(\d+)\s*分\s*钟?/.exec(text))) return now + parseInt(m[1], 10) * 60000;
  if ((m = /(\d+)\s*(?:个)?\s*(?:小时|时|h)/i.exec(text))) return now + parseInt(m[1], 10) * 3600000;
  if ((m = /(\d+)\s*天/.exec(text))) return now + parseInt(m[1], 10) * 86400000;
  if ((m = /(\d{1,2}):(\d{2})/.exec(text))) {
    var t = new Date(); t.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
    if (t.getTime() <= now) t.setDate(t.getDate() + 1); // 已过 → 明天
    return t.getTime();
  }
  if ((m = /(明天|明早)\s*(\d{1,2})\s*[点时]/.exec(text))) {
    var t2 = new Date(); t2.setDate(t2.getDate() + 1);
    t2.setHours(parseInt(m[2], 10), 0, 0, 0);
    return t2.getTime();
  }
  if ((m = /(\d{1,2})\s*[点时]/.exec(text))) {
    var t3 = new Date(); t3.setHours(parseInt(m[1], 10), 0, 0, 0);
    if (t3.getTime() <= now) t3.setDate(t3.getDate() + 1);
    return t3.getTime();
  }
  return null;
}
/** 剥掉时间片段剩下的就是标题 */
function stripWhen(text) {
  return trim(text
    .replace(/(\d+)\s*分\s*钟?/g, "")
    .replace(/(\d+)\s*(?:个)?\s*(?:小时|时|h)/ig, "")
    .replace(/(\d+)\s*天/g, "")
    .replace(/(\d{1,2}):(\d{2})/g, "")
    .replace(/(明天|明早)\s*(\d{1,2})\s*[点时]/g, "")
    .replace(/(\d{1,2})\s*[点时]/g, "")
    .replace(/\s+/g, " "));
}

/* ========= 主分发 ========= */
function renderPanel(query, ctx) {
  var q = trim(query);
  var act = ctx.action || {};
  var cmd = act.cmd || "";
  try {
    if (cmd === "tick") return tickPanel(ctx, act);
    if (cmd === "remind") return remindPanel(q, ctx, act);
    if (cmd === "daily") return dailyPanel(q, ctx, act);
    if (cmd === "import") return importPanel(q, ctx);
    return menuPanel(q ? { query: q, pkg: ctx.pkg, store: ctx.store, settings: ctx.settings } : ctx, act);
  } catch (e) {
    return { type: "label", text: "待办面板异常: " + e.message };
  }
}

/* ========= 菜单 + 首屏自动完成 ========= */
function menuPanel(ctx, act) {
  var list = items(ctx);
  var pkg = trim(ctx.pkg);
  var now = Date.now();
  var q = trim(ctx.query);
  // ① 自动打卡：auto 且绑定包名 == 当前应用 且当天未完成（静默置完成，不占一格）
  var changed = false;
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (it.type === "daily" && it.auto && it.pkg && pkg && it.pkg === pkg && it.doneDate !== today()) {
      it.doneDate = today(); it.autoDone = true; changed = true;
    }
  }
  if (changed) {
    // 有自动完成：写回后本条不渲染，等 STORE 通道重渲染自然看到 ✅
    return { type: "label", text: "⚡ 检测到在绑定的应用中，已自动完成对应任务", commit: save(list) };
  }
  var rem = list.filter(function (x) { return x.type === "reminder" && !x.done; })
    .sort(function (a, b) { return a.at - b.at; });
  var due = rem.filter(function (x) { return x.at - now <= 0; });
  var soon = rem.filter(function (x) { return x.at - now > 0 && x.at - now <= 3600000; });
  var dailies = list.filter(function (x) { return x.type === "daily"; });
  var doneToday = dailies.filter(function (x) { return x.doneDate === today(); });

  var cells = [];

  // ── ① 快速添加：输入框有内容 = 现在就能存，别让用户找入口 ──
  if (q) {
    var when = parseWhen(q);
    var title = stripWhen(q) || q;
    if (when) {
      cells.push({ text: "＋ 存为提醒「" + title + "」\n" + fmtAt(when) + "（剩 " + fmtDur(when - now) + "）", commit: saveReminder(list, title, when) });
    } else {
      cells.push({ text: "＋ 存为每日任务「" + q + "」" + (pkg ? "\n⚡ 在当前应用自动打卡" : ""), commit: saveDaily(list, q, pkg) });
      cells.push({ text: "（想存提醒？内容里带时间，如「" + q + " 30分钟」或「" + q + " 21:30」）", commit: "" });
    }
    cells.push({ text: "──────", commit: "" });
  } else if (list.length === 0) {
    // 空列表 + 空输入：三行上手说明，用户第一眼就知道「怎么开始」
    cells.push({ text: "开始很简单：\n1. 在输入框打字，如「开会 30分钟」「背单词」\n2. 再打开这个面板，点最上面那行就存好了", commit: "" });
    cells.push({ text: "提醒和每日任务的差别：\n· 提醒 = 到点响一次（带时间，如「开会 21:30」）\n· 每日任务 = 每天都要打卡（不带时间，如「背单词」）", commit: "" });
    cells.push({ text: "──────", commit: "" });
  }

  // ── ② 今日概览：一屏看清全局 ──
  var overview = "";
  if (!rem.length && !dailies.length) {
    overview = "还没有任何待办";
  } else {
    if (rem.length) {
      overview = "提醒 " + rem.length + " 条" + (due.length ? "，⚠ " + due.length + " 条已到期" : (soon.length ? "，最近 " + fmtDur(soon[0].at - now) + " 后有一条" : ""));
    }
    if (dailies.length) {
      overview += (overview ? "；" : "") + "今日任务 " + doneToday.length + "/" + dailies.length;
    }
  }
  cells.push({ text: "📋 " + overview, commit: "" });

  // ── ③ 提醒直出（最近 3 条）：点条目直接展开操作，省一层跳转 ──
  if (rem.length) {
    cells.push({ text: "⏰ 提醒（点条目操作）", commit: "" });
    rem.slice(0, 3).forEach(function (r) {
      var left = r.at - now;
      cells.push({
        text: (left <= 0 ? "🔔 " : "⏳ ") + r.title + "\n" + fmtAt(r.at) + "（剩 " + fmtDur(left) + "）",
        commit: ACTION + JSON.stringify({ cmd: "remind", op: "ops", id: r.id })
      });
    });
    if (rem.length > 3) {
      cells.push({ text: "…还有 " + (rem.length - 3) + " 条 ‹ 全部提醒", commit: ACTION + JSON.stringify({ cmd: "remind" }) });
    }
  }

  // ── ④ 今天的每日任务直出：点 = 打卡/取消，最常用路径一步直达 ──
  if (dailies.length) {
    cells.push({ text: "✅ 今日任务（点一下打卡）", commit: "" });
    dailies.forEach(function (d) {
      var done = d.doneDate === today();
      cells.push({
        text: (done ? "✅ " : "⬜ ") + d.title,
        commit: done || d.auto ? ACTION + JSON.stringify({ cmd: "daily", op: "ops", id: d.id }) : toggleDaily(list, d.id)
      });
    });
  }

  cells.push({ text: "──────", commit: "" });
  // ── ⑤ 次要入口收底 ──
  cells.push({ text: "⚙ 管理全部（改时间/删改/绑定应用）", commit: ACTION + JSON.stringify({ cmd: "remind" }) });
  cells.push({ text: "⤓ JSON 导入（高级）", commit: ACTION + JSON.stringify({ cmd: "import" }) });

  return { type: "tabs", tabs: [{ label: "待办", body: { type: "grid", cols: 1, cells: cells } }] };
}
/* ========= 功能一：到期提醒 ========= */
function remindPanel(q, ctx, act, stash) {
  var list = items(ctx);
  var now = Date.now();
  var rems = list.filter(function (x) { return x.type === "reminder"; })
    .sort(function (a, b) { return a.at - b.at; });
  var cells = [];
  // 快速生成区：输入框有内容 → 解析；没有 → 引导
  if (q) {
    var when = parseWhen(q);
    var title = stripWhen(q) || q;
    if (when) {
      cells.push({ text: "📝「" + title + "」 " + fmtAt(when) + "（剩 " + fmtDur(when - now) + "）→ 点此保存", commit: saveReminder(list, title, when) });
    } else {
      cells.push({ text: "输入框缺时间，如「开会 3小时 / 21:30 / 明天9点」。或点下面快捷时长：", commit: "" });
      [30, 60, 180].forEach(function (min) {
        cells.push({ text: "+" + (min >= 60 ? (min / 60) + "小时" : min + "分"), commit: saveReminder(list, q, now + min * 60000) });
      });
      cells.push({ text: "明天 9 点", commit: (function () { var t = new Date(); t.setDate(t.getDate() + 1); t.setHours(9, 0, 0, 0); return saveReminder(list, q, t.getTime()); })() });
    }
  } else {
    cells.push({ text: "在输入框输入如「开会 3小时」，再打开本面板即可快速生成；或点「＋ 精确表单」。", commit: "" });
  }
  // 精确表单入口（宿主 TodoFormActivity，kind=reminder）
  cells.push({ text: "＋ 精确表单（选日期时间）", commit: FORM + JSON.stringify({ kind: "reminder" }) });
  // 列表：倒计时 + 操作
  if (!rems.length) cells.push({ text: "（还没有提醒）", commit: "" });
  rems.forEach(function (r) {
    var left = r.at - now;
    cells.push({
      text: (left <= 0 ? "🔔 " : "⏳ ") + r.title + " · " + fmtAt(r.at) + "（剩 " + fmtDur(left) + "）",
      commit: ACTION + JSON.stringify({ cmd: "remind", op: "ops", id: r.id })
    });
  });
  if (act.op === "ops" && act.id) {
    var r = list.filter(function (x) { return x.id === act.id; })[0];
    if (r) {
      cells.push({ text: "「" + r.title + "」操作：", commit: "" });
      cells.push({ text: "✓ 标记完成（不再提醒）", commit: doneReminder(list, r.id) });
      cells.push({ text: "＋1 小时", commit: pushReminder(list, r.id, 3600000) });
      cells.push({ text: "✕ 删除", commit: delItem(list, r.id) });
    }
  }
  if (act.form) cells.push({ text: "ℹ️ 表单窗口已在新页打开；填完提交后回到这里刷新。", commit: "" });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "到期提醒", body: { type: "grid", cols: 1, cells: cells } }] };
}
function saveReminder(list, title, at) {
  return save(list.concat([{ type: "reminder", id: "r" + nextIdOf(list, "r"), title: title, at: at, notified: false }]));
}
function doneReminder(list, id) {
  return save(list.map(function (x) { return x.id === id ? Object.assign({}, x, { done: true }) : x; }));
}
function pushReminder(list, id, ms) {
  return save(list.map(function (x) { return x.id === id ? Object.assign({}, x, { at: x.at + ms, notified: false }) : x; }));
}
function delItem(list, id) {
  return save(list.filter(function (x) { return x.id !== id; }));
}
function nextIdOf(list, p) {
  var n = 1;
  list.forEach(function (x) {
    var m = new RegExp("^" + p + "(\\d+)$").exec(String(x.id || ""));
    if (m && parseInt(m[1], 10) >= n) n = parseInt(m[1], 10) + 1;
  });
  return n;
}

/* ========= 功能二：每日任务 ========= */
function dailyPanel(q, ctx, act) {
  var list = items(ctx);
  var pkg = trim(ctx.pkg);
  var t = today();
  var cells = [];
  if (q) {
    // 快速生成：整串是标题，包名自动绑定当前应用
    cells.push({ text: "📝「" + q + "」" + (pkg ? "（自动绑定当前应用 " + pkg + "）" : "（拿不到当前应用，将设为手动打卡）") + " → 点此保存", commit: saveDaily(list, q, pkg) });
  } else {
    cells.push({ text: "在输入框输入任务名再打开本面板，一键创建（自动绑定当前应用）；或点「＋ 精确表单」。", commit: "" });
  }
  cells.push({ text: "＋ 精确表单（类型/绑定/备注）", commit: FORM + JSON.stringify({ kind: "daily" }) });
  var dailies = list.filter(function (x) { return x.type === "daily"; });
  if (!dailies.length) cells.push({ text: "（还没有任务）", commit: "" });
  dailies.forEach(function (d) {
    var done = d.doneDate === t;
    var tag = d.auto ? "⚡自动:" + (d.pkg || "?") : "🖐手动";
    cells.push({ text: (done ? "✅ " : "⬜ ") + d.title + "  [" + tag + "]", commit: ACTION + JSON.stringify({ cmd: "daily", op: "ops", id: d.id }) });
  });
  if (act.op === "ops" && act.id) {
    var d0 = list.filter(function (x) { return x.id === act.id; })[0];
    if (d0) {
      var done0 = d0.doneDate === t;
      cells.push({ text: "「" + d0.title + "」操作：", commit: "" });
      cells.push({ text: done0 ? "↩ 取消今日打卡" : "✅ 打卡", commit: toggleDaily(list, d0.id) });
      if (d0.auto) {
        cells.push({ text: "📱 改绑当前应用（" + (pkg || "拿不到") + "）", commit: rebindDaily(list, d0.id, pkg) });
        cells.push({ text: "🖐 转手动打卡（清除绑定）", commit: unbindDaily(list, d0.id) });
      } else {
        cells.push({ text: "⚡ 绑定当前应用（" + (pkg || "拿不到") + "）", commit: bindDaily(list, d0.id, pkg) });
      }
      cells.push({ text: "✕ 删除", commit: delItem(list, d0.id) });
    }
  }
  if (act.form) cells.push({ text: "ℹ️ 表单窗口已在新页打开；填完提交后回到这里刷新。", commit: "" });
  cells.push(backCell());
  return { type: "tabs", tabs: [{ label: "每日任务", body: { type: "grid", cols: 1, cells: cells } }] };
}
function saveDaily(list, title, pkg) {
  return save(list.concat([{ type: "daily", id: "d" + nextIdOf(list, "d"), title: title, auto: !!pkg, pkg: pkg || "", doneDate: "" }]));
}
function toggleDaily(list, id) {
  var t = today();
  return save(list.map(function (x) {
    return x.id === id ? Object.assign({}, x, { doneDate: x.doneDate === t ? "" : t, autoDone: false }) : x;
  }));
}
function bindDaily(list, id, pkg) {
  if (!pkg) return save(list); // 拿不到包名不动
  return save(list.map(function (x) { return x.id === id ? Object.assign({}, x, { auto: true, pkg: pkg }) : x; }));
}
function rebindDaily(list, id, pkg) {
  return bindDaily(list, id, pkg);
}
function unbindDaily(list, id) {
  return save(list.map(function (x) { return x.id === id ? Object.assign({}, x, { auto: false, pkg: "" }) : x; }));
}

/* ========= tick：打开输入法时的到期检查（宿主 onStartInputView 调） ========= */
function tickPanel(ctx, act) {
  var list = items(ctx);
  var now = Date.now();
  var before = (parseInt(trim(ctx.settings && ctx.settings.remindBeforeMin), 10) || 5) * 60000;
  var hits = [];
  var changed = false;
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (it.type !== "reminder" || it.done || it.notified) continue;
    if (it.at - now <= before) { hits.push(it); list[i] = Object.assign({}, it, { notified: true }); changed = true; }
  }
  if (!hits.length) return null; // 完全静默：宿主不弹任何东西
  var lines = hits.map(function (h) {
    return (h.at - now <= 0 ? "🔔 已到期：" : "⏰ 还剩 " + fmtDur(h.at - now) + "：") + h.title;
  });
  return {
    type: "label",
    text: lines.join("\n"),
    style: trim(ctx.settings && ctx.settings.notifyStyle) === "dialog" ? "dialog" : "toast",
    commit: changed ? save(list) : ""
  };
}

/* ========= JSON 导入（精确批量；表单提交也走这里） ========= */
// act.import=1：把输入框整串 JSON 当 items 合并进 store（字段校验，坏的丢弃）
// ctx.formItem：宿主表单 Activity 提交回传的单条 JSON
function importPanel(q, ctx) {
  var list = items(ctx);
  var add = [];
  var src = trim(ctx.formItem) ? [safeJson(ctx.formItem)] : [safeJson(q)];
  src.forEach(function (o) {
    if (!o) return;
    if (o.type === "reminder" && o.title && o.at > 0) add.push({ type: "reminder", id: "r" + nextIdOf(list, "r"), title: String(o.title), at: o.at, notified: false });
    else if (o.type === "daily" && o.title) add.push({ type: "daily", id: "d" + nextIdOf(list, "d"), title: String(o.title), auto: !!o.auto, pkg: String(o.pkg || ""), doneDate: "" });
  });
  if (!add.length) {
    return { type: "label", text: "没有可导入的条目。JSON 形如：\n{\"type\":\"reminder\",\"title\":\"开会\",\"at\":1735000000000}\n{\"type\":\"daily\",\"title\":\"背单词\",\"auto\":true,\"pkg\":\"com.x\"}" };
  }
  return { type: "label", text: "已导入 " + add.length + " 条", commit: save(list.concat(add)) };
}
function safeJson(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}