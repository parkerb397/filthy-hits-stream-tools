/* Filthy Hits Stream Tools - ARTWORK FINGERPRINTS (v2).
 * Every card image gets a 384-bit fingerprint (12 x 32-bit words):
 *   words 0-3   GRAY, whole card face      (128 low-frequency DCT bits)
 *   words 4-7   GRAY, illustration window  (128 bits)
 *   words 8-11  COLOUR layout: red-green and blue-yellow, whole card and illustration (32 bits each)
 * Each block is thresholded at its own median, so overall brightness and colour cast cancel out.
 * The same code builds data/art.bin on the PC (scripts/build-art.js) and fingerprints the camera
 * frame on the phone, so the math matches exactly.
 * Browser: window.ArtHash. Node: module.exports.
 */
(function (root) {
  'use strict';
  var N = 32;                         // DCT grid
  var F = 16;                         // highest DCT index used
  var W = 128, H = 176;               // working size of a card face sampled from the camera (63:88)
  var ART = [0.08, 0.10, 0.92, 0.53]; // illustration window (fractions of the card face)
  var WORDS = 12;

  // Thresholds for a lock, tuned on test/real.test.js (handheld, glare, thumb, clutter).
  var LOCK = { sure: 112, gap: 26, instant: 96, instantGap: 40, likely: 124, likelyGap: 20, same: 40, reprint: 110, prune: 54 };

  var COS = new Float64Array(F * N);
  for (var u = 0; u < F; u++) for (var x = 0; x < N; x++) COS[u * N + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));
  // DCT coefficients from lowest to higher frequency, skipping the plain average (DC).
  var ORDER = [];
  for (u = 0; u < F; u++) for (var v = 0; v < F; v++) if (u || v) ORDER.push([u, v]);
  ORDER.sort(function (a, b) { return (a[0] + a[1]) - (b[0] + b[1]) || a[0] - b[0]; });

  function channels(rgba, w, h) {
    var n = w * h, g = new Float32Array(n), rg = new Float32Array(n), by = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var r = rgba[i * 4], gg = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      g[i] = 0.299 * r + 0.587 * gg + 0.114 * b;
      rg[i] = r - gg;
      by[i] = (r + gg) / 2 - b;
    }
    return { g: g, rg: rg, by: by };
  }
  // Box-average a region of a one-channel image down to N x N.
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
  // nbits low-frequency DCT coefficients -> bits vs. their median. Returns nbits/32 words.
  function bits(p, nbits) {
    var uMax = 0, k, y;
    for (k = 0; k < nbits; k++) if (ORDER[k][0] > uMax) uMax = ORDER[k][0];
    var tmp = new Float64Array((uMax + 1) * N);
    for (var u = 0; u <= uMax; u++) for (y = 0; y < N; y++) {
      var s = 0, row = y * N, cu = u * N;
      for (var x = 0; x < N; x++) s += p[row + x] * COS[cu + x];
      tmp[u * N + y] = s;
    }
    var co = new Float64Array(nbits);
    for (k = 0; k < nbits; k++) {
      var uu = ORDER[k][0], cv = ORDER[k][1] * N, t = 0;
      for (y = 0; y < N; y++) t += tmp[uu * N + y] * COS[cv + y];
      co[k] = t;
    }
    var srt = Array.prototype.slice.call(co).sort(function (a, b) { return a - b; }), med = (srt[nbits / 2 - 1] + srt[nbits / 2]) / 2;
    var out = new Array(nbits / 32);
    for (var wd = 0; wd < out.length; wd++) {
      var word = 0;
      for (var b = 0; b < 32; b++) if (co[wd * 32 + b] > med) word |= (1 << b);
      out[wd] = word >>> 0;
    }
    return out;
  }
  // rgba: a card face of any size (the builder uses 64x88 thumbnails, the phone samples 128x176).
  function fingerprint(rgba, w, h) {
    var c = channels(rgba, w, h), full = [0, 0, 1, 1];
    return [].concat(
      bits(region(c.g, w, h, full), 128),
      bits(region(c.g, w, h, ART), 128),
      bits(region(c.rg, w, h, full), 32),
      bits(region(c.by, w, h, full), 32),
      bits(region(c.rg, w, h, ART), 32),
      bits(region(c.by, w, h, ART), 32));
  }
  function pop(x) { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; }

  /* Search all fingerprints. table: Uint32Array, WORDS per card, all-zero = no image.
   * Returns the best `k` as [{i, d}] where d = total differing bits (0 = identical, ~192 = unrelated). */
  function search(table, fp, k) {
    k = k || 8;
    var best = [], worst = 9999, n = (table.length / WORDS) | 0, prune = LOCK.prune;
    var f0 = fp[0], f1 = fp[1], f2 = fp[2], f3 = fp[3];
    for (var i = 0; i < n; i++) {
      var o = i * WORDS;
      if (!table[o] && !table[o + 1]) continue;
      var dA = pop((table[o] ^ f0) >>> 0) + pop((table[o + 1] ^ f1) >>> 0) + pop((table[o + 2] ^ f2) >>> 0) + pop((table[o + 3] ^ f3) >>> 0);
      if (dA > prune) continue;                                // whole card is nothing like it
      var d = dA;
      for (var q = 4; q < WORDS; q++) d += pop((table[o + q] ^ fp[q]) >>> 0);
      if (best.length < k || d < worst) {
        best.push({ i: i, d: d });
        best.sort(function (p, r) { return p.d - r.d; });
        if (best.length > k) best.pop();
        worst = best[best.length - 1].d;
      }
    }
    return best;
  }
  function between(table, i, j) {
    var a = i * WORDS, b = j * WORDS, s = 0;
    for (var q = 0; q < WORDS; q++) s += pop((table[a + q] ^ table[b + q]) >>> 0);
    return s;
  }

  /* Fingerprint a card straight out of a camera frame (RGBA, fw x fh) without a canvas:
   * box = where the card is, sx/sy = nudge as a fraction of the card size, tilt = degrees.
   * Samples a W x H card face with bilinear lookup, rotating about the box centre. */
  var face = new Uint8ClampedArray(W * H * 4);
  function fromFrame(rgba, fw, fh, box, sx, sy, tilt) {
    var out = face;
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

  /* Find a card that is held up ANYWHERE in the frame, at any reasonable size.
   * guide = the on-screen frame (in rgba pixels). People rarely fill it exactly: the card is
   * often smaller (held further back), off-centre, or tilted. So:
   *  1. coarse: try the card at several sizes and positions (+ the edge-finder's box if it has one)
   *  2. fine: walk the best box a little (move, grow/shrink, tilt) while it keeps getting closer
   * Every card's best distance over all looks is kept, so rivals get the same chances (no
   * cheating the "clearly ahead" rule). Returns {hits, tries, box}. */
  function scanFrame(table, rgba, fw, fh, guide, opts) {
    opts = opts || {};
    var k = opts.k || 8, by = {}, tries = 0, best = null, quick = opts.quick || LOCK.instant;
    function look(p) {
      var w = p.w, h = w * 88 / 63;
      var hs = search(table, fromFrame(rgba, fw, fh, { x: p.cx - w / 2, y: p.cy - h / 2, w: w, h: h }, 0, 0, p.t), k);
      tries++;
      for (var i = 0; i < hs.length; i++) { var x = hs[i]; if (!by[x.i] || x.d < by[x.i].d) by[x.i] = x; }
      var d = hs[0] ? hs[0].d : 9999;
      if (!best || d < best.d) { best = { d: d, p: p }; return true; }
      return false;
    }
    var cx = guide.x + guide.w / 2, cy = guide.y + guide.h / 2, seeds = [];
    if (opts.detected) seeds.push({ cx: opts.detected.x + opts.detected.w / 2, cy: opts.detected.y + opts.detected.h / 2, w: Math.min(opts.detected.w, opts.detected.h * 63 / 88), t: 0 });
    seeds.push({ cx: cx, cy: cy, w: guide.w, t: 0 });
    [0.88, 0.76, 0.66, 0.57].forEach(function (s) {
      [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (o) {
        seeds.push({ cx: cx + o[0] * guide.w * 0.08, cy: cy + o[1] * guide.h * 0.08, w: guide.w * s, t: 0 });
      });
    });
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (o) {
      seeds.push({ cx: cx + o[0] * guide.w * 0.05, cy: cy + o[1] * guide.h * 0.05, w: guide.w * 0.82, t: 0 });
    });
    // Graded slab: the card sits LOW and small, under the label. Look there too.
    if (!opts.noSlabSeeds) [0.66, 0.58, 0.5, 0.43].forEach(function (s) {
      [0.07, 0.12, 0.17].forEach(function (dy) {
        [-0.05, 0, 0.05].forEach(function (dx) {
          seeds.push({ cx: cx + dx * guide.w, cy: cy + dy * guide.h, w: guide.w * s, t: 0 });
        });
      });
    });
    for (var i = 0; i < seeds.length; i++) { look(seeds[i]); if (best.d <= quick) break; }
    // fine walk around the best box
    var m = 0.03, s = 0.05, t = 4;
    for (var round = 0; round < 4 && best.d > 40; round++) {
      var p = best.p, moved = false;
      [{ cx: p.cx + p.w * m }, { cx: p.cx - p.w * m }, { cy: p.cy + p.w * m }, { cy: p.cy - p.w * m },
       { w: p.w * (1 + s) }, { w: p.w * (1 - s) }, { t: p.t + t }, { t: p.t - t }].forEach(function (c) {
        var q = { cx: p.cx, cy: p.cy, w: p.w, t: p.t };
        for (var key in c) q[key] = c[key];
        if (look(q)) moved = true;
      });
      if (!moved) { m /= 2; s /= 2; t /= 2; }
    }
    var hits = Object.keys(by).map(function (j) { return by[j]; }).sort(function (a, b) { return a.d - b.d; }).slice(0, k);
    return { hits: hits, tries: tries, box: best && best.p };
  }

  /* How sure is this? Same-art reprints (Base Set vs Base Set 2) are one group, not rivals.
   * Is there really a card where the artwork matched? Counts how many of its 4 edges show up as a
   * straight line (0..4). A random match on a desk, wall or face has no card-shaped outline. */
  function outline(rgba, fw, fh, p) {
    if (!p) return 0;
    var w = p.w, h = w * 88 / 63, T = 14, N = 24;
    function lum(x, y) {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= fw || y >= fh) return -1;
      var i = (y * fw + x) * 4;
      return 0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2];
    }
    // side: 0 top, 1 bottom, 2 left, 3 right. Slide a line around where the edge should be.
    function side(s) {
      var flat = s < 2, len = flat ? w : h, half = (flat ? h : w) / 2, sign = s % 2 ? 1 : -1, best = 0;
      for (var tilt = -4; tilt <= 4; tilt += 2) {
        var a = ((p.t || 0) + tilt) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
        for (var off = -0.07; off <= 0.0701; off += 0.01) {
          var up = 0, down = 0;
          for (var k = 0; k < N; k++) {
            var along = ((k + 0.5) / N - 0.5) * len * 0.84, across = sign * (half + off * w);
            var u = flat ? along : across, v = flat ? across : along;
            var x = p.cx + u * ca - v * sa, y = p.cy + u * sa + v * ca;
            var nx = flat ? -sa * sign : ca * sign, ny = flat ? ca * sign : sa * sign;
            var inner = lum(x - 2 * nx, y - 2 * ny), outer = lum(x + 2 * nx, y + 2 * ny);
            if (inner < 0 || outer < 0) continue;
            if (outer - inner > T) up++; else if (inner - outer > T) down++;
          }
          best = Math.max(best, up / N, down / N);
        }
      }
      return best;
    }
    var n = 0;
    for (var s = 0; s < 4; s++) if (side(s) >= 0.6) n++;
    return n;
  }

  /* How sure is this? Same-art reprints (Base Set vs Base Set 2) are one group, not rivals.
   * sameArt(i, j) may add the card-name check; by default it is fingerprint closeness only. */
  function judge(table, hits, sameArt) {
    if (!hits || !hits[0]) return { conf: 'none' };
    var b = hits[0];
    var same = sameArt || function (i, j) { return between(table, i, j) <= LOCK.same; };
    var group = hits.filter(function (h) { return h.i === b.i || same(b.i, h.i); });
    var rival = hits.filter(function (h) { return group.indexOf(h) < 0; })[0];
    var gap = rival ? rival.d - b.d : 99;
    var conf = b.d <= LOCK.sure && gap >= LOCK.gap ? 'sure' : b.d <= LOCK.likely && gap >= LOCK.likelyGap ? 'likely' : 'weak';
    return { conf: conf, best: b, group: group, gap: gap, instant: conf === 'sure' && b.d <= LOCK.instant && gap >= LOCK.instantGap };
  }

  var api = { W: W, H: H, WORDS: WORDS, LOCK: LOCK, fingerprint: fingerprint, fromFrame: fromFrame, search: search, searchMany: searchMany,
    scanFrame: scanFrame, outline: outline, judge: judge, between: between, pop: pop };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ArtHash = api;
})(typeof self !== 'undefined' ? self : this);
