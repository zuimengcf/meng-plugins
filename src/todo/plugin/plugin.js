// 待办提醒插件：到期提醒 + 每日打卡。
// 纯本地插件（net.enabled=false）：一切数据走 ctx.store / STORE 通道，无网络请求。
//
// 数据模型（store.json 单数组）：
//   { type:"reminder", id, title, at:毫秒时间戳, notified:false, done?:true }   到期提醒
//   { type:"daily",    id, title, auto:true, pkg:"com.x", doneDate:"2026-12-11" } 每日打卡
//
// 【v1.3 三处结构改动】
//  ① 提醒与打卡分成两个页签：两者「有效时间」的语义完全不同（提醒是一次性的、
//    打卡是每天重置的），混在一屏里既挤又要靠前缀图标区分，用户还得读一遍才知道
//    哪个能点。拆开后每个页签内部只剩一种东西，一眼就懂。
//  ② 自动打卡不再返回「纯 label」。原来它 return {type:"label", commit:STORE…}，
//    而 label 在旧渲染器里不可点 —— commit 永远发不出去，面板就停在那句
//    「⚡ 已自动完成」上，没有任何按钮可点。现在改成「写回 + 落地在打卡页」，
//    并且那句提示本身可点（v1.4 渲染器支持 label.commit）。
//  ③ 到期提醒补「错过也不丢」：notified 只在**成功提示之后**才写回，且同一批
//    多个到期项合并且不覆盖，避免第二条被第一条的写回掩盖。

var STORE_SET = "\uE008STORE\uE008";   // 复用 STORE 前缀；op:"setAll" 由宿主 v1.6 支持
var ACTION = "\uE002ACTION\uE002";
/* 写剪贴板通道（与宿主 PluginPanelWindow.CLIPBOARD_PREFIX 逐字符一致）。
 * 前缀之后的原文直接进系统剪贴板，不上屏。
 *
 * 【为什么待办要用它】清单的价值在「一次看全部」，而逐格点按是上屏、
 * 会把输入框塞满。用户真正想做的常常是「把这份清单发给自己或同事」
 * 或「存进备忘录」，那就该是一条完整文本进剪贴板。
 */
var CLIP = "\uE016CLIP\uE016";
var FORM = "\uE011TODOFORM\uE011";     // 表单通道：宿主拉起 TodoFormActivity，参数 {kind}

function trim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }
function today() {
  var d = new Date();
  return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
}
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
/** 把 store 数组转数组对象（ctx.store 可能是 JSONArray 序列化成的对象数组）
 *  【分层】store 是插件的持久数据（本插件把待办清单整个存在这里），归
 *  ctx.config.store。先读分层路径、再回退顶层旧名。 */
function items(ctx) {
  if (!ctx) return [];
  var s = (ctx.config && ctx.config.store) || ctx.store;
  if (Array.isArray(s)) return s;
  if (s && typeof s.length === "number") {
    var a = []; for (var i = 0; i < s.length; i++) a.push(s[i]); return a;
  }
  return [];
}
/** 全量写回（宿主 op=setAll） */
function save(list) {
  return STORE_SET + JSON.stringify(storePatch(list));
}
/** 写回内容：store 全量 + 顺带把「待办清单」设置项更新成同一份。
 *  【为什么带 alsoSet】面板里增删改的条目，用户在设置页也应该看得见、改得动。
 *  若只写 store.json，设置页那份清单会一直是旧的；分两次点按又做不到
 *  （一次点击只能发一条 commit）。所以让这条 commit 同时带上设置补丁，
 *  宿主在落 store 的同一步里把设置写掉，两边永远一致。 */
function storePatch(list) {
  return { op: "setAll", items: list, alsoSet: [{ key: "todoList", value: writeProfiles(list) }] };
}

/* ========= 设置页清单（profiles）与 store 的双向同步 ========= */
/**
 * 设置页那份清单是「给人看、给人改」的文本形态：
 *   {active:"0", items:[{kind,title,time,app}]}
 * store.json 是机器形态：带 id / at / notified / doneDate。
 * 两边描述同一批待办，所以必须互相镜像，否则用户在设置里加的那条永远不响。
 */

/** 设置页字符串 → 草稿条目数组。返回 null 表示「从没建过清单」（区别于建了但清空了）。 */
function readProfiles(raw) {
  var s = trim(raw);
  if (!s) return null;
  var o = null;
  try { o = JSON.parse(s); } catch (e) { return null; }
  if (!o) return null;
  // 兼容旧键名 slots（宿主早期版本写过）
  var arr = o.items || o.slots || [];
  if (!arr || typeof arr.length !== "number") return [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var e = arr[i] || {};
    var title = trim(e.title);
    if (!title) continue;   // 没写内容的空行直接忽略，不生成空待办
    var kind = trim(e.kind) === "daily" ? "daily" : "reminder";
    out.push({
      kind: kind,
      title: title.slice(0, 200),
      time: trim(e.time),
      app: trim(e.app)
    });
  }
  return out;
}

/** 时间文本 → 毫秒。「21:30」「12-14 09:00」「30分钟」都认，认不出返 null。 */
function parseTimeField(text) {
  var s = trim(text);
  if (!s) return null;
  var m;
  // 具体日期：12-14 09:00（月-日 时:分）。已经过去的日期按「明年」理解——
  // 用户写日期时想的多半是未来那个，判成过去会让提醒立刻响一次。
  if ((m = /^(\d{1,2})[-\/](\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(s))) {
    var d = new Date();
    d.setMonth(parseInt(m[1], 10) - 1, parseInt(m[2], 10));
    d.setHours(parseInt(m[3], 10), parseInt(m[4], 10), 0, 0);
    if (d.getTime() < Date.now() - 86400000) d.setFullYear(d.getFullYear() + 1);
    return d.getTime();
  }
  // 只有时刻：21:30（今天已过则顺延到明天）
  if ((m = /^(\d{1,2}):(\d{2})$/.exec(s))) {
    var d2 = new Date();
    d2.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
    if (d2.getTime() <= Date.now()) d2.setDate(d2.getDate() + 1);
    return d2.getTime();
  }
  return parseWhen(s);
}

/** 列表 → 设置页字符串。时间统一写成「MM-DD HH:MM」，这样读回来是同一个时刻。 */
function writeProfiles(list) {
  var items = [];
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (!it || !trim(it.title)) continue;
    if (it.type === "daily") {
      items.push({ kind: "daily", title: String(it.title), time: "", app: String(it.pkg || "") });
    } else if (it.type === "reminder") {
      items.push({ kind: "reminder", title: String(it.title), time: fmtStamp(it.at), app: "" });
    }
  }
  if (!items.length) return "";
  return JSON.stringify({ active: "0", items: items });
}

/** 提醒时刻 → 设置页里那个可读的时间串（MM-DD HH:MM） */
function fmtStamp(ts) {
  if (!ts) return "";
  var d = new Date(ts);
  return ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2) +
    " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
}

/**
 * 一条待办的「身份键」：只用标题。
 *
 * 【为什么不含时间/包名】身份 = 「这条待办是什么事」，时间与应用只是它的属性。
 * 早先把 at/pkg 也算进键里，改一下打卡绑定应用就当成「新条目」，
 * 当天已打卡的记录随之丢失（实测复现）。用户改绑定不该丢打卡。
 * 代价是同名待办会被认定为同一条——用「按出现顺序配对」缓解：
 * 两条「喝水」会分别对上旧的「喝水」1 和 2，而不是都算第一条。
 */
function keyOf(it) {
  return trim(it && it.title);
}
/**
 * 「是否需要重建」的指纹：所有可编辑字段都算。
 *
 * 与 [keyOf] 分开是必要的：判断「设置页有没有改动」必须看全部字段，
 * 否则在设置页改绑定应用/改时间都检测不到，改了等于没改；
 * 而判断「改动的是哪一条」只能看标题，否则改个属性就变成新增一条。
 */
function sigOf(it) {
  if (!it) return "";
  if (it.type === "daily") return "d|" + trim(it.title) + "|" + trim(it.pkg);
  return "r|" + trim(it.title) + "|" + (it.at ? Math.floor(it.at / 60000) : "");
}
function sigAll(list) {
  var a = [];
  for (var i = 0; i < list.length; i++) a.push(sigOf(list[i]));
  a.sort();
  return a.join("\n");
}

/** 设置页草稿 → store 条目（按标题复用旧条目的 id 与完成/通知状态） */
function fromProfiles(drafts, oldList) {
  // 按「类型+标题」建队列：同名多条时依次取用，避免全落到同一条旧数据上
  var pool = {};
  for (var i = 0; i < oldList.length; i++) {
    var o = oldList[i];
    var k = (o.type === "daily" ? "d|" : "r|") + keyOf(o);
    if (!pool[k]) pool[k] = [];
    pool[k].push(o);
  }
  function take(type, title) {
    var k = (type === "daily" ? "d|" : "r|") + trim(title);
    var q = pool[k];
    if (!q || !q.length) return null;
    return q.shift();
  }

  var out = [];
  for (var j = 0; j < drafts.length; j++) {
    var d = drafts[j];
    var old = take(d.kind, d.title);
    if (d.kind === "daily") {
      var item = {
        type: "daily",
        // 复用旧 id：其他插件/宿主日志里引用的 id 不该因为改个标题就变
        id: (old && old.id) || ("d" + nextIdOf(out.concat(oldList), "d")),
        title: d.title, auto: !!d.app, pkg: d.app, doneDate: ""
      };
      // 同一条每日任务保留今天的打卡状态：改绑定应用不该把打卡记录清掉
      if (old && old.type === "daily") item.doneDate = old.doneDate || "";
      out.push(item);
    } else {
      // 没填时间的提醒给一小时缓冲，而不是立刻响——用户是「先记下来，时间回头再定」
      var at = parseTimeField(d.time) || (Date.now() + 3600000);
      // 时间「有没有被改过」按分钟比，不能按毫秒比：
      // 设置页里存的时间只到分钟（MM-DD HH:MM），回读时秒被截掉，
      // 用毫秒容差会把每一次读写都判成「改过时间」，于是每开一次面板就把
      // 通知状态清一遍 → 一条已提醒过的待办会反复重响。容差取 60s。
      var atChanged = !old || Math.abs((old.at || 0) - at) >= 60000;
      var rem = {
        type: "reminder",
        id: (old && old.id) || ("r" + nextIdOf(out.concat(oldList), "r")),
        title: d.title, at: at, notified: false, notifiedAt: 0, done: false
      };
      if (old && old.type === "reminder") {
        rem.done = !!old.done;
        // 时间被改过就重新开始提醒（否则改到未来还会被旧时间戳压住不响）；
        // 时间没动则原样保留通知状态，避免每次开面板都重响一遍。
        if (!atChanged) {
          rem.notified = !!old.notified;
          rem.notifiedAt = old.notifiedAt || 0;
        }
      }
      out.push(rem);
    }
  }
  return out;
}

/**
 * 面板打开/键盘弹出时对齐两份数据。
 *
 * 规则只有一条：**内容不同时，以设置页为准**。
 *  - 设置页从没建过清单（raw 为空）→ 不动 store，但要把 store 镜像进设置页，
 *    否则用户进设置页看到「未配置」，会以为面板里的待办丢了；
 *  - 两份内容指纹一致 → 什么都不做；
 *  - 不一致 → 说明用户刚在设置页改了（面板每次写回都会同步镜像，
 *    所以「面板改的」那份不会走到这里），按设置页重建 store。
 */
function syncFromSettings(ctx) {
  var list = items(ctx);
  var raw = trim(((ctx.config && ctx.config.settings) || ctx.settings || {}).todoList);
  var drafts = readProfiles(raw);
  if (drafts === null) {
    // 设置页还没有这份清单：把现有 store 镜像过去（有内容才写，空清单不写空串）
    return { adopted: false, needMirror: list.length > 0 };
  }
  var derived = fromProfiles(drafts, list);
  if (sigAll(derived) === sigAll(list)) return { adopted: false, needMirror: false };
  /* 【写回必须两处都写】items() 现在优先读 ctx.config.store，而这一句是
   * 「就地改掉 ctx 上的数据」——只写顶层的话，紧接着 items(ctx) 仍会读到
   * 分层里的旧值（宿主生成的那个副本），同步等于没发生。
   * 两个都写：分层有就更新分层，没有也得有顶层兜底。 */
  if (ctx.config) ctx.config.store = derived;
  ctx.store = derived;
  return { adopted: true, needMirror: true };
}

/** 把同步结果挂到模型上：autoStore 由宿主在渲染前执行（不触发重渲染）。
 *  模型自己已经带了 autoStore（自动打卡写回）时不再覆盖——那份写回里
 *  同样是「整份 list + 镜像」，语义完全相同，覆盖只会多写一次盘。 */
function withSync(model, ctx, sync) {
  if (!model || typeof model !== "object" || !sync) return model;
  if (model.autoStore) return model;
  if (sync.adopted || sync.needMirror) model.autoStore = storePatch(items(ctx));
  return model;
}
function backCell() { return { text: "‹ 返回", commit: ACTION + JSON.stringify({ cmd: "menu" }) }; }
/** 切页签：靠根节点 activeTab 指定，不靠调换顺序（顺序变会打乱用户记忆的页签位置） */
function tab(name) { return ACTION + JSON.stringify({ cmd: "menu", tab: name }); }

/* ========= 快速生成：时间解析（提醒） ========= */
function parseWhen(text) {
  var now = Date.now();
  var m;
  if ((m = /(\d+)\s*分\s*钟?/.exec(text))) return now + parseInt(m[1], 10) * 60000;
  if ((m = /(\d+)\s*(?:个)?\s*(?:小时|时|h)/i.exec(text))) return now + parseInt(m[1], 10) * 3600000;
  if ((m = /(\d+)\s*天/.exec(text))) return now + parseInt(m[1], 10) * 86400000;
  if ((m = /(\d{1,2}):(\d{2})/.exec(text))) {
    var t = new Date(); t.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
    if (t.getTime() <= now) t.setDate(t.getDate() + 1);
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
  ctx = ctx || {};
  /* 【agent 适配】显式读 ctx.arg，不再靠 query 恰好等于参数。 */
  if (ctx.arg != null && String(ctx.arg) !== "") query = String(ctx.arg);
  var q = trim(query);
  var act = (ctx.input && ctx.input.action) || ctx.action || {};
  var cmd = act.cmd || "";
  // 先对齐「设置页清单」与「面板数据」，再渲染：设置页改过的内容在这一帧就生效
  var sync = null;
  try { sync = syncFromSettings(ctx); } catch (e) { sync = null; }
  var model;
  try {
    if (cmd === "tick") model = tickPanel(ctx, act);
    else if (cmd === "remind") model = remindPanel(q, ctx, act);
    else if (cmd === "daily") model = dailyPanel(q, ctx, act);
    else if (cmd === "import") model = importPanel(q, ctx);
    else model = menuPanel(ctx, act, q);
  } catch (e) {
    return { type: "label", text: "待办面板异常: " + e.message };
  }
  return withSync(model, ctx, sync);
}

/* ========= 主面板：两个页签 ========= */
/**
 * 主面板。
 *
 * 【页签顺序固定：到期提醒 / 每日打卡】顺序就是用户的心智顺序（先处理有时限的），
 * 也正因为固定，插件才能用 root.activeTab 精确指定「这次该停在哪一页」，
 * 而不用调换数组元素——移位置会让用户下一次点页签时点到别的页面上去。
 *
 * 【自动打卡为什么改成 setAll + 重渲染而不是 label】旧写法返回一句 label，
 * 带 commit 想写回 store，但 label 曾经不可点，commit 发不出去 → 面板停在提示上、
 * 没有出口。现在写回通过 autoStore（渲染前自动执行一次，宿主 v1.6 起支持在根节点
 * 上带 autoStore），本帧直接把打卡后的列表画出来，用户看到 ✅ 就已经完成了。
 */
function menuPanel(ctx, act, q) {
  var list = items(ctx);
  var pkg = trim(ctx.pkg);
  var now = Date.now();
  var active = (act && act.tab) || "";

  // ① 自动打卡：auto 且绑定包名 == 当前应用 且当天未完成
  var autoHit = [];
  var changed = false;
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (it.type === "daily" && it.auto && it.pkg && pkg && it.pkg === pkg && it.doneDate !== today()) {
      list[i] = Object.assign({}, it, { doneDate: today(), autoDone: true });
      autoHit.push(it.title);
      changed = true;
    }
  }

  var rem = list.filter(function (x) { return x.type === "reminder" && !x.done; })
    .sort(function (a, b) { return a.at - b.at; });
  var doneRem = list.filter(function (x) { return x.type === "reminder" && x.done; });
  var due = rem.filter(function (x) { return x.at - now <= 0; });
  var soon = rem.filter(function (x) { return x.at - now > 0 && x.at - now <= 3600000; });
  var dailies = list.filter(function (x) { return x.type === "daily"; });
  var doneToday = dailies.filter(function (x) { return x.doneDate === today(); });

  var out = {
    type: "tabs",
    // 自动打卡后落在打卡页（用户在这页刚看到 ✅ 才算完成闭环）；
    // 否则尊重用户当前页签，没指定就停在提醒页。
    activeTab: changed ? "每日打卡" : (active === "每日打卡" ? "每日打卡" : "到期提醒"),
    tabs: [
      { label: "到期提醒", body: remindBody(list, rem, due, soon, doneRem, q, pkg, now, act) },
      { label: "每日打卡", body: dailyBody(list, dailies, doneToday, q, pkg, autoHit) }
    ]
  };
  // 自动打卡的写回：交给宿主在渲染前执行（不会二次触发重渲染，避免死循环）
  if (changed) out.autoStore = storePatch(list);
  return out;
}

/* ---- 页签一：到期提醒 ---- */
function remindBody(list, rem, due, soon, doneRem, q, pkg, now, act) {
  var cells = [];

  // 输入框有内容 → 第一行就是保存动作（最常见路径，不要藏进二级页）
  if (q) {
    var when = parseWhen(q);
    var title = stripWhen(q) || q;
    if (when) {
      cells.push({
        text: "＋ 存为提醒「" + title + "」\n" + fmtAt(when) + "（剩 " + fmtDur(when - now) + "）",
        commit: saveReminder(list, title, when)
      });
    } else {
      cells.push({ text: "＋ 存为提醒「" + q + "」（还没定时间）", commit: "" });
      cells.push({ text: "  加时间才提醒：点下面快捷时长，或输入「" + q + " 21:30」", commit: "" });
      [30, 60, 180].forEach(function (min) {
        cells.push({
          text: "  " + (min >= 60 ? (min / 60) + " 小时后" : min + " 分钟后") + "（" + fmtAt(now + min * 60000) + "）",
          commit: saveReminder(list, q, now + min * 60000)
        });
      });
      var tm = new Date(); tm.setDate(tm.getDate() + 1); tm.setHours(9, 0, 0, 0);
      cells.push({ text: "  明天 9:00（" + fmtAt(tm.getTime()) + "）", commit: saveReminder(list, q, tm.getTime()) });
    }
    cells.push({ text: "──────", commit: "" });
  }

  // 概览
  if (!rem.length && !doneRem.length) {
    cells.push({ text: "还没有提醒。\n在输入框打「开会 30分钟」，面板第一行就能存。", commit: "" });
  } else {
    var head = "共 " + rem.length + " 条未完成";
    if (due.length) head += "　🔔 " + due.length + " 条已到期";
    else if (soon.length) head += "　⏳ 最近 " + fmtDur(soon[0].at - now) + " 后响";
    cells.push({ text: head, commit: "" });
  }

  // 列表：到期在前（红），其余按时间
  rem.forEach(function (r) {
    var left = r.at - now;
    cells.push({
      text: (left <= 0 ? "🔔 " : "⏳ ") + r.title + "\n" + fmtAt(r.at) + "（" + (left <= 0 ? fmtDur(left) : "剩 " + fmtDur(left)) + "）",
      commit: ACTION + JSON.stringify({ cmd: "remind", op: "ops", id: r.id })
    });
  });

  // 展开的操作区
  if (act && act.op === "ops" && act.id) {
    var r0 = list.filter(function (x) { return x.id === act.id; })[0];
    if (r0) {
      cells.push({ text: "──────", commit: "" });
      cells.push({ text: "「" + r0.title + "」", commit: "" });
      cells.push({ text: "✓ 标记完成", commit: doneReminder(list, r0.id) });
      cells.push({ text: "⏰ 顺延 1 小时（" + fmtAt(r0.at + 3600000) + "）", commit: pushReminder(list, r0.id, 3600000) });
      cells.push({ text: "📅 顺延到明天同一时间", commit: pushReminder(list, r0.id, 86400000) });
      cells.push({ text: "✕ 删除", commit: delItem(list, r0.id) });
    }
  }

  if (doneRem.length) {
    cells.push({ text: "──────", commit: "" });
    cells.push({
      text: "✅ 已完成 " + doneRem.length + " 条" + (act && act.showDone ? "（点此收起）" : "（点此展开）"),
      commit: ACTION + JSON.stringify({ cmd: "remind", showDone: act && act.showDone ? 0 : 1, tab: "到期提醒" })
    });
    if (act && act.showDone) {
      doneRem.slice().reverse().forEach(function (d) {
        cells.push({
          text: "· " + d.title + "  " + fmtAt(d.at),
          commit: ACTION + JSON.stringify({ cmd: "remind", op: "ops", id: d.id, showDone: 1 })
        });
      });
    }
  }

  /* 【整份清单复制】
   *
   * 面板上每条提醒都是一格、点一下进操作区——那是**逐条管理**用的。
   * 但整理清单的下一步常是「把它整份发给某人」或「贴进备忘录存档」，
   * 逐格上屏会把输入框塞满，还得删掉那些 🔔/⏳ 前缀。
   * 这一格给的是干净的一份清单：一行一条、只有标题与时间。
   * 已完成的不列，那些已经不需要交接了。
   */
  (function () {
    var lines = [];
    for (var li2 = 0; li2 < rem.length; li2++) {
      var r2 = rem[li2];
      lines.push((r2.at <= now ? "[已到期] " : "") + r2.title + "  " + fmtAt(r2.at));
    }
    if (lines.length) {
      var txt = lines.join("\n");
      cells.push({
        text: "📋 复制全部 " + lines.length + " 条待办",
        commit: CLIP + txt
      });
    }
  })();
  cells.push({ text: "＋ 精确表单（选日期时间）", commit: FORM + JSON.stringify({ kind: "reminder" }) });
  if (act && act.form) cells.push({ text: "ℹ️ 表单已在新窗口打开，填完提交后回到这里刷新。", commit: "" });
  return { type: "grid", cols: 1, cells: cells };
}

/* ---- 页签二：每日打卡 ---- */
function dailyBody(list, dailies, doneToday, q, pkg, autoHit) {
  var cells = [];
  var t = today();

  // 自动打卡的即时反馈：可点，点一下回本页（此时列表已刷新为 ✅）
  if (autoHit && autoHit.length) {
    cells.push({
      text: "⚡ 已按当前应用自动打卡：" + autoHit.join("、") + "\n点这里回到列表",
      commit: ACTION + JSON.stringify({ cmd: "menu", tab: "每日打卡" })
    });
  }

  if (q) {
    cells.push({
      text: "＋ 存为每日打卡「" + q + "」\n" + (pkg ? "⚡ 在当前应用（" + pkg + "）打开即自动完成" : "🖐 手动打卡"),
      commit: saveDaily(list, q, pkg)
    });
    cells.push({ text: "──────", commit: "" });
  }

  if (!dailies.length) {
    cells.push({ text: "还没有每日任务。\n在输入框打「背单词」，第一行就是一键创建。", commit: "" });
  } else {
    cells.push({ text: "今日完成 " + doneToday.length + "/" + dailies.length, commit: "" });
  }

  dailies.forEach(function (d) {
    var done = d.doneDate === t;
    // 打卡状态用「今天/未完成」表达，不再把包名写在正文里——包名是给机器看的，
    // 用户只需要知道「这条是自动的」还是「要我自己点」。
    var mark = done ? "✅" : "⬜";
    var how = d.auto ? "⚡ 打开 " + (d.pkg ? shortPkg(d.pkg) : "绑定应用") + " 自动完成" : "🖐 手动打卡";
    cells.push({
      text: mark + " " + d.title + "\n" + how,
      commit: done || d.auto
        ? ACTION + JSON.stringify({ cmd: "daily", op: "ops", id: d.id })
        : toggleDaily(list, d.id)
    });
  });

  if (dailies.length) {
    cells.push({ text: "──────", commit: "" });
    // 撤销必须一步到位：cell 的 commit 直接带上「清空今日 doneDate」后的整份列表。
    // 旧写法是 {cmd:"daily", op:"resetAll"} 回到 dailyPanel 再算，但那条路径只在内存里
    // 改完就 return，没有任何 commit 把结果写回 store——点了等于没点。
    cells.push({
      text: "↻ 撤销今天的打卡" + (doneToday.length ? "（" + doneToday.length + " 条）" : ""),
      commit: save(list.map(function (x) {
        return (x.type === "daily" && x.doneDate === t)
          ? Object.assign({}, x, { doneDate: "", autoDone: false })
          : x;
      }))
    });
  }

  cells.push({ text: "＋ 精确表单（绑定应用/备注）", commit: FORM + JSON.stringify({ kind: "daily" }) });
  return { type: "grid", cols: 1, cells: cells };
}

/** 包名缩短显示：只留最后两段，够区分又不占一整行 */
function shortPkg(p) {
  var s = String(p || "");
  var parts = s.split(".");
  if (parts.length <= 2) return s;
  return parts.slice(-2).join(".");
}

/* ========= 二级：提醒（从「管理全部」进） ========= */
function remindPanel(q, ctx, act) {
  // 二级页保留原样给「点页签内的条目」用：直接把主面板的提醒页返回，
  // 避免维护两套列表逻辑（过去两套已经出现过格式不一致）。
  var list = items(ctx);
  var now = Date.now();
  act = act || {};
  var rem = list.filter(function (x) { return x.type === "reminder" && !x.done; })
    .sort(function (a, b) { return a.at - b.at; });
  var doneRem = list.filter(function (x) { return x.type === "reminder" && x.done; });
  var due = rem.filter(function (x) { return x.at - now <= 0; });
  var soon = rem.filter(function (x) { return x.at - now > 0 && x.at - now <= 3600000; });
  var pkg = trim(ctx.pkg);
  return {
    type: "tabs",
    activeTab: "到期提醒",
    tabs: [
      { label: "到期提醒", body: remindBody(list, rem, due, soon, doneRem, q, pkg, now, act) },
      { label: "每日打卡", body: dailyBody(list, list.filter(function (x) { return x.type === "daily"; }), [], "", pkg, null) }
    ]
  };
}

function saveReminder(list, title, at) {
  return save(list.concat([{
    type: "reminder", id: "r" + nextIdOf(list, "r"),
    title: String(title || "").slice(0, 200), at: at, notified: false, done: false
  }]));
}
function doneReminder(list, id) {
  return save(list.map(function (x) { return x.id === id ? Object.assign({}, x, { done: true }) : x; }));
}
function pushReminder(list, id, ms) {
  var now = Date.now();
  return save(list.map(function (x) {
    if (x.id !== id) return x;
    // 顺延的起算点：没过期就从原定时刻算（「明天同一时间」才是明天那个点），
    // 已经过期就从「现在」算。为什么：过期两小时的条目 + 顺延一小时 = 一小时前，
    // 仍是过去时刻 → tick 立刻又命中 → 用户刚点的「顺延」下一秒又被同一条敲一次，
    // 看起来像顺延没生效。这个坑上一版真实存在。
    var base = (x.at - now < 0) ? now : x.at;
    var next = base + ms;
    // 按天顺延时再兜一层：把「过期很久」的条目原时刻加一天仍可能落在过去，
    // 一直加到将来为止（用户要的是「下一次这个点」，不是某个历史时刻）。
    if (ms >= 86400000) {
      while (next - now < 60000) next += 86400000;
    }
    // 顺延必须清 notified **和 notifiedAt**：否则「顺延后不会再响」——这是上一版真实存在过的坑。
    // 光把 notified 置 false 不够：tick 优先读 notifiedAt 数字，残留的旧时间戳会让
    // 「顺延 1 小时」的条目在真正到点时被当成「刚提示过」而跳过（要再等满一个周期才响）。
    // 置 0 而不是删键：tick 里 typeof === "number" 判断统一走 last=0 → !last → 立刻可响。
    return Object.assign({}, x, { at: next, notified: false, notifiedAt: 0, done: false });
  }));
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

/* ========= 二级：每日打卡 ========= */
function dailyPanel(q, ctx, act) {
  act = act || {};
  var list = items(ctx);
  var pkg = trim(ctx.pkg);
  var t = today();

  // 全部撤销
  if (act.op === "resetAll") {
    list = list.map(function (x) {
      return (x.type === "daily" && x.doneDate === t)
        ? Object.assign({}, x, { doneDate: "", autoDone: false })
        : x;
    });
  }

  var dailies = list.filter(function (x) { return x.type === "daily"; });
  var done = dailies.filter(function (x) { return x.doneDate === t; });
  var cells = [];

  if (q) {
    cells.push({
      text: "📝「" + q + "」" + (pkg ? "（自动绑定当前应用 " + pkg + "）" : "（拿不到当前应用，将设为手动打卡）") + " → 点此保存",
      commit: saveDaily(list, q, pkg)
    });
  } else {
    cells.push({ text: "在输入框输入任务名再打开本面板，一键创建；或点「＋ 精确表单」。", commit: "" });
  }
  cells.push({ text: "＋ 精确表单（类型/绑定/备注）", commit: FORM + JSON.stringify({ kind: "daily" }) });

  if (!dailies.length) cells.push({ text: "（还没有任务）", commit: "" });
  dailies.forEach(function (d) {
    var isDone = d.doneDate === t;
    var tag = d.auto ? "⚡自动:" + (d.pkg || "?") : "🖐手动";
    cells.push({
      text: (isDone ? "✅ " : "⬜ ") + d.title + "  [" + tag + "]",
      commit: ACTION + JSON.stringify({ cmd: "daily", op: "ops", id: d.id })
    });
  });

  if (act.op === "ops" && act.id) {
    var d0 = list.filter(function (x) { return x.id === act.id; })[0];
    if (d0) {
      var done0 = d0.doneDate === t;
      cells.push({ text: "──────", commit: "" });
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
  cells.push(backCell());
  return {
    type: "tabs",
    activeTab: "每日打卡",
    tabs: [{ label: "每日打卡", body: { type: "grid", cols: 1, cells: cells } }]
  };
}
function saveDaily(list, title, pkg) {
  return save(list.concat([{
    type: "daily", id: "d" + nextIdOf(list, "d"),
    title: String(title || "").slice(0, 200), auto: !!pkg, pkg: pkg || "", doneDate: ""
  }]));
}
function toggleDaily(list, id) {
  var t = today();
  return save(list.map(function (x) {
    return x.id === id ? Object.assign({}, x, { doneDate: x.doneDate === t ? "" : t, autoDone: false }) : x;
  }));
}
function bindDaily(list, id, pkg) {
  if (!pkg) return save(list);
  return save(list.map(function (x) { return x.id === id ? Object.assign({}, x, { auto: true, pkg: pkg }) : x; }));
}
function rebindDaily(list, id, pkg) { return bindDaily(list, id, pkg); }
function unbindDaily(list, id) {
  return save(list.map(function (x) { return x.id === id ? Object.assign({}, x, { auto: false, pkg: "" }) : x; }));
}

/* ========= tick：键盘弹出时的到期检查 ========= */
/**
 * 每次键盘弹出调一次。
 *
 * 【旧实现的真实故障：到期不再提醒】原来只有一个布尔 notified，且「提前 5 分钟」
 * 与「已到期」共用它。于是时间线是这样的：
 *     T-5min 键盘弹出 → 命中「快到点」→ notified=true → 弹一次
 *     T      键盘弹出 → 因 notified=true 直接跳过 → 用户什么都没看到
 * 用户视角就是「提前响过一次，真正到点没提醒」。要复现只需把提醒设在 5 分钟后、
 * 等它到点，再弹一次键盘。
 *
 * 【现在的模型】改记「上次提示的时刻」notifiedAt（数字），而不是布尔：
 *  · 临近到期（at - before ≤ now < at）：只提示一次，置 notifiedAt=now；
 *  · 已经到期（now ≥ at）：按 dueRepeatMin 周期重复提示，直到用户完成或删除。
 *    这才是「到点了还没做，就该再提醒我」的语义，也是用户抱怨缺的那一次。
 *  · dueRepeatMin=0 → 到期也只响一次（不喜欢反复打扰的人可以关掉）。
 *
 * 【与旧数据的兼容】store 里已有 notified:true 的条目没有 notifiedAt。这类条目
 * 视为「临近提示已发过」，若已过期仍需补一次到期提醒——否则升级后老提醒永久静默。
 */
function tickPanel(ctx, act) {
  var list = items(ctx);
  var now = Date.now();
  var st = (ctx.config && ctx.config.settings) || ctx.settings || {};
  var before = (parseInt(trim(st.remindBeforeMin), 10) || 5) * 60000;
  var repeatMin = parseInt(trim(st.dueRepeatMin), 10);
  if (isNaN(repeatMin) || repeatMin < 0) repeatMin = 30;   // 默认每 30 分钟再提醒
  var repeatMs = repeatMin * 60000;

  var hits = [];
  var changed = false;
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (it.type !== "reminder" || it.done) continue;

    var left = it.at - now;
    // 上次提示时刻：新数据读 notifiedAt 数字；老数据只有 notified 布尔时，
    // 不知道上次是何时提示的——就按「到期时刻提示过」算。
    // 为什么不用 now：那样 last 每帧都等于 now，now-last=0 < 周期，于是永远不响，
    // 升级后的老提醒永久静默（注释里说要补的那一次永远补不上）。
    // 为什么不用 0：那样一升级就把所有陈年旧账一口气全响一遍。
    // 用 at 两头都不犯：过期不到一个周期的当「刚响过」，超过周期的照样补响。
    var last = typeof it.notifiedAt === "number"
      ? it.notifiedAt
      : (it.notified ? it.at : 0);

    var fire = false;
    if (left <= 0) {
      // 已到期：首次必响；之后按周期重复（repeatMin=0 则只响一次）
      if (!last) fire = true;
      else if (repeatMs > 0 && now - last >= repeatMs) fire = true;
    } else if (left <= before) {
      // 临近到期：只在还没提示过时响一次
      if (!last) fire = true;
    }

    if (fire) {
      hits.push(it);
      list[i] = Object.assign({}, it, { notified: true, notifiedAt: now });
      changed = true;
    }
  }
  if (!hits.length) return null;   // 完全静默：宿主不弹任何东西

  // 多条命中时合并成一条提示，并标出最紧急的那条——用户只需要知道「有事要做」
  var lines = hits.map(function (h) {
    var l = h.at - now;
    return (l <= 0 ? "🔔 已到期：" : "⏰ 还剩 " + fmtDur(l) + "：") + h.title;
  });
  var text = lines.join("\n");
  if (hits.length > 1) text = "共 " + hits.length + " 条待办\n" + text;

  return {
    type: "label",
    text: text,
    style: trim(st.notifyStyle) === "dialog" ? "dialog" : "toast",
    commit: changed ? save(list) : ""
  };
}

/* ========= 批量导入（纯文本，一行一条） ========= */
/**
 * 导入面板：接受「一行一条」的自然写法，不再要求用户写 JSON。
 *
 * 写法（都不要求标点严谨，认得出就行）：
 *     开会 21:30              一次性提醒，今天/明天 21:30
 *     交房租 12-14 09:00      一次性提醒，指定日期
 *     喝药 30分钟             一次性提醒，30 分钟后
 *     背单词 #每日             每日打卡（手动点按）
 *     背单词 #每日 @com.x      每日打卡，打开该应用自动完成
 *
 * 【为什么改成文本】原来这里要求贴 JSON：用户得知道字段名、补引号、
 * 手算毫秒时间戳（at:1735000000000）。那是把存储格式当界面用。
 * 现在写的就是他脑子里那句话，形式解析交给插件。
 * 仍兼容 JSON（精确表单提交的 formItem 走这条），老用法不断。
 */
function importPanel(q, ctx) {
  var list = items(ctx);
  var add = [];
  var src = trim(ctx.formItem) ? ctx.formItem : q;
  var drafts = parseImport(src);

  for (var i = 0; i < drafts.length; i++) {
    var d = drafts[i];
    if (d.kind === "daily") {
      add.push({
        type: "daily", id: "d" + nextIdOf(list.concat(add), "d"),
        title: d.title, auto: !!d.app, pkg: d.app, doneDate: ""
      });
    } else {
      add.push({
        type: "reminder", id: "r" + nextIdOf(list.concat(add), "r"),
        title: d.title, at: d.at, notified: false, notifiedAt: 0, done: false
      });
    }
  }

  if (!add.length) {
    return {
      type: "label",
      text: "没认出要加什么。一行写一条，例如：\n开会 21:30\n交房租 12-14 09:00\n背单词 #每日\n背单词 #每日 @com.tencent.mm",
      commit: ACTION + JSON.stringify({ cmd: "menu" })
    };
  }
  var names = add.slice(0, 3).map(function (x) { return x.title; }).join("、");
  return {
    type: "label",
    text: "已加入 " + add.length + " 条：" + names + (add.length > 3 ? " 等" : "") + "\n点这里回到列表",
    commit: save(list.concat(add))
  };
}

/**
 * 文本 → 草稿条目数组。JSON 输入直接走 JSON 分支（精确表单/旧用法）。
 * 每行识别三样东西：#每日（打卡）、@包名（自动打卡应用）、时间（其余按标题）。
 */
function parseImport(text) {
  var s = trim(text);
  if (!s) return [];
  // 精确表单提交的是单条 JSON 对象
  if (s.charAt(0) === "{") {
    var o = safeJson(s);
    if (!o) return [];
    if (o.type === "daily" && o.title) {
      return [{ kind: "daily", title: String(o.title), app: String(o.pkg || "") }];
    }
    if (o.type === "reminder" && o.title && o.at > 0) {
      return [{ kind: "reminder", title: String(o.title), at: o.at }];
    }
    return [];
  }

  var out = [];
  var lines = s.split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = trim(lines[i]);
    if (!line) continue;
    // 只把 // 开头的行当注释：# 有实际含义（#每日 = 打卡），不能当注释吞掉
    if (line.slice(0, 2) === "//") continue;

    // 每日打卡：出现 #每日 / #每天 / 每日 前缀
    var isDaily = /[#＃]\s*(每日|每天|打卡)/.test(line) || /^(每日|每天)[:：\s]/.test(line);
    // 绑定应用：@包名（末尾那个）
    var pkg = "";
    var pm = /@([A-Za-z][A-Za-z0-9_.]*)\s*$/.exec(line);
    if (pm) {
      pkg = pm[1];
      line = trim(line.slice(0, pm.index));
    }
    line = line
      .replace(/[#＃]\s*(每日|每天|打卡)/g, "")
      .replace(/^(每日|每天)[:：]\s*/, "")
      .replace(/(自动|绑定)/g, "");
    line = trim(line);

    // 时间：优先认「12-14 09:00」这类完整写法，其次时刻，其次相对时长。
    // 先看行尾，再看行首——「开会 21:30」和「21:30 开会」都是人会写的顺序，
    // 只认行尾时后者会把时间留在标题里，提醒也就没设上。
    var at = null;
    var tailRe = /(\d{1,2}[-\/]\d{1,2}\s+\d{1,2}:\d{2}|\d{1,2}:\d{2}|\d+\s*(?:分钟?|小时|时|天)(?:后)?)\s*$/;
    var headRe = /^(\d{1,2}[-\/]\d{1,2}\s+\d{1,2}:\d{2}|\d{1,2}:\d{2}|\d+\s*(?:分钟?|小时|时|天)(?:后)?)\s+/;
    var tm = tailRe.exec(line);
    if (tm) {
      at = parseTimeField(tm[1]) || parseWhen(tm[1]);
      line = trim(line.slice(0, tm.index));
    } else if ((tm = headRe.exec(line))) {
      at = parseTimeField(tm[1]) || parseWhen(tm[1]);
      line = trim(line.slice(tm[1].length));
    }

    var title = line;
    if (!title) continue;

    if (isDaily) {
      out.push({ kind: "daily", title: title.slice(0, 200), app: pkg });
    } else {
      // 没给时间：先存下来，一小时后再提醒（用户是「先记下来，时间回头定」）
      out.push({ kind: "reminder", title: title.slice(0, 200), at: at || (Date.now() + 3600000) });
    }
  }
  return out;
}
function safeJson(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}

// ===== 统一入口（插件接口 v5）=====
//
// 宿主不再按函数名调用插件，也不再退回旧名（renderPanel / transform / probe /
// keySounds / pairRules）。它只会调下面这一个入口，用 payload.action 说明本次
// 是哪种调用。所以这个赋值是**必需的**，缺了宿主在装载期就会拒用本插件。
//
// 上面的 renderPanel 保留原样，它是实现细节，不再是对外接口。拆成两层的好处
// 是：以后宿主再加一种调用（比如 action=history），只需在这里多一个分支，
// 不必再新增一个同名全局函数、也不必改宿主的 if-else。
//
// payload 形状：
//   { action: 'panel' | 'probe',
//     query:  string,   // 面板查询词，action=panel 时有效，其余为空串
//     text:   string,   // 同 query 的值，留给「谁是第一个实参」说不清的场景
//     ctx:    object }  // 宿主动态注入的上下文（已分层为 input/env/cache/config）
meng.invoke = function (payload) {
  var p = payload || {};
  var ctx = p.ctx || {};
  var q = (p.query === null || p.query === undefined) ? '' : String(p.query);
  var t = (p.text === null || p.text === undefined) ? '' : String(p.text);
  if (p.action === 'panel') return renderPanel(q, ctx);
  return '';
};
