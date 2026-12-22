// Browser stress suite: open index.html?suite=1&fake=test/fixtures/<any>.png  (optional &pass=easy|hard|rough)
// Feeds every fixture in test/fixtures/list.json through the REAL camera pipeline (synthetic camera).
// OK = right card locked. WRONG = a different card locked (the dangerous kind). MISS = nothing locked in time.
(function () {
  var q = new URLSearchParams(location.search);
  var all = [
    { name: 'easy', blur: 0.6, rot: 0.015, scale: 0.95 },
    { name: 'hard', blur: 1.1, rot: -0.04, scale: 0.88 },
    { name: 'rough', blur: 1.6, rot: 0.06, scale: 0.82 }
  ];
  var passes = q.get('pass') ? all.filter(function (p) { return q.get('pass').split(',').indexOf(p.name) >= 0; }) : all.slice(0, 2);
  var LIMIT = Number(q.get('limit') || 9000);
  var out = document.createElement('pre');
  out.id = 'suiteOut';
  out.style.cssText = 'position:fixed;inset:auto 0 0 0;max-height:45vh;overflow:auto;background:#000;color:#9f9;font:11px monospace;z-index:999;padding:8px;margin:0';
  document.body.appendChild(out);
  var tally = {};
  function log(s) { out.textContent += s + '\n'; }
  function runOne(pass, f) {
    return new Promise(function (res) {
      var S = FH.scanner.state;
      if (FH.closeSheet) FH.closeSheet();           // a "which one?" sheet left open from the last card
      FH.scanner.setFake('test/fixtures/' + f.file, f.slab || null);
      var t0 = Date.now(), f0 = S.frames;
      var first = null, tFirst = 0, SETTLE = Number(q.get('settle') || 2500);
      (function wait() {
        setTimeout(function () {
          S.fakeState.blur = pass.blur; S.fakeState.rot = pass.rot; S.fakeState.scale = pass.scale;
          var got = S.shownId && S.shownId !== 'pick' ? S.shownId : null;
          // v3.8: note the first card shown, then give it SETTLE ms to correct itself (language twins).
          if (got && !first) { first = got; tFirst = Date.now() - t0; }
          if ((first && Date.now() - t0 - tFirst >= SETTLE) || (!first && Date.now() - t0 > LIMIT)) {
            var T = tally[pass.name] = tally[pass.name] || { ok: 0, wrong: 0, miss: 0, ms: [], firstWrong: 0, fixed: 0 };
            var verdict = !got ? 'MISS' : got === f.id ? 'OK' : 'WRONG';
            if (first && first !== f.id) { T.firstWrong++; if (verdict === 'OK') T.fixed++; }
            if (verdict === 'OK') { T.ok++; T.ms.push(tFirst); } else if (verdict === 'WRONG') T.wrong++; else T.miss++;
            var grade = f.slab ? ' grade=' + (S.slabInfo.grader || '-') + ' ' + (S.slabInfo.grade || '-') + ' cert=' + (S.slabInfo.cert || '-') : '';
            if (!f.slab && (S.slabProof || S.slabInfo.grader || document.querySelector('#cardInfo .badge.grade'))) grade += ' FALSE-GRADED';
            if (got && !/^ja-/.test(f.id) && /^(label:)?ja/.test(got)) grade += ' FALSE-JAPANESE';
            log(verdict + ' ' + pass.name + ' ' + (f.slab ? '[SLAB] ' : '') + f.id + ' ' + f.name + ' -> ' + (got || S.shownId || 'nothing') +
              (first && first !== got ? ' (first ' + first + ')' : '') + ' ' +
              tFirst + 'ms ' + (S.frames - f0) + 'fr lg=' + (S.lastArt ? S.lastArt.langGap + '/' + S.lastArt.card.set.lang : '-') + ' lang=' + S.lang + ' ' + S.last.phase + (S.last.found ? '+edges' : '') + grade +
              (verdict === 'OK' ? '' : ' | top:' + JSON.stringify(S.last.nameText.replace(/\s+/g, ' ').slice(0, 50)) + ' bot:' + JSON.stringify(S.last.numText.replace(/\s+/g, ' ').slice(0, 70))));
            return res();
          }
          wait();
        }, 80);
      })();
    });
  }
  Promise.all([FH.cardIndex, fetch('test/fixtures/list.json').then(function (r) { return r.json(); })])
    .then(function (x) {
      var list = x[1];
      if (q.get('only') === 'ja') list = list.filter(function (f) { return f.ja; });      // Japanese fixtures only
      else if (q.get('only') === 'en') list = list.filter(function (f) { return !f.ja; });
      return new Promise(function (r) { (function w() { FH.scanner.state.workers ? r(list) : setTimeout(w, 200); })(); });
    })
    .then(function (list) {
      var chain = Promise.resolve();
      passes.forEach(function (p) { list.forEach(function (f) { chain = chain.then(function () { return runOne(p, f); }); }); });
      return chain;
    }).then(function () {
      Object.keys(tally).forEach(function (k) {
        var T = tally[k], ms = T.ms.slice().sort(function (a, b) { return a - b; });
        log('SUMMARY ' + k + ': ok ' + T.ok + ', wrong ' + T.wrong + ', miss ' + T.miss + ', first-shown wrong ' + T.firstWrong + ' (self-fixed ' + T.fixed + '), median lock ' + (ms[ms.length >> 1] || '-') + 'ms');
      });
      log('SUITE DONE');
    });
})();
