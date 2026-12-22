/* Filthy Hits Stream Tools - CARD STORY (what to say about a card on an auction stream).
 * Three parts, all from real data, nothing invented:
 *   facts  - the basics at a glance: released, set, number, rarity, artist
 *   artist - who drew it, a hand-checked note for famous artists, and their record from TCGdex
 *   fun    - selling points: age, rarity meaning, 1st Edition / Shadowless, secret numbers,
 *            how many cards this Pokemon has, species facts (PokeAPI), the card's Pokedex line
 * Inputs: card = full TCGdex card (null while loading), ix = offline index card, slab = grading or null,
 * extra = { species (PokeAPI), artistCards ([index cards]), printings: {n, first} }.
 * Browser: window.SellingPoints. Node: module.exports.
 */
(function (root) {
  'use strict';

  var RARITY = [
    [/special illustration rare/, 'Special Illustration Rare: a full-art story scene, the top chase tier of its set'],
    [/^illustration rare/, 'Illustration Rare: full-art illustration, one of the most collected rarities right now'],
    [/hyper rare/, 'Hyper Rare: the gold card, the rarest printing tier in modern sets'],
    [/shiny ultra rare/, 'Shiny Ultra Rare: shiny full-art, a set chase'],
    [/shiny rare/, 'Shiny Rare: the alternate-color shiny version of this Pokemon'],
    [/amazing rare/, 'Amazing Rare: rainbow-splash art that breaks out of the frame'],
    [/radiant rare/, 'Radiant Rare: only one Radiant card allowed per deck, special shiny art'],
    [/ace spec/, 'ACE SPEC: only one allowed in a whole deck'],
    [/secret rare|rare rainbow|rainbow rare/, 'Secret Rare: numbered past the set count, a harder pull'],
    [/holo rare v(max|star)?$/, 'V-family Ultra Rare: one of the big-hit cards of the Sword & Shield era'],
    [/ultra rare|double rare/, null],
    [/lv\.? ?x/, 'LV.X: a Diamond & Pearl era power card'],
    [/prime/, 'Prime: HeartGold SoulSilver era sideways-art holo'],
    [/legend/, 'LEGEND: a two-card split piece, both halves needed'],
    [/classic collection/, 'Classic Collection: a reprint of an iconic card for the 25th anniversary'],
    [/holo/, 'Holo Rare: the shiny holo card of its pack']
  ];

  var SETS = {
    base1: 'Base Set: the original English set that started the craze',
    base2: 'Jungle: the second English set ever',
    base3: 'Fossil: the third English set ever',
    base4: 'Base Set 2: the reprint set of Base Set and Jungle cards',
    base5: 'Team Rocket: the set that introduced "Dark" Pokemon',
    gym1: 'Gym Heroes: the first Gym Leader cards',
    gym2: 'Gym Challenge: the second Gym Leader set',
    neo1: 'Neo Genesis: the first set with Gen 2 Pokemon',
    neo4: 'Neo Destiny: home of the Shining Pokemon',
    ecard1: 'Expedition: the first e-Reader era set',
    'sv03.5': '151: the set built around the original 151 Pokemon',
    swsh7: 'Evolving Skies: famous for its alt-art Eeveelutions and dragons',
    sm115: 'Hidden Fates: home of the Shiny Vault',
    'swsh4.5': 'Shining Fates: home of the Shiny Vault',
    cel25: 'Celebrations: the 25th-anniversary set',
    'swsh12.5': 'Crown Zenith: the Sword & Shield finale with the Galarian Gallery'
  };

  var ERAS = {
    base: 'Wizards of the Coast era', gym: 'Wizards of the Coast era', neo: 'Wizards of the Coast era', ecard: 'Wizards of the Coast era',
    ex: 'EX era', dp: 'Diamond & Pearl era', pl: 'Platinum era', hgss: 'HeartGold SoulSilver era', bw: 'Black & White era',
    xy: 'XY era', sm: 'Sun & Moon era', swsh: 'Sword & Shield era', sv: 'Scarlet & Violet era', me: 'Mega Evolution era'
  };

  var ARTISTS = {
    'mitsuhiro arita': 'one of the original TCG artists; he drew the Base Set Charizard',
    'ken sugimori': "Pokemon's original lead character designer",
    'atsuko nishida': 'the original designer of Pikachu',
    'kagemaru himeno': 'one of the original Base Set artists',
    'keiji kinebuchi': 'one of the original Base Set artists',
    'tomokazu komiya': 'known for the wild, one-of-a-kind art of the early sets'
  };
  // Cards everyone knows, so "also drew ..." picks a famous one when the artist has one.
  var ICONIC = ['base1-4', 'base1-2', 'base1-15', 'base1-58', 'base1-10', 'base1-16', 'neo1-9', 'neo4-107', 'base2-60', 'base3-5',
    'gym2-2', 'neo1-17', 'ecard3-146', 'ex14-100', 'swsh7-215', 'swsh7-218', 'sv03.5-199', 'cel25-4'];

  var GEN_GAMES = { 1: 'Red & Blue', 2: 'Gold & Silver', 3: 'Ruby & Sapphire', 4: 'Diamond & Pearl', 5: 'Black & White',
    6: 'X & Y', 7: 'Sun & Moon', 8: 'Sword & Shield', 9: 'Scarlet & Violet' };
  var ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9 };
  var GENS = [151, 251, 386, 493, 649, 721, 809, 905, 1025];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function gen(dex) { for (var i = 0; i < GENS.length; i++) if (dex <= GENS[i]) return i + 1; return null; }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function titleName(s) {
    s = String(s || '');
    if (s === s.toUpperCase()) s = s.toLowerCase();          // "KEIICHIRO ITO" -> "Keiichiro Ito"
    return s.replace(/(^|[\s\-.])([a-z])/g, function (m, a, c) { return a + c.toUpperCase(); });
  }
  function released(date) {
    var m = /^(\d{4})-(\d{2})/.exec(String(date || ''));
    return m ? MONTHS[+m[2] - 1] + ' ' + m[1] : '';
  }
  function setLabel(c) { return c.set.name + ' (' + String(c.set.date || '').slice(0, 4) + ')'; }

  // The Pokemon a card is about: "Dark Charizard" / "Charizard ex" / "Brock's Onix" -> "Charizard" / "Onix".
  function baseName(name) {
    return String(name || '').replace(/^(dark|light|shining|radiant|rocket's|team rocket's|[a-z]+'s|alolan|galarian|hisuian|paldean|mega)\s+/i, '')
      .replace(/\s+(ex|EX|GX|V|VMAX|VSTAR|V-UNION|LV\.X|BREAK|Prime|LEGEND|δ|☆|Star|◇)$/i, '').replace(/\s+(ex|EX|GX|V)$/i, '').trim();
  }
  // How many English cards carry this Pokemon's name, and the very first one (offline index).
  function printings(cards, name) {
    var b = baseName(name);
    if (!b || b.length < 3) return null;
    var re = new RegExp('(^|[\\s&\'])' + b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[\\s&\'-])', 'i'), n = 0, first = null;
    cards.forEach(function (c) {
      if (c.set.lang === 'ja' || !re.test(c.name)) return;   // the fact says "English cards"
      n++;
      if (c.set.date && (!first || c.set.date < first.set.date)) first = c;
    });
    return { base: b, n: n, first: first };
  }

  /* artistCards: index cards the artist drew. Returns {n, since, sinceCard, famous}. */
  function artistRecord(list, current) {
    if (!list || !list.length) return null;
    var dated = list.filter(function (c) { return c.set && c.set.date; }).sort(function (a, b) { return a.set.date < b.set.date ? -1 : 1; });
    var famous = null, curId = current && (current.set.id + '-' + current.localId);
    ICONIC.some(function (id) {
      var f = list.filter(function (c) { return c.set.id + '-' + c.localId === id && id !== curId; })[0];
      if (f) famous = f;
      return !!f;
    });
    return { n: list.length, since: dated[0] ? String(dated[0].set.date).slice(0, 4) : '', first: dated[0] || null, famous: famous };
  }

  function build(card, ix, slab, now, extra) {
    var d = card || {}, set = (ix && ix.set) || {}, facts = [], fun = [], stats = [];
    now = now || new Date(); extra = extra || {};
    function tell(text, big) { if (text) fun.push({ text: text, big: !!big }); }

    // ---- the basics ----
    var rel = released(set.date), year = parseInt(String(set.date || '').slice(0, 4), 10);
    if (rel) facts.push(['Released', rel]);
    if (set.name) facts.push(['Set', set.name]);
    if (ERAS[set.serie]) facts.push(['Era', ERAS[set.serie].replace(' era', '')]);
    if (ix && ix.localId) facts.push(['Number', ix.localId + (set.off ? ' / ' + set.off : '')]);
    if (d.rarity) facts.push(['Rarity', d.rarity]);
    if (d.illustrator) facts.push(['Artist', titleName(d.illustrator)]);
    if (slab && (slab.grader || slab.grade)) facts.unshift(['Graded', (slab.grader || 'Graded') + (slab.grade ? ' ' + slab.grade : '') + (slab.cert ? ' · #' + slab.cert : '')]);

    // ---- the artist ----
    var artist = null;
    if (d.illustrator) {
      var note = ARTISTS[String(d.illustrator).toLowerCase()];
      artist = { name: titleName(d.illustrator), note: note || '', lines: [] };
      var rec = artistRecord(extra.artistCards, ix);
      if (rec && rec.n > 1) {
        var isFirst = rec.first && ix && rec.first.set.id === set.id && rec.first.localId === ix.localId;
        artist.lines.push('Has drawn ' + rec.n + ' English Pokemon cards' + (rec.since ? ', starting in ' + rec.since +
          (isFirst ? ' with this very card' : rec.first ? ' with ' + rec.first.name + ' in ' + rec.first.set.name : '') : ''));
        if (rec.famous) artist.lines.push('Also drew the ' + rec.famous.name + ' from ' + setLabel(rec.famous));
      } else if (rec && rec.n === 1) artist.lines.push('This is the only English card by this artist in the database');
    }

    // ---- selling points ----
    if (year) {
      var age = now.getFullYear() - year;
      if (age >= 2) tell('This card is ' + age + ' years old, printed in ' + year, age >= 15);
    }
    var rarity = String(d.rarity || '').toLowerCase(), rnote = null;
    for (var i = 0; i < RARITY.length; i++) if (RARITY[i][0].test(rarity)) { rnote = RARITY[i][1]; break; }
    if (rnote) tell(rnote, true);
    var num = parseInt(ix && ix.localId, 10);
    if (num && set.off && num > set.off && !/secret/i.test(rnote || '')) tell('Card #' + ix.localId + ' is past the ' + set.off + ' cards on the set list: a secret rare number', true);
    var v = d.variants || {};
    if (v.firstEdition) tell('Also came as 1st Edition: check for the black "Edition 1" stamp beside the art', true);
    if (set.id === 'base1') tell('Base Set "Shadowless" copies have no drop shadow on the right edge of the art box, and they sell for more', true);
    if (SETS[set.id]) tell(SETS[set.id], false);

    var pr = extra.printings;
    if (pr && pr.n > 1) {
      var firstTxt = pr.first && !(pr.first.set.id === set.id && pr.first.localId === (ix && ix.localId)) ? '; the very first was in ' + setLabel(pr.first) : '';
      if (pr.first && pr.first.set.id === set.id && pr.first.localId === (ix && ix.localId)) firstTxt = ', and this is the very first one';
      tell(pr.base + ' has appeared on ' + pr.n + ' different English cards' + firstTxt, false);
    }

    var sp = extra.species;
    if (sp) {
      var genus = (sp.genera || []).filter(function (g) { return g.language && g.language.name === 'en'; })[0];
      var gm = sp.generation && /generation-([ivx]+)/.exec(sp.generation.name), gn = gm ? ROMAN[gm[1]] : null;
      var kind = sp.is_mythical ? 'a Mythical Pokemon' : sp.is_legendary ? 'a Legendary Pokemon' : sp.is_baby ? 'a Baby Pokemon' : '';
      var bits = [];
      if (genus) bits.push('known as the ' + genus.genus.replace(/Pokémon/g, 'Pokemon'));
      if (kind) bits.push(kind);
      if (bits.length) tell((pr && pr.base || ix && ix.name || 'This Pokemon') + ' is ' + bits.join(', ') + (kind ? '' : ''), !!kind);
      if (gn) tell('First appeared in Generation ' + gn + (GEN_GAMES[gn] ? ' (Pokemon ' + GEN_GAMES[gn] + ')' : ''), false);
      if (sp.evolves_from_species && sp.evolves_from_species.name) tell('Evolves from ' + titleName(sp.evolves_from_species.name), false);
    } else {
      var dex = d.dexId && d.dexId[0];
      if (dex) { var g2 = gen(dex); tell('#' + dex + ' in the National Pokedex' + (g2 ? ', first seen in Generation ' + g2 : ''), false); }
    }
    if (d.description) tell('Pokedex text on the card: "' + String(d.description).replace(/\s+/g, ' ').trim() + '"', false);

    if (d.hp) stats.push(['HP', d.hp]);
    if (d.types && d.types.length) stats.push(['Type', d.types.join(' / ')]);
    var big = (d.attacks || []).reduce(function (b, a) { var n = parseInt(a.damage, 10) || 0; return n > (b ? b.n : 0) ? { a: a, n: n } : b; }, null);
    if (big) stats.push(['Best hit', big.a.name + ' ' + big.a.damage]);

    return { facts: facts, artist: artist, fun: fun, stats: stats };
  }

  var api = { build: build, printings: printings, baseName: baseName, released: released };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SellingPoints = api;
})(typeof self !== 'undefined' ? self : this);
