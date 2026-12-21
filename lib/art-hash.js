/* Filthy Hits Stream Tools - ARTWORK FINGERPRINTS.
 * Every card image gets two 64-bit perceptual hashes (DCT "pHash"):
 *   A = the whole card face, B = the illustration window.
 * They survive blur, glare-free lighting changes, small tilts and camera noise, and two
 * different cards almost never share them. The same code builds data/art.bin on the PC
 * (scripts/build-art.js) and fingerprints the camera frame on the phone, so the math matches.
 * Browser: window.ArtHash. Node: module.exports.
 */
(function (root) {
  'use strict';
  var N = 32;                       // DCT size
  var W = 128, H = 176;             // working size of a card face (63:88)
  var ART = [0.08, 0.10, 0.92, 0.53]; // illustration window (fractions of the card face)

  // cos table for an N-point DCT
  var COS = new Float64Array(8 * N);
  for (var u = 0; u < 8; u++) for (var x = 0; x < N; x++) COS[u * N + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));

  function gray(rgba, w, h) {
    var g = new Float32Array(w * h);
    for (var i = 0; i < w * h; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    return g;
  }
  // Box-average a region of a grey image down to N x N.
  function region(g, w, h, f) {
    var x0 = f[0] * w, y0 = f[1] * h, x1 = f[2] * w, y1 = f[3] * h;
    var out = new Float32Array(N * N), sx = (x1 - x0) / N, sy = (y1 - y0) / N;
    for (var j = 0; j < N; j++) {
      var ya = Math.floor(y0 + j * sy), yb = Math.max(ya + 1, Math.floor(y0 + (j + 1) * sy));
      for (var i = 0; i < N; i++) {
        var xa = Math.floor(x0 + i * sx), xb = Math.max(xa + 1, Math.floor(x0 + (i + 1) * sx)), s = 0, c = 0;
        for (var y = ya; y < yb && y < h; y++) for (var x = xa; x < xb && x < w; x++) { s += g[y * w + x]; c++; }
        out[j * N + i] = c ? s / c : 0;
      }
    }
    return out;
  }
  // 64 low-frequency DCT coefficients (8x8 minus DC, plus one more) -> 64 bits vs. median.
  function phash(p) {
    var tmp = new Float64Array(8 * N), co = [];
    for (var u = 0; u < 8; u++) for (var y = 0; y < N; y++) {
      var s = 0;
      for (var x = 0; x < N; x++) s += p[y * N + x] * COS[u * N + x];
      tmp[u * N + y] = s;
    }
    for (var v = 0; v < 9; v++) for (u = 0; u < 8; u++) {
      if (v === 8 && u > 0) break;
      if (u === 0 && v === 0) continue;
      var t = 0, cv = v < 8 ? v : 8;
      for (y = 0; y < N; y++) t += tmp[u * N + y] * Math.cos(((2 * y + 1) * cv * Math.PI) / (2 * N));
      co.push(t);
    }
    var srt = co.slice().sort(function (a, b) { return a - b; }), med = (srt[31] + srt[32]) / 2;
    var hi = 0, lo = 0;
    for (var k = 0; k < 64; k++) {
      if (co[k] > med) { if (k < 32) hi |= (1 << k); else lo |= (1 << (k - 32)); }
    }
    return [hi >>> 0, lo >>> 0];
  }
  // rgba: a W x H card face (any size works, W x H is what the builder uses).
  function fingerprint(rgba, w, h) {
    var g = gray(rgba, w, h);
    var a = phash(region(g, w, h, [0, 0, 1, 1])), b = phash(region(g, w, h, ART));
    return [a[0], a[1], b[0], b[1]];
  }
  function pop(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; }

  /* Search all fingerprints. table: Uint32Array, 4 words per card, all-zero = no image.
   * Returns the best `k` as [{i, d, dA, dB}] where d = dA + dB (0 = identical, ~64 = unrelated). */
  function search(table, fp, k) {
    k = k || 8;
    var best = [], worst = 999, n = table.length >> 2;
    for (var i = 0; i < n; i++) {
      var o = i * 4, t0 = table[o], t1 = table[o + 1];
      if (!t0 && !t1) continue;
      var dA = pop((t0 ^ fp[0]) >>> 0) + pop((t1 ^ fp[1]) >>> 0);
      if (dA > 44) continue;                                   // whole card is nothing like it
      var dB = pop((table[o + 2] ^ fp[2]) >>> 0) + pop((table[o + 3] ^ fp[3]) >>> 0), d = dA + dB;
      if (best.length < k || d < worst) {
        best.push({ i: i, d: d, dA: dA, dB: dB });
        best.sort(function (p, q) { return p.d - q.d; });
        if (best.length > k) best.pop();
        worst = best[best.length - 1].d;
      }
    }
    return best;
  }
  function between(table, i, j) {
    var a = i * 4, b = j * 4, s = 0;
    for (var q = 0; q < 4; q++) s += pop((table[a + q] ^ table[b + q]) >>> 0);
    return s;
  }

  /* Fingerprint a card straight out of a camera frame (RGBA, fw x fh) without a canvas:
   * box = where the card is, sx/sy = nudge as a fraction of the card size, tilt = degrees.
   * Samples a W x H card face with bilinear lookup, rotating about the box centre. */
  function fromFrame(rgba, fw, fh, box, sx, sy, tilt) {
    var out = new Uint8ClampedArray(W * H * 4);
    var cx = box.x + box.w / 2 + (sx || 0) * box.w, cy = box.y + box.h / 2 + (sy || 0) * box.h;
    var a = (tilt || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    var kx = box.w / W, ky = box.h / H;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var u = (x + 0.5 - W / 2) * kx, v = (y + 0.5 - H / 2) * ky;
      var px = cx + u * ca - v * sa - 0.5, py = cy + u * sa + v * ca - 0.5;
      var x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
      if (x0 < 0) { x0 = 0; fx = 0; } if (y0 < 0) { y0 = 0; fy = 0; }
      if (x0 >= fw - 1) { x0 = fw - 2; fx = 1; } if (y0 >= fh - 1) { y0 = fh - 2; fy = 1; }
      var i00 = (y0 * fw + x0) * 4, i10 = i00 + 4, i01 = i00 + fw * 4, i11 = i01 + 4, o = (y * W + x) * 4;
      for (var q = 0; q < 3; q++) {
        out[o + q] = (rgba[i00 + q] * (1 - fx) + rgba[i10 + q] * fx) * (1 - fy) + (rgba[i01 + q] * (1 - fx) + rgba[i11 + q] * fx) * fy;
      }
      out[o + 3] = 255;
    }
    return fingerprint(out, W, H);
  }
  // Several fingerprints of the same frame (nudged crops/tilts): best distance per card wins.
  function searchMany(table, fps, k) {
    var by = {};
    fps.forEach(function (fp) {
      search(table, fp, k || 8).forEach(function (h) { if (!by[h.i] || h.d < by[h.i].d) by[h.i] = h; });
    });
    return Object.keys(by).map(function (i) { return by[i]; }).sort(function (p, q) { return p.d - q.d; }).slice(0, k || 8);
  }

  var api = { W: W, H: H, fingerprint: fingerprint, fromFrame: fromFrame, search: search, searchMany: searchMany, between: between, pop: pop };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ArtHash = api;
})(typeof self !== 'undefined' ? self : this);
