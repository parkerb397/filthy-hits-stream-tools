/* Filthy Hits Stream Tools - CARD SCANNER.
 * Camera stays on. Every few seconds (or on SCAN) it reads the card's NAME (top strip)
 * and COLLECTOR NUMBER (bottom strip) on the phone, then looks the card up on TCGdex.
 */
(function () {
  'use strict';
  var TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  var AUTO_MS = 3000;
  var $ = FH.$, esc = FH.esc;
  var S = { stream: null, worker: null, busy: false, timer: null, active: false, lastId: null };

  function status(t) { $('scanStatus').textContent = t; }

  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (window.Tesseract) return res();
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('Could not load the card reader. Check the Wi-Fi.')); };
      document.head.appendChild(s);
    });
  }

  function getWorker() {
    if (S.worker) return Promise.resolve(S.worker);
    status('Warming up the card reader. The first time takes about a minute...');
    return loadScript(TESS_URL)
      .then(function () { return window.Tesseract.createWorker('eng'); })
      .then(function (w) { S.worker = w; return w; });
  }

  function startCamera() {
    var msg = $('camMsg');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.textContent = 'OPEN THE APP FROM ITS HTTPS LINK TO USE THE CAMERA';
      msg.hidden = false;
      return Promise.resolve(false);
    }
    if (S.stream) return Promise.resolve(true);
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    }).then(function (stream) {
      S.stream = stream;
      var v = $('cam');
      v.srcObject = stream;
      var p = v.play();
      if (p && p.catch) p.catch(function () {});
      msg.hidden = true;
      return true;
    }).catch(function () {
      msg.textContent = 'TAP TO TURN ON CAMERA';
      msg.hidden = false;
      return false;
    });
  }

  // Where the on-screen guide box sits in the real video pixels (video uses object-fit: cover).
  function cardRect() {
    var v = $('cam'), box = $('camBox').getBoundingClientRect(), g = $('guide').getBoundingClientRect();
    var vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return null;
    var scale = Math.max(box.width / vw, box.height / vh);
    var ox = (box.width - vw * scale) / 2, oy = (box.height - vh * scale) / 2;
    var x = (g.left - box.left - ox) / scale, y = (g.top - box.top - oy) / scale;
    return { x: Math.max(0, x), y: Math.max(0, y), w: Math.min(vw, g.width / scale), h: Math.min(vh, g.height / scale) };
  }

  // Cut a strip of the card out, enlarge it and boost contrast for the text reader.
  function grab(r, fx0, fy0, fx1, fy1, targetW, invert) {
    var v = $('cam');
    var sx = r.x + r.w * fx0, sy = r.y + r.h * fy0, sw = r.w * (fx1 - fx0), sh = r.h * (fy1 - fy0);
    var k = targetW / sw;
    var c = document.createElement('canvas');
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    var g = c.getContext('2d');
    g.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    var img = g.getImageData(0, 0, c.width, c.height), d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var y = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      y = (y - 128) * 1.7 + 128;
      if (invert) y = 255 - y;
      y = y < 0 ? 0 : y > 255 ? 255 : y;
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  function read(w, canvas) { return w.recognize(canvas).then(function (r) { return (r && r.data && r.data.text) || ''; }); }

  function scanOnce(manual) {
    if (S.busy) return Promise.resolve();
    S.busy = true;
    $('scanning').hidden = false;
    var parsed;
    return (S.stream ? Promise.resolve(true) : startCamera()).then(function (ok) {
      if (!ok) throw new Error('Camera is off. Tap the camera box to turn it on.');
      return getWorker();
    }).then(function (w) {
      var r = cardRect();
      if (!r) throw new Error('Camera is still starting...');
      var nameC = grab(r, 0.03, 0.02, 0.78, 0.15, 900, false);
      var numC = grab(r, 0.0, 0.85, 1.0, 0.99, 1400, false);
      return read(w, nameC).then(function (t1) {
        return read(w, numC).then(function (t2) {
          parsed = CardCore.parseOcr(t1, t2);
          if (parsed.number) return parsed;
          // Light text on dark cards: try again inverted.
          return read(w, grab(r, 0.0, 0.85, 1.0, 0.99, 1400, true)).then(function (t3) {
            var p2 = CardCore.parseNumber(t3);
            parsed.number = p2.number; parsed.total = p2.total;
            if (!parsed.names.length) {
              return read(w, grab(r, 0.03, 0.02, 0.78, 0.15, 900, true)).then(function (t4) {
                parsed.names = CardCore.parseName(t4);
                return parsed;
              });
            }
            return parsed;
          });
        });
      });
    }).then(function (p) {
      if (!p.names.length) {
        status(manual ? "Couldn't read the name. Fill the box with the card and hold still." : 'Looking for a card...');
        return null;
      }
      status('Reading: ' + p.names[0] + (p.number ? ' #' + p.number : '') + ' ... looking it up');
      return CardCore.identify(p).then(function (res) { show(res, manual, p); });
    }).catch(function (e) {
      status(e.message || 'Something went wrong. Try SCAN again.');
    }).then(function () {
      S.busy = false;
      $('scanning').hidden = true;
    });
  }

  function show(res, manual, p) {
    if (!res) {
      status(manual ? 'No match for "' + p.names[0] + '". Try TYPE IT.' : 'Looking for a card...');
      return;
    }
    if (res.card) {
      if (res.card.id === S.lastId) { status('Still showing ' + res.card.name + '.'); return; }
      renderCard(res.card, res.others || []);
      status(res.confidence === 'sure' ? 'Got it.' : 'Best match. Wrong one? Tap the right set below.');
      return;
    }
    // No collector number read: only take over the screen when they pressed SCAN.
    if (!manual) { status('Hold steady so the number at the bottom is readable...'); return; }
    renderChoices(res.choices, 'Which one is it? (Couldn\'t read the number.)');
  }

  function money(v, unit) {
    if (v == null || isNaN(v)) return '-';
    return (unit === 'EUR' ? '€' : '$') + Number(v).toFixed(2);
  }

  function renderCard(card, others) {
    S.lastId = card.id;
    var p = CardCore.priceSummary(card);
    var links = CardCore.lookupLinks(card);
    var set = card.set || {};
    var count = set.cardCount && set.cardCount.official ? '/' + set.cardCount.official : '';
    var img = CardCore.imageUrl(card, 'low');
    var main = p.tcg[0];
    var html = '';
    html += '<div class="ci-top">' + (img ? '<img src="' + esc(img) + '" alt="">' : '') +
      '<div><h2>' + esc(card.name) + '</h2>' +
      '<div class="meta">' + esc(set.name || '') + ' &middot; #' + esc(card.localId) + esc(count) + '</div>' +
      '<div class="meta">' + esc(card.rarity || '') + '</div></div></div>';
    if (main) {
      html += '<div class="price-main"><b>' + money(main.market) + '</b><span>' + esc(main.label) + ' market price</span></div>';
      if (p.tcg.length > 1) {
        html += '<div class="variants">' + p.tcg.slice(1).map(function (t) {
          return '<div><b>' + money(t.market) + '</b><span>' + esc(t.label) + '</span></div>';
        }).join('') + '</div>';
      }
      html += '<div class="fine">Range ' + money(main.low) + ' to ' + money(main.high) + ' &middot; TCGplayer' +
        (p.tcgUpdated ? ', updated ' + new Date(p.tcgUpdated).toLocaleDateString() : '') + '</div>';
    } else {
      html += '<div class="price-main"><b>No US price yet</b><span>Check eBay sold below</span></div>';
    }
    var facts = [];
    if (p.cardmarket && p.cardmarket.trend != null) facts.push(['Europe trend', money(p.cardmarket.trend, 'EUR')]);
    if (card.hp) facts.push(['HP', card.hp]);
    if (card.types && card.types.length) facts.push(['Type', card.types.join(', ')]);
    if (card.stage) facts.push(['Stage', card.stage]);
    if (card.illustrator) facts.push(['Artist', card.illustrator]);
    if (facts.length) {
      html += '<div class="facts">' + facts.map(function (f) {
        return '<div><span>' + esc(f[0]) + '</span><b>' + esc(f[1]) + '</b></div>';
      }).join('') + '</div>';
    }
    html += '<div class="links">' +
      '<a href="' + esc(links.ebaySold) + '" target="_blank" rel="noopener">EBAY SOLD</a>' +
      '<a href="' + esc(links.priceCharting) + '" target="_blank" rel="noopener">GRADED PRICES</a>' +
      '<a href="' + esc(links.psaPop) + '" target="_blank" rel="noopener">PSA POP</a></div>';
    if (others.length) {
      html += '<div class="fine">Not this set? Tap:</div><div class="others">' + others.map(function (o) {
        return '<button data-id="' + esc(o.id) + '">' + esc((o.set && o.set.name) || o.id) + '</button>';
      }).join('') + '</div>';
    }
    var box = $('cardInfo');
    box.innerHTML = html;
    Array.prototype.forEach.call(box.querySelectorAll('.others button'), function (b) {
      b.onclick = function () { pick(b.getAttribute('data-id')); };
    });
  }

  function pick(id) {
    status('Loading...');
    CardCore.getCard(id).then(function (c) { S.lastId = null; renderCard(c, []); status('Got it.'); FH.closeSheet(); })
      .catch(function () { status('Could not load that card. Check the Wi-Fi.'); });
  }

  function choiceTiles(list) {
    return '<div class="choices">' + list.map(function (c) {
      var img = c.image ? c.image + '/low.png' : '';
      var label = c.name + ' #' + c.localId + (c.set && c.set.name ? ' (' + c.set.name + ')' : '');
      return '<button data-id="' + esc(c.id) + '">' + (img ? '<img src="' + esc(img) + '" alt="">' : '') +
        '<span>' + esc(label) + '</span></button>';
    }).join('') + '</div>';
  }

  function bindChoices(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.choices button'), function (b) {
      b.onclick = function () { pick(b.getAttribute('data-id')); };
    });
  }

  function renderChoices(list, title) {
    FH.openSheet(title || 'WHICH ONE?', choiceTiles(list), bindChoices);
  }

  function typeIt() {
    FH.openSheet('TYPE IT IN',
      '<label class="field">Card name<input id="tName" autocomplete="off" autocapitalize="words" placeholder="Charizard"></label>' +
      '<label class="field">Number on the bottom (optional)<input id="tNum" inputmode="text" autocomplete="off" placeholder="4/102"></label>' +
      '<button class="big" id="tGo">FIND IT</button><div id="tOut"></div>',
      function (root) {
        var go = function () {
          var name = $('tName').value.trim();
          if (!name) { $('tName').focus(); return; }
          var num = CardCore.parseNumber($('tNum').value);
          if (!num.number && /^\s*[0-9]+\s*$/.test($('tNum').value)) num.number = String(parseInt($('tNum').value, 10));
          $('tOut').innerHTML = '<p class="fine">Searching...</p>';
          var parsed = { names: [name], number: num.number, total: num.total };
          CardCore.identify(parsed).then(function (res) {
            if (res && res.card) { renderCard(res.card, res.others || []); FH.closeSheet(); status('Got it.'); return; }
            var list = res && res.choices ? res.choices : null;
            if (!list && num.number) {
              return CardCore.searchByName(name).then(function (l) { show2(l.slice(0, 12)); });
            }
            show2(list);
          }).catch(function () { $('tOut').innerHTML = '<p class="fine">Could not reach the card database. Check the Wi-Fi.</p>'; });
        };
        function show2(list) {
          if (!list || !list.length) { $('tOut').innerHTML = '<p class="fine">Nothing found. Check the spelling.</p>'; return; }
          $('tOut').innerHTML = choiceTiles(list);
          bindChoices(root);
        }
        $('tGo').onclick = go;
        $('tNum').onkeydown = $('tName').onkeydown = function (e) { if (e.key === 'Enter') go(); };
        setTimeout(function () { $('tName').focus(); }, 50);
      });
  }

  function loop() {
    clearTimeout(S.timer);
    if (!S.active) return;
    S.timer = setTimeout(function () {
      if (S.active && !document.hidden && $('sheet').hidden) scanOnce(false).then(loop); else loop();
    }, AUTO_MS);
  }

  FH.registerTool({
    id: 'scan',
    label: 'SCAN CARD',
    icon: '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><rect x="8" y="6.5" width="8" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    init: function () {
      $('scanNow').onclick = function () { scanOnce(true); };
      $('typeIt').onclick = typeIt;
      $('camMsg').onclick = function () { startCamera(); };
    },
    onShow: function () {
      S.active = true;
      startCamera().then(function (ok) { if (ok) { getWorker().then(function () { status('Hold a card inside the box.'); }).catch(function (e) { status(e.message); }); } });
      loop();
    },
    onHide: function () { S.active = false; clearTimeout(S.timer); }
  });

  // exposed for tests
  FH.scanner = { scanOnce: scanOnce, renderCard: renderCard, state: S };
})();
