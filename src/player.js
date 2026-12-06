/*
 * pixel-emboss player: put an exported character on any web page.
 *
 *   <script src="src/renderer.js"></script>
 *   <script src="src/motions.js"></script>
 *   <script src="src/player.js"></script>
 *   <div data-pixel-emboss="jojo.model.json" style="width:190px;height:170px"></div>
 *
 * or from code:  PE.mount(element, modelObject, { say: 'Hi!' })
 *
 * The character plays its motion loop. If the model has `say` text, a click shows it in a
 * pixel-art thought cloud.
 */
(function (PE) {
  'use strict';

  var CSS = '.pe-agent{position:relative;display:inline-block}' +
    '.pe-agent button{all:unset;display:block;width:100%;height:100%;cursor:pointer}' +
    '.pe-agent button:focus-visible{outline:3px solid #9070dd;outline-offset:3px;border-radius:6px}' +
    '.pe-agent canvas.pe-body{display:block;width:100%;height:100%}' +
    '.pe-cloud{position:absolute;left:85%;bottom:55%;width:300px;aspect-ratio:72/46;z-index:5;pointer-events:none}' +
    '.pe-cloud[hidden]{display:none}.pe-cloud canvas{display:block;width:100%;height:100%;image-rendering:pixelated}' +
    '.pe-agent.pe-flip .pe-cloud{left:auto;right:85%}.pe-agent.pe-flip .pe-cloud canvas{transform:scaleX(-1)}' +
    '.pe-cloud p{position:absolute;left:22%;right:17%;top:20%;bottom:22%;margin:0;display:flex;align-items:center;' +
    'justify-content:center;text-align:center;font:19px/1.05 "VT323",ui-monospace,monospace;color:#111}';

  function injectCss() {
    if (document.getElementById('pe-css')) return;
    var s = document.createElement('style');
    s.id = 'pe-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* Pixel-art thought cloud: a union of puffs with a closed 1-cell outline. */
  PE.drawCloud = function (canvas) {
    var CW = 72, CH = 46, P = 4;
    var puffs = [[22, 15, 10], [36, 12, 11], [51, 14, 10], [61, 21, 8], [55, 29, 9], [40, 31, 10],
                 [25, 30, 9], [15, 23, 8], [37, 21, 13], [9, 38, 3.2], [3.5, 43, 2.2]];
    function inside(x, y) {
      return puffs.some(function (p) { var dx = x + 0.5 - p[0], dy = y + 0.5 - p[1]; return dx * dx + dy * dy <= p[2] * p[2]; });
    }
    canvas.width = CW * P; canvas.height = CH * P;
    var c = canvas.getContext('2d');
    for (var y = 0; y < CH; y++) for (var x = 0; x < CW; x++) {
      if (!inside(x, y)) continue;
      var edge = false;
      for (var dy = -1; dy <= 1 && !edge; dy++) for (var dx = -1; dx <= 1; dx++)
        if ((dx || dy) && !inside(x + dx, y + dy)) { edge = true; break; }
      c.fillStyle = edge ? '#111' : '#fff';
      c.fillRect(x * P, y * P, P, P);
    }
  };

  PE.fitText = function (el, max, min) {
    var size = max;
    el.style.fontSize = size + 'px';
    while (size > min && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) {
      el.style.fontSize = (--size) + 'px';
    }
  };

  /* Animate a model on a canvas. Returns { stop(), setLoop(loop) }. */
  PE.animate = function (canvas, model, opts) {
    opts = opts || {};
    var R = PE.renderer(canvas, model), ctx = PE.motionContext(model);
    var loop = opts.loop || model.loop, start = performance.now(), raf = 0;
    var view = opts.view || model.view || { yaw: -0.35, pitch: 0.18 };
    function frame(now) {
      raf = requestAnimationFrame(frame);
      var P = PE.loopPose(loop, (now - start) / 1000, ctx);
      R.draw(PE.poseMatrices(model, P, ctx, view.yaw), view.pitch, P.y);
    }
    raf = requestAnimationFrame(frame);
    return {
      stop: function () { cancelAnimationFrame(raf); },
      setLoop: function (l) { loop = l; start = performance.now(); },
      setView: function (v) { view = v; }
    };
  };

  /* Mount a character (with click-to-talk cloud) inside an element. */
  PE.mount = function (el, model, opts) {
    opts = opts || {};
    injectCss();
    el.classList.add('pe-agent');
    if (!el.style.width) el.style.width = '190px';
    if (!el.style.height) el.style.height = '170px';
    var say = opts.say != null ? opts.say : model.say;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-label', (model.name || 'Character') + (say ? '. Click to talk.' : ''));
    var cv = document.createElement('canvas');
    cv.className = 'pe-body';
    cv.setAttribute('aria-hidden', 'true');
    btn.appendChild(cv);
    el.appendChild(btn);
    var anim = PE.animate(cv, model, opts);
    if (say) {
      var cloud = document.createElement('div');
      cloud.className = 'pe-cloud';
      cloud.hidden = true;
      cloud.setAttribute('role', 'status');
      var cc = document.createElement('canvas'), text = document.createElement('p');
      PE.drawCloud(cc);
      cloud.appendChild(cc); cloud.appendChild(text);
      el.appendChild(cloud);
      btn.addEventListener('click', function () {
        text.textContent = say;
        cloud.hidden = false;
        PE.fitText(text, 19, 11);
        el.classList.remove('pe-flip');
        if (cloud.getBoundingClientRect().right > document.documentElement.clientWidth) el.classList.add('pe-flip');
      });
    }
    return anim;
  };

  /* Auto-mount <div data-pixel-emboss="model.json"> elements. */
  function auto() {
    document.querySelectorAll('[data-pixel-emboss]').forEach(function (el) {
      if (el.dataset.peMounted) return;
      el.dataset.peMounted = '1';
      fetch(el.getAttribute('data-pixel-emboss'))
        .then(function (r) { return r.json(); })
        .then(function (model) { PE.mount(el, model); })
        .catch(function (e) { console.error('pixel-emboss: could not load', el.getAttribute('data-pixel-emboss'), e); });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})(window.PE = window.PE || {});
