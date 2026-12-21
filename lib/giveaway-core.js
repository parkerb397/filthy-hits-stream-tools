/* Filthy Hits Stream Tools - giveaway wheel core.
 * Rules (from the Commander):
 *  - a buyer is added to the wheel when they purchase
 *  - never any duplicates on the wheel
 *  - once someone has been a buyer/entrant, they can never be added again (lifetime ledger)
 *  - when the wheel lands on someone they are shown and removed automatically
 * Works in the browser (window.GiveawayCore) and Node (module.exports).
 */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;

  function cleanName(name) {
    return String(name == null ? '' : name).trim().replace(/^@+/, '').replace(/\s+/g, ' ').slice(0, 40);
  }
  function keyOf(name) { return cleanName(name).toLowerCase(); }

  function Giveaway(state) {
    var s = state && typeof state === 'object' ? state : {};
    this.s = {
      entries: Array.isArray(s.entries) ? s.entries : [],   // on the wheel now: [{key,name,at,source}]
      ledger: s.ledger && typeof s.ledger === 'object' ? s.ledger : {}, // everyone ever entered
      winners: Array.isArray(s.winners) ? s.winners : []    // newest first: [{key,name,at}]
    };
  }

  // Add one buyer. Returns {ok, name, reason}.
  Giveaway.prototype.add = function (name, source) {
    var display = cleanName(name), key = keyOf(name);
    if (!key) return { ok: false, reason: 'empty', name: display };
    var prior = this.s.ledger[key];
    if (prior) return { ok: false, reason: prior.status === 'won' ? 'already-won' : 'already-entered', name: prior.name };
    var at = Date.now();
    this.s.ledger[key] = { name: display, at: at, source: source || 'manual', status: 'entered' };
    this.s.entries.push({ key: key, name: display, at: at, source: source || 'manual' });
    return { ok: true, name: display };
  };

  // Accepts an array or text with names separated by new lines or commas.
  Giveaway.prototype.addMany = function (input, source) {
    var list = Array.isArray(input) ? input : String(input || '').split(/[\n,]+/);
    var res = { added: [], skipped: [] };
    var self = this;
    list.forEach(function (n) {
      if (!cleanName(n)) return;
      var r = self.add(n, source);
      (r.ok ? res.added : res.skipped).push(r.name);
    });
    return res;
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
    if (this.s.ledger[e.key]) this.s.ledger[e.key].status = 'won';
    var w = { key: e.key, name: e.name, at: Date.now() };
    this.s.winners.unshift(w);
    this.s.winners = this.s.winners.slice(0, 200);
    return w;
  };

  // Undo a win (spun by mistake): put them back on the wheel.
  Giveaway.prototype.putBack = function (key) {
    var wi = -1;
    for (var i = 0; i < this.s.winners.length; i++) if (this.s.winners[i].key === key) { wi = i; break; }
    if (wi < 0) return false;
    var w = this.s.winners.splice(wi, 1)[0];
    if (this.s.ledger[key]) this.s.ledger[key].status = 'entered';
    if (!this.s.entries.some(function (e) { return e.key === key; })) {
      this.s.entries.push({ key: key, name: w.name, at: Date.now(), source: 'put-back' });
    }
    return true;
  };

  // Remove a mistaken entry (typo). Forgets them completely so the right name can be added.
  Giveaway.prototype.removeEntry = function (key) {
    var before = this.s.entries.length;
    this.s.entries = this.s.entries.filter(function (e) { return e.key !== key; });
    if (this.s.ledger[key] && this.s.ledger[key].status === 'entered') delete this.s.ledger[key];
    return this.s.entries.length < before;
  };

  Giveaway.prototype.clearWheel = function () { this.s.entries = []; };

  // Admin only: forget everyone so past buyers can enter again.
  Giveaway.prototype.resetHistory = function () {
    this.s.entries = [];
    this.s.ledger = {};
    this.s.winners = [];
  };

  Giveaway.prototype.historyCount = function () { return Object.keys(this.s.ledger).length; };

  // Pull names out of whatever a purchase feed returns.
  function namesFromFeed(json) {
    var arr = Array.isArray(json) ? json : (json && (json.buyers || json.orders || json.entries || json.data)) || [];
    if (!Array.isArray(arr)) return [];
    return arr.map(function (x) {
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') return x.username || x.buyer || x.name || x.user || x.handle || '';
      return '';
    }).filter(function (n) { return cleanName(n); });
  }

  // Same, but from raw text: JSON, or a CSV/sheet export (e.g. a Google Sheet "Publish to web" CSV link).
  // CSV: uses the column headed buyer/username/name/user/handle, else the first column.
  function namesFromText(text) {
    var t = String(text || '').trim();
    if (!t) return [];
    if (t[0] === '[' || t[0] === '{') { try { return namesFromFeed(JSON.parse(t)); } catch (e) { /* fall through to CSV */ } }
    var rows = t.split(/\r?\n/).map(function (line) {
      return line.split(',').map(function (c) { return c.trim().replace(/^"|"$/g, ''); });
    });
    var col = 0, start = 0, head = rows[0].map(function (c) { return c.toLowerCase(); });
    for (var i = 0; i < head.length; i++) {
      if (/^(buyer|buyer name|username|user|name|handle|customer)$/.test(head[i])) { col = i; start = 1; break; }
    }
    return rows.slice(start).map(function (r) { return r[col] || ''; }).filter(function (n) { return cleanName(n); });
  }

  var api = { Giveaway: Giveaway, cleanName: cleanName, keyOf: keyOf, namesFromFeed: namesFromFeed, namesFromText: namesFromText, TAU: TAU };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiveawayCore = api;
})(this);
