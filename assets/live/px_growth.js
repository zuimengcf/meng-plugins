// 成长曲线：饱食度 / 好感度都锚定在「打了多少字」上
//
// 规则（可改，全在 CFG 里）：
//   * 每天刷新：跨日把 satiety / fills / charsToday 归零，affinity 保留（长期积累）
//   * 一天能填满 2 次饱食度：charsPerFill 1000 字 = 1 格
//   * 第一次填满后冷却 2 小时，冷却期间打字不再涨饱食度（只记字数）
//   * 好感度跟着饱食度一路往上走：每字 affinityPerChar，不因跨日回退
//
// 纯逻辑、无 DOM、无定时器，时间全靠调用方传 now（可测试）。
(function (global) {
  "use strict";

  var CFG = {
    charsPerFill: 1000,          // 多少字填满一格饱食度
    fillsPerDay: 2,              // 一天最多填满几次
    cooldownMs: 2 * 3600 * 1000, // 第一次填满后的冷却
    affinityStart: 0.42,         // 初始好感（和 ds-local-pet 的 PetState 一致）
    affinityPerChar: 0.00002,    // 每字涨多少好感：1000 字 → +0.02
    affinityMax: 1
  };

  function pad2(n) { return n < 10 ? "0" + n : "" + n; }
  function dayStr(now) {
    var d = new Date(now);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  function create(opts) {
    opts = opts || {};
    var cfg = {};
    Object.keys(CFG).forEach(function (k) { cfg[k] = CFG[k]; });
    Object.keys(opts.config || {}).forEach(function (k) {
      if (k in CFG) cfg[k] = opts.config[k];
    });

    var st = {
      date: "",          // 最后统计的日期 YYYY-MM-DD
      satiety: 0,        // 0..1 当前这一格
      fills: 0,          // 今天已填满几次
      coolUntil: 0,      // 冷却结束时间戳
      affinity: cfg.affinityStart,
      charsToday: 0,
      totalChars: 0
    };

    // 从存档恢复（容错：任何字段坏了都用默认值）
    function load(raw) {
      if (!raw || typeof raw !== "object") return;
      ["satiety", "affinity"].forEach(function (k) {
        if (typeof raw[k] === "number" && isFinite(raw[k])) st[k] = clamp01(raw[k]);
      });
      ["fills", "coolUntil", "charsToday", "totalChars"].forEach(function (k) {
        if (typeof raw[k] === "number" && isFinite(raw[k])) st[k] = Math.max(0, raw[k]);
      });
      if (typeof raw.date === "string") st.date = raw.date;
    }
    load(opts.saved);

    // 跨日刷新：饱食度/今日字数/次数/冷却归零，好感度不动
    function roll(now) {
      var today = dayStr(now);
      if (st.date === today) return false;
      st.date = today;
      st.satiety = 0;
      st.fills = 0;
      st.coolUntil = 0;
      st.charsToday = 0;
      return true;
    }

    function blocked(now) {
      roll(now);
      if (st.fills >= cfg.fillsPerDay) return "done";     // 今天两次都满了
      if (now < st.coolUntil) return "cool";              // 还在冷却
      return "";
    }

    // 打 n 个字。返回事件数组：fill / cool / done
    function addText(n, now) {
      var ev = [];
      if (!(n > 0)) return ev;
      roll(now);
      st.charsToday += n;
      st.totalChars += n;

      if (blocked(now)) return ev;                         // 冷却中/已满：只记字数

      st.satiety += n / cfg.charsPerFill;
      st.affinity = clamp01(st.affinity + n * cfg.affinityPerChar);

      while (st.satiety >= 1 && st.fills < cfg.fillsPerDay) {
        st.satiety -= 1;
        st.fills += 1;
        ev.push({ type: "fill", fills: st.fills });
        if (st.fills < cfg.fillsPerDay) {
          st.coolUntil = now + cfg.cooldownMs;
          ev.push({ type: "cool", until: st.coolUntil });
        } else {
          st.satiety = 0;
          ev.push({ type: "done" });
        }
      }
      return ev;
    }

    // 直接填满一格（对应「投喂」按钮；规则一样，照样吃冷却和次数）
    function fillNow(now) {
      var ev = [];
      roll(now);
      if (blocked(now)) return ev;
      st.satiety = 0;
      st.fills += 1;
      st.affinity = clamp01(st.affinity + cfg.affinityPerChar * cfg.charsPerFill);
      ev.push({ type: "fill", fills: st.fills });
      if (st.fills < cfg.fillsPerDay) {
        st.coolUntil = now + cfg.cooldownMs;
        ev.push({ type: "cool", until: st.coolUntil });
      } else {
        ev.push({ type: "done" });
      }
      return ev;
    }

    // 给 UI 看的一份快照
    function snapshot(now) {
      var why = blocked(now);
      return {
        date: st.date,
        satiety: st.satiety,
        satietyPct: Math.round(st.satiety * 100),
        fills: st.fills,
        fillsLeft: Math.max(0, cfg.fillsPerDay - st.fills),
        coolUntil: st.coolUntil,
        coolRemain: st.coolUntil > now ? st.coolUntil - now : 0,
        blocked: why,                              // "" | "cool" | "done"
        affinity: st.affinity,
        charsToday: st.charsToday,
        totalChars: st.totalChars,
        charsToFill: Math.max(0, Math.round((1 - st.satiety) * cfg.charsPerFill)),
        config: cfg
      };
    }

    function dump() {
      return { date: st.date, satiety: st.satiety, fills: st.fills,
               coolUntil: st.coolUntil, affinity: st.affinity,
               charsToday: st.charsToday, totalChars: st.totalChars };
    }
    function setAffinity(v) { st.affinity = clamp01(v); }

    return {
      addText: addText, fillNow: fillNow, snapshot: snapshot,
      blocked: blocked, roll: roll, dump: dump,
      setAffinity: setAffinity,
      config: cfg
    };
  }

  global.PxGrowth = { create: create, CFG: CFG, dayStr: dayStr };
})(typeof window !== "undefined" ? window : this);