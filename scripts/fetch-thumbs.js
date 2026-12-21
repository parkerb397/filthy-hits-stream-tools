// Dev-only: downloads every card's small image once and keeps a 64x88 RGB copy in one file,
// so the artwork fingerprints can be rebuilt/tuned any time WITHOUT downloading again.
// Output (outside the app, never shipped): <workspace>/tools/card-art-build/thumbs.bin + thumbs-index.json
// Run: node scripts/fetch-thumbs.js   (resumable)
const fs = require('fs'), path = require('path');
const DEV = path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build');
const sharp = require(path.join(DEV, 'node_modules', 'sharp'));
const TW = 64, TH = 88, REC = TW * TH * 3;
const ROOT = path.join(__dirname, '..');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const BIN = path.join(DEV, 'thumbs.bin'), IDX = path.join(DEV, 'thumbs-index.json');
const index = fs.existsSync(IDX) ? JSON.parse(fs.readFileSync(IDX, 'utf8')) : { TW, TH, slots: {}, missing: {} };
let next = Object.keys(index.slots).length;
const fd = fs.openSync(BIN, fs.existsSync(BIN) ? 'r+' : 'w+');

const jobs = [];
// Japanese sets (lang "ja", id "ja-<jid>") live under assets.tcgdex.net/ja/<serie>/<jid>/...
idx.sets.forEach(s => s.cards.forEach(c => jobs.push({ id: s.id + '-' + c[0], has: c[2],
  url: `https://assets.tcgdex.net/${s.lang || 'en'}/${s.serie}/${s.jid || s.id}/${encodeURIComponent(c[0])}/low.webp` })));
const todo = jobs.filter(j => j.has && !(j.id in index.slots) && !(j.id in index.missing));
console.log(jobs.length, 'cards,', todo.length, 'to fetch');

async function get(url) {
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(url);
      if (r.status === 404) return null;
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        return await sharp(buf).flatten({ background: '#808080' }).resize(TW, TH, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
      }
    } catch (e) { /* retry */ }
    await new Promise(r => setTimeout(r, 600 * (t + 1)));
  }
  return 'fail';
}
(async () => {
  let done = 0, failed = 0, t0 = Date.now();
  async function worker() {
    while (todo.length) {
      const j = todo.shift(), px = await get(j.url);
      if (px === 'fail') failed++;
      else if (!px) index.missing[j.id] = 1;
      else { const slot = next++; fs.writeSync(fd, px, 0, REC, slot * REC); index.slots[j.id] = slot; }
      if (++done % 1000 === 0) { fs.writeFileSync(IDX, JSON.stringify(index)); console.log(done, 'done,', todo.length, 'left,', ((Date.now() - t0) / 1000).toFixed(0) + 's'); }
    }
  }
  await Promise.all(Array.from({ length: 40 }, worker));
  fs.writeFileSync(IDX, JSON.stringify(index));
  fs.closeSync(fd);
  console.log('DONE', Object.keys(index.slots).length, 'thumbs,', Object.keys(index.missing).length, 'no image,', failed, 'failed this run');
})().catch(e => { console.error(e); process.exit(1); });
