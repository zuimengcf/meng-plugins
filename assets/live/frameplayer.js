// 极简帧动画播放器：不解析骨架、不认识任何动画名，全部读 manifest
//
// manifest 结构（见 tools/make_px_frames.py）：
//   { name, fps, cell:[w,h], imagePath,
//     animations: { "<任意名>": { loop, frames: [[x,y,w,h,ms], ...] } },
//     actions:    { "<任意名>": { anim, dur, pri, inter } } }
//
// 用法：
//   var P = FramePlayer.create(window.PX_PET_FRAMES, img, {pixel:true});
//   P.play("idle");   P.tick(dtMs);   P.draw(ctx, cx, cy, scale);
//
// 「别写死」的地方：这里没有 IDLE / BLINK / HAPPY 任何一个字面量，
// 动画名、动作名、帧时长全从 manifest 读。换套图换套数据即可复用。
(function (global) {
  "use strict";

  function create(manifest, img, opts) {
    opts = opts || {};
    var anims = manifest.animations || {};
    var actions = manifest.actions || {};
    var cur = null, curName = "", acc = 0;

    // 每帧的起止时刻（ms），算一次缓存
    var cache = {};
    function spans(name) {
      if (cache[name]) return cache[name];
      var fr = (anims[name] || {}).frames || [];
      var t = 0, out = [];
      fr.forEach(function (f) {
        var ms = f[4] || 1000 / (manifest.fps || 24);
        out.push({ x: f[0], y: f[1], w: f[2], h: f[3], at: t, dur: ms });
        t += ms;
      });
      out.total = t;
      cache[name] = out;
      return out;
    }

    function play(name, force) {
      if (!anims[name]) return false;
      if (name === curName && !force) return true;
      curName = name;
      cur = anims[name];
      acc = 0;
      return true;
    }

    // 用「经过的 ms」推进，不依赖绝对时间，切动画不必重置时钟
    function tick(dt) {
      if (!cur) return;
      acc += dt;
      var sp = spans(curName);
      if (cur.loop) {
        if (sp.total > 0) acc %= sp.total;
      } else if (acc > sp.total) {
        acc = sp.total - 0.001;
      }
    }

    function current() {
      var sp = spans(curName);
      if (!sp.length) return null;
      var i = 0;
      while (i < sp.length - 1 && acc >= sp[i + 1].at) i++;
      return sp[i];
    }

    function progress() {
      var sp = spans(curName);
      return sp.total ? acc / sp.total : 0;
    }

    function done() {
      return !cur || (!cur.loop && acc >= spans(curName).total);
    }

    function duration(name) { return spans(name).total; }

    function draw(ctx, cx, cy, scale) {
      var f = current();
      if (!f) return;
      var w = f.w * scale, h = f.h * scale;
      ctx.drawImage(img, f.x, f.y, f.w, f.h,
        Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
    }

    return {
      play: play, tick: tick, draw: draw, done: done,
      duration: duration, progress: progress,
      animName: function () { return curName; },
      frame: current,
      actions: actions,
      opts: opts
    };
  }

  global.FramePlayer = { create: create };
})(typeof window !== "undefined" ? window : this);