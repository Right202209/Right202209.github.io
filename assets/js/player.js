// Unified site music player engine (drives embedded .mp widgets & the Widget Dock music player).
// One shared <audio> prevents overlapping tracks and preserves playback across page transitions.
(function (root) {
  'use strict';

  var MODES = ['loop', 'one', 'shuffle'];
  var DEFAULT_VOLUME = 0.72;
  var SESSION_KEY = 'droit-player-session';
  var SESSION_MAX_AGE_MS = 6 * 60 * 60 * 1000;

  var PlayerCore = {
    MODES: MODES,
    SESSION_KEY: SESSION_KEY,
    SESSION_MAX_AGE_MS: SESSION_MAX_AGE_MS,

    formatTime: function (s) {
      if (typeof s !== 'number' || !isFinite(s) || s < 0) return '--:--';
      var total = Math.floor(s);
      return Math.floor(total / 60) + ':' + ('0' + (total % 60)).slice(-2);
    },

    clampVolume: function (v, fallback) {
      var fb = typeof fallback === 'number' && isFinite(fallback) ? fallback : DEFAULT_VOLUME;
      var num = typeof v === 'number' ? v : Number(v);
      if (!isFinite(num)) return Math.max(0, Math.min(1, fb));
      return Math.max(0, Math.min(1, num));
    },

    normalizeMode: function (mode) {
      return MODES.indexOf(mode) > -1 ? mode : 'loop';
    },

    nextMode: function (currentMode) {
      var idx = MODES.indexOf(currentMode);
      if (idx < 0) return 'loop';
      return MODES[(idx + 1) % MODES.length];
    },

    resolveStepIndex: function (len, curIdx, delta, mode, rng) {
      if (!len || len <= 0) return -1;
      if (len === 1) return 0;
      if (mode === 'shuffle') {
        var r = typeof rng === 'function' ? rng() : Math.random();
        var clamped = Math.max(0, Math.min(0.999999, Number(r) || 0));
        var pick = Math.floor(clamped * (len - 1));
        return pick >= curIdx ? pick + 1 : pick;
      }
      var step = delta < 0 ? -1 : 1;
      return ((curIdx + step) % len + len) % len;
    },

    resolveEndedIndex: function (len, curIdx, mode, rng) {
      if (!len || len <= 0) return -1;
      if (mode === 'one') return Math.max(0, Math.min(len - 1, curIdx));
      if (mode === 'shuffle') return PlayerCore.resolveStepIndex(len, curIdx, 1, 'shuffle', rng);
      return (curIdx + 1) % len;
    },

    isSafeMediaUrl: function (url) {
      if (typeof url !== 'string') return false;
      var s = url.trim();
      if (!s) return false;
      if (/[\r\n"'\\]/.test(s)) return false;
      return /^(https?:\/\/|\/(?!\/)|\.\/|\.\.\/)/i.test(s);
    },

    parseSession: function (raw, maxAgeMs, now) {
      if (typeof raw !== 'string' || !raw) return null;
      var parsed = null;
      try { parsed = JSON.parse(raw); } catch (_) { return null; }
      if (!parsed || typeof parsed !== 'object') return null;
      if (!PlayerCore.isSafeMediaUrl(parsed.src)) return null;
      var limit = typeof maxAgeMs === 'number' ? maxAgeMs : SESSION_MAX_AGE_MS;
      var refNow = typeof now === 'number' ? now : Date.now();
      var ts = Number(parsed.ts);
      if (!isFinite(ts) || refNow - ts > limit || ts - refNow > 60000) return null;
      var time = Number(parsed.time);
      return {
        key: typeof parsed.key === 'string' ? parsed.key : '',
        src: parsed.src.trim(),
        title: typeof parsed.title === 'string' ? parsed.title : '',
        artist: typeof parsed.artist === 'string' ? parsed.artist : '',
        cover: PlayerCore.isSafeMediaUrl(parsed.cover) ? parsed.cover.trim() : '',
        ref: typeof parsed.ref === 'string' ? parsed.ref : '',
        time: isFinite(time) && time >= 0 ? time : 0,
        playing: Boolean(parsed.playing),
        userPaused: Boolean(parsed.userPaused),
        ts: ts
      };
    },

    decideAutoplay: function (opts) {
      var o = opts || {};
      var tracks = Array.isArray(o.tracks) ? o.tracks : [];
      if (!tracks.length) {
        return { shouldStart: false, trackIndex: -1, startTime: 0, reason: 'empty' };
      }

      var session = o.session || null;
      var resume = o.resume !== false;
      var trackIndex = 0;
      var startTime = 0;

      if (resume && session && session.src) {
        for (var i = 0; i < tracks.length; i++) {
          if (tracks[i] && tracks[i].src === session.src) {
            trackIndex = i;
            startTime = session.time || 0;
            break;
          }
        }
      }

      if (session && session.userPaused) {
        return { shouldStart: false, trackIndex: trackIndex, startTime: startTime, reason: 'user-paused' };
      }

      if (resume && session && session.playing) {
        return { shouldStart: true, trackIndex: trackIndex, startTime: startTime, reason: 'resume' };
      }

      var autoplayEnabled = o.storedAutoplay === '1' || (o.storedAutoplay === null && Boolean(o.configAutoplay));
      if (!autoplayEnabled) {
        return { shouldStart: false, trackIndex: trackIndex, startTime: startTime, reason: 'disabled' };
      }

      return { shouldStart: true, trackIndex: trackIndex, startTime: startTime, reason: 'autoplay' };
    }
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = { PlayerCore: PlayerCore };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var zh = (document.documentElement.lang || '').indexOf('zh') === 0;
  var T = zh ? { play: '播放', pause: '暂停', close: '关闭播放器', back: '回到这一周', err: '这段音频暂时放不了' }
             : { play: 'Play', pause: 'Pause', close: 'Close player', back: 'Back to this week', err: 'This audio can’t be played right now' };

  var readLocal = function (k) { try { return localStorage.getItem(k); } catch (_) { return null; } };
  var writeLocal = function (k, v) { try { localStorage.setItem(k, v); } catch (_) {} };
  var readSession = function (k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } };
  var writeSession = function (k, v) { try { sessionStorage.setItem(k, v); } catch (_) {} };

  var audio = new Audio();
  audio.preload = 'none';

  var storedVol = readLocal('droit-music-vol');
  var storedMuted = readLocal('droit-music-muted');
  var storedMode = readLocal('droit-music-mode');

  audio.volume = PlayerCore.clampVolume(storedVol !== null ? Number(storedVol) : DEFAULT_VOLUME, DEFAULT_VOLUME);
  audio.muted = storedMuted === '1';
  var lastNonZeroVolume = audio.volume > 0 ? audio.volume : DEFAULT_VOLUME;

  var cur = { key: '', list: [], i: 0, ref: '' };
  var mode = PlayerCore.normalizeMode(storedMode || 'loop');
  var failed = false;
  var hasPlayed = false;
  var userPaused = false;
  var waitingGesture = false;
  var dockHost = false;
  var dock = null;
  var raf = 0;
  var lastPersistTs = 0;
  var pendingSeekTime = null;
  var pendingSeekFraction = null;
  var playToken = 0;
  var prerenderQueued = false;
  var gestureCleanup = null;
  var listeners = [];

  var all = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };
  var mmss = PlayerCore.formatTime;

  var sanitizeTrack = function (t) {
    if (!t || !PlayerCore.isSafeMediaUrl(t.src)) return null;
    return {
      src: t.src.trim(),
      title: String(t.title || ''),
      artist: String(t.artist || ''),
      cover: PlayerCore.isSafeMediaUrl(t.cover) ? t.cover.trim() : ''
    };
  };

  var tracksOf = function (mp) {
    return all('.mp-list [data-src]', mp).map(function (b) {
      return sanitizeTrack({
        src: b.dataset.src,
        title: b.dataset.title || '',
        artist: b.dataset.artist || '',
        cover: b.dataset.cover || ''
      });
    }).filter(Boolean);
  };

  var keyOf = function (mp) {
    return mp.dataset.key || (mp.dataset.key = tracksOf(mp).map(function (t) { return t.src; }).join('|'));
  };
  var isCur = function (mp) { return !!cur.key && keyOf(mp) === cur.key; };
  var visibleWidgets = function () { return all('.mp').filter(function (m) { return isCur(m) && m.offsetParent !== null; }); };

  function buildState() {
    var track = cur.list[cur.i] ? Object.assign({}, cur.list[cur.i]) : null;
    var playing = !!cur.key && !audio.paused && !failed;
    return {
      key: cur.key,
      list: cur.list.map(function (t) { return Object.assign({}, t); }),
      index: cur.i,
      track: track,
      playing: playing,
      hasPlayed: hasPlayed,
      loading: !!cur.key && playing && audio.readyState < 3,
      failed: failed,
      currentTime: isFinite(audio.currentTime) ? audio.currentTime : 0,
      duration: isFinite(audio.duration) ? audio.duration : NaN,
      mode: mode,
      volume: audio.volume,
      muted: audio.muted,
      ref: cur.ref,
      waitingGesture: waitingGesture,
      userPaused: userPaused
    };
  }

  function notify() {
    if (!listeners.length) return;
    var snap = buildState();
    listeners.slice().forEach(function (fn) {
      try { fn(snap); } catch (_) {}
    });
  }

  function persistSession(force) {
    var track = cur.list[cur.i];
    if (!track || !track.src) return;
    var now = Date.now();
    if (!force && now - lastPersistTs < 1200) return;
    lastPersistTs = now;
    var payload = {
      key: cur.key,
      src: track.src,
      title: track.title,
      artist: track.artist,
      cover: track.cover,
      ref: cur.ref,
      time: isFinite(audio.currentTime) ? audio.currentTime : 0,
      playing: !audio.paused && !failed,
      userPaused: userPaused,
      ts: now
    };
    writeSession(SESSION_KEY, JSON.stringify(payload));
  }

  function clearGestureUnlock() {
    if (gestureCleanup) {
      gestureCleanup();
      gestureCleanup = null;
    }
    if (waitingGesture) {
      waitingGesture = false;
    }
  }

  function armGestureUnlock() {
    if (gestureCleanup || !cur.key || userPaused) return;
    waitingGesture = true;
    var onGesture = function (e) {
      if (e.type === 'keydown') {
        var k = e.key;
        if (k === 'Escape' || k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta' || k === 'Tab') return;
      }
      if (e.target && e.target.closest && e.target.closest('[data-music-no-unlock], .mp')) {
        return;
      }
      clearGestureUnlock();
      // Keep allowGestureFallback: true so non-activating gestures (e.g. touch scroll on iOS Safari) re-arm cleanly
      play({ allowGestureFallback: true });
    };
    document.addEventListener('click', onGesture, true);
    document.addEventListener('touchend', onGesture, true);
    document.addEventListener('keydown', onGesture, true);
    gestureCleanup = function () {
      document.removeEventListener('click', onGesture, true);
      document.removeEventListener('touchend', onGesture, true);
      document.removeEventListener('keydown', onGesture, true);
    };
    paint();
  }

  function applyPendingSeek() {
    if (!isFinite(audio.duration) || audio.duration <= 0) return;
    if (pendingSeekFraction !== null) {
      var f = pendingSeekFraction;
      pendingSeekFraction = null;
      pendingSeekTime = null;
      try { audio.currentTime = Math.max(0, Math.min(audio.duration, f * audio.duration)); } catch (_) {}
      return;
    }
    if (pendingSeekTime !== null) {
      var target = Math.max(0, Math.min(audio.duration - 0.25, pendingSeekTime));
      pendingSeekTime = null;
      try { audio.currentTime = target; } catch (_) {}
    }
  }

  function loadTrackAt(index, opts) {
    var o = opts || {};
    if (!cur.list.length) return;
    playToken++;
    var clamped = Math.max(0, Math.min(cur.list.length - 1, index));
    cur.i = clamped;
    failed = false;
    var track = cur.list[cur.i];
    if (!track || !track.src) return;
    pendingSeekFraction = null;
    pendingSeekTime = typeof o.startTime === 'number' && o.startTime > 0 ? o.startTime : null;
    audio.src = track.src;
    meta();
    if (o.autoStart !== false) {
      play({ allowGestureFallback: Boolean(o.allowGestureFallback) });
    } else {
      paint();
    }
  }

  function start(mp, i) {
    var list = tracksOf(mp);
    if (!list.length) return;
    clearGestureUnlock();
    userPaused = false;
    cur = { key: keyOf(mp), list: list, i: i || 0, ref: mp.dataset.ref || '' };
    loadTrackAt(cur.i, { autoStart: true, allowGestureFallback: false });
  }

  function loadPlaylist(tracks, opts) {
    var o = opts || {};
    var clean = (Array.isArray(tracks) ? tracks : []).map(sanitizeTrack).filter(Boolean);
    if (!clean.length) return false;
    var key = o.key || clean.map(function (t) { return t.src; }).join('|');
    if (o.keepIfSame && cur.key === key && cur.list.length) {
      if (o.autoStart) play({ allowGestureFallback: Boolean(o.allowGestureFallback) });
      return true;
    }
    cur = { key: key, list: clean, i: 0, ref: o.ref || '' };
    if (o.mode) setMode(o.mode, true);
    if (typeof o.volume === 'number' && readLocal('droit-music-vol') === null) {
      setVolume(o.volume, true);
    }
    var idx = typeof o.index === 'number' ? o.index : 0;
    loadTrackAt(idx, {
      startTime: o.startTime || 0,
      autoStart: Boolean(o.autoStart),
      allowGestureFallback: Boolean(o.allowGestureFallback)
    });
    return true;
  }

  function play(opts) {
    var o = opts || {};
    if (!audio.src) {
      if (cur.list.length) {
        loadTrackAt(cur.i, { autoStart: true, allowGestureFallback: Boolean(o.allowGestureFallback) });
      }
      return Promise.resolve(false);
    }
    if (document.prerendering) {
      if (prerenderQueued) return Promise.resolve(false);
      prerenderQueued = true;
      var queuedToken = playToken;
      return new Promise(function (resolve) {
        document.addEventListener('prerenderingchange', function () {
          prerenderQueued = false;
          if (queuedToken !== playToken) { resolve(false); return; }
          resolve(play(o));
        }, { once: true });
      });
    }
    var token = ++playToken;
    failed = false;
    var p = audio.play();
    if (p && p.then) {
      return p.then(function () {
        if (token !== playToken) return false;
        clearGestureUnlock();
        hasPlayed = true;
        userPaused = false;
        persistSession(true);
        paint();
        return true;
      }).catch(function (e) {
        if (token !== playToken) return false;
        if (e && e.name === 'NotAllowedError') {
          if (o.allowGestureFallback && !userPaused) {
            armGestureUnlock();
          } else {
            paint();
          }
          return false;
        }
        paint();
        return false;
      });
    }
    clearGestureUnlock();
    hasPlayed = true;
    userPaused = false;
    persistSession(true);
    paint();
    return Promise.resolve(true);
  }

  function pause(byUser) {
    playToken++;
    clearGestureUnlock();
    if (byUser !== false) userPaused = true;
    audio.pause();
    persistSession(true);
    paint();
  }

  function toggle() {
    if (audio.paused || failed) {
      userPaused = false;
      play({ allowGestureFallback: false });
    } else {
      pause(true);
    }
  }

  function step(delta) {
    if (!cur.list.length) return;
    var nextIdx = PlayerCore.resolveStepIndex(cur.list.length, cur.i, delta, mode);
    if (nextIdx < 0) return;
    clearGestureUnlock();
    userPaused = false;
    loadTrackAt(nextIdx, { autoStart: true, allowGestureFallback: false });
  }

  function playIndex(idx) {
    if (!cur.list.length || idx < 0 || idx >= cur.list.length) return;
    if (idx === cur.i && audio.src && !failed) {
      toggle();
      return;
    }
    clearGestureUnlock();
    userPaused = false;
    loadTrackAt(idx, { autoStart: true, allowGestureFallback: false });
  }

  function stop() {
    playToken++;
    clearGestureUnlock();
    hasPlayed = false;
    userPaused = true;
    pendingSeekTime = null;
    pendingSeekFraction = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    cur = { key: '', list: [], i: 0, ref: '' };
    failed = false;
    try { sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
    paint();
  }

  function setMode(next, skipStore) {
    mode = PlayerCore.normalizeMode(next);
    if (!skipStore) writeLocal('droit-music-mode', mode);
    paint();
    return mode;
  }

  function cycleMode() {
    return setMode(PlayerCore.nextMode(mode));
  }

  function setVolume(v, skipStore) {
    var clamped = PlayerCore.clampVolume(v, audio.volume);
    audio.volume = clamped;
    if (clamped > 0) {
      lastNonZeroVolume = clamped;
      if (audio.muted) {
        audio.muted = false;
        if (!skipStore) writeLocal('droit-music-muted', '0');
      }
    }
    if (!skipStore) writeLocal('droit-music-vol', clamped.toFixed(2));
    paint();
    return clamped;
  }

  function toggleMute() {
    if (audio.muted || audio.volume === 0) {
      audio.muted = false;
      if (audio.volume === 0) {
        audio.volume = lastNonZeroVolume > 0 ? lastNonZeroVolume : DEFAULT_VOLUME;
        writeLocal('droit-music-vol', audio.volume.toFixed(2));
      }
      writeLocal('droit-music-muted', '0');
    } else {
      audio.muted = true;
      writeLocal('droit-music-muted', '1');
    }
    paint();
    return audio.muted;
  }

  function seekFraction(fraction) {
    var f = Math.max(0, Math.min(1, Number(fraction) || 0));
    if (isFinite(audio.duration) && audio.duration > 0) {
      pendingSeekFraction = null;
      audio.currentTime = f * audio.duration;
      persistSession(true);
      paint();
    } else {
      pendingSeekFraction = f;
    }
  }

  function seekBy(deltaSec) {
    if (!isFinite(audio.duration) || audio.duration <= 0) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + deltaSec));
    paint();
  }

  function cancelPendingAutoplay(markPaused) {
    playToken++;
    clearGestureUnlock();
    if (markPaused) {
      userPaused = true;
      if (audio.paused) hasPlayed = false;
      persistSession(true);
    }
    paint();
  }

  function setDockHost(active) {
    dockHost = Boolean(active);
    paintDock();
  }

  function attemptAutoplay(tracks, opts) {
    var o = opts || {};
    var clean = (Array.isArray(tracks) ? tracks : []).map(sanitizeTrack).filter(Boolean);
    if (!clean.length) return { started: false, reason: 'empty' };

    var session = PlayerCore.parseSession(readSession(SESSION_KEY));
    var storedAutoplay = readLocal('droit-music-autoplay');

    // If a non-playlist track (e.g., from Weeks) was actively playing before navigation, restore it
    if (o.resume !== false && session && session.playing && !session.userPaused && session.key && session.key !== (o.key || 'dock-playlist')) {
      var inPlaylist = clean.some(function (t) { return t.src === session.src; });
      if (!inPlaylist) {
        userPaused = false;
        loadPlaylist([{
          src: session.src,
          title: session.title,
          artist: session.artist,
          cover: session.cover
        }], {
          key: session.key,
          ref: session.ref,
          index: 0,
          startTime: session.time,
          autoStart: true,
          allowGestureFallback: true
        });
        return { started: true, reason: 'resume-external' };
      }
    }

    var decision = PlayerCore.decideAutoplay({
      tracks: clean,
      configAutoplay: Boolean(o.autoplay),
      storedAutoplay: storedAutoplay,
      resume: o.resume !== false,
      session: session
    });

    if (decision.trackIndex < 0) return { started: false, reason: decision.reason };

    userPaused = decision.reason === 'user-paused';
    loadPlaylist(clean, {
      key: o.key || 'dock-playlist',
      mode: readLocal('droit-music-mode') || o.mode || 'loop',
      volume: o.volume,
      index: decision.trackIndex,
      startTime: decision.startTime,
      autoStart: decision.shouldStart,
      allowGestureFallback: decision.shouldStart
    });

    return { started: decision.shouldStart, reason: decision.reason };
  }

  // Lock screen / OS media keys (guarded so WebView quirks never abort playback)
  function meta() {
    var t = cur.list[cur.i];
    if (!t || !('mediaSession' in navigator) || !window.MediaMetadata) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title,
        artist: t.artist,
        artwork: t.cover ? [{ src: t.cover }] : []
      });
      navigator.mediaSession.setActionHandler('play', function () { play(); });
      navigator.mediaSession.setActionHandler('pause', function () { pause(true); });
      navigator.mediaSession.setActionHandler('previoustrack', cur.list.length > 1 ? function () { step(-1); } : null);
      navigator.mediaSession.setActionHandler('nexttrack', cur.list.length > 1 ? function () { step(1); } : null);
    } catch (_) {}
  }

  // Draw one embedded .mp widget (or fallback .mp-dock) from current state.
  function draw(rootEl, track, mine) {
    var playing = mine && !audio.paused && !failed;
    rootEl.classList.toggle('is-cur', mine);
    rootEl.classList.toggle('playing', playing);
    rootEl.classList.toggle('loading', mine && playing && audio.readyState < 3);
    rootEl.classList.toggle('failed', mine && failed);
    var set = function (sel, v) { var el = rootEl.querySelector(sel); if (el && el.textContent !== v) el.textContent = v; };
    set('.mp-title', track.title);
    set('.mp-artist', track.artist);
    var cv = rootEl.querySelector('.mp-cover');
    if (cv) {
      var bg = track.cover && PlayerCore.isSafeMediaUrl(track.cover) ? 'url("' + track.cover + '")' : '';
      if (cv.style.backgroundImage !== bg) cv.style.backgroundImage = bg;
      cv.classList.toggle('has', Boolean(bg));
    }
    var btn = rootEl.querySelector('.mp-play');
    if (btn) btn.setAttribute('aria-label', playing ? (btn.dataset.pause || T.pause) : (btn.dataset.play || T.play));
    time(rootEl, mine);
  }

  function time(rootEl, mine) {
    var d = mine ? audio.duration : NaN;
    var c = mine ? audio.currentTime : 0;
    var pct = isFinite(d) && d > 0 ? c / d * 100 : 0;
    var bar = rootEl.querySelector('.mp-bar');
    if (bar) {
      bar.style.setProperty('--p', pct.toFixed(2) + '%');
      bar.setAttribute('aria-valuenow', Math.round(pct));
      bar.setAttribute('aria-valuetext', mmss(c) + ' / ' + mmss(d));
    }
    var a = rootEl.querySelector('.mp-cur');
    var b = rootEl.querySelector('.mp-dur');
    if (mine && failed) {
      var l = rootEl.querySelector('.mp-list');
      if (a) a.textContent = (l && l.dataset.err) || T.err;
      if (b) b.textContent = '';
      return;
    }
    if (a) a.textContent = mmss(c);
    if (b) b.textContent = mine ? mmss(d) : (b.dataset.d || '--:--');
  }

  function hydrateMultiTrackWidget(mp, list) {
    if (list.length <= cur.list.length) return;
    var activeSrc = (cur.list[cur.i] && cur.list[cur.i].src) || '';
    var matchIdx = 0;
    for (var k = 0; k < list.length; k++) {
      if (list[k].src === activeSrc) {
        matchIdx = k;
        break;
      }
    }
    cur.list = list;
    cur.i = matchIdx;
    if (mp.dataset.ref) cur.ref = mp.dataset.ref;
    meta();
  }

  function paint() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(function () {
      all('.mp').forEach(function (mp) {
        var mine = isCur(mp);
        var list = tracksOf(mp);
        if (mine) hydrateMultiTrackWidget(mp, list);
        var i = mine ? cur.i : 0;
        draw(mp, list[i] || { title: '', artist: '' }, mine);
        all('.mp-list li', mp).forEach(function (li, k) { li.classList.toggle('on', mine && k === cur.i); });
        var pv = mp.querySelector('.mp-prev');
        var nx = mp.querySelector('.mp-next');
        if (pv) pv.disabled = mine ? (list.length < 2) : true;
        if (nx) nx.disabled = list.length < 2;
      });
      all('.mp-on').forEach(function (el) { el.classList.remove('mp-on'); });
      if (cur.ref && !audio.paused && !failed) {
        var el = document.getElementById(cur.ref);
        if (el) el.classList.add('mp-on');
      }
      paintDock();
      notify();
    });
  }

  // Fallback corner dock (only shown when the Widget Dock music panel is absent or hidden).
  function paintDock() {
    var want = !dockHost && !!cur.key && !visibleWidgets().length && (hasPlayed || !audio.paused);
    if (!want) {
      if (dock && !dock.hidden) dock.hidden = true;
      return;
    }
    if (!dock) {
      dock = document.createElement('div');
      dock.className = 'mp-dock';
      dock.setAttribute('role', 'region');
      dock.setAttribute('aria-label', T.play);
      dock.innerHTML =
        '<button type="button" class="mp-disc mp-play"><span class="mp-cover"></span>' +
        '<svg class="mp-i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>' +
        '<svg class="mp-i-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg></button>' +
        '<a class="mp-info" href="#"><b class="mp-title"></b><span class="mp-artist"></span><span class="mp-cur"></span></a>' +
        '<button type="button" class="mp-x" aria-label="' + T.close + '">×</button>' +
        '<div class="mp-bar" aria-hidden="true"><i></i></div>';
      document.body.appendChild(dock);
      dock.querySelector('.mp-x').addEventListener('click', stop);
      dock.querySelector('.mp-info').addEventListener('click', function (e) {
        e.preventDefault();
        if (!cur.ref) return;
        var target = '#' + cur.ref;
        if (location.hash === target) history.replaceState(null, '', location.pathname + location.search);
        if (document.getElementById(cur.ref)) location.hash = target;
      });
    }
    var info = dock.querySelector('.mp-info');
    info.title = cur.ref ? T.back : '';
    info.classList.toggle('nolink', !cur.ref || !document.getElementById(cur.ref));
    draw(dock, cur.list[cur.i] || { title: '', artist: '' }, true);
    if (dock.hidden) dock.hidden = false;
  }

  // Clicks on embedded .mp widgets or fallback .mp-dock
  document.addEventListener('click', function (e) {
    var mp = e.target.closest && e.target.closest('.mp');
    if (!mp) {
      if (dock && dock.contains(e.target) && e.target.closest('.mp-play')) toggle();
      return;
    }
    var li = e.target.closest('.mp-list [data-src]');
    if (li) {
      var k = all('.mp-list [data-src]', mp).indexOf(li);
      if (isCur(mp) && k === cur.i && !failed) toggle(); else start(mp, k);
      return;
    }
    if (e.target.closest('.mp-play')) { if (isCur(mp) && !failed) toggle(); else start(mp, isCur(mp) ? cur.i : 0); return; }
    if (e.target.closest('.mp-prev')) { if (isCur(mp)) step(-1); return; }
    if (e.target.closest('.mp-next')) { if (isCur(mp)) step(1); else start(mp, 1); }
  });

  // Seeking on embedded .mp widgets
  var seekAt = function (bar, x) {
    var r = bar.getBoundingClientRect();
    if (!r.width) return;
    var f = Math.max(0, Math.min(1, (x - r.left) / r.width));
    if (isFinite(audio.duration) && audio.duration > 0) {
      pendingSeekFraction = null;
      audio.currentTime = f * audio.duration;
      time(bar.closest('.mp'), true);
      notify();
    } else {
      pendingSeekFraction = f;
    }
  };
  document.addEventListener('pointerdown', function (e) {
    var bar = e.target.closest && e.target.closest('.mp .mp-bar');
    if (!bar) return;
    var mp = bar.closest('.mp');
    if (!isCur(mp) || failed) start(mp, isCur(mp) ? cur.i : 0);
    e.preventDefault();
    bar.setPointerCapture && bar.setPointerCapture(e.pointerId);
    bar.classList.add('drag');
    seekAt(bar, e.clientX);
    var move = function (ev) { seekAt(bar, ev.clientX); };
    var up = function () {
      bar.classList.remove('drag');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
  document.addEventListener('keydown', function (e) {
    var bar = e.target.closest && e.target.closest('.mp .mp-bar');
    if (!bar || !isCur(bar.closest('.mp')) || !isFinite(audio.duration)) return;
    var d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
    if (e.key === 'Home') audio.currentTime = 0;
    else if (e.key === 'End') audio.currentTime = audio.duration - 0.5;
    else if (d) audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + d));
    else return;
    e.preventDefault();
  });

  ['play', 'pause', 'waiting', 'playing', 'canplay', 'durationchange'].forEach(function (ev) {
    audio.addEventListener(ev, paint);
  });
  audio.addEventListener('loadedmetadata', function () {
    applyPendingSeek();
    paint();
  });
  audio.addEventListener('timeupdate', function () {
    all('.mp').forEach(function (mp) { if (isCur(mp)) time(mp, true); });
    if (dock && !dock.hidden) time(dock, true);
    persistSession(false);
    notify();
  });
  audio.addEventListener('ended', function () {
    var nextIdx = PlayerCore.resolveEndedIndex(cur.list.length, cur.i, mode);
    if (nextIdx >= 0) {
      if (nextIdx === cur.i) {
        audio.currentTime = 0;
        play({ allowGestureFallback: false });
      } else {
        loadTrackAt(nextIdx, { autoStart: true, allowGestureFallback: false });
      }
    } else {
      audio.currentTime = 0;
      paint();
    }
  });
  audio.addEventListener('error', function () {
    if (!audio.getAttribute('src')) return;
    clearGestureUnlock();
    failed = true;
    paint();
  });

  window.addEventListener('pagehide', function () { persistSession(true); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') persistSession(true);
  });

  if (window.MutationObserver) {
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) {
        var nodes = Array.prototype.slice.call(ms[i].addedNodes).concat(Array.prototype.slice.call(ms[i].removedNodes));
        for (var j = 0; j < nodes.length; j++) {
          var n = nodes[j];
          if (n.nodeType === 1 && n !== dock && (n.classList.contains('mp') || (n.querySelector && n.querySelector('.mp')))) {
            paint();
            return;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  root.DROIT_PLAYER = {
    _core: PlayerCore,
    loadPlaylist: loadPlaylist,
    attemptAutoplay: attemptAutoplay,
    cancelPendingAutoplay: cancelPendingAutoplay,
    play: play,
    pause: pause,
    toggle: toggle,
    stop: stop,
    next: function () { step(1); },
    prev: function () { step(-1); },
    playIndex: playIndex,
    seekFraction: seekFraction,
    seekBy: seekBy,
    setMode: setMode,
    cycleMode: cycleMode,
    setVolume: setVolume,
    toggleMute: toggleMute,
    setDockHost: setDockHost,
    getState: buildState,
    subscribe: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      fn(buildState());
      return function () {
        listeners = listeners.filter(function (l) { return l !== fn; });
      };
    }
  };

  paint();
})(typeof window !== 'undefined' ? window : globalThis);
