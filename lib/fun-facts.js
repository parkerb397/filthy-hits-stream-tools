/* Filthy Hits - short random facts for each scanned card (v4.0).
 * 5-7 one-liners per card, mixed across categories, card-specific first, general trivia only as filler
 * (and never the trivia lines shown on the last few cards).
 * Local first: data/dex.json (PokeAPI open data, built by scripts/build-dex.js) + the card index + the tables below.
 * When the card's TCGdex details arrive (HP, attacks, artist, rarity, Pokedex text...), more() tops the list up
 * without touching the lines already on screen. Browser: window.FunFacts. Node: module.exports.
 */
(function (root) {
  'use strict';
  var DEX = null, BY_EN = {}, BY_JA = {}, BY_DEX = {}, JA_SETS = {};
  var RECENT_KEY = 'fh.facts.recent.v1', RECENT_N = 30, MIN = 5, MAX = 7;
  // v4.1: everything on screen is English. Any line with Japanese letters is dropped, never shown.
  var CJK = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;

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
    'Snorlax weighs 1,014 lb in the Pokedex',
    'The first English set, Base Set, had 102 cards',
    'Base Set Charizard is card 4 of 102',
    'Shadowless Base Set cards have no drop shadow beside the art box',
    'The 1st Edition stamp marks the first print run of the early English sets',
    'Wizards of the Coast printed the English cards until 2003, then Nintendo took over',
    'Pikachu Illustrator holds the record for the priciest Pokemon card ever sold',
    'PSA stands for Professional Sports Authenticator',
    'Trainer Gallery cards first showed up in Brilliant Stars in 2022',
    'ex cards made their comeback with Scarlet & Violet in 2023',
    'Mega Evolution cards returned in 2025 with the Mega Evolution series',
    'Ditto and Mew both weigh 8.8 lb in the Pokedex',
    'Pokemon is the highest-grossing media franchise of all time'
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
  var STAGE = { Basic: 'a Basic card', Stage1: 'a Stage 1 card', Stage2: 'a Stage 2 card', VMAX: 'a VMAX card', VSTAR: 'a VSTAR card', BREAK: 'a BREAK card', MEGA: 'a Mega Evolution card' };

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
  function height(dm) { var inch = Math.round(dm * 3.937); return Math.floor(inch / 12) + ' ft ' + (inch % 12) + ' in (' + (dm / 10).toFixed(1) + ' m)'; }
  function weight(hg) { return (hg * 0.220462).toFixed(1).replace(/\.0$/, '') + ' lb (' + (hg / 10).toFixed(1).replace(/\.0$/, '') + ' kg)'; }

  // All candidate lines for one card, grouped by category. v4.1: set, number, release date, artist and rarity have
  // their own fixed sections now, so they're not repeated here.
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
    }
    var m = /^(\d{4})-(\d{2})/.exec(String(set.date || ''));
    if (m) {
      var age = (opts.now || new Date()).getFullYear() - +m[1];
      if (age >= 2) cats.card.push('This card is ' + age + ' years old');
    }
    var num = parseInt(card && card.localId, 10);
    if (set.off && num > set.off) cats.card.push('Numbered past the set count: a secret rare slot');
    var slab = opts.slab;
    if (slab && slab.grade && GRADE[String(slab.grade)]) cats.print.push((slab.grader || 'PSA') + ' ' + GRADE[String(slab.grade)].replace(/^An? /, 'grade '));
    if (slab && slab.grader) cats.print.push('Graded by ' + ({ PSA: 'PSA (Professional Sports Authenticator)', CGC: 'CGC Cards', BGS: 'Beckett (BGS)', SGC: 'SGC', TAG: 'TAG Grading' }[slab.grader] || slab.grader));
    cats.detail = detailLines(card, opts.details);
    Object.keys(cats).forEach(function (k) { cats[k] = cats[k].filter(english); });
    return cats;
  }
  // Lines about THIS printing, from its TCGdex details (null until they load). English only: Japanese attack
  // names and Pokedex text are dropped, never shown.
  function detailLines(card, d) {
    var out = [];
    if (!d) return out;
    var nm = englishCardName(card) || (english(d.name) ? d.name : 'This card');
    if (d.hp) out.push(nm + ' has ' + d.hp + ' HP');
    var from = d.evolveFrom && (english(d.evolveFrom) ? d.evolveFrom : (BY_JA[d.evolveFrom] && BY_JA[d.evolveFrom].en));
    var pk = pokemonOf(card);
    if (pk && pk.from) from = null;                // the Pokedex line already says what it evolves from
    if (d.stage && STAGE[d.stage]) out.push('It\'s ' + STAGE[d.stage] + (from ? ' that evolves from ' + from : ''));
    var atk = (d.attacks || []).filter(function (a) { return a && a.name; });
    if (atk.length) out.push('Attacks: ' + atk.slice(0, 3).map(function (a) { return a.name + (a.damage ? ' (' + a.damage + ')' : ''); }).join(', '));
    var big = atk.map(function (a) { return parseInt(a.damage, 10) || 0; }).sort(function (a, b) { return b - a; })[0];
    if (big >= 200) out.push('Its biggest hit does ' + big + ' damage');
    (d.abilities || []).slice(0, 1).forEach(function (a) { if (a && a.name) out.push('Ability: ' + a.name); });
    var wk = (d.weaknesses || []).map(function (w) { return w && w.type; }).filter(Boolean);
    if (wk.length) out.push('Weak to ' + wk.join(' and '));
    if (d.retreat === 0) out.push('Free retreat: costs no Energy to switch out');
    else if (d.retreat >= 3) out.push('Heavy hitter: retreat costs ' + d.retreat + ' Energy');
    if (d.regulationMark) out.push('Regulation mark ' + d.regulationMark);
    var desc = String(d.description || '').replace(/\s+/g, ' ').trim();
    if (desc && desc.length <= 150) out.push('Pokedex line on the card: "' + desc + '"');
    if (d.variants && d.variants.firstEdition) out.push('This card also came in a 1st Edition print');
    return out.filter(function (l, k) { return english(l) && out.indexOf(l) === k; });
  }
  function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; } }
  function remember(lines) {
    var r = recent().concat(lines).slice(-RECENT_N);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch (e) { /* fine */ }
  }
  /* pick(card, {slab, details, n, rand}) -> n short lines (default: 5 to 7, random), mixed across categories.
   * Card-specific categories go first; general lore fills the rest. Only the general lines avoid repeats
   * from recent cards (a fact about THIS card is always fair game). */
  function pick(card, opts) {
    opts = opts || {};
    var rnd = opts.rand || Math.random, n = opts.n || (MIN + Math.floor(rnd() * (MAX - MIN + 1))), cats = pool(card, opts), seen = {}, out = [];
    var hist = typeof localStorage !== 'undefined' ? recent() : [];
    hist.forEach(function (h) { seen[h] = 1; });
    var order = ['detail', 'dex', 'card', 'print'].filter(function (k) { return cats[k].length; });
    for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
    function take(list) { list = list.filter(function (l) { return out.indexOf(l) < 0; }); if (list.length) out.push(list[Math.floor(rnd() * list.length)]); return list.length > 0; }
    // 1) card-specific: round-robin over the categories so it's a mix, not five dex lines in a row
    var any = true;
    while (out.length < n && any) { any = false; order.forEach(function (k) { if (out.length < n && take(cats[k])) any = true; }); }
    // 2) general trivia as filler, not shown on recent cards; 3) if it all was, any trivia line
    while (out.length < n && take(cats.lore.filter(function (l) { return !seen[l]; }))) { /* fill */ }
    while (out.length < n && take(cats.lore)) { /* fill */ }
    if (typeof localStorage !== 'undefined') remember(out);
    return out;
  }
  /* more(card, details, have, max) -> new card-detail lines to append to the ones already shown, up to max total. */
  function more(card, details, have, max) {
    have = have || []; max = max || MAX;
    var room = max - have.length, rnd = Math.random;
    if (room <= 0) return [];
    var lines = detailLines(card, details).filter(function (l) { return have.indexOf(l) < 0; });
    // keep a couple of the best ones first: attacks/HP/artist/rarity read well on stream
    for (var i = lines.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = lines[i]; lines[i] = lines[j]; lines[j] = t; }
    return lines.slice(0, room);
  }
  var api = { load: load, pick: pick, more: more, pool: pool, detailLines: detailLines, pokemonOf: pokemonOf, englishName: englishName,
    englishCardName: englishCardName, loadSets: loadSets, setName: setName, rarityName: rarityName, rarityNote: rarityNote,
    released: released, english: english, MIN: MIN, MAX: MAX, loaded: function () { return !!DEX; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FunFacts = api;
})(typeof self !== 'undefined' ? self : this);
