// 互动包 · 路线 B：代码绘制（不存图集，运行时用 canvas 直接画）
// 接口约定：由 t(该动画已播放毫秒) 推出这一帧；没有图文件、没有 manifest
(function (global) {
  "use strict";

  var PAL = { line: "#3a2a22", body: "#8cc8ff", hi: "#c8e8ff", eye: "#28221e" };
  var CELL = 16;

  function px(ctx, x, y, w, h, cx, cy, s) {
    // (x,y,w,h) 是 16x16 像素格坐标，换算到画布
    ctx.fillRect(Math.round(cx + (x - CELL / 2) * s),
                 Math.round(cy + (y - CELL / 2) * s),
                 Math.round(w * s), Math.round(h * s));
  }

  function drawPet(ctx, face, dy, cx, cy, s) {
    ctx.save();
    cy += dy * s;
    ctx.fillStyle = PAL.line;
    px(ctx, 2, 2, 12, 12, cx, cy, s);
    ctx.fillStyle = PAL.body;
    px(ctx, 3, 3, 10, 10, cx, cy, s);
    ctx.fillStyle = PAL.hi;
    px(ctx, 4, 4, 2, 1, cx, cy, s);
    px(ctx, 4, 5, 1, 1, cx, cy, s);
    ctx.fillStyle = PAL.eye;
    if (face === "open") {
      px(ctx, 5, 6, 2, 2, cx, cy, s); px(ctx, 9, 6, 2, 2, cx, cy, s);
    } else {
      px(ctx, 5, 7, 2, 1, cx, cy, s); px(ctx, 9, 7, 2, 1, cx, cy, s);
    }
    ctx.restore();
  }

  // 每个动画就是一个函数：t(ms) → 画一帧
  var ANIMS = {
    idle: { loop: true, dur: 2400, draw: function (ctx, cx, cy, s, t) {
      var bob = Math.round(Math.sin(t / 1200 * Math.PI * 2) * 1); // 呼吸上下 1px
      drawPet(ctx, "open", bob, cx, cy, s);
    }},
    blink: { loop: false, dur: 240, draw: function (ctx, cx, cy, s, t) {
      drawPet(ctx, t < 120 ? "half" : "shut", 0, cx, cy, s);
    }},
    happy: { loop: false, dur: 480, draw: function (ctx, cx, cy, s, t) {
      drawPet(ctx, "open", t < 240 ? -2 : 0, cx, cy, s);
    }}
  };

  // actions：名字随便起（端上不认名字，只认 pri / inter / dur）
  var ACTIONS = {
    IDLE: { anim: "idle", dur: 0, pri: 10, inter: true },
    BLINK: { anim: "blink", dur: 240, pri: 12, inter: true },
    HAPPY: { anim: "happy", dur: 480, pri: 60, inter: true }
  };

  // 与 FramePlayer 同形的最小播放器：play / tick / draw / done
  function create() {
    var cur = null, name = "", acc = 0;
    return {
      play: function (n, force) {
        if (!ANIMS[n]) return false;
        if (n === name && !force) return true;
        name = n; cur = ANIMS[n]; acc = 0; return true;
      },
      tick: function (dt) {
        if (!cur) return;
        acc += dt;
        if (cur.loop) acc %= cur.dur;
        else if (acc > cur.dur) acc = cur.dur;
      },
      draw: function (ctx, cx, cy, scale) {
        if (cur) cur.draw(ctx, cx, cy, scale, acc);
      },
      done: function () { return !cur || (!cur.loop && acc >= cur.dur); },
      animName: function () { return name; },
      actions: ACTIONS
    };
  }

  global.PET_DRAW = { create: create, actions: ACTIONS, anims: ANIMS };
})(typeof window !== "undefined" ? window : this);