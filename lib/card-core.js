/* Filthy Hits Stream Tools - card lookup core (v2).
 * 1. An offline index of every English Pokemon card (data/cards.json, built from TCGdex)
 *    lets the phone match what the camera read in a few milliseconds, with no network.
 * 2. Matching is fuzzy: a misread letter or digit still finds the right card.
 * 3. Only the price comes from the network (TCGdex -> TCGplayer + Cardmarket).
 * Browser: window.CardCore. Node tests: module.exports.
 */
(function (root) {
  'use strict';
  var API = 'https://api.tcgdex.net/v2/en';
  var API_JA = 'https://api.tcgdex.net/v2/ja';
  var ASSETS = 'https://assets.tcgdex.net/en/';

  var STOP = {};
  ('basic stage evolves evolve from put this card on the your trainer trainers item supporter stadium ' +
   'energy pokemon pokémon tool hp ability rule when knocked out tera mega break restored level lv ' +
   'and with into play turn').split(' ').forEach(function (w) { STOP[w] = true; });

  var SUFFIX = /\s+(ex|gx|v|vmax|vstar|v-union|lv\.?\s?x|break|prime|legend|star|δ|delta species)$/i;

  var VARIANT_LABELS = {
    'normal': 'Normal', 'holofoil': 'Holo', 'reverse-holofoil': 'Reverse Holo',
    '1st-edition': '1st Edition', '1st-edition-holofoil': '1st Ed. Holo', '1st-edition-normal': '1st Ed.',
    'unlimited': 'Unlimited', 'unlimited-holofoil': 'Unlimited Holo'
  };

  // ---------- text helpers ----------
  function digitsOnly(s) {
    return String(s || '').replace(/[Oo]/g, '0').replace(/[Il|!\]]/g, '1').replace(/[^0-9]/g, '');
  }
  function norm(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function letters(s) { return norm(s).replace(/[0-9]/g, ''); }
  function normNumber(id) {
    var s = String(id || '').toUpperCase().replace(/\s+/g, '');
    var m = s.match(/^([A-Z]*)0*(\d+)([A-Z]*)$/);
    return m ? m[1] + m[2] + m[3] : s;
  }
  function sameNumber(a, b) { return normNumber(a) === normNumber(b); }

  // Best edit distance of `p` against any substring of `t` (Sellers' algorithm).
  function subDist(p, t) {
    var m = p.length, n = t.length, i, j;
    if (!m) return 0;
    if (!n) return m;
    var prev = new Array(n + 1), cur = new Array(n + 1);
    for (j = 0; j <= n; j++) prev[j] = 0;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        var c = prev[j - 1] + (p.charCodeAt(i - 1) === t.charCodeAt(j - 1) ? 0 : 1);
        var a = prev[j] + 1, b = cur[j - 1] + 1;
        cur[j] = c < a ? (c < b ? c : b) : (a < b ? a : b);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    var best = m;
    for (j = 0; j <= n; j++) if (prev[j] < best) best = prev[j];
    return best;
  }
  // 0..1: how well a card name appears inside OCR text.
  function nameSim(nameKey, text) {
    if (!nameKey || !text) return 0;
    var m = nameKey.length;
    var d = subDist(nameKey, text);
    if (m <= 4) return d === 0 ? 0.9 : 0;     // short names (Mew, Muk) must be exact
    if (m <= 6) return d <= 1 ? 1 - d / m : 0; // Yanma, Pikachu-length names: one wrong letter at most
    var s = 1 - d / m;
    return s < 0 ? 0 : s;
  }

  // ---------- number parsing ----------
  // "025/198" -> {number:"25", total:198}; promo "SWSH050" -> {number:"SWSH50"}
  function parseNumber(text) {
    var all = parseNumbers(text);
    for (var i = 0; i < all.length; i++) if (all[i].total) return { number: all[i].number, total: all[i].total };
    if (all.length) return { number: all[0].number, total: null, promo: true };
    return { number: null, total: null };
  }

  // Every plausible collector number in a strip of OCR text.
  function parseNumbers(text) {
    var t = String(text || '').replace(/\\/g, '/').replace(/[|]/g, '1');
    var out = [], seen = {};
    function push(n, tot, promo, split, derived) {
      var k = n + '/' + (tot || '');
      if (seen[k] || !n) return;
      seen[k] = true;
      out.push({ number: n, total: tot || null, promo: !!promo, split: !!split, derived: !!derived });
    }
    var re = /(TG|GG|RC|SV|H)?\s?([0-9OoIl]{1,3})\s*\/\s*(?:TG|GG|RC|SV|H)?\s?([0-9OoIl]{2,3})/gi, m;
    while ((m = re.exec(t))) {
      var n = digitsOnly(m[2]), tot = digitsOnly(m[3]);
      if (!n || !tot) continue;
      var pre = m[1] ? m[1].toUpperCase() : '';
      push(pre + String(parseInt(n, 10)), parseInt(tot, 10));
      if (tot.length === 3) push(pre + String(parseInt(n, 10)), parseInt(tot.slice(0, 2), 10), false, false, true);   // "84/990" -> 84/99
      if (n.length === 3 && n[0] !== '0') push(pre + String(parseInt(n.slice(1), 10)), parseInt(tot, 10), false, false, true); // stray lead digit
    }
    var pr = /\b(SWSH|SVP|SV|SM|XY|BW|DP|HGSS|TG|GG)\s*(?:EN)?\s*-?\s*([0-9OIL]{1,3})\b/gi;
    while ((m = pr.exec(t))) {
      var d = digitsOnly(m[2]);
      if (!d) continue;
      push(m[1].toUpperCase() + String(parseInt(d, 10)), null, true);
      push(String(parseInt(d, 10)), null, true);
    }
    // Slash lost by the reader: "4102" -> 4/102, "025165" -> 25/165 (only splits whose total is a real set size).
    var runRe = /[0-9]{4,7}/g, rm, runs = [];
    while ((rm = runRe.exec(t))) {
      var before = t.charAt(rm.index - 1), after = t.charAt(rm.index + rm[0].length);
      if (before === '/' || after === '/' || /\/\s?$/.test(t.slice(Math.max(0, rm.index - 2), rm.index)) || /^\s?\//.test(t.slice(rm.index + rm[0].length))) continue;
      runs.push(rm[0]);
    }
    runs.forEach(function (run) {
      for (var i = 1; i <= run.length - 2; i++) {
        var tl = run.length - i;
        if (i <= 3 && tl >= 2 && tl <= 3) {
          var n = parseInt(run.slice(0, i), 10), tot = parseInt(run.slice(i), 10);
          if (n && TOTALS[tot] && n <= tot + 130) push(String(n), tot, false, true);
        }
        // slash read as "1": "1521236" -> 152/236
        if (i <= 3 && run[i] === '1' && tl - 1 >= 2 && tl - 1 <= 3) {
          var n2 = parseInt(run.slice(0, i), 10), t2 = parseInt(run.slice(i + 1), 10);
          if (n2 && TOTALS[t2] && n2 <= t2 + 130) push(String(n2), t2, false, true);
        }
      }
    });
    return out;
  }
  var TOTALS = {};

  // 3-letter set code printed beside the number on modern cards ("MEW EN 199/165").
  // Japanese cards print their set code instead ("SV2a 199/165", "S12a", "SM11b"): v3.7 reads those too,
  // but only codes that really are Japanese sets in the index.
  var JA_CODES = {};
  function parseSetCode(text) {
    var T = String(text || '').toUpperCase();
    var m = T.match(/\b([A-Z]{2,4})\s*[•·.]?\s*EN\b/);
    if (m) return m[1];
    var re = /\b((?:SV|SM|S|M|XY|BW)[0-9O]{1,2}[A-Z+]?)\b/g, j;
    while ((j = re.exec(T))) {
      var pre = j[1].match(/^(SV|SM|XY|BW|S|M)/)[1], k = pre + j[1].slice(pre.length).replace(/O/g, '0');
      if (JA_CODES[k]) return k;
    }
    return null;
  }

  function parseName(text) {
    var seen = {}, out = [];
    var words = String(text || '').match(/[A-Za-zÀ-ÿ'’.\-]{3,}/g) || [];
    words.forEach(function (w) {
      var clean = w.replace(/^[^A-Za-zÀ-ÿ]+|[^A-Za-zÀ-ÿ]+$/g, '');
      var k = clean.toLowerCase();
      if (clean.length < 3 || STOP[k] || seen[k]) return;
      if (!/^[A-ZÀ-Ý]/.test(clean)) return;
      seen[k] = true;
      out.push(clean);
    });
    out.sort(function (a, b) { return b.length - a.length; });
    return out.slice(0, 3);
  }
  function parseOcr(nameText, numberText) {
    var num = parseNumber(numberText);
    return { names: parseName(nameText), number: num.number, total: num.total };
  }

  // Graded slab label: grader, grade and cert number.
  // Cert number from label text (v3.7). PSA certs are 8-9 digits (newer ones 10), CGC and BGS 10.
  // Works token by token: a token of 8-10 characters that are digits or OCR look-alikes (O->0, I/L->1,
  // S->5, B->8, Z->2) with at least 6 real digits. Years, card numbers like 199/165 and grades never match.
  // A token right after "CERT" / "#" wins; otherwise the longest one.
  var CERT_FIX = { O: '0', D: '0', Q: '0', I: '1', L: '1', '|': '1', S: '5', B: '8', Z: '2', G: '6' };
  function parseCert(text) {
    var toks = String(text || '').toUpperCase().replace(/[^A-Z0-9|#]+/g, ' ').trim().split(/\s+/), best = null, bestScore = -1;
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i].replace(/^#/, '');
      if (!/^[0-9OIDQLSBZG|]{8,10}$/.test(t)) continue;
      var real = (t.match(/[0-9]/g) || []).length;
      if (real < 6) continue;
      var c = t.replace(/[^0-9]/g, function (ch) { return CERT_FIX[ch]; });
      var score = c.length + (real === c.length ? 2 : 0) + (i > 0 && /^(CERT|CERTIFICATION|#|NO)$/.test(toks[i - 1]) ? 5 : 0) + (toks[i][0] === '#' ? 5 : 0);
      if (score > bestScore) { best = c; bestScore = score; }
    }
    return best;
  }

  function parseSlab(text) {
    var T = String(text || '').toUpperCase();
    var grader = /\bPSA\b/.test(T) ? 'PSA' : /\bCGC\b/.test(T) ? 'CGC' : /\bTAG\b(?![\s-]*TEA)/.test(T) ? 'TAG' :   // "TAG TEAM" is a card, not a grader
      /\b(BGS|BECKETT)\b/.test(T) ? 'BGS' : /\bSGC\b/.test(T) ? 'SGC' : null;
    var gm = T.match(/\b(GEM\s*MI?N?T|GEM\s*MT|PRISTINE|PERFECT|MINT\+?|NM-?MT\+?|NEAR\s*MINT\+?|EX-?MT|EXCELLENT|VG-?EX|GOOD|POOR|AUTHENTIC)\s*([0-9]{1,2}(?:\.5)?)?\b/);
    var grade = null, label = null;
    if (gm) { label = gm[1].replace(/\s+/g, ' '); grade = gm[2] || null; }
    // v3.9: PSA prints its logo as a picture, so the word "PSA" is often missing from the read. "GEM MT" (and "NM-MT",
    // "MINT 9") is PSA's own wording; CGC/BGS/TAG spell out "GEM MINT", so it's a safe tell.
    if (!grader && /\bGEM\s*MT\b|\bNM-MT\b|\bMINT\s*9\b/.test(T)) grader = 'PSA';
    // v4.3: a bare number at the end of a line is only a grade on a real grading label (raw cards are full of them).
    if (!grade && grader) { var g2 = T.match(/\b(10|[1-9](?:\.5)?)\s*$/m); if (g2) grade = g2[1]; }
    var cert = parseCert(T);
    var num = null, nm = T.match(/(?:#|NO\.?\s*)\s*([A-Z]{0,4}[0-9OIL]{1,3})\b/);
    if (nm) {
      // v3.9: "#O2O" is a misread "#020": an all digit-look-alike token is a plain number, not a prefix + number.
      var raw = nm[1], pre = /^[0-9OIL]+$/.test(raw) ? '' : (raw.match(/^[A-Z]+(?=[0-9])/) || [''])[0];
      var dg = digitsOnly(raw.slice(pre.length));
      if (dg) num = normNumber(pre + dg);
    }
    var year = (T.match(/\b(199[6-9]|20[0-3][0-9])\b/) || [])[1] || null;
    // v3.9: label language. PSA writes "JP" or "JAPANESE" on Japanese cards; CGC/BGS write "Japanese".
    var lang = /\b(JP|JPN|JAPANESE|JAPAN)\b/.test(T) ? 'ja' : null;
    return { grader: grader, grade: grade, gradeLabel: label, cert: cert, number: num, year: year, lang: lang };
  }

  // ---------- v3.9: label-first slab reading ----------
  // Katakana -> rough romaji, so a label that says "PIKACHU" can confirm a Japanese card named ピカチュウ.
  var KANA = (function () {
    var rows = 'a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya - yu - yo ra ri ru re ro wa - - - wo n'.split(' ');
    var k = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤ\u0000ユ\u0000ヨラリルレロワ\u0000\u0000\u0000ヲン', m = {};
    for (var i = 0; i < rows.length; i++) if (rows[i] !== '-') m[k[i]] = rows[i];
    var voiced = { 'ガ': 'ga', 'ギ': 'gi', 'グ': 'gu', 'ゲ': 'ge', 'ゴ': 'go', 'ザ': 'za', 'ジ': 'ji', 'ズ': 'zu', 'ゼ': 'ze', 'ゾ': 'zo',
      'ダ': 'da', 'ヂ': 'ji', 'ヅ': 'zu', 'デ': 'de', 'ド': 'do', 'バ': 'ba', 'ビ': 'bi', 'ブ': 'bu', 'ベ': 'be', 'ボ': 'bo',
      'パ': 'pa', 'ピ': 'pi', 'プ': 'pu', 'ペ': 'pe', 'ポ': 'po', 'ヴ': 'vu', 'ァ': 'a', 'ィ': 'i', 'ゥ': 'u', 'ェ': 'e', 'ォ': 'o' };
    Object.keys(voiced).forEach(function (c) { m[c] = voiced[c]; });
    return m;
  })();
  function romaji(s) {
    s = String(s || '').replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });   // hiragana -> katakana
    var out = '', dbl = false;
    for (var i = 0; i < s.length; i++) {
      var c = s[i], nx = s[i + 1];
      if (c === 'ッ') { dbl = true; continue; }
      if (c === 'ー') continue;
      var r = KANA[c];
      if (r == null) { if (/[A-Za-z0-9]/.test(c)) out += c.toLowerCase(); continue; }
      if ((nx === 'ャ' || nx === 'ュ' || nx === 'ョ') && r.length >= 2) {
        var v = nx === 'ャ' ? 'a' : nx === 'ュ' ? 'u' : 'o';
        r = /^(shi|chi|ji)$/.test(r) ? r.slice(0, -1) + v : r.slice(0, -1) + 'y' + v; i++;
      }
      if (dbl) { r = r[0] + r; dbl = false; }
      out += r;
    }
    return out.replace(/([aeiou])\1/g, '$1').replace(/ou/g, 'o');
  }
  // A label's own tokens (hyphens dropped): "M-P" -> "MP", "SV2a" -> "SV2A".
  function labelCodes(text) {
    var m = {};
    String(text || '').toUpperCase().split(/\n/).forEach(function (line) {
      var toks = line.split(/[\s,]+/).map(function (t) { return t.replace(/[^A-Z0-9]/g, ''); }).filter(Boolean);
      toks.forEach(function (k, i) {
        if (k.length >= 2 && k.length <= 7 && /[A-Z]/.test(k)) m[k] = true;
        // a dash the reader dropped: "M P" -> "MP" (only short pieces, so ordinary words never fuse)
        var nx = toks[i + 1];
        if (nx && k.length <= 3 && nx.length <= 2 && /^[A-Z0-9]+$/.test(k + nx) && /[A-Z]/.test(k + nx)) m[k + nx] = true;
      });
    });
    return m;
  }
  var LABEL_NOISE = /\b(PSA|CGC|BGS|BECKETT|TAG|SGC|POKEMON|POKÉMON|JP|JPN|JAPANESE|GEM|MT|MINT|MI?NT|NM-?MT|PRISTINE|PERFECT|CERT|EX-?MT|VG-?EX|AUTHENTIC)\b/g;
  // Pull the human-readable lines off a PSA-style label: set line, name line, variety line.
  function parseLabel(text) {
    var info = parseSlab(text);
    var lines = String(text || '').toUpperCase().split(/\n/).map(function (l) {
      return l.replace(/\b(199[6-9]|20[0-3][0-9])\b/, ' ').replace(/#\s*[A-Z]{0,4}[0-9OIL]{1,3}\b/, ' ').replace(/\b\d{6,}\b/g, ' ')
        .replace(LABEL_NOISE, ' ').replace(/\b(10|[1-9](\.5)?)\s*$/, ' ').replace(/[^A-Z0-9'&.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
    }).filter(function (l) { return l.replace(/[^A-Z]/g, '').length >= 2; });
    info.setText = lines[0] || null;
    // v3.9: variety words (HOLO, REV HOLO, 1ST EDITION, FULL ART...) are never the card's name.
    var VARIETY = /^(REV(ERSE)?\.?\s*)?(HOLO|FOIL|1ST\s*EDITION|1ST\s*ED\.?|FULL\s*ART|SECRET|PROMO|SHADOWLESS|(SPECIAL\s*)?ILLUSTRATION\s*RARE|SE|S|E)(\s+(HOLO|FOIL|SE|S|E))*$/;
    var rest = lines.slice(1);
    info.labelName = rest.filter(function (l) { return !VARIETY.test(l) && l.replace(/[^A-Z]/g, '').length >= 3; })[0] || null;
    info.variety = rest.filter(function (l) { return l !== info.labelName; })[0] || null;
    return info;
  }

  // ---------- the offline index ----------
  var IX = null;
  function loadIndex(json) {
    var cards = [], byNum = {}, names = {}, sets = [], byTotal = {};
    TOTALS = {};
    JA_CODES = {};
    (json.sets || []).forEach(function (s, si) {
      if (s.off > 9) TOTALS[s.off] = true;
      if (s.tot > 9) TOTALS[s.tot] = true;
      var set = { id: s.id, name: s.name, off: s.off, tot: s.tot, date: s.date, serie: s.serie, abbr: (s.abbr || '').toUpperCase(),
        key: letters(s.name), rank: si, cards: [], lang: s.lang || 'en', jid: s.jid || null };
      if (set.lang === 'ja' && set.abbr) JA_CODES[set.abbr] = true;
      sets.push(set);
      [s.off, s.tot].forEach(function (t, j) { if (t && (j === 0 || t !== s.off)) (byTotal[t] = byTotal[t] || []).push(set); });
      s.cards.forEach(function (c) {
        var full = norm(c[1]), base = norm(String(c[1]).replace(SUFFIX, ''));
        var card = { i: cards.length, localId: c[0], name: c[1], key: full, base: base, set: set, img: c[2] };
        cards.push(card);
        set.cards.push(card);
        var k = normNumber(c[0]);
        (byNum[k] = byNum[k] || []).push(card);
        if (!names[full]) names[full] = { key: full, base: base, name: c[1], cards: [] };
        names[full].cards.push(card);
      });
    });
    IX = { cards: cards, byNum: byNum, byTotal: byTotal, names: Object.keys(names).map(function (k) { return names[k]; }), sets: sets, built: json.built };
    return IX;
  }
  function index() { return IX; }

  function cardSim(card, text) {
    if (!text) return 0;
    var a = nameSim(card.key, text);
    var b = card.base !== card.key ? nameSim(card.base, text) * 0.97 : 0;
    return a > b ? a : b;
  }
  function oneOff(a, b) {           // totals that differ by one misread digit
    a = String(a); b = String(b);
    if (a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
    return d === 1;
  }
  function dropped(real, read) {    // reader dropped one digit of the set size
    real = String(real); read = String(read);
    if (real.length !== read.length + 1) return false;
    for (var i = 0; i < real.length; i++) if (real.slice(0, i) + real.slice(i + 1) === read) return true;
    return false;
  }

  /* Match one camera frame.
   * input: {nameText, numText}  (raw OCR text of the name strip and the bottom strip)
   * returns {best, ranked:[{card,score,sim,num}], confidence:'sure'|'likely'|'weak'|null}
   */
  function matchCard(input) {
    if (!IX) throw new Error('Card index not loaded');
    var nameText = letters(input.nameText);
    var nums = parseNumbers(input.numText);
    var code = parseSetCode(input.numText);
    var scored = {}, list = [];
    function add(card, numScore) {
      var sim = cardSim(card, nameText);
      var codeHit = code && card.set.abbr && card.set.abbr.split(':')[0] === code;
      var score = numScore + (sim >= 0.5 ? 4 * sim : 0) + (codeHit ? 1 : 0);
      var prev = scored[card.i];
      if (prev && prev.score >= score) return;
      var row = { card: card, score: score, sim: sim, num: numScore, code: !!codeHit };
      if (prev) list[list.indexOf(prev)] = row; else list.push(row);
      scored[card.i] = row;
    }
    nums.forEach(function (p) {
      var hits = IX.byNum[normNumber(p.number)] || [];
      hits.forEach(function (c) {
        var ns;
        if (p.total) {
          if (c.set.off === p.total || c.set.tot === p.total) ns = 3;
          else if (dropped(c.set.off, p.total) || dropped(c.set.tot, p.total)) ns = 2.5;   // "16/30" really 16/130
          else if (oneOff(c.set.off, p.total) || oneOff(c.set.tot, p.total)) ns = 1.5;
          else ns = 0.3;
        } else ns = p.promo ? 0.8 : 0.5;
        if (p.split && ns > 2.5) ns = 2.5;      // rebuilt slash: a bit less certain
        if (p.derived && ns > 2) ns = 2;        // guessed stray digit: can confirm over several reads, never lock alone
        add(c, ns);
      });
      // One misread digit in the card number ("050" for "040"): only counts if the name agrees strongly.
      if (p.total && nameText.length >= 4) {
        (IX.byTotal[p.total] || []).forEach(function (set) {
          set.cards.forEach(function (c) {
            if (!oneOff(normNumber(c.localId), normNumber(p.number))) return;
            if (cardSim(c, nameText) >= 0.85) add(c, 1.5);
          });
        });
      }
    });
    // Strong name hits always count too (the number may be misread this frame; the next frame may fix it).
    if (nameText.length >= 4) {
      nameSearch(nameText, 0.84).slice(0, 2).forEach(function (n) {
        n.cards.forEach(function (c) { add(c, 0); });
      });
    }
    list = list.filter(function (r) { return r.num >= 1.5 || r.sim >= 0.6; });
    return judge(list);
  }

  function scoreRow(r) { return r.num + (r.sim >= 0.5 ? 4 * r.sim : 0) + (r.code ? 1 : 0) + (r.set || 0); }
  function judge(list) {
    list.forEach(function (r) { r.score = scoreRow(r); });
    list.sort(function (a, b) { return b.score - a.score || a.card.set.rank - b.card.set.rank; });
    var best = list[0] || null, second = list[1] || null, conf = null;
    if (best) {
      var margin = best.score - (second ? second.score : 0);
      // Near-certain or nothing: a card only shows when the name AND the number agree,
      // or the number + the printed set code agree, with a clear gap to the runner-up.
      var exactTotal = best.num >= 2.5;
      if (exactTotal && best.sim >= 0.7 && margin >= 1) conf = 'sure';
      else if (exactTotal && best.code && margin >= 1) conf = 'sure';
      else if (exactTotal && best.sim >= 0.6 && margin >= 0.5) conf = 'likely';
      else if (best.code && best.num >= 1.5 && best.sim >= 0.6 && margin >= 0.5) conf = 'likely';
      else if (best.num >= 1.5 && best.sim >= 0.8 && margin >= 0.5) conf = 'likely';
      else conf = 'weak';
    }
    return { best: best ? best.card : null, ranked: list.slice(0, 12), all: list, confidence: conf };
  }

  /* Adds up what several frames of the SAME card saw: the best name read and the best number read
   * can come from different frames. Reset it when a new card arrives. */
  function Evidence() { this.m = {}; this.n = 0; }
  Evidence.prototype.add = function (res) {
    var m = this.m;
    this.n++;
    (res.all || res.ranked || []).forEach(function (r) {
      var k = cardId(r.card), e = m[k];
      if (!e) e = m[k] = { card: r.card, num: 0, sim: 0, code: false, set: 0 };
      if (r.num > e.num) e.num = r.num;
      if (r.sim > e.sim) e.sim = r.sim;
      if (r.code) e.code = true;
      if ((r.set || 0) > e.set) e.set = r.set;
    });
    var list = Object.keys(m).map(function (k) { var e = m[k]; return { card: e.card, num: e.num, sim: e.sim, code: e.code, set: e.set }; });
    var out = judge(list);
    out.frames = this.n;
    return out;
  };
  Evidence.prototype.reset = function () { this.m = {}; this.n = 0; };

  /* Match a graded slab from its label text (+ optional bottom-of-card text). */
  function matchSlab(labelText, cardText) {
    if (!IX) throw new Error('Card index not loaded');
    var info = parseLabel(labelText);
    var lt = letters(labelText);
    var labelWords = norm(labelText.replace(/[^A-Za-z0-9 ]/g, ' ')).length ? String(labelText).toUpperCase().split(/[^A-Z0-9&]+/).filter(Boolean) : [];
    var wordSet = {};
    labelWords.forEach(function (w) { wordSet[letters(w)] = true; });
    var codes = labelCodes(labelText);
    var list = [];
    // A raw card misread as a slab has no grader/cert: its "label" words are noise,
    // so the set-name bonus must not be allowed to tip the result.
    var realLabel = !!(info.grader || info.cert);
    // v3.9: a Japanese label never resolves to an English card, and a real label without a JP mark never to a Japanese one.
    function langOk(c) {
      if (!realLabel) return true;
      return info.lang === 'ja' ? c.set.lang === 'ja' : c.set.lang !== 'ja';
    }
    // v3.9: the label's printed year must agree with the set's release year (one year of slack).
    function yearOk(c) {
      if (!realLabel || !info.year || !c.set.date) return true;
      return Math.abs(+c.set.date.slice(0, 4) - +info.year) <= 1;
    }
    // v3.9: on a real label the printed card number is binding: a card with another number is never offered.
    function numOk(c) { return !realLabel || !info.number || sameNumber(c.localId, info.number); }
    function codeHit(set) {
      if (set.lang !== 'ja') return false;
      var a = String(set.abbr || '').replace(/[^A-Z0-9]/g, ''), j = String(set.jid || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      return !!((a && codes[a]) || (j && codes[j]));
    }
    function sim(c) {
      var s = cardSim(c, lt);
      if (c.set.lang === 'ja') { var r = letters(romaji(c.name)); if (r.length >= 3) s = Math.max(s, nameSim(r, lt) * 0.95); }
      return s;
    }
    function setScore(set) {
      if (!realLabel) return 0;
      if (codeHit(set)) return 2 + (info.year && set.date && set.date.slice(0, 4) === info.year ? 0.5 : 0);
      var words = String(set.name).toUpperCase().split(/[^A-Z0-9]+/).filter(function (w) { return w.length >= 2; });
      if (!words.length) return 0;
      var hit = 0;
      words.forEach(function (w) { if (wordSet[letters(w)] || (/^\d+$/.test(w) && labelText.indexOf(w) >= 0)) hit++; });
      var s = hit / words.length;
      if (set.abbr && wordSet[letters(set.abbr.split(':')[0])]) s = Math.max(s, 0.6);
      var y = info.year && set.date && set.date.slice(0, 4) === info.year ? 0.5 : 0;
      return 2 * s + y;
    }
    var pool = info.number ? (IX.byNum[normNumber(info.number)] || []) : [];
    pool.forEach(function (c) {
      if (!langOk(c) || !yearOk(c)) return;
      var s = sim(c), code = codeHit(c.set);
      if (s < 0.55 && !code) return;
      list.push({ card: c, sim: s, num: 2.5, code: code, set: setScore(c.set) });
    });
    if (!list.length) {
      var r = matchCard({ nameText: labelText, numText: labelText + '\n' + (cardText || '') });
      r.ranked.forEach(function (x) { if (langOk(x.card) && yearOk(x.card) && numOk(x.card)) list.push({ card: x.card, sim: x.sim, num: x.num, code: x.code, set: setScore(x.card.set) }); });
    }
    if (!list.length && lt.length >= 4) {
      nameSearch(lt, 0.85).slice(0, 3).forEach(function (n) {
        n.cards.forEach(function (c) { if (langOk(c) && yearOk(c) && numOk(c)) list.push({ card: c, sim: n.sim, num: 0, set: setScore(c.set) }); });
      });
    }
    var out = judge(list);
    // v3.9: a Japanese card picked by set code + number alone still needs its name to agree when the label gives one.
    if (out.best && out.best.set.lang === 'ja' && out.confidence !== 'weak' && info.labelName) {
      var top = list[0], nameKnown = letters(romaji(out.best.name)).length >= 3;
      if (nameKnown && top.sim < 0.6 && !(info.year && top.code)) out.confidence = 'weak';
    }
    out.slab = info;
    // A real label the index can't place: give the label itself back (never a substitute card).
    if ((!out.best || out.confidence === 'weak') && realLabel && info.labelName && info.number) {
      out.labelOnly = { name: info.labelName, set: info.setText, number: info.number, lang: info.lang, year: info.year, variety: info.variety,
        key: [info.lang || 'en', info.setText, info.labelName, info.number].join('|') };
    }
    return out;
  }

  // Names (from the index) that appear in the text, best first.
  function nameSearch(text, min) {
    var t = letters(text), out = [];
    if (!IX || t.length < 3) return out;
    IX.names.forEach(function (n) {
      if (n.key.length < 4 || n.key.length > t.length + 2) return;
      var s = Math.max(nameSim(n.key, t), n.base !== n.key ? nameSim(n.base, t) * 0.97 : 0);
      if (s >= (min || 0.8)) out.push({ name: n.name, sim: s, len: n.key.length, cards: n.cards });
    });
    out.sort(function (a, b) { return b.sim - a.sim || b.len - a.len; });
    return out;
  }

  // Typed search: "charizard" + optional "4/102".
  function typedSearch(name, numberText) {
    if (!IX) throw new Error('Card index not loaded');
    var q = norm(name), list = [];
    var p = parseNumbers(numberText || '');
    if (!p.length && /^\s*[A-Za-z]{0,4}\s*[0-9]{1,3}\s*$/.test(numberText || '')) p = [{ number: String(numberText).trim(), total: null }];
    IX.cards.forEach(function (c) {
      var nameHit = !q || c.key.indexOf(q) >= 0 || c.base === q;
      if (!nameHit) return;
      var score = c.key === q || c.base === q ? 2 : 1;
      if (p.length) {
        var ok = p.some(function (x) {
          return sameNumber(c.localId, x.number) && (!x.total || c.set.off === x.total || c.set.tot === x.total);
        });
        if (!ok) return;
        score += 3;
      }
      list.push({ card: c, score: score });
    });
    list.sort(function (a, b) { return b.score - a.score || a.card.set.rank - b.card.set.rank; });
    return list.slice(0, 40).map(function (r) { return r.card; });
  }

  // ---------- network: details + prices ----------
  var detailCache = {};
  function getJson(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('Card database answered ' + r.status);
      return r.json();
    });
  }
  function cardId(c) { return c.set.id + '-' + c.localId; }
  // Japanese cards: id "ja-<TCGdex set id>-<number>" -> the Japanese TCGdex catalogue.
  function getCard(id) {
    if (!detailCache[id]) {
      var url = /^ja-/.test(id) ? API_JA + '/cards/' + encodeURIComponent(id.slice(3)) : API + '/cards/' + encodeURIComponent(id);
      detailCache[id] = getJson(url).catch(function (e) { delete detailCache[id]; throw e; });
    }
    return detailCache[id];
  }
  function searchByName(name) {
    return getJson(API + '/cards?name=' + encodeURIComponent(name) + '&pagination:itemsPerPage=250')
      .then(function (r) { return Array.isArray(r) ? r : []; });
  }
  function indexImage(c, q) {
    if (!c || !c.img) return null;
    if (c.set.lang === 'ja') return 'https://assets.tcgdex.net/ja/' + c.set.serie + '/' + c.set.jid + '/' + c.localId + '/' + (q || 'low') + '.webp';
    return ASSETS + c.set.serie + '/' + c.set.id + '/' + c.localId + '/' + (q || 'low') + '.webp';
  }

  // Legacy online identify (kept for the test suite / fallback when the index is missing).
  function identify(parsed) {
    var names = (parsed && parsed.names) || [];
    var i = 0;
    function next() {
      if (i >= names.length) return Promise.resolve(null);
      var name = names[i++];
      return searchByName(name).then(function (list) {
        if (!list.length) return next();
        if (!parsed.number) return { choices: list.slice(0, 8), confidence: 'pick', nameOnly: true };
        var hits = list.filter(function (c) { return sameNumber(c.localId, parsed.number); });
        if (!hits.length) return next();
        return Promise.all(hits.slice(0, 8).map(function (c) {
          return getCard(c.id).catch(function () { return null; });
        })).then(function (details) {
          var good = details.filter(Boolean);
          if (!good.length) return next();
          var exact = parsed.total ? good.filter(function (d) {
            return d.set && d.set.cardCount && d.set.cardCount.official === parsed.total;
          }) : [];
          if (exact.length === 1) return { card: exact[0], others: [], confidence: 'sure' };
          if (exact.length > 1) return { card: exact[0], others: exact.slice(1), confidence: 'likely' };
          if (good.length === 1) return { card: good[0], others: [], confidence: 'likely' };
          return { choices: good, confidence: 'pick' };
        });
      });
    }
    return next();
  }

  function prettyVariant(k) {
    return VARIANT_LABELS[k] || k.replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }
  function priceSummary(card) {
    var pricing = (card && card.pricing) || {};
    var tp = pricing.tcgplayer || null, tcg = [];
    if (tp) {
      Object.keys(tp).forEach(function (k) {
        var v = tp[k];
        if (v && typeof v === 'object' && (v.marketPrice != null || v.midPrice != null)) {
          tcg.push({ key: k, label: prettyVariant(k), market: v.marketPrice != null ? v.marketPrice : v.midPrice, low: v.lowPrice, high: v.highPrice });
        }
      });
      tcg.sort(function (a, b) { return (b.market || 0) - (a.market || 0); });
    }
    var cm = pricing.cardmarket || null;
    return {
      tcg: tcg,
      tcgUpdated: tp && tp.updated ? tp.updated : null,
      cardmarket: cm ? { trend: cm.trend, avg30: cm.avg30, trendHolo: cm['trend-holo'], unit: cm.unit || 'EUR' } : null
    };
  }
  function imageUrl(card, quality) { return card && card.image ? card.image + '/' + (quality || 'low') + '.webp' : null; }

  function lookupLinks(card, slab) {
    var setName = card.set && card.set.name ? card.set.name : '';
    var q = (card.name + ' ' + setName + ' ' + card.localId).trim();
    var e = encodeURIComponent;
    var gradedQ = slab && slab.grader ? q + ' ' + slab.grader + (slab.grade ? ' ' + slab.grade : '') : q;
    var links = {
      ebaySold: 'https://www.ebay.com/sch/i.html?_nkw=' + e(gradedQ) + '&LH_Sold=1&LH_Complete=1',
      priceCharting: 'https://www.pricecharting.com/search-products?type=prices&q=' + e(q),
      psaPop: 'https://www.google.com/search?q=' + e('PSA population report ' + q)
    };
    if (slab && slab.cert) {
      if (slab.grader === 'PSA' || !slab.grader) links.cert = 'https://www.psacard.com/cert/' + e(slab.cert);
      else if (slab.grader === 'CGC') links.cert = 'https://www.cgccards.com/certlookup/' + e(slab.cert) + '/';
      else links.cert = 'https://www.google.com/search?q=' + e(slab.grader + ' cert ' + slab.cert);
    }
    return links;
  }

  var api = { API: API, parseNumber: parseNumber, parseNumbers: parseNumbers, parseSetCode: parseSetCode,
    parseName: parseName, parseOcr: parseOcr, parseSlab: parseSlab, parseLabel: parseLabel, romaji: romaji, parseCert: parseCert, sameNumber: sameNumber, normNumber: normNumber,
    nameSim: nameSim, letters: letters, loadIndex: loadIndex, index: index, matchCard: matchCard, matchSlab: matchSlab, Evidence: Evidence,
    nameSearch: nameSearch, typedSearch: typedSearch, cardId: cardId, indexImage: indexImage,
    searchByName: searchByName, getCard: getCard, identify: identify, priceSummary: priceSummary,
    imageUrl: imageUrl, lookupLinks: lookupLinks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CardCore = api;
})(this);
