// node test/make-fixtures.js  -> downloads ~30 real card images across every era into test/fixtures/
// and writes test/fixtures/list.json (raw cards + synthetic PSA/CGC/TAG slabs) for the browser suite.
const fs = require('fs');
const path = require('path');
const idx = require('../data/cards.json');
const dir = path.join(__dirname, 'fixtures');
fs.mkdirSync(dir, { recursive: true });

let seed = 20261220;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const wantSeries = ['base', 'gym', 'neo', 'ecard', 'ex', 'dp', 'pl', 'hgss', 'bw', 'xy', 'sm', 'swsh', 'sv'];
const picks = [];
for (const serie of wantSeries) {
  const sets = idx.sets.filter(s => s.serie === serie && s.off > 30 && !/promo|trainer kit|mcdonald/i.test(s.name));
  const n = serie === 'sv' || serie === 'swsh' ? 4 : serie === 'sm' || serie === 'xy' ? 3 : 2;
  for (let i = 0; i < n && sets.length; i++) {
    const s = sets[Math.floor(rnd() * sets.length)];
    const withImg = s.cards.filter(c => c[2]);
    if (!withImg.length) continue;
    const c = withImg[Math.floor(rnd() * withImg.length)];
    picks.push({ serie, set: s, card: c });
  }
}
const SLABS = [
  ['sv', 'sv03.5', '199'], ['swsh', 'swsh7', '215'], ['base', 'base1', '4'], ['sv', 'sv08', '238'],
  ['sm', 'sm12', '236'], ['swsh', 'swsh12.5', 'GG44'], ['xy', 'xy12', '11'], ['neo', 'neo1', '9']
];
function label(kind, s, c) {
  const year = (s.date || '').slice(0, 4), name = c[1].toUpperCase(), num = c[0];
  if (kind === 'PSA') return { color: '#c8102e', lines: [year + ' POKEMON ' + (s.abbr || '').split(':')[0] + ' ' + s.name.toUpperCase(), name, '#' + num + '   HOLO', 'GEM MT 10', String(80000000 + Math.floor(rnd() * 9999999))] };
  if (kind === 'CGC') return { color: '#1d3a7a', lines: ['CGC   PRISTINE 10', c[1], 'Pokemon ' + s.name + ' ' + num + '/' + s.off, year + '   ' + String(4000000000 + Math.floor(rnd() * 99999999))] };
  return { color: '#111111', lines: ['TAG   9.5 MINT', name, s.name.toUpperCase() + '  #' + num, year + '  POKEMON TCG'] };
}
(async () => {
  const list = [];
  async function dl(serie, setId, local) {
    const file = `${serie}_${setId}_${local}.png`;
    const out = path.join(dir, file);
    if (!fs.existsSync(out)) {
      const r = await fetch(`https://assets.tcgdex.net/en/${serie}/${setId}/${encodeURIComponent(local)}/high.png`);
      if (!r.ok) throw new Error(r.status + ' ' + file);
      fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    }
    return file;
  }
  for (const p of picks) {
    try { list.push({ file: await dl(p.serie, p.set.id, p.card[0]), id: p.set.id + '-' + p.card[0], name: p.card[1], set: p.set.name }); }
    catch (e) { console.log('skip', e.message); }
  }
  const kinds = ['PSA', 'CGC', 'TAG'];
  for (let i = 0; i < SLABS.length; i++) {
    const [serie, setId, local] = SLABS[i];
    const s = idx.sets.find(x => x.id === setId), c = s.cards.find(x => x[0] === local);
    try { list.push({ file: await dl(serie, setId, local), id: setId + '-' + local, name: c[1], set: s.name, slab: label(kinds[i % 3], s, c) }); }
    catch (e) { console.log('skip slab', e.message); }
  }
  fs.writeFileSync(path.join(dir, 'list.json'), JSON.stringify(list, null, 1));
  console.log(list.length, 'fixtures:', list.map(x => (x.slab ? '[' + x.slab.lines[0].split(' ')[0] + '] ' : '') + x.id + ' ' + x.name).join(' | '));
})();
