# Filthy Hits Stream Tools - setup

## What it is
A home-screen app (PWA) for the spare iPhone, plus a giveaway wheel for OBS on the same site.

Phone app:
- **SCAN CARD** - camera stays on; reads the card's name and number on the phone (free, no account); shows TCGplayer market price per variant, price range, Europe trend, HP/type/artist, plus EBAY SOLD / GRADED PRICES / PSA POP buttons. TYPE IT is the fallback.

OBS giveaway wheel (wheel/ folder; setup steps at wheel/setup.html):
- `wheel/index.html` = on-stream wheel, OBS Browser Source 1080x1080, transparent. Add `?count=0` to hide the count pill.
- `wheel/panel.html` = control panel, OBS Custom Browser Dock. Add buyers, spin, undo, remove, buyer feed link, settings.
- Both share browser storage inside OBS and talk over BroadcastChannel (works because both load from the same https site). Rules in lib/giveaway-core.js (Dec 21 2026): per stream only. Tap **Start new stream** at the top of the panel before each stream; it wipes the wheel and this stream's winners. eBay Live buyers only. No duplicates on the wheel. A winner is removed and can't be added again that stream, but can win again next stream if they buy again.
- Tests: `node test/core.test.js` (rules + feed parsing) and `test/wheel-sync.html` in a browser (panel drives, on-stream page checked).

## Why it needs a link (and why that's zero maintenance)
iPhones only allow the camera inside an app opened from an **https** link. The walk-away route is **GitHub Pages**: free and static, with no server, bills or updates. Once it's up, the phone keeps working by itself.

One-time steps:
1. Create a free GitHub account for Filthy Hits (owned by them).
2. Upload the contents of this folder to a new public repo, e.g. `fh-tools`.
3. Repo Settings > Pages > Deploy from branch `main` / root.
4. On the iPhone, open `https://<account>.github.io/fh-tools/` in **Safari** > Share > **Add to Home Screen**.
5. Open it from the home-screen icon and allow the camera. Settings > Display > Auto-Lock > Never.

## Local preview (PC)
`node serve.js 8795` then open http://localhost:8795 (no camera on the phone without https).

## Tests
`node test/core.test.js` - wheel rules, OCR parsing, live TCGdex lookups.

## Adding a feature later
1. Add `<section class="tool" id="tool-NAME">` to index.html.
2. Add `tools/NAME.js` that calls `FH.registerTool({ id, label, icon, init, onShow, settingsHtml, settingsMount })`.
3. Add its `<script>` tag and bump `CACHE` in sw.js. A new tab appears automatically.

## Known limits (v1)
- PSA pop by card name: no free source. The PSA POP button searches for it. A live pop count needs a PSA API token (cert lookups) or a paid feed.
- Auto-adding buyers: Settings has an "eBay buyer feed link" (JSON or published Google Sheet CSV). Rows marked as another platform are ignored. If the sheet has a Time/Date column, only buyers after "Start new stream" count; without one, rows already in the sheet when the stream started are ignored. Filling that sheet from eBay needs their seller access. Manual add works now.
- Prices come from TCGdex (TCGplayer + Cardmarket data). pokemontcg.io keys stop working on Mar 1, 2027, so it isn't used.
- Card reading needs a clear view of the name and the bottom number. Holo glare can block it; tilt the card slightly.
