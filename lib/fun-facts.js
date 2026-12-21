/* Filthy Hits - short random facts for each scanned card (v3.9).
 * 2-3 one-liners, drawn from different categories, never the same lines as the last few cards.
 * All local: data/dex.json (PokeAPI open data, built by scripts/build-dex.js) + the card index + the tables below.
 * No per-scan network or AI calls. Browser: window.FunFacts. Node: module.exports.
 */
(function (root) {
  'use strict';
  var DEX = null, BY_EN = {}, BY_JA = {}, BY_DEX = {};
  var RECENT_KEY = 'fh.facts.recent.v1', RECENT_N = 15;

  // General lore and hobby facts (checked; keep each one short and true).
  var LORE = [
    'Pokemon is short for "Pocket Monsters"',
    'Pokemon Red and Green came out in Japan in February 1996',
    'The Pokemon card game started in Japan in October 1996',
    'English Pokemon cards first hit US shelves in January 1999',
    'Mew was slipped into Red and Green right before release',
    'Rhydon is often called the first Pokemon ever designed',
    'Shiny Pokemon first appeared in Gold and Silver',
    'Eevee has eight different evolutions',
    'The National Pokedex now runs to 1,025 Pokemon',
    'Ken Sugimori drew the official art for the original 151',
    'Atsuko Nishida drew the original Pikachu design',
    'Black Star promos carry a star where the set symbol goes',
    'Japanese sets usually come out months before English ones',
    'McDonald\'s has run Pokemon card promos in Happy Meals for years',
    'Magikarp evolves into Gyarados at level 20',
    'Snorlax weighs 1,014 lb in the Pokedex'
  ];
  var JA_FACTS = [
    'Japanese promos use a set code like M-P instead of a set number',
    'Japanese and English printings of the same card are graded as different cards',
    'This is a Japanese printing: collectors track it separately from English'
  ];
  var GRADE = {
    '10': 'A 10 is the top grade: Gem Mint',
    '9': 'A 9 is Mint: one small flaw away from a 10',
    '8': 'An 8 is Near Mint-Mint'
  };
  var RARITY = [
    [/special illustration/i, 'Special Illustration Rare: the top chase tier of its set'],
    [/^illustration rare/i, 'Illustration Rare: one of the most collected rarities now'],
    [/hyper|gold/i, 'Hyper Rare: the gold card, the rarest modern tier'],
    [/secret/i, 'Secret Rare: numbered past the set count'],
    [/promo/i, 'A promo card: never in booster packs'],
    [/amazing/i, 'Amazing Rare: art that splashes out of the frame'],
    [/radiant/i, 'Radiant: only one allowed per deck']
  ];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function load(json) {
    DEX = json; BY_EN = {}; BY_JA = {}; BY_DEX = {};
    (json.rows || []).forEach(function (r) {
      var o = { dex: r[0], en: r[1], ja: r[2], types: r[3], h: r[4], w: r[5], gen: r[6], flags: r[7], from: r[8] };
      BY_DEX[o.dex] = o; BY_EN[key(o.en)] = o; if (o.ja) BY_JA[o.ja] = o;
    });
    return DEX;
  }
  function key(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  // The Pokemon a card is about. English: "Dark Charizard", "Pikachu ex", "Brock's Onix". Japanese: "ピカチュウex", "リーリエのピッピ".
  function pokemonOf(card) {
    if (!DEX || !card) return null;
    var n = String(card.name || '');
    if (card.set && card.set.lang === 'ja') {
      var j = n.replace(/(ex|EX|GX|V|VMAX|VSTAR|BREAK|LV\.X|◇|☆)+$/g, '').replace(/^メガ/, '').trim();
      if (BY_JA[j]) return BY_JA[j];
      var parts = j.split('の');                       // "リーリエのピッピ" -> ピッピ
      if (parts.length > 1 && BY_JA[parts[parts.length - 1]]) return BY_JA[parts[parts.length - 1]];
      return null;
    }
    var b = n.replace(/^(dark|light|shining|radiant|mega|alolan|galarian|hisuian|paldean|[a-z]+'s)\s+/i, '')
      .replace(/\s+(ex|gx|v|vmax|vstar|v-union|lv\.?x|break|prime|legend|star|δ)$/i, '').trim();
    return BY_EN[key(b)] || null;
  }
  function englishName(card) { var p = pokemonOf(card); return p ? p.en : null; }
  function height(dm) { var inch = Math.round(dm * 3.937); return Math.floor(inch / 12) + ' ft ' + (inch % 12) + ' in (' + (dm / 10).toFixed(1) + ' m)'; }
  function weight(hg) { return (hg * 0.220462).toFixed(1).replace(/\.0$/, '') + ' lb (' + (hg / 10).toFixed(1).replace(/\.0$/, '') + ' kg)'; }

  // All candidate lines for one card, grouped by category.
  function pool(card, opts) {
    opts = opts || {};
    var cats = { dex: [], card: [], print: [], lore: LORE.slice() };
    var p = pokemonOf(card), set = (card && card.set) || {};
    if (p) {
      cats.dex.push(p.en + ' is #' + p.dex + ' in the National Pokedex');
      if (p.types) cats.dex.push(p.en + ' is ' + (/\//.test(p.types) ? 'a ' + p.types.replace('/', '/') + ' dual type' : 'a pure ' + p.types + ' type'));
      if (p.h) cats.dex.push(p.en + ' stands ' + height(p.h) + ' tall');
      if (p.w) cats.dex.push(p.en + ' weighs ' + weight(p.w));
      if (p.gen) cats.dex.push(p.en + ' first appeared in Generation ' + p.gen);
      if (p.flags.indexOf('M') >= 0) cats.dex.push(p.en + ' is a Mythical Pokemon');
      else if (p.flags.indexOf('L') >= 0) cats.dex.push(p.en + ' is a Legendary Pokemon');
      if (p.from && BY_DEX[p.from]) cats.dex.push(p.en + ' evolves from ' + BY_DEX[p.from].en);
      if (p.ja && set.lang !== 'ja') cats.print.push('In Japan, ' + p.en + ' is called ' + p.ja);
    }
    var m = /^(\d{4})-(\d{2})/.exec(String(set.date || ''));
    if (m) {
      cats.card.push('Released ' + MONTHS[+m[2] - 1] + ' ' + m[1]);
      var age = (opts.now || new Date()).getFullYear() - +m[1];
      if (age >= 2) cats.card.push('This card is ' + age + ' years old');
    }
    var tot = set.off || set.tot, num = parseInt(card && card.localId, 10);
    var setName = set.lang === 'ja' ? (set.abbr ? 'Japanese set ' + set.abbr : '') : set.name;
    if (setName && tot && num) cats.card.push('Card ' + card.localId + ' of ' + (set.off && num > set.off ? set.off + ' (past the set count)' : tot) + ' in ' + setName);
    if (opts.details) {
      var d = opts.details;
      if (d.illustrator) cats.card.push('Illustrated by ' + d.illustrator);
      for (var i = 0; i < RARITY.length; i++) if (RARITY[i][0].test(d.rarity || '')) { cats.card.push(RARITY[i][1]); break; }
    }
    if (set.lang === 'ja') { cats.print = cats.print.concat(JA_FACTS); if (p) cats.print.push('English name: ' + p.en); }
    var slab = opts.slab;
    if (slab && slab.grade && GRADE[String(slab.grade)]) cats.print.push((slab.grader || 'PSA') + ' ' + GRADE[String(slab.grade)].replace(/^An? /, 'grade '));
    return cats;
  }
  function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; } }
  function remember(lines) {
    var r = recent().concat(lines).slice(-RECENT_N);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch (e) { /* fine */ }
  }
  /* pick(card, {slab, details, n, rand}) -> up to n (default 3) short lines from different categories. */
  function pick(card, opts) {
    opts = opts || {};
    var rnd = opts.rand || Math.random, n = opts.n || 3, cats = pool(card, opts), seen = {}, out = [];
    var hist = typeof localStorage !== 'undefined' ? recent() : [];
    hist.forEach(function (h) { seen[h] = 1; });
    var order = ['dex', 'card', 'print', 'lore'].filter(function (k) { return cats[k].length; });
    for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
    // lore is the filler: card-specific categories first when they have something fresh
    order.sort(function (a, b) { return (a === 'lore') - (b === 'lore'); });
    function fresh(list) { return list.filter(function (l) { return !seen[l] && out.indexOf(l) < 0; }); }
    for (var pass = 0; pass < 2 && out.length < n; pass++) {
      order.forEach(function (k) {
        if (out.length >= n) return;
        var f = fresh(cats[k]);
        if (!f.length && pass === 1) f = cats[k].filter(function (l) { return out.indexOf(l) < 0; });
        if (f.length) out.push(f[Math.floor(rnd() * f.length)]);
      });
    }
    if (typeof localStorage !== 'undefined') remember(out);
    return out;
  }
  var api = { load: load, pick: pick, pool: pool, pokemonOf: pokemonOf, englishName: englishName, loaded: function () { return !!DEX; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FunFacts = api;
})(typeof self !== 'undefined' ? self : this);
