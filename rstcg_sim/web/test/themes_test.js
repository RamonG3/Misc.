// The colour themes (THEMES_BRIEF.md): node web/test/themes_test.js  -> must end "all passed"
// Reads the palettes out of web/arena.src.html and checks, for every theme:
//   - it is in packs.js THEMES and has a palette (and the other way round), and web/themes.py --check is clean;
//   - every token Classic has is set, to a real colour;
//   - every text-on-surface pair the page uses reads: fail below 3.0, warn below 4.5. A pair already under 3.0 in
//     Classic (KNOWN) may not get worse by more than 10%, rather than loosening the threshold for everyone.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const P = require('../packs.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'arena.src.html'), 'utf8');
let fails = 0, warns = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };
const triples = (body) => Object.fromEntries([...body.matchAll(/--k-([0-9a-f]{6}):\s*(\d+),(\d+),(\d+);/g)].map((m) => [m[1], [+m[2], +m[3], +m[4]]]));
const rootBody = src.slice(src.indexOf(':root {'), src.indexOf('}', src.indexOf(':root {')));
const classic = triples(rootBody);
const pal = { classic };
for (const m of src.matchAll(/\[data-theme="([a-z]+)"\] \{([^}]*)\}/g)) pal[m[1]] = triples(m[2]);
// the catalogue and the palettes match
for (const id of Object.keys(P.THEMES)) ok(pal[id], `${id} is sold but has no palette`);
for (const id of Object.keys(pal)) ok(P.THEMES[id], `${id} has a palette but isn't in packs.js THEMES`);
ok(P.THEMES.classic && P.THEMES.classic.price === 0, 'Classic is free');
for (const [id, t] of Object.entries(P.THEMES)) if (id !== 'classic') ok(t.price === P.THEME_COST && t.name && t.note, `${id}: a name, a note and the price`);
try { execFileSync('python3', [path.join(__dirname, '..', 'themes.py'), '--check']); } catch (e) { ok(false, 'web/themes.py --check: the palettes in the page are out of date (run python web/themes.py)'); }
// every token everywhere
const keys = Object.keys(classic);
ok(keys.length > 40, `Classic has its tokens (${keys.length})`);
for (const [id, p] of Object.entries(pal)) for (const k of keys) ok(p[k] && p[k].every((v) => v >= 0 && v <= 255), `${id}: --k-${k}`);
// every token used in the page exists
for (const m of src.matchAll(/--k-([0-9a-f]{6})\b/g)) ok(classic[m[1]], `--k-${m[1]} is used but not defined`);
// contrast
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// [text, surface, what]
const PAIRS = [
  ['e9dfc7', '1a1410', 'body text (cream) on the darkest panels'],
  ['e9dfc7', '1d1713', 'body text on a panel'],
  ['cdbf9f', '1d1713', 'muted text on a panel'],
  ['8f8268', '1d1713', 'faint text on a panel'],
  ['f3d27a', '1d1713', 'titles on a panel'],
  ['f3d27a', '1a1410', 'titles and numbers on the darkest panels'],
  ['f1e7cf', '2b221b', 'button words (parchment) on a button'],
  ['f3d27a', '221a14', 'a Store tile\'s name'],
  ['cdbf9f', '221a14', 'a Store tile\'s note'],
  ['1a1410', 'c9a54b', 'words on a pressed button or tab'],
  ['1a1410', 'f3d27a', 'words on a bright chip (WEARING, the deck number)'],
  ['fff3d1', '7a2618', 'words on the big red buttons (Play, End turn)'],
  ['fff3d1', 'b5532f', 'words on the big red buttons, their bright middle'],
  ['f3d27a', '241c16', 'titles on a list button'],
  ['e9dfc7', '120e0b', 'words in a text box'],
];
const KNOWN = {};
for (const [t, s, what] of PAIRS) { const r = ratio(classic[t], classic[s]); if (r < 3) KNOWN[t + '/' + s] = r; }
for (const [id, p] of Object.entries(pal)) {
  for (const [t, s, what] of PAIRS) {
    const r = ratio(p[t], p[s]), known = KNOWN[t + '/' + s];
    if (known) ok(r >= known * 0.9, `${id}: ${what} ${r.toFixed(2)} (Classic ${known.toFixed(2)})`);
    else if (r < 3) ok(false, `${id}: ${what} reads at ${r.toFixed(2)}`);
    else if (r < 4.5) { warns++; console.log(`warn ${id}: ${what} ${r.toFixed(2)}`); }
  }
}
// no two themes alike: the chrome and the surfaces together differ from every other theme's
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ids = Object.keys(pal);
for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
  const a = pal[ids[i]], b = pal[ids[j]];
  const d = dist(a.c9a54b, b.c9a54b) + dist(a['2b221b'], b['2b221b']) * 2 + dist(a.b5532f, b.b5532f) * 0.5 + dist(a.f3d27a, b.f3d27a) * 0.5;
  ok(d > 60, `${ids[i]} and ${ids[j]} look too alike (${d.toFixed(0)})`);
}
console.log(`${ids.length} palettes, ${keys.length} tokens, ${PAIRS.length} pairs each; ${Object.keys(KNOWN).length} known low in Classic; ${warns} warnings`);
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
