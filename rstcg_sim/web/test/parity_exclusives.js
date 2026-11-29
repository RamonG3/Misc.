// Skill exclusives parity (2026-11-29): host decks holding each new card (EXCLUSIVES_BRIEF.md's tests) against the
// starter and tournament field, in the JS engine and bot. Compare with `python web/test/parity_exclusives.py N`.
//   node web/test/parity_exclusives.js 60 [--compare]     (--compare runs the Python side too)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const R = require('../engine.js');
const { HeuristicBot } = require('../bot.js');
R.setData(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.json'), 'utf8')));
const N = +(process.argv[2] || 60);
const SPEC = JSON.parse(fs.readFileSync(path.join(__dirname, 'parity_exclusives.json'), 'utf8'));
const D = Object.fromEntries(R.DECKS.map((d) => [d.name, { ...d.cards }]));
const FIELD = R.DECKS.filter((d) => d.group === 'Starter decks' || d.group === 'Tournament decks').map((d) => d.name);
const swap = (deck, out, add) => { const d = { ...deck }; for (const [k, n] of Object.entries(out)) { d[k] -= n; if (!d[k]) delete d[k]; } for (const [k, n] of Object.entries(add)) d[k] = (d[k] || 0) + n; return d; };
for (const [name, [base, out, add]] of Object.entries(SPEC.hosts)) D[name] = swap(D[base], out, add);
(async () => {
  const js = {};
  for (const [card, host, out, k] of SPEC.tests) {
    const deck = swap(D[host], { [out]: k }, { [card]: k });
    let w = 0, n = 0;
    for (const opp of FIELD) for (let s = 0; s < N; s++) for (const seat of [0, 1]) {
      const ds = [null, null]; ds[seat] = deck; ds[1 - seat] = D[opp];
      const g = new R.Game(ds, [new HeuristicBot(2 * s + 1 + 7 * seat), new HeuristicBot(2 * s + 2 + 7 * seat)], 800000 + s);
      await g.run();
      w += g.winner === seat; n++;
    }
    js[`${card} in ${host}`] = 100 * w / n;
  }
  if (!process.argv.includes('--compare')) { for (const [k, v] of Object.entries(js)) console.log(`${k.padEnd(40)} ${v.toFixed(1)}%`); return; }
  const py = JSON.parse(execFileSync('python3', [path.join(__dirname, 'parity_exclusives.py'), String(N)], { encoding: 'utf8', maxBuffer: 1 << 24 }));
  let worst = 0;
  for (const k of Object.keys(js)) { const d = js[k] - py[k]; worst = Math.max(worst, Math.abs(d)); console.log(`${k.padEnd(40)} js ${js[k].toFixed(1)}%  py ${py[k].toFixed(1)}%  ${d >= 0 ? '+' : ''}${d.toFixed(1)}`); }
  const se = 100 * Math.sqrt(0.25 / (2 * N * FIELD.length)) * Math.SQRT2;    // the standard error of a difference
  console.log(`largest gap ${worst.toFixed(1)} points; noise about ±${(2 * se).toFixed(1)} (two standard errors)`);
})();
