// Adds every JAPANESE Pokemon card from TCGdex to data/cards.json, AFTER the English sets.
// English rows are left exactly as they are (same order), so English matching doesn't shift.
// Run after build-index.js:  node scripts/build-index-ja.js   then fetch-thumbs.js and build-art.js
// Japanese sets get id "ja-<TCGdex id>" (e.g. ja-SV2a) so they never collide with English ids
// (neo1 exists in both), lang:"ja", and their printed set code (SV2A, S12A, SM11B...) as abbr.
const fs = require('fs');
const path = require('path');
const API = 'https://api.tcgdex.net/v2/ja';
const FILE = path.join(__dirname, '..', 'data', 'cards.json');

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
  const out = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  out.sets = out.sets.filter(s => s.lang !== 'ja');              // re-runnable
  const en = out.sets.length;
  const list = await get(API + '/sets');
  const queue = list.filter(s => !/^CS/.test(s.id));             // CS* = 15 copies of one deck list in TCGdex, not real sets
  const ja = []; let n = 0, i = 0;
  async function worker() {
    while (queue.length) {
      const s = queue.shift();
      const d = await get(API + '/sets/' + encodeURIComponent(s.id));
      i++;
      if (!d || !d.cards || !d.cards.length) continue;
      const cc = d.cardCount || {};
      const cards = d.cards.map(c => [c.localId, c.name, c.image ? 1 : 0]);
      n += cards.length;
      ja.push({
        id: 'ja-' + d.id, jid: d.id, lang: 'ja', name: d.name, off: cc.official || 0, tot: cc.total || 0,
        date: d.releaseDate || '', serie: (d.serie && d.serie.id) || '', abbr: d.id.toUpperCase(), cards
      });
      if (i % 25 === 0) console.log('ja sets', i);
    }
  }
  await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
  ja.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  out.sets = out.sets.concat(ja);
  out.jaBuilt = new Date().toISOString();
  fs.writeFileSync(FILE, JSON.stringify(out));
  console.log('wrote', FILE, en, 'English sets +', ja.length, 'Japanese sets,', n, 'Japanese cards,', (fs.statSync(FILE).size / 1024).toFixed(0) + ' KB');
})().catch(e => { console.error(e); process.exit(1); });
