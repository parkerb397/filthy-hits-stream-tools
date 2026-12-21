// node test/match.test.js  - offline matcher against noisy, OCR-style text.
const assert = require('assert');
const Card = require('../lib/card-core.js');
Card.loadIndex(require('../data/cards.json'));
let pass = 0;
const t = (name, fn) => { const t0 = Date.now(); fn(); pass++; console.log('PASS', name, '(' + (Date.now() - t0) + 'ms)'); };
const id = r => r.best && Card.cardId(r.best);

t('clean Base Set Charizard', () => {
  const r = Card.matchCard({ nameText: 'STAGE 2 Charizard 120 HP', numText: 'Illus. Mitsuhiro Arita 4/102 ★' });
  assert.strictEqual(id(r), 'base1-4'); assert.strictEqual(r.confidence, 'sure');
});
t('garbled name + misread total still finds 151 Charizard ex SIR', () => {
  const r = Card.matchCard({ nameText: 'STAGE2 Charizcrd ex 330HP', numText: 'MEW EN l99/l65' });
  assert.strictEqual(id(r), 'sv03.5-199'); assert.strictEqual(r.confidence, 'sure');
});
t('number read, name unreadable, set code read -> sure', () => {
  const r = Card.matchCard({ nameText: '~~ ;;', numText: 'G EVS EN 215/203' });
  assert.strictEqual(id(r), 'swsh7-215', JSON.stringify(r.ranked.slice(0, 3).map(x => [Card.cardId(x.card), x.score])));
});
t('one-digit total misread (189 read as 169) with name', () => {
  const r = Card.matchCard({ nameText: 'STAGE1 Furret 110 HP', numText: '136/169' });
  assert.strictEqual(id(r), 'swsh3-136');
});
t('name only, number unreadable -> candidates of that name', () => {
  const r = Card.matchCard({ nameText: 'BASIC Pikachu 60HP', numText: 'xx' });
  assert.ok(r.best && r.best.name === 'Pikachu'); assert.notStrictEqual(r.confidence, 'sure');
});
t('noise text gives no confident match', () => {
  const r = Card.matchCard({ nameText: 'lorem ipsum dolor', numText: 'no digits here' });
  assert.ok(!r.best || r.confidence === 'weak');
});
t('PSA slab label', () => {
  const r = Card.matchSlab('2023 POKEMON MEW EN-151\n#199 CHARIZARD ex\nSPECIAL ILLUSTRATION RARE\nGEM MT 10\n84512345');
  assert.strictEqual(id(r), 'sv03.5-199', JSON.stringify(r.ranked.slice(0, 3).map(x => [Card.cardId(x.card), x.score])));
  // v3.9 on purpose: "GEM MT" is PSA's own wording (PSA's logo is a picture, so the word is often unread) -> PSA.
  assert.strictEqual(r.slab.grader, 'PSA'); assert.strictEqual(r.slab.grade, '10'); assert.strictEqual(r.slab.cert, '84512345');
});
t('CGC slab label with grader', () => {
  const r = Card.matchSlab('CGC Pristine 10\nUmbreon VMAX\nPokemon Evolving Skies 215/203\n2021 4123456789');
  assert.strictEqual(id(r), 'swsh7-215', JSON.stringify(r.ranked.slice(0, 3).map(x => [Card.cardId(x.card), x.score])));
  assert.strictEqual(r.slab.grader, 'CGC'); assert.strictEqual(r.slab.cert, '4123456789');
});
t('typed search', () => {
  const l = Card.typedSearch('charizard', '4/102');
  assert.strictEqual(Card.cardId(l[0]), 'base1-4');
});
t('speed: 200 frames under 3s (well under the ~0.5s a camera read takes)', () => {
  const t0 = Date.now();
  for (let i = 0; i < 200; i++) Card.matchCard({ nameText: 'STAGE2 Charizcrd ex 330HP', numText: 'MEW EN 199/165' });
  assert.ok(Date.now() - t0 < 3000, (Date.now() - t0) + 'ms');
});
console.log(`\nALL ${pass} MATCH TESTS PASSED`);

t('lost slash rebuilt: W4102 -> 4/102', () => {
  const r = Card.matchCard({ nameText: 'STAGE 2 Charizard 120 HP', numText: 'GAMEFREAK CIW4102' });
  assert.strictEqual(id(r), 'base1-4'); assert.strictEqual(r.confidence, 'sure');
});
t('evidence across frames: name from one frame, number from another', () => {
  const ev = new Card.Evidence();
  const a = ev.add(Card.matchCard({ nameText: 'BASIC Pikachu 70HP', numText: 'garbage' }));
  assert.notStrictEqual(a.confidence, 'sure');
  const b = ev.add(Card.matchCard({ nameText: '~~', numText: 'MEW EN 025/165' }));
  assert.strictEqual(id(b), 'sv03.5-025'); assert.strictEqual(b.confidence, 'sure');
});
console.log(`\nALL ${pass} MATCH TESTS PASSED (incl. evidence)`);
t('dropped digit "16/30" for Raichu 16/130 is NOT locked as the 30-card trainer kit', () => {
  const r = Card.matchCard({ nameText: 'Evolves from Pikachu Put Raichu on the Basic', numText: '0W16/30' });
  assert.notStrictEqual(r.confidence, 'sure', 'locked ' + id(r));
  assert.ok(r.ranked.some(x => Card.cardId(x.card) === 'base4-16'), 'real card missing from backups');
});
t('number only (no name, no set code) never locks', () => {
  const r = Card.matchCard({ nameText: '~~', numText: '58/122' });
  assert.notStrictEqual(r.confidence, 'sure');
});
console.log(`\nALL ${pass} MATCH TESTS PASSED (incl. safety)`);
t('stray digit total "84/990" -> Minccino 84/99', () => {
  const r = Card.matchCard({ nameText: 'CT Minccino wo oll', numText: '2012P M WTK84/990O' });
  assert.strictEqual(id(r), 'bw4-84'); assert.strictEqual(r.confidence, 'likely');   // shows after 3 agreeing reads
});
t('slash read as 1: "S1521236" -> Dragonite GX 152/236', () => {
  const r = Card.matchCard({ nameText: '& Dra onite GX 250', numText: 'PLANETAI PGX S1521236 02019P' });
  assert.strictEqual(id(r), 'sm11-152'); assert.strictEqual(r.confidence, 'sure');
});
t('digital-only TCG Pocket cards are not in the index', () => {
  assert.ok(!Card.index().sets.some(s => s.serie === 'tcgp'));
});
console.log(`\nALL ${pass} MATCH TESTS PASSED (incl. parser fixes)`);
t('garbled VMAX read "E1173/198" does not lock a random card (was Shining Fates Yanma)', () => {
  const r = Card.matchCard({ nameText: 'XN VMAX /M 0SS\\VA 3 AX ZIACTagro SS Vir y— | Na So', numText: 'H NOES IP 5KO E1173/198 4 I PVMAX O3P' });
  assert.ok(r.confidence === 'weak' || !r.best, r.confidence + ' ' + id(r));
});
console.log(`\nALL ${pass} MATCH TESTS PASSED (final)`);
