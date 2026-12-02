// Tournament Mode's runner (web/tourney.js, TOURNAMENT_BRIEF.md), in node: the draw, the bracket, the bots' matches.
// node web/test/tourney_test.js      ends "all passed" (about half a minute)
const path = require('path');
const fs = require('fs');
const R = require('../engine.js');
R.setData(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.json'), 'utf8')));
const LV = require('../bot_levels.js');
const T = require('../tourney.js');
let failures = 0, checks = 0;
const ok = (c, m) => { checks += 1; if (!c) { failures += 1; console.log('FAIL ' + m); } return c; };

const POOL = R.DECKS.filter((d) => d.group === 'Starter decks' || d.group === 'Tournament decks').map((d) => d.name);
const LOOKS = ['hooded_A_light', 'hooded_B_dark', 'bronze_A_light', 'wizard_B_light', 'necromancer'];
const mine = (deck) => ({ deck, cards: { ...R.DECKS.find((d) => d.name === deck).cards }, cape: 'Attack Cape' });
const make = (seed, level = 'normal', you = mine('Melee'), size = 8) => T.create({ seed, level, size, you, pool: POOL, looks: LOOKS, rollCape: LV.rollCape });
const json = (x) => JSON.stringify(x);

(async () => {
  ok(POOL.length === 17, `the bots' pool is the 17 Quick Duel decks (${POOL.length})`);

  // ---------- the draw ----------
  for (const level of ['easy', 'normal', 'hard']) {
    for (let s = 1; s <= 40; s++) {
      const t = make(s * 7919, level);
      const bots = t.entrants.slice(1);
      ok(t.entrants.length === 8 && t.entrants[0].you && t.entrants[0].name === 'You', 'eight entrants, you first');
      ok(new Set(bots.map((e) => e.deck)).size === 7 && bots.every((e) => POOL.includes(e.deck)), `seven different bot decks from the pool (${bots.map((e) => e.deck)})`);
      ok(new Set(bots.map((e) => e.name)).size === 7 && bots.every((e) => T.NAMES.includes(e.name)), 'seven different names');
      ok(bots.every((e) => LV.capeChoices(e.deck, level).some((c) => c.cape === e.cape && json(c.cards) === json(e.cards))), 'each bot brings a cape its deck may bring at this level, with the list built for it');
      ok(bots.every((e) => Object.values(e.cards).reduce((a, b) => a + b, 0) === 60), 'every bot deck has 60 cards');
      ok(bots.every((e) => LOOKS.includes(e.look)), 'every bot wears a portrait');
      ok(json(t.slots.slice().sort((a, b) => a - b)) === json([0, 1, 2, 3, 4, 5, 6, 7]), 'the bracket places everyone once');
      ok(t.prize === { easy: 3, normal: 4, hard: 6 }[level], 'the prize: 3, 4 or 6 packs');
      if (level !== 'hard') ok(bots.every((e) => e.cape !== 'Quest Point Cape'), 'the Quest Point Cape is Champion\'s alone');
    }
  }
  ok(json(make(42)) === json(make(42)), 'same seed, same tournament');
  ok(json(make(42).entrants) !== json(make(43).entrants), 'another seed, another draw');
  // your deck plays no part in what the bots draw, or where anyone is placed
  const a = make(99, 'normal', mine('Melee')), b = make(99, 'normal', { ...mine('Air Mage'), cape: 'Magic Cape' });
  ok(json(a.entrants.slice(1)) === json(b.entrants.slice(1)) && json(a.slots) === json(b.slots), 'the bots draw the same whatever you bring');
  // the deck you entered with is a copy
  const you = mine('Melee'), tc = make(5, 'normal', you);
  you.cards['Bronze Dagger'] = 99;
  ok(tc.entrants[0].cards['Bronze Dagger'] !== 99, 'the tournament keeps a copy of your list');
  ok(T.roundName(tc, 0) === 'Quarter-final' && T.roundName(tc, 1) === 'Semi-final' && T.roundName(tc, 2) === 'Final', 'the rounds\' names');

  // ---------- a run you win ----------
  const t = make(2026);
  let y = T.yourMatch(t);
  ok(y && y.r === 0 && y.opp > 0, 'your first opponent is known from the draw');
  const s0 = T.duelSeeds(t, 0), s1 = T.duelSeeds(t, 1);
  ok(s0.seed !== s1.seed && json(s0) === json(T.duelSeeds(make(2026), 0)), 'each round\'s duel has its own seeds, the same every time');
  T.record(t, true);
  ok(!t.out && !t.won && t.round === 1, 'a win takes you to the semi-final');
  ok(T.match(t, 1, y.m >> 1) === null || T.yourMatch(t).opp == null, 'your semi-final opponent waits on the other quarter-final');
  await T.playBots(t, 0, R, LV);
  ok(T.roundDone(t, 0), 'the quarter-finals are all played');
  const m0 = y.m;
  y = T.yourMatch(t);
  ok(y.r === 1 && y.m === m0 >> 1 && t.results[0][m0 ^ 1].winner === y.opp, 'your semi-final opponent won the quarter-final beside yours');
  T.record(t, true);
  await T.playBots(t, 1, R, LV);
  y = T.yourMatch(t);
  ok(y.r === 2 && y.m === 0, 'the final');
  T.record(t, true);
  ok(t.won && T.champion(t) === 0 && T.yourMatch(t) === null, 'you won the tournament');

  // ---------- a run you lose ----------
  const u = make(7);
  T.record(u, true); await T.playBots(u, 0, R, LV);
  const opp = T.yourMatch(u).opp;
  T.record(u, false);
  ok(u.out && !u.won && T.yourMatch(u) === null, 'a loss puts you out');
  ok(u.results[1].find((x) => x && x.you).winner === opp, 'whoever beat you goes through');
  await T.finish(u, R, LV);
  const champ = T.champion(u);
  ok(champ !== null && champ !== 0 && [0, 1, 2].every((r) => T.roundDone(u, r)), `the rest is played without you (${u.entrants[champ].name} won)`);
  const u2 = make(7);
  T.record(u2, true); await T.playBots(u2, 0, R, LV); T.record(u2, false); await T.finish(u2, R, LV);
  ok(json(u.results) === json(u2.results), 'same seed, same results, match for match');
  // out in the first round: the rest is still played to the end
  const w = make(8); T.record(w, false); await T.finish(w, R, LV);
  ok(T.champion(w) > 0 && w.results[0].filter(Boolean).length === 4, 'out in the first round, the tournament still finishes');
  // a bot match is a real game
  const g1 = await T.playMatch(make(11), 0, 1, R, LV), g2 = await T.playMatch(make(11), 0, 1, R, LV);
  ok(json(g1) === json(g2) && g1.turns > 3, `a bot match is the same every time (${json(g1)})`);
  // upsets happen: across many tournaments, the bots' matches go both ways for the same decks
  const tally = {};
  for (let s = 1; s <= 30; s++) { const x = make(s * 31, 'easy'); T.record(x, false); await T.finish(x, R, LV); const c = x.entrants[T.champion(x)].deck; tally[c] = (tally[c] || 0) + 1; }
  ok(Object.keys(tally).length >= 6, `many different decks win tournaments (${json(tally)})`);

  // ---------- sixteen ----------
  const big = make(16, 'normal', mine('Ranged'), 16);
  ok(big.entrants.length === 16 && new Set(big.entrants.slice(1).map((e) => e.deck)).size === 15, 'sixteen entrants: fifteen different bot decks');
  ok(T.roundName(big, 0) === 'First round' && T.roundName(big, 3) === 'Final' && T.rounds(16) === 4, 'four rounds for sixteen');
  T.record(big, true); await T.playBots(big, 0, R, LV);
  T.record(big, true); await T.playBots(big, 1, R, LV);
  T.record(big, false); await T.finish(big, R, LV);
  ok(big.out && T.champion(big) > 0 && [0, 1, 2, 3].every((r) => T.roundDone(big, r)), 'a sixteen-player tournament plays to the end');
  let threw = false; try { T.create({ seed: 1, level: 'normal', size: 32, you: mine('Melee'), pool: POOL, looks: LOOKS, rollCape: LV.rollCape }); } catch (e) { threw = true; }
  ok(threw, 'a bracket bigger than the pool allows is refused');

  console.log(failures ? `${failures} of ${checks} checks failed` : `all passed (${checks} checks)`);
  process.exit(failures ? 1 : 0);
})();
