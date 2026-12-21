// Dev-only (v4.0): fills the artwork gaps TCGdex has no image for, from two other free image sources.
//   English  -> pokemontcg.io image CDN (set matched by name, card matched by number)
//   Japanese -> Limitless TCG card scans (tpc/<SET>/<SET>_<n>_R_JP_SM.png)
// Writes into the same thumbs.bin / thumbs-index.json as fetch-thumbs.js (64x88 RGB), then run build-art.js.
// Only the 64x88 thumbnails are kept (outside the app); the phone ships fingerprints, never images.
// Run: node scripts/fetch-thumbs-alt.js [--check] [--limit N]
//   --check  only compares alt-source fingerprints with TCGdex ones on cards that have both (safety check)
const fs = require('fs'), path = require('path');
const DEV = path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build');
const sharp = require(path.join(DEV, 'node_modules', 'sharp'));
const ArtHash = require('../lib/art-hash.js');
const TW = 64, TH = 88, REC = TW * TH * 3;
const ROOT = path.join(__dirname, '..');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const BIN = path.join(DEV, 'thumbs.bin'), IDX = path.join(DEV, 'thumbs-index.json');
const index = JSON.parse(fs.readFileSync(IDX, 'utf8'));
index.alt = index.alt || {};                     // id -> source url (provenance), and tried-and-missing
index.altMiss = index.altMiss || {};
const CHECK = process.argv.includes('--check');
const li = process.argv.indexOf('--limit'), LIMIT = li > 0 ? +process.argv[li + 1] : Infinity;

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getBuf(url, tries = 3) {
  for (let t = 0; t < tries; t++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'FilthyHits-StreamTools-artbuild/1.0' } });
      if (r.status === 404 || r.status === 403) return null;
      if (r.ok) return Buffer.from(await r.arrayBuffer());
    } catch (e) { /* retry */ }
    await sleep(800 * (t + 1));
  }
  return 'fail';
}
async function thumb(buf) {
  return sharp(buf).flatten({ background: '#808080' }).resize(TW, TH, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
}
function fpOf(px) {
  const rgba = new Uint8ClampedArray(TW * TH * 4);
  for (let p = 0; p < TW * TH; p++) { rgba[p * 4] = px[p * 3]; rgba[p * 4 + 1] = px[p * 3 + 1]; rgba[p * 4 + 2] = px[p * 3 + 2]; rgba[p * 4 + 3] = 255; }
  return ArtHash.fingerprint(rgba, TW, TH);
}
function fpDist(a, b) {                          // same measure the matcher uses (two-row table, compare 0 vs 1)
  const W = ArtHash.WORDS, t = new Uint32Array(W * 2);
  for (let q = 0; q < W; q++) { t[q] = a[q]; t[W + q] = b[q]; }
  return ArtHash.between(t, 0, 1);
}
const normNum = s => String(s).toUpperCase().replace(/^([A-Z]*)0+(\d)/, '$1$2');

// ---- English: pokemontcg.io set list + per-set card numbers ----
const norm = s => String(s || '').toLowerCase().replace(/pok[eé]mon/g, '').replace(/[^a-z0-9]/g, '');
const ALIAS = {                                    // tcgdex id -> pokemontcg.io id where the names differ
  '2011bw': 'mcd11', '2012bw': 'mcd12', '2014xy': 'mcd14', '2015xy': 'mcd15', '2016xy': 'mcd16', '2017sm': 'mcd17',
  '2018sm': 'mcd18', '2019sm': 'mcd19', '2021swsh': 'mcd21', '2022swsh': 'mcd22', 'cel25cc': 'cel25c',
  'swsh4.5sv': 'swsh45sv', 'sm7.5': 'sm75', 'sm3.5': 'sm35', 'swsh12.5gg': 'swsh12pt5gg', 'swsh12tg': 'swsh12tg',
  'swsh11tg': 'swsh11tg', 'swsh10tg': 'swsh10tg', 'swsh9tg': 'swsh9tg', 'ex5.5': 'np'
};
let PSETS = null;
async function ptcgSets() {
  if (PSETS) return PSETS;
  const j = JSON.parse((await getBuf('https://api.pokemontcg.io/v2/sets?pageSize=250&select=id,name,total')).toString());
  return (PSETS = j.data);
}
const pcards = {};
async function ptcgCards(pid) {
  if (pcards[pid]) return pcards[pid];
  const out = {};
  for (let page = 1; page < 6; page++) {
    const b = await getBuf(`https://api.pokemontcg.io/v2/cards?q=set.id:${pid}&select=number,images&pageSize=250&page=${page}`);
    if (!b || b === 'fail') break;
    const j = JSON.parse(b.toString());
    j.data.forEach(c => { out[normNum(c.number)] = c.images && c.images.small; });
    if (j.data.length < 250) break;
    await sleep(300);
  }
  return (pcards[pid] = out);
}
async function enUrl(set, localId) {
  const sets = await ptcgSets();
  let pid = ALIAS[set.id];
  if (!pid) { const m = sets.find(s => s.id === set.id) || sets.find(s => norm(s.name) === norm(set.name)); pid = m && m.id; }
  if (!pid) return null;
  const cards = await ptcgCards(pid);
  return cards[normNum(localId)] || null;
}
// ---- Japanese: Limitless scans ----
function jaUrls(set, localId) {
  const n = String(localId).replace(/^0+(?=\d)/, '');
  const codes = [...new Set([set.jid || set.id.replace(/^ja-/, ''), (set.jid || '').replace(/-/g, '')].filter(Boolean))];
  return codes.map(c => `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${c}/${c}_${n}_R_JP_SM.png`);
}
// English promos pokemontcg.io doesn't carry yet: Limitless scans (tpci/<CODE>/<CODE>_<nnn>_R_EN_SM.png)
const EN_LIMITLESS = { mep: 'MEP', svp: 'SVP' };
function enLimitless(set, localId) {
  const code = EN_LIMITLESS[set.id];
  if (!code || !/^\d+$/.test(localId)) return null;
  return `https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/${code}/${code}_${String(+localId).padStart(3, '0')}_R_EN_SM.png`;
}
async function altPixels(set, c) {
  const urls = (set.lang === 'ja') ? jaUrls(set, c[0]) : [await enUrl(set, c[0]), enLimitless(set, c[0])].filter(Boolean);
  for (const u of urls) {
    const b = await getBuf(u);
    if (b && b !== 'fail') return { px: await thumb(b), url: u };
    if (b === 'fail') return 'fail';
  }
  return null;
}

(async () => {
  const all = []; idx.sets.forEach(s => s.cards.forEach(c => all.push({ id: s.id + '-' + c[0], set: s, c })));
  if (CHECK) {                                     // control cards that TCGdex DOES have: are the alt sources the same picture?
    const fd = fs.openSync(BIN, 'r'), ctl = [];
    const pickEn = ['sv03.5-199', 'swsh7-215', 'base1-4', 'sm12-236', 'sv01-246', 'xy12-11'];
    const pickJa = all.filter(x => x.set.lang === 'ja' && index.slots[x.id] != null && /^ja-(SV2a|SV4a|S12a|SV9a|S11a|M2)$/.test(x.set.id)).filter((x, i) => i % 17 === 0).slice(0, 14);
    for (const x of all.filter(x => pickEn.includes(x.id)).concat(pickJa)) {
      const got = await altPixels(x.set, x.c);
      if (!got || got === 'fail') { console.log('CHECK', x.id, 'no alt image'); continue; }
      const own = Buffer.alloc(REC); fs.readSync(fd, own, 0, REC, index.slots[x.id] * REC);
      const d = fpDist(fpOf(own), fpOf(got.px)); ctl.push(d);
      console.log('CHECK', x.id, 'd=' + d);
    }
    ctl.sort((a, b) => a - b);
    console.log('CHECK median d', ctl[ctl.length >> 1], 'max', ctl[ctl.length - 1], '(matcher "same art" <=', ArtHash.LOCK.same + ', reprint <=', ArtHash.LOCK.reprint + ')');
    return;
  }
  const ri = process.argv.indexOf('--retry');      // --retry mep,svp : try those sets again even if they missed before
  if (ri > 0) process.argv[ri + 1].split(',').forEach(s => Object.keys(index.altMiss).forEach(id => { if (id.startsWith(s + '-')) delete index.altMiss[id]; }));
  const todo = all.filter(x => index.slots[x.id] == null && !index.altMiss[x.id]).slice(0, LIMIT);
  console.log(todo.length, 'cards without artwork to try');
  const fd = fs.openSync(BIN, 'r+');
  let next = Object.keys(index.slots).length, done = 0, got = 0, miss = 0, failed = 0, t0 = Date.now();
  const save = () => fs.writeFileSync(IDX, JSON.stringify(index));
  // English first (needs the set list in order), then Japanese in parallel
  async function worker() {
    while (todo.length) {
      const x = todo.shift(), r = await altPixels(x.set, x.c);
      if (r === 'fail') failed++;
      else if (!r) { index.altMiss[x.id] = 1; miss++; }
      else { const slot = next++; fs.writeSync(fd, r.px, 0, REC, slot * REC); index.slots[x.id] = slot; index.alt[x.id] = r.url; got++; }
      if (++done % 500 === 0) { save(); console.log(done, 'done,', got, 'filled,', miss, 'none,', failed, 'failed,', ((Date.now() - t0) / 1000).toFixed(0) + 's'); }
    }
  }
  await ptcgSets();
  await Promise.all(Array.from({ length: 12 }, worker));
  save(); fs.closeSync(fd);
  console.log('DONE filled', got, '| no image anywhere', miss, '| failed (retry later)', failed, '| total thumbs', Object.keys(index.slots).length);
})().catch(e => { console.error(e); process.exit(1); });
