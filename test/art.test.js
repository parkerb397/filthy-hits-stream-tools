// Artwork-matching stress test: each fixture card is degraded like a phone camera would
// (blur, tilt, off-centre crop, lighting, noise) and must come back as the right card, first place.
// Run: node test/art.test.js   (needs sharp from tools/card-art-build, dev only)
const fs = require('fs'), path = require('path');
const sharp = require(path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build', 'node_modules', 'sharp'));
const ArtHash = require('../lib/art-hash.js');
const ROOT = path.join(__dirname, '..');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const buf = fs.readFileSync(path.join(ROOT, 'data', 'art.bin'));
const table = new Uint32Array(buf.buffer, buf.byteOffset, buf.length / 4);
const ids = [], names = []; idx.sets.forEach(s => s.cards.forEach(c => { ids.push(s.id + '-' + c[0]); names.push(c[1]); }));
// v4.0: exactly the phone rule (tools/scanner.js artLook): same name OR the other-language printing, close fingerprint.
const isJa = i => ids[i].startsWith('ja-'), sameArt = (i, j) => (names[i] === names[j] || isJa(i) !== isJa(j)) && ArtHash.between(table, i, j) <= ArtHash.LOCK.reprint;
const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'list.json'), 'utf8')).filter(f => !f.slab);

const MULTI = process.argv.includes('--multi');
const LEVELS = {
  clean: { blur: 0.6, rot: 1, crop: 0.01, bright: 0.95, noise: 4 },
  hard:  { blur: 2.0, rot: 4, crop: 0.035, bright: 0.8, noise: 14 }
};
// Returns the degraded "camera" picture of the card with a bit of background around it,
// plus where the edge finder thinks the card is (off by the crop error).
async function camera(file, L, seed) {
  const meta = await sharp(file).metadata();
  const W = meta.width, H = meta.height;
  let img = sharp(file).removeAlpha().rotate((seed % 2 ? 1 : -1) * L.rot, { background: '#2a2622' }).blur(L.blur).modulate({ brightness: L.bright });
  const rot = await img.png().toBuffer();
  const m2 = await sharp(rot).metadata();
  const dx = Math.round(W * L.crop * ((seed % 3) - 1)), dy = Math.round(H * L.crop * (((seed >> 1) % 3) - 1));
  const left = Math.max(0, Math.round((m2.width - W) / 2) + dx), top = Math.max(0, Math.round((m2.height - H) / 2) + dy);
  const raw = await sharp(rot).ensureAlpha().raw().toBuffer();
  for (let i = 0; i < raw.length; i += 4) { const n = ((i * 2654435761 + seed) % 1000) / 1000 - 0.5; for (let q = 0; q < 3; q++) raw[i + q] = Math.max(0, Math.min(255, raw[i + q] + n * L.noise * 2)); }
  return { raw, w: m2.width, h: m2.height, box: { x: left, y: top, w: W, h: H } };
}
// Same idea as the phone: nudge the crop and the tilt a little, keep the closest match.
function tries(cam, multi) {
  const out = [];
  const shifts = multi ? [-0.03, 0, 0.03] : [0], tilts = multi ? [-3, 0, 3] : [0];
  tilts.forEach(t => shifts.forEach(sx => shifts.forEach(sy => out.push({ t, sx, sy }))));
  return out.map(o => ArtHash.fromFrame(cam.raw, cam.w, cam.h, cam.box, o.sx, o.sy, o.t));
}
(async () => {
  for (const lvl of Object.keys(LEVELS)) {
    let first = 0, top5 = 0, n = 0, locks = 0, wrong = 0; const gaps = [], miss = [];
    for (let k = 0; k < list.length; k++) {
      const f = list[k], file = path.join(__dirname, 'fixtures', f.file);
      const cam = await camera(file, LEVELS[lvl], k + 7);
      const t0 = process.hrtime.bigint();
      const hits = ArtHash.searchMany(table, tries(cam, MULTI), 5);
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      n++;
      const rank = hits.findIndex(h => ids[h.i] === f.id);
      // Phone rule (shared code): close AND clearly ahead of the next DIFFERENT card.
      // Same-art reprints (Base Set vs Base Set 2) count as one group, like the phone does.
      if (hits[0]) {
        const J = ArtHash.judge(table, hits, sameArt), b = J.best;
        if (J.conf === 'sure') {
          locks++;
          const okGroup = ids[b.i] === f.id || J.group.some(h => ids[h.i] === f.id);
          if (!okGroup) { wrong++; miss.push('WRONG LOCK ' + f.id + ' -> ' + ids[b.i]); }
        }
      }
      if (rank === 0) { first++; gaps.push({ d: hits[0].d, gap: hits[1] ? hits[1].d - hits[0].d : 99, ms }); }
      else miss.push(f.id + ' got ' + (hits[0] ? ids[hits[0].i] + ' d=' + hits[0].d : 'nothing') + ' rank=' + rank);
      if (rank >= 0) top5++;
    }
    const g = gaps.map(x => x.gap).sort((a, b) => a - b), d = gaps.map(x => x.d).sort((a, b) => a - b);
    console.log(`[${lvl}${MULTI ? ' multi' : ''}] first ${first}/${n}, top5 ${top5}/${n}, LOCKED ${locks}/${n}, WRONG ${wrong}, dist median ${d[d.length >> 1]} max ${d[d.length - 1]}, gap min ${g[0]} median ${g[g.length >> 1]}, search ms ~${gaps.length ? gaps[0].ms.toFixed(1) : '-'}`);
    miss.forEach(m => console.log('   miss:', m));
  }
})().catch(e => { console.error(e); process.exit(1); });
