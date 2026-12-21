// Builds data/dex.json: a compact local Pokedex for the on-stream facts (no per-scan network).
// Source: PokeAPI's open data CSVs (github.com/PokeAPI/pokeapi, data/v2/csv). Run: node scripts/build-dex.js
// Row: [dex, englishName, japaneseName (katakana), types, heightDm, weightHg, generation, flags(L=legendary M=mythical B=baby), evolvesFromDex]
const fs = require('fs'), path = require('path');
const BASE = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/';
async function csv(name) {
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error(name + ' ' + r.status);
  const lines = (await r.text()).trim().split(/\r?\n/);
  const head = lines.shift().split(',');
  return lines.map(l => {
    const cells = []; let cur = '', q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { cells.push(cur); cur = ''; } else cur += ch; }
    cells.push(cur);
    const o = {}; head.forEach((h, i) => o[h] = cells[i]); return o;
  });
}
(async () => {
  const [species, pokemon, ptypes, types, names] = await Promise.all(['pokemon_species.csv', 'pokemon.csv', 'pokemon_types.csv', 'types.csv', 'pokemon_species_names.csv'].map(csv));
  const typeName = {}; types.forEach(t => typeName[t.id] = t.identifier);
  const en = {}, ja = {};
  names.forEach(n => { if (n.local_language_id === '9') en[n.pokemon_species_id] = n.name; if (n.local_language_id === '1') ja[n.pokemon_species_id] = n.name; });
  const def = {}; pokemon.forEach(p => { if (p.is_default === '1') def[p.species_id] = p; });
  const tmap = {}; ptypes.forEach(t => { (tmap[t.pokemon_id] = tmap[t.pokemon_id] || []).push([+t.slot, typeName[t.type_id]]); });
  const rows = species.filter(s => +s.id <= 1025).sort((a, b) => a.id - b.id).map(s => {
    const p = def[s.id] || {};
    const ty = (tmap[p.id] || []).sort((a, b) => a[0] - b[0]).map(x => x[1].charAt(0).toUpperCase() + x[1].slice(1)).join('/');
    const flags = (s.is_legendary === '1' ? 'L' : '') + (s.is_mythical === '1' ? 'M' : '') + (s.is_baby === '1' ? 'B' : '');
    return [+s.id, en[s.id] || s.identifier, ja[s.id] || '', ty, +p.height || 0, +p.weight || 0, +s.generation_id, flags, s.evolves_from_species_id ? +s.evolves_from_species_id : 0];
  });
  const out = { v: 1, built: new Date().toISOString(), src: 'PokeAPI CSV', rows };
  fs.writeFileSync(path.join(__dirname, '..', 'data', 'dex.json'), JSON.stringify(out));
  console.log('dex rows', rows.length, 'bytes', JSON.stringify(out).length, 'sample', JSON.stringify(rows[24]));
})().catch(e => { console.error(e); process.exit(1); });
