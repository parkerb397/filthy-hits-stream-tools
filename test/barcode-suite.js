// v3.5 browser suite: slab barcodes, cert memory, tap to scan.
// Open index.html?bsuite=1&fake=test/fixtures/sv_sv03.5_199.png  -> results in #suiteOut, ends with "BSUITE DONE".
(function () {
  var out = document.createElement('pre');
  out.id = 'suiteOut';
  out.style.cssText = 'position:fixed;inset:auto 0 0 0;max-height:45vh;overflow:auto;background:#000;color:#9f9;font:11px monospace;z-index:999;padding:8px;margin:0';
  document.body.appendChild(out);
  var pass = 0, fail = 0;
  function log(s) { out.textContent += s + '\n'; }
  function check(label, ok, extra) { if (ok) pass++; else fail++; log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  (' + extra + ')' : '')); if (!ok && window.bsDiag) log('     ' + window.bsDiag()); }
  function until(f, ms) {
    return new Promise(function (res) {
      var t0 = Date.now();
      (function w() { var v = f(); if (v || Date.now() - t0 > ms) res({ ok: !!v, ms: Date.now() - t0 }); else setTimeout(w, 50); })();
    });
  }
  var S = FH.scanner.state;
  var LINES = ['2023 POKEMON MEW 151', 'CHARIZARD EX', '#199   HOLO', 'GEM MT 10'];   // no cert printed: it must come from the code
  function slab(code, h) { return { color: '#c8102e', lines: LINES.slice(), codeUrl: 'test/fixtures/' + code, codeH: h }; }
  function look(o) { S.fakeState.blur = o.blur; S.fakeState.rot = o.rot; S.fakeState.scale = o.scale; }

  function run() {
    var P = FH.scanner.parseCode;
    check('parse PSA QR link', JSON.stringify(P('https://www.psacard.com/cert/87654321')) === '{"grader":"PSA","cert":"87654321"}');
    check('parse bare barcode digits', P('87654321').cert === '87654321');
    check('parse CGC link', P('https://www.cgccards.com/certlookup/4125893001/').grader === 'CGC');
    check('ignore junk', P('HELLO') === null);
    localStorage.removeItem('fh.certmap.v1');
    function diag() {
      return 'hidden=' + document.hidden + ' frames=' + S.frames + ' looks=' + S.looks + ' busy=' + S.busy + ' phase=' + S.phase +
        ' bcFails=' + FH.scanner.bc.fails + ' bcErr=' + (FH.scanner.bc.err || '-') + ' slab=' + JSON.stringify(S.slabInfo);
    }
    window.bsDiag = diag;

    var steps = [
      function () {   // 0) the reader itself, on a clean image
        var img = new Image(); img.src = 'test/fixtures/code-psa-qr.png';
        return img.decode().then(function () {
          var c = document.createElement('canvas'); c.width = img.width + 40; c.height = img.height + 40;
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 20, 20);
          return FH.scanner.barcodeReady().then(function (Z) { return Z.readBarcodes(g.getImageData(0, 0, c.width, c.height), { formats: ['QRCode'] }); });
        }).then(function (l) { check('barcode reader decodes a clean QR', l.length && l[0].text.indexOf('87654321') > 0, JSON.stringify(l.map(function (b) { return b.text; }))); })
          .catch(function (e) { check('barcode reader decodes a clean QR', false, String(e)); })
          .then(function () { log('diag ' + diag()); });
      },
      function () {   // 1) PSA QR code on the label
        FH.scanner.setFake('test/fixtures/sv_sv03.5_199.png', slab('code-psa-qr.png', 0.78));
        look({ blur: 0.8, rot: 0.02, scale: 0.92 });
        return until(function () { return S.slabInfo.cert === '87654321'; }, 8000).then(function (r) {
          check('QR on a PSA label read', r.ok, r.ms + 'ms, grader=' + S.slabInfo.grader);
          return until(function () { return S.shownId; }, 8000);
        }).then(function (r) {
          check('slab with QR locks on the right card', S.shownId === 'sv03.5-199', 'got ' + S.shownId + ' in ' + r.ms + 'ms');
          return until(function () { return (JSON.parse(localStorage.getItem('fh.certmap.v1') || '{}'))['87654321']; }, 4000);
        }).then(function (r) { check('cert remembered on the phone', r.ok); });
      },
      function () {   // 2) Code 128 barcode (older PSA / CGC style)
        FH.scanner.setFake('test/fixtures/sv_sv03.5_199.png', slab('code-cgc-128.png', 0.42));
        look({ blur: 0.8, rot: -0.02, scale: 0.92 });
        return until(function () { return S.slabInfo.cert === '4125893001'; }, 8000).then(function (r) {
          check('Code 128 barcode on a label read', r.ok, r.ms + 'ms');
        });
      },
      function () {   // 3) Same PSA slab again, art badly blurred: the cert alone must bring it back
        FH.scanner.setFake('test/fixtures/sv_sv03.5_199.png', slab('code-psa-qr.png', 0.78));
        look({ blur: 2.2, rot: 0.03, scale: 0.92 });
        return until(function () { return S.shownId; }, 8000).then(function (r) {
          check('known slab recognised by cert memory', S.shownId === 'sv03.5-199', 'got ' + S.shownId + ' in ' + r.ms + 'ms');
        });
      },
      function () {   // 4) Tap the camera: a careful scan of a raw card
        FH.scanner.setFake('test/fixtures/base_base1_4.png', null);
        look({ blur: 1.0, rot: 0.03, scale: 0.9 });
        return new Promise(function (r) { setTimeout(r, 450); }).then(function () {
          S.shownId = null;
          document.getElementById('camBox').dispatchEvent(new MouseEvent('click', { bubbles: true }));
          check('tapping the camera starts a careful scan', !!S.deep || !!S.shownId);
          return until(function () { return S.shownId || !document.getElementById('sheet').hidden; }, 5000);
        }).then(function (r) {
          check('tap scan finds the card', S.shownId === 'base1-4', 'got ' + S.shownId + ' in ' + r.ms + 'ms');
        });
      },
      function () {   // 5) Tap on a blank view: no crash, honest message, scanner keeps going
        FH.scanner.setFake('test/fixtures/none.png', null);
        return new Promise(function (r) { setTimeout(r, 500); }).then(function () {
          S.shownId = null; FH.closeSheet();
          FH.scanner.deepScan();
          return until(function () { return !S.deep; }, 6000);
        }).then(function (r) {
          check('tap on empty view finishes cleanly', r.ok && !S.busy, document.getElementById('scanStatus').textContent);
        });
      }
    ];
    var chain = Promise.resolve();
    steps.forEach(function (s) { chain = chain.then(s).catch(function (e) { check('step threw', false, e && e.message); }); });
    chain.then(function () { log('BSUITE DONE ' + pass + ' passed, ' + fail + ' failed'); });
  }
  // Wait for the index and the fake camera to be ready.
  (function ready() {
    if (S.fakeState && S.art && CardCore.index()) setTimeout(run, 800); else setTimeout(ready, 200);
  })();
})();
