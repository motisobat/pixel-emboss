/*
 * pixel-emboss renderer: draws a voxel model on a plain 2D canvas (no WebGL needed).
 * Only cube faces that touch another part or empty space are kept; each frame they are
 * transformed by their part's matrix, back-face culled, depth-sorted and painted.
 */
(function (PE) {
  'use strict';

  // ---- 3x4 affine matrices (row-major) ---------------------------------------
  var M = PE.mat = {
    mul: function (a, b) {
      return [
        a[0]*b[0]+a[1]*b[4]+a[2]*b[8], a[0]*b[1]+a[1]*b[5]+a[2]*b[9], a[0]*b[2]+a[1]*b[6]+a[2]*b[10], a[0]*b[3]+a[1]*b[7]+a[2]*b[11]+a[3],
        a[4]*b[0]+a[5]*b[4]+a[6]*b[8], a[4]*b[1]+a[5]*b[5]+a[6]*b[9], a[4]*b[2]+a[5]*b[6]+a[6]*b[10], a[4]*b[3]+a[5]*b[7]+a[6]*b[11]+a[7],
        a[8]*b[0]+a[9]*b[4]+a[10]*b[8], a[8]*b[1]+a[9]*b[5]+a[10]*b[9], a[8]*b[2]+a[9]*b[6]+a[10]*b[10], a[8]*b[3]+a[9]*b[7]+a[10]*b[11]+a[11]];
    },
    T: function (x, y, z) { return [1,0,0,x, 0,1,0,y, 0,0,1,z]; },
    S: function (x, y, z) { return [x,0,0,0, 0,y,0,0, 0,0,z,0]; },
    RX: function (r) { var c = Math.cos(r), s = Math.sin(r); return [1,0,0,0, 0,c,-s,0, 0,s,c,0]; },
    RY: function (r) { var c = Math.cos(r), s = Math.sin(r); return [c,0,s,0, 0,1,0,0, -s,0,c,0]; },
    RZ: function (r) { var c = Math.cos(r), s = Math.sin(r); return [c,-s,0,0, s,c,0,0, 0,0,1,0]; },
    about: function (p, R) { return M.mul(M.T(p[0], p[1], p[2]), M.mul(R, M.T(-p[0], -p[1], -p[2]))); },
    ap: function (m, p) { return [m[0]*p[0]+m[1]*p[1]+m[2]*p[2]+m[3], m[4]*p[0]+m[5]*p[1]+m[6]*p[2]+m[7], m[8]*p[0]+m[9]*p[1]+m[10]*p[2]+m[11]]; },
    apn: function (m, p) { return [m[0]*p[0]+m[1]*p[1]+m[2]*p[2], m[4]*p[0]+m[5]*p[1]+m[6]*p[2], m[8]*p[0]+m[9]*p[1]+m[10]*p[2]]; }
  };

  var DIRS = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  var LIGHT = (function () { var l = [-0.45, 0.7, 0.55], m = Math.hypot(l[0], l[1], l[2]); return l.map(function (x) { return x / m; }); })();

  PE.buildFaces = function (model) {
    var owner = new Map();
    model.voxels.forEach(function (v) { owner.set(v[0] + ',' + v[1] + ',' + v[2], v[4]); });
    var rgb = model.palette.map(function (h) { return h.match(/\w\w/g).map(function (x) { return parseInt(x, 16); }); });
    var faces = [];
    model.voxels.forEach(function (v) {
      DIRS.forEach(function (n) {
        if (owner.get((v[0] + n[0]) + ',' + (v[1] + n[1]) + ',' + (v[2] + n[2])) === v[4]) return;
        var a = n[0] ? [0,1,0] : [1,0,0], b = n[2] ? [0,1,0] : [0,0,1];
        var cen = [v[0] + n[0] / 2, v[1] + n[1] / 2, v[2] + n[2] / 2];
        var pts = [[-1,-1],[1,-1],[1,1],[-1,1]].map(function (uv) {
          return [cen[0] + (a[0]*uv[0] + b[0]*uv[1]) / 2, cen[1] + (a[1]*uv[0] + b[1]*uv[1]) / 2, cen[2] + (a[2]*uv[0] + b[2]*uv[1]) / 2];
        });
        faces.push({ part: v[4], n: n, cen: cen, pts: pts, rgb: rgb[v[3]] });
      });
    });
    return faces;
  };

  /*
   * renderer(canvas, model) -> { draw(mats, pitch, lift) }
   * The model is fitted to the canvas with room above it for jumps; its feet stand on
   * a soft ground shadow near the bottom. `mats` holds one matrix per part (world <- part).
   */
  PE.renderer = function (cv, model) {
    var g = cv.getContext('2d');
    var faces = PE.buildFaces(model);
    var b = model.bounds;
    var wUnits = b.maxX - b.minX + 1, hUnits = b.maxRow - b.minRow + 1;

    function size() {
      var r = cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.round(r.width * d), h = Math.round(r.height * d);
      if (w && h && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; }
    }

    function draw(mats, pitch, lift) {
      size();
      var W = cv.width, H = cv.height;
      if (!W || !H) return;
      var s = Math.min(W / (wUnits + 8), H / (hUnits + 9));
      var ground = H - 2.5 * s;                 // screen y of the feet
      var ox = W / 2, oy = ground - (hUnits / 2) * s;
      var view = M.RX(pitch);
      var list = [];
      for (var i = 0; i < faces.length; i++) {
        var f = faces[i], m = mats[f.part], vm = M.mul(view, m);
        if (M.apn(vm, f.n)[2] <= 0) continue;
        var nw = M.apn(m, f.n), len = Math.hypot(nw[0], nw[1], nw[2]) || 1;
        var lit = 0.55 + 0.45 * Math.max(0, (nw[0]*LIGHT[0] + nw[1]*LIGHT[1] + nw[2]*LIGHT[2]) / len);
        list.push([M.ap(vm, f.cen)[2], f.pts.map(function (q) { return M.ap(vm, q); }),
          'rgb(' + Math.round(f.rgb[0] * lit) + ',' + Math.round(f.rgb[1] * lit) + ',' + Math.round(f.rgb[2] * lit) + ')']);
      }
      list.sort(function (a, c) { return a[0] - c[0]; });
      g.clearRect(0, 0, W, H);
      var shrink = 1 - Math.min(0.4, (lift || 0) / 10);
      g.fillStyle = 'rgba(0,0,0,.14)';
      g.beginPath();
      g.ellipse(ox, ground + 0.6 * s, (wUnits / 2 + 1) * s * shrink, Math.max(1, 1.6 * s * shrink), 0, 0, 7);
      g.fill();
      g.lineWidth = 1;
      for (i = 0; i < list.length; i++) {
        var p = list[i][1];
        g.fillStyle = g.strokeStyle = list[i][2];
        g.beginPath();
        g.moveTo(ox + p[0][0] * s, oy - p[0][1] * s);
        for (var k = 1; k < 4; k++) g.lineTo(ox + p[k][0] * s, oy - p[k][1] * s);
        g.closePath(); g.fill(); g.stroke();
      }
    }
    return { draw: draw };
  };
})(window.PE = window.PE || {});
