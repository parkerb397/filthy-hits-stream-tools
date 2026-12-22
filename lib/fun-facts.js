/* Filthy Hits - short COLLECTOR facts for each scanned card (v4.3).
 * 5-7 one-liners per card: print history, set, rarity slot, print runs, artist. Card-specific first, hobby trivia only
 * as filler (and never the trivia lines shown on the last few cards). No Pokedex stats, no game rules, no grades.
 * Local first: the card index (loadIndex) + data/dex.json (Pokemon names). When the card's TCGdex details arrive
 * (print variants, artist), more() tops the list up without touching the lines already on screen.
 * Browser: window.FunFacts. Node: module.exports.
 */
(function (root) {
  'use strict';
  var DEX = null, BY_EN = {}, BY_JA = {}, BY_DEX = {}, JA_SETS = {};
  var CARDS = null, HIST = {}, IN_SET = {}, SET_SIZE = {};
  var RECENT_KEY = 'fh.facts.recent.v1', RECENT_N = 30, MIN = 5, MAX = 7;
  // v4.1: everything on screen is English. Any line with Japanese letters is dropped, never shown.
  var CJK = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;

  // Collector trivia (keep each one short and true).
  var LORE = [
    'The Pokemon card game started in Japan in October 1996',
    'English Pokemon cards first hit US shelves in January 1999',
    'The first English set, Base Set, had 102 cards',
    'Base Set Charizard is card 4 of 102',
    'Shadowless Base Set cards have no drop shadow beside the art box',
    'The 1st Edition stamp marks the first print run of the early English sets',
    'Wizards of the Coast printed the English cards until 2003',
    'Black Star promos carry a star where the set symbol goes',
    'Japanese sets usually come out months before English ones',
    'Japanese cards have a different card back from English ones',
    'Pikachu Illustrator is famous as one of the priciest Pokemon cards ever sold',
    'Trainer Gallery cards first showed up in Brilliant Stars in 2022',
    'ex cards made their comeback with Scarlet & Violet in 2023',
    'Mega Evolution cards returned in 2025 with the Mega Evolution series',
    'Graders judge centering, corners, edges and surface',
    'Collectors call a full set with every variant a master set'
  ];
  var ARTISTS = {
    'Mitsuhiro Arita': 'Mitsuhiro Arita drew the original Base Set Charizard',
    'Ken Sugimori': 'Ken Sugimori drew the official art for the original 151 Pokemon',
    'Atsuko Nishida': 'Atsuko Nishida is credited with designing Pikachu'
  };
  var ERA = {
    base: 'the original Base era', gym: 'the Gym Heroes era', neo: 'the Neo era', lc: 'the Legendary Collection era',
    ecard: 'the e-Card era', ex: 'the EX era', dp: 'the Diamond & Pearl era', pl: 'the Platinum era',
    hgss: 'the HeartGold & SoulSilver era', bw: 'the Black & White era', xy: 'the XY era', sm: 'the Sun & Moon era',
    swsh: 'the Sword & Shield era', s: 'the Sword & Shield era', sv: 'the Scarlet & Violet era',
    me: 'the Mega Evolution era', m: 'the Mega Evolution era'
  };
  // v4.1: rarity in plain English. TCGdex sends English words for most cards and short codes for some Japanese ones.
  var RARITY_CODES = {
    C: 'Common', U: 'Uncommon', R: 'Rare', RR: 'Double Rare', RRR: 'Triple Rare', SR: 'Super Rare', SSR: 'Shiny Super Rare',
    AR: 'Art Rare (Illustration Rare)', SAR: 'Special Art Rare (Special Illustration Rare)', UR: 'Ultra Rare (Gold)', HR: 'Hyper Rare',
    CHR: 'Character Rare', CSR: 'Character Super Rare', S: 'Shiny Rare', K: 'Radiant Rare', A: 'Amazing Rare', PR: 'Promo',
    ACE: 'ACE SPEC Rare', MUR: 'Mega Ultra Rare', MA: 'Mega Attack Rare', BWR: 'Black White Rare', TR: 'Trainer Rare', H: 'Holo Rare'
  };
  // What each rarity means, shown small under the rarity name.
  var RARITY_NOTES = [
    [/special (illustration|art)/i, 'The top chase tier of its set'],
    [/^(illustration|art) rare/i, 'Full-art illustration, one of the most collected rarities'],
    [/hyper|gold|ultra rare \(gold\)/i, 'The gold card, the rarest modern tier'],
    [/secret/i, 'Numbered past the set count'],
    [/double rare/i, 'An ex / V style card, one step above a regular rare'],
    [/shiny/i, 'A shiny-colored Pokemon'],
    [/ultra rare/i, 'A full-art card, well above a regular rare'],
    [/promo/i, 'Never in booster packs'],
    [/amazing/i, 'Art that splashes out of the frame'],
    [/radiant/i, 'Only one allowed per deck'],
    [/character/i, 'Shows the Pokemon alongside a trainer']
  ];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function load(json) {
    DEX = json; BY_EN = {}; BY_JA = {}; BY_DEX = {}; HIST = {}; IN_SET = {};
    (json.rows || []).forEach(function (r) {
      var o = { dex: r[0], en: r[1], ja: r[2], types: r[3], h: r[4], w: r[5], gen: r[6], flags: r[7], from: r[8] };
      BY_DEX[o.dex] = o; BY_EN[key(o.en)] = o; if (o.ja) BY_JA[o.ja] = o;
    });
    return DEX;
  }
  /* The whole card list [{localId, name, set:{id,name,date,serie,lang}}], for print-history facts. */
  function loadIndex(cards) {
    CARDS = cards || null; HIST = {}; IN_SET = {}; SET_SIZE = {};
    (CARDS || []).forEach(function (c) { SET_SIZE[c.set.id] = (SET_SIZE[c.set.id] || 0) + 1; });
  }
  function hasIndex() { return !!CARDS; }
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
  function english(s) { return !!s && !CJK.test(String(s)); }
  /* v4.1: the card's name in English. Japanese "リザードンex" -> "Charizard ex", "メガゲンガーex" -> "Mega Gengar ex".
   * twinName = the English printing's name when the same art exists in English (best source). Null when unknown. */
  function englishCardName(card, twinName) {
    if (!card) return null;
    if (!card.set || card.set.lang !== 'ja') return card.name;
    if (english(twinName)) return twinName;
    var p = pokemonOf(card), n = String(card.name || '');
    if (!p) return english(n) ? n : null;
    var suf = (/(VMAX|VSTAR|V-UNION|GX|EX|ex|V|BREAK|LV\.X)$/.exec(n.replace(/[◇☆]+$/, '')) || [''])[0];
    if (suf === 'EX' && card.set.date && card.set.date >= '2023') suf = 'ex';
    return (/^メガ/.test(n) ? 'Mega ' : '') + p.en + (suf ? ' ' + suf : '') + (/☆$/.test(n) ? ' Star' : '') + (/◇$/.test(n) ? ' Prism Star' : '');
  }
  /* v4.1: the set's name in English. Japanese sets use the translated table (data/ja-sets-en.json). */
  function loadSets(json) { JA_SETS = json || {}; }
  function setName(set) {
    set = set || {};
    if (set.lang !== 'ja') return set.name || '';
    var code = String(set.abbr || set.jid || '').toUpperCase();
    if (JA_SETS[code]) return JA_SETS[code];
    if (english(set.name)) return set.name;
    return code ? 'Japanese set ' + code : 'Japanese set';
  }
  function rarityName(r) {
    r = String(r || '').trim();
    if (!r || /^none$/i.test(r)) return '';
    if (RARITY_CODES[r.toUpperCase()] && r.length <= 3) return RARITY_CODES[r.toUpperCase()];
    if (!english(r)) return '';
    return r.replace(/(^|\s)([a-z])/g, function (m, a, c) { return a + c.toUpperCase(); });
  }
  function rarityNote(r) {
    for (var i = 0; i < RARITY_NOTES.length; i++) if (RARITY_NOTES[i][0].test(r || '')) return RARITY_NOTES[i][1];
    return '';
  }
  function released(set) {
    var m = /^(\d{4})-(\d{2})/.exec(String((set && set.date) || ''));
    return m ? MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }

  // Every English card of one Pokemon (worked out once per Pokemon, then remembered).
  function historyOf(p) {
    if (HIST[p.dex]) return HIST[p.dex];
    var list = (CARDS || []).filter(function (c) {
      if (c.set.lang === 'ja' || key(c.name).indexOf(key(p.en)) < 0) return false;
      var q = pokemonOf(c); return !!q && q.dex === p.dex;
    });
    return (HIST[p.dex] = list);
  }
  // Print history: how many cards this Pokemon has, where it started, how many are in this set.
  function historyLines(card, p) {
    var out = [], set = card.set || {};
    if (!p || !CARDS) return out;
    var all = historyOf(p), n = all.length;
    if (n >= 10) out.push('There are more than ' + Math.floor((n - 1) / 5) * 5 + ' different English ' + p.en + ' cards');
    else if (n >= 2) out.push('There are at least ' + n + ' different English ' + p.en + ' cards');
    var main = all.filter(function (c) { return c.set.date && !/^(tk|mc|misc|pop)$/.test(c.set.serie); })
      .sort(function (a, b) { return a.set.date < b.set.date ? -1 : a.set.date > b.set.date ? 1 : 0; })[0];
    if (main) {
      var yr = main.set.date.slice(0, 4);
      out.push(main.set.id === set.id ? set.name + ' is where English ' + p.en + ' cards began'
        : 'The first English ' + p.en + ' card came out in ' + main.set.name + ' (' + yr + ')');
    }
    if (set.id && set.lang !== 'ja') {
      var here = all.filter(function (c) { return c.set.id === set.id; }).length;
      if (here >= 2) out.push(set.name + ' has ' + here + ' different ' + p.en + ' cards');
      else if (here === 1 && SET_SIZE[set.id] >= set.tot) out.push('This is the only ' + p.en + ' card in ' + set.name);
    }
    return out;
  }
  // The set and this card's slot in it.
  function setLines(card, opts) {
    var out = [], set = card.set || {}, sn = setName(set), num = parseInt(card.localId, 10);
    var m = /^(\d{4})-(\d{2})/.exec(String(set.date || ''));
    if (m) {
      var age = (opts.now || new Date()).getFullYear() - +m[1];
      if (age >= 2) out.push('This card is ' + age + ' years old');
    }
    if (set.off && num > set.off) out.push('Secret card: #' + num + ' is numbered past the ' + set.off + '-card main set');
    else if (set.off && num === set.off) out.push('It\'s the last card of the main set');
    if (set.off && set.tot > set.off && sn) out.push(sn + ' has ' + (set.tot - set.off) + ' secret cards beyond its main ' + set.off);
    var era = ERA[String(set.serie || '').toLowerCase()];
    if (era) out.push('It comes from ' + era);
    if (set.lang !== 'ja' && set.date && set.date < '2003-07') out.push('Printed by Wizards of the Coast, before Nintendo took over');
    if (/promo/i.test(set.name || '')) out.push('A promo card: released outside regular booster packs');
    if (set.id === 'base1') out.push('Base Set had three print runs: 1st Edition, Shadowless and Unlimited');
    if (set.lang === 'ja') out.push('A Japanese printing' + (sn ? ' from ' + sn : ''));
    return out;
  }
  // All candidate lines for one card, grouped by category. Set, number, release date, artist and rarity have
  // their own fixed sections, so they're not repeated as plain facts.
  function pool(card, opts) {
    opts = opts || {};
    var cats = { history: [], set: [], detail: [], lore: LORE.slice() };
    if (card) {
      cats.history = historyLines(card, pokemonOf(card));
      cats.set = setLines(card, opts);
      cats.detail = detailLines(card, opts.details);
    }
    Object.keys(cats).forEach(function (k) { cats[k] = cats[k].filter(english); });
    return cats;
  }
  // Lines about THIS printing, from its TCGdex details (null until they load): print variants and the artist.
  function detailLines(card, d) {
    var out = [];
    if (!d) return out;
    var v = d.variants, en = !(card && card.set && card.set.lang === 'ja');
    if (v && en) {
      if (v.firstEdition) out.push('This card has a 1st Edition print, the one collectors chase');
      if (v.reverse) out.push('It also comes as a reverse holo');
      if (v.holo && !v.normal && !v.reverse) out.push('Only printed in holo: there is no non-holo version');
      if (v.wPromo) out.push('A W-stamped promo version also exists');
    }
    if (ARTISTS[d.illustrator]) out.push(ARTISTS[d.illustrator]);
    return out.filter(english);
  }
  function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; } }
  function remember(lines) {
    var r = recent().concat(lines).slice(-RECENT_N);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch (e) { /* fine */ }
  }
  /* pick(card, {details, n, rand}) -> n short lines (default: 5 to 7, random), mixed across categories.
   * Card-specific categories go first; hobby trivia fills the rest. Only the trivia lines avoid repeats
   * from recent cards (a fact about THIS card is always fair game). */
  function pick(card, opts) {
    opts = opts || {};
    var rnd = opts.rand || Math.random, n = opts.n || (MIN + Math.floor(rnd() * (MAX - MIN + 1))), cats = pool(card, opts), seen = {}, out = [];
    var hist = typeof localStorage !== 'undefined' ? recent() : [];
    hist.forEach(function (h) { seen[h] = 1; });
    var order = ['history', 'set', 'detail'].filter(function (k) { return cats[k].length; });
    for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
    function take(list) { list = list.filter(function (l) { return out.indexOf(l) < 0; }); if (list.length) out.push(list[Math.floor(rnd() * list.length)]); return list.length > 0; }
    // 1) card-specific: round-robin over the categories so it's a mix
    var any = true;
    while (out.length < n && any) { any = false; order.forEach(function (k) { if (out.length < n && take(cats[k])) any = true; }); }
    // 2) trivia as filler, not shown on recent cards; 3) if it all was, any trivia line
    while (out.length < n && take(cats.lore.filter(function (l) { return !seen[l]; }))) { /* fill */ }
    while (out.length < n && take(cats.lore)) { /* fill */ }
    if (typeof localStorage !== 'undefined') remember(out);
    return out;
  }
  /* more(card, details, have, max) -> new card-detail lines to append to the ones already shown, up to max total. */
  function more(card, details, have, max) {
    have = have || []; max = max || MAX;
    var room = max - have.length;
    if (room <= 0) return [];
    return detailLines(card, details).filter(function (l) { return have.indexOf(l) < 0; }).slice(0, room);
  }
  var api = { load: load, loadIndex: loadIndex, hasIndex: hasIndex, pick: pick, more: more, pool: pool, detailLines: detailLines,
    pokemonOf: pokemonOf, englishName: englishName, englishCardName: englishCardName, loadSets: loadSets, setName: setName,
    rarityName: rarityName, rarityNote: rarityNote, released: released, english: english, MIN: MIN, MAX: MAX, loaded: function () { return !!DEX; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FunFacts = api;
})(typeof self !== 'undefined' ? self : this);
