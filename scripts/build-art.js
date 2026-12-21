// Builds data/art.bin: two artwork fingerprints per card, in the exact order of data/cards.json.
// Run after build-index.js:  node scripts/build-art.js
// Needs `sharp` (image decoder) from tools/card-art-build (never shipped to the phone).
// Downloads each card's small image once; results are cached so re-runs only fetch new cards.
const fs = require('fs');
const path = require('path');
const sharp = require(path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build', 'node_modules', 'sharp'));
const ArtHash = require('../lib/art-hash.js');

const ROOT = path.join(__dirname, '..');
const CACHE = path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build', 'art-cache.json');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

const jobs = [];
idx.sets.forEach(s => s.cards.forEach(c => jobs.push({ id: s.id + '-' + c[0], has: c[2], url: `https://assets.tcgdex.net/en/${s.serie}/${s.id}/${encodeURIComponent(c[0])}/low.webp` })));

async function fp(url) {
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(url);
      if (r.status === 404) return null;
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        const raw = await sharp(buf).removeAlpha().ensureAlpha().resize(ArtHash.W, ArtHash.H, { fit: 'fill' }).raw().toBuffer();
        return ArtHash.fingerprint(raw, ArtHash.W, ArtHash.H);
      }
    } catch (e) { /* retry */ }
    await new Promise(r => setTimeout(r, 500 * (t + 1)));
  }
  return 'fail';
}

(async () => {
  let done = 0, fetched = 0, missing = 0, failed = 0;
  const todo = jobs.filter(j => j.has && !(j.id in cache));
  console.log(jobs.length, 'cards,', todo.length, 'to fetch');
  let last = Date.now();
  async function worker() {
    while (todo.length) {
      const j = todo.shift();
      const r = await fp(j.url);
      if (r === 'fail') failed++;
      else { cache[j.id] = r ? r.map(x => x.toString(16)).join('.') : null; if (!r) missing++; fetched++; }
      if (++done % 500 === 0) {
        console.log(done, 'fetched,', todo.length, 'left,', ((Date.now() - last) / 1000).toFixed(0) + 's / 500');
        last = Date.now();
        fs.writeFileSync(CACHE, JSON.stringify(cache));
      }
    }
  }
  await Promise.all(Array.from({ length: 32 }, worker));
  fs.writeFileSync(CACHE, JSON.stringify(cache));

  const table = new Uint32Array(jobs.length * 4);
  let have = 0;
  jobs.forEach((j, i) => {
    const v = cache[j.id];
    if (!v) return;
    v.split('.').forEach((h, q) => { table[i * 4 + q] = parseInt(h, 16) >>> 0; });
    have++;
  });
  fs.writeFileSync(path.join(ROOT, 'data', 'art.bin'), Buffer.from(table.buffer));
  fs.writeFileSync(path.join(ROOT, 'data', 'art-meta.json'), JSON.stringify({ built: new Date().toISOString(), cardsBuilt: idx.built, count: jobs.length, withArt: have }));
  console.log('wrote art.bin:', have, 'of', jobs.length, 'cards fingerprinted; no image', missing, '; failed', failed);
})().catch(e => { console.error(e); process.exit(1); });
