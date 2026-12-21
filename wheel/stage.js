/* ON-STREAM wheel: shows the wheel, plays spins, shows the winner and new entries. No buttons.
 * Driven by the control panel (panel.html) docked in OBS. Fallback: right-click the source in OBS >
 * Interact, then click the wheel (or press Space) to spin it from here. */
(function () {
  'use strict';
  var W = window.FHWheel, $ = function (id) { return document.getElementById(id); };
  var canvas = $('wheel'), playing = false, hideTimer = null, joinQueue = [], joining = false;
  var showCount = !/[?&]count=0/.test(location.search);

  function refresh() {
    if (playing) return;
    var G = W.drawCurrent(canvas), n = G.s.entries.length;
    $('count').hidden = !showCount;
    $('count').textContent = n === 1 ? '1 on the wheel' : n + ' on the wheel';
  }

  function showWinner(name, holdMs) {
    $('winnerName').textContent = name;
    $('winner').hidden = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideWinner, holdMs);
  }
  function hideWinner() { clearTimeout(hideTimer); $('winner').hidden = true; }

  function playSpin(s) {
    if (playing) return;
    playing = true;
    hideWinner();
    W.play(canvas, s, {
      tick: W.tick,
      done: function () {
        playing = false;
        refresh();
        var m = W.meta();
        if (!m.winnerHidden) showWinner(s.winner, m.holdSecs * 1000);
      }
    });
  }

  // New buyers get a quick "on the wheel" banner, one at a time.
  function nextJoin() {
    if (joining || !joinQueue.length) return;
    joining = true;
    $('join').textContent = joinQueue.shift() + ' is on the wheel';
    $('join').hidden = false;
    setTimeout(function () { $('join').hidden = true; joining = false; setTimeout(nextJoin, 250); }, 3200);
  }

  W.on(function (msg) {
    if (msg.type === 'spin') playSpin(msg.data);
    else if (msg.type === 'state') refresh();
    else if (msg.type === 'hidewinner') hideWinner();
    else if (msg.type === 'ping') W.send('pong', { playing: playing });
    else if (msg.type === 'added' && W.meta().showJoins && msg.data && msg.data.length) {
      joinQueue = joinQueue.concat(msg.data.slice(0, 20)); nextJoin(); refresh();
    }
  });

  // Fallback controls through OBS "Interact": click the wheel or press Space.
  function localSpin() { var r = W.spin(); if (r.spin) playSpin(r.spin); }
  canvas.addEventListener('click', localSpin);
  document.addEventListener('keydown', function (e) { if (e.code === 'Space') { e.preventDefault(); localSpin(); } });

  // On load: catch up with a spin in progress, or a winner still on screen.
  var m = W.meta();
  if (W.spinActive(m)) playSpin(m.spin);
  else {
    refresh();
    if (m.spin && !m.winnerHidden && Date.now() - (m.spin.t0 + m.spin.dur) < m.holdSecs * 1000) {
      showWinner(m.spin.winner, m.holdSecs * 1000 - (Date.now() - (m.spin.t0 + m.spin.dur)));
    }
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
  W.send('pong', { playing: false });
  W.start('stage');
  W.watchForUpdates(function () { return playing || !$('winner').hidden; });
})();
