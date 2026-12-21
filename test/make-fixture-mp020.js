// Placeholder for the Japanese McDonald's Pikachu promo (PROMO 020/M-P, Illus. Yuu Nishida, (c)2025, reg H).
// TCGdex has no picture of this card, so this stand-in reproduces its layout: yellow frame, Japanese name,
// HP 70, Pikachu at a table with burger, fries and orange juice, the "M" badge, and the promo number.
// Run: node test/make-fixture-mp020.js  -> test/fixtures/ja_M-P_020.png
const path = require('path');
let sharp;
try { sharp = require(path.join(__dirname, '..', 'tools', 'card-art-build', 'node_modules', 'sharp')); }
catch (e) { sharp = require(path.join(__dirname, '..', '..', '..', '..', 'tools', 'card-art-build', 'node_modules', 'sharp')); }
const W = 630, H = 880;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect width="${W}" height="${H}" rx="26" fill="#f2cf2a"/>
<rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="14" fill="#f7e9a8"/>
<text x="40" y="78" font-family="Yu Gothic, Meiryo, MS Gothic, sans-serif" font-size="44" font-weight="bold" fill="#111">ピカチュウ</text>
<text x="452" y="78" font-family="Arial" font-size="40" font-weight="bold" fill="#111">HP70</text>
<circle cx="568" cy="64" r="20" fill="#f5c400" stroke="#111" stroke-width="3"/>
<rect x="44" y="100" width="${W - 88}" height="370" fill="#ffe6b3" stroke="#b08a2e" stroke-width="5"/>
<rect x="44" y="360" width="${W - 88}" height="110" fill="#c46b2b"/>
<ellipse cx="240" cy="290" rx="95" ry="88" fill="#ffd21f" stroke="#222" stroke-width="4"/>
<polygon points="180,215 150,120 205,200" fill="#ffd21f" stroke="#222" stroke-width="4"/>
<polygon points="300,215 335,120 280,200" fill="#ffd21f" stroke="#222" stroke-width="4"/>
<circle cx="210" cy="275" r="10" fill="#111"/><circle cx="270" cy="275" r="10" fill="#111"/>
<circle cx="185" cy="305" r="16" fill="#e8403a"/><circle cx="295" cy="305" r="16" fill="#e8403a"/>
<ellipse cx="400" cy="360" rx="62" ry="22" fill="#d9902d"/><rect x="340" y="362" width="124" height="18" fill="#5a2d12"/>
<rect x="342" y="380" width="120" height="10" fill="#3f9b3a"/><ellipse cx="400" cy="398" rx="62" ry="16" fill="#d9902d"/>
<rect x="480" y="320" width="56" height="80" fill="#d92b20"/>
<rect x="486" y="282" width="8" height="42" fill="#f7c948"/><rect x="498" y="276" width="8" height="48" fill="#f7c948"/><rect x="510" y="284" width="8" height="40" fill="#f7c948"/><rect x="522" y="280" width="8" height="44" fill="#f7c948"/>
<rect x="100" y="330" width="44" height="70" rx="6" fill="#ff9a1a" stroke="#fff" stroke-width="3"/>
<rect x="500" y="420" width="44" height="40" rx="6" fill="#d92b20"/>
<text x="506" y="452" font-family="Arial Black, Arial" font-size="34" font-weight="bold" fill="#ffc72c">M</text>
<text x="60" y="500" font-family="Arial" font-size="20" fill="#333">Illus. Yuu Nishida</text>
<circle cx="70" cy="570" r="16" fill="#f5c400" stroke="#111" stroke-width="2"/>
<text x="100" y="580" font-family="Yu Gothic, Meiryo, MS Gothic, sans-serif" font-size="34" font-weight="bold" fill="#111">でんじスパーク</text>
<text x="500" y="580" font-family="Arial" font-size="34" font-weight="bold" fill="#111">10</text>
<text x="70" y="625" font-family="Yu Gothic, Meiryo, sans-serif" font-size="20" fill="#333">相手のポケモン1匹に、10ダメージ。</text>
<line x1="44" y1="700" x2="${W - 44}" y2="700" stroke="#b08a2e" stroke-width="2"/>
<text x="48" y="830" font-family="Arial" font-size="20" font-weight="bold" fill="#111">H  PROMO 020/M-P</text>
<text x="400" y="830" font-family="Arial" font-size="16" fill="#333">©2025 Pokémon</text>
</svg>`;
sharp(Buffer.from(svg)).png().toFile(path.join(__dirname, 'fixtures', 'ja_M-P_020.png')).then(i => console.log('wrote ja_M-P_020.png', i.width + 'x' + i.height));
