/* Filthy Hits Stream Tools - CARD SCANNER (v3).
 * The camera stays on and looks constantly (no button needed):
 *  1. ARTWORK MATCH (main): the card's picture is fingerprinted and compared with all ~20k
 *     English cards on the phone (data/art.bin) in a few milliseconds. No text reading needed.
 *  2. TEXT READING (backup + tie-breaker): name and number strips, for cards whose artwork was
 *     reprinted in several sets, and the grade/cert on a slab label.
 *  - the card shows the moment it's matched; talking points fill in from TCGdex a moment later
 *  - once a card is locked, the scanner rests until the picture changes (new card)
 *  - the status line stays calm: "Scanning" until it has the card, then "Got it"
 */
(function () {
  'use strict';
  var TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  var $ = FH.$, esc = FH.esc;
  var S = {
    stream: null, track: null, wp: null, workers: null, busy: false, timer: null, active: false,
    shownId: null, lockThumb: null, prevId: null, prevWeak: null, invert: false, torch: false,
    last: { nameText: '', numText: '', ms: 0 }, frames: 0, fake: null,
    ev: { card: new CardCore.Evidence(), slab: new CardCore.Evidence() }, prevThumb: null,
    alt: 'slab', slabHint: false, slabInfo: {}, phase: 'card', obj: null
  };

  // ---------- status ----------
  // Calm on purpose: only writes when the message really changes, and the scanner only uses
  // three messages (ready / scanning / got it), so it never flickers between phrases.
  function status(t, kind) {
    if (S.stText === t && S.stKind === kind) return;
    S.stText = t; S.stKind = kind;
    $('scanStatus').textContent = t;
    var chip = $('scanChip'), g = $('guide');
    chip.className = 'chip' + (kind ? ' ' + kind : '');
    g.classList.toggle('reading', kind === 'reading');
    g.classList.toggle('locked', kind === 'locked');
  }
  var READY = 'Ready: hold a card in the frame', SCANNING = 'Scanning';

  // ---------- artwork fingerprints ----------
  var artP = Promise.all([fetch('data/art.bin').then(function (r) { if (!r.ok) throw new Error('art ' + r.status); return r.arrayBuffer(); }), FH.cardIndex])
    .then(function (all) {
      var t = new Uint32Array(all[0]);
      if (t.length !== all[1].cards.length * ArtHash.WORDS) throw new Error('art.bin does not match cards.json');
      S.art = t;
      return t;
    });
  artP.catch(function () { S.art = null; });     // text reading still works without it

  // The on-screen frame plus a margin, shrunk to ~260 px wide: all the artwork matcher needs.
  function artCanvas(box, det) {
    var v = $('cam'), vw = v.videoWidth, vh = v.videoHeight, m = 0.12;
    var R = { x: Math.max(0, box.x - box.w * m), y: Math.max(0, box.y - box.h * m) };
    R.w = Math.min(vw - R.x, box.w * (1 + 2 * m)); R.h = Math.min(vh - R.y, box.h * (1 + 2 * m));
    var k = 260 / R.w, cw = Math.max(16, Math.round(R.w * k)), ch = Math.max(16, Math.round(R.h * k));
    var c = artCanvas.c || (artCanvas.c = document.createElement('canvas'));
    c.width = cw; c.height = ch;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(v, R.x, R.y, R.w, R.h, 0, 0, cw, ch);
    function map(b) { return b && { x: (b.x - R.x) * k, y: (b.y - R.y) * k, w: b.w * k, h: b.h * k }; }
    return { d: g.getImageData(0, 0, cw, ch).data, w: cw, h: ch, box: map(box), det: map(det) };
  }
  // Where the card sits inside a graded slab (label on top, card in the window below).
  function slabCardBox(o) {
    var w = o.w * 0.86, h = w * 88 / 63;
    return { x: o.x + (o.w - w) / 2, y: o.y + o.h - h - o.h * 0.035, w: w, h: h };
  }
  // One artwork look: finds the card anywhere in the frame at any reasonable size (~50 ms).
  // guide = the on-screen frame, det = the edge-finder's box (a starting hint, may be null).
  function artLook(guide, det) {
    if (!S.art) return null;
    var f = artCanvas(guide, det), ix = CardCore.index();
    var res = ArtHash.scanFrame(S.art, f.d, f.w, f.h, f.box, { detected: f.det });
    // Same picture reprinted in other sets (Base Set vs Base Set 2...): one group, not rivals.
    // v3.7: the Japanese and English printings of the same picture are one group too (their names
    // differ only because one is in Japanese); the printed number / set code then picks the language.
    var J = ArtHash.judge(S.art, res.hits, function (i, j) {
      var a = ix.cards[i], b = ix.cards[j];
      return (a.key === b.key || a.set.lang !== b.set.lang) && ArtHash.between(S.art, i, j) <= ArtHash.LOCK.reprint;
    });
    if (!J.best) return null;
    // langGap: how much closer the best match is than its closest twin in the OTHER language (null = no twin).
    var best = ix.cards[J.best.i], other = null;
    J.group.forEach(function (h) { if (ix.cards[h.i].set.lang !== best.set.lang && (other === null || h.d < other)) other = h.d; });
    return { card: best, d: J.best.d, gap: J.gap, conf: J.conf, instant: J.instant, langGap: other === null ? null : other - J.best.d,
      // v4.5: are the card's edges really there? Stops a random match on an empty frame.
      seen: J.instant || ArtHash.outline(f.d, f.w, f.h, res.box) >= 3,
      group: J.group.map(function (h) { return ix.cards[h.i]; }),
      ranked: res.hits.map(function (h) { return { card: ix.cards[h.i] }; }) };
  }
  // Reprinted artwork: let the text reader's number pick the right set if it has seen one.
  // v3.8: same picture in English AND Japanese -> never stall. Show the closest printing at once,
  // keep reading the card's own printing (set code, "EN" mark, English name, slab "JAPANESE"),
  // switch by itself if the card says the other language, and offer a one-tap EN/JP switch.
  function pickFromGroup(art) {
    if (art.group.length < 2) return { card: art.card, settled: true };
    var m = S.ev.card.m || {}, best = null;
    Object.keys(m).forEach(function (k) {
      var r = m[k];
      if (art.group.indexOf(r.card) >= 0 && r.num >= 2.5 && (!best || r.num > best.num)) best = r;
    });
    if (art.langGap !== null && art.langGap !== undefined) {
      var L = langOf(art, m);
      // v4.3: nothing proves Japanese -> show the English printing (these are US streams).
      if (!L) return { card: (art.card.set.lang === 'ja' && twinIn(art.card, 'en', art.group)) || art.card, settled: false, langUnsure: true };
      var mine = art.group.filter(function (c) { return c.set.lang === L; });
      if (best && best.card.set.lang === L) return { card: best.card, settled: true };
      return { card: mine[0], settled: mine.length < 2, group: mine };
    }
    return best ? { card: best.card, settled: true } : { card: art.card, settled: false };
  }
  // Which language is this card? From (in order): a clue the card printed (S.lang), a printed number that
  // fits only one language's set, or artwork clearly closer to one language's printing (LANG_GAP).
  // Measured Dec 22 2026: English cards with a Japanese twin sat 28-40 closer to the English printing;
  // Japanese cards 24-26 closer to the Japanese one, but near-identical twins (Japanese 151 vs English 151)
  // only 4-10. 20 accepts the clear cases; near-ties ask "English or Japanese?" instead of guessing.
  var LANG_GAP = 20;
  function langOf(art, m) {
    if (S.lang) return S.lang;
    var top = { en: 0, ja: 0 };
    Object.keys(m || {}).forEach(function (k) {
      var r = m[k];
      if (art.group.indexOf(r.card) >= 0 && r.num > top[r.card.set.lang]) top[r.card.set.lang] = r.num;
    });
    if (top.ja >= 2.5 && top.ja > top.en) return 'ja';
    if (top.en >= 2.5 && top.en > top.ja) return 'en';
    if (art.langGap >= LANG_GAP) return art.card.set.lang;
    return null;
  }
  // v3.8: if the card has said its language and this pick is the other-language twin, return the right twin.
  function langSwap(card) {
    var la = S.lastArt;
    if (!card || !la || la.langGap === null || la.langGap === undefined || la.group.indexOf(card) < 0) return null;
    var L = langOf(la, S.ev.card.m);
    if (!L && card.set.lang === 'ja') L = 'en';            // v4.3: unproven Japanese falls back to the English twin
    if (!L || card.set.lang === L) return null;
    return twinIn(card, L, la.group);
  }
  // The printing of the same picture in language L (prefer the same card number, then the closest art).
  function twinIn(card, L, group) {
    var list = (group || []).filter(function (c) { return c.set.lang === L; });
    if (!list.length) return null;
    var same = list.filter(function (c) { return CardCore.sameNumber ? CardCore.sameNumber(c.localId, card.localId) : c.localId === card.localId; });
    return (same[0] || list[0]);
  }
  // Language clues from one frame's text. Japanese set code -> ja. "EN" mark or an English name that
  // matches the English printing -> en. The first clear clue wins for this card.
  function langClue(nameText, numText) {
    if (S.lang) return;
    var code = CardCore.parseSetCode(numText), ix = CardCore.index();
    // A printed total ("/198") that only the English printing has settles it, even if the card number was misread.
    var total = String(numText || '').match(/\/\s*(\d{2,3})(?!\d)/), group = (S.lastArt && S.lastArt.group) || [];
    var has = function (lang) { return group.some(function (c) { return c.set.lang === lang && Number(c.set.off) === Number(total[1]); }); };
    if (total && has('en') && !has('ja')) { S.lang = 'en'; return; }
    // v3.8 fix: codes are read upper-case ("SV2A") but stored as printed ("SV2a"); compare case-free.
    // v4.3: short codes ("S8", "M2") show up in OCR noise, so they only count when the picture also points at that set.
    var jaCode = function (s) { return s.lang === 'ja' && String(s.abbr || '').toUpperCase() === code; };
    if (code && !new RegExp(code + '\\s*/', 'i').test(String(numText || '')) && group.some(function (c) { return jaCode(c.set); })) { S.lang = 'ja'; return; }
    // v3.9: "PAL EN" only counts with a gap before EN AND a real English set code (the word "BEEN" in OCR noise
    // used to flip a Japanese Charizard ex to English).
    var enm = String(numText || '').toUpperCase().match(/\b([A-Z]{2,4})[\s•·.]+EN\b/);
    if (enm && ix.sets.some(function (s) { return s.lang !== 'ja' && String(s.abbr || '').toUpperCase().split(':')[0] === enm[1]; })) { S.lang = 'en'; return; }
    // v3.8: Japanese cards print the rarity as letters right after the number ("065/165 RR", "201/165 SAR");
    // English cards use a symbol there. Only used to choose between two printings of the same picture.
    // v4.3: English rarity symbols can misread as these letters, so it takes two separate reads.
    if (/\d{2,3}\s*\/\s*\d{2,3}\s*[|l1]?\s*(SAR|CHR|CSR|RRR|RR|AR|SR|UR|HR)\b/.test(String(numText || '').toUpperCase())) {
      if (++S.jaRarity >= 2) { S.lang = 'ja'; return; }
    }
    var la = S.lastArt, words = CardCore.letters(nameText || '');
    if (la && words.length >= 4 && la.group.some(function (c) { return c.set.lang === 'en' && CardCore.nameSim(c.key, words) >= 0.8; })) S.lang = 'en';
  }

  // ---------- slab barcodes (v3.5) ----------
  // PSA, CGC, BGS and TAG labels carry a barcode or QR code holding the cert number. Reading it:
  //  - proves it's a slab, so the scanner stops guessing "raw card or slab?" and reads it as a slab
  //  - gives the cert number exactly (OCR on that tiny print is unreliable)
  //  - a slab seen before is recognised instantly by its cert (remembered on this phone)
  //  - with a free PSA API token (Settings), a PSA cert is looked up: card, year, grade and POP.
  var CERT_KEY = 'fh.certmap.v1', PSA_KEY = 'fh.psa.token.v1';
  var BC = { p: null, busy: false, last: 0, fails: 0 };
  var FORMATS = ['QRCode', 'MicroQRCode', 'Code128', 'Code39', 'DataMatrix', 'PDF417', 'ITF'];
  function certMap() { try { return JSON.parse(localStorage.getItem(CERT_KEY)) || {}; } catch (e) { return {}; } }
  function rememberCert(cert, id) {
    if (!cert || !id || /^label:/.test(id)) return;
    var m = certMap();
    if (m[cert] === id) return;
    m[cert] = id;
    var keys = Object.keys(m);
    if (keys.length > 3000) delete m[keys[0]];
    try { localStorage.setItem(CERT_KEY, JSON.stringify(m)); } catch (e) { /* storage full is fine */ }
  }
  function barcodeReady() {
    if (BC.p) return BC.p;
    BC.p = loadScript('lib/zxing/zxing-reader.js').then(function () {
      var base = new URL('lib/zxing/', location.href).href;
      ZXingWASM.prepareZXingModule({ overrides: { locateFile: function (p, pre) { return /\.wasm$/.test(p) ? base + 'zxing_reader.wasm' : pre + p; } } });
      return ZXingWASM;
    });
    BC.p.catch(function () { BC.p = null; });
    return BC.p;
  }
  function parseCode(t) {
    t = String(t || '').trim();
    var m;
    if ((m = t.match(/psacard\.com\/cert\/(\d{6,10})/i))) return { grader: 'PSA', cert: m[1] };
    if ((m = t.match(/cgccards\.com\/certlookup\/(\d{6,14})/i))) return { grader: 'CGC', cert: m[1] };
    if ((m = t.match(/beckett\.com\D*(\d{7,12})/i))) return { grader: 'BGS', cert: m[1] };
    if ((m = t.match(/tag(?:grading)?\.com\/(?:.*\/)?([A-Z0-9]{6,14})\/?$/i))) return { grader: 'TAG', cert: m[1].toUpperCase() };
    if ((m = t.match(/gosgc\.com\D*(\d{7,12})/i))) return { grader: 'SGC', cert: m[1] };     // v4.0: SGC labels
    if ((m = t.match(/^(\d{7,12})$/))) return { grader: null, cert: m[1] };
    if ((m = t.match(/(?:^|\D)(\d{7,12})(?:\D|$)/))) return { grader: null, cert: m[1] };
    return null;
  }
  S.parseCode = parseCode;
  // Crop the part of the frame where a label would be, at a resolution barcodes survive.
  // v3.8: never shrink (a 4K phone frame used to be scaled down, losing the thin bars), and rotate
  // through three looks: whole label area, the label strip alone enlarged, and a sharpened version.
  function codeCanvas(r, o, mode) {
    var v = $('cam'), vw = v.videoWidth, vh = v.videoHeight, R;
    if (o && mode === 1) R = { x: o.x, y: o.y, w: o.w, h: o.h * 0.27 };
    else if (o) R = { x: o.x - o.w * 0.05, y: o.y - o.h * 0.04, w: o.w * 1.1, h: o.h * 0.4 };
    else R = { x: r.x - r.w * 0.1, y: r.y - r.h * 0.12, w: r.w * 1.2, h: r.h * 0.75 };
    R.x = Math.max(0, R.x); R.y = Math.max(0, R.y);
    R.w = Math.min(vw - R.x, R.w); R.h = Math.min(vh - R.y, R.h);
    if (R.w < 40 || R.h < 20) return null;
    var k = Math.max(1, Math.min(mode === 1 ? 2.6 : 2, (mode === 1 ? 2000 : 1600) / R.w)), c = codeCanvas.c || (codeCanvas.c = document.createElement('canvas'));
    c.width = Math.round(R.w * k); c.height = Math.round(R.h * k);
    var g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(v, R.x, R.y, R.w, R.h, 0, 0, c.width, c.height);
    var img = g.getImageData(0, 0, c.width, c.height);
    if (mode === 2) sharpen(img);
    return img;
  }
  // Grey + contrast stretch + unsharp mask: brings blurred thin bars back apart (~10 ms).
  function sharpen(img) {
    var d = img.data, w = img.width, h = img.height, n = w * h, y = new Float32Array(n), lo = 255, hi = 0, i;
    for (i = 0; i < n; i++) { var p = i * 4, v = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; y[i] = v; }
    var hist = new Uint32Array(256);
    for (i = 0; i < n; i++) hist[y[i] | 0]++;
    var acc = 0; for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.02) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.02) { hi = i; break; } }
    var span = Math.max(16, hi - lo);
    for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) {
      i = yy * w + xx;
      var l = xx > 0 ? y[i - 1] : y[i], r2 = xx < w - 1 ? y[i + 1] : y[i], u = yy > 0 ? y[i - w] : y[i], dn = yy < h - 1 ? y[i + w] : y[i];
      var s = y[i] + 1.6 * (y[i] - (l + r2 + u + dn) / 4);
      s = (s - lo) * 255 / span;
      s = s < 0 ? 0 : s > 255 ? 255 : s;
      var q = i * 4; d[q] = d[q + 1] = d[q + 2] = s;
    }
  }
  // One barcode look. Never blocks the artwork scan; resolves to the parsed code or null.
  function barcodeLook(r, o, hard) {
    if (BC.busy || (!hard && Date.now() - BC.last < 220)) return Promise.resolve(null);
    BC.mode = ((BC.mode || 0) + 1) % 3;
    var mode = o ? BC.mode : 0;
    var img = codeCanvas(r, o, mode);
    if (!img) { BC.noImg = (BC.noImg || 0) + 1; return Promise.resolve(null); }
    BC.busy = true; BC.last = Date.now();
    BC.calls = (BC.calls || 0) + 1; BC.size = img.width + 'x' + img.height + '/m' + mode;
    var gen = S.gen;
    var harder = !!hard || (o && mode !== 0);    // the enlarged and sharpened looks search every row
    var read = barcodeReady().then(function (Z) {
      return Z.readBarcodes(img, { formats: FORMATS, tryHarder: harder, tryRotate: true, tryInvert: !!hard, tryDownscale: true, maxNumberOfSymbols: 2 });
    });
    // Never let a slow or stuck barcode read hold up the scanner.
    var cap = new Promise(function (res, rej) { setTimeout(function () { rej(new Error('barcode timeout')); }, hard ? 2500 : 1500); });
    return Promise.race([read, cap]).then(function (list) {
      var hit = null;
      (list || []).forEach(function (b) { if (!hit && b.isValid) hit = parseCode(b.text); });
      if (hit && gen === S.gen) gotCode(hit);
      return hit;
    }).catch(function (e) { BC.fails++; BC.err = String(e && e.message || e).slice(0, 120); return null; })
      .then(function (x) { BC.busy = false; return x; });
  }
  function gotCode(hit) {
    var fresh = S.certDone !== hit.cert;
    S.certDone = hit.cert;
    S.slabHint = true;
    S.certOk = true;
    // v4.3: only real evidence shows a card as graded: a barcode/QR cert, a cert this phone already knows,
    // a grader's name on the label, or PSA confirming the number. Digits read off a card are not enough.
    if (!hit.ocr && (hit.grader || /^\d{8,10}$/.test(hit.cert))) S.slabProof = true;
    S.slabInfo.cert = hit.cert;
    if (hit.grader) S.slabInfo.grader = hit.grader;
    if (!fresh) return;
    var known = certMap()[hit.cert], c = known && byId(known);
    if (c && (!hit.ocr || graded())) { S.slabProof = true; S.lockThumb = S.lastThumbSafe(); S.movedOn = false; render(c, { slab: S.slabInfo }, 'sure'); status('Got it', 'locked'); return; }
    var cur = S.lockedGen === S.gen && S.shownId && byId(S.shownId);
    if (cur && graded()) { rememberCert(hit.cert, S.shownId); render(cur, { slab: S.slabInfo }, 'sure'); }
    else if (!cur && graded()) repaintLabel();
    if (!hit.ocr || graded()) psaLookup(hit);      // digits read off a raw card are never looked up
  }
  // v3.7: cert number read from the PRINTED label (second route when the barcode/QR can't be read).
  // A cert only counts once two separate frames read the exact same number, so one bad read can
  // never pull up the wrong remembered slab.
  function certVote(texts) {      // all the readings of ONE frame; each number counts once per frame
    if (S.certOk) return;
    var v = S.certVotes || (S.certVotes = {}), seen = {};
    texts.forEach(function (text) {
      var c = text && CardCore.parseCert(text);
      if (!c || seen[c] || S.certOk) return;
      seen[c] = 1;
      v[c] = (v[c] || 0) + 1;
      if (v[c] >= 2) { S.certFrom = 'label'; gotCode({ grader: S.slabInfo.grader || null, cert: c, ocr: true }); }
    });
  }
  S.certVote = certVote;
  // PSA's public API (free account, ~100 lookups a day). Only used when a token is saved in Settings.
  var psaMemo = {};
  function psaLookup(hit) {
    var token = localStorage.getItem(PSA_KEY);
    if (!token || (hit.grader && hit.grader !== 'PSA') || !/^\d{7,10}$/.test(hit.cert)) return;
    var gen = S.gen;
    var p = psaMemo[hit.cert] || (psaMemo[hit.cert] = fetch('https://api.psacard.com/publicapi/cert/GetByCertNumber/' + hit.cert,
      { headers: { Authorization: 'bearer ' + token } }).then(function (r) { if (!r.ok) throw new Error('PSA ' + r.status); return r.json(); }));
    p.then(function (j) {
      var P = j && j.PSACert;
      if (!P || gen !== S.gen) return;
      S.slabProof = true;
      S.slabInfo.grader = 'PSA';
      if (P.CardGrade) S.slabInfo.grade = String(P.CardGrade).replace(/^[A-Z\s-]*?(\d+(\.\d)?)$/, '$1');
      S.slabInfo.gradeLabel = P.GradeDescription || S.slabInfo.gradeLabel;
      if (P.TotalPopulation != null) S.slabInfo.pop = { at: P.TotalPopulation, higher: P.PopulationHigher };
      var c = (S.lockedGen === S.gen && S.shownId && byId(S.shownId)) || psaToCard(P);
      if (!c) { repaintLabel(); return; }
      rememberCert(hit.cert, CardCore.cardId(c));
      S.lockThumb = S.lastThumbSafe(); S.movedOn = false;
      render(c, { slab: S.slabInfo }, 'sure');
      status('Got it', 'locked');
    }).catch(function () { delete psaMemo[hit.cert]; });
  }
  function repaintLabel() { if (S.lockedGen === S.gen && S.lastLabel && /^label:/.test(S.shownId || '')) renderLabel(S.lastLabel); }
  // PSA label words ("CHARIZARD-HOLO", "POKEMON BASE SET", "4") back to a card in the index.
  function psaToCard(P) {
    var name = String(P.Subject || '').replace(/^(FA|SR|HR|UR|SIR|IR)\//i, '').replace(/-(HOLO|REV\.?\s*HOLO|REVERSE\s*HOLO|1ST\s*EDITION|SHADOWLESS).*$/i, '').trim();
    var num = String(P.CardNumber || '').replace(/^#/, '');
    var list = [];
    try { list = CardCore.typedSearch(name, num); } catch (e) { return null; }
    if (!list.length) return null;
    var brand = String(P.Brand || '').toLowerCase(), year = String(P.Year || '');
    var score = function (c) {
      var s = 0, set = c.set.name.toLowerCase();
      if (year && String(c.set.date || '').slice(0, 4) === year) s += 3;
      set.split(/\s+/).forEach(function (w) { if (w.length > 2 && brand.indexOf(w) >= 0) s += 1; });
      return s;
    };
    list.sort(function (a, b) { return score(b) - score(a); });
    return list.length === 1 || score(list[0]) > score(list[1]) ? list[0] : null;
  }

  // ---------- tap to scan (v3.5) ----------
  // Tapping the camera does a careful search: several frames, raw and slab, plus a hard barcode read.
  // If nothing is certain, it shows the closest matches to tap instead of giving up.
  function deepScan() {
    if (S.deep) return;
    if (!S.stream) { startCamera(); return; }
    S.deep = true;
    var box = $('camBox');
    box.classList.remove('tapped'); void box.offsetWidth; box.classList.add('tapped');
    status('Looking closely', 'reading');
    var waitIdle = function (f) { if (S.busy) setTimeout(function () { waitIdle(f); }, 30); else f(); };
    waitIdle(function () {
      S.busy = true;
      newObject(); S.lockThumb = null; S.shownId = null; S.rejected = null;
      var best = null, votes = {}, n = 0, code = null;
      var r0 = cardRect(), o0 = r0 && detect(r0);
      var codeP = r0 ? barcodeLook(r0, o0, true).then(function (h) { code = h; }) : Promise.resolve();
      function consider(a) {
        if (!a) return;
        var id = CardCore.cardId(a.card);
        votes[id] = (votes[id] || 0) + 1;
        if (!best || a.d < best.d) best = a;
      }
      function finish(win) {
        codeP.then(function () {
          S.busy = false; S.deep = false;
          if (S.shownId) return;                 // the barcode memory or PSA already showed it
          if (win && win.seen) {
            var pick = pickFromGroup(win);
            S.lockThumb = S.lastThumbSafe(); S.movedOn = false;
            S.lastArt = win;
            render(pick.card, { ranked: win.ranked, slab: S.slabHint ? S.slabInfo : null }, 'sure', { group: pick.settled || pick.langUnsure ? null : (pick.group || win.group) });
            S.langPending = !!pick.langUnsure;
            status('Got it', 'locked');
          } else if (best) {
            status('Tap the right card below', 'reading');
            closest(best);
          } else {
            status('No card found. Fill the frame, then tap again.');
          }
        });
      }
      (function step() {
        var r = cardRect();
        if (!r || !$('cam').videoWidth) { finish(null); return; }
        var o = detect(r);
        try {
          consider(artLook(r, o));
          if (o) consider(artLook(r, slabCardBox(o)));
          if (n % 2) consider(artLook(r, null));
        } catch (e) { /* keep going */ }
        n++;
        var lead = best && CardCore.cardId(best.card);
        if (best && (best.conf === 'sure' || (best.conf === 'likely' && votes[lead] >= 2))) { finish(best); return; }
        if (n < 8) setTimeout(step, 80); else finish(best && best.conf === 'likely' ? best : null);
      })();
    });
  }
  function closest(best) {
    var seen = {}, list = [];
    [best.card].concat(best.group || []).concat((best.ranked || []).map(function (x) { return x.card; })).forEach(function (c) {
      var k = CardCore.cardId(c);
      if (!seen[k] && list.length < 9) { seen[k] = 1; list.push(c); }
    });
    FH.openSheet('Is it one of these?', '<p class="fine">Closest matches. Tap the right one, or close and tap the camera again.</p><div class="choices">' + tiles(list) + '</div>',
      function (root) { bindAlts(root); });
  }

  // ---------- text readers ----------
  // One promise per script URL. (Before v3.7 this returned early whenever Tesseract was loaded, so the
  // slab barcode reader was never actually loaded once the text reader had started.)
  var scripts = {};
  function loadScript(src) {
    if (scripts[src]) return scripts[src];
    scripts[src] = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { res(); };
      s.onerror = function () { delete scripts[src]; s.remove(); rej(new Error('Could not load the card reader. Check the Wi-Fi.')); };
      document.head.appendChild(s);
    });
    return scripts[src];
  }
  function workers() {
    if (S.workers) return Promise.resolve(S.workers);
    if (S.wp) return S.wp;
    S.wp = loadScript(TESS_URL).then(function () {
      var T = window.Tesseract;
      var numW = function () {
        return T.createWorker('eng', 1).then(function (w) {
          return w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '0123456789/ABCDEFGHIJKLMNOPQRSTUVWXYZ' })
            .then(function () { return w; });
        });
      };
      return Promise.all([
        T.createWorker('eng', 1).then(function (w) {
          return w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' }).then(function () { return w; });
        }),
        numW(), numW(),
        // v3.7: cert number reader for slab labels (digits only, sparse text so it finds the number anywhere on the label)
        T.createWorker('eng', 1).then(function (w) {
          return w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789#' }).then(function () { return w; });
        })
      ]);
    }).then(function (ws) {
      S.workers = { name: ws[0], numL: ws[1], numR: ws[2], cert: ws[3] };
      return S.workers;
    });
    S.wp.catch(function () { S.wp = null; });
    return S.wp;
  }
  function read(w, canvas) {
    return w.recognize(canvas).then(function (r) { return (r && r.data && r.data.text) || ''; });
  }

  // ---------- camera ----------
  // iPhone Pro models hand web apps a VIRTUAL camera ("Back Triple Camera") that keeps swapping
  // between the main, ultra-wide (macro) and zoom lenses as a card gets close. That swap is the
  // jolt, and it blurs frames. So we always open ONE real lens by its id, and let the streamer
  // pick which one with the .5x / 1x / 2x buttons (remembered):
  //   .5x = ultra-wide lens: focuses very close, so a card can be held near the phone
  //   1x  = main lens
  //   2x  = main lens zoomed in, for holding a card further back
  var CAM_KEY = 'fh.camId', LENS_KEY = 'fh.lens', ZOOMS = { '0.5': 1, '1': 1, '2': 2 };
  S.devs = { main: null, ultra: null };
  try { S.lens = localStorage.getItem(LENS_KEY) || '0.5'; } catch (e) { S.lens = '0.5'; }
  function isMainBack(label) {
    label = String(label || '');
    return /back|rear|environment/i.test(label) && !/ultra|tele|dual|triple|front|macro/i.test(label);
  }
  function isUltraBack(label) {
    label = String(label || '');
    return /ultra/i.test(label) && !/front/i.test(label);
  }
  function openCam(id) {
    var v = { width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } };
    if (id) v.deviceId = { exact: id }; else v.facingMode = { ideal: 'environment' };
    return navigator.mediaDevices.getUserMedia({ audio: false, video: v });
  }
  // Which real lenses does this phone have? (Labels are only readable after camera permission.)
  function findLenses() {
    if (!navigator.mediaDevices.enumerateDevices) return Promise.resolve(S.devs);
    return navigator.mediaDevices.enumerateDevices().then(function (ds) {
      ds.forEach(function (d) {
        if (d.kind !== 'videoinput' || !d.deviceId) return;
        if (!S.devs.main && isMainBack(d.label)) S.devs.main = d.deviceId;
        if (!S.devs.ultra && isUltraBack(d.label)) S.devs.ultra = d.deviceId;
      });
      return S.devs;
    }).catch(function () { return S.devs; });
  }
  function lensKey() { return S.lens === '0.5' ? CAM_KEY + '.ultra' : CAM_KEY; }
  function wantedId() {
    if (S.lens === '0.5' && !S.devs.ultra) S.lens = '1';      // no wide lens on this phone
    return S.lens === '0.5' ? S.devs.ultra : S.devs.main;
  }
  function isWanted(tr) {
    if (!tr) return false;
    return S.lens === '0.5' ? isUltraBack(tr.label) : isMainBack(tr.label);
  }
  function startCamera() {
    var msg = $('camMsg');
    if (S.stream) return Promise.resolve(true);
    if (S.camP) return S.camP;
    if (S.fake) return Promise.resolve(fakeStream(S.fake));
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.textContent = 'Open the app from its home-screen icon to use the camera';
      msg.hidden = false;
      return Promise.resolve(false);
    }
    var saved = null;
    try { saved = localStorage.getItem(lensKey()); } catch (e) { /* private mode */ }
    S.camP = (saved ? openCam(saved).catch(function () { return openCam(null); }) : openCam(null)).then(function (stream) {
      return findLenses().then(function () {
        var tr = stream.getVideoTracks()[0];
        if (isWanted(tr)) return stream;
        // Got the virtual multi-lens camera (or the other lens): swap to the one that was picked.
        var id = wantedId();
        if (!id || (tr && tr.getSettings && tr.getSettings().deviceId === id)) return stream;
        stream.getTracks().forEach(function (t) { t.stop(); });
        return openCam(id).catch(function () { return openCam(null); });
      });
    }).then(function (stream) {
      var tr = stream.getVideoTracks()[0];
      try {
        var st = tr && tr.getSettings ? tr.getSettings() : {};
        if (st.deviceId && isWanted(tr)) localStorage.setItem(lensKey(), st.deviceId);
      } catch (e) { /* fine */ }
      useStream(stream);
      msg.hidden = true;
      S.camP = null;
      paintLenses();
      return true;
    }).catch(function () {
      S.camP = null;
      msg.textContent = 'Tap to turn on the camera';
      msg.hidden = false;
      return false;
    });
    return S.camP;
  }
  // The .5x / 1x / 2x buttons on the camera. Only shows lenses this phone really has.
  function paintLenses() {
    var box = $('lenses');
    if (!box) return;
    var have = { '0.5': !!S.devs.ultra || !!S.fake, '1': true, '2': true };
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) {
      var l = b.getAttribute('data-lens');
      b.hidden = !have[l];
      b.classList.toggle('on', l === S.lens);
    });
    box.hidden = false;
  }
  function setLens(l) {
    if (l === S.lens || S.camP) return;
    var sameLens = (l === '0.5') === (S.lens === '0.5');   // 1x <-> 2x is the same lens, just zoom
    S.lens = l;
    try { localStorage.setItem(LENS_KEY, l); } catch (e) { /* fine */ }
    S.lockThumb = null; S.prevThumb = null; newObject();
    S.ignoreUntil = Date.now() + 500;                      // let the picture settle before reading
    paintLenses();
    if (sameLens && S.stream && !S.fake) { applyZoom(); return; }
    if (S.fake) { applyZoom(); return; }
    if (S.stream) S.stream.getTracks().forEach(function (t) { t.stop(); });
    S.stream = null; S.track = null;
    startCamera();
  }
  function setCssZoom(k) {
    S.cssZoom = k;
    $('cam').style.transform = k > 1 ? 'scale(' + k + ')' : '';
  }
  // Zoom: the lens's own zoom when the phone offers it (sharper), otherwise enlarge the picture on screen.
  function applyZoom() {
    var z = ZOOMS[S.lens] || 1;
    if (S.fake) { setCssZoom(z); return; }
    var caps = S.track && S.track.getCapabilities ? S.track.getCapabilities() : {};
    if (caps.zoom && caps.zoom.max >= 1.3) {
      setCssZoom(1);
      var zz = Math.max(caps.zoom.min || 1, Math.min(z, caps.zoom.max));
      S.track.applyConstraints({ advanced: [{ zoom: zz }] }).catch(function () { setCssZoom(z); });
    } else setCssZoom(z);
  }
  function useStream(stream) {
    S.stream = stream;
    S.track = stream.getVideoTracks()[0] || null;
    var mine = S.track;
    if (S.track) S.track.addEventListener('ended', function () { if (S.track === mine) { S.stream = null; S.track = null; } });   // iOS stops it in the background
    var v = $('cam');
    v.srcObject = stream;
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
    var caps = S.track && S.track.getCapabilities ? S.track.getCapabilities() : {};
    try {
      if (caps.focusMode && caps.focusMode.indexOf('continuous') >= 0) S.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
    } catch (e) { /* fine */ }
    applyZoom();
    $('torch').hidden = !(caps && caps.torch);
  }
  function toggleTorch() {
    if (!S.track) return;
    S.torch = !S.torch;
    S.track.applyConstraints({ advanced: [{ torch: S.torch }] }).then(function () {
      $('torch').classList.toggle('on', S.torch);
    }).catch(function () { S.torch = false; $('torch').classList.remove('on'); });
  }

  // Test mode (?fake=image-url): a synthetic camera that holds a card image in the frame.
  function fakeStream(url) {
    var c = document.createElement('canvas');
    c.width = 1080; c.height = 1920;
    var g = c.getContext('2d'), img = new Image();
    img.crossOrigin = 'anonymous';
    var state = { img: img, ok: false };
    S.fakeState = state;
    img.onload = function () { state.ok = true; };
    img.src = url;
    function paint() {
      g.fillStyle = '#2a2622'; g.fillRect(0, 0, c.width, c.height);
      var r = cardRect(true);
      if (state.ok && r) {
        g.save();
        g.translate(r.x + r.w / 2, r.y + r.h / 2);
        g.rotate(state.rot != null ? state.rot : 0.02);
        var sl0 = state.slab;
        g.filter = 'blur(' + (state.blur != null ? state.blur : 0.7) + 'px) brightness(' + (sl0 && sl0.tint ? 0.78 : 0.93) + ') contrast(0.92)';
        var k = state.scale || 0.95;
        if (state.slab) {
          // Synthetic graded slab: plastic case, label on top, card below.
          var SH = r.h * k, SW = SH * 0.6, x0 = -SW / 2, y0 = -SH / 2;
          g.fillStyle = '#c9d2d6'; g.fillRect(x0, y0, SW, SH);
          g.fillStyle = '#dfe6e9'; g.fillRect(x0 + SW * 0.03, y0 + SH * 0.02, SW * 0.94, SH * 0.96);
          var lh = SH * 0.2, sl = state.slab;
          g.fillStyle = '#ffffff'; g.fillRect(x0 + SW * 0.05, y0 + SH * 0.03, SW * 0.9, lh);
          g.strokeStyle = sl.color || '#c8102e'; g.lineWidth = SH * 0.008; g.strokeRect(x0 + SW * 0.05, y0 + SH * 0.03, SW * 0.9, lh);
          g.fillStyle = '#111'; g.textBaseline = 'top';
          var fsz = SH * 0.026;
          (sl.lines || []).forEach(function (t, li) {
            g.font = (li === 0 ? 'bold ' : '') + fsz + 'px Arial, Helvetica, sans-serif';
            g.fillText(t, x0 + SW * 0.09, y0 + SH * 0.05 + li * fsz * 1.35);
          });
          // v3.9: PSA's right-hand column (#number, grade words, grade, cert), right-aligned
          (sl.right || []).forEach(function (t, li) {
            g.font = 'bold ' + fsz + 'px Arial, Helvetica, sans-serif';
            g.textAlign = 'right';
            g.fillText(t, x0 + SW * 0.91, y0 + SH * 0.05 + li * fsz * 1.35);
            g.textAlign = 'left';
          });
          if (sl.codeUrl && !sl.codeImg) { sl.codeImg = new Image(); sl.codeImg.src = sl.codeUrl; }
          if (sl.codeImg && sl.codeImg.complete && sl.codeImg.naturalWidth) {   // test slab barcode / QR on the label
            var ci = sl.codeImg, chh = lh * (sl.codeH || 0.78), cww = chh * ci.naturalWidth / ci.naturalHeight;
            g.drawImage(ci, x0 + SW * 0.93 - cww, y0 + SH * 0.03 + (lh - chh) / 2, cww, chh);
          }
          var cw = SW * 0.86, ch = cw * 88 / 63;
          g.drawImage(state.img, -cw / 2, y0 + SH * 0.25 + (SH * 0.72 - ch) / 2, cw, ch);
          if (sl.tint) {   // warm, dim room light: orange multiply over everything + a glare streak on the label
            g.filter = 'none';
            g.globalCompositeOperation = 'multiply';
            g.fillStyle = 'rgb(255,196,120)'; g.fillRect(x0, y0, SW, SH);
            g.globalCompositeOperation = 'source-over';
            var gl = g.createLinearGradient(x0, y0, x0 + SW, y0 + lh);
            gl.addColorStop(0.35, 'rgba(255,250,235,0)'); gl.addColorStop(0.5, 'rgba(255,250,235,0.33)'); gl.addColorStop(0.62, 'rgba(255,250,235,0)');
            g.fillStyle = gl; g.fillRect(x0, y0, SW, lh + SH * 0.05);
          }
        } else {
          g.drawImage(state.img, -r.w * k / 2, -r.h * k / 2, r.w * k, r.h * k);
        }
        g.restore();
      }
      setTimeout(paint, 66);
    }
    paint();
    useStream(c.captureStream(15));
    $('camMsg').hidden = true;
    paintLenses();
    return true;
  }

  // Where the on-screen frame sits in the real video pixels (video uses object-fit: cover,
  // and may be enlarged with a CSS zoom; the video's own on-screen box already includes that).
  function cardRect(forFake) {
    var v = $('cam'), box = v.getBoundingClientRect(), g = $('guide').getBoundingClientRect();
    var vw = forFake ? 1080 : v.videoWidth, vh = forFake ? 1920 : v.videoHeight;
    if (!vw || !vh || !box.width) return null;
    var scale = Math.max(box.width / vw, box.height / vh);
    var ox = (box.width - vw * scale) / 2, oy = (box.height - vh * scale) / 2;
    var x = (g.left - box.left - ox) / scale, y = (g.top - box.top - oy) / scale;
    return { x: Math.max(0, x), y: Math.max(0, y), w: Math.min(vw, g.width / scale), h: Math.min(vh, g.height / scale) };
  }

  // Cut a strip out of the card, enlarge it, stretch the contrast for the reader.
  // bin=true also turns it into crisp black-on-white (local threshold), best for tiny numbers on busy art.
  // v3.9 wb=true: white-balance first (each colour channel stretched on its own), so a slab label under warm,
  // dim room light reads like a label in daylight before it is turned grey.
  function grab(r, fx0, fy0, fx1, fy1, targetW, invert, bin, wb) {
    var v = $('cam');
    var sx = r.x + r.w * fx0, sy = r.y + r.h * fy0, sw = r.w * (fx1 - fx0), sh = r.h * (fy1 - fy0);
    var vw = v.videoWidth, vh = v.videoHeight;
    if (sx < 0) { sw += sx; sx = 0; }
    if (sy < 0) { sh += sy; sy = 0; }
    if (sx + sw > vw) sw = vw - sx;
    if (sy + sh > vh) sh = vh - sy;
    var k = Math.min(4, targetW / sw);
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    var g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    var img = g.getImageData(0, 0, c.width, c.height), d = img.data, n = d.length / 4, i;
    if (wb) {
      var lo3 = [0, 0, 0], hi3 = [255, 255, 255];
      for (var ch = 0; ch < 3; ch++) {
        var h3 = new Uint32Array(256), a3 = 0, cut3 = n * 0.01, q3;
        for (i = 0; i < n; i++) h3[d[i * 4 + ch]]++;
        for (q3 = 0; q3 < 255 && (a3 += h3[q3]) < cut3; q3++); lo3[ch] = q3; a3 = 0;
        for (q3 = 255; q3 > 0 && (a3 += h3[q3]) < cut3; q3--); hi3[ch] = q3;
      }
      for (i = 0; i < n; i++) for (ch = 0; ch < 3; ch++) {
        var vv = (d[i * 4 + ch] - lo3[ch]) * 255 / Math.max(24, hi3[ch] - lo3[ch]);
        d[i * 4 + ch] = vv < 0 ? 0 : vv > 255 ? 255 : vv;
      }
    }
    var hist = new Uint32Array(256), Y = new Uint8ClampedArray(n);
    for (i = 0; i < n; i++) {
      var y = (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) | 0;
      Y[i] = y; hist[y]++;
    }
    var lo = 0, hi = 255, acc = 0, cut = n * 0.02;
    for (lo = 0; lo < 255 && (acc += hist[lo]) < cut; lo++);
    acc = 0;
    for (hi = 255; hi > 0 && (acc += hist[hi]) < cut; hi--);
    var span = Math.max(30, hi - lo);
    for (i = 0; i < n; i++) {
      var o = (Y[i] - lo) * 255 / span;
      if (invert) o = 255 - o;
      Y[i] = o < 0 ? 0 : o > 255 ? 255 : o;
    }
    if (bin) {
      // Bradley local threshold with an integral image.
      var W = c.width, H = c.height, I = new Float64Array((W + 1) * (H + 1)), x, yy;
      for (yy = 1; yy <= H; yy++) {
        var rs = 0;
        for (x = 1; x <= W; x++) { rs += Y[(yy - 1) * W + x - 1]; I[yy * (W + 1) + x] = I[(yy - 1) * (W + 1) + x] + rs; }
      }
      var s2 = Math.max(8, Math.round(Math.min(W, H * 4) / 10)) >> 1;
      var B = new Uint8ClampedArray(n);
      for (yy = 0; yy < H; yy++) {
        var y0 = Math.max(0, yy - s2), y1 = Math.min(H - 1, yy + s2);
        for (x = 0; x < W; x++) {
          var x0 = Math.max(0, x - s2), x1 = Math.min(W - 1, x + s2);
          var cnt = (x1 - x0 + 1) * (y1 - y0 + 1);
          var sum = I[(y1 + 1) * (W + 1) + x1 + 1] - I[y0 * (W + 1) + x1 + 1] - I[(y1 + 1) * (W + 1) + x0] + I[y0 * (W + 1) + x0];
          B[yy * W + x] = Y[yy * W + x] * cnt < sum * 0.85 ? 0 : 255;
        }
      }
      Y = B;
    }
    for (i = 0; i < n; i++) {
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Y[i];
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // Find the real card/slab edges inside (a little beyond) the frame. Returns a rect or null.
  function detect(r) {
    var v = $('cam'), vw = v.videoWidth, vh = v.videoHeight;
    var px = r.w * 0.08, py = r.h * 0.05;
    var R = { x: Math.max(0, r.x - px), y: Math.max(0, r.y - py) };
    R.w = Math.min(vw - R.x, r.w + 2 * px); R.h = Math.min(vh - R.y, r.h + 2 * py);
    var W = 120, H = Math.round(W * R.h / R.w);
    var c = detect.c || (detect.c = document.createElement('canvas'));
    c.width = W; c.height = H;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(v, R.x, R.y, R.w, R.h, 0, 0, W, H);
    var d = g.getImageData(0, 0, W, H).data, Y = new Float32Array(W * H), i, x, y;
    for (i = 0; i < W * H; i++) Y[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
    var col = new Float32Array(W), row = new Float32Array(H);
    for (y = 1; y < H - 1; y++) for (x = 1; x < W - 1; x++) {
      col[x] += Math.abs(Y[y * W + x + 1] - Y[y * W + x - 1]);
      row[y] += Math.abs(Y[(y + 1) * W + x] - Y[(y - 1) * W + x]);
    }
    function peak(a, from, to) {
      var best = -1, bv = 0;
      for (var j = from; j < to; j++) if (a[j] > bv) { bv = a[j]; best = j; }
      var srt = Array.prototype.slice.call(a).sort(function (p, q) { return p - q; }), med = srt[srt.length >> 1] || 1;
      return bv > med * 1.9 ? best : -1;
    }
    var L = peak(col, 1, Math.round(W * 0.34)), Rt = peak(col, Math.round(W * 0.66), W - 1);
    var T = peak(row, 1, Math.round(H * 0.3)), Bm = peak(row, Math.round(H * 0.7), H - 1);
    if (L < 0 || Rt < 0 || T < 0 || Bm < 0) return null;
    var o = { x: R.x + L * R.w / W, y: R.y + T * R.h / H, w: (Rt - L) * R.w / W, h: (Bm - T) * R.h / H };
    o.aspect = o.w / o.h;
    if (o.aspect < 0.5 || o.aspect > 0.82 || o.w * o.h < r.w * r.h * 0.4) return null;
    return o;
  }

  // Tiny greyscale picture of the frame, to notice when a new card arrives.
  function thumb(r) {
    var c = thumb.c || (thumb.c = document.createElement('canvas'));
    c.width = 18; c.height = 26;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage($('cam'), r.x, r.y, r.w, r.h, 0, 0, 18, 26);
    var d = g.getImageData(0, 0, 18, 26).data, out = new Uint8Array(18 * 26);
    for (var i = 0; i < out.length; i++) out[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    return out;
  }
  function diff(a, b) {
    if (!a || !b) return 999;
    var s = 0;
    for (var i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
    return s / a.length;
  }
  function flatness(t) {
    var m = 0, v = 0, i;
    for (i = 0; i < t.length; i++) m += t[i];
    m /= t.length;
    for (i = 0; i < t.length; i++) v += (t[i] - m) * (t[i] - m);
    return Math.sqrt(v / t.length);
  }

  // ---------- one look at the card ----------
  // Raw card or graded slab? Slabs are taller and narrower, and their label says PSA/CGC/TAG/GEM MT...
  function pickPhase(o) {
    if (S.slabHint) return 'slab';
    var tries = S.ev.card.n + S.ev.slab.n;
    if (tries >= 3 && tries % 3 === 2) return S.ev.card.n >= S.ev.slab.n ? 'slab' : 'card';   // not landing? try the other kind
    if (o && o.aspect < 0.655) return 'slab';
    if (o && o.aspect > 0.685) return 'card';
    S.alt = S.alt === 'card' ? 'slab' : 'card';
    return S.alt;
  }
  var SLAB_WORDS = /\b(PSA\b|CGC\b|TAG\b(?![\s-]*TEA)|BGS\b|BECKETT\b|SGC\b|GEM\s*(MT|MINT)\b|NM-MT|CERT\b)/i;
  // v4.3: is what's in front of the camera proven to be a graded slab?
  function graded() { return !!(S.slabProof || S.slabInfo.grader); }

  function newObject() {
    S.ev.card.reset(); S.ev.slab.reset();
    S.slabHint = false; S.slabProof = false; S.jaRarity = 0; S.graderReads = 0; S.kanaReads = 0; S.lastLabel = null; S.slabInfo = {}; S.prevId = null; S.agreeBy = { card: { id: null, n: 0 }, slab: { id: null, n: 0 } };
    S.artAgree = { id: null, n: 0 }; S.slabTries = 0; S.lastArt = null;
    S.certOk = false; S.certDone = null; S.certVotes = {}; S.certFrom = null; S.labelVotes = {};
    S.lang = null; S.langReads = 0; S.langPending = false;
    S.gen = (S.gen || 0) + 1;
  }

  function scanOnce(manual) {
    if (S.busy) return Promise.resolve();
    S.busy = true;
    var t0 = Date.now(), r, th, gen;
    return (S.stream ? Promise.resolve(true) : startCamera()).then(function (ok) {
      S.camFailed = !ok;
      if (!ok) throw new Error('Camera is off. Tap the camera to turn it on.');
      return Promise.all([FH.cardIndex, artP.catch(function () { return null; })]);
    }).then(function () {
      if (S.ignoreUntil && Date.now() < S.ignoreUntil) return 'settling';
      var w = S.workers;                       // text readers: used once they're warm, never waited on
      if (!w) workers().catch(function () {});
      r = cardRect();
      if (!r || !$('cam').videoWidth) throw new Error('Camera is starting');
      th = thumb(r);
      // keep reading a slab label for its grade, and (v3.7) for its cert number until two frames agree
      var stillSlabReading = S.phase === 'slab' && ((!graded() && S.slabTries < 14) || (!S.certOk && S.slabTries < 20));
      // v3.8: a card shown from a same-art English/Japanese pair keeps reading its printing (~8 reads) to confirm the language
      var stillLangReading = S.langPending && !S.lang && (S.langReads || 0) < 8;
      var stillSetReading = S.shownGroup && (S.langReads || 0) < 8;          // same art in several sets: the number settles it
      if (!manual && S.shownId && diff(th, S.lockThumb) < 9 && !stillSlabReading && !stillLangReading && !stillSetReading) { FH.lastCardAt = Date.now(); return 'same'; }      // same card still there
      // Many misses on an unmoving picture = nothing readable there: the loop slows down to save battery.
      S.misses = S.lockedGen !== S.gen && S.prevThumb && diff(th, S.prevThumb) < 4 ? (S.misses || 0) + 1 : 0;
      if (!manual && flatness(th) < 7) { S.rejected = null; newObject(); S.prevThumb = th; if (!S.shownId) status(READY); return 'empty'; }
      if (diff(th, S.prevThumb) > 16) newObject();                                   // quick swap to another card
      else if (S.shownId && S.lockThumb && !S.movedOn && diff(th, S.lockThumb) >= 9) { newObject(); S.movedOn = true; } // locked card moved away (v3.7: only if it really changed, so a slab keeps its label reads)
      S.prevThumb = th;
      gen = S.gen;
      if (S.lockedGen !== S.gen) status(SCANNING, 'reading');
      var inv = S.invert;
      var o = detect(r);
      S.obj = o;
      var box = o || r, ph = pickPhase(o);
      S.phase = ph;
      // Slab barcode: looked for in the background on slab-looking frames (and now and then on others).
      S.looks = (S.looks || 0) + 1;
      if (!(S.certOk && graded()) && (ph === 'slab' || S.slabHint || S.looks % 3 === 0)) barcodeLook(r, o && o.aspect < 0.7 ? o : null, false);
      if (ph === 'slab' && S.shownId) S.slabTries++;
      // 1) artwork (~50 ms). A clear match locks right away; no text reading needed.
      //    It searches the whole frame, so the card can be smaller, off-centre or tilted.
      var art = null;
      try { art = artLook(r, ph === 'slab' && o ? slabCardBox(o) : o); } catch (e) { art = null; }
      S.lastArt = art;
      S.present = !!(art && art.seen);
      if (art && art.conf !== 'weak' && art.seen) {
        var aid = CardCore.cardId(art.card);
        if (S.artAgree.id === aid) S.artAgree.n++; else S.artAgree = { id: aid, n: 1 };
        // v4.0: a "likely" match (close, clear of rivals, but short of "sure") also locks once 3 reads agree with no
        // other card read in between (unclear frames don't count either way; a new card resets it).
        // Measured on the real-phone stress test (552 frames): likely matches were right 39 times, wrong once,
        // never on an empty frame; needing 3 agreeing reads keeps a one-off wrong match off the screen.
        if ((art.conf === 'sure' && (art.instant || S.artAgree.n >= 2)) || (art.conf === 'likely' && S.artAgree.n >= 3)) {
          var pick = pickFromGroup(art);
          if (pick && CardCore.cardId(pick.card) === S.rejected) pick = null;
        }
        if (pick) {
          var sameShown = CardCore.cardId(pick.card) === S.shownId;
          // Language twin already on screen and the card hasn't said otherwise: keep it, don't flicker.
          var twinShown = !sameShown && pick.langUnsure && S.shownId && art.group.some(function (c) { return CardCore.cardId(c) === S.shownId; });
          if (sameShown || twinShown) { S.lockThumb = th; S.movedOn = false; S.lockedGen = S.gen; }
          if ((!sameShown && !twinShown) || ph === 'slab') {
            if (!sameShown && !twinShown) {
              S.lockThumb = th; S.movedOn = false;
              render(pick.card, { ranked: art.ranked, slab: ph === 'slab' ? S.slabInfo : null }, 'sure', { group: pick.settled || pick.langUnsure ? null : (pick.group || art.group) });
              S.langPending = !!pick.langUnsure;
            }
            status('Got it', 'locked');
            // A slab still needs its label (grade + cert), and a reprint still needs its number: keep reading text below.
            // A language twin keeps reading for ~8 frames so the card's own printing can correct the language.
            var langDone = !pick.langUnsure || S.lang || (S.langReads || 0) >= 8;
            if (ph !== 'slab' && pick.settled && langDone) { S.last = { nameText: '', numText: '', ms: Date.now() - t0, phase: ph, found: !!o }; S.frames++; diag(); return 'art'; }
          } else { status('Got it', 'locked'); if (pick.settled && (!pick.langUnsure || S.lang || (S.langReads || 0) >= 8)) return 'art'; }
        }
      }
      if (!w) { diag(); return 'warming'; }
      // 2) text reading: backup when the artwork isn't clear, tie-breaker for reprints, grade/cert for slabs.
      var a, bl, br, cc = null;
      if (ph === 'slab') {
        a = grab(box, 0.02, 0.01, 0.98, 0.27, 1800, false, false, true);    // v3.9: bigger + white-balanced label
        bl = grab(box, 0.05, 0.9, 0.56, 0.975, 1500, inv, false);
        br = grab(box, 0.44, 0.9, 0.95, 0.975, 1500, inv, false);
        if (!S.certOk && w.cert) cc = grab(box, 0.02, 0.01, 0.98, 0.27, 2200, false, false, true);   // label, bigger, for the cert digits
      } else {
        a = grab(box, 0.03, 0.012, 0.86, 0.15, 1000, inv && S.frames % 4 === 1, false);
        bl = grab(box, 0.0, 0.915, 0.58, 0.995, 1500, inv, false);
        br = grab(box, 0.42, 0.915, 1.0, 0.995, 1500, inv, false);
      }
      S.crops = [a, bl, br];
      return Promise.all([read(w.name, a), read(w.numL, bl), read(w.numR, br), cc ? read(w.cert, cc) : '']).then(function (txt) {
        if (gen !== S.gen) return null;          // the card changed while this frame was being read
        var numText = txt[1] + '\n' + txt[2];
        S.last = { nameText: txt[0], numText: numText, certText: txt[3], ms: Date.now() - t0, invert: inv, phase: ph, found: !!o };
        S.frames++;
        if (ph === 'card' && SLAB_WORDS.test(txt[0])) S.slabHint = true;
        var one = ph === 'slab' ? CardCore.matchSlab(txt[0], numText) : CardCore.matchCard({ nameText: txt[0], numText: numText });
        // No real slab label seen (no grader, grade or cert)? Then judge it as a raw card: slab set-name scoring
        // must never push a raw card over the line (stress test: blurry Minccino locked as a trainer-kit card).
        if (ph === 'slab' && !(one.slab && (one.slab.grader || one.slab.grade || one.slab.cert)) && !S.slabHint) {
          one = CardCore.matchCard({ nameText: txt[0], numText: numText });
        }
        if (ph === 'slab') {
          if (one.slab && (one.slab.grader || one.slab.grade || one.slab.cert)) S.slabHint = true;
          ['grade', 'gradeLabel', 'labelName', 'year'].concat(S.certOk ? [] : ['cert']).forEach(function (k) { if (one.slab && one.slab[k]) S.slabInfo[k] = one.slab[k]; });
          if (one.slab && one.slab.lang === 'ja' && S.slabHint) S.lang = 'ja';     // v3.9: PSA writes "JP" on Japanese cards
          // v4.3: a grader's name has to be read on two frames before it counts as proof.
          if (one.slab && one.slab.grader && ++S.graderReads >= 2) S.slabInfo.grader = one.slab.grader;
          // Cert from the printed label: the digits-only read first, the full label read as a second vote.
          certVote([txt[3], one.slab && one.slab.cert]);
          labelVote(one, th);
        }
        var res = S.ev[ph].add(one);
        if (ph === 'slab') res.slab = S.slabInfo;
        langClue(txt[0], numText + (ph === 'slab' ? '\n' + txt[0] : ''));
        if (ph === 'slab' && !S.lang && /JAPANESE|JPN/i.test(txt[0])) S.lang = 'ja';
        S.langReads = (S.langReads || 0) + 1;
        if (S.langPending && !S.lang && ph === 'card') jaLook(a, gen);
        langFix();

        if (!one.best || one.confidence === 'weak') S.invert = !S.invert;   // light text on dark art: flip next time
        // Text agrees with what the artwork found? That's two independent readers saying the same card.
        var la = S.lastArt;
        if (la && res.best && res.confidence !== 'weak' && la.d <= ArtHash.LOCK.likely &&
            la.ranked.slice(0, 5).some(function (x) { return x.card === res.best; })) res.confidence = 'sure';
        decide(res, manual, th, ph);
        // The grade can arrive after the card is already on screen: repaint it with the grade.
        if (ph === 'slab' && graded() && !S.shownSlab && S.lockedGen === gen) {
          var shown = S.shownId && byId(S.shownId);
          if (shown) render(shown, { slab: S.slabInfo, ranked: S.lastArt && S.lastArt.ranked }, 'sure');
        }
        diag();
        return res;
      });
    }).catch(function (e) {
      if (!S.stream) S.camFailed = true;
      status(e.message || 'Something went wrong. Try again.');
    }).then(function (x) {
      S.busy = false;
      return x;
    });
  }

  function decide(res, manual, th, ph) {
    var c = res.best, id = c ? CardCore.cardId(c) : null;
    // v3.8: the card said its language and the text matched the other-language twin -> use the right twin.
    var sw = c && langSwap(c);
    if (sw) { c = res.best = sw; id = CardCore.cardId(c); }
    // Text picked the other-language twin of what's on screen, with no language clue: keep what's shown.
    if (c && S.shownId && id !== S.shownId && !S.lang && S.lastArt && S.lastArt.group.indexOf(c) >= 0 &&
        S.lastArt.group.some(function (g) { return CardCore.cardId(g) === S.shownId && g.set.lang !== c.set.lang; })) return;
    if (id && id === S.rejected) return;
    // Count how many reads (of this kind: raw or slab) agreed on the same best card.
    var A = (S.agreeBy || (S.agreeBy = { card: { id: null, n: 0 }, slab: { id: null, n: 0 } }))[ph || 'card'];
    if (c && res.confidence !== 'weak') { if (A.id === id) A.n++; else { A.id = id; A.n = 1; } }
    // v4.5: a "likely" read repeats itself on a still background, so it also needs a card in view.
    if (c && (res.confidence === 'sure' || (res.confidence === 'likely' && A.id === id && A.n >= 3 && (S.present || graded())))) {
      S.lockThumb = th;
      S.movedOn = false;
      status('Got it', 'locked');
      if (id !== S.shownId || S.shownGroup || (res.slab && graded() && !S.shownSlab)) render(c, res, 'sure');
      return;
    }
    // Not certain: never guess on screen. Keep the last card up, keep scanning, same calm message.
    if (S.lockedGen !== S.gen) status(SCANNING, 'reading');
  }
  // v3.9 LABEL-FIRST: a real slab label that names a card the index can't place (or one that contradicts what the
  // artwork showed) is shown as the label itself once two frames read the same thing. Never a substitute card.
  function labelVote(one, th) {
    var L = one.labelOnly;
    if (!L || !S.slabHint || !graded()) return;
    var v = S.labelVotes || (S.labelVotes = {});
    v[L.key] = (v[L.key] || 0) + 1;
    if (v[L.key] < 2) return;
    var cur = S.shownId && byId(S.shownId);
    if (cur && /^label:/.test(S.shownId)) cur = null;
    // v3.9: a locked card only gives way to POSITIVE contradiction: a JP mark on an English card, or a different
    // printed number read 3+ times. A label without "JP" proves nothing (many Japanese slabs don't say it).
    var numClash = cur && !CardCore.sameNumber(cur.localId, L.number), langClash = cur && L.lang === 'ja' && cur.set.lang !== 'ja';
    var agrees = cur && !langClash && (!numClash || v[L.key] < 3);
    if (agrees || S.shownLabel === L.key) return;
    S.lockThumb = th; S.movedOn = false;
    renderLabel(L);
    status('Got it', 'locked');
  }
  function renderLabel(L) {
    var slab = S.slabInfo;
    S.lastLabel = L; S.shownId = 'label:' + L.key; S.shownLabel = L.key; S.lockedGen = S.gen; S.shownSlab = true; S.shownGroup = false; FH.lastCardAt = Date.now();
    var name = L.name.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, function (m, a, c) { return a + c.toUpperCase(); });
    var pseudo = { name: name, localId: L.number, variety: L.variety, set: { lang: L.lang || 'en', name: L.set || '', abbr: L.set || '', date: L.year ? L.year + '-01-01' : '' } };
    var html = '<div class="ci-top"><div class="who"><div class="eyebrow">' + (L.lang === 'ja' ? 'Japanese card' : 'Graded card') +
      '</div><h2>' + esc(name) + '</h2>' +
      (L.variety ? '<div class="en-name">' + esc(L.variety.toLowerCase()) + '</div>' : '') +
      '<div class="badges">' + (slab.cert ? '<span class="badge">Cert ' + esc(slab.cert) + '</span>' : '') +
      '<span class="badge maybe">Read from the label</span></div></div></div>' +
      factsHtml(pseudo, slab) + infoHtml(pseudo, { label: true }) + popHtml(slab);
    var box = $('cardInfo');
    box.innerHTML = html; box.scrollTop = 0;
  }
  // v4.1: the same fixed sections on every card, all in English: Set, Card #, Released, Artist, Rarity.
  // Set / number / date are local (instant); Artist and Rarity fill in when the card's details load.
  function infoHtml(c, opts) {
    opts = opts || {};
    var F = window.FunFacts, set = c.set || {};
    var sName = F ? F.setName(set) : set.name, rel = F ? F.released(set) : '', yr = String(set.date || '').slice(0, 4);
    var num = parseInt(c.localId, 10), of = set.off && num ? ' of ' + set.off : '';
    var later = opts.label ? 'Not on the label' : 'Loading';
    var cell = function (k, v, id, cls) {
      return '<div' + (cls ? ' class="' + cls + '"' : '') + '><span>' + k + '</span><b' + (id ? ' id="' + id + '"' : '') + '>' + v + '</b></div>';
    };
    return '<div class="facts big info" id="ciInfo">' +
      cell('Set', esc(sName || 'Unknown set'), null, 'wide') +
      cell('Card #', esc((c.localId || '?') + of)) +
      cell(rel ? 'Released' : 'Year', esc(rel || yr || 'Unknown')) +
      cell('Artist', later, 'ciArtist', 'wide') +
      cell('Rarity', later, 'ciRarity', 'wide') +
      '</div>';
  }
  function fillInfo(d) {
    var F = window.FunFacts, a = $('ciArtist'), r = $('ciRarity');
    if (a) a.textContent = d && d.illustrator && (!F || F.english(d.illustrator)) ? d.illustrator : 'Not listed';
    if (r) {
      var rn = d && F ? F.rarityName(d.rarity) : (d && d.rarity) || '';
      r.textContent = rn || 'Not listed';
    }
  }
  function infoOffline() {
    ['ciArtist', 'ciRarity'].forEach(function (k) { var el = $(k); if (el && el.textContent === 'Loading') el.textContent = 'Needs Wi-Fi'; });
  }
  // v4.3 POP count: only for slabs, and only when PSA returns one (needs the free PSA token in Settings).
  // No grade (the slab already shows it) and no link.
  function popHtml(slab) {
    if (!slab || !slab.pop) return '';
    return '<div class="pop"><div class="eyebrow">Pop</div><div class="facts">' +
      '<div><span>Same grade</span><b>' + esc(slab.pop.at) + '</b></div>' +
      (slab.pop.higher != null ? '<div><span>Graded higher</span><b>' + esc(slab.pop.higher) + '</b></div>' : '') +
      '</div></div>';
  }
  // v4.4: selling points, strongest first. Local ones show instantly; when the card's details load,
  // paintPoints() re-ranks the list with them and fades in the new lines.
  function factsHtml(c, slab) {
    if (!window.FunFacts || !FunFacts.loaded()) return '<div class="quick-facts" id="ciFacts"></div>';
    if (!FunFacts.hasIndex() && CardCore.index()) FunFacts.loadIndex(CardCore.index().cards);
    return '<div class="quick-facts" id="ciFacts"><div class="eyebrow">Selling points</div><ol>' +
      FunFacts.pick(c, { slab: slab }).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ol></div>';
  }
  function paintPoints(c, slab, d, works) {
    var box = $('ciFacts'), ol = box && box.querySelector('ol');
    if (!ol || !window.FunFacts) return;
    var had = Array.prototype.map.call(ol.children, function (li) { return li.textContent; });
    ol.innerHTML = FunFacts.pick(c, { slab: slab, details: d, artistCards: works }).map(function (l) {
      return '<li' + (had.indexOf(l) < 0 ? ' class="new"' : '') + '>' + esc(l) + '</li>';
    }).join('');
  }
  // v3.8: Japanese name reader. Only runs while a card with the same picture in English and Japanese is
  // waiting on its language; it looks for Japanese letters (kana/kanji) in the name strip.
  function jaWorker() {
    if (S.jwp) return S.jwp;
    S.jwp = loadScript(TESS_URL).then(function () {
      return window.Tesseract.createWorker('jpn', 1).then(function (w) {
        return w.setParameters({ tessedit_pageseg_mode: '7' }).then(function () { return w; });
      });
    });
    S.jwp.catch(function () { S.jwp = null; });
    return S.jwp;
  }
  S.jaWorker = jaWorker;
  function jaLook(crop, gen) {
    if (S.jaBusy || !crop) return;
    var c = document.createElement('canvas');            // own copy: the shared crop canvas is reused next frame
    c.width = crop.width; c.height = crop.height;
    c.getContext('2d').drawImage(crop, 0, 0);
    S.jaBusy = true;
    jaWorker().then(function (w) { return read(w, c); }).then(function (t) {
      var kana = (String(t || '').match(/[\u3040-\u30ff\u4e00-\u9fff]/g) || []).length;
      S.jaKana = kana;
      if (gen === S.gen && !S.lang && kana >= 3 && (++S.kanaReads >= 2 || kana >= 8)) { S.lang = 'ja'; langFix(); }
    }).catch(function () {}).then(function () { S.jaBusy = false; });
  }
  // v3.8: a language clue arrived after the card was shown -> switch to the right printing by itself.
  function langFix() {
    if (!S.lang || !S.shownId) return;
    var cur = byId(S.shownId);
    if (!cur || cur.set.lang === S.lang) return;
    var tw = twinIn(cur, S.lang, (S.lastArt && S.lastArt.group) || S.twinPool || []);
    if (!tw) return;
    render(tw, { slab: S.shownSlab || S.phase === 'slab' ? S.slabInfo : null }, 'sure');
    status('Got it', 'locked');
  }

  // ---------- showing a card ----------
  function money(v, unit) {
    if (v == null || isNaN(v)) return '-';
    var n = Number(v);
    return (unit === 'EUR' ? '€' : '$') + (n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : n.toFixed(2));
  }

  function render(c, res, confidence, opts) {
    var id = CardCore.cardId(c);
    S.shownId = id;
    S.lockedGen = S.gen;
    S.rejected = null;
    FH.lastCardAt = Date.now();
    var group = opts && opts.group;
    S.shownGroup = !!(group && group.length > 1);
    var slab = res && res.slab && graded() ? res.slab : null;
    S.shownSlab = !!slab;
    if (slab && slab.cert && S.certOk && confidence === 'sure') rememberCert(slab.cert, id);
    var img = CardCore.indexImage(c, 'low');
    var badges = '';
    if (slab && slab.cert) badges += '<span class="badge">Cert ' + esc(slab.cert) + '</span>';
    if (S.shownGroup) badges += '<span class="badge maybe">Same art in ' + group.length + ' sets: check the set symbol</span>';
    // v3.8: same picture printed in the other language -> one-tap switch, and the English name for Japanese cards.
    var la = S.lastArt, pool = la && la.group && la.group.indexOf(c) >= 0 ? la.group : (S.twinPool && S.twinPool.indexOf(c) >= 0 ? S.twinPool : null);
    S.twinPool = pool;
    var otherLang = c.set.lang === 'ja' ? 'en' : 'ja', twin = pool && twinIn(c, otherLang, pool);
    // v4.1: the headline is always English. Japanese cards: the English twin's name, else the local Pokedex
    // ("Charizard ex"), else the slab label, else the name spelled out in English letters. Never Japanese text.
    var isJa = c.set.lang === 'ja';
    var title = isJa ? ((window.FunFacts && FunFacts.englishCardName(c, twin && twin.name)) ||
      (slab && slab.labelName ? slab.labelName.charAt(0) + slab.labelName.slice(1).toLowerCase() : null) ||
      cap1(CardCore.romaji(c.name).toLowerCase()) || 'Japanese card') : c.name;
    if (twin) badges += '<button class="badge lang-flip" data-id="' + esc(CardCore.cardId(twin)) + '">' +
      (isJa ? 'Switch to the English printing' : 'Switch to the Japanese printing') + '</button>';
    S.shownLabel = null;
    var html = '<div class="ci-top">' + (img ? '<img src="' + esc(img) + '" alt="">' : '') +
      '<div class="who"><div class="eyebrow">' + (isJa ? 'Japanese card' : 'English card') + '</div><h2>' + esc(title) + '</h2>' +
      (badges ? '<div class="badges">' + badges + '</div>' : '') + '</div></div>' +
      factsHtml(c, slab) + popHtml(slab) + infoHtml(c) +
      '<div class="price-mini" id="ciPrice">Ballpark price loading</div>' +
      // v3.9: eBay sold / graded price / pop search links taken off the card view for Scott (linksHtml kept below).
      altsHtml(group && group.length > 1 ? { ranked: group.map(function (g) { return { card: g }; }).concat((res && res.ranked) || []) } : res, id);
    var box = $('cardInfo');
    box.innerHTML = html;
    box.scrollTop = 0;
    bindAlts(box);
    var still = function () { return S.shownId === id; };
    CardCore.getCard(id).then(function (d) {
      if (!still()) return;
      fillInfo(d);
      fillPrice(d);
      paintPoints(c, slab, d);
      // v4.5: once the artist's other cards are in, the artist line gets more specific.
      if (d && d.illustrator) artistCards(d.illustrator).then(function (works) { if (still()) paintPoints(c, slab, d, works); }).catch(function () {});
    }).catch(function () {
      if (!still()) return;
      infoOffline();
      $('ciPrice').textContent = 'More details need Wi-Fi';
    });
  }

  // ---- the card story: facts, artist, fun facts (the main event of this panel) ----
  var memo = { artist: {}, species: {} }, idMap = null;
  function artistCards(name) {
    var k = String(name).toLowerCase();
    if (memo.artist[k]) return memo.artist[k];
    var p = fetch('https://api.tcgdex.net/v2/en/illustrators/' + encodeURIComponent(name)).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) {
        var ix = CardCore.index();
        if (!idMap) { idMap = {}; ix.cards.forEach(function (c) { idMap[c.set.id + '-' + c.localId] = c; }); }
        return (j.cards || []).map(function (x) { return idMap[x.id]; }).filter(Boolean);   // English printed cards only
      });
    memo.artist[k] = p; p.catch(function () { delete memo.artist[k]; });
    return p;
  }
  function species(dex) {
    if (memo.species[dex]) return memo.species[dex];
    var p = fetch('https://pokeapi.co/api/v2/pokemon-species/' + dex).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (s) { return { genera: s.genera, generation: s.generation, is_legendary: s.is_legendary, is_mythical: s.is_mythical, is_baby: s.is_baby, evolves_from_species: s.evolves_from_species }; });
    memo.species[dex] = p; p.catch(function () { delete memo.species[dex]; });
    return p;
  }
  function paintStory(d, c, slab, extra, loading) {
    var el = $('ciStory');
    if (!el) return;
    var sp = SellingPoints.build(d, c, slab, null, extra), h = '';
    h += '<div class="eyebrow">Card facts</div><div class="facts big">' +
      sp.facts.map(function (f) { return '<div><span>' + esc(f[0]) + '</span><b>' + esc(f[1]) + '</b></div>'; }).join('') + '</div>';
    if (sp.artist) {
      h += '<div class="artist"><div class="eyebrow">The artist</div><h3>' + esc(sp.artist.name) + '</h3>' +
        (sp.artist.note ? '<p class="note">' + esc(cap1(sp.artist.note)) + '</p>' : '') +
        sp.artist.lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>';
    }
    h += '<div class="talk"><div class="eyebrow">Fun facts to say</div><ul>' +
      sp.fun.map(function (l) { return '<li' + (l.big ? ' class="big"' : '') + '>' + esc(l.text) + '</li>'; }).join('') +
      (loading ? '<li class="wait">Pulling up more facts</li>' : '') + '</ul></div>';
    if (sp.stats.length) h += '<div class="facts small">' + sp.stats.map(function (f) { return '<div><span>' + esc(f[0]) + '</span><b>' + esc(f[1]) + '</b></div>'; }).join('') + '</div>';
    el.innerHTML = h;
  }
  function cap1(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function linksHtml(c, slab) {
    var L = CardCore.lookupLinks({ name: c.name, localId: c.localId, set: { name: c.set.name } }, slab);
    var h = '<div class="links">';
    if (L.cert) h += '<a class="key" href="' + esc(L.cert) + '" target="_blank" rel="noopener">Cert &amp; pop</a>';
    h += '<a class="' + (L.cert ? '' : 'key') + '" href="' + esc(L.ebaySold) + '" target="_blank" rel="noopener">eBay sold</a>' +
      '<a href="' + esc(L.priceCharting) + '" target="_blank" rel="noopener">Graded prices</a>';
    if (!L.cert) h += '<a href="' + esc(L.psaPop) + '" target="_blank" rel="noopener">PSA pop</a>';
    return h + '</div>';
  }

  function altsHtml(res, id) {
    var seen = {}, list = [];
    ((res && res.ranked) || []).forEach(function (x) {
      var k = CardCore.cardId(x.card);
      if (k === id || seen[k] || list.length >= 8) return;
      seen[k] = true; list.push(x.card);
    });
    if (!list.length) return '';
    // v4.0: folded away until someone needs it (less clutter under the talking points)
    return '<details class="alts"><summary>Wrong card? Pick the right one</summary><div class="alt-row">' + tiles(list) + '</div></details>';
  }
  function tiles(list) {
    return list.map(function (c) {
      var img = CardCore.indexImage(c, 'low');
      return '<button data-id="' + esc(CardCore.cardId(c)) + '">' + (img ? '<img loading="lazy" src="' + esc(img) + '" alt="">' : '') +
        '<span>' + esc(window.FunFacts ? FunFacts.setName(c.set) : c.set.name) + '<br>#' + esc(c.localId) + '</span></button>';
    }).join('');
  }
  function byId(id) {
    var ix = CardCore.index();
    if (!ix) return null;
    var dash = id.lastIndexOf('-');
    var setId = id.slice(0, dash), local = id.slice(dash + 1);
    for (var i = 0; i < ix.cards.length; i++) if (ix.cards[i].set.id === setId && ix.cards[i].localId === local) return ix.cards[i];
    return null;
  }
  function bindAlts(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.lang-flip'), function (b) {
      b.onclick = function () {
        var c = byId(b.getAttribute('data-id'));
        if (!c) return;
        S.lang = c.set.lang;                         // the person said which language: stick with it for this card
        var wrong = S.shownId;
        render(c, { slab: S.shownSlab ? S.slabInfo : null }, 'sure');
        S.rejected = wrong !== S.shownId ? wrong : null;
        S.lockThumb = S.lastThumbSafe(); S.movedOn = false;
        status('Got it', 'locked');
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll('.alt-row button, .choices button'), function (b) {
      b.onclick = function () {
        var c = byId(b.getAttribute('data-id'));
        if (!c) return;
        FH.closeSheet();
        var wrong = S.shownId;
        render(c, null, 'sure');
        S.rejected = wrong !== S.shownId ? wrong : null;
        S.lockThumb = S.lastThumbSafe(); S.movedOn = false;
        status('Got it', 'locked');
      };
    });
  }
  S.lastThumbSafe = function () { var r = cardRect(); return r && $('cam').videoWidth ? thumb(r) : null; };


  function fillPrice(d) {
    var p = CardCore.priceSummary(d), el = $('ciPrice'), main = p.tcg[0];
    // Price is only a ballpark for an auction, so it stays small.
    if (main) {
      el.textContent = 'Ballpark: ' + money(main.market) + ' raw (' + main.label + ', TCGplayer market)';
    } else if (p.cardmarket && p.cardmarket.trend != null) {
      el.textContent = 'Ballpark: ' + money(p.cardmarket.trend, 'EUR') + ' raw (Europe trend)';
    } else {
      el.textContent = 'No ballpark price listed';
    }
  }

  function diag() {
    var on = !!FH.settings.scanDiag, el = $('scanDiag');
    if (!on) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'scanDiag'; el.className = 'diag'; $('cardInfo').parentNode.insertBefore(el, $('cardInfo').nextSibling); }
    el.textContent = 'frame ' + S.frames + ' · ' + S.last.phase + (S.last.found ? ' (edges found)' : ' (frame)') + ' · read in ' + S.last.ms + 'ms' +
      (S.last.invert ? ' (inverted)' : '') + '\nTOP: ' + S.last.nameText.trim() + '\nBOTTOM: ' + S.last.numText.trim();
    (S.crops || []).forEach(function (c) {
      var im = document.createElement('img');
      im.src = c.toDataURL('image/png');
      im.style.cssText = 'display:block;max-width:100%;margin-top:4px;border:1px solid #333;background:#fff';
      el.appendChild(im);
    });
  }

  // ---------- typing ----------
  function typeIt() {
    FH.openSheet('Find a card',
      '<label class="field">Card name<input id="tName" autocomplete="off" autocapitalize="words" placeholder="Charizard"></label>' +
      '<label class="field">Number on the bottom (optional)<input id="tNum" autocomplete="off" placeholder="4/102"></label>' +
      '<button class="btn" id="tGo">Find it</button><div id="tOut"></div>',
      function (root) {
        var go = function () {
          var name = $('tName').value.trim(), num = $('tNum').value.trim();
          if (!name && !num) { $('tName').focus(); return; }
          FH.cardIndex.then(function () {
            var list = CardCore.typedSearch(name, num);
            // A lettered number (SWSH020, TG12, GG05) typed in full is one exact card: open it.
            var exact = /^[a-z]+\d+$/i.test(num) ? list.filter(function (c) { return String(c.localId).toUpperCase() === num.toUpperCase(); }) : [];
            if (exact.length === 1) list = exact;
            if (list.length === 1) { FH.closeSheet(); var wrong = S.shownId; render(list[0], null, 'sure'); S.rejected = wrong !== S.shownId ? wrong : null; S.lockThumb = S.lastThumbSafe(); S.movedOn = false; status('Got it', 'locked'); return; }
            if (!list.length) { $('tOut').innerHTML = '<p class="fine">Nothing found. Check the spelling.</p>'; return; }
            $('tOut').innerHTML = '<div class="choices">' + tiles(list.slice(0, 24)) + '</div>';
            bindAlts(root);
          });
        };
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
    }, !S.stream && S.camFailed ? 4000 : S.shownId && S.lockThumb ? 300 : S.misses > 25 ? 600 : 60);
  }

  FH.registerTool({
    id: 'scan',
    label: 'Scan',
    icon: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><rect x="8.5" y="7" width="7" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    init: function () {
      var q = new URLSearchParams(location.search);
      if (q.get('fake')) S.fake = q.get('fake');
      if (q.get('diag')) FH.settings.scanDiag = true;
      if (q.get('bsuite')) { var bs = document.createElement('script'); bs.src = 'test/barcode-suite.js'; document.body.appendChild(bs); }
      if (q.get('suite')) { var sc = document.createElement('script'); sc.src = 'test/suite.js'; document.body.appendChild(sc); }
      $('scanNow').onclick = deepScan;
      // Tap anywhere on the camera picture to make it look hard right now.
      $('camBox').addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        deepScan();
      });
      $('typeIt').onclick = typeIt;
      $('camMsg').onclick = function () { startCamera(); };
      $('torch').onclick = toggleTorch;
      Array.prototype.forEach.call($('lenses').querySelectorAll('button'), function (b) {
        b.onclick = function () { setLens(b.getAttribute('data-lens')); };
      });
      status('Hold a card or slab inside the frame');
      workers().catch(function () {});      // warm the readers up at launch, not on first scan
      setTimeout(function () { barcodeReady().catch(function () {}); }, 1500);   // warm the barcode reader too
    },
    onShow: function () {
      S.active = true;
      startCamera().then(function (ok) {
        if (!ok) return;
        if (!S.workers) status('Warming up the reader', 'reading');
        workers().then(function () { if (!S.shownId) status('Hold a card or slab inside the frame'); })
          .catch(function (e) { status(e.message); });
      });
      loop();
    },
    onHide: function () { S.active = false; clearTimeout(S.timer); },
    settingsHtml: function () {
      return '<h3>Scanner</h3><label class="toggle"><input type="checkbox" id="setDiag"' + (FH.settings.scanDiag ? ' checked' : '') +
        '> Show what the reader sees (for fixing problems)</label>' +
        '<label class="field">PSA API token (optional: looks up PSA slabs by cert, with pop count)' +
        '<input id="setPsa" type="password" autocomplete="off" spellcheck="false" placeholder="From psacard.com/publicapi"></label>' +
        '<p class="fine">Slabs you have scanned before are remembered on this phone either way: ' + Object.keys(certMap()).length + ' so far.</p>';
    },
    settingsMount: function () {
      $('setDiag').onchange = function () { FH.settings.scanDiag = this.checked; FH.saveSettings(); diag(); };
      $('setPsa').value = localStorage.getItem(PSA_KEY) || '';
      $('setPsa').onchange = function () {
        var v = this.value.trim();
        if (v) localStorage.setItem(PSA_KEY, v); else localStorage.removeItem(PSA_KEY);
        FH.toast(v ? 'PSA token saved.' : 'PSA token removed.');
      };
    }
  });

  // exposed for tests
  FH.scanner = { scanOnce: scanOnce, render: render, state: S, deepScan: deepScan, barcodeLook: barcodeLook, parseCode: parseCode, barcodeReady: barcodeReady, bc: BC,
    setFake: function (url, slab) {
      if (S.fakeState) { S.fakeState.ok = false; S.fakeState.slab = slab || null; S.fakeState.img.src = url; }
      S.shownId = null; S.lockThumb = null; S.movedOn = false; S.agree = 0; S.prevThumb = null; newObject();
      S.ignoreUntil = Date.now() + 400;
    } };
})();
