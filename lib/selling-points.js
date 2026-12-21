/* Filthy Hits Stream Tools - TALKING POINTS.
 * Turns a card's data into short things to say on an auction stream: why it's special,
 * how old it is, who drew it, what to point at on camera. Only facts from the card data
 * (TCGdex) plus a small hand-checked list of well-known set and artist notes. Nothing invented.
 * Browser: window.SellingPoints. Node: module.exports.
 */
(function (root) {
  'use strict';

  // Rarity -> what it means for a buyer. Matched on the lower-cased TCGdex rarity text.
  var RARITY = [
    [/special illustration rare/, 'Special Illustration Rare: full-art story scene, the top chase tier of its set'],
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

  // Well-known sets (by TCGdex set id). Short and factual.
  var SETS = {
    base1: 'Base Set: the original 1999 English set that started the craze',
    base2: 'Jungle: the second English set ever (1999)',
    base3: 'Fossil: the third English set (1999)',
    base4: 'Base Set 2: the 2000 reprint set of Base and Jungle cards',
    base5: 'Team Rocket: introduced "Dark" Pokemon (2000)',
    gym1: 'Gym Heroes: the first Gym Leader cards (2000)',
    gym2: 'Gym Challenge: the second Gym Leader set (2000)',
    neo1: 'Neo Genesis: the first set with Gen 2 Pokemon (2000)',
    neo4: 'Neo Destiny: home of the Shining Pokemon',
    ecard1: 'Expedition: the first e-Reader era set',
    'sv03.5': '151: the set built around the original 151 Pokemon',
    swsh7: 'Evolving Skies: famous for its alt-art Eeveelutions and dragons',
    sm115: 'Hidden Fates: home of the Shiny Vault',
    'swsh4.5': 'Shining Fates: home of the Shiny Vault',
    cel25: 'Celebrations: the 25th-anniversary set',
    'swsh12.5': 'Crown Zenith: the Sword & Shield finale with the Galarian Gallery'
  };

  // Era by TCGdex series id.
  var ERAS = {
    base: 'Wizards of the Coast era', gym: 'Wizards of the Coast era', neo: 'Wizards of the Coast era', ecard: 'Wizards of the Coast era',
    ex: 'EX era', dp: 'Diamond & Pearl era', pl: 'Platinum era', hgss: 'HeartGold SoulSilver era', bw: 'Black & White era',
    xy: 'XY era', sm: 'Sun & Moon era', swsh: 'Sword & Shield era', sv: 'Scarlet & Violet era', me: 'Mega Evolution era'
  };

  // A few artists everyone in the hobby knows (lower-cased name -> note).
  var ARTISTS = {
    'mitsuhiro arita': 'one of the original TCG artists; he drew the Base Set Charizard',
    'ken sugimori': "Pokemon's original lead character designer",
    'atsuko nishida': 'the original designer of Pikachu',
    'kagemaru himeno': 'one of the original Base Set artists',
    'keiji kinebuchi': 'one of the original Base Set artists',
    'tomokazu komiya': 'known for the wild, one-of-a-kind art of the early sets'
  };

  var GENS = [151, 251, 386, 493, 649, 721, 809, 905, 1025];
  function gen(dex) { for (var i = 0; i < GENS.length; i++) if (dex <= GENS[i]) return i + 1; return null; }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function titleName(s) { return String(s || '').replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }

  /* card: the full TCGdex card (may be null while loading); ix: the offline index card
   * ({name, localId, set:{id,name,off,tot,date,serie}}); slab: {grader, grade, gradeLabel, cert} or null;
   * now: Date (for ages). Returns {lines:[{tag, text, big}], stats:[[label, value]]}. */
  function build(card, ix, slab, now) {
    var d = card || {}, set = (ix && ix.set) || {}, lines = [], stats = [];
    now = now || new Date();
    function add(tag, text, big) { if (text) lines.push({ tag: tag, text: text, big: !!big }); }

    if (slab && (slab.grader || slab.grade)) {
      add('Graded', (slab.grader || 'Graded') + (slab.grade ? ' ' + slab.grade : '') + (slab.gradeLabel ? ' (' + titleName(slab.gradeLabel.toLowerCase()) + ')' : '') +
        (slab.cert ? ', cert ' + slab.cert : ''), true);
    }

    var rarity = String(d.rarity || '').toLowerCase(), rnote = null;
    for (var i = 0; i < RARITY.length; i++) if (RARITY[i][0].test(rarity)) { rnote = RARITY[i][1]; break; }
    if (rnote) add('Rarity', rnote, true);
    else if (d.rarity) add('Rarity', cap(d.rarity), false);

    var num = parseInt(ix && ix.localId, 10);
    if (num && set.off && num > set.off && !/secret/.test(rnote || '')) {
      add('Secret', '#' + ix.localId + ' is past the ' + set.off + ' cards on the set list: a secret rare number', true);
    }

    var v = d.variants || {};
    if (v.firstEdition) add('Look for', 'This card also came as 1st Edition: check for the black "Edition 1" stamp beside the art', true);
    if (set.id === 'base1') add('Look for', 'Base Set "Shadowless" copies have no drop shadow on the right edge of the art box', true);

    var year = parseInt(String(set.date || '').slice(0, 4), 10);
    if (year) {
      var age = now.getFullYear() - year;
      add('Age', 'Printed in ' + year + (age >= 2 ? ': ' + age + ' years old' : ''), age >= 15);
    }
    if (SETS[set.id]) add('Set', SETS[set.id], false);
    else if (set.name) add('Set', set.name + (ERAS[set.serie] ? ', ' + ERAS[set.serie] : ''), false);

    if (d.illustrator) {
      var an = ARTISTS[String(d.illustrator).toLowerCase()];
      add('Artist', 'Art by ' + titleName(d.illustrator) + (an ? ', ' + an : ''), !!an);
    }
    if (d.description) add('Pokedex', '"' + String(d.description).replace(/\s+/g, ' ').trim() + '"', false);
    var dex = d.dexId && d.dexId[0];
    if (dex) { var g = gen(dex); add('Pokemon', '#' + dex + ' in the National Pokedex' + (g ? ' (Gen ' + g + ')' : ''), false); }

    if (d.hp) stats.push(['HP', d.hp]);
    if (d.types && d.types.length) stats.push(['Type', d.types.join(' / ')]);
    var big = (d.attacks || []).reduce(function (b, a) { var n = parseInt(a.damage, 10) || 0; return n > (b ? b.n : 0) ? { a: a, n: n } : b; }, null);
    if (big) stats.push(['Best hit', big.a.name + ' ' + big.a.damage]);
    if (d.stage) stats.push(['Stage', String(d.stage).replace(/(\D)(\d)/, '$1 $2')]);
    if (set.off) stats.push(['Set size', set.off + (set.tot && set.tot > set.off ? ' (+' + (set.tot - set.off) + ' secret)' : '')]);
    return { lines: lines, stats: stats };
  }

  var api = { build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SellingPoints = api;
})(typeof self !== 'undefined' ? self : this);
