/* CONTROL PANEL for the OBS giveaway wheel. Lives in an OBS Custom Browser Dock.
 * Adds buyers (by hand or from the buyer feed link), spins, shows the winner, undo, lists.
 * No browser pop-up dialogs anywhere: OBS docks can swallow them, so risky buttons ask for a second tap. */
(function () {
  'use strict';
  var W = window.FHWheel, $ = function (id) { return document.getElementById(id); }, esc = W.esc;
  var mini = $('mini'), playing = false, lastPong = 0, feedTimer = null, noteTimer = null, lastWinnerKey = null;
  var toldWon = {}; // "already won" names the feed has already told us about (so the note shows once)

  function note(text, warn) {
    $('note').textContent = text;
    $('note').className = 'note' + (warn ? ' warn' : '');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(function () { $('note').textContent = ''; }, 6000);
  }

  // Two-tap confirm: first tap arms the button for 3 seconds, second tap does it.
  function sure(btn, label, action) {
    if (btn.classList.contains('sure')) { btn.classList.remove('sure'); btn.textContent = btn.dataset.label; action(); return; }
    btn.dataset.label = btn.textContent;
    btn.classList.add('sure');
    btn.textContent = label;
    setTimeout(function () { if (btn.classList.contains('sure')) { btn.classList.remove('sure'); btn.textContent = btn.dataset.label; } }, 3000);
  }

  function render() {
    var G = W.giveaway(), on = G.s.entries, won = G.s.winners.slice(0, 15), m = W.meta();
    if (!playing) W.draw(mini, on.map(function (e) { return e.name; }), m.rot || 0);
    $('count').textContent = on.length === 1 ? '1 on the wheel' : on.length + ' on the wheel';
    $('onCount').textContent = '(' + on.length + ')';
    $('spin').disabled = playing || !on.length;
    $('spin').textContent = playing ? 'Spinning...' : 'Spin';
    $('people').innerHTML = on.length ? on.map(function (e) {
      return '<li><span>' + esc(e.name) + '</span><button data-rm="' + esc(e.key) + '">Remove</button></li>';
    }).join('') : '<li class="empty">Nobody yet. Buyers show up here.</li>';
    $('winners').innerHTML = won.length ? won.map(function (w) {
      return '<li><span>' + esc(w.name) + '</span><button data-back="' + esc(w.key) + '">Put back</button></li>';
    }).join('') : '<li class="empty">No winners yet this stream.</li>';
    $('history').textContent = G.s.winners.length ? 'Winners can\'t be added again until next stream.' : '';
    var st = new Date(G.s.stream.startedAt);
    $('streamInfo').textContent = 'Started ' + st.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' +
      st.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' · ' + G.s.winners.length + ' won';
  }

  function added(res, where) {
    var parts = [];
    if (res.added.length) parts.push('Added ' + (res.added.length === 1 ? res.added[0] : res.added.length + ' buyers'));
    if (res.won && res.won.length) parts.push((res.won.length <= 3 ? res.won.join(', ') : res.won.length + ' people') + ' already won this stream, so not added. They can win again next stream');
    if (res.skipped.length) parts.push('Skipped ' + res.skipped.length + ' already on the wheel' + (res.skipped.length <= 3 ? ' (' + res.skipped.join(', ') + ')' : ''));
    if (parts.length) note((where ? where + ': ' : '') + parts.join('. ') + '.', !res.added.length);
    if (res.added.length) { W.send('added', res.added); W.send('state'); }
    render();
  }

  function addNames(text, source) {
    var G = W.giveaway(), res = G.addMany(text, source);
    if (res.added.length) W.save(G);
    return res;
  }

  $('newStream').onclick = function () {
    sure(this, 'Tap again: wipe wheel + winners', function () {
      var G = W.giveaway(); G.startNewStream(); W.save(G);
      var m = W.meta(); m.winnerHidden = true; m.spin = null; W.saveMeta(m);
      W.send('hidewinner'); W.send('state');
      $('winner').hidden = true; lastWinnerKey = null;
      render(); note('New stream started. Wheel and winners are empty. Everyone can win again.');
    });
  };

  function showWinner(s) {
    lastWinnerKey = s.winnerKey;
    $('winnerName').textContent = s.winner;
    $('winner').hidden = false;
  }

  function playSpin(s) {
    if (playing) return;
    playing = true;
    $('winner').hidden = true;
    render();
    W.play(mini, s, { done: function () { playing = false; render(); showWinner(s); } });
  }

  $('spin').onclick = function () {
    var r = W.spin();
    if (r.error === 'empty') { note('No one on the wheel yet. Add buyers first.', true); return; }
    if (r.spin) playSpin(r.spin);
  };
  $('hideWinner').onclick = function () {
    var m = W.meta(); m.winnerHidden = true; W.saveMeta(m);
    W.send('hidewinner'); $('winner').hidden = true;
  };
  $('undo').onclick = function () {
    var btn = this;
    sure(btn, 'Tap again to undo', function () {
      var G = W.giveaway();
      if (lastWinnerKey && G.putBack(lastWinnerKey)) {
        W.save(G);
        var m = W.meta(); m.winnerHidden = true; W.saveMeta(m);
        W.send('hidewinner'); W.send('state');
        $('winner').hidden = true;
        note('Put ' + $('winnerName').textContent + ' back on the wheel.');
        render();
      }
    });
  };

  function addFromBox() {
    var v = $('name').value;
    if (!v.trim()) { $('name').focus(); return; }
    added(addNames(v, 'manual'));
    $('name').value = '';
    $('name').focus();
  }
  $('add').onclick = addFromBox;
  $('name').addEventListener('keydown', function (e) { if (e.key === 'Enter') addFromBox(); });

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.dataset.rm) {
      sure(t, 'Sure?', function () {
        var G = W.giveaway(); G.removeEntry(t.dataset.rm); W.save(G); W.send('state'); render();
      });
    } else if (t.dataset.back) {
      var G = W.giveaway(); G.putBack(t.dataset.back); W.save(G); W.send('state'); render();
    }
  });

  // ---- settings ----
  var m0 = W.meta();
  $('feed').value = m0.feedUrl || '';
  $('sound').checked = !!m0.sound;
  $('joins').checked = !!m0.showJoins;
  $('hold').value = m0.holdSecs;
  function setMeta(k, v) { var m = W.meta(); m[k] = v; W.saveMeta(m); W.send('state'); }
  $('sound').onchange = function () { setMeta('sound', this.checked); };
  $('joins').onchange = function () { setMeta('showJoins', this.checked); };
  $('hold').onchange = function () { setMeta('holdSecs', Math.max(5, Math.min(120, Number(this.value) || 20))); };
  $('feedSave').onclick = function () {
    setMeta('feedUrl', $('feed').value.trim()); startFeed();
    note(W.meta().feedUrl ? 'Auto-add link saved.' : 'Auto-add turned off.');
  };
  $('clear').onclick = function () {
    sure(this, 'Tap again to clear', function () {
      var G = W.giveaway(); G.clearWheel(); W.save(G); W.send('state'); render(); note('Wheel cleared.');
    });
  };

  // ---- live buyer feed: eBay buyers only, and only the ones from THIS stream ----
  function startFeed() {
    clearInterval(feedTimer);
    var m = W.meta(), url = (m.feedUrl || '').trim();
    if (!url) { $('feedStatus').textContent = 'Auto-add is off. Add buyers by hand above.'; return; }
    var pull = function () {
      fetch(url, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then(function (text) {
          var G = W.giveaway(), base = G.s.stream.feedBase;
          var res = G.addMany(G.feedNames(GiveawayCore.rowsFromText(text)), 'feed');
          if (res.added.length || G.s.stream.feedBase !== base) W.save(G);
          var newWon = res.won.filter(function (n) { var k = G.s.stream.id + '|' + GiveawayCore.keyOf(n); if (toldWon[k]) return false; toldWon[k] = 1; return true; });
          if (res.added.length || newWon.length) added({ added: res.added, skipped: [], won: newWon }, 'New eBay buyers');
          $('feedStatus').textContent = 'Auto-add is ON. Checked ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) + '.';
        })
        .catch(function () { $('feedStatus').textContent = 'Auto-add could not reach the buyer feed. Retrying...'; });
    };
    pull();
    feedTimer = setInterval(pull, Math.max(5, m.feedEvery || 15) * 1000);
  }

  // ---- is the on-stream wheel there? ----
  function link() {
    var ok = Date.now() - lastPong < 7000, r = W.relayState();
    $('link').className = 'link' + (ok ? ' ok' : '');
    var why = {
      needpw: 'OBS wants a password. Open Settings below.',
      badpw: 'OBS rejected the password. Check it in Settings below.',
      off: 'Can\'t reach OBS. Is OBS open with its WebSocket server on?',
      connecting: 'Connecting to OBS...'
    }[r];
    $('linkText').textContent = ok ? 'Stream wheel connected' : (why || 'Stream wheel not found. Is the Browser Source in this scene?');
    $('obsStatus').textContent = r === 'ok' ? 'Linked to OBS.' : (why || '');
  }
  W.on(function (msg) {
    if (msg.type === 'pong') { lastPong = Date.now(); link(); }
    else if (msg.type === 'hello') W.send('state');
    else if (msg.type === 'spin') playSpin(msg.data);
    else if (msg.type === 'state') render();
  });
  W.onRelay(function () { link(); });

  // ---- OBS link settings ----
  var c0 = W.conn();
  $('obsPw').value = c0.pw;
  $('obsPort').value = c0.port === 4455 ? '' : c0.port;
  $('obsSave').onclick = function () { W.setConn($('obsPort').value, $('obsPw').value); note('Connecting to OBS...'); };
  $('copyStage').onclick = function () {
    var c = W.conn(), u = new URL('index.html', location.href), q = [];
    if (c.pw) q.push('pw=' + encodeURIComponent(c.pw));
    if (c.port !== 4455) q.push('port=' + c.port);
    var url = u.href + (q.length ? '?' + q.join('&') : '');
    var done = function () { note('Copied. In OBS, paste it as the URL of the Giveaway Wheel Browser Source.'); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { note(url); });
    else note(url);
  };
  setInterval(function () { W.send('ping'); setTimeout(link, 1500); }, 3000);
  W.send('ping');

  // Catch up with a spin started somewhere else (for example from the Interact fallback).
  var m1 = W.meta();
  if (W.spinActive(m1)) playSpin(m1.spin);
  else if (m1.spin && !m1.winnerHidden && Date.now() - (m1.spin.t0 + m1.spin.dur) < m1.holdSecs * 1000) showWinner(m1.spin);
  render();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(render);
  startFeed();
  setTimeout(link, 1500);
  fetch('../version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); })
    .then(function (v) { $('ver').textContent = 'Filthy Hits Stream Tools v' + v.version; }).catch(function () {});
  W.start('panel');
  W.watchForUpdates(function () { return playing; });
})();
