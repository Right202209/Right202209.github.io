'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const playerMod = require(path.resolve(__dirname, '../../assets/js/player.js'));
const dockMod = require(path.resolve(__dirname, '../../assets/js/bot.js'));

const P = playerMod.PlayerCore;
const D = dockMod.DockCore;

test('PlayerCore.formatTime formats valid seconds and handles invalid inputs', () => {
  assert.equal(P.formatTime(0), '0:00');
  assert.equal(P.formatTime(5), '0:05');
  assert.equal(P.formatTime(65.9), '1:05');
  assert.equal(P.formatTime(3661), '61:01');
  assert.equal(P.formatTime(NaN), '--:--');
  assert.equal(P.formatTime(-3), '--:--');
  assert.equal(P.formatTime(Infinity), '--:--');
});

test('PlayerCore.clampVolume clamps to [0, 1] and falls back on non-numeric', () => {
  assert.equal(P.clampVolume(0.5), 0.5);
  assert.equal(P.clampVolume(-0.2), 0);
  assert.equal(P.clampVolume(1.8), 1);
  assert.equal(P.clampVolume('bad', 0.72), 0.72);
  assert.equal(P.clampVolume(NaN, 0.72), 0.72);
});

test('PlayerCore.nextMode cycles loop -> one -> shuffle -> loop', () => {
  assert.equal(P.nextMode('loop'), 'one');
  assert.equal(P.nextMode('one'), 'shuffle');
  assert.equal(P.nextMode('shuffle'), 'loop');
  assert.equal(P.nextMode('unknown'), 'loop');
});

test('PlayerCore.resolveStepIndex wraps cleanly for loop/one and avoids repeat for shuffle', () => {
  assert.equal(P.resolveStepIndex(0, 0, 1, 'loop'), -1);
  assert.equal(P.resolveStepIndex(3, 2, 1, 'loop'), 0);
  assert.equal(P.resolveStepIndex(3, 0, -1, 'loop'), 2);
  assert.equal(P.resolveStepIndex(1, 0, 1, 'loop'), 0);
  // Shuffle with 3 items and current = 1 should never return 1
  const picked = P.resolveStepIndex(3, 1, 1, 'shuffle', () => 0.5);
  assert.notEqual(picked, 1);
  assert.ok(picked >= 0 && picked < 3);
  // Shuffle with 1 item returns 0
  assert.equal(P.resolveStepIndex(1, 0, 1, 'shuffle', () => 0.4), 0);
});

test('PlayerCore.resolveEndedIndex handles one, loop, and shuffle modes', () => {
  assert.equal(P.resolveEndedIndex(3, 1, 'one'), 1);
  assert.equal(P.resolveEndedIndex(3, 2, 'loop'), 0);
  assert.equal(P.resolveEndedIndex(3, 0, 'loop'), 1);
  const shuffled = P.resolveEndedIndex(3, 0, 'shuffle', () => 0.0);
  assert.notEqual(shuffled, 0);
  assert.equal(P.resolveEndedIndex(0, 0, 'loop'), -1);
});

test('PlayerCore.isSafeMediaUrl allows http(s) and relative paths, rejects unsafe schemes and CSS-breaking chars', () => {
  assert.equal(P.isSafeMediaUrl('https://imgbed.droite.ggff.net/file/music/a.m4a'), true);
  assert.equal(P.isSafeMediaUrl('http://localhost:4000/assets/audio/a.mp3'), true);
  assert.equal(P.isSafeMediaUrl('/assets/audio/song.mp3'), true);
  assert.equal(P.isSafeMediaUrl('./song.mp3'), true);
  assert.equal(P.isSafeMediaUrl('../audio/song.mp3'), true);
  assert.equal(P.isSafeMediaUrl('//evil.example/a.mp3'), false);
  assert.equal(P.isSafeMediaUrl('https://example.com/a"b.jpg'), false);
  assert.equal(P.isSafeMediaUrl('https://example.com/a\\b.jpg'), false);
  assert.equal(P.isSafeMediaUrl('https://example.com/a\nb.jpg'), false);
  assert.equal(P.isSafeMediaUrl('javascript:alert(1)'), false);
  assert.equal(P.isSafeMediaUrl('data:text/html,hi'), false);
  assert.equal(P.isSafeMediaUrl(''), false);
  assert.equal(P.isSafeMediaUrl(null), false);
});

test('PlayerCore.parseSession validates snapshot and rejects expired or malformed data', () => {
  const now = 1_000_000;
  const good = JSON.stringify({
    src: 'https://imgbed.droite.ggff.net/file/music/a.m4a',
    title: 'Song A',
    artist: 'Artist',
    time: 42.5,
    playing: true,
    userPaused: false,
    ts: now - 5000
  });
  const parsed = P.parseSession(good, 3600_000, now);
  assert.equal(parsed.src, 'https://imgbed.droite.ggff.net/file/music/a.m4a');
  assert.equal(parsed.time, 42.5);
  assert.equal(parsed.playing, true);
  assert.equal(parsed.userPaused, false);

  // Expired
  const expired = JSON.stringify({ src: '/a.mp3', time: 10, playing: true, ts: now - 4000_000 });
  assert.equal(P.parseSession(expired, 3600_000, now), null);

  // Unsafe src
  const unsafe = JSON.stringify({ src: 'javascript:alert(1)', time: 10, playing: true, ts: now });
  assert.equal(P.parseSession(unsafe, 3600_000, now), null);

  // Invalid JSON
  assert.equal(P.parseSession('{broken', 3600_000, now), null);
});

test('PlayerCore.decideAutoplay respects user pause, stored preference, and session resume', () => {
  const tracks = [
    { src: '/a.mp3', title: 'A' },
    { src: '/b.mp3', title: 'B' }
  ];

  // Fresh visit with configAutoplay: true -> should auto start track 0
  const fresh = P.decideAutoplay({
    tracks,
    configAutoplay: true,
    storedAutoplay: null,
    resume: true,
    session: null
  });
  assert.deepEqual(fresh, { shouldStart: true, trackIndex: 0, startTime: 0, reason: 'autoplay' });

  // User explicitly paused previously -> must NOT auto start, but restores track & time
  const paused = P.decideAutoplay({
    tracks,
    configAutoplay: true,
    storedAutoplay: null,
    resume: true,
    session: { src: '/b.mp3', time: 33, playing: false, userPaused: true }
  });
  assert.deepEqual(paused, { shouldStart: false, trackIndex: 1, startTime: 33, reason: 'user-paused' });

  // User disabled autoplay in UI ('0') -> does not auto start on fresh visit
  const optedOut = P.decideAutoplay({
    tracks,
    configAutoplay: true,
    storedAutoplay: '0',
    resume: true,
    session: null
  });
  assert.deepEqual(optedOut, { shouldStart: false, trackIndex: 0, startTime: 0, reason: 'disabled' });

  // User disabled autoplay, but actively played track 2 and navigated to another page -> resumes!
  const activeResume = P.decideAutoplay({
    tracks,
    configAutoplay: false,
    storedAutoplay: '0',
    resume: true,
    session: { src: '/b.mp3', time: 18.2, playing: true, userPaused: false }
  });
  assert.deepEqual(activeResume, { shouldStart: true, trackIndex: 1, startTime: 18.2, reason: 'resume' });

  // Empty tracks -> never start
  const empty = P.decideAutoplay({
    tracks: [],
    configAutoplay: true,
    storedAutoplay: '1',
    resume: true,
    session: null
  });
  assert.deepEqual(empty, { shouldStart: false, trackIndex: -1, startTime: 0, reason: 'empty' });
});

test('DockCore.resolveInitialTab falls back cleanly', () => {
  assert.equal(D.resolveInitialTab(['music', 'tools', 'guide'], 'tools', 'music'), 'tools');
  assert.equal(D.resolveInitialTab(['music', 'tools', 'guide'], 'removed', 'music'), 'music');
  assert.equal(D.resolveInitialTab(['tools', 'guide'], null, 'music'), 'tools');
  assert.equal(D.resolveInitialTab([], 'music', 'music'), '');
});

test('DockCore.filterSearchHits filters by language and query without mutating input', () => {
  const idx = [
    { lang: 'zh-CN', title: '音乐与代码', text: '写点什么', url: '/a' },
    { lang: 'en', title: 'Music and code', text: 'notes', url: '/en/a' },
    { lang: 'zh-CN', title: '生活随记', text: '听音乐', url: '/b' }
  ];
  const snapshot = JSON.stringify(idx);
  const hits = D.filterSearchHits(idx, '音乐', 'zh-CN', 4);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].url, '/a');
  assert.equal(hits[1].url, '/b');
  assert.equal(JSON.stringify(idx), snapshot);
  assert.deepEqual(D.filterSearchHits(idx, '   ', 'zh-CN', 4), []);
});

test('DockCore.computeMiniBarState derives compact dock state cleanly', () => {
  const playing = D.computeMiniBarState(
    { key: 'dock-playlist', playing: true, hasPlayed: true, failed: false, waitingGesture: false, track: { title: "New Year's Day" }, list: [{}] },
    false
  );
  assert.equal(playing.mode, 'playing');
  assert.equal(playing.showMini, true);
  assert.equal(playing.fabPlaying, true);

  const waiting = D.computeMiniBarState(
    { key: 'dock-playlist', playing: false, hasPlayed: false, failed: false, waitingGesture: true, track: { title: "New Year's Day" }, list: [{}] },
    false
  );
  assert.equal(waiting.mode, 'waiting');
  assert.equal(waiting.showMini, true);
  assert.equal(waiting.fabPlaying, false);

  // Preloaded playlist (autoplay off or waiting dismissed -> hasPlayed: false) stays idle so bubble works & dismiss closes mini-bar
  const preloadedIdle = D.computeMiniBarState(
    { key: 'dock-playlist', playing: false, hasPlayed: false, failed: false, waitingGesture: false, track: { title: 'Song' }, list: [{}] },
    false
  );
  assert.equal(preloadedIdle.mode, 'idle');
  assert.equal(preloadedIdle.showMini, false);

  // Paused after playing shows mini-bar when popout is closed, hides when popout is open
  const pausedClosed = D.computeMiniBarState(
    { key: 'dock-playlist', playing: false, hasPlayed: true, failed: false, waitingGesture: false, track: { title: 'Song' }, list: [{}, {}] },
    false
  );
  assert.equal(pausedClosed.mode, 'paused');
  assert.equal(pausedClosed.showMini, true);
  assert.equal(pausedClosed.hasMultiple, true);

  const pausedOpen = D.computeMiniBarState(
    { key: 'dock-playlist', playing: false, hasPlayed: true, failed: false, waitingGesture: false, track: { title: 'Song' }, list: [{}] },
    true
  );
  assert.equal(pausedOpen.mode, 'paused');
  assert.equal(pausedOpen.showMini, false);

  const idle = D.computeMiniBarState(
    { key: '', playing: false, hasPlayed: false, failed: false, waitingGesture: false, track: null, list: [] },
    false
  );
  assert.equal(idle.mode, 'idle');
  assert.equal(idle.showMini, false);
});
