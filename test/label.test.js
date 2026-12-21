// v3.9 label-first slab reading (node). Run: node test/label.test.js
// The Pikachu McDonald's M-P promo the Commander kept failing on, plus guards that must never pick a wrong card.
const fs = require('fs'), path = require('path');
const C = require('../lib/card-core.js');
C.loadIndex(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'cards.json'), 'utf8')));
let pass = 0, fail = 0;
function check(label, ok, extra) { if (ok) pass++; else fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '  (' + extra + ')' : '')); }
const id = r => r.best ? C.cardId(r.best) : null;

check('romaji: ピカチュウ -> pikachu', C.romaji('ピカチュウ') === 'pikachu', C.romaji('ピカチュウ'));
check('romaji: リザードン -> rizadon', C.romaji('リザードン') === 'rizadon', C.romaji('リザードン'));

// What the OCR returns for the PSA label (left column + right column merged per line).
const clean = '2025 POKEMON M-P JP #020\nPIKACHU GEM MT\nMcDONALD\'S 10\n134328464';
let r = C.matchSlab(clean, '');
check('clean label -> ja-M-P-020 sure', id(r) === 'ja-M-P-020' && r.confidence === 'sure', id(r) + ' ' + r.confidence);
check('grade 10 read', r.slab.grade === '10', r.slab.grade);
check('cert 134328464 read', r.slab.cert === '134328464', r.slab.cert);
check('label language JP', r.slab.lang === 'ja');
check('label name PIKACHU', r.slab.labelName === 'PIKACHU', r.slab.labelName);

// Sloppy warm-light read: O for 0 in the number, mangled set dash, extra junk, PSA word present.
const sloppy = 'PSA 2025 POKEMON M P JP #O2O\nPIKACHU GEM MT\nMcDONALDS 10\n134328464 |||';
r = C.matchSlab(sloppy, '');
check('sloppy label never shows a wrong card', !r.best || r.confidence === 'weak' || id(r) === 'ja-M-P-020', id(r) + ' ' + r.confidence);
check('sloppy label still gives the label (or the card)', id(r) === 'ja-M-P-020' || !!r.labelOnly, JSON.stringify(r.labelOnly));

// Same label WITHOUT the JP mark: must not resolve to an English Pikachu.
r = C.matchSlab('2025 POKEMON M-P #020\nPIKACHU GEM MT\nMcDONALD\'S 10\n134328464', '');
check('no JP mark -> no English Pikachu substituted', !(r.best && r.confidence !== 'weak' && r.best.set.lang !== 'ja'), id(r) + ' ' + r.confidence);

// A card the index doesn't have: label comes back, nothing substituted.
r = C.matchSlab('2025 POKEMON ZZ-P JP #777\nPIKACHU GEM MT\nMcDONALD\'S 10\n134328465', '');
check('unknown JP promo -> label only, no card', (!r.best || r.confidence === 'weak') && r.labelOnly && r.labelOnly.number === '777', JSON.stringify(r.labelOnly));

// English slab that worked before still works.
r = C.matchSlab('2023 POKEMON MEW 151\nCHARIZARD EX\n#199 HOLO\nGEM MT 10\n72458193', '');
check('English 151 Charizard ex #199 still sure', id(r) === 'sv03.5-199' && r.confidence === 'sure', id(r) + ' ' + r.confidence);

// Regression (v3.9 suite): a Japanese 151 slab label with no JP mark, read as "HOLO ... SE": HOLO is not a name.
r = C.matchSlab('HOLO #201 GEM MT 10 97554660 SE', '');
check('variety word HOLO never becomes the card name', r.slab.labelName !== 'HOLO' && !(r.labelOnly && /HOLO/.test(r.labelOnly.name)), JSON.stringify(r.labelOnly));

console.log(fail ? 'LABEL TESTS: ' + fail + ' FAILED' : 'LABEL TESTS: ALL ' + pass + ' PASSED');
process.exit(fail ? 1 : 0);
