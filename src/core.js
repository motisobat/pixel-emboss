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
    if (b.minX > b.maxX) b = { minX: 0, maxX: 0, minRow: 0, maxRow: 0, empty: true };
    return b;
  };

  /* A blank sprite of w x h pixels, as { w, h, px } plus a PNG data URL. */
  PE.blankImage = function (w, h) { return { w: w, h: h, px: new Array(w * h).fill(null) }; };
  PE.imageToDataUrl = function (image) {
    var c = document.createElement('canvas');
    c.width = image.w; c.height = image.h;
    var g = c.getContext('2d'), d = g.createImageData(image.w, image.h);
    image.px.forEach(function (col, i) {
      if (!col) return;
      d.data[i * 4] = parseInt(col.substr(1, 2), 16);
      d.data[i * 4 + 1] = parseInt(col.substr(3, 2), 16);
      d.data[i * 4 + 2] = parseInt(col.substr(5, 2), 16);
      d.data[i * 4 + 3] = 255;
    });
    g.putImageData(d, 0, 0);
    return c.toDataURL('image/png');
  };

  /*
   * Auto-rig: guess parts, roles, depth shapes, pivots, feature colours and a motion loop
   * from the drawing alone. Works from shape and colour, for typical front-view characters:
   *
   *   hat       a band at the top whose main colour is not the character's skin colour
   *   legs/feet the bottom rows where the outline splits into separate columns
   *             (2 pieces = feet, 3 or more = legs/tentacles)
   *   head/body split at the "neck", the narrowest row in the middle of the figure
   *   ears      pieces of the head sticking out sideways (3+ pixels beyond the chin's width)
   *   wings     pieces of the body sticking out sideways beyond the neck's width
   *   features  small interior colours on the head/body (eyes, glasses, nose) pop forward
   *
   * Returns { parts, assign, features, loop }.
   */
  PE.autoRig = function (image) {
    var w = image.w, h = image.h, px = image.px, n = w * h;
    var assign = px.map(function (c) { return c ? 0 : -1; });
    var bb = PE.bounds(image, null);
    var single = { parts: [PE.newPart('body', 'body', [(bb.minX + bb.maxX) / 2, bb.maxRow])], assign: assign,
                   features: {}, loop: [{ motion: 'idle', seconds: 3 }, { motion: 'hop', seconds: 2.4 }, { motion: 'spin', seconds: 2 }] };
    if (bb.empty) return single;
    function at(x, r) { return x >= 0 && r >= 0 && x < w && r < h ? px[r * w + x] : null; }
    function rowInfo(r) {
      var xs = [], runs = 0, prev = false, cols = {};
      for (var x = bb.minX; x <= bb.maxX; x++) {
        var c = at(x, r);
        if (c) { xs.push(x); cols[c] = (cols[c] || 0) + 1; if (!prev) runs++; }
        prev = !!c;
      }
      var main = Object.keys(cols).sort(function (a, b) { return cols[b] - cols[a]; })[0];
      return { xs: xs, runs: runs, min: xs.length ? xs[0] : 0, max: xs.length ? xs[xs.length - 1] : -1, main: main, count: xs.length };
    }
    var rows = {};
    for (var r = bb.minRow; r <= bb.maxRow; r++) rows[r] = rowInfo(r);

    var height = bb.maxRow - bb.minRow + 1;
    function rgb(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
    function near(a, b) { var x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 35; }
    // colours of the lower half of the figure (body, legs): a hat is made of colours not found there
    var lower = {};
    for (r = bb.minRow + Math.floor(height / 2); r <= bb.maxRow; r++) rows[r].xs.forEach(function (x) { lower[at(x, r)] = 1; });
    var lowerCols = Object.keys(lower);
    function inLower(c) { return lowerCols.some(function (l) { return near(c, l); }); }

    // --- hat: top band whose main colour does not appear in the lower half
    var hatEnd = bb.minRow - 1;
    for (r = bb.minRow; r <= bb.maxRow && rows[r].main && !inLower(rows[r].main); r++) hatEnd = r;
    if (hatEnd - bb.minRow + 1 < 2 || hatEnd - bb.minRow + 1 > height * 0.45 || hatEnd >= bb.maxRow - 2) hatEnd = bb.minRow - 1;

    // --- tall ears on top (bunny, cat): top rows where the outline splits into 2+ pieces
    var topEnd = bb.minRow - 1;
    if (hatEnd < bb.minRow) {
      for (r = bb.minRow; r <= bb.maxRow && rows[r].runs >= 2; r++) topEnd = r;
      if (topEnd - bb.minRow + 1 < 2 || topEnd - bb.minRow + 1 > height * 0.45) topEnd = bb.minRow - 1;
      // only narrow pieces count as tall ears (big floppy side ears also start as two pieces at the top)
      var widestSpan = 0, widestRun = 0;
      for (r = bb.minRow; r <= bb.maxRow; r++) widestSpan = Math.max(widestSpan, rows[r].max - rows[r].min + 1);
      for (r = bb.minRow; r <= topEnd; r++) {
        var run = 0;
        for (var x2 = bb.minX; x2 <= bb.maxX + 1; x2++) { if (at(x2, r)) run++; else { widestRun = Math.max(widestRun, run); run = 0; } }
      }
      if (widestRun > widestSpan * 0.3) topEnd = bb.minRow - 1;
    }

    // --- legs/feet: bottom rows where the outline splits into 2+ pieces
    var legStart = bb.maxRow + 1;
    for (r = bb.maxRow; r > Math.max(hatEnd, topEnd) + 2 && rows[r].runs >= 2; r--) legStart = r;
    if (bb.maxRow - legStart + 1 > height * 0.4) legStart = bb.maxRow + 1;

    // --- neck: narrowest row between 30% and 80% of the height (below the hat, above the legs)
    var coreTop = Math.max(hatEnd, topEnd) + 1, coreBot = legStart - 1, neck = -1;
    if (coreBot - coreTop >= 4) {
      var widest = 0, bestW = 1e9;
      for (r = coreTop; r <= coreBot; r++) {
        var span = rows[r].max - rows[r].min + 1;
        var frac = (r - bb.minRow) / height;
        if (frac >= 0.3 && frac <= 0.8 && r > coreTop + 1 && r < coreBot && span < bestW && span < widest * 0.85) { bestW = span; neck = r; }
        widest = Math.max(widest, span);
      }
    }

    var parts = [], names = {};
    function add(name, role, mode, pivot, depth, attach) {
      var p = PE.newPart(name, role, pivot);
      p.depth.mode = mode;
      for (var k in depth) p.depth[k] = depth[k];
      p.attach = attach || '';
      p.pivotSet = true;
      names[name] = parts.length;
      parts.push(p);
      return parts.length - 1;
    }
    var cx = (bb.minX + bb.maxX) / 2;
    var body = add('body', 'body', neck >= 0 ? 'round' : 'dome', [cx, coreBot + 0.5],
                   neck >= 0 ? { base: 1, bulge: 3 } : { base: 2, scale: 0.75 });
    var head = -1;
    if (neck >= 0) head = add('head', 'head', 'round', [cx, neck - 0.5],
                              { base: 2, bulge: Math.max(1, Math.min(4, Math.floor((rows[neck - 1].max - rows[neck - 1].min + 1) / 4))) });
    for (var i = 0; i < n; i++) {
      if (!px[i]) continue;
      var row = (i / w) | 0;
      if (row >= coreTop && row <= coreBot) assign[i] = head >= 0 && row < neck ? head : body;
    }

    // --- hat (main hat colour as a dome) + side decorations in other colours (horns...)
    if (hatEnd >= coreTop - 1 && hatEnd >= bb.minRow) {
      var hatCols = {};
      for (r = bb.minRow; r <= hatEnd; r++) rows[r].xs.forEach(function (x) { var c = at(x, r); hatCols[c] = (hatCols[c] || 0) + 1; });
      var hatMain = Object.keys(hatCols).sort(function (a, b) { return hatCols[b] - hatCols[a]; })[0];
      var hmin = 1e9, hmax = -1;
      for (r = bb.minRow; r <= hatEnd; r++) rows[r].xs.forEach(function (x) { if (at(x, r) === hatMain) { hmin = Math.min(hmin, x); hmax = Math.max(hmax, x); } });
      var hat = add('hat', 'hat', 'dome', [hmin + 0.5, hatEnd], { base: 1, scale: 1 }, head >= 0 ? 'head' : '');
      var decor = -1;
      for (r = bb.minRow; r <= hatEnd; r++) rows[r].xs.forEach(function (x) {
        var k = r * w + x;
        if (px[k] !== hatMain && (x < hmin || x > hmax)) {
          if (decor < 0) decor = add('hat decor', 'other', 'flat', [hmin + 0.5, hatEnd], { thick: 2, offset: -1 }, 'hat');
          assign[k] = decor;
        } else assign[k] = hat;
      });
    }

    // --- tall ears: each piece of the top band, tilting from its base
    if (topEnd >= bb.minRow) {
      var seenTop = {}, earPieces = [];
      for (r = bb.minRow; r <= topEnd; r++) rows[r].xs.forEach(function (x) {
        var k0 = r * w + x;
        if (seenTop[k0]) return;
        var stack = [k0], cells = [];
        seenTop[k0] = 1;
        while (stack.length) {
          var k = stack.pop(); cells.push(k);
          var kx = k % w, kr = (k / w) | 0;
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
            var nx = kx + d[0], nr = kr + d[1];
            if (nr < bb.minRow || nr > topEnd || !at(nx, nr)) return;
            var nk = nr * w + nx;
            if (!seenTop[nk]) { seenTop[nk] = 1; stack.push(nk); }
          });
        }
        earPieces.push(cells);
      });
      earPieces.sort(function (a, b) { return (a[0] % w) - (b[0] % w); });
      earPieces.forEach(function (cells, j) {
        var base = cells.filter(function (k) { return ((k / w) | 0) === topEnd; }).map(function (k) { return k % w; });
        if (!base.length) base = cells.map(function (k) { return k % w; });
        var bx = (Math.min.apply(null, base) + Math.max.apply(null, base)) / 2;
        var name = earPieces.length === 2 ? (j === 0 ? 'ear L' : 'ear R') : 'ear ' + (j + 1);
        var pi = add(name, 'ear', 'flat', [bx, topEnd + 0.5], { thick: 2, offset: -1 });
        parts[pi].axis = 'z';
        cells.forEach(function (k) { assign[k] = pi; });
      });
    }

    // --- legs / feet: connected pieces of the bottom band
    if (legStart <= bb.maxRow) {
      var comp = new Int16Array(n).fill(-1), pieces = [];
      for (r = legStart; r <= bb.maxRow; r++) rows[r].xs.forEach(function (x) {
        var k0 = r * w + x;
        if (comp[k0] >= 0) return;
        var id = pieces.length, stack = [k0], cells = [];
        comp[k0] = id;
        while (stack.length) {
          var k = stack.pop(); cells.push(k);
          var kx = k % w, kr = (k / w) | 0;
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
            var nx = kx + d[0], nr = kr + d[1];
            if (nr < legStart || nr > bb.maxRow || !at(nx, nr)) return;
            var nk = nr * w + nx;
            if (comp[nk] < 0) { comp[nk] = id; stack.push(nk); }
          });
        }
        pieces.push(cells);
      });
      var isFeet = pieces.length === 2;
      pieces.sort(function (a, b) { return (a[0] % w) - (b[0] % w); });
      pieces.forEach(function (cells, j) {
        var xs = cells.map(function (k) { return k % w; });
        // the column the piece hangs from: where it touches the band's top row, else its middle
        var topXs = cells.filter(function (k) { return ((k / w) | 0) === legStart; }).map(function (k) { return k % w; });
        var px0 = (topXs.length ? (Math.min.apply(null, topXs) + Math.max.apply(null, topXs)) : (Math.min.apply(null, xs) + Math.max.apply(null, xs))) / 2;
        var name = isFeet ? (j === 0 ? 'foot L' : 'foot R') : 'leg ' + (j + 1);
        var pi = add(name, isFeet ? 'foot' : 'leg', 'flat', [px0, legStart - 0.5], isFeet ? { thick: 4, offset: -1 } : { thick: 2, offset: -1 });
        cells.forEach(function (k) { assign[k] = pi; });
      });
    }

    // --- side pieces: ears on the head, wings on the body
    function sidePieces(partIdx, fromRow, toRow, refRow, role, minOut, minCells) {
      if (partIdx < 0 || refRow < 0) return;
      var lo = rows[refRow].min, hi = rows[refRow].max;
      [-1, 1].forEach(function (side) {
        var cells = [], out = 0;
        for (var rr = fromRow; rr <= toRow; rr++) rows[rr].xs.forEach(function (x) {
          var k = rr * w + x;
          if (assign[k] !== partIdx) return;
          if (side < 0 && x < lo) { cells.push(k); out = Math.max(out, lo - x); }
          if (side > 0 && x > hi) { cells.push(k); out = Math.max(out, x - hi); }
        });
        if (cells.length < minCells || out < minOut) return;
        var rowsOf = cells.map(function (k) { return (k / w) | 0; });
        var top = Math.min.apply(null, rowsOf), bot = Math.max.apply(null, rowsOf);
        var name = (role === 'ear' ? 'ear ' : 'wing ') + (side < 0 ? 'L' : 'R');
        var pivot = role === 'ear' ? [side < 0 ? lo - 0.5 : hi + 0.5, (top + bot) / 2] : [side < 0 ? lo - 0.5 : hi + 0.5, top - 0.5];
        var pi = add(name, role, 'flat', pivot, role === 'ear' ? { thick: 2, offset: -1 } : { thick: 3, offset: -1 });
        cells.forEach(function (k) { assign[k] = pi; });
      });
    }
    if (head >= 0) {
      sidePieces(head, coreTop, neck - 1, neck - 1, 'ear', 3, 6);
      sidePieces(body, neck, coreBot, neck, 'wing', 1, 3);
    }

    // --- features: interior colours of head/body that are not their main colour
    var features = {};
    [head, body].forEach(function (pi) {
      if (pi < 0) return;
      var cols = {}, edge = {}, total = 0;
      for (var k = 0; k < n; k++) {
        if (assign[k] !== pi) continue;
        total++;
        var c = px[k], kx = k % w, kr = (k / w) | 0;
        cols[c] = (cols[c] || 0) + 1;
        var onEdge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(function (d) {
          var nx = kx + d[0], nr = kr + d[1];
          return nx < 0 || nr < 0 || nx >= w || nr >= h || assign[nr * w + nx] !== pi;
        });
        if (onEdge) edge[c] = true;
      }
      var main = Object.keys(cols).sort(function (a, b) { return cols[b] - cols[a]; })[0];
      Object.keys(cols).forEach(function (c) {
        if (c !== main && !edge[c] && cols[c] <= total * 0.35) features[c] = cols[c] <= 4 ? 2 : 1;
      });
    });

    // --- a motion loop that shows off the parts it found
    var has = {};
    parts.forEach(function (p) { has[p.role] = (has[p.role] || 0) + 1; });
    var loop = [];
    if (has.ear) loop.push({ motion: 'think', seconds: 3.5 }, { motion: 'flapEars', seconds: 2.4 });
    if (has.wing) loop.push({ motion: 'flapWings', seconds: 2.4 }, { motion: 'hop', seconds: 2.7 });
    if (has.leg) loop.push({ motion: 'swim', seconds: 2.4 }, { motion: 'wiggle', seconds: 2.6 });
    if (has.hat) loop.push({ motion: 'tipHat', seconds: 2.2 });
    if (has.foot && loop.length < 3) loop.push({ motion: 'hop', seconds: 2.4 });
    if (!loop.length && has.foot) loop.push({ motion: 'walk', seconds: 3 });
    if (!loop.length && has.head) loop.push({ motion: 'look', seconds: 3.5 }, { motion: 'hop', seconds: 2.4 });
    if (loop.length < 2) loop.push({ motion: 'hop', seconds: 2.4 }, { motion: 'spin', seconds: 2 });
    loop = loop.filter(function (s, k) { return loop.findIndex(function (o) { return o.motion === s.motion; }) === k; });
    if (loop.length > 3) loop = loop.slice(0, 2).concat(loop.slice(-1));   // keep it short: first two + the last

    return { parts: parts, assign: assign, features: features, loop: loop };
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
        return { name: p.name, role: p.role, attach: attachOf(project, k), pivot: [p.pivot[0], -p.pivot[1], 0], side: side, axis: p.axis || '' };
      }),
      bounds: bb,
      center: cx,
      loop: project.loop,
      say: project.say,
      view: project.view
    };
  };
})(window.PE = window.PE || {});
