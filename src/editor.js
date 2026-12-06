/* pixel-emboss editor: paint parts onto a sprite, preview the 3D model, build a motion loop, export. */
(function (PE) {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var state = { project: null, image: null, model: null, sel: 0, tool: 'paint', showParts: true,
                previewMode: { loop: true, motion: null }, view: { yaw: -0.35, pitch: 0.18 } };
  var paint = $('paint'), pg = paint.getContext('2d');

  function partColor(i) { return 'hsl(' + ((i * 67 + 200) % 360) + ',75%,55%)'; }
  function slug(s) { return (s || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'character'; }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function loadImg(url) {
    return new Promise(function (ok, bad) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = bad; i.src = url; });
  }

  // ------------------------------------------------------------ project in / out
  function setProject(project) {
    return loadImg(project.image).then(function (img) {
      var image = PE.readImage(img);
      if (image.w * image.h > 128 * 128) { alert('Please use a sprite of 128 x 128 pixels or less.'); return; }
      if (!project.assign || project.assign.length !== image.px.length) project.assign = image.px.map(function (c) { return c ? 0 : -1; });
      project.parts.forEach(function (p) { p.depth = Object.assign(PE.newPart().depth, p.depth || {}); });
      state.project = project; state.image = image; state.sel = 0;
      state.view = Object.assign({ yaw: -0.35, pitch: 0.18 }, project.view || {});
      $('name').value = project.name || '';
      $('say').value = project.say || '';
      $('dropHint').hidden = true;
      renderAll();
    });
  }

  function openPng(file) {
    var r = new FileReader();
    r.onload = function () {
      loadImg(r.result).then(function (img) {
        var image = PE.readImage(img);
        setProject(PE.newProject(file.name.replace(/\.[a-z]+$/i, ''), r.result, image));
      });
    };
    r.readAsDataURL(file);
  }

  $('png').addEventListener('change', function (e) { if (e.target.files[0]) openPng(e.target.files[0]); e.target.value = ''; });
  $('proj').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    f.text().then(function (t) { setProject(JSON.parse(t)); }).catch(function () { alert('That file is not a pixel-emboss project.'); });
    e.target.value = '';
  });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) {
    e.preventDefault();
    var f = e.dataTransfer.files[0];
    if (!f) return;
    if (/json/.test(f.type) || /\.json$/i.test(f.name)) f.text().then(function (t) { setProject(JSON.parse(t)); });
    else openPng(f);
  });

  var ex = window.PE_EXAMPLES || {};
  Object.keys(ex).forEach(function (k) {
    var o = document.createElement('option'); o.value = k; o.textContent = ex[k].name; $('example').appendChild(o);
  });
  $('example').addEventListener('change', function (e) {
    if (ex[e.target.value]) setProject(JSON.parse(JSON.stringify(ex[e.target.value])));
  });
  $('name').addEventListener('input', function (e) { if (state.project) { state.project.name = e.target.value; updateEmbed(); } });
  $('say').addEventListener('input', function (e) { if (state.project) { state.project.say = e.target.value; rebuild(); } });

  // ------------------------------------------------------------ paint canvas
  function geom() {
    var im = state.image, z = Math.floor(512 / Math.max(im.w, im.h));
    return { z: z, ox: Math.floor((512 - im.w * z) / 2), oy: Math.floor((512 - im.h * z) / 2) };
  }
  function drawPaint() {
    pg.clearRect(0, 0, 512, 512);
    if (!state.image) return;
    var im = state.image, G = geom(), z = G.z, a = state.project.assign;
    pg.fillStyle = 'rgba(128,128,128,.12)';
    for (var y = 0; y < im.h; y++) for (var x = (y % 2); x < im.w; x += 2) pg.fillRect(G.ox + x * z, G.oy + y * z, z, z);
    for (var i = 0; i < im.px.length; i++) {
      if (!im.px[i]) continue;
      var px = G.ox + (i % im.w) * z, py = G.oy + ((i / im.w) | 0) * z;
      pg.fillStyle = im.px[i]; pg.fillRect(px, py, z, z);
      if (state.showParts && a[i] >= 0) {
        pg.globalAlpha = a[i] === state.sel ? 0.55 : 0.3;
        pg.fillStyle = partColor(a[i]); pg.fillRect(px, py, z, z);
        pg.globalAlpha = 1;
      }
    }
    state.project.parts.forEach(function (p, k) {
      var cx = G.ox + (p.pivot[0] + 0.5) * z, cy = G.oy + (p.pivot[1] + 0.5) * z, r = Math.max(5, z * 0.6);
      pg.strokeStyle = '#000'; pg.lineWidth = 4;
      pg.beginPath(); pg.moveTo(cx - r, cy); pg.lineTo(cx + r, cy); pg.moveTo(cx, cy - r); pg.lineTo(cx, cy + r); pg.stroke();
      pg.strokeStyle = k === state.sel ? '#fff' : partColor(k); pg.lineWidth = 2; pg.stroke();
    });
  }
  function pixelAt(e, half) {
    var r = paint.getBoundingClientRect(), G = geom();
    var fx = ((e.clientX - r.left) / r.width * 512 - G.ox) / G.z, fy = ((e.clientY - r.top) / r.height * 512 - G.oy) / G.z;
    if (half) return [Math.round(fx * 2) / 2 - 0.5, Math.round(fy * 2) / 2 - 0.5];
    return [Math.floor(fx), Math.floor(fy)];
  }
  var painting = false;
  function paintAt(e) {
    var im = state.image; if (!im) return;
    var p = pixelAt(e, state.tool === 'pivot'), x = p[0], y = p[1];
    if (state.tool === 'pivot') {
      state.project.parts[state.sel].pivot = [x, y];
      state.project.parts[state.sel].pivotSet = true;
      renderAll(); return;
    }
    if (x < 0 || y < 0 || x >= im.w || y >= im.h) return;
    var i = y * im.w + x, a = state.project.assign;
    if (!im.px[i]) return;
    if (state.tool === 'fill') {           // flood the connected pixels of this colour
      var col = im.px[i], stack = [i], seen = {};
      while (stack.length) {
        var k = stack.pop(); if (seen[k]) continue; seen[k] = 1;
        if (im.px[k] !== col) continue;
        a[k] = state.sel;
        var kx = k % im.w;
        if (kx > 0) stack.push(k - 1); if (kx < im.w - 1) stack.push(k + 1);
        if (k >= im.w) stack.push(k - im.w); if (k < im.px.length - im.w) stack.push(k + im.w);
      }
    } else {
      if (a[i] === state.sel) return;
      a[i] = state.sel;
    }
    autoPivot(state.sel);
    drawPaint(); scheduleRebuild();
  }
  paint.addEventListener('pointerdown', function (e) { painting = state.tool === 'paint'; paint.setPointerCapture(e.pointerId); paintAt(e); });
  paint.addEventListener('pointermove', function (e) { if (painting) paintAt(e); });
  paint.addEventListener('pointerup', function () { painting = false; });
  document.querySelectorAll('[data-tool]').forEach(function (b) {
    b.addEventListener('click', function () {
      state.tool = b.dataset.tool;
      document.querySelectorAll('[data-tool]').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
  });
  $('showParts').addEventListener('change', function (e) { state.showParts = e.target.checked; drawPaint(); });

  /* Until the user sets a pivot, place it where the part joins the rest: the middle of its top edge
     (ears, wings, legs, tails hang from the top) or its bottom centre (head, body, hat). */
  function autoPivot(k) {
    var p = state.project.parts[k]; if (p.pivotSet) return;
    var im = state.image, a = state.project.assign, xs = [], top = 1e9, bot = -1;
    for (var i = 0; i < a.length; i++) if (a[i] === k && im.px[i]) { var y = (i / im.w) | 0; xs.push(i % im.w); if (y < top) top = y; if (y > bot) bot = y; }
    if (!xs.length) return;
    var cx = (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2;
    p.pivot = /^(ear|wing|leg|tail)$/.test(p.role) ? [cx, top] : [cx, bot];
  }

  // ------------------------------------------------------------ parts panel
  function renderParts() {
    var ul = $('parts'); ul.innerHTML = '';
    state.project.parts.forEach(function (p, k) {
      var li = document.createElement('li');
      li.className = k === state.sel ? 'on' : '';
      li.innerHTML = '<span class="sw"></span><span></span><span class="role"></span>';
      li.children[0].style.background = partColor(k);
      li.children[1].textContent = p.name;
      li.children[2].textContent = p.role;
      li.addEventListener('click', function () { state.sel = k; renderAll(); });
      ul.appendChild(li);
    });
    renderPartEdit();
  }

  function renderPartEdit() {
    var p = state.project.parts[state.sel], box = $('partEdit'), D = p.depth;
    var others = state.project.parts.filter(function (q, k) { return k !== state.sel; }).map(function (q) { return q.name; });
    box.innerHTML =
      '<label class="full">Name<input data-k="name"></label>' +
      '<label>Role<select data-k="role">' + PE.ROLES.map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select></label>' +
      '<label>Attached to<select data-k="attach"><option value="">auto</option>' + others.map(function (n) { return '<option>' + n + '</option>'; }).join('') + '</select></label>' +
      '<label>Depth shape<select data-k="mode"><option value="round">round</option><option value="dome">dome</option><option value="flat">flat</option></select></label>' +
      (D.mode === 'flat'
        ? '<label>Thickness<input type="number" min="1" max="20" data-k="thick"></label><label>Front/back offset<input type="number" min="-20" max="20" data-k="offset"></label>'
        : '<label>Min half-depth<input type="number" min="0" max="20" data-k="base"></label>' +
          (D.mode === 'dome' ? '<label>Roundness<input type="number" min="0.1" max="2" step="0.05" data-k="scale"></label>'
                             : '<label>Bulge<input type="number" min="0" max="20" data-k="bulge"></label>')) +
      '<label class="full">Pivot (x, row) <input data-k="pivot" readonly></label>' +
      (state.project.parts.length > 1 ? '<button class="btn del" data-k="del">Delete part</button>' : '');
    box.querySelectorAll('[data-k]').forEach(function (el) {
      var k = el.dataset.k;
      if (k === 'del') {
        el.addEventListener('click', function () {
          var i = state.sel, a = state.project.assign;
          state.project.parts.splice(i, 1);
          for (var j = 0; j < a.length; j++) if (a[j] === i) a[j] = 0; else if (a[j] > i) a[j]--;
          state.sel = 0; renderAll();
        });
        return;
      }
      el.value = k === 'pivot' ? p.pivot.join(', ') : (k in D ? D[k] : (p[k] || ''));
      el.addEventListener('change', function () {
        if (k === 'name' || k === 'role' || k === 'attach') { p[k] = el.value; if (k === 'role') autoPivot(state.sel); }
        else if (k === 'mode') D.mode = el.value;
        else D[k] = parseFloat(el.value) || 0;
        renderAll();
      });
    });
  }

  $('addPart').addEventListener('click', function () {
    var n = state.project.parts.length;
    state.project.parts.push(PE.newPart('part ' + (n + 1), 'other', [0, 0]));
    state.sel = n;
    state.tool = 'paint';
    document.querySelectorAll('[data-tool]').forEach(function (x) { x.classList.toggle('on', x.dataset.tool === 'paint'); });
    renderAll();
  });

  function renderFeatures() {
    var ul = $('features'); ul.innerHTML = '';
    var counts = {};
    state.image.px.forEach(function (c) { if (c) counts[c] = (counts[c] || 0) + 1; });
    Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).forEach(function (c) {
      var li = document.createElement('li');
      li.innerHTML = '<span class="sw"></span><span></span><input type="number" min="0" max="6" title="Extra depth at the front">';
      li.children[0].style.background = c;
      li.children[1].textContent = c + ' · ' + counts[c] + ' px';
      var inp = li.children[2];
      inp.value = state.project.features[c] || 0;
      inp.setAttribute('aria-label', 'Extra front depth for ' + c);
      inp.addEventListener('change', function () {
        var v = parseInt(inp.value, 10) || 0;
        if (v) state.project.features[c] = v; else delete state.project.features[c];
        rebuild();
      });
      ul.appendChild(li);
    });
  }

  // ------------------------------------------------------------ loop panel
  function renderLoop() {
    var ul = $('loop'); ul.innerHTML = '';
    state.project.loop.forEach(function (s, k) {
      var li = document.createElement('li');
      li.innerHTML = '<select aria-label="Motion"></select><input type="number" min="0.4" max="30" step="0.1" aria-label="Seconds"><button class="x" aria-label="Remove">×</button>';
      var sel = li.children[0];
      Object.keys(PE.MOTIONS).forEach(function (m) { var o = document.createElement('option'); o.value = m; o.textContent = PE.MOTIONS[m][0]; sel.appendChild(o); });
      sel.value = s.motion;
      li.children[1].value = s.seconds;
      sel.addEventListener('change', function () { s.motion = sel.value; updateEmbed(); });
      li.children[1].addEventListener('change', function (e) { s.seconds = parseFloat(e.target.value) || 1; updateEmbed(); });
      li.children[2].addEventListener('click', function () {
        if (state.project.loop.length > 1) { state.project.loop.splice(k, 1); renderLoop(); updateEmbed(); }
      });
      ul.appendChild(li);
    });
  }
  $('addStep').addEventListener('click', function () { state.project.loop.push({ motion: 'hop', seconds: 2.5 }); renderLoop(); updateEmbed(); });
  $('playLoop').addEventListener('click', function () { setPreviewMode(null); });

  var mb = $('motionButtons');
  Object.keys(PE.MOTIONS).forEach(function (m) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = PE.MOTIONS[m][0]; b.dataset.m = m;
    b.addEventListener('click', function () { setPreviewMode(m); });
    mb.appendChild(b);
  });
  function setPreviewMode(m) {
    state.previewMode = { loop: !m, motion: m };
    previewStart = performance.now();
    mb.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.m === m); });
    $('playLoop').classList.toggle('primary', !m);
  }

  // ------------------------------------------------------------ preview
  var preview = $('preview'), R = null, ctx = null, previewStart = performance.now(), drag = null;
  preview.addEventListener('pointerdown', function (e) { drag = [e.clientX, e.clientY, state.view.yaw, state.view.pitch]; preview.setPointerCapture(e.pointerId); });
  preview.addEventListener('pointermove', function (e) {
    if (!drag) return;
    state.view.yaw = drag[2] + (e.clientX - drag[0]) * 0.01;
    state.view.pitch = Math.max(-0.3, Math.min(1.3, drag[3] + (e.clientY - drag[1]) * 0.01));
  });
  preview.addEventListener('pointerup', function () { drag = null; if (state.project) state.project.view = { yaw: +state.view.yaw.toFixed(2), pitch: +state.view.pitch.toFixed(2) }; });

  function frame(now) {
    requestAnimationFrame(frame);
    if (!R || !state.model) return;
    var t = (now - previewStart) / 1000;
    var loop = state.previewMode.loop ? state.project.loop : [{ motion: state.previewMode.motion, seconds: 3 }];
    var P = PE.loopPose(loop, t, ctx);
    R.draw(PE.poseMatrices(state.model, P, ctx, state.view.yaw), state.view.pitch, P.y);
  }
  requestAnimationFrame(frame);

  var rebuildTimer = 0;
  function scheduleRebuild() { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, 120); }
  function rebuild() {
    if (!state.project) return;
    state.model = PE.emboss(state.project, state.image);
    R = PE.renderer(preview, state.model);
    ctx = PE.motionContext(state.model);
    $('stats').textContent = state.image.w + '×' + state.image.h + ' px · ' + state.project.parts.length + ' parts · ' + state.model.voxels.length + ' cubes';
    updateEmbed();
  }

  function renderAll() {
    renderParts(); renderFeatures(); renderLoop(); drawPaint(); rebuild();
  }

  // ------------------------------------------------------------ export
  function exportModel() {
    var m = PE.emboss(state.project, state.image);
    m.view = state.project.view || state.view;
    return m;
  }
  function updateEmbed() {
    if (!state.project) return;
    var n = slug(state.project.name);
    $('embed').value =
      '<!-- 1. copy src/renderer.js, src/motions.js, src/player.js and ' + n + '.model.json next to your page -->\n' +
      '<script src="renderer.js"></script>\n<script src="motions.js"></script>\n<script src="player.js"></script>\n\n' +
      '<!-- 2. put the character where you want it -->\n' +
      '<div data-pixel-emboss="' + n + '.model.json" style="width:190px;height:170px"></div>';
  }
  $('saveProj').addEventListener('click', function () {
    if (!state.project) return;
    download(slug(state.project.name) + '.pe.json', JSON.stringify(state.project));
  });
  $('saveModel').addEventListener('click', function () {
    if (!state.project) return;
    download(slug(state.project.name) + '.model.json', JSON.stringify(exportModel()));
  });
  $('saveViewer').addEventListener('click', function () {
    if (!state.project) return;
    Promise.all(['src/renderer.js', 'src/motions.js', 'src/player.js'].map(function (f) { return fetch(f).then(function (r) { return r.text(); }); }))
      .then(function (src) {
        var m = exportModel(), name = state.project.name || 'Character';
        var html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
          '<title>' + name.replace(/</g, '&lt;') + '</title>\n' +
          '<link href="https://fonts.googleapis.com/css2?family=VT323&display=swap" rel="stylesheet">\n' +
          '<style>html,body{margin:0;height:100%;background:#eef0f5;display:grid;place-items:center;font-family:system-ui,sans-serif}' +
          '#c{width:min(80vw,560px);height:min(70vh,500px)}</style></head><body>\n<div id="c"></div>\n' +
          src.map(function (s) { return '<script>\n' + s.replace(/<\/script/gi, '<\\/script') + '\n</script>'; }).join('\n') +
          '\n<script>PE.mount(document.getElementById("c"), ' + JSON.stringify(m) + ');</script>\n</body></html>\n';
        download(slug(name) + '.html', html, 'text/html');
      })
      .catch(function () { alert('The viewer page needs the editor to be opened from a web server (for example GitHub Pages or "python3 -m http.server").'); });
  });

  // start with the first example, if any
  var first = Object.keys(ex)[0];
  if (first) { $('example').value = first; setProject(JSON.parse(JSON.stringify(ex[first]))); }
})(window.PE);
