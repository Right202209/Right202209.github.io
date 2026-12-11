// Modular Widget Dock (evolved from Droit Bot Guide).
// Hosts pluggable mini-widgets (Music Player with proactive playback, Quick Tools, Site Guide).
(function (root) {
  'use strict';

  var DockCore = {
    resolveInitialTab: function (availableIds, storedTab, defaultTab) {
      var list = Array.isArray(availableIds) ? availableIds : [];
      if (!list.length) return '';
      if (storedTab && list.indexOf(storedTab) > -1) return storedTab;
      if (defaultTab && list.indexOf(defaultTab) > -1) return defaultTab;
      return list[0];
    },

    filterSearchHits: function (index, query, lang, limit) {
      var q = String(query || '').trim().toLowerCase();
      if (!q || !Array.isArray(index)) return [];
      var max = typeof limit === 'number' && limit > 0 ? limit : 4;
      var out = [];
      for (var i = 0; i < index.length && out.length < max; i++) {
        var p = index[i];
        if (!p || p.lang !== lang) continue;
        var hay = (String(p.title || '') + ' ' + String(p.text || '')).toLowerCase();
        if (hay.indexOf(q) > -1) out.push(p);
      }
      return out;
    },

    computeMiniBarState: function (playerState, isPopoutOpen) {
      var st = playerState || {};
      var hasTrack = Boolean(st.track && st.track.title);
      var mode = 'idle';
      if (st.waitingGesture && hasTrack) mode = 'waiting';
      else if (st.playing && !st.failed && hasTrack) mode = 'playing';
      else if (hasTrack && st.key && st.hasPlayed) mode = 'paused';

      return {
        mode: mode,
        showMini: !isPopoutOpen && mode !== 'idle',
        fabPlaying: mode === 'playing',
        hasMultiple: Array.isArray(st.list) && st.list.length > 1
      };
    }
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = { DockCore: DockCore };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var dock = document.getElementById('droit-bot');
  if (!dock) return;

  var DOCK_PLAYLIST_KEY = 'dock-playlist';
  var fab = dock.querySelector('[data-bot-fab]');
  var popout = dock.querySelector('#bot-popout');
  var bubble = dock.querySelector('[data-bot-bubble]');
  var mini = dock.querySelector('[data-bot-mini]');
  var tabsWrap = dock.querySelector('[data-widget-tabs]');
  var panelsWrap = dock.querySelector('[data-widget-panels]');
  var musicRoot = dock.querySelector('[data-music-widget]');
  var musicCfg = null;
  var musicCfgEl = document.getElementById('droit-music-cfg');
  if (musicCfgEl) {
    try { musicCfg = JSON.parse(musicCfgEl.textContent || '{}'); } catch (_) { musicCfg = null; }
  }
  var hasMusicWidget = Boolean(musicRoot && musicCfg);

  var readStore = function (k) { try { return localStorage.getItem(k); } catch (_) { return null; } };
  var writeStore = function (k, v) { try { localStorage.setItem(k, v); } catch (_) {} };
  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var activeTabId = '';
  var lastPlayerState = null;

  var isSafeWidgetId = function (id) {
    return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(id);
  };

  var getTabIds = function () {
    if (!tabsWrap) return [];
    return Array.prototype.slice.call(tabsWrap.querySelectorAll('[data-widget-tab]')).map(function (b) {
      return b.dataset.widgetTab;
    });
  };

  var selectWidget = function (id, opts) {
    var o = opts || {};
    var ids = getTabIds();
    if (!ids.length) return '';
    var target = ids.indexOf(id) > -1 ? id : ids[0];
    activeTabId = target;
    Array.prototype.forEach.call(tabsWrap.querySelectorAll('[data-widget-tab]'), function (btn) {
      var on = btn.dataset.widgetTab === target;
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
      btn.classList.toggle('is-active', on);
      if (on && o.focusTab) btn.focus({ preventScroll: true });
    });
    Array.prototype.forEach.call(panelsWrap.querySelectorAll('[data-widget-panel]'), function (panel) {
      panel.hidden = panel.dataset.widgetPanel !== target;
    });
    if (!o.skipStore) writeStore('droit-dock-tab', target);
    return target;
  };

  var setBadge = function (widgetId, active) {
    if (!isSafeWidgetId(widgetId)) return;
    var dot = dock.querySelector('[data-widget-badge="' + widgetId + '"]');
    if (dot) dot.classList.toggle('is-on', Boolean(active));
  };

  var syncSearchToggle = function (visible) {
    if (window.DROIT_SYNC_BOT_TOGGLE) {
      window.DROIT_SYNC_BOT_TOGGLE(visible);
      return;
    }
    var btn = document.querySelector('[data-bot-toggle]');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(visible));
    btn.textContent = visible ? btn.dataset.on : btn.dataset.off;
  };

  var refreshMiniBar = function () {
    var vm = DockCore.computeMiniBarState(lastPlayerState, !popout.hidden);
    if (mini) {
      mini.hidden = !vm.showMini;
      mini.dataset.state = vm.mode;
    }
    fab.classList.toggle('is-playing', vm.fabPlaying);

    if (bubble) {
      var bubbleDismissed = readStore('droit-bot-bubble-dismissed') === '1';
      bubble.hidden = !popout.hidden || vm.showMini || bubbleDismissed;
    }

    if (!mini) return;
    var textEl = mini.querySelector('[data-mini-text]');
    var playBtn = mini.querySelector('[data-mini-play]');
    var nextBtn = mini.querySelector('[data-mini-next]');
    var dismissBtn = mini.querySelector('[data-mini-dismiss]');

    if (vm.mode === 'waiting' && lastPlayerState && lastPlayerState.track) {
      var waitLabel = (musicCfg && musicCfg.labels && musicCfg.labels.autoplayWaiting) || 'Tap to play';
      if (textEl) textEl.textContent = waitLabel + ' · ' + lastPlayerState.track.title;
    } else if (lastPlayerState && lastPlayerState.track && textEl) {
      textEl.textContent = lastPlayerState.track.title;
    }

    if (playBtn) {
      playBtn.classList.toggle('is-playing', vm.mode === 'playing');
      var lbls = (musicCfg && musicCfg.labels) || {};
      playBtn.setAttribute('aria-label', vm.mode === 'playing' ? (lbls.pause || 'Pause') : (lbls.play || 'Play'));
    }
    if (nextBtn) nextBtn.hidden = !vm.hasMultiple || vm.mode === 'waiting';
    if (dismissBtn) dismissBtn.hidden = vm.mode !== 'waiting';
  };

  var focusPopout = function () {
    if (activeTabId === 'guide') {
      var gInput = dock.querySelector('[data-bot-input]');
      if (gInput) { gInput.focus({ preventScroll: true }); return; }
    }
    var activeTab = tabsWrap && tabsWrap.querySelector('[data-widget-tab][aria-selected="true"]');
    if (activeTab) { activeTab.focus({ preventScroll: true }); return; }
    var closeBtn = popout.querySelector('[data-bot-close]');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  };

  var openPanel = function (widgetId) {
    if (widgetId) selectWidget(widgetId);
    else if (!activeTabId) selectWidget(DockCore.resolveInitialTab(getTabIds(), readStore('droit-dock-tab'), dock.dataset.defaultWidget));
    popout.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    writeStore('droit-bot-bubble-dismissed', '1');
    refreshMiniBar();
    focusPopout();
  };

  var closePanel = function (skipFocus) {
    var wasInside = popout.contains(document.activeElement);
    popout.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    refreshMiniBar();
    if (!skipFocus && wasInside && !dock.hidden) {
      fab.focus({ preventScroll: true });
    }
  };

  var setBotVisible = function (visible) {
    dock.hidden = !visible;
    writeStore('droit-bot-hidden', visible ? '0' : '1');
    syncSearchToggle(visible);
    if (window.DROIT_PLAYER && window.DROIT_PLAYER.setDockHost) {
      window.DROIT_PLAYER.setDockHost(Boolean(visible && hasMusicWidget));
    }
    if (!visible) closePanel(true);
    else refreshMiniBar();
  };

  // Register a custom widget dynamically into the dock
  var registerWidget = function (def) {
    if (!def || !isSafeWidgetId(def.id) || !tabsWrap || !panelsWrap) return false;
    var id = def.id;
    if (tabsWrap.querySelector('[data-widget-tab="' + id + '"]')) return false;

    var tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'wd-tab';
    tab.setAttribute('role', 'tab');
    tab.id = 'wd-tab-' + id;
    tab.setAttribute('aria-controls', 'wd-panel-' + id);
    tab.setAttribute('aria-selected', 'false');
    tab.tabIndex = -1;
    tab.dataset.widgetTab = id;

    if (def.icon) {
      var ico = document.createElement('span');
      ico.className = 'wd-tab-ico';
      ico.setAttribute('aria-hidden', 'true');
      ico.textContent = String(def.icon);
      tab.appendChild(ico);
    }
    var lbl = document.createElement('span');
    lbl.textContent = String(def.label || id);
    tab.appendChild(lbl);

    var dot = document.createElement('i');
    dot.className = 'wd-tab-dot';
    dot.dataset.widgetBadge = id;
    dot.setAttribute('aria-hidden', 'true');
    tab.appendChild(dot);

    var panel = document.createElement('div');
    panel.className = 'wd-panel';
    panel.setAttribute('role', 'tabpanel');
    panel.id = 'wd-panel-' + id;
    panel.setAttribute('aria-labelledby', tab.id);
    panel.dataset.widgetPanel = id;
    panel.hidden = true;

    tabsWrap.appendChild(tab);
    panelsWrap.appendChild(panel);

    if (typeof def.mount === 'function') {
      try { def.mount(panel, api); } catch (_) {}
    }
    return true;
  };

  var api = {
    open: openPanel,
    close: closePanel,
    selectWidget: selectWidget,
    setVisible: setBotVisible,
    setBadge: setBadge,
    registerWidget: registerWidget
  };

  window.DROIT_WIDGET_DOCK = api;
  window.DROIT_BOT_SET_VISIBLE = setBotVisible;
  window.DROIT_BOT_CLOSE = function () { closePanel(true); };

  // Initialize tabs
  selectWidget(
    DockCore.resolveInitialTab(getTabIds(), readStore('droit-dock-tab'), dock.dataset.defaultWidget),
    { skipStore: true }
  );

  // Restore persisted visibility & bubble state
  var applyStoredVisibility = function () {
    var hidden = readStore('droit-bot-hidden') === '1';
    dock.hidden = hidden;
    syncSearchToggle(!hidden);
    if (window.DROIT_PLAYER && window.DROIT_PLAYER.setDockHost) {
      window.DROIT_PLAYER.setDockHost(Boolean(!hidden && hasMusicWidget));
    }
    if (bubble && readStore('droit-bot-bubble-dismissed') === '1') {
      bubble.hidden = true;
    }
    return hidden;
  };
  applyStoredVisibility();

  // Tablist clicks & keyboard arrows
  if (tabsWrap) {
    tabsWrap.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-widget-tab]');
      if (btn) selectWidget(btn.dataset.widgetTab);
    });
    tabsWrap.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      var ids = getTabIds();
      if (ids.length < 2) return;
      var idx = ids.indexOf(activeTabId);
      var nextIdx = idx;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % ids.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + ids.length) % ids.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = ids.length - 1;
      e.preventDefault();
      selectWidget(ids[nextIdx], { focusTab: true });
    });
  }

  // Launcher & dock controls
  fab.addEventListener('click', function () {
    popout.hidden ? openPanel() : closePanel();
  });

  dock.addEventListener('click', function (e) {
    if (e.target.closest('[data-bot-close]') || e.target.closest('[data-bot-dismiss]')) {
      closePanel();
      return;
    }
    if (e.target.closest('[data-bot-hide]')) {
      if (window.DROIT_PLAYER && window.DROIT_PLAYER.cancelPendingAutoplay) {
        window.DROIT_PLAYER.cancelPendingAutoplay(true);
      }
      setBotVisible(false);
      return;
    }
    if (e.target.closest('[data-bot-bubble-close]')) {
      if (bubble) bubble.hidden = true;
      writeStore('droit-bot-bubble-dismissed', '1');
      return;
    }
    if (e.target.closest('[data-bubble-open]')) {
      openPanel();
      return;
    }
    if (e.target.closest('[data-bot-close-after]')) {
      closePanel(true);
      return;
    }
    if (e.target.closest('[data-dock-top]')) {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
      closePanel(true);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !popout.hidden) closePanel();
  });

  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-bot-restore]')) {
      e.preventDefault();
      setBotVisible(true);
      openPanel();
    }
  });

  // ── Built-in Widget 1: Music Player (unified with window.DROIT_PLAYER) ──
  var player = window.DROIT_PLAYER;

  if (hasMusicWidget && player) {
    var tracks = Array.isArray(musicCfg.tracks) ? musicCfg.tracks : [];
    var labels = musicCfg.labels || {};
    var titleEl = musicRoot.querySelector('[data-music-title]');
    var artistEl = musicRoot.querySelector('[data-music-artist]');
    var sourceEl = musicRoot.querySelector('[data-music-source]');
    var coverEl = musicRoot.querySelector('[data-music-cover]');
    var seekEl = musicRoot.querySelector('[data-music-seek]');
    var curEl = musicRoot.querySelector('[data-music-cur]');
    var durEl = musicRoot.querySelector('[data-music-dur]');
    var modeBtn = musicRoot.querySelector('[data-music-mode]');
    var prevBtn = musicRoot.querySelector('[data-music-prev]');
    var nextBtn = musicRoot.querySelector('[data-music-next]');
    var muteBtn = musicRoot.querySelector('[data-music-mute]');
    var volInput = musicRoot.querySelector('[data-music-vol]');
    var autoBtn = musicRoot.querySelector('[data-music-autoplay]');
    var autoHint = musicRoot.querySelector('[data-music-autoplay-hint]');
    var listEl = musicRoot.querySelector('[data-music-list]');
    var playBtns = Array.prototype.slice.call(musicRoot.querySelectorAll('[data-music-play]'));
    var fmtTime = player._core ? player._core.formatTime : function () { return '--:--'; };
    var safeUrl = player._core ? player._core.isSafeMediaUrl : function () { return false; };

    var isAutoplayOn = function () {
      var stored = readStore('droit-music-autoplay');
      return stored === '1' || (stored === null && Boolean(musicCfg.autoplay));
    };

    var renderAutoplayControl = function (waiting) {
      var on = isAutoplayOn();
      if (autoBtn) {
        autoBtn.setAttribute('aria-checked', String(on));
        autoBtn.classList.toggle('is-on', on);
      }
      if (autoHint) {
        if (waiting) autoHint.textContent = labels.autoplayWaiting || '';
        else autoHint.textContent = on ? (labels.autoplayHintOn || '') : (labels.autoplayHintOff || '');
      }
    };

    var ensureDockPlaylist = function (index, autoStart) {
      if (!tracks.length) return;
      player.loadPlaylist(tracks, {
        key: DOCK_PLAYLIST_KEY,
        mode: readStore('droit-music-mode') || musicCfg.mode || 'loop',
        volume: musicCfg.volume,
        index: typeof index === 'number' ? index : 0,
        autoStart: autoStart !== false,
        allowGestureFallback: false
      });
    };

    var renderMusic = function (state) {
      lastPlayerState = state;
      var hasTrack = Boolean(state && state.track);
      var isDockList = state && state.key === DOCK_PLAYLIST_KEY;
      var playing = Boolean(state && state.playing);
      var loading = Boolean(state && state.loading);
      var failed = Boolean(state && state.failed);

      musicRoot.classList.toggle('is-playing', playing);
      musicRoot.classList.toggle('is-loading', loading);
      musicRoot.classList.toggle('is-failed', failed);

      var displayTrack = hasTrack ? state.track : (tracks[0] || null);
      if (titleEl) {
        titleEl.textContent = displayTrack ? (displayTrack.title || labels.idleTitle || '') : (labels.idleTitle || '');
      }
      if (artistEl) {
        artistEl.textContent = displayTrack ? (displayTrack.artist || '') : (labels.idleArtist || '');
      }
      if (sourceEl) {
        sourceEl.hidden = !(state && state.key && !isDockList);
      }
      if (coverEl) {
        var cov = displayTrack && safeUrl(displayTrack.cover) ? displayTrack.cover : '';
        var bg = cov ? 'url("' + cov + '")' : '';
        if (coverEl.style.backgroundImage !== bg) coverEl.style.backgroundImage = bg;
        coverEl.classList.toggle('has-cover', Boolean(cov));
      }

      playBtns.forEach(function (b) {
        var lbl = playing ? (labels.pause || 'Pause') : (labels.play || 'Play');
        b.setAttribute('aria-label', lbl);
        b.title = lbl;
      });

      var d = state ? state.duration : NaN;
      var c = state ? state.currentTime : 0;
      var pct = isFinite(d) && d > 0 ? Math.max(0, Math.min(100, (c / d) * 100)) : 0;
      if (seekEl) {
        seekEl.style.setProperty('--p', pct.toFixed(2) + '%');
        seekEl.setAttribute('aria-valuenow', String(Math.round(pct)));
        seekEl.setAttribute('aria-valuetext', fmtTime(c) + ' / ' + fmtTime(d));
      }
      if (curEl) curEl.textContent = failed ? (labels.error || 'Playback error') : fmtTime(c);
      if (durEl) durEl.textContent = failed ? '' : fmtTime(d);

      var listLen = state && state.list && state.list.length ? state.list.length : tracks.length;
      if (prevBtn) prevBtn.disabled = listLen < 2;
      if (nextBtn) nextBtn.disabled = listLen < 2;

      if (modeBtn && state) {
        modeBtn.dataset.mode = state.mode || 'loop';
        var mLbl = state.mode === 'one' ? labels.modeOne : state.mode === 'shuffle' ? labels.modeShuffle : labels.modeLoop;
        modeBtn.setAttribute('aria-label', mLbl || state.mode);
        modeBtn.title = mLbl || state.mode;
      }

      if (muteBtn && state) {
        var isMuted = state.muted || state.volume === 0;
        muteBtn.classList.toggle('is-muted', isMuted);
        var vLbl = isMuted ? (labels.unmute || 'Unmute') : (labels.mute || 'Mute');
        muteBtn.setAttribute('aria-label', vLbl);
        muteBtn.title = vLbl;
      }
      if (volInput && state && document.activeElement !== volInput) {
        volInput.value = String(state.muted ? 0 : state.volume);
      }

      if (listEl) {
        Array.prototype.forEach.call(listEl.querySelectorAll('li[data-track-idx]'), function (li) {
          var idx = Number(li.dataset.trackIdx);
          var active = Boolean(isDockList && idx === state.index);
          li.classList.toggle('is-active', active);
          var btn = li.querySelector('.wd-track-btn');
          if (btn) {
            if (active) btn.setAttribute('aria-current', 'true');
            else btn.removeAttribute('aria-current');
          }
        });
      }

      renderAutoplayControl(Boolean(state && state.waitingGesture));
      setBadge('music', playing);
      refreshMiniBar();
    };

    // Music panel actions
    musicRoot.addEventListener('click', function (e) {
      if (e.target.closest('[data-music-play]')) {
        var st = player.getState();
        if (!st.key) ensureDockPlaylist(0, true);
        else player.toggle();
        return;
      }
      if (e.target.closest('[data-music-prev]')) {
        var stP = player.getState();
        if (!stP.key) ensureDockPlaylist(tracks.length - 1, true);
        else player.prev();
        return;
      }
      if (e.target.closest('[data-music-next]')) {
        var stN = player.getState();
        if (!stN.key) ensureDockPlaylist(tracks.length > 1 ? 1 : 0, true);
        else player.next();
        return;
      }
      if (e.target.closest('[data-music-mode]')) {
        player.cycleMode();
        return;
      }
      if (e.target.closest('[data-music-mute]')) {
        player.toggleMute();
        return;
      }
      if (e.target.closest('[data-music-autoplay]')) {
        var nextOn = !isAutoplayOn();
        writeStore('droit-music-autoplay', nextOn ? '1' : '0');
        if (nextOn) {
          var stA = player.getState();
          if (!stA.key) ensureDockPlaylist(0, true);
          else if (!stA.playing) player.play({ allowGestureFallback: false });
        } else {
          player.cancelPendingAutoplay(true);
        }
        renderAutoplayControl(player.getState().waitingGesture);
        return;
      }
      var trBtn = e.target.closest('[data-music-track]');
      if (trBtn) {
        var idx = Number(trBtn.dataset.musicTrack);
        if (!isFinite(idx) || idx < 0 || idx >= tracks.length) return;
        var curSt = player.getState();
        if (curSt.key !== DOCK_PLAYLIST_KEY) ensureDockPlaylist(idx, true);
        else player.playIndex(idx);
      }
    });

    if (volInput) {
      volInput.addEventListener('input', function () {
        player.setVolume(Number(volInput.value));
      });
    }

    if (seekEl) {
      var seekFromClientX = function (x) {
        var r = seekEl.getBoundingClientRect();
        if (!r.width) return;
        var f = Math.max(0, Math.min(1, (x - r.left) / r.width));
        if (!player.getState().key) ensureDockPlaylist(0, true);
        player.seekFraction(f);
      };
      seekEl.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (seekEl.setPointerCapture) seekEl.setPointerCapture(e.pointerId);
        seekEl.classList.add('is-dragging');
        seekFromClientX(e.clientX);
        var onMove = function (ev) { seekFromClientX(ev.clientX); };
        var onUp = function () {
          seekEl.classList.remove('is-dragging');
          seekEl.removeEventListener('pointermove', onMove);
          seekEl.removeEventListener('pointerup', onUp);
          seekEl.removeEventListener('pointercancel', onUp);
        };
        seekEl.addEventListener('pointermove', onMove);
        seekEl.addEventListener('pointerup', onUp);
        seekEl.addEventListener('pointercancel', onUp);
      });
      seekEl.addEventListener('keydown', function (e) {
        var d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
        if (e.key === 'Home') { e.preventDefault(); player.seekFraction(0); }
        else if (e.key === 'End') { e.preventDefault(); player.seekFraction(0.995); }
        else if (d) { e.preventDefault(); player.seekBy(d); }
      });
    }

    // Mini-bar & idle-bubble music shortcuts
    dock.addEventListener('click', function (e) {
      if (e.target.closest('[data-bubble-play]')) {
        writeStore('droit-bot-bubble-dismissed', '1');
        var stB = player.getState();
        if (!stB.key) ensureDockPlaylist(0, true);
        else if (!stB.playing) player.play({ allowGestureFallback: false });
        return;
      }
      if (e.target.closest('[data-mini-open]')) {
        var stM = player.getState();
        if (stM.waitingGesture) {
          player.play({ allowGestureFallback: false });
        } else {
          openPanel('music');
        }
        return;
      }
      if (e.target.closest('[data-mini-play]')) {
        var stMP = player.getState();
        if (!stMP.key) ensureDockPlaylist(0, true);
        else player.toggle();
        return;
      }
      if (e.target.closest('[data-mini-next]')) {
        player.next();
        return;
      }
      if (e.target.closest('[data-mini-dismiss]')) {
        player.cancelPendingAutoplay(true);
      }
    });

    player.subscribe(renderMusic);

    // Defer proactive playback / session resume until page is actually active (never during Speculation Rules prerender)
    var initAutoplay = function () {
      var hiddenNow = applyStoredVisibility();
      if (tracks.length && !hiddenNow) {
        player.attemptAutoplay(tracks, {
          key: DOCK_PLAYLIST_KEY,
          autoplay: Boolean(musicCfg.autoplay),
          resume: musicCfg.resume !== false,
          mode: musicCfg.mode || 'loop',
          volume: musicCfg.volume
        });
      }
    };
    if (document.prerendering) {
      document.addEventListener('prerenderingchange', initAutoplay, { once: true });
    } else {
      initAutoplay();
    }
  } else if (document.prerendering) {
    document.addEventListener('prerenderingchange', applyStoredVisibility, { once: true });
  }

  // ── Built-in Widget 3: Site Guide inline quick search ──
  var form = dock.querySelector('[data-bot-form]');
  var input = dock.querySelector('[data-bot-input]');
  var hitsEl = dock.querySelector('[data-bot-hits]');
  var searchCache = null;

  var loadIndex = function () {
    if (searchCache) return Promise.resolve(searchCache);
    if (!window.SEARCH_INDEX) return Promise.resolve([]);
    return fetch(window.SEARCH_INDEX)
      .then(function (r) { return r.json(); })
      .then(function (d) { searchCache = Array.isArray(d) ? d : []; return searchCache; })
      .catch(function () { return []; });
  };

  var renderHits = function (query) {
    if (!hitsEl) return [];
    while (hitsEl.firstChild) hitsEl.removeChild(hitsEl.firstChild);
    var hits = DockCore.filterSearchHits(searchCache, query, document.documentElement.lang, 4);
    if (!hits.length) {
      hitsEl.hidden = true;
      return [];
    }
    hits.forEach(function (h) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = h.url;
      var tSpan = document.createElement('span');
      tSpan.textContent = h.title || '';
      var sm = document.createElement('small');
      sm.textContent = h.date || '';
      a.appendChild(tSpan);
      a.appendChild(sm);
      li.appendChild(a);
      hitsEl.appendChild(li);
    });
    hitsEl.hidden = false;
    return hits;
  };

  if (input && form) {
    input.addEventListener('input', function () {
      loadIndex().then(function () { renderHits(input.value); });
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      loadIndex().then(function () {
        var hits = renderHits(input.value);
        if (hits.length && hits[0].url) {
          location.href = hits[0].url;
        } else {
          var searchOpen = document.getElementById('search-open');
          var searchInput = document.getElementById('search-input');
          closePanel(true);
          if (searchOpen) searchOpen.click();
          if (searchInput && input.value.trim()) {
            searchInput.value = input.value.trim();
            searchInput.dispatchEvent(new Event('input'));
          }
        }
      });
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
