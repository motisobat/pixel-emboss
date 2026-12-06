/*
 * pixel-emboss motions: presets that move parts by their role, and a loop player that
 * chains presets and crossfades between them.
 *
 * A pose is a flat object of numbers (so two poses can be blended):
 *   y, roll, yaw, squash          whole body
 *   hx, hy, hz                    head nod / turn / tilt (about the head pivot)
 *   ear                           ear flap, swings front/back (left and right mirror)
 *   wing                          wing raise (left and right mirror)
 *   tailx, taily                  tail lift / swish
 *   hatY, hatTilt                 hat lift / tilt
 *   footL, footR                  foot lift
 *   leg<i>z, leg<i>x              per leg/tentacle sway (i = order left to right)
 */
(function (PE) {
  'use strict';
  var M = PE.mat;

  function smooth(k) { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); }
  function legWave(P, ctx, amp, speed, back, t) {
    for (var i = 0; i < ctx.legs; i++) {
      P['leg' + i + 'z'] = amp * Math.sin(t * speed - i * 0.9);
      P['leg' + i + 'x'] = back * Math.sin(t * speed - i * 0.9 + 1.2);
    }
  }

  // name: [label, function(u = seconds into motion, len, t = clock, ctx) -> pose]
  PE.MOTIONS = {
    idle: ['Idle', function (u, len, t, ctx) {
      var P = { y: 0.3 * Math.sin(t * 2), hy: 0.1 * Math.sin(t * 0.7), ear: 0.12 * Math.sin(t * 1.3),
                wing: 0.1 + 0.06 * Math.sin(t * 2.2), taily: 0.3 * Math.sin(t * 1.6) };
      legWave(P, ctx, 0.1, 2.5, 0.08, t);
      return P;
    }],
    think: ['Think', function (u, len, t) {
      var k = smooth(u * 1.5);
      return { y: 0.15 * Math.sin(t * 2), hz: 0.25 * k, hx: (-0.15 + 0.03 * Math.sin(t * 1.5)) * k,
               ear: 0.05 * Math.sin(t), taily: 0.15 * Math.sin(t) };
    }],
    look: ['Look around', function (u, len, t) {
      var k = Math.sin(u / len * Math.PI * 2), s = (k < 0 ? -1 : 1) * Math.min(1, Math.abs(k) * 1.6);
      return { y: 0.2 * Math.sin(t * 2), hy: 0.75 * s, hz: 0.06 * s, taily: 0.25 * Math.sin(t * 1.6) };
    }],
    flapEars: ['Flap ears', function (u) {
      return { ear: 0.6 * Math.sin(u * 9), y: 0.4 * Math.abs(Math.sin(u * 9)) };
    }],
    flapWings: ['Flap wings', function (u) {
      return { wing: 0.2 + 0.9 * Math.abs(Math.sin(u * 12)), y: 0.6 + 0.4 * Math.sin(u * 12) };
    }],
    hop: ['Hop', function (u) {
      var c = (u % 0.9) / 0.9, P = { squash: 1, y: 0 };
      if (c < 0.2)       P.squash = 1 - 0.18 * Math.sin(c / 0.2 * Math.PI);
      else if (c < 0.75) P.y = 3.5 * Math.sin((c - 0.2) / 0.55 * Math.PI);
      else               P.squash = 1 - 0.1 * Math.sin((c - 0.75) / 0.25 * Math.PI);
      P.wing = 0.15 + 0.7 * Math.max(0, P.y / 3.5);
      P.tailx = -0.5 * P.y / 3.5;
      return P;
    }],
    walk: ['Walk', function (u, len, t, ctx) {
      var w = t * 7, P = { roll: 0.1 * Math.sin(w), y: 0.6 * Math.abs(Math.sin(w)),
        footL: Math.max(0, Math.sin(w)) * 1.2, footR: Math.max(0, -Math.sin(w)) * 1.2,
        ear: 0.25 * Math.sin(w), wing: 0.15 + 0.1 * Math.sin(w * 2), taily: 0.4 * Math.sin(w) };
      legWave(P, ctx, 0.25, 7, 0.15, t);
      return P;
    }],
    dance: ['Dance', function (u, len, t) {
      var b = t * 6;
      return { roll: 0.14 * Math.sin(b / 2), y: 0.5 * Math.abs(Math.sin(b)),
               hx: 0.15 * Math.max(0, Math.sin(b)), hz: -0.12 * Math.sin(b / 2),
               wing: 0.25 + 0.25 * Math.abs(Math.sin(b / 2)),
               footL: Math.max(0, Math.sin(b / 2)) * 0.8, footR: Math.max(0, -Math.sin(b / 2)) * 0.8 };
    }],
    wiggle: ['Wiggle legs', function (u, len, t, ctx) {
      var P = { y: 0.3 * Math.sin(t * 2), roll: 0.04 * Math.sin(t * 3.5) };
      legWave(P, ctx, 0.35, 7, 0.25, t);
      return P;
    }],
    swim: ['Swim', function (u, len, t, ctx) {
      var s = Math.sin(u * 3 - Math.PI / 2), P = { y: 1.2 * (s + 1) / 2 };
      for (var i = 0; i < ctx.legs; i++) {
        P['leg' + i + 'z'] = ctx.legSpread[i] * 0.45 * (0.5 - 0.5 * s);
        P['leg' + i + 'x'] = 0.15 * Math.sin(t * 3 + i);
      }
      return P;
    }],
    swish: ['Swish tail', function (u, len, t) {
      return { taily: 0.7 * Math.sin(t * 7), roll: 0.03 * Math.sin(t * 7) };
    }],
    tipHat: ['Tip hat', function (u) {
      var k = Math.sin(Math.min(1, u / 1.8) * Math.PI);
      return { hatY: 3 * k, hatTilt: -0.35 * k, y: 0.2 * Math.sin(u * 2) };
    }],
    spin: ['Spin', function (u, len, t) {
      return { yaw: Math.PI * 2 * smooth(u / len), y: 0.3 * Math.sin(t * 3) };
    }]
  };

  var DEFAULTS = { y: 0, roll: 0, yaw: 0, squash: 1, hx: 0, hy: 0, hz: 0, ear: 0, wing: 0.08,
                   tailx: 0, taily: 0, hatY: 0, hatTilt: 0, footL: 0, footR: 0 };

  function context(model) {
    var legs = model.parts.map(function (p, i) { return [p, i]; })
      .filter(function (e) { return e[0].role === 'leg'; })
      .sort(function (a, b) { return a[0].pivot[0] - b[0].pivot[0]; });
    var half = Math.max(1, (model.bounds.maxX - model.bounds.minX) / 2);
    return {
      legs: legs.length,
      legOrder: legs.map(function (e) { return e[1]; }),
      legSpread: legs.map(function (e) { return (e[0].pivot[0] - model.center) / half; })
    };
  }

  function full(P) { var o = {}; for (var k in DEFAULTS) o[k] = DEFAULTS[k]; for (k in P) o[k] = P[k]; return o; }

  function mixPose(a, b, k) {
    var o = {}, keys = {};
    for (var x in a) keys[x] = 1;
    for (x in b) keys[x] = 1;
    for (x in keys) {
      var va = x in a ? a[x] : (DEFAULTS[x] || 0), vb = x in b ? b[x] : (DEFAULTS[x] || 0);
      if (x === 'yaw') {                       // blend angles the short way round
        var d = Math.atan2(Math.sin(vb - va), Math.cos(vb - va));
        o[x] = va + d * k;
      } else o[x] = va + (vb - va) * k;
    }
    return o;
  }

  /* Pose at time t for a loop like [{motion:'think', seconds:4}, ...], crossfading EASE seconds. */
  PE.loopPose = function (loop, t, ctx, ease) {
    ease = ease == null ? 0.4 : ease;
    var items = (loop && loop.length ? loop : [{ motion: 'idle', seconds: 4 }]).filter(function (s) { return PE.MOTIONS[s.motion]; });
    if (!items.length) items = [{ motion: 'idle', seconds: 4 }];
    var total = items.reduce(function (a, s) { return a + Math.max(0.2, +s.seconds || 1); }, 0);
    var u = t % total, i = 0;
    while (u >= Math.max(0.2, +items[i].seconds || 1)) { u -= Math.max(0.2, +items[i].seconds || 1); i++; }
    var cur = items[i], nxt = items[(i + 1) % items.length];
    var len = Math.max(0.2, +cur.seconds || 1);
    var a = full(PE.MOTIONS[cur.motion][1](u, len, t, ctx));
    if (items.length === 1) return a;
    var b = full(PE.MOTIONS[nxt.motion][1](0, Math.max(0.2, +nxt.seconds || 1), t, ctx));
    return mixPose(a, b, smooth((u - (len - ease)) / ease));
  };

  PE.motionContext = context;

  /* One matrix per part (world <- part) for a pose. */
  PE.poseMatrices = function (model, P, ctx, yaw0) {
    var b = model.bounds, yc = -(b.minRow + b.maxRow) / 2, feet = -(b.maxRow + 0.5);
    var sq = P.squash == null ? 1 : P.squash;
    var root = M.mul(M.T(0, P.y || 0, 0), M.mul(M.RY((yaw0 || 0) + (P.yaw || 0)), M.mul(M.RZ(P.roll || 0),
               M.mul(M.T(0, feet - yc, 0), M.mul(M.S(1 + (1 - sq) * 0.6, sq, 1), M.T(-model.center, -feet, 0))))));
    var parts = model.parts, mats = new Array(parts.length);
    var headIdx = parts.findIndex(function (p) { return p.role === 'head'; });
    var headPivot = headIdx >= 0 ? parts[headIdx].pivot : null;
    var headM = headPivot ? M.mul(root, M.about(headPivot, M.mul(M.RY(P.hy || 0), M.mul(M.RX(P.hx || 0), M.RZ(P.hz || 0))))) : root;

    function own(p, i) {
      var pv = p.pivot, s = p.side || 1;
      switch (p.role) {
        case 'ear':  // big side ears swing front/back; tall ears on top tilt side to side
          return p.axis === 'z' ? M.about(pv, M.RZ(-s * 0.7 * (P.ear || 0))) : M.about(pv, M.RY(s * (P.ear || 0)));
        case 'wing': return M.about(pv, M.RZ(s * (P.wing || 0)));
        case 'tail': return M.about(pv, M.mul(M.RY(P.taily || 0), M.RX(P.tailx || 0)));
        case 'hat':  return M.mul(M.T(0, P.hatY || 0, 0), M.about(pv, M.RZ(P.hatTilt || 0)));
        case 'foot': return M.T(0, (p.side < 0 ? P.footL : P.footR) || 0, 0);
        case 'leg': {
          var k = ctx.legOrder.indexOf(i);
          return M.about(pv, M.mul(M.RZ(P['leg' + k + 'z'] || 0), M.RX(P['leg' + k + 'x'] || 0)));
        }
      }
      return null;
    }
    // a part follows the part it is attached to (head, hat, ...), then adds its own motion
    function matOf(i, depth) {
      if (mats[i]) return mats[i];
      var p = parts[i];
      if (p.role === 'head') return (mats[i] = headM);
      var base = p.attach >= 0 && p.attach !== i && depth < 8 ? matOf(p.attach, depth + 1) : root;
      var o = own(p, i);
      return (mats[i] = o ? M.mul(base, o) : base);
    }
    for (var i = 0; i < parts.length; i++) matOf(i, 0);
    return mats;
  };
})(window.PE = window.PE || {});
