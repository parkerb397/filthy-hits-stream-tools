// Removed buyers must not come back when the buyer feed is polled again. Run: node test/removed.test.js
const assert = require('assert');
const { Giveaway } = require('../lib/giveaway-core.js');

const g = new Giveaway();
g.addMany(['ash', 'misty'], 'feed');
g.removeEntry('ash');
assert.strictEqual(g.add('ash', 'feed').reason, 'removed', 'feed cannot re-add a removed buyer');
const reloaded = new Giveaway(JSON.parse(JSON.stringify(g.s)));
assert.strictEqual(reloaded.add('ash', 'feed').reason, 'removed', 'still removed after a reload');
assert(reloaded.add('ash', 'manual').ok, 'typing the name adds them back');

reloaded.clearWheel();
assert.strictEqual(reloaded.add('misty', 'feed').reason, 'removed', 'a cleared wheel stays cleared');
reloaded.startNewStream();
assert(reloaded.add('misty', 'feed').ok, 'a new stream starts fresh');
console.log('removed-buyer checks passed');
