/* Filthy Hits - SELLING POINTS for each scanned card (v4.5): short lines the host can say on stream.
 * Built from what was scanned (promo, rarity, 1st Edition, secret number, vintage, popular Pokemon, slab pop),
 * strongest first. Only true statements from card data: no price talk, no "it will go up", no buying pressure.
 * 4-5 lines per card, one of them about the artist once the card's TCGdex details are in.
 * Browser: window.FunFacts. Node: module.exports.
 */
(function (root) {
  'use strict';
  var DEX = null, BY_EN = {}, BY_JA = {}, BY_DEX = {}, JA_SETS = {};
  var CARDS = null, HIST = {}, BYPOKE = null, MIN = 4, MAX = 5;
  // v4.1: everything on screen is English. Any line with Japanese letters is dropped, never shown.
  var CJK = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;

  var ARTISTS = {
    'mitsuhiro arita': 'Art by Mitsuhiro Arita, who drew the original Base Set Charizard',
    'ken sugimori': 'Art by Ken Sugimori, the original Pokemon character designer',
    'atsuko nishida': 'Art by Atsuko Nishida, credited with designing Pikachu'
  };
  var POPULAR = /^(Charizard|Pikachu|Mewtwo|Mew|Umbreon|Eevee|Gengar|Rayquaza|Lugia|Blastoise|Venusaur|Dragonite|Gyarados|Espeon|Sylveon|Greninja|Lucario|Gardevoir|Snorlax|Ho-Oh)$/;
  var SET_POINTS = {
    base1: 'Base Set: the first English set, a nostalgia favorite',
    'sv03.5': 'From 151, the set built around the original 151 Pokemon',
    swsh7: 'From Evolving Skies, a set collectors love for its alternate art',
    sm115: 'From Hidden Fates, home of a Shiny Vault',
    'swsh4.5': 'From Shining Fates, home of a Shiny Vault',
    cel25: 'From Celebrations, the 25th anniversary set'
  };
  // What makes each rarity worth saying out loud (first match wins).
  var RARITY_POINTS = [
    [/special (illustration|art)/i, 90, 'Special Illustration Rare: one of the top chase cards of its set'],
    [/illustration rare|^art rare/i, 78, 'Full-art Illustration Rare: a favorite with art collectors'],
    [/hyper|gold/i, 86, 'Gold card: one of the hardest pulls in its set'],
    [/shiny/i, 76, 'Shiny version: the alternate color collectors look for'],
    [/secret/i, 80, 'Secret Rare: a harder pull than the main set'],
    [/amazing|radiant/i, 62, 'Special art treatment you only see in a few sets'],
    [/ultra rare/i, 66, 'Ultra Rare: one of the bigger hits from its set'],
    [/double rare/i, 48, 'Double Rare: a step above the regular rares']
  ];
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
    DEX = json; BY_EN = {}; BY_JA = {}; BY_DEX = {}; HIST = {};
    (json.rows || []).forEach(function (r) {
      var o = { dex: r[0], en: r[1], ja: r[2], types: r[3], h: r[4], w: r[5], gen: r[6], flags: r[7], from: r[8] };
      BY_DEX[o.dex] = o; BY_EN[key(o.en)] = o; if (o.ja) BY_JA[o.ja] = o;
    });
    return DEX;
  }
  /* The whole card list [{localId, name, set:{id,name,date,serie,lang}}], to find a Pokemon's first set. */
  function loadIndex(cards) { CARDS = cards || null; HIST = {}; BYPOKE = null; }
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

  // The date of the first English card of one Pokemon (worked out once, then remembered).
  function firstDate(p) {
    if (HIST[p.dex] !== undefined) return HIST[p.dex];
    var first = '';
    (CARDS || []).forEach(function (c) {
      if (c.set.lang === 'ja' || !c.set.date || /^(tk|mc|misc|pop)$/.test(c.set.serie) || key(c.name).indexOf(key(p.en)) < 0) return;
      var q = pokemonOf(c);
      if (q && q.dex === p.dex && (!first || c.set.date < first)) first = c.set.date;
    });
    return (HIST[p.dex] = first);
  }
  // How many different English cards one Pokemon has (counted once for the whole list).
  function printCount(p) {
    if (!CARDS) return 0;
    if (!BYPOKE) {
      BYPOKE = {};
      CARDS.forEach(function (c) {
        if (c.set.lang === 'ja') return;
        var q = pokemonOf(c);
        if (q) BYPOKE[q.dex] = (BYPOKE[q.dex] || 0) + 1;
      });
    }
    return BYPOKE[p.dex] || 0;
  }
  /* The one artist line. works = that artist's English cards (from TCGdex), when they have loaded. */
  function artistLine(name, card, works) {
    if (!english(name)) return null;
    var known = ARTISTS[String(name).toLowerCase()];
    if (known) return known;
    var others = (works || []).filter(function (c) { return !(c.set.id === (card.set || {}).id && c.localId === card.localId); });
    var mine = pokemonOf(card), star = null;
    others.forEach(function (c) {
      var q = pokemonOf(c);
      if (!star && q && POPULAR.test(q.en) && (!mine || q.dex !== mine.dex)) star = q.en;
    });
    if (others.length > 1) return 'Art by ' + name + ', who has ' + others.length + ' other cards' + (star ? ', including ' + star : '') + ': artist collectors follow that';
    return 'Art by ' + name + ': one for people who collect by artist';
  }
  // What kind of promo this is, in words that are true for the whole family. Null when it isn't a promo.
  function promoLine(card, d) {
    var set = card.set || {}, sn = setName(set), all = sn + ' ' + (set.name || '') + ' ' + (card.variety || '');
    if (/mcdonald/i.test(all)) return 'McDonald\'s promo: came from a McDonald\'s promotion, not regular booster packs';
    if (set.serie === 'pop' && /^pop/i.test(set.id || '')) return 'POP Series card: given out through Pokemon league and event play';
    if (set.lang === 'ja' && (/-P$/i.test(set.abbr || set.jid || '') || /promo|\u30d7\u30ed\u30e2/i.test(all))) return 'Japanese promo: not part of a regular booster set';
    if (/black star/i.test(all)) return 'Black Star promo: released outside regular booster sets';
    if (/promo/i.test(all) || /promo/i.test((d && d.rarity) || '')) return 'Promo card: released outside regular booster packs';
    return null;
  }
  /* Every selling point that is true for this card: [{w: strength, text}]. */
  function points(card, opts) {
    opts = opts || {};
    var out = [], d = opts.details || null, slab = opts.slab || null;
    function say(w, text) { if (english(text) && !out.some(function (o) { return o.text === text; })) out.push({ w: w, text: text }); }
    if (!card) return out;
    var set = card.set || {}, ja = set.lang === 'ja', sn = setName(set), id = String(card.localId || '');
    var year = +String(set.date || '').slice(0, 4), age = year ? (opts.now || new Date()).getFullYear() - year : 0;

    var pop = slab && slab.pop;
    if (pop && pop.higher === 0) say(100, 'PSA has graded none higher than this grade');
    if (pop && +pop.at > 0 && +pop.at <= 100) say(98, 'Only ' + pop.at + ' at this grade in PSA\'s count');
    if (slab) say(58, 'Already graded and sealed: the buyer knows the condition up front');

    var v = d && d.variants;
    if (v && !ja) {
      if (v.firstEdition) say(95, 'Check for the 1st Edition stamp: stamped copies are the ones collectors chase');
      if (v.holo && !v.normal && !v.reverse && !/promo/i.test(sn)) say(34, 'Only printed in holo: there is no non-holo version');
      if (v.reverse) say(32, 'Also printed as a reverse holo, so master set builders want both');
    }
    if (set.id === 'base1') say(92, 'Check the art box: no drop shadow means Shadowless, an early print collectors want');

    var promo = promoLine(card, d);
    if (promo) {
      say(88, promo);
      if (sn && /promo|mcdonald|pop series/i.test(sn)) say(36, 'Needed by anyone collecting ' + (/promos$/i.test(sn) ? 'the ' : '') + sn);
    }

    var rn = d ? rarityName(d.rarity) : '';
    for (var i = 0; rn && i < RARITY_POINTS.length; i++) {
      if (RARITY_POINTS[i][0].test(rn)) { say(RARITY_POINTS[i][1], RARITY_POINTS[i][2]); break; }
    }

    var num = parseInt(id, 10);
    if (set.off && /^\d/.test(id) && num > set.off) say(84, 'Numbered #' + num + ' in a ' + set.off + '-card set: a secret rare number');
    if (/^TG/i.test(id)) say(74, 'Trainer Gallery card: part of a full-art subset collectors like to finish');
    if (/^GG/i.test(id)) say(74, 'Galarian Gallery card: part of a full-art subset collectors like to finish');
    if (/^SV\d/i.test(id)) say(76, 'Shiny Vault card: from the shiny chase subset');

    if (!ja && set.date && set.date < '2003-07') say(82, 'Vintage ' + year + ' Wizards of the Coast card: clean copies are harder to find');
    else if (age >= 10) say(64, age + ' years old: clean copies get harder to find with age');

    var p = pokemonOf(card);
    if (p && POPULAR.test(p.en)) say(72, p.en + ' is one of the most collected Pokemon in the hobby');
    if (p && !ja && !promo && set.date && CARDS && firstDate(p) === set.date) say(44, 'From the set where English ' + p.en + ' cards began');

    if (SET_POINTS[set.id]) say(52, SET_POINTS[set.id]);
    if (ja) say(40, 'Japanese printing: its own card back, a pickup for Japanese collectors');

    // Fill up to MIN with plainer points that are still true and still help sell it.
    var art = d && d.illustrator ? artistLine(d.illustrator, card, opts.artistCards) : null;
    var need = MIN - (art ? 1 : 0);
    function fill(w, text) { if (out.length < need && text) say(w, text); }
    var count = p && !ja ? printCount(p) : 0;
    if (p && p.flags.indexOf('L') >= 0) fill(30, 'A Legendary Pokemon, always an easy one to show off');
    if (p && p.flags.indexOf('M') >= 0) fill(30, 'A Mythical Pokemon, always an easy one to show off');
    if (p && p.gen === 1) fill(28, 'One of the original 151 Pokemon (#' + p.dex + '): big nostalgia pull');
    if (count > 1) fill(24, p.en + ' has ' + count + ' different English cards, so its collectors are always hunting');
    if (sn) fill(22, 'Needed by anyone finishing ' + sn);
    if (year) fill(20, 'Released in ' + (released(set) || year) + (age >= 5 ? ': a throwback for people who opened it back then' : ''));
    if (set.off && num && num <= set.off) fill(18, 'Card #' + num + ' of ' + set.off + ': one more slot filled in the binder');
    if (p && p.types) fill(16, 'A pickup for ' + String(p.types).split('/')[0] + '-type collectors');
    if (!p) fill(14, 'Not just Pokemon cards get collected: set builders need this one too');
    fill(12, 'A straightforward pickup for a binder or set builder');
    fill(11, 'An easy add for a new collector');
    fill(10, 'Good one to bundle with other cards from the same set');
    out.sort(function (a, b) { return b.w - a.w; });
    // The artist line always makes the cut.
    if (art) { out = out.slice(0, MAX - 1); out.splice(Math.min(2, out.length), 0, { w: 56, text: art }); }
    return out;
  }
  /* pick(card, {details, slab, artistCards, n}) -> strongest lines first, up to n (default 5). */
  function pick(card, opts) {
    opts = opts || {};
    return points(card, opts).slice(0, opts.n || MAX).map(function (o) { return o.text; });
  }

  var api = { load: load, loadIndex: loadIndex, hasIndex: hasIndex, pick: pick, points: points,
    pokemonOf: pokemonOf, englishName: englishName, englishCardName: englishCardName, loadSets: loadSets, setName: setName, artistLine: artistLine,
    rarityName: rarityName, rarityNote: rarityNote, released: released, english: english, MAX: MAX, loaded: function () { return !!DEX; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FunFacts = api;
})(typeof self !== 'undefined' ? self : this);
