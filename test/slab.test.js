// SLAB stress test for the artwork matcher.
// Each fixture card is put inside a realistic graded slab (clear plastic case, label on top,
// card in the window below it) and the SLAB is held up to the camera the way people do:
//  - the whole slab inside the on-screen frame, nearer or further, off-centre, tilted
//  - long glare streaks off the plastic, a glare spot, a thumb on a corner
//  - warm/cool light, blur, noise, JPEG, out-of-focus desk behind it
// Plus empty slab-less frames that must never lock.
// Compares the matcher WITHOUT slab search spots (old) against WITH them (new).
// Run: node test/slab.test.js [--n 3] [--v]
const fs = require('fs'), path = require('path');
let sharp;
try { sharp = require(path.join(__dirname, '..', 'tools', 'card-art-build', 'node_modules', 'sharp')); }
catch (e) { sharp = require(path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build', 'node_modules', 'sharp')); }
const ArtHash = require('../lib/art-hash.js');
const ROOT = path.join(__dirname, '..');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cards.json'), 'utf8'));
const buf = fs.readFileSync(path.join(ROOT, 'data', 'art.bin'));
const table = new Uint32Array(buf.buffer, buf.byteOffset, buf.length / 4);
const ids = [], names = []; idx.sets.forEach(s => s.cards.forEach(c => { ids.push(s.id + '-' + c[0]); names.push(c[1]); }));
// v4.0: exactly the phone rule (tools/scanner.js artLook): same name OR the other-language printing, close fingerprint.
const isJa = i => ids[i].startsWith('ja-'), sameArt = (i, j) => (names[i] === names[j] || isJa(i) !== isJa(j)) && ArtHash.between(table, i, j) <= ArtHash.LOCK.reprint;
const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'list.json'), 'utf8')).filter(f => !f.slab);
const argN = process.argv.indexOf('--n'), PER = argN > 0 ? +process.argv[argN + 1] : 3;

function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// Same frame the phone hands the matcher: on-screen guide + 12% margin.
const GW = 200, GH = Math.round(GW * 88 / 63), M = 0.12;
const FW = Math.round(GW * (1 + 2 * M)), FH = Math.round(GH * (1 + 2 * M)), SS = 2;
const guide = { x: GW * M, y: GH * M, w: GW, h: GH };

async function loadRaw(file, resize) {
  let s = sharp(file).removeAlpha();
  if (resize) s = s.resize(resize.w, resize.h, { fit: 'cover' }).blur(resize.blur || 0.3);
  const { data, info } = await s.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { d: data, w: info.width, h: info.height };
}
function homography(src, dst) {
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

// A PSA/CGC-style slab around the card. Real proportions: case 3.3 x 5.35 in, card 2.5 x 3.5 in,
// label band at the top, card window below it.
function makeSlab(card, r) {
  const W = Math.round(card.w / 0.76), H = Math.round(W / 0.617), d = new Uint8ClampedArray(W * H * 4);
  const tint = 195 + r() * 30, labelRed = r() < 0.5, cardTop = Math.round(H * (0.25 + r() * 0.03));
  const cx0 = Math.round((W - card.w) / 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, edge = Math.min(x, y, W - 1 - x, H - 1 - y);
    let c = edge < W * 0.025 ? [tint - 25, tint - 20, tint - 15] : [tint, tint + 4, tint + 8];   // rim, clear plastic
    // label band
    const lx0 = W * 0.05, lx1 = W * 0.95, ly0 = H * 0.03, ly1 = H * 0.19;
    if (x >= lx0 && x < lx1 && y >= ly0 && y < ly1) {
      const b = Math.min(x - lx0, lx1 - x, y - ly0, ly1 - y);
      c = b < 3 ? (labelRed ? [200, 16, 46] : [20, 40, 120]) : [250, 250, 248];
      // text lines: dark bars of different lengths
      const ty = (y - ly0) / (ly1 - ly0), line = Math.floor(ty * 5), inLine = (ty * 5) % 1;
      if (line >= 1 && line <= 3 && inLine > 0.3 && inLine < 0.75 && x > lx0 + 8 && x < lx0 + (lx1 - lx0) * (0.45 + 0.15 * line) && ((x >> 2) % 3)) c = [30, 30, 30];
      if (line >= 1 && line <= 2 && inLine > 0.25 && inLine < 0.85 && x > lx1 - W * 0.18 && x < lx1 - 8) c = [20, 20, 20];   // big grade number
    }
    // inner well around the card
    if (y >= cardTop - 6 && y < cardTop + card.h + 6 && x >= cx0 - 6 && x < cx0 + card.w + 6) c = [tint - 12, tint - 8, tint - 4];
    // the card itself
    if (y >= cardTop && y < cardTop + card.h && x >= cx0 && x < cx0 + card.w) {
      const i = ((y - cardTop) * card.w + (x - cx0)) * 4;
      c = [card.d[i], card.d[i + 1], card.d[i + 2]];
    }
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  return { d, w: W, h: H };
}

async function makeFrame(slab, bgCard, r, hard) {
  const W = FW * SS, H = FH * SS, F = new Float32Array(W * H * 3);
  const base = [40 + r() * 80, 30 + r() * 60, 25 + r() * 50];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = 0.75 + 0.5 * (x / W), o = (y * W + x) * 3;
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
  if (slab) {
    // The whole slab sits in the frame: its height 0.8 - 1.12 of the frame height.
    const s = 0.8 + r() * 0.32, sh = GH * SS * s, sw = sh * slab.w / slab.h;
    const cx = (guide.x + GW / 2 + (r() - 0.5) * 2 * 0.07 * GW) * SS, cy = (guide.y + GH / 2 + (r() - 0.5) * 2 * 0.06 * GH) * SS;
    const rot = (r() - 0.5) * 2 * (hard ? 8 : 5) * Math.PI / 180, j = (hard ? 0.04 : 0.025) * sw;
    const dst = [[-sw / 2, -sh / 2], [sw / 2, -sh / 2], [sw / 2, sh / 2], [-sw / 2, sh / 2]].map(([u, v]) => [
      cx + u * Math.cos(rot) - v * Math.sin(rot) + (r() - 0.5) * 2 * j, cy + u * Math.sin(rot) + v * Math.cos(rot) + (r() - 0.5) * 2 * j]);
    const src = [[0, 0], [slab.w, 0], [slab.w, slab.h], [0, slab.h]];
    const Hm = homography(dst, src);
    // plastic glare: 1-2 long diagonal streaks, sometimes a hot spot
    const streaks = [], ns = r() < (hard ? 0.85 : 0.6) ? 1 + (r() < 0.4 ? 1 : 0) : 0;
    for (let k = 0; k < ns; k++) streaks.push({ a: (r() - 0.5) * 1.4, off: r(), wd: 0.04 + r() * 0.08, st: 0.25 + r() * (hard ? 0.4 : 0.25) });
    const spot = r() < (hard ? 0.6 : 0.35) ? { x: r(), y: 0.25 + r() * 0.6, s: 0.1 + r() * 0.12 } : null;
    const xs = dst.map(p => p[0]), ys = dst.map(p => p[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.ceil(Math.max(...ys))); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(W, Math.ceil(Math.max(...xs))); x++) {
        const z = Hm[6] * x + Hm[7] * y + 1, u = (Hm[0] * x + Hm[1] * y + Hm[2]) / z, v = (Hm[3] * x + Hm[4] * y + Hm[5]) / z;
        if (u < 0 || v < 0 || u >= slab.w || v >= slab.h) continue;
        const o = (y * W + x) * 3, nu = u / slab.w, nv = v / slab.h;
        let gl = 0;
        streaks.forEach(g => { const t = Math.abs((nu - g.off) * Math.cos(g.a) + (nv - 0.5) * Math.sin(g.a)); if (t < g.wd) gl = Math.max(gl, g.st * (1 - t / g.wd)); });
        if (spot) { const dx = nu - spot.x, dy = (nv - spot.y) * 0.6; gl = Math.max(gl, Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / spot.s) * 0.6); }
        for (let q = 0; q < 3; q++) F[o + q] = bil(slab, u, v, q) * (1 - gl) + 255 * gl;
      }
    if (r() < 0.6) {
      const c = dst[r() < 0.5 ? 2 : 3], rad = sw * (0.12 + r() * 0.06);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const dx = (x - c[0]) / rad, dy = (y - c[1]) / (rad * 1.3);
        if (dx * dx + dy * dy < 1) { const o = (y * W + x) * 3; F[o] = 205; F[o + 1] = 150; F[o + 2] = 120; }
      }
    }
    place = { s };
  }
  const br = hard ? 0.62 + r() * 0.5 : 0.75 + r() * 0.4, cast = [1 + (r() - 0.5) * 0.18, 1, 1 + (r() - 0.5) * 0.18];
  const out = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) for (let q = 0; q < 3; q++) {
    const n = (r() - 0.5) * (hard ? 26 : 14);
    out[i * 3 + q] = Math.max(0, Math.min(255, F[i * 3 + q] * br * cast[q] + n));
  }
  const blur = hard ? 0.9 + r() * 1.6 : 0.4 + r() * 0.9;
  const jpg = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).resize(FW, FH).blur(blur).jpeg({ quality: 70 }).toBuffer();
  const { data } = await sharp(jpg).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { raw: data, place };
}

function verdict(hits) {
  const J = ArtHash.judge(table, hits, sameArt);
  if (!J.best) return { lock: false };
  return { lock: J.conf === 'sure', b: J.best, same: h => J.group.indexOf(h) >= 0 };
}

(async () => {
  const cards = [];
  for (const f of list) cards.push(await loadRaw(path.join(__dirname, 'fixtures', f.file)));
  let anyWrong = 0;
  for (const hard of [false, true]) {
    const R = { old: { lock: 0, wrong: 0, first: 0, ms: [] }, new: { lock: 0, wrong: 0, first: 0, ms: [] } };
    let n = 0; const neg = { old: 0, new: 0 }, notes = [];
    for (let k = 0; k < list.length; k++) for (let v = 0; v < PER; v++) {
      const r = rng(3000 * k + v + (hard ? 55 : 9));
      const slab = makeSlab(cards[k], r);
      const bg = r() < 0.5 ? await loadRaw(path.join(__dirname, 'fixtures', list[(k + 7 + v) % list.length].file), { w: Math.round(FW * SS * 0.9), h: Math.round(FH * SS * 0.9), blur: 5 }) : null;
      const fr = await makeFrame(slab, bg, r, hard);
      n++;
      const okId = list[k].id;
      for (const which of ['old', 'new']) {
        const t0 = process.hrtime.bigint();
        const res = ArtHash.scanFrame(table, fr.raw, FW, FH, guide, { noSlabSeeds: which === 'old' });
        R[which].ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
        const hits = res.hits, V = verdict(hits);
        if (hits[0] && ids[hits[0].i] === okId) R[which].first++;
        if (V.lock) {
          R[which].lock++;
          const ok = ids[V.b.i] === okId || hits.some(h => V.same(h) && ids[h.i] === okId);
          if (!ok) { R[which].wrong++; notes.push(which + ' WRONG LOCK ' + okId + ' -> ' + ids[V.b.i] + ' d=' + V.b.d); }
        } else if (which === 'new') {
          const rk = hits.findIndex(h => ids[h.i] === okId);
          notes.push('new miss ' + okId + ' slab ' + fr.place.s.toFixed(2) + ' best ' + (hits[0] ? ids[hits[0].i] + ' d=' + hits[0].d : '-') + ' right@' + rk + (rk >= 0 ? ' d=' + hits[rk].d : '') + ' 2nd ' + (hits[1] ? hits[1].d : '-'));
        }
      }
    }
    for (let q = 0; q < 30; q++) {
      const r = rng(70000 + q + (hard ? 999 : 0));
      const fr = await makeFrame(null, r() < 0.5 ? cards[q % cards.length] && await loadRaw(path.join(__dirname, 'fixtures', list[q % list.length].file), { w: Math.round(FW * SS * 0.9), h: Math.round(FH * SS * 0.9), blur: 5 }) : null, r, hard);
      for (const which of ['old', 'new']) {
        const v = verdict(ArtHash.scanFrame(table, fr.raw, FW, FH, guide, { noSlabSeeds: which === 'old' }).hits);
        if (v.lock) { neg[which]++; notes.push(which + ' WRONG LOCK on EMPTY frame -> ' + ids[v.b.i]); }
      }
    }
    const med = a => { a = a.slice().sort((x, y) => x - y); return a[a.length >> 1].toFixed(1); };
    console.log(`[${hard ? 'HARD' : 'REAL'}] ${n} slabs held up + 30 empty frames`);
    ['old', 'new'].forEach(w => console.log(`  ${w.toUpperCase()}: locked ${R[w].lock}/${n}, top match right ${R[w].first}/${n}, WRONG ${R[w].wrong}, empty-frame locks ${neg[w]}, ms median ${med(R[w].ms)}`));
    if (process.argv.includes('--v')) notes.forEach(x => console.log('   ' + x));
    else notes.filter(x => /WRONG/.test(x)).forEach(x => console.log('   ' + x));
    anyWrong += R.new.wrong + neg.new;
  }
  if (anyWrong) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
