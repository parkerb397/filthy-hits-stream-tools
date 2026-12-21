// Builds data/cards.json: every English Pokemon card from TCGdex, compact, for instant on-phone matching.
// Run: node scripts/build-index.js   (re-run when a new set comes out, then git push)
const fs = require('fs');
const path = require('path');
const API = 'https://api.tcgdex.net/v2/en';

async function get(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return r.json();
      if (r.status === 404) return null;
    } catch (e) { /* retry */ }
    await new Promise(r => setTimeout(r, 600 * (i + 1)));
  }
  throw new Error('failed ' + url);
}

(async () => {
  const list = await get(API + '/sets');
  const out = { v: 1, built: new Date().toISOString(), sets: [] };
  let n = 0, i = 0;
  const queue = list.slice();
  async function worker() {
    while (queue.length) {
      const s = queue.shift();
      const d = await get(API + '/sets/' + encodeURIComponent(s.id));
      i++;
      if (!d || !d.cards || !d.cards.length) continue;
      if (d.serie && d.serie.id === 'tcgp') continue;   // Pokemon TCG Pocket = digital-only cards, never on stream
      const cc = d.cardCount || {};
      const serie = (d.serie && d.serie.id) || '';
      // card row: [localId, name, hasImage(1/0)]
      const cards = d.cards.map(c => [c.localId, c.name, c.image ? 1 : 0]);
      n += cards.length;
      out.sets.push({
        id: d.id, name: d.name, off: cc.official || 0, tot: cc.total || 0,
        date: d.releaseDate || '', serie,
        abbr: (d.abbreviation && (d.abbreviation.official || d.abbreviation.normal)) || '',
        cards
      });
      if (i % 25 === 0) console.log('sets', i, '/', list.length);
    }
  }
  await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
  out.sets.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const file = path.join(__dirname, '..', 'data', 'cards.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out));
  console.log('wrote', file, out.sets.length, 'sets', n, 'cards', (fs.statSync(file).size / 1024).toFixed(0) + ' KB');
})().catch(e => { console.error(e); process.exit(1); });
