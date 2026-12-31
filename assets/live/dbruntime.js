// 极简 DragonBones 运行时（覆盖 tri-lab / px-lab 需要的子集）
// 支持：armature / bone 层级 / slot / skin(display 多张) / 动画 rotate+scale+translate 帧
// 新增：slot 的 displayFrame 换图（像素表情靠它）、多动画切换 play(name)、像素模式(最近邻)
// 不依赖任何库，canvas 2D 绘制。
(function (global) {
  "use strict";

  function lerp(a, b, f) { return a + (b - a) * f; }
  function ease(f, t) { return t ? f * f * (3 - 2 * f) : f; }

  // 在一串关键帧上按帧取样：{cur, prev, k}，k 是段内 0~1 进度
  function sample(frames, frame) {
    var total = 0, list = [], i;
    for (i = 0; i < frames.length; i++) {
      list.push({ from: total, dur: frames[i].duration || 0, val: frames[i] });
      total += (frames[i].duration || 0);
    }
    if (!list.length) return null;
    if (total <= 0) return { cur: list[0].val, prev: list[0].val, k: 1 };
    var f = ((frame % total) + total) % total;
    for (i = 0; i < list.length; i++) {
      var seg = list[i];
      if (f >= seg.from && f < seg.from + seg.dur) {
        var prev = list[(i - 1 + list.length) % list.length].val;
        return { cur: seg.val, prev: prev, k: seg.dur ? (f - seg.from) / seg.dur : 1 };
      }
    }
    var last = list[list.length - 1].val;
    return { cur: last, prev: last, k: 1 };
  }

  function DB(ske, tex, img, opts) {
    this.ske = ske; this.tex = tex; this.img = img; this.opts = opts || {};
    this.arm = ske.armature[0];
    this.fps = this.arm.frameRate || 24;
    this.sub = {};
    (tex.SubTexture || []).forEach(function (s) { this.sub[s.name] = s; }, this);
    this.anims = {};
    (this.arm.animation || []).forEach(function (a) { this.anims[a.name] = a; }, this);
    this.animName = (this.arm.animation || []).length ? this.arm.animation[0].name : null;
    this.anim = this.animName ? this.anims[this.animName] : null;
    this.tracks = {}; this.slotTracks = {};
    this._bind();
    this.start = Date.now();
  }

  DB.prototype._bind = function () {
    var self = this;
    this.tracks = {}; this.slotTracks = {};
    if (!this.anim) return;
    (this.anim.bone || []).forEach(function (t) { self.tracks[t.name] = t; });
    (this.anim.slot || []).forEach(function (t) { self.slotTracks[t.name] = t; });
  };

  // 切换动画（同名重复调用不重置进度）
  DB.prototype.play = function (name) {
    if (!this.anims[name]) return false;
    if (this.animName === name) return true;
    this.animName = name; this.anim = this.anims[name];
    this._bind(); this.start = Date.now();
    return true;
  };

  // 某个动画的时长（帧）
  DB.prototype.duration = function (name) {
    var a = this.anims[name || this.animName];
    return a ? (a.duration || 0) : 0;
  };

  // 某骨骼某属性的当前值（按帧线性插值）
  DB.prototype.trackVal = function (boneName, key, frame, kind) {
    var tr = this.tracks[boneName];
    if (!tr) return null;
    var frames = tr[key];
    if (!frames || !frames.length) return null;
    var s = sample(frames, frame);
    if (!s) return null;
    var cur = s.cur, prev = s.prev;
    var k = ease(s.k, cur.tweenEasing);
    if (kind === "rotate") {
      return { rotate: lerp(prev.rotate || 0, cur.rotate || 0, k) };
    }
    if (kind === "scale") {
      return {
        x: lerp(prev.x != null ? prev.x : 1, cur.x != null ? cur.x : 1, k),
        y: lerp(prev.y != null ? prev.y : 1, cur.y != null ? cur.y : 1, k)
      };
    }
    return {
      x: lerp(prev.x || 0, cur.x || 0, k),
      y: lerp(prev.y || 0, cur.y || 0, k)
    };
  };

  // slot 当前该显示第几张图（displayFrame 不插值，取当前段 value）
  DB.prototype.slotDisplayIndex = function (slotName, frame) {
    var tr = this.slotTracks[slotName];
    if (!tr || !tr.displayFrame || !tr.displayFrame.length) return 0;
    var s = sample(tr.displayFrame, frame);
    return s ? (s.cur.value || 0) : 0;
  };

  DB.prototype.draw = function (ctx, cx, cy, scale) {
    var self = this;
    var t = (Date.now() - this.start) / 1000;
    var dur = this.anim ? (this.anim.duration || 1) : 1;
    var frame = (t * this.fps) % dur;

    ctx.save();
    if (this.opts.pixel) ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, cy);
    if (scale && scale !== 1) ctx.scale(scale, scale);

    // 骨骼世界变换（父先子后）——用 done 集合而不是 world，才能把 root 也记进顺序
    var world = {}, done = {}, order = [], pending = (this.arm.bone || []).slice(), guard = 0;
    while (pending.length && guard++ < 1000) {
      var progressed = false;
      for (var i = 0; i < pending.length; i++) {
        var b = pending[i];
        if (!b.parent || done[b.parent]) {
          done[b.name] = 1; order.push(b); pending.splice(i, 1); progressed = true; break;
        }
      }
      if (!progressed) break;
    }
    order.forEach(function (b) {
      var tr = b.transform || {};
      var bx = tr.x || 0, by = tr.y || 0, br = tr.rotate || 0, sx = 1, sy = 1;
      var rt = self.trackVal(b.name, "rotateFrame", frame, "rotate");
      var st = self.trackVal(b.name, "scaleFrame", frame, "scale");
      var tt = self.trackVal(b.name, "translateFrame", frame, "translate");
      if (rt) br += rt.rotate;
      if (st) { sx *= st.x; sy *= st.y; }
      if (tt) { bx += tt.x; by += tt.y; }
      var p = b.parent ? world[b.parent] : { x: 0, y: 0, r: 0, sx: 1, sy: 1 };
      var rad = p.r * Math.PI / 180;
      var wx = p.x + (bx * Math.cos(rad) - by * Math.sin(rad)) * p.sx;
      var wy = p.y + (bx * Math.sin(rad) + by * Math.cos(rad)) * p.sy;
      world[b.name] = { x: wx, y: wy, r: p.r + br, sx: p.sx * sx, sy: p.sy * sy };
    });

    // 绘制 slot
    (this.arm.slot || []).forEach(function (slot) {
      var nb = world[slot.parent];
      if (!nb) return;
      var skin = self.arm.skin && self.arm.skin[0];
      var slotSkin = null;
      if (skin) {
        (skin.slot || []).forEach(function (ss) {
          if (ss.name === slot.name) slotSkin = ss;
        });
      }
      if (!slotSkin || !slotSkin.display || !slotSkin.display.length) return;
      // displayFrame 换图：取该 slot 的第 idx 张图（越界回退 0）
      var idx = self.slotDisplayIndex(slot.name, frame);
      var disp = slotSkin.display[idx] || slotSkin.display[0];
      if (!disp) return;
      var sub = self.sub[disp.name];
      if (!sub) return;
      var dt = disp.transform || {};
      var ox = dt.x || 0, oy = dt.y || 0;
      var rad2 = nb.r * Math.PI / 180;
      var dx = nb.x + (ox * Math.cos(rad2) - oy * Math.sin(rad2)) * nb.sx;
      var dy = nb.y + (ox * Math.sin(rad2) + oy * Math.cos(rad2)) * nb.sy;

      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(rad2);
      ctx.scale(nb.sx, nb.sy);
      ctx.drawImage(self.img, sub.x, sub.y, sub.width, sub.height,
        -sub.width / 2, -sub.height / 2, sub.width, sub.height);
      ctx.restore();
    });

    ctx.restore();
  };

  global.DBR = {
    create: function (ske, tex, img, opts) { return new DB(ske, tex, img, opts); }
  };
})(window);