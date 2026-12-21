// v4.0: fixtures for cards whose artwork came from the backfill (scripts/fetch-thumbs-alt.js), so the
// real-phone stress test can prove those cards lock now. Writes test/fixtures-alt/*.png + list.json.
// Run: node test/make-fixtures-alt.js   then   node test/real.test.js --dir fixtures-alt
const fs = require('fs'), path = require('path');
const DEV = path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build');
const sharp = require(path.join(DEV, 'node_modules', 'sharp'));
const idx = JSON.parse(fs.readFileSync(path.join(DEV, 'thumbs-index.json'), 'utf8'));
const cards = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'cards.json'), 'utf8'));
const OUT = path.join(__dirname, 'fixtures-alt');
fs.mkdirSync(OUT, { recursive: true });
const name = {}; cards.sets.forEach(s => s.cards.forEach(c => { name[s.id + '-' + c[0]] = c[1]; }));
// a spread of sets: 2 cards each, picked by a fixed stride so the run is repeatable
const WANT = ['ja-M2a', 'ja-S8b', 'ja-SM12a', 'ja-M6a', 'ja-SV11B', 'ja-SV11W', 'ja-MC', 'ja-M-P',
  'swsh12.5gg', 'swsh9tg', 'swsh4.5sv', 'mep'];
(async () => {
  const list = [];
  for (const set of WANT) {
    const ids = Object.keys(idx.alt).filter(id => id.startsWith(set + '-') && /^[^-]+$/.test(id.slice(set.length + 1)));
    for (const id of [ids[Math.floor(ids.length * 0.3)], ids[Math.floor(ids.length * 0.8)]].filter(Boolean)) {
      const r = await fetch(idx.alt[id]);
      if (!r.ok) { console.log('skip', id, r.status); continue; }
      const file = id.replace(/[^\w.-]/g, '_') + '.png';
      await sharp(Buffer.from(await r.arrayBuffer())).flatten({ background: '#808080' }).resize(400, 558, { fit: 'fill' }).png().toFile(path.join(OUT, file));
      list.push({ file, id, name: name[id], ja: id.startsWith('ja-') });
    }
  }
  fs.writeFileSync(path.join(OUT, 'list.json'), JSON.stringify(list, null, 1));
  console.log('wrote', list.length, 'alt fixtures');
})().catch(e => { console.error(e); process.exit(1); });
