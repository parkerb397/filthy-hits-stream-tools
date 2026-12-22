/* Filthy Hits Stream Tools - giveaway wheel core.
 * Rules (from the Commander, Dec 21 2026):
 *  - the wheel only tracks buyers from THIS stream; nothing carries over to the next stream
 *  - "Start new stream" wipes the wheel and this stream's winners
 *  - only eBay Live buyers who buy while live are entered (TikTok is not used)
 *  - never any duplicates on the wheel
 *  - when the wheel lands on someone they are shown and removed automatically
 *  - a winner cannot be added again in the same stream, even if they buy again
 *  - next stream everyone (past winners too) can win again if they buy during that stream
 * Works in the browser (window.GiveawayCore) and Node (module.exports).
 */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;

  function cleanName(name) {
    return String(name == null ? '' : name).trim().replace(/^@+/, '').replace(/\s+/g, ' ').slice(0, 40);
  }
  function keyOf(name) { return cleanName(name).toLowerCase(); }
  function newStream() { return { id: 's' + Date.now().toString(36), startedAt: Date.now(), feedBase: null }; }

  function Giveaway(state) {
    var s = state && typeof state === 'object' ? state : {};
    // Old format (lifetime ledger, before Dec 21 2026): start clean so nobody stays locked out.
    if (s.ledger) s = {};
    this.s = {
      entries: Array.isArray(s.entries) ? s.entries : [],   // on the wheel now: [{key,name,at,source}]
      winners: Array.isArray(s.winners) ? s.winners : [],   // won THIS stream, newest first: [{key,name,at}]
      stream: s.stream && s.stream.id ? s.stream : newStream()
    };
  }

  function has(list, key) { for (var i = 0; i < list.length; i++) if (list[i].key === key) return true; return false; }

  Giveaway.prototype.wonThisStream = function (name) { return has(this.s.winners, keyOf(name)); };

  // Add one buyer. Returns {ok, name, reason}.
  Giveaway.prototype.add = function (name, source) {
    var display = cleanName(name), key = keyOf(name);
    if (!key) return { ok: false, reason: 'empty', name: display };
    if (has(this.s.winners, key)) return { ok: false, reason: 'already-won', name: display };
    if (has(this.s.entries, key)) return { ok: false, reason: 'already-entered', name: display };
    var gone = this.s.stream.removed || (this.s.stream.removed = []);
    if (source === 'feed' && gone.indexOf(key) >= 0) return { ok: false, reason: 'removed', name: display };
    if (gone.indexOf(key) >= 0) gone.splice(gone.indexOf(key), 1);      // typed back in by hand
    this.s.entries.push({ key: key, name: display, at: Date.now(), source: source || 'manual' });
    return { ok: true, name: display };
  };

  // Accepts an array or text with names separated by new lines or commas.
  // res.won = people skipped because they already won this stream.
  Giveaway.prototype.addMany = function (input, source) {
    var list = Array.isArray(input) ? input : String(input || '').split(/[\n,]+/);
    var res = { added: [], skipped: [], won: [] };
    var self = this;
    list.forEach(function (n) {
      if (!cleanName(n)) return;
      var r = self.add(n, source);
      if (r.ok) res.added.push(r.name);
      else if (r.reason === 'already-won') res.won.push(r.name);
      else res.skipped.push(r.name);
    });
    return res;
  };

  // Buyer feed rows -> only the rows that belong to THIS stream.
  // With a time column: rows bought after the stream started (1 minute grace).
  // Without one: the rows already in the feed when the stream started are ignored (row baseline).
  Giveaway.prototype.feedNames = function (rows) {
    var st = this.s.stream, timed = rows.some(function (r) { return r.time; });
    if (timed) {
      var from = st.startedAt - 60000;
      return rows.filter(function (r) { return r.time && r.time >= from; }).map(function (r) { return r.name; });
    }
    if (st.feedBase == null || rows.length < st.feedBase) { st.feedBase = rows.length; return []; }
    return rows.slice(st.feedBase).map(function (r) { return r.name; });
  };

  // Fair random pick (crypto when available).
  Giveaway.prototype.randomIndex = function () {
    var n = this.s.entries.length;
    if (!n) return -1;
    var c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
    if (c) {
      var buf = new Uint32Array(1), limit = Math.floor(0x100000000 / n) * n, v;
      do { c.getRandomValues(buf); v = buf[0]; } while (v >= limit);
      return v % n;
    }
    return Math.floor(Math.random() * n);
  };

  // Wheel geometry: segment i is drawn from rot + i*seg (0 = pointer at the top).
  Giveaway.prototype.indexAt = function (rot) {
    var n = this.s.entries.length;
    if (!n) return -1;
    var seg = TAU / n;
    var a = ((-rot % TAU) + TAU) % TAU;
    return Math.min(n - 1, Math.floor(a / seg));
  };

  // Rotation that puts the centre of segment idx under the pointer (plus a small offset).
  Giveaway.prototype.rotationFor = function (idx, jitter) {
    var n = this.s.entries.length;
    var seg = TAU / n;
    return -(idx + 0.5) * seg + (jitter || 0);
  };

  Giveaway.prototype.removeWinner = function (idx) {
    var e = this.s.entries.splice(idx, 1)[0];
    if (!e) return null;
    var w = { key: e.key, name: e.name, at: Date.now() };
    this.s.winners.unshift(w);
    return w;
  };

  // Undo a win (spun by mistake): put them back on the wheel and off this stream's winners.
  Giveaway.prototype.putBack = function (key) {
    var wi = -1;
    for (var i = 0; i < this.s.winners.length; i++) if (this.s.winners[i].key === key) { wi = i; break; }
    if (wi < 0) return false;
    var w = this.s.winners.splice(wi, 1)[0];
    if (!has(this.s.entries, key)) this.s.entries.push({ key: key, name: w.name, at: Date.now(), source: 'put-back' });
    return true;
  };

  // Remove a mistaken entry (typo) so the right name can be added.
  Giveaway.prototype.removeEntry = function (key) {
    var before = this.s.entries.length;
    (this.s.stream.removed || (this.s.stream.removed = [])).push(key);
    this.s.entries = this.s.entries.filter(function (e) { return e.key !== key; });
    return this.s.entries.length < before;
  };

  // Empty the wheel but stay in the same stream (winners stay blocked).
  Giveaway.prototype.clearWheel = function () {
    var gone = this.s.stream.removed || (this.s.stream.removed = []);
    this.s.entries.forEach(function (e) { gone.push(e.key); });
    this.s.entries = [];
  };

  // New stream: wipe the wheel and this stream's winners. Everyone can win again.
  Giveaway.prototype.startNewStream = function () {
    this.s.entries = [];
    this.s.winners = [];
    this.s.stream = newStream();
  };

  // ---- buyer feed parsing (eBay only) ----
  function isEbay(platform) { return !platform || /ebay/i.test(String(platform)); }
  function toTime(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
    var t = Date.parse(String(v));
    return isNaN(t) ? 0 : t;
  }

  // Rows from a JSON feed: [{name, time}] ; rows marked as another platform (TikTok etc.) are dropped.
  function rowsFromFeed(json) {
    var arr = Array.isArray(json) ? json : (json && (json.buyers || json.orders || json.entries || json.data)) || [];
    if (!Array.isArray(arr)) return [];
    var out = [];
    arr.forEach(function (x) {
      if (typeof x === 'string') { if (cleanName(x)) out.push({ name: x, time: 0 }); return; }
      if (!x || typeof x !== 'object') return;
      var name = x.username || x.buyer || x.name || x.user || x.handle || '';
      if (!cleanName(name) || !isEbay(x.platform || x.source || x.channel)) return;
      out.push({ name: name, time: toTime(x.time || x.date || x.timestamp || x.purchasedAt || x.created) });
    });
    return out;
  }

  function splitCsvLine(line) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  // Rows from raw text: JSON, or a CSV/sheet export (e.g. a Google Sheet "Publish to web" CSV link).
  // CSV: name column headed buyer/username/name/...; optional platform and time columns.
  function rowsFromText(text) {
    var t = String(text || '').trim();
    if (!t) return [];
    if (t[0] === '[' || t[0] === '{') { try { return rowsFromFeed(JSON.parse(t)); } catch (e) { /* fall through */ } }
    var rows = t.split(/\r?\n/).map(splitCsvLine);
    var head = rows[0].map(function (c) { return c.toLowerCase(); });
    var col = -1, pcol = -1, tcol = -1;
    head.forEach(function (h, i) {
      if (col < 0 && /^(buyer|buyer name|username|user|name|handle|customer)$/.test(h)) col = i;
      if (pcol < 0 && /^(platform|source|channel|marketplace)$/.test(h)) pcol = i;
      if (tcol < 0 && /^(time|date|timestamp|purchased|purchased at|order date|sold at|created)$/.test(h)) tcol = i;
    });
    var start = col >= 0 ? 1 : 0;
    if (col < 0) col = 0;
    var out = [];
    rows.slice(start).forEach(function (r) {
      var name = r[col] || '';
      if (!cleanName(name)) return;
      if (pcol >= 0 && !isEbay(r[pcol])) return;
      out.push({ name: name, time: tcol >= 0 ? toTime(r[tcol]) : 0 });
    });
    return out;
  }

  function namesFromFeed(json) { return rowsFromFeed(json).map(function (r) { return r.name; }); }
  function namesFromText(text) { return rowsFromText(text).map(function (r) { return r.name; }); }

  var api = {
    Giveaway: Giveaway, cleanName: cleanName, keyOf: keyOf, TAU: TAU,
    namesFromFeed: namesFromFeed, namesFromText: namesFromText, rowsFromFeed: rowsFromFeed, rowsFromText: rowsFromText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiveawayCore = api;
})(this);
