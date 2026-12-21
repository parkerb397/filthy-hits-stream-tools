/* Filthy Hits Stream Tools - card lookup core.
 * Reads OCR text, finds the card on TCGdex (free, no key), summarises prices.
 * Browser: window.CardCore. Node tests: module.exports.
 */
(function (root) {
  'use strict';
  var API = 'https://api.tcgdex.net/v2/en';

  var STOP = {};
  ('basic stage evolves evolve from put this card on the your trainer trainers item supporter stadium ' +
   'energy pokemon pokémon tool hp ability rule when knocked out tera mega break restored level lv ' +
   'and with into play turn').split(' ').forEach(function (w) { STOP[w] = true; });

  var VARIANT_LABELS = {
    'normal': 'Normal', 'holofoil': 'Holo', 'reverse-holofoil': 'Reverse Holo',
    '1st-edition': '1st Edition', '1st-edition-holofoil': '1st Ed. Holo', '1st-edition-normal': '1st Ed.',
    'unlimited': 'Unlimited', 'unlimited-holofoil': 'Unlimited Holo'
  };

  function digitsOnly(s) {
    return String(s || '').replace(/[Oo]/g, '0').replace(/[Il|!]/g, '1').replace(/[^0-9]/g, '');
  }

  // "025/198" -> {number:"25", total:198}; promo "SWSH050" -> {number:"SWSH50"}
  function parseNumber(text) {
    var t = String(text || '').replace(/\\/g, '/');
    var m = t.match(/([0-9OoIl]{1,3})\s*\/\s*([0-9OoIl]{2,3})/);
    if (m) {
      var n = digitsOnly(m[1]), tot = digitsOnly(m[2]);
      if (n && tot) return { number: String(parseInt(n, 10)), total: parseInt(tot, 10) };
    }
    var p = t.toUpperCase().match(/\b(SWSH|SVP|SV|SM|XY|BW|DP|HGSS|TG|GG)\s*-?\s*([0-9OIL]{1,3})\b/);
    if (p) {
      var d = digitsOnly(p[2]);
      if (d) return { number: p[1] + String(parseInt(d, 10)), total: null, promo: true };
    }
    return { number: null, total: null };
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

  function normNumber(id) {
    var s = String(id || '').toUpperCase();
    var m = s.match(/^([A-Z]*)0*(\d+)([A-Z]*)$/);
    return m ? m[1] + m[2] + m[3] : s;
  }
  function sameNumber(a, b) { return normNumber(a) === normNumber(b); }

  function getJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('Card database answered ' + r.status);
      return r.json();
    });
  }
  function searchByName(name) {
    return getJson(API + '/cards?name=' + encodeURIComponent(name) + '&pagination:itemsPerPage=250')
      .then(function (r) { return Array.isArray(r) ? r : []; });
  }
  function getCard(id) { return getJson(API + '/cards/' + encodeURIComponent(id)); }

  /* Returns {card, others, confidence:'sure'|'likely'} | {choices, confidence:'pick'} | null */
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

  function imageUrl(card, quality) { return card && card.image ? card.image + '/' + (quality || 'low') + '.png' : null; }

  function lookupLinks(card) {
    var q = (card.name + ' ' + (card.set && card.set.name ? card.set.name : '') + ' ' + card.localId).trim();
    var e = encodeURIComponent;
    return {
      ebaySold: 'https://www.ebay.com/sch/i.html?_nkw=' + e(q) + '&LH_Sold=1&LH_Complete=1',
      priceCharting: 'https://www.pricecharting.com/search-products?type=prices&q=' + e(q),
      psaPop: 'https://www.google.com/search?q=' + e('PSA population report ' + q)
    };
  }

  var api = { API: API, parseNumber: parseNumber, parseName: parseName, parseOcr: parseOcr, sameNumber: sameNumber,
    searchByName: searchByName, getCard: getCard, identify: identify, priceSummary: priceSummary,
    imageUrl: imageUrl, lookupLinks: lookupLinks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CardCore = api;
})(this);
