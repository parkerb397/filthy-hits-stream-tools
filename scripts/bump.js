// node scripts/bump.js 4.0.0  -> sets the version in app.js, sw.js and version.json together
const fs = require('fs'), path = require('path'), v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) { console.error('usage: node scripts/bump.js X.Y.Z'); process.exit(1); }
const R = f => path.join(__dirname, '..', f);
let a = fs.readFileSync(R('app.js'), 'utf8'), s = fs.readFileSync(R('sw.js'), 'utf8');
const a2 = a.replace(/var VERSION = '[\d.]+'/, "var VERSION = '" + v + "'");
const s2 = s.replace(/fh-tools-[\d.]+/g, 'fh-tools-' + v);
fs.writeFileSync(R('app.js'), a2); fs.writeFileSync(R('sw.js'), s2);
fs.writeFileSync(R('version.json'), JSON.stringify({ version: v }));
console.log('app.js', a !== a2, '| sw.js', s !== s2, '| version.json', fs.readFileSync(R('version.json'), 'utf8'));
