// REAL-PHONE stress test for the artwork matcher.
// Each fixture card is "held up to the camera" the way people actually do it:
//  - smaller or bigger than the on-screen frame, off-centre, tilted, slightly turned (perspective)
//  - thumb on the corner, glare spot, warm/cool light, blur, noise, JPEG
//  - a cluttered, out-of-focus desk behind it (sometimes other cards)
// Plus NO-CARD frames (desk, hand) that must never lock.
// It compares the OLD search (nudges around the frame) with the NEW one (ArtHash.scanFrame).
// Run: node test/real.test.js [--n 3]
const fs = require('fs'), path = require('path');
let sharp;
try { sharp = require(path.join(__dirname, '..', 'tools', 'card-art-build', 'node_modules', 'sharp')); }
catch (e) { sharp = require(path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build', 'node_modules', 'sharp')); }
const ArtHash = require('../lib/art-hash.js');
const argD = process.argv.indexOf('--dir'), FIXDIR = argD > 0 ? process.argv[argD + 1] : 'fixtures';   // v4.0: --dir fixtures-alt
const ROOT = path.join(__dirname, '..');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const buf = fs.readFileSync(path.join(ROOT, 'data', 'art.bin'));
const table = new Uint32Array(buf.buffer, buf.byteOffset, buf.length / 4);
const ids = [], names = []; idx.sets.forEach(s => s.cards.forEach(c => { ids.push(s.id + '-' + c[0]); names.push(c[1]); }));
// Same as the phone: a reprint of the same art (same name, close fingerprint) is one group, not a rival.
// v4.0: exactly the phone rule (tools/scanner.js artLook): same name OR the other-language printing, close fingerprint.
const isJa = i => ids[i].startsWith('ja-'), sameArt = (i, j) => (names[i] === names[j] || isJa(i) !== isJa(j)) && ArtHash.between(table, i, j) <= ArtHash.LOCK.reprint;
const list = JSON.parse(fs.readFileSync(path.join(__dirname, FIXDIR, 'list.json'), 'utf8')).filter(f => !f.slab);
const argN = process.argv.indexOf('--n'), PER = argN > 0 ? +process.argv[argN + 1] : 3;

function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// The frame the phone hands the matcher: the on-screen guide plus a 12% margin, ~250 px wide.
const GW = 200, GH = Math.round(GW * 88 / 63), M = 0.12;
const FW = Math.round(GW * (1 + 2 * M)), FH = Math.round(GH * (1 + 2 * M)), SS = 2;
const guide = { x: GW * M, y: GH * M, w: GW, h: GH };

async function loadRaw(file, resize) {
  let s = sharp(file).removeAlpha();
  if (resize) s = s.resize(resize.w, resize.h, { fit: 'cover' }).blur(resize.blur || 0.3);
  const { data, info } = await s.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { d: data, w: info.width, h: info.height };
}
function homography(src, dst) {           // maps src points onto dst points
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k <= 8; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((row, i) => row[8] / row[i]).concat([1]);
}
function bil(img, x, y, q) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const X0 = Math.max(0, Math.min(img.w - 1, x0)), X1 = Math.max(0, Math.min(img.w - 1, x0 + 1));
  const Y0 = Math.max(0, Math.min(img.h - 1, y0)), Y1 = Math.max(0, Math.min(img.h - 1, y0 + 1));
  const d = img.d, a = d[(Y0 * img.w + X0) * 4 + q], b = d[(Y0 * img.w + X1) * 4 + q], c = d[(Y1 * img.w + X0) * 4 + q], e = d[(Y1 * img.w + X1) * 4 + q];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
}

async function makeFrame(card, bgCard, r, hard) {
  const W = FW * SS, H = FH * SS, F = new Float32Array(W * H * 3);
  // background: out-of-focus desk, sometimes another card lying there
  const base = [40 + r() * 80, 30 + r() * 60, 25 + r() * 50];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = 0.75 + 0.5 * (x / W) * (r() < 0.5 ? 1 : 1), o = (y * W + x) * 3;
    for (let q = 0; q < 3; q++) F[o + q] = base[q] * g;
  }
  if (bgCard) {
    const ox = (r() - 0.5) * W * 0.6, oy = (r() - 0.5) * H * 0.6;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = x - ox, sy = y - oy;
      if (sx < 0 || sy < 0 || sx >= bgCard.w || sy >= bgCard.h) continue;
      const o = (y * W + x) * 3;
      for (let q = 0; q < 3; q++) F[o + q] = bil(bgCard, sx, sy, q) * 0.8;
    }
  }
  let place = null;
  if (card) {
    const s = 0.62 + r() * 0.42;                        // card size vs the frame
    const cw = GW * SS * s, ch = cw * 88 / 63;
    const cx = (guide.x + GW / 2 + (r() - 0.5) * 2 * 0.08 * GW) * SS, cy = (guide.y + GH / 2 + (r() - 0.5) * 2 * 0.08 * GH) * SS;
    const rot = (r() - 0.5) * 2 * (hard ? 9 : 6) * Math.PI / 180, j = (hard ? 0.045 : 0.03) * cw;
    const dst = [[-cw / 2, -ch / 2], [cw / 2, -ch / 2], [cw / 2, ch / 2], [-cw / 2, ch / 2]].map(([u, v]) => [
      cx + u * Math.cos(rot) - v * Math.sin(rot) + (r() - 0.5) * 2 * j, cy + u * Math.sin(rot) + v * Math.cos(rot) + (r() - 0.5) * 2 * j]);
    const src = [[0, 0], [card.w, 0], [card.w, card.h], [0, card.h]];
    const Hm = homography(dst, src);                    // frame pixel -> card pixel
    const gx = r(), gy = 0.15 + r() * 0.35, glare = r() < (hard ? 0.7 : 0.45), gs = 0.12 + r() * 0.12;
    const xs = dst.map(p => p[0]), ys = dst.map(p => p[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.ceil(Math.max(...ys))); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(W, Math.ceil(Math.max(...xs))); x++) {
        const z = Hm[6] * x + Hm[7] * y + 1, u = (Hm[0] * x + Hm[1] * y + Hm[2]) / z, v = (Hm[3] * x + Hm[4] * y + Hm[5]) / z;
        if (u < 0 || v < 0 || u >= card.w || v >= card.h) continue;
        const o = (y * W + x) * 3;
        let gl = 0;
        if (glare) { const dx = u / card.w - gx, dy = v / card.h - gy; gl = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / gs) * 0.6; }
        for (let q = 0; q < 3; q++) F[o + q] = bil(card, u, v, q) * (1 - gl) + 255 * gl;
      }
    // thumb holding a bottom corner
    if (r() < 0.6) {
      const c = dst[r() < 0.5 ? 2 : 3], rad = cw * (0.13 + r() * 0.08);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const dx = (x - c[0]) / rad, dy = (y - c[1]) / (rad * 1.3);
        if (dx * dx + dy * dy < 1) { const o = (y * W + x) * 3; F[o] = 205; F[o + 1] = 150; F[o + 2] = 120; }
      }
    }
    place = { s };
  } else if (r() < 0.6) {                              // empty frame with a hand in it
    const cx = r() * W, cy = r() * H, rad = W * 0.25;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (x - cx) / rad, dy = (y - cy) / (rad * 1.6);
      if (dx * dx + dy * dy < 1) { const o = (y * W + x) * 3; F[o] = 205; F[o + 1] = 150; F[o + 2] = 120; }
    }
  }
  // light: brightness, colour cast, noise
  const br = hard ? 0.62 + r() * 0.5 : 0.75 + r() * 0.4, cast = [1 + (r() - 0.5) * 0.18, 1, 1 + (r() - 0.5) * 0.18];
  const out = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) for (let q = 0; q < 3; q++) {
    const n = (r() - 0.5) * (hard ? 26 : 14);
    out[i * 3 + q] = Math.max(0, Math.min(255, F[i * 3 + q] * br * cast[q] + n));
  }
  const blur = hard ? 0.9 + r() * 1.8 : 0.4 + r() * 1.0;
  const jpg = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).resize(FW, FH).blur(blur).jpeg({ quality: 70 }).toBuffer();
  const { data } = await sharp(jpg).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { raw: data, place };
}

function oldSearch(raw) {
  const fps = [];
  [-3, 0, 3].forEach(t => [-0.03, 0, 0.03].forEach(sx => [-0.03, 0, 0.03].forEach(sy => fps.push(ArtHash.fromFrame(raw, FW, FH, guide, sx, sy, t)))));
  return ArtHash.searchMany(table, fps, 8);
}
const CAL = { right: [], wrong: [] };
const LIK = { right: 0, wrong: 0, empty: 0 };
function verdict(hits) {              // the phone's lock rule (shared code): close AND clearly ahead of any different card
  const J = ArtHash.judge(table, hits, sameArt);
  if (!J.best) return { lock: false };
  return { lock: J.conf === 'sure', b: J.best, same: h => J.group.indexOf(h) >= 0, J };
}

(async () => {
  const cards = [];
  for (const f of list) cards.push(await loadRaw(path.join(__dirname, FIXDIR, f.file)));
  for (const hard of [false, true]) {
    const R = { old: { lock: 0, wrong: 0, first: 0 }, new: { lock: 0, wrong: 0, first: 0, ms: [], tries: [] } };
    let n = 0, negLocks = { old: 0, new: 0 }; const notes = [];
    for (let k = 0; k < list.length; k++) for (let v = 0; v < PER; v++) {
      const r = rng(1000 * k + v + (hard ? 77 : 1));
      const bg = r() < 0.5 ? await loadRaw(path.join(__dirname, FIXDIR, list[(k + 5 + v) % list.length].file), { w: Math.round(FW * SS * 0.9), h: Math.round(FH * SS * 0.9), blur: 5 }) : null;
      const fr = await makeFrame(cards[k], bg, r, hard);
      n++;
      const okId = list[k].id;
      for (const which of ['old', 'new']) {
        const t0 = process.hrtime.bigint();
        let hits;
        if (which === 'old') hits = oldSearch(fr.raw);
        else { const res = ArtHash.scanFrame(table, fr.raw, FW, FH, guide); hits = res.hits; R.new.tries.push(res.tries); }
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        if (which === 'new') R.new.ms.push(ms);
        const V = verdict(hits);
        if (which === 'new') {
          const rh = hits.find(h => ids[h.i] === okId), wh = hits.find(h => ids[h.i] !== okId && !(V.same && V.same(h)));
          if (rh) CAL.right.push(rh.d); if (wh) CAL.wrong.push(wh.d);
        }
        if (hits[0] && ids[hits[0].i] === okId) R[which].first++;
        if (which === 'new' && V.J && V.J.conf === 'likely') {   // v4.0: how trustworthy is a "likely" art match?
          const okL = ids[V.J.best.i] === okId || hits.some(h => V.same(h) && ids[h.i] === okId);
          LIK[okL ? 'right' : 'wrong']++;
        }
        if (V.lock) {
          R[which].lock++;
          const ok = ids[V.b.i] === okId || hits.some(h => V.same(h) && ids[h.i] === okId);
          if (!ok) { R[which].wrong++; notes.push(which + ' WRONG LOCK ' + okId + ' -> ' + ids[V.b.i] + ' d=' + V.b.d); }
        } else if (which === 'new') { const rk = hits.findIndex(h => ids[h.i] === okId), rt = rk >= 0 ? hits[rk] : null; notes.push('new miss ' + okId + ' size ' + fr.place.s.toFixed(2) + ' best ' + (hits[0] ? ids[hits[0].i] + ' d=' + hits[0].d + '(' + hits[0].dA + '/' + hits[0].dB + ')' : '-') + ' right@' + rk + (rt ? ' d=' + rt.d + '(' + rt.dA + '/' + rt.dB + ')' : '') + ' 2nd ' + (hits[1] ? hits[1].d : '-')); }
      }
    }
    for (let q = 0; q < 30; q++) {                      // frames with NO card in them
      const r = rng(50000 + q + (hard ? 999 : 0));
      const fr = await makeFrame(null, null, r, hard);
      if (verdict(oldSearch(fr.raw)).lock) negLocks.old++;
      const nh = ArtHash.scanFrame(table, fr.raw, FW, FH, guide).hits, nv = verdict(nh);
      if (nv.J && nv.J.conf === 'likely') LIK.empty++;
      if (nh[0]) CAL.wrong.push(nh[0].d);
      if (nv.lock) { negLocks.new++; notes.push('new WRONG LOCK on EMPTY frame -> ' + ids[nv.b.i] + ' d=' + nv.b.d + ' dA=' + nv.b.dA + ' dB=' + nv.b.dB); }
    }
    const ms = R.new.ms.sort((a, b) => a - b), tr = R.new.tries.sort((a, b) => a - b);
    console.log(`[${hard ? 'HARD' : 'REAL'}] ${n} held-up cards + 30 empty frames`);
    console.log(`  OLD: locked ${R.old.lock}/${n}, top match right ${R.old.first}/${n}, WRONG ${R.old.wrong}, empty-frame locks ${negLocks.old}`);
    console.log(`  NEW: locked ${R.new.lock}/${n}, top match right ${R.new.first}/${n}, WRONG ${R.new.wrong}, empty-frame locks ${negLocks.new}, ms median ${ms[ms.length >> 1].toFixed(1)} p90 ${ms[Math.floor(ms.length * 0.9)].toFixed(1)}, looks median ${tr[tr.length >> 1]}`);
    if (process.argv.includes('--v')) notes.forEach(x => console.log('   ' + x));
    else notes.filter(x => /WRONG/.test(x)).forEach(x => console.log('   ' + x));
    const q = (a, p) => { a = a.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; };
    console.log(`  calibration: right-card d p50 ${q(CAL.right, 0.5)} p80 ${q(CAL.right, 0.8)} | closest wrong d p1 ${q(CAL.wrong, 0.01)} p5 ${q(CAL.wrong, 0.05)} p50 ${q(CAL.wrong, 0.5)}`);
    console.log(`  likely (not sure) matches: right ${LIK.right}, WRONG ${LIK.wrong}, on empty frames ${LIK.empty}`);
    LIK.right = 0; LIK.wrong = 0; LIK.empty = 0;
    CAL.right = []; CAL.wrong = [];
  }
})().catch(e => { console.error(e); process.exit(1); });
