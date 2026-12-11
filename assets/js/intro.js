// Homepage Intro Animation Controller (inspired by joyehuang/blog/demos/intro).
// 3 switchable variants: constellation (default), kinetic, terminal.
// Plays once per version on first visit; replayable anytime via footer picker or ?intro=<variant>.
(function () {
  var overlay = document.getElementById('droit-intro');
  var cfgEl = document.getElementById('droit-intro-cfg');
  if (!overlay || !cfgEl) return;

  var cfg;
  try { cfg = JSON.parse(cfgEl.textContent); } catch (_) { return; }

  var root = document.documentElement;
  var canvas = overlay.querySelector('[data-di-canvas]');
  var stage = overlay.querySelector('[data-di-stage]');
  var subEl = overlay.querySelector('[data-di-sub]');
  var skipBtn = overlay.querySelector('[data-di-skip]');
  var picker = document.getElementById('droit-intro-picker');
  var reduced = matchMedia('(prefers-reduced-motion: reduce)');
  var VALID = { constellation: true, kinetic: true, terminal: true };
  var storeKey = 'droit-intro-seen-' + (cfg.version || 'v1');

  var activeRaf = 0;
  var timers = [];
  var running = false;

  var clearStage = function () {
    if (activeRaf) { cancelAnimationFrame(activeRaf); activeRaf = 0; }
    timers.forEach(clearTimeout);
    timers = [];
    while (stage.firstChild) stage.removeChild(stage.firstChild);
    if (subEl) subEl.classList.remove('is-on');
    if (canvas) {
      var ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  var later = function (fn, ms) {
    var id = setTimeout(fn, ms);
    timers.push(id);
    return id;
  };

  var markSeen = function () {
    try { localStorage.setItem(storeKey, '1'); } catch (_) {}
  };

  var finish = function (immediate) {
    if (!running && overlay.hidden) {
      root.removeAttribute('data-intro');
      return;
    }
    running = false;
    markSeen();
    root.removeAttribute('data-intro');
    root.classList.remove('intro-lock');
    if (immediate) {
      clearStage();
      overlay.hidden = true;
      overlay.classList.remove('is-exiting');
      overlay.setAttribute('aria-hidden', 'true');
      return;
    }
    overlay.classList.add('is-exiting');
    later(function () {
      clearStage();
      overlay.hidden = true;
      overlay.classList.remove('is-exiting');
      overlay.setAttribute('aria-hidden', 'true');
    }, 640);
  };

  // ── Variant 1: Constellation (particle wordmark "DROIT ✦") ──
  var runConstellation = function () {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth, H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    var ctx = canvas.getContext('2d');
    if (!ctx) { finish(true); return; }
    ctx.scale(dpr, dpr);

    var cs = getComputedStyle(root);
    var ink = cs.getPropertyValue('--ink').trim() || '#141414';
    var accent = cs.getPropertyValue('--accent').trim() || '#d97757';
    var pink = cs.getPropertyValue('--acg-pink').trim() || '#e46b94';

    // Sample target coordinates for "DROIT ✦" offscreen
    var off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    var octx = off.getContext('2d');
    var fontSize = Math.max(46, Math.min(Math.round(W * 0.13), 132));
    octx.fillStyle = '#000';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.font = '600 ' + fontSize + 'px Georgia, "Newsreader", serif';
    var tw = octx.measureText('DROIT').width;
    var starX = W / 2 + tw / 2 + fontSize * 0.18;
    octx.fillText('DROIT', W / 2 - fontSize * 0.12, H / 2 - 12);
    octx.font = '500 ' + Math.round(fontSize * 0.5) + 'px sans-serif';
    octx.fillText('✦', Math.min(W - 24, starX), H / 2 - fontSize * 0.28);

    var imgData = octx.getImageData(0, 0, W, H).data;
    var step = W < 540 ? 4 : 5;
    var starCutoff = W / 2 + tw / 2 - fontSize * 0.05;
    var targets = [];
    for (var y = 0; y < H; y += step) {
      for (var x = 0; x < W; x += step) {
        if (imgData[(y * W + x) * 4 + 3] > 140) {
          targets.push({ x: x, y: y, star: x > starCutoff });
        }
      }
    }
    // Cap particle count for crisp 60fps across all devices
    if (targets.length > 420) {
      var stride = targets.length / 420;
      var sampled = [];
      for (var s = 0; s < 420; s++) sampled.push(targets[Math.floor(s * stride)]);
      targets = sampled;
    }

    var particles = targets.map(function (t, i) {
      var angle = (i * 2.39996) + Math.random() * 0.6;
      var radius = Math.max(W, H) * (0.28 + Math.random() * 0.34);
      return {
        x: W / 2 + Math.cos(angle) * radius,
        y: H / 2 + Math.sin(angle) * radius,
        vx: (Math.random() - 0.5) * 1.6,
        vy: (Math.random() - 0.5) * 1.6,
        tx: t.x,
        ty: t.y,
        r: t.star ? 2.4 : (1.5 + Math.random() * 1.1),
        color: t.star ? accent : (i % 9 === 0 ? accent : (i % 13 === 0 ? pink : ink)),
        alpha: 0
      };
    });

    var start = performance.now();
    var DURATION = 3150;

    later(function () {
      if (running && subEl) subEl.classList.add('is-on');
    }, 1250);

    var frame = function (now) {
      if (!running) return;
      var elapsed = now - start;
      ctx.clearRect(0, 0, W, H);

      var converging = elapsed > 260 && elapsed < 2550;
      var dispersing = elapsed >= 2550;

      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.alpha = Math.min(1, elapsed / 420);
        if (converging) {
          var pull = elapsed < 1100 ? 0.075 : 0.13;
          p.vx = (p.vx + (p.tx - p.x) * pull) * 0.78;
          p.vy = (p.vy + (p.ty - p.y) * pull) * 0.78;
        } else if (dispersing) {
          var dx = p.x - W / 2, dy = p.y - H / 2;
          p.vx += dx * 0.0028;
          p.vy += dy * 0.0028;
          p.alpha = Math.max(0, 1 - (elapsed - 2550) / 550);
        }
        p.x += p.vx;
        p.y += p.vy;

        ctx.globalAlpha = p.alpha * 0.9;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Faint constellation filaments while converging
      if (elapsed > 350 && elapsed < 1900) {
        ctx.strokeStyle = accent;
        ctx.lineWidth = 0.6;
        ctx.globalAlpha = 0.12 * Math.sin(Math.min(1, (elapsed - 350) / 1550) * Math.PI);
        ctx.beginPath();
        for (var j = 0; j < particles.length; j += 5) {
          var a = particles[j], b = particles[(j + 1) % particles.length];
          var d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 68) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      if (elapsed < DURATION) {
        activeRaf = requestAnimationFrame(frame);
      } else {
        finish(false);
      }
    };
    activeRaf = requestAnimationFrame(frame);
  };

  // ── Variant 2: Kinetic Type ──
  var runKinetic = function () {
    var words = Array.isArray(cfg.kineticWords) && cfg.kineticWords.length ? cfg.kineticWords : ['READ', 'THINK', 'DROIT'];
    var showWord = function (idx) {
      if (!running) return;
      while (stage.firstChild) stage.removeChild(stage.firstChild);
      var w = document.createElement('div');
      w.className = 'di-kinetic-word' + (idx === words.length - 1 ? ' is-brand' : '');
      var chars = String(words[idx]).split('');
      chars.forEach(function (ch, ci) {
        var s = document.createElement('span');
        s.className = 'di-ch';
        s.style.setProperty('--i', ci);
        s.textContent = ch;
        w.appendChild(s);
      });
      stage.appendChild(w);

      if (idx === words.length - 1) {
        var wipe = document.createElement('div');
        wipe.className = 'di-wipe';
        stage.appendChild(wipe);
        later(function () { if (running && subEl) subEl.classList.add('is-on'); }, 320);
        later(function () { if (running) finish(false); }, 1350);
      } else {
        later(function () {
          if (!running) return;
          w.classList.add('is-out');
          later(function () { showWord(idx + 1); }, 360);
        }, 720);
      }
    };
    showWord(0);
  };

  // ── Variant 3: Terminal Boot ──
  var runTerminal = function () {
    var lines = Array.isArray(cfg.terminalLines) && cfg.terminalLines.length
      ? cfg.terminalLines
      : ['$ droit.init', '✦ ready'];
    var box = document.createElement('div');
    box.className = 'di-term';
    var dots = document.createElement('div');
    dots.className = 'di-term-dots';
    dots.innerHTML = '<i></i><i></i><i></i>';
    box.appendChild(dots);

    var els = lines.map(function (txt, idx) {
      var p = document.createElement('p');
      p.className = 'di-term-line' + (idx === 0 ? ' is-cmd' : '') + (idx === lines.length - 1 ? ' is-ready' : '');
      p.textContent = txt;
      box.appendChild(p);
      return p;
    });
    stage.appendChild(box);

    els.forEach(function (el, idx) {
      later(function () {
        if (running) el.classList.add('is-on');
      }, 140 + idx * 340);
    });
    later(function () { if (running && subEl) subEl.classList.add('is-on'); }, 140 + lines.length * 320);
    later(function () { if (running) finish(false); }, 820 + lines.length * 360);
  };

  var play = function (variant) {
    if (reduced.matches) {
      root.removeAttribute('data-intro');
      return;
    }
    var v = VALID[variant] ? variant : (VALID[cfg.defaultVariant] ? cfg.defaultVariant : 'constellation');
    clearStage();
    running = true;
    if (picker) picker.hidden = true;
    overlay.classList.remove('is-exiting');
    overlay.hidden = false;
    overlay.setAttribute('aria-hidden', 'false');
    root.classList.add('intro-lock');
    // Drop pre-paint veil once the real overlay is painted
    root.removeAttribute('data-intro');

    if (v === 'kinetic') runKinetic();
    else if (v === 'terminal') runTerminal();
    else runConstellation();
  };

  // Expose public API matching joyehuang's pattern
  window.__droitIntro = { play: play, skip: function () { finish(false); } };

  if (skipBtn) {
    skipBtn.addEventListener('click', function () { finish(false); });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (running) finish(false);
      else if (picker && !picker.hidden) picker.hidden = true;
    }
  });

  // Footer replay picker controls
  document.addEventListener('click', function (e) {
    var openPicker = e.target.closest('[data-di-picker-open]');
    if (openPicker && picker) {
      e.preventDefault();
      picker.hidden = !picker.hidden;
      return;
    }
    if (e.target.closest('[data-di-picker-close]') && picker) {
      picker.hidden = true;
      return;
    }
    var playBtn = e.target.closest('[data-di-play]');
    if (playBtn) {
      e.preventDefault();
      play(playBtn.dataset.diPlay);
    }
  });

  // Boot decision: URL override > first-visit auto-play
  var param = '';
  try { param = (new URLSearchParams(location.search).get('intro') || '').toLowerCase(); } catch (_) {}

  if (param === 'off' || reduced.matches) {
    root.removeAttribute('data-intro');
    return;
  }
  if (param === 'picker') {
    root.removeAttribute('data-intro');
    if (picker) picker.hidden = false;
    return;
  }
  if (VALID[param]) {
    play(param);
    return;
  }

  var seen = false;
  try { seen = localStorage.getItem(storeKey) === '1'; } catch (_) {}
  if (!seen) {
    play(cfg.defaultVariant);
  } else {
    root.removeAttribute('data-intro');
  }
})();
