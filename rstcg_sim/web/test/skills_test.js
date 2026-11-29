// Skills (web/skills.js, SKILLS_BRIEF.md): the curve, the rewards, and XP counted beside real duels.
//   node web/test/skills_test.js [games per pairing=4]
// Must end "all passed". Checks that watching a duel never changes it (same moves, same result), that the
// count is the same on the page's engine and the referee's (async/await taken out), that every card in a
// player's deck that should give XP is in the table, and what each deck earns a duel (about 100 XP in the
// skill it's built around: the simulator's tuning, SKILLS_BRIEF.md).
const path = require('path');
const fs = require('fs');
const R = require('../engine.js');
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.json'), 'utf8'));
R.setData(DATA);
const { HeuristicBot } = require('../bot.js');
const L = require('../bot_levels.js');
const J = JSON.stringify;
const SK = require('../skills.js');

const N = +(process.argv[2] || 4);
let fails = 0, checks = 0;
const ok = (cond, what) => { checks++; if (!cond) { fails++; console.log('FAIL', what); } };

// ---------- the curve ----------
ok(SK.XP_AT[1] === 0 && SK.XP_AT[99] === 30000, `XP_AT[99] is 30000 (${SK.XP_AT[99]})`);
for (let l = 2; l <= 99; l++) ok(SK.XP_AT[l] > SK.XP_AT[l - 1], `XP_AT rises at ${l}`);
ok(SK.levelOf(0) === 1 && SK.levelOf(SK.XP_AT[10]) === 10 && SK.levelOf(SK.XP_AT[10] - 1) === 9 && SK.levelOf(1e9) === 99, 'levelOf');
ok(Math.abs(SK.XP_AT[50] - 3893) < 30 && Math.abs(SK.XP_AT[10] - 285) < 10, `the brief's table (L10 ${SK.XP_AT[10]}, L50 ${SK.XP_AT[50]})`);
{ const p = SK.progress(SK.XP_AT[20] + 5); ok(p.level === 20 && p.into === 5 && p.need === SK.XP_AT[21] - SK.XP_AT[20], 'progress'); }
ok(SK.progress(40000).level === 99 && SK.progress(40000).frac === 1, 'progress at 99');

// ---------- rewards ----------
ok(JSON.stringify(SK.rewardsBetween(0, SK.XP_AT[45])) === '[10,20,30,40]', 'rewardsBetween 1 -> 45');
ok(JSON.stringify(SK.rewardsBetween(SK.XP_AT[45], 30000)) === '[50,60,70,80,90,99]', 'rewardsBetween 45 -> 99');
ok(JSON.stringify(SK.rewardKeys('Attack', 60)) === '["Attack:60:1","Attack:60:2"]' && JSON.stringify(SK.rewardKeys('Attack', 70)) === '["Attack:70"]', 'rewardKeys');
ok(SK.rewardKeys('Attack', 99).length === 0, 'icons have no keys yet');
ok(SK.gpOf('Cooking:90') === 2000 && SK.isPack('Cooking:40:1') && !SK.isPack('Cooking:40') && !SK.parseKey('Cooking:41') && !SK.parseKey('Fishing:10') && !SK.parseKey('Attack:60:3'), 'keys');
{ const a = SK.allowed(Object.fromEntries(SK.SKILLS.map((s) => [s, 30000]))); ok(a.gp === 33000 && a.packs === 30, `allowed at 99 everywhere: ${JSON.stringify(a)}`); }

// ---------- the table ----------
const NONE = new Set(['npc', 'quest', 'location', 'cape', 'teleport']);
for (const [n, c] of Object.entries(R.CARDS)) {
  if (c.story === 'boss' || NONE.has(c.kind) || /\(cut/.test(n)) continue;
  if (['Cloth', 'Leather', 'Law Rune', 'Varrock Teleport', 'Crumble'].includes(n)) continue;     // cut (cards.py RETIRED)
  ok(SK.XP_TABLE[n], `${n} (${c.kind}) gives XP`);
}
for (const n of Object.keys(SK.XP_TABLE)) ok(R.CARDS[n], `${n} is a card`);
// the exclusive cards (EXCLUSIVES_BRIEF.md): each skill's levels 50 and 80, matching cards.py's `skill`
for (const s of SK.SKILLS) for (const L of [50, 80]) {
  const n = SK.CARD_REWARDS[s][L];
  ok(R.CARDS[n] && R.CARDS[n].skill === `${s} ${L}`, `${s} ${L} gives ${n}, a card marked "${s} ${L}"`);
  ok(SK.cardOf(`${s}:${L}`) === n && !SK.gpOf(`${s}:${L}`) && !SK.isPack(`${s}:${L}`), `${s}:${L} is a card key`);
  ok(SK.rewardKeys(s, L).length === 1 && SK.rewardKeys(s, L)[0] === `${s}:${L}`, `${s} ${L}: one key`);
}
for (const n of Object.keys(R.CARDS)) if (R.CARDS[n].skill) ok(Object.values(SK.CARD_REWARDS).some((r) => r[50] === n || r[80] === n), `${n} is a level reward`);
ok(J(SK.owedKeys({ Attack: SK.XP_AT[55] }, ['Attack:10', 'Attack:20', 'Attack:30', 'Attack:40:1'])) === J(['Attack:50']), 'a card owed from before the cards existed');
ok(J(Object.keys(SK.allowed({ Cooking: SK.XP_AT[80] }).cards)) === J(['Cake', 'Wild Pie']), 'allowed() counts the cards');


// ---------- duels ----------
const SYNC = (() => { const m = { exports: {} }; new Function('module', 'window', L.unwait(fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8')))(m, {}); m.exports.setData(DATA); return m.exports; })();
const decks = R.DECKS.filter((d) => ['Starter decks', 'Tournament decks'].includes(d.group));
const greedy = (seed) => new HeuristicBot(seed);
function syncBot(seed) {               // the greedy bot answering synchronously (the referee's engine never awaits)
  const b = new HeuristicBot(seed);
  return { setup: (g) => b.setup && b.setup(g), choose: (g, i, l) => b.choose(g, i, l), react: (...a) => b.react(...a), discard_choice: (g, i) => b.discard_choice(g, i) };
}
(async () => {
  const per = {};
  let seed = 1, games = 0;
  for (const da of decks) for (const db of decks) for (let k = 0; k < N; k++, seed++) {
    const mk = (E, bot) => new E.Game([da.cards, db.cards], [bot(seed * 2 + 1), bot(seed * 2 + 2)], seed, { capes: [da.capes[0], db.capes[0]] }, [da.name, db.name]);
    const plain = mk(R, greedy); await plain.run();
    const g = SK.watch(mk(R, greedy)); await g.run();
    games++;
    if (seed <= 40) {
      ok(plain.winner === g.winner && plain.turn === g.turn && JSON.stringify(plain.log) === JSON.stringify(g.log), `watching changes nothing (seed ${seed})`);
      const s = SK.watch(mk(SYNC, syncBot)); s.run();
      ok(JSON.stringify(s.events.filter((e) => e.type === 'xp')) === JSON.stringify(g.events.filter((e) => e.type === 'xp')), `the referee's engine counts the same (seed ${seed})`);
      const again = SK.watch(mk(R, greedy)); await again.run();
      ok(JSON.stringify(again.events) === JSON.stringify(g.events), `same seed, same XP (seed ${seed})`);
      const clone = L.cloneGame(g, null, new R.RNG(1), g.agents);
      ok(clone.apply_card === R.Game.prototype.apply_card && clone.emit === R.Game.prototype.emit, 'a copy of the game leaves the counting behind');
    }
    for (const [j, d] of [[0, da], [1, db]]) {
      const t = SK.tally(g.events, j);
      const r = per[d.name] || (per[d.name] = { n: 0 });
      r.n++;
      for (const [s, v] of Object.entries(t)) r[s] = (r[s] || 0) + v;
      const sum = Object.values(t).reduce((a, b) => a + b, 0);
      ok(sum <= SK.DUEL_MAX, `${d.name}: ${sum} XP in one duel is under DUEL_MAX`);
      for (const e of g.events) if (e.type === 'xp') ok(Number.isInteger(e.xp) && e.xp > 0 && SK.SKILLS.includes(e.skill) && ['play', 'weapon', 'block'].includes(e.at), `an xp event ${JSON.stringify(e)}`);
    }
  }
  console.log(`${games} duels, XP per duel:`);
  for (const [d, r] of Object.entries(per)) {
    const row = SK.SKILLS.map((s) => [s, Math.round((r[s] || 0) / r.n)]).filter(([, v]) => v);
    const top = Math.max(...row.map(([, v]) => v));
    console.log(`  ${d.padEnd(16)} ${row.map(([s, v]) => `${s} ${v}`).join(', ')}`);
    ok(top >= 70 && top <= 170, `${d}: its main skill earns about 100 a duel (${top})`);
  }
  console.log(fails ? `${fails} of ${checks} checks failed` : `all passed (${checks} checks)`);
  process.exit(fails ? 1 : 0);
})();
