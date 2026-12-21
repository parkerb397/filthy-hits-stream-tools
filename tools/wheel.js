/* Filthy Hits Stream Tools - GIVEAWAY WHEEL.
 * Buyers get added (by hand, pasted list, or the live purchase feed). No duplicates, and
 * anyone who has ever been entered can't be entered again. The winner is shown and removed.
 */
(function () {
  'use strict';
  var KEY = 'fh.giveaway.v1';
  var TAU = GiveawayCore.TAU;
  // Brand palette: turquoise, deep teal, pastel orange, midnight teal. [fill, text]
  var COLORS = [['#02A0A0', '#ffffff'], ['#0f2f35', '#e9eeed'], ['#FFBD65', '#1c1204'], ['#16424a', '#e9eeed']];
  var $ = FH.$, esc = FH.esc;
  var G = new GiveawayCore.Giveaway(load());
  var rot = 0, spinning = false, feedTimer = null, audio = null;

  function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function save() { localStorage.setItem(KEY, JSON.stringify(G.s)); }

  function draw() {
    var c = $('wheel'), g = c.getContext('2d'), R = c.width / 2, n = G.s.entries.length;
    g.clearRect(0, 0, c.width, c.height);
    g.save();
    g.translate(R, R);
    if (!n) {
      g.beginPath(); g.arc(0, 0, R - 8, 0, TAU); g.fillStyle = '#0b1c21'; g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.16)'; g.stroke();
      g.fillStyle = '#8fa3a5'; g.font = '58px Impact, Anton, "Arial Narrow Bold", sans-serif'; g.textAlign = 'center';
      g.fillText('NO ONE YET', 0, -10);
      g.font = 'italic 34px "Roboto Condensed", Roboto, system-ui, sans-serif';
      g.fillText('Buyers show up here', 0, 46);
    } else {
      var seg = TAU / n;
      var fs = Math.max(16, Math.min(54, seg * R * 0.55));
      for (var i = 0; i < n; i++) {
        var a0 = rot + i * seg - Math.PI / 2;
        g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R - 8, a0, a0 + seg); g.closePath();
        var col = COLORS[i % COLORS.length];
        if (i === n - 1 && n > 1 && i % COLORS.length === 0) col = COLORS[1];
        g.fillStyle = col[0]; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#071317'; g.stroke();
        g.save();
        g.rotate(a0 + seg / 2);
        g.fillStyle = col[1];
        g.font = fs + 'px Impact, Anton, "Arial Narrow Bold", sans-serif';
        g.textAlign = 'right'; g.textBaseline = 'middle';
        var name = G.s.entries[i].name;
        var maxW = R * 0.62;
        while (name.length > 3 && g.measureText(name).width > maxW) name = name.slice(0, -2) + '…';
        g.fillText(name.toUpperCase(), R - 34, 0);
        g.restore();
      }
    }
    g.beginPath(); g.arc(0, 0, R - 8, 0, TAU); g.lineWidth = 6; g.strokeStyle = 'rgba(255,189,101,.55)'; g.stroke();
    g.beginPath(); g.arc(0, 0, R * 0.11, 0, TAU); g.fillStyle = '#071317'; g.fill();
    g.lineWidth = 3; g.strokeStyle = '#FFBD65'; g.stroke();
    g.restore();
    $('wheelCount').textContent = n === 1 ? '1 on the wheel' : n + ' on the wheel';
    $('spin').disabled = spinning || n === 0;
  }

  function tick() {
    if (!FH.settings.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var o = audio.createOscillator(), v = audio.createGain();
      o.frequency.value = 900; v.gain.value = 0.05;
      o.connect(v); v.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + 0.025);
    } catch (e) { /* no sound is fine */ }
  }

  function spin() {
    var n = G.s.entries.length;
    if (spinning) return;
    if (!n) { FH.toast('No one on the wheel yet. Add buyers first.'); return; }
    spinning = true; draw();
    var idx = G.randomIndex();
    var seg = TAU / n;
    var target = G.rotationFor(idx, (Math.random() - 0.5) * seg * 0.7);
    var cur = ((rot % TAU) + TAU) % TAU;
    var delta = (((target - cur) % TAU) + TAU) % TAU;
    var start = rot, end = rot + TAU * 6 + delta, dur = 5500, t0 = null, lastSeg = -1;
    function frame(t) {
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - k, 4);
      rot = start + (end - start) * e;
      var s = G.indexAt(rot);
      if (s !== lastSeg) { lastSeg = s; tick(); }
      draw();
      if (k < 1) requestAnimationFrame(frame); else done();
    }
    function done() {
      var landed = G.indexAt(rot);
      var w = G.removeWinner(landed);
      save();
      spinning = false;
      draw();
      if (w) showWinner(w.name);
    }
    requestAnimationFrame(frame);
  }

  function showWinner(name) {
    $('winnerName').textContent = name;
    $('winner').hidden = false;
  }

  function report(res, where) {
    var msg = [];
    if (res.added.length) msg.push('Added ' + res.added.length + (res.added.length === 1 ? ' (' + res.added[0] + ')' : ''));
    if (res.skipped.length) msg.push('Skipped ' + res.skipped.length + ' already entered before' + (res.skipped.length <= 3 ? ': ' + res.skipped.join(', ') : ''));
    if (msg.length) FH.toast((where ? where + ': ' : '') + msg.join('. ') + '.', 4500);
  }

  function addBuyer() {
    FH.openSheet('Add buyer',
      '<label class="field">Buyer name (or several, one per line)<textarea id="bNames" rows="3" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="pokefan22"></textarea></label>' +
      '<button class="btn" id="bGo">Add to wheel</button>' +
      '<p class="fine">Someone who was entered before will be skipped automatically.</p>',
      function () {
        $('bGo').onclick = function () {
          var res = G.addMany($('bNames').value, 'manual');
          save(); draw();
          report(res);
          if (res.added.length) FH.closeSheet();
        };
        setTimeout(function () { $('bNames').focus(); }, 50);
      });
  }

  function showList() {
    var on = G.s.entries, won = G.s.winners.slice(0, 20);
    var html = '<h3>On the wheel (' + on.length + ')</h3>';
    html += on.length ? '<ul class="people">' + on.map(function (e) {
      return '<li><span>' + esc(e.name) + '</span><button data-rm="' + esc(e.key) + '">Remove</button></li>';
    }).join('') + '</ul>' : '<p class="fine">Nobody yet.</p>';
    html += '<h3>Recent winners</h3>';
    html += won.length ? '<ul class="people">' + won.map(function (w) {
      return '<li><span>' + esc(w.name) + '</span><button data-back="' + esc(w.key) + '">Put back</button></li>';
    }).join('') + '</ul>' : '<p class="fine">No winners yet.</p>';
    html += '<p class="fine">' + G.historyCount() + ' people have ever been entered. They can\'t be entered again.</p>';
    FH.openSheet("Who's on", html, function (root) {
      Array.prototype.forEach.call(root.querySelectorAll('[data-rm]'), function (b) {
        b.onclick = function () {
          if (!confirm('Take ' + b.parentNode.firstChild.textContent + ' off the wheel? (Use this for typos.)')) return;
          G.removeEntry(b.getAttribute('data-rm')); save(); draw(); showList();
        };
      });
      Array.prototype.forEach.call(root.querySelectorAll('[data-back]'), function (b) {
        b.onclick = function () { G.putBack(b.getAttribute('data-back')); save(); draw(); showList(); };
      });
    });
  }

  // Live purchase feed: any https URL that returns a JSON list of buyer names.
  function startFeed() {
    clearInterval(feedTimer);
    var url = (FH.settings.feedUrl || '').trim();
    if (!url) { $('feedStatus').textContent = ''; return; }
    var pull = function () {
      fetch(url, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (json) {
          var res = G.addMany(GiveawayCore.namesFromFeed(json), 'feed');
          if (res.added.length) { save(); draw(); report({ added: res.added, skipped: [] }, 'New buyers'); }
          $('feedStatus').textContent = 'Auto-add is ON. Checked ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.';
        })
        .catch(function () { $('feedStatus').textContent = 'Auto-add could not reach the buyer feed. Retrying...'; });
    };
    pull();
    feedTimer = setInterval(pull, Math.max(5, FH.settings.feedEvery || 15) * 1000);
  }

  FH.registerTool({
    id: 'wheel',
    label: 'Giveaway',
    icon: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="1"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>',
    init: function () {
      $('spin').onclick = spin;
      $('addBuyer').onclick = addBuyer;
      $('showList').onclick = showList;
      $('winnerOk').onclick = function () { $('winner').hidden = true; };
      draw();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
      startFeed();
      window.addEventListener('storage', function (e) { if (e.key === KEY) { G = new GiveawayCore.Giveaway(load()); draw(); } });
    },
    onShow: draw,
    settingsHtml: function () {
      return '<h3>Giveaway</h3>' +
        '<label class="field">Buyer feed link (auto-add buyers)<input id="setFeed" type="url" autocapitalize="off" placeholder="https://..." value="' + esc(FH.settings.feedUrl || '') + '"></label>' +
        '<button class="btn line" id="setFeedSave">Save link</button>' +
        '<div class="danger"><button class="btn" id="setClear">Clear the wheel</button>' +
        '<button class="btn" id="setReset">Forget all past buyers</button>' +
        '<p class="fine">Clearing keeps the "already entered" list. Forgetting lets everyone enter again.</p></div>';
    },
    settingsMount: function () {
      $('setFeedSave').onclick = function () {
        FH.settings.feedUrl = $('setFeed').value.trim(); FH.saveSettings(); startFeed();
        FH.toast(FH.settings.feedUrl ? 'Auto-add link saved.' : 'Auto-add turned off.');
      };
      $('setClear').onclick = function () {
        if (!confirm('Take everyone off the wheel?')) return;
        G.clearWheel(); save(); draw(); FH.toast('Wheel cleared.');
      };
      $('setReset').onclick = function () {
        if (prompt('This lets every past buyer enter again. Type RESET to confirm.') !== 'RESET') return;
        G.resetHistory(); save(); draw(); FH.toast('All past buyers forgotten.');
      };
    }
  });

  FH.wheel = { G: function () { return G; }, spin: spin, draw: draw, spinning: function () { return spinning; } };
})();
