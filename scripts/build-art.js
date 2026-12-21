// Builds data/art.bin: one 12-word artwork fingerprint per card, in the exact order of data/cards.json.
// Run after build-index.js and scripts/fetch-thumbs.js:  node scripts/build-art.js
// Reads the cached 64x88 thumbnails (no downloading here), so tuning the fingerprint is instant.
const fs = require('fs'), path = require('path');
const ArtHash = require('../lib/art-hash.js');
const DEV = path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build');
const ROOT = path.join(__dirname, '..');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const tindex = JSON.parse(fs.readFileSync(path.join(DEV, 'thumbs-index.json'), 'utf8'));
const TW = tindex.TW, TH = tindex.TH, REC = TW * TH * 3;
const thumbs = fs.readFileSync(path.join(DEV, 'thumbs.bin'));

const ids = []; idx.sets.forEach(s => s.cards.forEach(c => ids.push(s.id + '-' + c[0])));
const WD = ArtHash.WORDS, table = new Uint32Array(ids.length * WD), rgba = new Uint8ClampedArray(TW * TH * 4);
let have = 0;
ids.forEach((id, i) => {
  const slot = tindex.slots[id];
  if (slot == null) return;
  const o = slot * REC;
  for (let p = 0; p < TW * TH; p++) { rgba[p * 4] = thumbs[o + p * 3]; rgba[p * 4 + 1] = thumbs[o + p * 3 + 1]; rgba[p * 4 + 2] = thumbs[o + p * 3 + 2]; rgba[p * 4 + 3] = 255; }
  const fp = ArtHash.fingerprint(rgba, TW, TH);
  if (!fp[0] && !fp[1]) fp[0] = 1;                        // all-zero means "no image"
  for (let q = 0; q < WD; q++) table[i * WD + q] = fp[q];
  have++;
});
fs.writeFileSync(path.join(ROOT, 'data', 'art.bin'), Buffer.from(table.buffer));
fs.writeFileSync(path.join(ROOT, 'data', 'art-meta.json'), JSON.stringify({ built: new Date().toISOString(), cardsBuilt: idx.built, count: ids.length, withArt: have, words: WD, v: 2 }));
console.log('wrote art.bin:', have, 'of', ids.length, 'cards fingerprinted,', (table.byteLength / 1024).toFixed(0), 'KB');
