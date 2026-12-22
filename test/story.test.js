// Card story check against LIVE data (TCGdex + PokeAPI). Run: node test/story.test.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const SP = require('../lib/selling-points.js');
const idx = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'cards.json'), 'utf8'));
const cards = [], byId = {};
idx.sets.forEach(s => s.cards.forEach(c => { const o = { localId: c[0], name: c[1], set: { id: s.id, name: s.name, off: s.off, tot: s.tot, date: s.date, serie: s.serie, lang: s.lang } }; cards.push(o); byId[s.id + '-' + c[0]] = o; }));
const j = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });

(async () => {
  for (const id of process.argv.slice(2).length ? process.argv.slice(2) : ['base1-4', 'sv03.5-199', 'swsh7-215']) {
    const ix = byId[id], d = await j('https://api.tcgdex.net/v2/en/cards/' + id);
    const extra = { printings: SP.printings(cards, ix.name) };
    extra.artistCards = (await j('https://api.tcgdex.net/v2/en/illustrators/' + encodeURIComponent(d.illustrator))).cards.map(x => byId[x.id]).filter(Boolean);
    if (d.dexId) extra.species = await j('https://pokeapi.co/api/v2/pokemon-species/' + d.dexId[0]);
    const s = SP.build(d, ix, null, new Date('2026-12-20'), extra);
    console.log('\n=== ' + id + ' ' + ix.name);
    s.facts.forEach(f => console.log('  ' + f[0] + ': ' + f[1]));
    if (s.artist) console.log('  ARTIST ' + s.artist.name + (s.artist.note ? ' - ' + s.artist.note : '') + '\n    ' + s.artist.lines.join('\n    '));
    s.fun.forEach(f => console.log('  * ' + (f.big ? '[big] ' : '') + f.text));
    assert(s.facts.some(f => f[0] === 'Released'), 'release date');
    assert(s.facts.some(f => f[0] === 'Set'), 'set');
    assert(s.artist && s.artist.lines.length, 'artist record');
    assert(s.fun.length >= 3, 'fun facts');
    assert(!s.fun.some(f => /[\u3040-\u30ff\u4e00-\u9fff]/.test(f.text)), 'no Japanese text in facts');
  }
  console.log('\nstory checks passed');
})().catch(e => { console.error(e); process.exit(1); });
