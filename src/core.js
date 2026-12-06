/*
 * pixel-emboss core: turn a front-view pixel drawing into a 3D voxel model.
 *
 * Every opaque pixel becomes a column of cubes running front-to-back. How deep the
 * column goes depends on the part the pixel belongs to:
 *
 *   round  half-depth = base + min(distance to the part's edge, bulge)
 *          -> soft pillowy shapes (heads, bodies)
 *   dome   each row is a disc seen from above: half-depth = scale * sqrt(r^2 - dx^2)
 *          -> hats, domes, round bodies
 *   flat   a slab `thick` cubes deep starting at `offset`
 *          -> ears, wings, horns, tentacles, things that hang in front
 *
 * "Feature" colours (eyes, glasses, nose...) stick out `pop` extra cubes at the front
 * only. The front of the model is always the drawing pixel for pixel.
 */
(function (PE) {
  'use strict';

  PE.ROLES = ['body', 'head', 'ear', 'wing', 'leg', 'foot', 'tail', 'hat', 'other'];
  PE.HEAD_ATTACHED = { ear: true, hat: true };

  /* Read an <img>/<canvas> into { w, h, px[] } where px[i] is '#rrggbb' or null. */
  PE.readImage = function (img) {
    var c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    var g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    var d = g.getImageData(0, 0, c.width, c.height).data;
    var px = new Array(c.width * c.height);
    for (var i = 0; i < px.length; i++) {
      px[i] = d[i * 4 + 3] < 128 ? null :
        '#' + [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]].map(function (v) { return (v < 16 ? '0' : '') + v.toString(16); }).join('');
    }
    return { w: c.width, h: c.height, px: px };
  };

  /* A fresh project for an image: every pixel in one round "body" part. */
  PE.newProject = function (name, dataUrl, image) {
    var assign = image.px.map(function (c) { return c ? 0 : -1; });
    var bb = PE.bounds(image, assign);
    return {
      version: 1,
      name: name || 'character',
      image: dataUrl,
      parts: [PE.newPart('body', 'body', [(bb.minX + bb.maxX) / 2, bb.maxRow])],
      assign: assign,
      features: {},
      loop: [{ motion: 'idle', seconds: 4 }],
      say: '',
      view: { yaw: -0.35, pitch: 0.18 }
    };
  };

  PE.newPart = function (name, role, pivot) {
    return { name: name, role: role || 'other', attach: '',
             depth: { mode: 'round', base: 2, bulge: 3, scale: 0.8, thick: 2, offset: -1 },
             pivot: pivot || [0, 0] };
  };

  PE.bounds = function (image, assign) {
    var b = { minX: 1e9, maxX: -1e9, minRow: 1e9, maxRow: -1e9 };
    for (var i = 0; i < image.px.length; i++) {
      if (!image.px[i] || (assign && assign[i] < 0)) continue;
      var x = i % image.w, r = (i / image.w) | 0;
      if (x < b.minX) b.minX = x; if (x > b.maxX) b.maxX = x;
      if (r < b.minRow) b.minRow = r; if (r > b.maxRow) b.maxRow = r;
    }
    return b;
  };

  /* Which part a head-attached role hangs from: explicit attach, else head if one exists. */
  function attachOf(project, i) {
    var p = project.parts[i];
    if (p.role === 'body' || p.role === 'head') return -1;
    if (p.attach) {
      var k = project.parts.findIndex(function (q) { return q.name === p.attach; });
      if (k >= 0 && k !== i) return k;
    }
    if (PE.HEAD_ATTACHED[p.role]) {
      var h = project.parts.findIndex(function (q) { return q.role === 'head'; });
      if (h >= 0) return h;
    }
    return -1;
  }

  /* Build the voxel model. */
  PE.emboss = function (project, image) {
    var w = image.w, h = image.h, px = image.px, assign = project.assign;
    var parts = project.parts, n = w * h;
    var features = project.features || {};

    // distance from each pixel to the edge of its part (4-neighbour BFS)
    var dist = new Int16Array(n).fill(-1), q = [];
    function partAt(x, r) { return (x < 0 || r < 0 || x >= w || r >= h) ? -1 : (px[r * w + x] ? assign[r * w + x] : -1); }
    for (var i = 0; i < n; i++) {
      if (!px[i] || assign[i] < 0) continue;
      var x = i % w, r = (i / w) | 0, p = assign[i];
      if (partAt(x + 1, r) !== p || partAt(x - 1, r) !== p || partAt(x, r + 1) !== p || partAt(x, r - 1) !== p) {
        dist[i] = 0; q.push(i);
      }
    }
    for (var qi = 0; qi < q.length; qi++) {
      var j = q[qi], jx = j % w, jr = (j / w) | 0;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var nx = jx + d[0], nr = jr + d[1];
        if (partAt(nx, nr) === assign[j]) {
          var k = nr * w + nx;
          if (dist[k] < 0) { dist[k] = dist[j] + 1; q.push(k); }
        }
      });
    }

    // per part: centre column, half-width per row (for dome), main colour (for the back)
    var info = parts.map(function () { return { minX: 1e9, maxX: -1e9, rows: {}, colors: {} }; });
    for (i = 0; i < n; i++) {
      if (!px[i] || assign[i] < 0 || !parts[assign[i]]) continue;
      var I = info[assign[i]], ix = i % w, ir = (i / w) | 0;
      if (ix < I.minX) I.minX = ix; if (ix > I.maxX) I.maxX = ix;
      (I.rows[ir] = I.rows[ir] || []).push(ix);
      if (!features[px[i]]) I.colors[px[i]] = (I.colors[px[i]] || 0) + 1;
    }
    info.forEach(function (I) {
      I.cx = (I.minX + I.maxX) / 2;
      I.main = Object.keys(I.colors).sort(function (a, b) { return I.colors[b] - I.colors[a]; })[0] || '#888888';
      I.rowR = {};
      Object.keys(I.rows).forEach(function (r) {
        var xs = I.rows[r];
        I.rowR[r] = Math.max.apply(null, xs.map(function (x) { return Math.abs(x - I.cx) + 0.5; }));
      });
    });

    var palette = [], palIndex = {};
    function ci(c) { if (!(c in palIndex)) { palIndex[c] = palette.length; palette.push(c); } return palIndex[c]; }

    var voxels = [];
    for (i = 0; i < n; i++) {
      if (!px[i] || assign[i] < 0 || !parts[assign[i]]) continue;
      var pi = assign[i], part = parts[pi], D = part.depth, I2 = info[pi];
      var vx = i % w, row = (i / w) | 0, lo, hi;
      if (D.mode === 'flat') {
        lo = D.offset; hi = D.offset + Math.max(1, D.thick) - 1;
      } else if (D.mode === 'dome') {
        var R = I2.rowR[row], dx = vx - I2.cx;
        var half = Math.max(D.base, Math.round(D.scale * Math.sqrt(Math.max(0, R * R - dx * dx))));
        lo = -half; hi = half;
      } else {
        var hr = D.base + Math.min(dist[i], D.bulge);
        lo = -hr; hi = hr;
      }
      var pop = features[px[i]] || 0;
      hi += pop;
      for (var z = lo; z <= hi; z++) {
        var front = z > 0 || z === hi;
        var col = front && (pop === 0 || z >= hi - pop) ? px[i] : (pop ? I2.main : (front ? px[i] : (part.back || px[i])));
        voxels.push([vx, -row, z, ci(col), pi]);
      }
    }

    var bb = PE.bounds(image, assign);
    var cx = (bb.minX + bb.maxX) / 2;
    return {
      name: project.name,
      palette: palette,
      voxels: voxels,
      parts: parts.map(function (p, k) {
        var side = p.pivot[0] < cx - 0.5 ? -1 : p.pivot[0] > cx + 0.5 ? 1 : 0;
        return { name: p.name, role: p.role, attach: attachOf(project, k), pivot: [p.pivot[0], -p.pivot[1], 0], side: side };
      }),
      bounds: bb,
      center: cx,
      loop: project.loop,
      say: project.say,
      view: project.view
    };
  };
})(window.PE = window.PE || {});
