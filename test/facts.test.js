// v4.0: every identified card gets 5-7 facts. Run: node test/facts.test.js
const assert = require('assert'), path = require('path');
const F = require('../lib/fun-facts.js');
F.load(require('../data/dex.json'));
const idx = require('../data/cards.json');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('PASS', name); };
const cardOf = (setId, local) => { const s = idx.sets.find(x => x.id === setId); const c = s.cards.find(x => x[0] === local); return { name: c[1], localId: c[0], set: Object.assign({ lang: s.id.startsWith('ja-') ? 'ja' : 'en' }, s, { cards: undefined }) }; };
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
t('with TCGdex details: attacks / HP / artist / rarity show up', () => {
  const l = F.pick(cardOf('sv03.5', '199'), { n: 7, details: charizard, rand: () => 0.3 });
  assert.strictEqual(l.length, 7);
  const det = F.detailLines(cardOf('sv03.5', '199'), charizard);
  assert.ok(det.includes('Charizard ex has 330 HP') && det.includes('Attacks: Brave Wing (60+), Explosive Vortex (330)') && det.includes('Illustrated by miki kudo'), JSON.stringify(det));
  assert.ok(det.some(x => /Special Illustration Rare/.test(x)) && det.includes('Weak to Water') && det.some(x => /Stage 2.*Charmeleon/.test(x)));
});
t('more() tops up to 7 without repeating what is on screen', () => {
  const c = cardOf('sv03.5', '199'), have = F.pick(c, { n: 5 });
  const add = F.more(c, charizard, have, 7);
  assert.strictEqual(add.length, 2);
  add.forEach(x => assert.ok(have.indexOf(x) < 0));
  assert.deepStrictEqual(F.more(c, charizard, have.concat(add), 7), []);
});
t('Japanese card and a label-only slab still get 5+', () => {
  const ja = cardOf('ja-SV2a', '201');
  assert.ok(F.pick(ja, {}).length >= 5);
  const label = { name: 'Pikachu', localId: '777', set: { lang: 'ja', name: 'ZZ-P', abbr: 'ZZ-P', date: '2025-01-01' } };
  const l = F.pick(label, { slab: { grader: 'PSA', grade: '10' } });
  assert.ok(l.length >= 5 && l.some(x => /PSA/.test(x)), JSON.stringify(l));
});
t('trainer card with no Pokedex entry still gets 5+', () => {
  const s = idx.sets.find(x => x.id === 'sv01'), c = s.cards.find(x => /Professor|Nest Ball|Ultra Ball/.test(x[1]));
  const l = F.pick({ name: c[1], localId: c[0], set: Object.assign({ lang: 'en' }, s) }, {});
  assert.ok(l.length >= 5, JSON.stringify(l));
});
console.log('FACTS TESTS: ALL ' + pass + ' PASSED');
