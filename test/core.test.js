// node test/core.test.js   (live card lookups need internet)
const assert = require('assert');
const Card = require('../lib/card-core.js');
const { Giveaway, namesFromFeed } = require('../lib/giveaway-core.js');
let pass = 0;
const t = async (name, fn) => { await fn(); pass++; console.log('PASS', name); };

(async () => {
  // ---- giveaway rules ----
  await t('adds a buyer', () => { const g = new Giveaway(); assert.ok(g.add('PokeFan22').ok); assert.strictEqual(g.s.entries.length, 1); });
  await t('no duplicates (case, @, spaces)', () => {
    const g = new Giveaway(); g.add('PokeFan22');
    assert.strictEqual(g.add('pokefan22').ok, false);
    assert.strictEqual(g.add('@PokeFan22 ').ok, false);
    assert.strictEqual(g.s.entries.length, 1);
  });
  await t('winner removed and can never re-enter', () => {
    const g = new Giveaway(); g.addMany('a\nb\nc');
    const w = g.removeWinner(1);
    assert.strictEqual(w.name, 'b'); assert.strictEqual(g.s.entries.length, 2);
    const r = g.add('B'); assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, 'already-won');
  });
  await t('feed text: JSON, sheet CSV with header, plain list', () => {
    const { namesFromText } = require('../lib/giveaway-core.js');
    assert.deepStrictEqual(namesFromText('{"buyers":[{"username":"a1"},"b2"]}'), ['a1', 'b2']);
    assert.deepStrictEqual(namesFromText('Order,Buyer,Platform\n1001,pokefan22,eBay\n1002,"@MistyFan",TikTok\n'), ['pokefan22', '@MistyFan']);
    assert.deepStrictEqual(namesFromText('ash\nmisty\n\n'), ['ash', 'misty']);
    assert.deepStrictEqual(namesFromText(''), []);
  });
  await t('previous buyer cannot re-enter after wheel cleared', () => {
    const g = new Giveaway(); g.add('mike'); g.clearWheel();
    assert.strictEqual(g.add('Mike').ok, false);
  });
  await t('feed re-sending same buyers adds nothing new', () => {
    const g = new Giveaway();
    const feed = { buyers: [{ username: 'x1' }, { username: 'x2' }] };
    assert.strictEqual(g.addMany(namesFromFeed(feed), 'feed').added.length, 2);
    assert.strictEqual(g.addMany(namesFromFeed(feed), 'feed').added.length, 0);
  });
  await t('typo removal lets the correct name in', () => {
    const g = new Giveaway(); g.add('jonn'); g.removeEntry('jonn'); assert.ok(g.add('jonn').ok);
  });
  await t('put back undo', () => { const g = new Giveaway(); g.add('z'); g.removeWinner(0); assert.ok(g.putBack('z')); assert.strictEqual(g.s.entries.length, 1); });
  await t('wheel lands exactly on the picked segment (every n up to 60)', () => {
    for (let n = 1; n <= 60; n++) {
      const g = new Giveaway(); for (let i = 0; i < n; i++) g.add('p' + i);
      const seg = Math.PI * 2 / n;
      for (let idx = 0; idx < n; idx++) {
        for (const j of [-0.34, 0, 0.34]) {
          const rot = g.rotationFor(idx, j * seg) + Math.PI * 2 * 6;
          assert.strictEqual(g.indexAt(rot), idx, `n=${n} idx=${idx}`);
        }
      }
    }
  });
  await t('random pick is fair-ish', () => {
    const g = new Giveaway(); for (let i = 0; i < 4; i++) g.add('q' + i);
    const counts = [0, 0, 0, 0]; for (let i = 0; i < 40000; i++) counts[g.randomIndex()]++;
    counts.forEach(c => assert.ok(c > 9000 && c < 11000, String(counts)));
  });

  // ---- OCR text parsing ----
  await t('parse number 025/198', () => assert.deepStrictEqual(Card.parseNumber('Illus. 5ban  025/198 ●'), { number: '25', total: 198 }));
  await t('parse OCR-mangled number 4/1O2', () => assert.deepStrictEqual(Card.parseNumber('4/1O2'), { number: '4', total: 102 }));
  await t('parse promo SWSH050', () => assert.strictEqual(Card.parseNumber('SWSH050').number, 'SWSH50'));
  await t('parse name skips card words', () => assert.strictEqual(Card.parseName('STAGE 2 Evolves from Charmeleon\nCharizard ex 330 HP')[0] !== 'Evolves', true));
  await t('parse name finds Furret', () => assert.ok(Card.parseName('STAGE1 Furret 110 HP').includes('Furret')));

  // ---- live lookups against TCGdex ----
  await t('LIVE: Charizard 4/102 = Base Set', async () => {
    const r = await Card.identify({ names: ['Charizard'], number: '4', total: 102 });
    assert.ok(r && r.card, 'no card'); assert.strictEqual(r.card.id, 'base1-4');
    console.log('   ->', r.card.name, '|', r.card.set.name, '|', r.confidence, '| prices:', JSON.stringify(Card.priceSummary(r.card).tcg.slice(0, 2)));
  });
  await t('LIVE: Furret 136/189 = Darkness Ablaze', async () => {
    const r = await Card.identify({ names: ['Furret'], number: '136', total: 189 });
    assert.strictEqual(r.card.id, 'swsh3-136');
    const p = Card.priceSummary(r.card); assert.ok(p.tcg.length > 0, 'no tcgplayer prices');
  });
  await t('LIVE: name only gives choices', async () => {
    const r = await Card.identify({ names: ['Pikachu'], number: null, total: null });
    assert.strictEqual(r.confidence, 'pick'); assert.ok(r.choices.length > 0);
  });

  console.log(`\nALL ${pass} TESTS PASSED`);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
