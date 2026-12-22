// v4.3: raw cards must not read as graded. Run: node test/detect.test.js
const assert = require('assert'), path = require('path');
const C = require('../lib/card-core.js');
C.loadIndex(require('../data/cards.json'));
const slab = t => C.matchSlab(t, '').slab;
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('PASS', name); };

t('TAG TEAM card text is not a TAG grade', () => {
  const s = slab('Pikachu & Zekrom GX\nTAG TEAM\n33/181');
  assert.ok(!s.grader && !s.grade, JSON.stringify(s));
});
t('a line ending in a number is not a grade', () => {
  const s = slab('Charizard HP 120\nFire Spin 100\nretreat 3');
  assert.ok(!s.grader && !s.grade, JSON.stringify(s));
});
t('a real PSA label still reads', () => {
  const s = slab('2023 POKEMON MEW 151\nCHARIZARD EX\n#199\nGEM MT 10\n72458193');
  assert.strictEqual(s.grader, 'PSA'); assert.strictEqual(s.grade, '10');
});
t('a real TAG label still reads', () => {
  assert.strictEqual(slab('TAG GRADING\nPIKACHU\nGEM MINT 10').grader, 'TAG');
});
console.log('DETECT TESTS: ALL ' + pass + ' PASSED');
