// A card is only shown when its edges are really there. Run: node test/outline.test.js [--v]
// Uses the same "held up to the phone" frames as real.test.js, plus cluttered frames with NO card.
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, 'real.test.js'), 'utf8');
const helpers = src.slice(0, src.indexOf('function oldSearch'));
const H = new Function('require', '__dirname', 'process', helpers + '\nreturn { ArtHash, table, ids, list, rng, loadRaw, makeFrame, sameArt, FW, FH, guide, sharp, FIXDIR };')(require, __dirname, process);
const { ArtHash, table, ids, list, rng, loadRaw, makeFrame, sameArt, FW, FH, guide, sharp } = H;

// No card in view: room clutter (boxes, shelves, screens, posters) behind a soft lens.
async function clutter(r) {
  const W = FW, Hh = FH, buf = Buffer.alloc(W * Hh * 3);
  const rect = (x0, y0, w, h, c) => { for (let y = Math.max(0, y0 | 0); y < Math.min(Hh, y0 + h); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(W, x0 + w); x++) for (let q = 0; q < 3; q++) buf[(y * W + x) * 3 + q] = c[q]; };
  const col = () => [r() * 255, r() * 255, r() * 255];
  rect(0, 0, W, Hh, col());
  const n = 8 + (r() * 60 | 0);
  for (let i = 0; i < n; i++) rect(r() * W - 20, r() * Hh - 20, 4 + r() * r() * W, 4 + r() * r() * Hh, col());
  for (let i = 0; i < W * Hh * 3; i++) buf[i] = Math.max(0, Math.min(255, buf[i] + (r() - 0.5) * 30));
  const out = await sharp(buf, { raw: { width: W, height: Hh, channels: 3 } }).blur(0.6 + r() * 1.5).ensureAlpha().raw().toBuffer();
  return out;
}
const look = raw => { const res = ArtHash.scanFrame(table, raw, FW, FH, guide); return { res, sides: ArtHash.outline(raw, FW, FH, res.box), J: ArtHash.judge(table, res.hits, sameArt) }; };

(async () => {
  const cards = [];
  for (const f of list) cards.push(await loadRaw(path.join(__dirname, H.FIXDIR, f.file)));
  let n = 0, seen = 0, matched = 0, matchedSeen = 0;
  for (let k = 0; k < list.length; k++) for (let v = 0; v < 2; v++) {
    const r = rng(1000 * k + v + 1);
    const fr = await makeFrame(cards[k], null, r, false);
    const a = look(fr.raw); n++; if (a.sides >= 3) seen++;
    if (a.J.conf !== 'none' && a.J.conf !== 'weak') { matched++; if (a.sides >= 3 || a.J.instant) matchedSeen++; }
  }
  const EMPTY = 200; let ghost = 0;
  const hist = [0, 0, 0, 0, 0];
  for (let q = 0; q < EMPTY; q++) {
    const r = rng(9000 + q);
    const raw = q % 4 ? await clutter(r) : (await makeFrame(null, null, r, false)).raw;
    const a = look(raw); hist[a.sides]++; if (a.sides >= 3) ghost++;
  }
  console.log(`held-up cards: edges seen ${seen}/${n}; art matches that still show ${matchedSeen}/${matched}`);
  console.log(`no-card frames passing the edge check: ${ghost}/${EMPTY}  (sides found 0..4: ${hist.join(' ')})`);
  assert.ok(matchedSeen / matched >= 0.9, 'edge check rejects too many real cards');
  assert.ok(ghost / EMPTY <= 0.1, 'edge check lets too many empty frames through');
  console.log('OUTLINE TESTS PASSED');
})().catch(e => { console.error(e.message || e); process.exit(1); });
