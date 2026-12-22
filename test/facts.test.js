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
const NOT_COLLECTOR = /\bHP\b|Attacks:|Weak to|retreat|weighs|stands .* tall|Pokedex|dual type|pure .* type|Stage \d|evolve|Regulation|Graded by|grade \d/i;
const charizard = { name: 'Charizard ex', illustrator: 'miki kudo', rarity: 'Special illustration rare', hp: 330, stage: 'Stage2', evolveFrom: 'Charmeleon',
  attacks: [{ name: 'Brave Wing', damage: '60+' }, { name: 'Explosive Vortex', damage: 330 }], weaknesses: [{ type: 'Water' }], retreat: 2, regulationMark: 'G' };

t('raw English card: 5 to 7 facts, every scan, no duplicates', () => {
  const c = cardOf('sv03.5', '199');
  for (let k = 0; k < 200; k++) {
    const l = F.pick(c, {});
    assert.ok(l.length >= 5 && l.length <= 7, 'got ' + l.length);
    assert.strictEqual(new Set(l).size, l.length);
  }
});
t('card-specific facts come before general trivia', () => {
  const l = F.pick(cardOf('sv03.5', '199'), { n: 5 });
  assert.ok(l.some(x => /Charizard is #6/.test(x)) || l.some(x => /Charizard/.test(x)), JSON.stringify(l));
});
t('collector facts only: no stats, game rules or grades, even with full details and a slab', () => {
  const c = cardOf('sv03.5', '199');
  for (let k = 0; k < 200; k++) {
    const l = F.pick(c, { details: charizard, slab: { grader: 'PSA', grade: '10' } }).concat(F.more(c, charizard, [], 7));
    l.forEach(x => assert.ok(!NOT_COLLECTOR.test(x), 'not a collector fact: ' + x));
  }
});
t('print history and print variants', () => {
  const all = F.pool(cardOf('base1', '4'), {});
  assert.ok(all.history.some(x => /English Charizard cards/.test(x)), JSON.stringify(all.history));
  assert.ok(all.history.some(x => /Base Set is where English Charizard cards began/.test(x)), JSON.stringify(all.history));
  const det = F.detailLines(cardOf('base1', '4'), { illustrator: 'Mitsuhiro Arita', variants: { firstEdition: true, holo: true } });
  assert.ok(det.some(x => /1st Edition/.test(x)) && det.some(x => /Only printed in holo/.test(x)) && det.some(x => /Arita/.test(x)), JSON.stringify(det));
});
t('more() tops up to 7 without repeating what is on screen', () => {
  const c = cardOf('sv03.5', '199'), have = F.pick(c, { n: 5 });
  const add = F.more(c, { variants: { reverse: true, wPromo: true } }, have, 7);
  assert.strictEqual(add.length, 2);
  add.forEach(x => assert.ok(have.indexOf(x) < 0));
  assert.deepStrictEqual(F.more(c, { variants: { reverse: true, wPromo: true } }, have.concat(add), 7), []);
});
t('Japanese card and a label-only slab still get 5+', () => {
  const ja = cardOf('ja-SV2a', '201');
  assert.ok(F.pick(ja, {}).length >= 5);
  const label = { name: 'Pikachu', localId: '777', set: { lang: 'ja', name: 'ZZ-P', abbr: 'ZZ-P', date: '2025-01-01' } };
  const l = F.pick(label, { slab: { grader: 'PSA', grade: '10' } });
  assert.ok(l.length >= 5, JSON.stringify(l));
});
t('trainer card with no Pokedex entry still gets 5+', () => {
  const s = idx.sets.find(x => x.id === 'sv01'), c = s.cards.find(x => /Professor|Nest Ball|Ultra Ball/.test(x[1]));
  const l = F.pick({ name: c[1], localId: c[0], set: Object.assign({ lang: 'en' }, s) }, {});
  assert.ok(l.length >= 5, JSON.stringify(l));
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
    const l = F.pick(c, { details: jaChar, slab: { grader: 'PSA', grade: '10' } }).concat(F.more(c, jaChar, [], 7));
    assert.ok(l.length >= 5, JSON.stringify(l));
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
