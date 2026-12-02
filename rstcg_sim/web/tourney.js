/* Tournament Mode (TOURNAMENT_BRIEF.md, Ramon 2026-12-02): you and seven bots in a bracket, your deck and cape locked
 * in for every round, no GP for the duels, and one prize for winning it all (3, 4 or 6 packs by difficulty).
 *
 *   create(o)            a new tournament from a seed: the bots drawn, named, dressed and placed. Plain JSON, saved as is.
 *   match(t, r, m)       the two entrants (indexes) of match m in round r, once both are known
 *   yourMatch(t)         { r, m, opp } for the duel you play next, or null (out, or won)
 *   duelSeeds(t, r)      the seeds for your duel in round r: { seed, botSeed, youFirst }
 *   record(t, won)       your duel in the current round is over: you win or go out
 *   playBots(t, r, R, LV)  plays round r's other matches on the engine (Guard level, the tournament's own seeds)
 *   finish(t, R, LV)     you're out: the rest of the tournament is played without you, to see who won
 *
 * Same seed, same tournament: the draw, every bot's deck, cape, name and portrait, and every match the bots play
 * among themselves come from the tournament's seed alone. Nothing a bot is given depends on your deck, and no bot
 * sees another's. The bracket works for 8 or 16 entrants (16: Ramon, for later).
 */
(function (root) {
  'use strict';

  // the prize, by difficulty (the bot level the tournament is played at): packs.js TOURNEY_PRIZE, shared with the server
  const node = typeof module !== 'undefined' && module.exports;
  const PK = node ? require('./packs.js') : root.RSTCGPacks;
  const LEVELS = Object.fromEntries(Object.entries(PK.TOURNEY_PRIZE).map(([k, packs]) => [k, { packs }]));
  // Adventurers' names, invented. Ramon (2026-12-02): fantasy adventurers.
  const NAMES = ['Brannoc', 'Ysolde', 'Corwen', 'Maelis', 'Torvin', 'Edda', 'Halvard', 'Wren', 'Fennick', 'Sable',
    'Rook', 'Ilse', 'Dunstan', 'Tamsin', 'Aldric', 'Bryn', 'Elowen', 'Garrick', 'Hilde', 'Jory',
    'Kestrel', 'Lorcan', 'Mirelle', 'Niamh', 'Osric', 'Quill', 'Rowena', 'Sigrun', 'Talia', 'Ulric',
    'Vesna', 'Wystan', 'Odile', 'Merrin', 'Bartholm', 'Cerys', 'Darrow', 'Esmond', 'Faye', 'Tobin'];
  const ROUND_NAMES = { 2: 'Final', 4: 'Semi-final', 8: 'Quarter-final', 16: 'First round' };

  // a small seeded generator of its own (mulberry32), so the draw never depends on the engine's RNG's internals
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = a;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }
  const mix = (...xs) => xs.reduce((h, x) => (Math.imul(h ^ (x >>> 0), 2654435761) + 0x9e3779b9) >>> 0, 0x811c9dc5) % 2147483646 + 1;
  function shuffle(list, u) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(u() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const rounds = (size) => Math.round(Math.log2(size));
  const roundName = (t, r) => ROUND_NAMES[t.size >> r] || `Round ${r + 1}`;

  // o: { seed, level, size (8), you: { deck, cards, cape }, pool: [bot deck names], looks: [portraits], rollCape(deck, level, u) }
  function create(o) {
    const size = o.size || 8, level = o.level, u = rng(o.seed);
    if (!LEVELS[level]) throw new Error('no such difficulty: ' + level);
    if (o.pool.length < size - 1) throw new Error(`a bracket of ${size} needs ${size - 1} bot decks; the pool has ${o.pool.length}`);
    const decks = shuffle(o.pool, u).slice(0, size - 1);
    const names = shuffle(NAMES, u).slice(0, size - 1);
    const looks = o.looks && o.looks.length ? o.looks : [null];
    const entrants = [{ you: true, name: 'You', deck: o.you.deck, cards: { ...o.you.cards }, cape: o.you.cape, look: null }];
    decks.forEach((deck, k) => {
      const pick = o.rollCape(deck, level, u());
      entrants.push({ name: names[k], deck, cards: { ...pick.cards }, cape: pick.cape, look: looks[Math.floor(u() * looks.length)] });
    });
    const slots = shuffle(entrants.map((e, i) => i), u);           // the bracket, top to bottom
    return { v: 1, id: `t${o.seed}${size === 16 ? 'x16' : ''}`, seed: o.seed, level, size, prize: LEVELS[level].packs,
      entrants, slots, results: [], round: 0, out: false, won: false, at: o.at || 0 };
  }

  // the entrants still in at the start of round r, in bracket order
  function alive(t, r) {
    let list = t.slots.slice();
    for (let k = 0; k < r; k++) {
      const res = t.results[k] || [];
      list = list.filter((_, i) => i % 2 === 0).map((a, m) => { const x = res[m]; return x ? x.winner : null; });
    }
    return list;
  }
  function match(t, r, m) {
    const list = alive(t, r);
    const a = list[2 * m], b = list[2 * m + 1];
    return a == null || b == null ? null : [a, b];
  }
  function yourMatch(t) {
    if (t.out || t.won) return null;
    const r = t.round, list = alive(t, r), at = list.indexOf(0);
    if (at < 0) return null;
    const m = at >> 1;
    return { r, m, opp: list[at ^ 1] };
  }
  function duelSeeds(t, r) {
    const seed = mix(t.seed, 1000 + r);
    return { seed, botSeed: (seed * 7 + 13) % 2147483647, youFirst: rng(mix(t.seed, 2000 + r))() < 0.5 };
  }
  function setResult(t, r, m, x) { (t.results[r] = t.results[r] || [])[m] = x; }

  // your duel this round is over
  function record(t, won) {
    const y = yourMatch(t);
    if (!y) return t;
    const [a, b] = match(t, y.r, y.m);
    setResult(t, y.r, y.m, { a, b, winner: won ? 0 : y.opp, you: true });
    if (!won) t.out = true;
    else if (y.r === rounds(t.size) - 1) t.won = true;
    else t.round = y.r + 1;
    return t;
  }

  // One bot match, on the engine: both sides play at Guard level (greedy, playing towards its cape), with the
  // tournament's seeds. A match that runs out of turns goes to the side with more cards left in its deck.
  async function playMatch(t, r, m, R, LV) {
    const [a, b] = match(t, r, m), A = t.entrants[a], B = t.entrants[b];
    const seed = mix(t.seed, 3000 + r * 64 + m);
    const agents = [LV.makeBot('normal', mix(seed, 1), { focus: true }), LV.makeBot('normal', mix(seed, 2), { focus: true })];
    const g = new R.Game([A.cards, B.cards], agents, seed, { capes: [A.cape, B.cape] }, [A.name, B.name]);
    while (g.winner === null && g.turn < 400) await g.play_turn();
    let w = g.winner;
    if (w === null) { const da = g.players[0].deck.length, db = g.players[1].deck.length; w = da === db ? rng(seed)() < 0.5 ? 0 : 1 : da > db ? 0 : 1; }
    return { a, b, winner: w === 0 ? a : b, turns: g.turn, reason: g.winner === null ? 'time' : g.end_reason || null };
  }
  // the other matches of round r (yours is left alone); `between` is awaited after each, to let a page breathe
  async function playBots(t, r, R, LV, between) {
    const list = alive(t, r);
    for (let m = 0; m < list.length / 2; m++) {
      if (t.results[r] && t.results[r][m]) continue;
      const pair = match(t, r, m);
      if (!pair || pair.includes(0)) continue;
      setResult(t, r, m, await playMatch(t, r, m, R, LV));
      if (between) await between();
    }
    return t;
  }
  // you're out: play the rest without you
  async function finish(t, R, LV, between) {
    for (let r = 0; r < rounds(t.size); r++) {
      const list = alive(t, r);
      for (let m = 0; m < list.length / 2; m++) {
        if (t.results[r] && t.results[r][m]) continue;
        setResult(t, r, m, await playMatch(t, r, m, R, LV));
        if (between) await between();
      }
    }
    return t;
  }
  // who won it all (an index), once known
  function champion(t) {
    const last = t.results[rounds(t.size) - 1];
    return last && last[0] ? last[0].winner : null;
  }
  // a round's results are all in
  const roundDone = (t, r) => { const res = t.results[r] || []; let n = 0; for (const x of res) if (x) n++; return n === t.size >> (r + 1); };

  const api = { LEVELS, NAMES, ROUND_NAMES, rounds, roundName, create, alive, match, yourMatch, duelSeeds, record, playMatch, playBots, finish, champion, roundDone, mix, rng };
  if (node) module.exports = api;
  root.RSTCGTourney = api;
})(typeof window !== 'undefined' ? window : globalThis);
