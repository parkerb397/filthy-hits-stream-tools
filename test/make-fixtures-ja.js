// node test/make-fixtures-ja.js -> adds Japanese card fixtures to test/fixtures/list.json (English fixtures untouched).
// Picks: random Japanese cards from the eras TCGdex has pictures for (Scarlet & Violet, Sword & Shield),
// cards from Japanese "Pokemon Card 151" (same artwork as English MEW 151: the language-twin case),
// and two Japanese slabs. A fixture counts as WRONG in the suite if the English twin is shown.
const fs = require('fs');
const path = require('path');
const idx = require('../data/cards.json');
const dir = path.join(__dirname, 'fixtures');
const listFile = path.join(dir, 'list.json');
let seed = 20261222;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const ja = idx.sets.filter(s => s.lang === 'ja');
const picks = [];
for (const serie of ['SV', 'S']) {
  const sets = ja.filter(s => s.serie === serie && s.off > 40 && s.cards.some(c => c[2]) && !/-P$|プロモ/.test(s.jid));
  for (let i = 0; i < 6; i++) {
    const s = sets[Math.floor(rnd() * sets.length)], w = s.cards.filter(c => c[2]);
    picks.push({ s, c: w[Math.floor(rnd() * w.length)] });
  }
}
const s151 = ja.find(s => s.jid === 'SV2a');
['006', '025', '150', '201'].forEach(n => { const c = s151.cards.find(x => x[0] === n); if (c && c[2]) picks.push({ s: s151, c }); });
const slabs = [['SV2a', '201'], ['SV4a', '330']];

(async () => {
  const list = JSON.parse(fs.readFileSync(listFile, 'utf8')).filter(x => !x.ja);
  async function dl(s, local) {
    const file = `ja_${s.jid}_${local}.png`, out = path.join(dir, file);
    if (!fs.existsSync(out)) {
      const r = await fetch(`https://assets.tcgdex.net/ja/${s.serie}/${s.jid}/${encodeURIComponent(local)}/high.png`);
      if (!r.ok) throw new Error(r.status + ' ' + file);
      fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    }
    return file;
  }
  const seen = {};
  for (const p of picks) {
    const id = p.s.id + '-' + p.c[0];
    if (seen[id]) continue; seen[id] = 1;
    try { list.push({ ja: 1, file: await dl(p.s, p.c[0]), id, name: p.c[1], set: p.s.name }); }
    catch (e) { console.log('skip', e.message); }
  }
  for (const [jid, local] of slabs) {
    const s = ja.find(x => x.jid === jid), c = s && s.cards.find(x => x[0] === local);
    if (!c || !c[2]) { console.log('skip slab', jid, local); continue; }
    const year = (s.date || '').slice(0, 4);
    try {
      list.push({ ja: 1, file: await dl(s, local), id: s.id + '-' + local, name: c[1], set: s.name,
        slab: { color: '#c8102e', lines: [year + ' POKEMON JAPANESE ' + jid.toUpperCase(), 'HOLO', '#' + local, 'GEM MT 10', String(90000000 + Math.floor(rnd() * 9999999))] } });
    } catch (e) { console.log('skip slab', e.message); }
  }
  fs.writeFileSync(listFile, JSON.stringify(list, null, 1));
  console.log(list.filter(x => x.ja).length, 'Japanese fixtures:', list.filter(x => x.ja).map(x => (x.slab ? '[SLAB] ' : '') + x.id).join(' | '));
})();
