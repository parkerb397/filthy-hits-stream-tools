// v4.0: every identified card gets 5-7 facts. Run: node test/facts.test.js
const assert = require('assert'), path = require('path');
const F = require('../lib/fun-facts.js');
F.load(require('../data/dex.json'));
const idx = require('../data/cards.json');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('PASS', name); };
const cardOf = (setId, local) => { const s = idx.sets.find(x => x.id === setId); const c = s.cards.find(x => x[0] === local); return { name: c[1], localId: c[0], set: Object.assign({ lang: s.id.startsWith('ja-') ? 'ja' : 'en' }, s, { cards: undefined }) }; };
const allCards = [];
idx.sets.forEach(s => { const set = Object.assign({ lang: s.id.startsWith('ja-') ? 'ja' : 'en' }, s, { cards: undefined }); s.cards.forEach(c => allCards.push({ localId: c[0], name: c[1], set })); });
F.loadIndex(allCards);
// Pokedex stats and game rules must never show up as facts.
const NOT_COLLECTOR = /\bHP\b|Attacks:|Weak to|retreat|weighs|stands .* tall|Pokedex|dual type|pure .* type|Stage \d|\bevolves\b|Regulation|Graded by|grade \d/i;
const charizard = { name: 'Charizard ex', illustrator: 'miki kudo', rarity: 'Special illustration rare', hp: 330, stage: 'Stage2', evolveFrom: 'Charmeleon',
  attacks: [{ name: 'Brave Wing', damage: '60+' }, { name: 'Explosive Vortex', damage: 330 }], weaknesses: [{ type: 'Water' }], retreat: 2, regulationMark: 'G' };

const has = (l, re) => assert.ok(l.some(x => re.test(x)), re + ' missing: ' + JSON.stringify(l));
const promoOf = id => { const s = idx.sets.find(x => x.id === id); return F.pick(cardOf(id, s.cards[0][0]), {}); };
t('promos say what kind of promo they are', () => {
  has(promoOf('svp'), /Black Star promo/);
  has(promoOf('2021swsh'), /McDonald's promo/);
  has(promoOf('pop5'), /POP Series card/);
  has(promoOf('ja-SV-P'), /Japanese promo/);
});
t('a regular set card is never called a promo', () => {
  F.pick(cardOf('sv03.5', '199'), {}).forEach(x => assert.ok(!/promo/i.test(x), x));
});
t('strongest points first, built from the card details', () => {
  const l = F.pick(cardOf('sv03.5', '199'), { details: charizard });
  assert.ok(/Special Illustration Rare/.test(l[0]), JSON.stringify(l));
  has(l, /secret rare number/); has(l, /Charizard is one of the most collected/);
  const b = F.pick(cardOf('base1', '4'), { details: { illustrator: 'Mitsuhiro Arita', variants: { firstEdition: true, holo: true } } });
  assert.ok(/1st Edition/.test(b[0]), JSON.stringify(b));
  has(b, /Shadowless/); has(b, /Vintage 1999/);
});
t('slab pop only speaks when PSA returned it', () => {
  has(F.pick(cardOf('base1', '4'), { slab: { grader: 'PSA', pop: { at: 12, higher: 0 } } }), /none higher/);
  F.pick(cardOf('base1', '4'), { slab: { grader: 'PSA' } }).forEach(x => assert.ok(!/higher|PSA's count/.test(x), x));
  F.pick(cardOf('base1', '4'), {}).forEach(x => assert.ok(!/graded/i.test(x), 'raw card read as graded: ' + x));
});
t('every English card: 4 to 5 lines, no price promises or buying pressure', () => {
  const bad = /\$|\bworth\b|\binvest|\bgo up\b|\bbid(s|ding)?\b|\bhurry\b|don't miss|\bbuy now\b/i;
  let n = 0;
  allCards.filter(c => c.set.lang === 'en').forEach(c => {
    const l = F.pick(c, {}); n++;
    assert.ok(l.length >= 4 && l.length <= 5, c.set.id + ' ' + c.localId + ' got ' + l.length);
    l.forEach(x => assert.ok(!bad.test(x) && !NOT_COLLECTOR.test(x), c.set.id + ': ' + x));
  });
  console.log('  checked', n, 'cards');
});
t('every card with a listed artist gets exactly one artist line and still 4 to 5 lines', () => {
  const works = allCards.filter(c => c.set.id === 'sv03.5').slice(0, 30);
  for (const [set, num] of [['sv03.5', '199'], ['sv03.5', '001'], ['base1', '4'], ['ja-SV2a', '201']]) {
    for (const extra of [{}, { artistCards: works }]) {
      const l = F.pick(cardOf(set, num), Object.assign({ details: { illustrator: 'Test Artist', variants: { firstEdition: true, holo: true } } }, extra));
      assert.strictEqual(l.filter(x => /^Art by Test Artist/.test(x)).length, 1, JSON.stringify(l));
      assert.ok(l.length >= 4 && l.length <= 5, JSON.stringify(l));
    }
  }
  assert.ok(/\d+ other cards/.test(F.artistLine('Test Artist', cardOf('base1', '4'), works)));
});
t('Japanese card and a label-only McDonald\'s slab still get points', () => {
  assert.ok(F.pick(cardOf('ja-SV2a', '201'), {}).length >= 2);
  has(F.pick({ name: 'Pikachu', localId: '777', variety: "MCDONALD'S", set: { lang: 'ja', name: 'ZZ-P', abbr: 'ZZ-P', date: '2025-01-01' } }, { slab: {} }), /McDonald's promo/);
});

// v4.1: everything in English
F.loadSets(require('../data/ja-sets-en.json'));
const JP = /[\u3040-\u30ff\u3400-\u9fff]/;
const jaChar = { name: 'リザードンex', rarity: 'Double rare', illustrator: 'PLANETA Mochizuki', hp: 330, stage: 'Stage2', evolveFrom: 'リザード',
  attacks: [{ name: 'ブレイブウイング', damage: 60 }, { name: 'ばくえんのうず', damage: 330 }], description: 'ほのおの ポケモン', weaknesses: [{ type: 'Water' }], retreat: 2 };
t('Japanese card: English name, English set name, no Japanese text in any fact', () => {
  const c = cardOf('ja-SV2a', '006');
  assert.strictEqual(F.englishCardName(c), 'Charizard ex');
  assert.strictEqual(F.setName(c.set), 'Pokemon Card 151');
  for (let k = 0; k < 100; k++) {
    const l = F.pick(c, { details: jaChar, slab: { grader: 'PSA', grade: '10' } });
    assert.ok(l.length >= 2, JSON.stringify(l));
    l.forEach(x => assert.ok(!JP.test(x), 'Japanese text in a fact: ' + x));
  }
  assert.strictEqual(F.rarityNote('Shiny Ultra Rare'), 'A shiny-colored Pokemon');
});
t('every Japanese card in the index gets an English headline or a safe fallback, and an English set name', () => {
  let named = 0, total = 0;
  idx.sets.filter(s => s.id.startsWith('ja-')).forEach(s => s.cards.forEach(c => {
    const card = { name: c[1], localId: c[0], set: Object.assign({ lang: 'ja' }, s, { cards: undefined }) };
    const n = F.englishCardName(card); total++;
    if (n) { named++; assert.ok(!JP.test(n), 'Japanese in headline: ' + n); }
    assert.ok(!JP.test(F.setName(card.set)), 'Japanese set name: ' + F.setName(card.set));
  }));
  console.log('  English headline from the Pokedex for', named, 'of', total, 'Japanese cards (rest: English twin or spelled-out fallback)');
});
t('rarity reads in plain English', () => {
  assert.strictEqual(F.rarityName('Double rare'), 'Double Rare');
  assert.strictEqual(F.rarityName('SAR'), 'Special Art Rare (Special Illustration Rare)');
  assert.strictEqual(F.rarityName('None'), '');
  assert.ok(F.rarityNote('Special Illustration Rare'));
});
console.log('FACTS TESTS: ALL ' + pass + ' PASSED');
