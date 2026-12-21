/* Filthy Hits OBS giveaway wheel - shared engine.
 * Used by both pages:
 *   wheel/index.html  = the ON-STREAM wheel (an OBS Browser Source, transparent background)
 *   wheel/panel.html  = the CONTROL PANEL (an OBS Custom Browser Dock, never seen by viewers)
 * Both pages load from the same https site inside OBS, so they share storage and talk over
 * BroadcastChannel (with storage events as a backup path). The rules live in lib/giveaway-core.js:
 * per-stream list of eBay Live buyers, no duplicates, the winner is shown and removed and can't
 * win again until the next stream.
 */
(function () {
  'use strict';
  var KEY = 'fh.obswheel.state.v1', META = 'fh.obswheel.meta.v1', CH = 'fh-obs-wheel', MSG = 'fh.obswheel.msg.v1';
  var TS = 'fh.obswheel.ts.v1', CONN = 'fh.obswheel.obs.v1';
  var TAU = GiveawayCore.TAU, DUR = 5500;
  // Brand palette: turquoise, deep teal, pastel orange, midnight teal. [fill, text]
  var COLORS = [['#02A0A0', '#ffffff'], ['#0f2f35', '#e9eeed'], ['#FFBD65', '#1c1204'], ['#16424a', '#e9eeed']];
  var me = Math.random().toString(36).slice(2), seen = {}, listeners = [], audio = null, role = 'page';

  function read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function giveaway() { return new GiveawayCore.Giveaway(read(KEY)); }
  // Every change gets a timestamp so pages in different browsers can tell which copy is newest.
  function stamp() {
    var t = Date.now(), p = Number(localStorage.getItem(TS)) || 0;
    if (t <= p) t = p + 1;
    localStorage.setItem(TS, String(t));
    return t;
  }
  function save(G) { localStorage.setItem(KEY, JSON.stringify(G.s)); stamp(); }
  function meta() {
    var m = read(META) || {};
    if (m.sound == null) m.sound = true;
    if (m.showJoins == null) m.showJoins = true;
    if (!m.feedEvery) m.feedEvery = 15;
    if (!m.holdSecs) m.holdSecs = 20;
    return m;
  }
  function saveMeta(m) { localStorage.setItem(META, JSON.stringify(m)); stamp(); }
  function snapshot() { return { ts: Number(localStorage.getItem(TS)) || 0, state: read(KEY), meta: read(META) }; }
  // force: take the copy even if it looks older (the stream wheel always mirrors the control panel).
  function applySnap(snap, force) {
    if (!snap || !snap.ts) return false;
    var mine = Number(localStorage.getItem(TS)) || 0;
    if (force ? snap.ts === mine : snap.ts <= mine) return false;
    if (snap.state) localStorage.setItem(KEY, JSON.stringify(snap.state)); else localStorage.removeItem(KEY);
    if (snap.meta) localStorage.setItem(META, JSON.stringify(snap.meta)); else localStorage.removeItem(META);
    localStorage.setItem(TS, String(snap.ts));
    return true;
  }

  // ---- messaging between the on-stream wheel and the panel ----
  var bc = null;
  try { bc = new BroadcastChannel(CH); } catch (e) { bc = null; }
  function deliver(msg) {
    if (!msg || msg.from === me || seen[msg.id]) return;
    seen[msg.id] = 1;
    listeners.forEach(function (f) { try { f(msg); } catch (e) { /* keep going */ } });
  }
  if (bc) bc.onmessage = function (e) { deliver(e.data); };
  window.addEventListener('storage', function (e) {
    if (e.key === MSG && e.newValue) { try { deliver(JSON.parse(e.newValue)); } catch (x) { /* ignore */ } }
    else if (e.key === KEY) listeners.forEach(function (f) { try { f({ type: 'state' }); } catch (x) { /* ignore */ } });
  });
  function send(type, data) {
    var msg = { id: me + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), from: me, type: type, data: data == null ? null : data };
    seen[msg.id] = 1;
    if (bc) { try { bc.postMessage(msg); } catch (e) { /* ignore */ } }
    try { localStorage.setItem(MSG, JSON.stringify(msg)); } catch (e) { /* ignore */ }
    relaySend(msg);
  }
  function on(f) { listeners.push(f); }

  // ---- OBS relay: the control panel can live in ANY browser on the PC (a window on the monitor) ----
  // Both pages connect to OBS's built-in WebSocket server and pass messages with BroadcastCustomEvent.
  // The panel attaches a full copy of the wheel to everything it sends, so the stream wheel never
  // depends on sharing storage with the panel.
  var ws = null, wsReady = false, wsTimer = null, backoff = 1000, reqN = 0, relayState = 'off', relayHooks = [];
  function conn() {
    var c = read(CONN) || {}, q = new URLSearchParams(location.search);
    if (q.get('port')) c.port = q.get('port');
    if (q.get('pw') != null) c.pw = q.get('pw');
    return { port: Number(c.port) || 4455, pw: c.pw || '' };
  }
  function setConn(port, pw) { localStorage.setItem(CONN, JSON.stringify({ port: Number(port) || 4455, pw: pw || '' })); relayRestart(); }
  function setRelay(s) { relayState = s; relayHooks.forEach(function (f) { try { f(s); } catch (e) { /* ignore */ } }); }
  function sha(s) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (b) {
      var a = new Uint8Array(b), t = '';
      for (var i = 0; i < a.length; i++) t += String.fromCharCode(a[i]);
      return btoa(t);
    });
  }
  function relayRetry() {
    clearTimeout(wsTimer);
    wsTimer = setTimeout(relayConnect, backoff);
    backoff = Math.min(10000, backoff * 2);
  }
  function relayConnect() {
    var c = conn();
    wsReady = false;
    if (relayState !== 'needpw' && relayState !== 'badpw') setRelay('connecting');
    var sock;
    try { sock = new WebSocket('ws://127.0.0.1:' + c.port); } catch (e) { setRelay('off'); relayRetry(); return; }
    ws = sock;
    sock.onmessage = function (e) {
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.op === 0) {
        var d = { rpcVersion: 1, eventSubscriptions: 1 }, auth = m.d && m.d.authentication;
        if (!auth) { sock.send(JSON.stringify({ op: 1, d: d })); return; }
        if (!c.pw || !window.crypto || !crypto.subtle) { setRelay('needpw'); sock.close(); return; }
        sha(c.pw + auth.salt).then(function (sec) { return sha(sec + auth.challenge); })
          .then(function (a) { d.authentication = a; sock.send(JSON.stringify({ op: 1, d: d })); });
      } else if (m.op === 2) {
        wsReady = true; backoff = 1000; setRelay('ok');
        send(role === 'stage' ? 'hello' : 'state');
      } else if (m.op === 5 && m.d && m.d.eventType === 'CustomEvent') {
        var ed = m.d.eventData;
        if (ed && ed.fh === 1) relayIn(ed);
      }
    };
    sock.onclose = function (ev) {
      if (ws !== sock) return;
      wsReady = false; ws = null;
      if (ev.code === 4009) setRelay('badpw');
      else if (relayState !== 'needpw') setRelay('off');
      relayRetry();
    };
    sock.onerror = function () { /* onclose handles it */ };
  }
  function relayRestart() {
    clearTimeout(wsTimer); backoff = 1000;
    var old = ws; ws = null; wsReady = false;
    if (old) { try { old.close(); } catch (e) { /* ignore */ } }
    setRelay('connecting');
    relayConnect();
  }
  function relaySend(msg) {
    if (!ws || !wsReady || ws.readyState !== 1) return;
    var ev = { fh: 1, role: role, msg: msg };
    if (role === 'panel' || msg.type === 'spin') ev.snap = snapshot();
    try { ws.send(JSON.stringify({ op: 6, d: { requestType: 'BroadcastCustomEvent', requestId: 'fh' + (++reqN), requestData: { eventData: ev } } })); }
    catch (e) { /* ignore */ }
  }
  function relayIn(ed) {
    var msg = ed.msg;
    if (!msg || msg.from === me) return;
    var changed = false;
    if (ed.snap) {
      if (role === 'stage' && ed.role === 'panel') changed = applySnap(ed.snap, true);
      else if (role === 'panel' && ed.role === 'stage' && msg.type === 'spin') changed = applySnap(ed.snap, false);
      else if (role === 'panel' && ed.role === 'panel' && msg.type !== 'ping') changed = applySnap(ed.snap, false);
    }
    var fresh = !seen[msg.id];
    deliver(msg);
    if (changed && (!fresh || (msg.type !== 'state' && msg.type !== 'spin'))) {
      listeners.forEach(function (f) { try { f({ type: 'state' }); } catch (x) { /* ignore */ } });
    }
  }
  function start(r) {
    role = r;
    if (typeof WebSocket === 'undefined') return;
    relayConnect();
  }

  // ---- drawing ----
  function draw(canvas, names, rot) {
    var g = canvas.getContext('2d'), R = canvas.width / 2, n = names.length;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.save();
    g.translate(R, R);
    if (!n) {
      g.beginPath(); g.arc(0, 0, R - 8, 0, TAU); g.fillStyle = '#0b1c21'; g.fill();
      g.fillStyle = '#8fa3a5'; g.textAlign = 'center';
      g.font = (R * 0.13) + 'px Anton, Impact, "Arial Narrow Bold", sans-serif';
      g.fillText('NO ONE YET', 0, -R * 0.02);
      g.font = 'italic ' + (R * 0.07) + 'px "Roboto Condensed", Roboto, sans-serif';
      g.fillText('Buyers show up here', 0, R * 0.11);
    } else {
      var seg = TAU / n;
      var fs = Math.max(R * 0.035, Math.min(R * 0.12, seg * R * 0.55));
      for (var i = 0; i < n; i++) {
        var a0 = rot + i * seg - Math.PI / 2;
        g.beginPath();
        if (n > 1) { g.moveTo(0, 0); g.arc(0, 0, R - 8, a0, a0 + seg); g.closePath(); }
        else g.arc(0, 0, R - 8, 0, TAU);
        var col = COLORS[i % COLORS.length];
        if (i === n - 1 && n > 1 && i % COLORS.length === 0) col = COLORS[1];
        g.fillStyle = col[0]; g.fill();
        g.lineWidth = Math.max(1, R * 0.004); g.strokeStyle = '#071317'; g.stroke();
        g.save();
        // Names ride with their slice and NEVER flip mid-spin (the old left-half flip made them
        // snap 180 degrees as each slice crossed the half-turn). Text runs centre -> rim.
        var mid = a0 + seg / 2;
        g.rotate(mid);
        g.fillStyle = col[1];
        g.font = fs + 'px Anton, Impact, "Arial Narrow Bold", sans-serif';
        g.textAlign = 'right'; g.textBaseline = 'middle';
        var name = String(names[i]), maxW = R * 0.62;
        while (name.length > 3 && g.measureText(name.toUpperCase()).width > maxW) name = name.slice(0, -2) + '…';
        g.fillText(name.toUpperCase(), R - R * 0.075, 0);
        g.restore();
      }
    }
    g.beginPath(); g.arc(0, 0, R - 8, 0, TAU); g.lineWidth = R * 0.014; g.strokeStyle = 'rgba(255,189,101,.75)'; g.stroke();
    g.beginPath(); g.arc(0, 0, R * 0.11, 0, TAU); g.fillStyle = '#071317'; g.fill();
    g.lineWidth = R * 0.008; g.strokeStyle = '#FFBD65'; g.stroke();
    g.restore();
  }

  function drawCurrent(canvas) {
    var G = giveaway();
    draw(canvas, G.s.entries.map(function (e) { return e.name; }), meta().rot || 0);
    return G;
  }

  function tick() {
    if (!meta().sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var o = audio.createOscillator(), v = audio.createGain();
      o.frequency.value = 900; v.gain.value = 0.05;
      o.connect(v); v.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + 0.025);
    } catch (e) { /* no sound is fine */ }
  }

  // ---- spinning ----
  function spinActive(m) { m = m || meta(); return !!(m.spin && Date.now() - m.spin.t0 < m.spin.dur); }

  // Picks the winner fairly, removes them from the wheel right away (so nothing is lost if a page
  // closes mid-spin), and tells every page to play the same spin from a snapshot of the names.
  function spin() {
    var m = meta();
    if (spinActive(m)) return { error: 'spinning' };
    var G = giveaway(), n = G.s.entries.length;
    if (!n) return { error: 'empty' };
    var idx = G.randomIndex(), seg = TAU / n;
    var names = G.s.entries.map(function (e) { return e.name; });
    var start = m.rot || 0;
    var cur = ((start % TAU) + TAU) % TAU;
    var target = G.rotationFor(idx, (Math.random() - 0.5) * seg * 0.7);
    var end = start + TAU * 6 + ((((target - cur) % TAU) + TAU) % TAU);
    if (G.indexAt(end) !== idx) end = start + TAU * 6 + ((((G.rotationFor(idx, 0) - cur) % TAU) + TAU) % TAU);
    var w = G.removeWinner(idx);
    save(G);
    var s = { id: me + '-' + Date.now(), names: names, start: start, end: end, dur: DUR, t0: Date.now(), winner: w.name, winnerKey: w.key };
    m.rot = ((end % TAU) + TAU) % TAU;
    m.spin = s;
    m.winnerHidden = false;
    saveMeta(m);
    send('spin', s);
    return { spin: s };
  }

  // Plays a spin on a canvas. Uses the wall clock, so a page that hears late still lands on time.
  function play(canvas, s, hooks) {
    hooks = hooks || {};
    var n = s.names.length, seg = TAU / n, lastSeg = -1, finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      if (hooks.done) hooks.done();
    }
    function frame() {
      if (finished) return;
      var k = Math.min(1, Math.max(0, (Date.now() - s.t0) / s.dur));
      var e = 1 - Math.pow(1 - k, 4);
      var rot = s.start + (s.end - s.start) * e;
      var si = Math.min(n - 1, Math.floor((((-rot % TAU) + TAU) % TAU) / seg));
      if (si !== lastSeg) { lastSeg = si; if (hooks.tick && k < 1) hooks.tick(); }
      draw(canvas, s.names, rot);
      if (k < 1) requestAnimationFrame(frame); else finish();
    }
    requestAnimationFrame(frame);
    // Backup in case the page is in the background and animation frames pause.
    setTimeout(function () { if (!finished) { draw(canvas, s.names, s.end); finish(); } }, Math.max(0, s.t0 + s.dur - Date.now()) + 400);
  }

  // Quiet self-update: OBS keeps pages open for hours, so check the site's version file.
  function watchForUpdates(isBusy) {
    if (location.protocol !== 'https:') return;
    var first = null;
    var check = function () {
      fetch('../version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (v) {
          if (!v || !v.version) return;
          if (first === null) { first = v.version; return; }
          if (v.version === first) return;
          if (isBusy && isBusy()) { setTimeout(check, 15000); return; }
          location.reload();
        }).catch(function () { /* offline is fine */ });
    };
    check();
    setInterval(check, 10 * 60 * 1000);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  window.FHWheel = {
    giveaway: giveaway, save: save, meta: meta, saveMeta: saveMeta,
    send: send, on: on, draw: draw, drawCurrent: drawCurrent, tick: tick,
    spin: spin, play: play, spinActive: spinActive, watchForUpdates: watchForUpdates, esc: esc,
    hasChannel: !!bc, start: start, conn: conn, setConn: setConn, relayRestart: relayRestart,
    relayState: function () { return relayState; }, onRelay: function (f) { relayHooks.push(f); }
  };
})();
