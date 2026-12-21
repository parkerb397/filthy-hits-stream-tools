// Builds data/ja-sets-en.json: English names for Japanese sets, keyed by UPPERCASE set code (SV2A -> "Pokemon Card 151").
// Source: Limitless TCG's translated Japanese set list (https://limitlesstcg.com/cards/jp), saved as page text.
// Run: node scripts/build-ja-set-names.js <saved-page-text.txt>
// Then reports how many Japanese sets in data/cards.json got an English name.
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('usage: node scripts/build-ja-set-names.js <limitless-jp-page.txt>'); process.exit(1); }
const lines = fs.readFileSync(src, 'utf8').split(/\r?\n/).map(s => s.trim());
const DATE = /^\d{2} [A-Z][a-z]{2} \d{2}$/;
const out = {};
for (let i = 0; i < lines.length - 2; i++) {
  const m = /^(.+?) ([A-Za-z0-9]{2,8})$/.exec(lines[i]);
  if (!m) continue;
  const next = lines[i + 1], after = lines[i + 2];
  // a set row is followed by its date (or a blank line for promo sets) and then a card count line
  const ok = (DATE.test(next) && /^\d+ /.test(after)) || (next === '' && /^\d+ [\d.]+%$/.test(after));
  if (!ok) continue;
  const name = m[1].replace(/Pokémon/g, 'Pokemon').replace(/–/g, '-');
  out[m[2].toUpperCase()] = name;
}
// Older Japanese sets Limitless doesn't list, by their well-known English names. Only certain ones go here:
// anything missing shows as "Japanese set <CODE>" on the phone rather than a guessed name.
const MANUAL = {
  'M-P': 'Mega Promotional Cards', 'SV-P': 'Scarlet & Violet Promotional Cards',
  PMCG1: 'Expansion Pack (Japanese Base Set)', PMCG2: 'Pokemon Jungle', PMCG3: 'Mystery of the Fossils',
  PMCG4: 'Rocket Gang', PMCG5: "Leaders' Stadium", PMCG6: 'Challenge from the Darkness',
  NEO1: 'Gold, Silver, to a New World...', NEO2: 'Crossing the Ruins...', NEO3: 'Awakening Legends', NEO4: 'Darkness, and to Light...',
  E1: 'Base Expansion Pack (e-Card)', E2: 'The Town on No Map', E3: 'Wind from the Sea', E4: 'Split Earth', E5: 'Mysterious Mountains',
  VS1: 'Pokemon VS', WEB1: 'Pokemon Web'
};
Object.keys(MANUAL).forEach(k => { if (!out[k]) out[k] = MANUAL[k]; });
const file = path.join(__dirname, '..', 'data', 'ja-sets-en.json');
fs.writeFileSync(file, JSON.stringify(out, null, 0));
const cards = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'cards.json'), 'utf8'));
const ja = cards.sets.filter(s => s.lang === 'ja');
const hit = ja.filter(s => out[s.abbr]);
const cardsHit = hit.reduce((n, s) => n + s.cards.length, 0), cardsAll = ja.reduce((n, s) => n + s.cards.length, 0);
console.log('names:', Object.keys(out).length, '| ja sets named:', hit.length + '/' + ja.length, '| ja cards covered:', cardsHit + '/' + cardsAll);
console.log('unnamed (newest first, sample):', ja.filter(s => !out[s.abbr]).slice(0, 25).map(s => s.abbr + ' ' + s.date).join(', '));
