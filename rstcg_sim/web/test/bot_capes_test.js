// The bots' capes (2026-11-30, BOT_CAPES_BRIEF.md): which capes each bot deck may bring, the version of its list it
// brings for each (web/bot_decks.json, made by export_cards.py from bot_capes.py), and the focus that makes Guard
// and Champion play towards the cape they brought. Also Goblin's "Need, then Kill" (2026-11-30).
//   node web/test/bot_capes_test.js            must end "all passed" (about half a minute)
const fs = require('fs');
const path = require('path');
const R = require('../engine.js');
R.setData(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.json'), 'utf8')));
const { HeuristicBot } = require('../bot.js');
const L = require('../bot_levels.js');
const DR = require('../deckrules.js');

let fails = 0, checks = 0;
const ok = (cond, what) => { checks++; if (!cond) { fails++; console.log('FAIL', what); } };

const BOT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'bot_decks.json'), 'utf8'));
const rare = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'server', 'rarity.json'), 'utf8'));
const set1 = Object.fromEntries(Object.entries(rare).map(([n, r]) => [n, { rarity: r }]));
const rules = DR.make(R.CARDS, set1);
const DECK = Object.fromEntries(R.DECKS.map((d) => [d.name, d]));
const POOL = R.DECKS.filter((d) => d.group === 'Starter decks' || d.group === 'Tournament decks');

// ---------- the lists ----------
for (const d of POOL) ok(BOT[d.name], `${d.name}: the Quick Duel pool deck has its capes in bot_decks.json`);
for (const [deck, rows] of Object.entries(BOT)) {
  const d = DECK[deck];
  ok(d && (d.group === 'Starter decks' || d.group === 'Tournament decks'), `${deck}: a bot deck the Quick Duel offers`);
  if (!d) continue;
  ok(rows.some((r) => !r.hard), `${deck}: Goblin and Guard have a cape to bring`);
  ok(new Set(rows.map((r) => r.cape)).size === rows.length, `${deck}: no cape twice`);
  for (const c of d.capes) ok(rows.some((r) => r.cape === c), `${deck}: still brings ${c}, the cape it brought before`);
  for (const r of rows) {
    ok(R.CAPES[r.cape], `${deck}: ${r.cape} is a cape`);
    ok(!r.hard || r.cape === 'Quest Point Cape', `${deck}: only the Quest Point Cape is Champion's alone`);
    ok(r.cape !== 'Quest Point Cape' || r.hard, `${deck}: the Quest Point Cape is Champion's alone (Ramon)`);
    if (!r.cards) continue;
    const chk = rules.check(r.cards);
    ok(chk.ok, `${deck} (${r.cape}): a legal deck ${JSON.stringify({ total: chk.total, over: chk.over, legends: chk.legends, unknown: chk.unknown })}`);
    const diff = Object.keys({ ...r.cards, ...d.cards }).reduce((s, n) => s + Math.abs((r.cards[n] || 0) - (d.cards[n] || 0)), 0) / 2;
    ok(diff > 0 && diff <= 16, `${deck} (${r.cape}): a version of the deck, not another deck (${diff} cards swapped)`);
  }
}

// ---------- the roll ----------
for (const d of POOL) {
  for (const lv of ['easy', 'normal', 'hard']) {
    const cs = L.capeChoices(d.name, lv);
    const want = BOT[d.name].filter((r) => !r.hard || lv === 'hard');
    ok(cs.length === want.length && cs.every((c, k) => c.cape === want[k].cape), `${d.name} ${lv}: the capes it may bring`);
    ok(cs.every((c, k) => JSON.stringify(c.cards) === JSON.stringify(want[k].cards || d.cards)), `${d.name} ${lv}: each cape's list`);
    const seen = cs.map(() => 0);
    const N = 6000;
    for (let k = 0; k < N; k++) seen[cs.findIndex((c) => c.cape === L.rollCape(d.name, lv, k / N).cape)]++;
    ok(seen.every((v) => v === N / cs.length), `${d.name} ${lv}: every cape equally likely ${JSON.stringify(seen)}`);
    ok(L.rollCape(d.name, lv, 0.9999999999).cape === cs[cs.length - 1].cape, `${d.name} ${lv}: the top of the range`);
  }
}
ok(POOL.some((d) => L.capeChoices(d.name, 'hard').some((c) => c.cape === 'Quest Point Cape')), 'Champion brings the Quest Point Cape somewhere');
ok(POOL.every((d) => !L.capeChoices(d.name, 'normal').some((c) => c.cape === 'Quest Point Cape')), 'Guard never brings it');
ok(POOL.every((d) => !L.capeChoices(d.name, 'easy').some((c) => c.cape === 'Quest Point Cape')), 'Goblin never brings it');
ok(JSON.stringify(L.capeChoices('Bandit', 'normal').map((c) => c.cape)) === JSON.stringify(DECK.Bandit.capes), 'a story deck brings its own capes');

// ---------- the bots ----------
ok(L.makeBot('normal', 5) instanceof HeuristicBot && L.makeBot('normal', 5).constructor === HeuristicBot, 'Guard without focus is greedy itself');
ok(L.makeBot('normal', 5, { focus: false }).constructor === HeuristicBot, 'focus: false is greedy itself');
ok(L.makeBot('normal', 5, { focus: true }).focus === L.FOCUS, 'Guard with focus');
ok(!L.makeBot('easy', 5, { focus: true }).focus && !L.makeBot('easy', 5, { focus: true, classic: true }).focus, 'Goblin never focuses (Ramon)');
ok(L.makeBot('hard', 5, { focus: true }).focus === L.FOCUS && !L.makeBot('hard', 5).focus, 'Champion with and without');
ok(L.makeBot('hard', 5, { focus: true, pause: 12 }).opt.pause === 12, 'Champion keeps its other settings');

async function play(deckA, capeA, botA, deckB, capeB, botB, seed, peekA) {
  const trace = [];
  const tap = (bot, who) => ({
    setup: (g) => bot.setup(g),
    choose: async (g, i, legal) => { const a = await bot.choose(g, i, legal); trace.push(who + JSON.stringify(a)); if (peekA && who === 'A') await peekA(g, i, a); return a; },
    react: async (...x) => { const r = await bot.react(...x); trace.push(who + 'r' + r); return r; },
    discard_choice: async (...x) => { const r = await bot.discard_choice(...x); trace.push(who + 'd' + r); return r; },
  });
  const seat = seed % 2;
  const decks = [], capes = [], agents = [];
  decks[seat] = deckA; decks[1 - seat] = deckB; capes[seat] = capeA; capes[1 - seat] = capeB;
  agents[seat] = tap(botA, 'A'); agents[1 - seat] = tap(botB, 'B');
  const g = new R.Game(decks, agents, seed, { capes }, ['A', 'B']);
  while (g.winner === null && g.turn < 400) await g.play_turn();
  return { trace: trace.join('|'), won: g.winner === seat, claimed: g.players[seat].cape_name === capeA };
}

(async () => {
  // Guard without focus plays exactly as greedy: the balance numbers stand, and duels saved before 2026-11-30 resume.
  let same = 0;
  for (let s = 1; s <= 12; s++) {
    const x = POOL[s % POOL.length], y = POOL[(s * 7) % POOL.length];
    const a = await play(x.cards, x.capes[0], new HeuristicBot(s), y.cards, y.capes[0], new HeuristicBot(s + 99), s);
    const b = await play(x.cards, x.capes[0], new L.GuardBot(s, null), y.cards, y.capes[0], new HeuristicBot(s + 99), s);
    same += a.trace === b.trace;
  }
  ok(same === 12, `Guard without focus: the same games as greedy (${same}/12)`);

  // With focus: same seed, same game.
  let again = 0;
  for (let s = 1; s <= 6; s++) {
    const r = L.rollCape('Melee', 'normal', s / 7);
    const a = await play(r.cards, r.cape, L.makeBot('normal', s, { focus: true }), DECK.Ranged.cards, 'Defence Cape', new HeuristicBot(s + 9), s);
    const b = await play(r.cards, r.cape, L.makeBot('normal', s, { focus: true }), DECK.Ranged.cards, 'Defence Cape', new HeuristicBot(s + 9), s);
    again += a.trace === b.trace;
  }
  ok(again === 6, `Guard with focus: same seed, same game (${again}/6)`);

  // With focus it reads nothing hidden: every choice asked again with the hidden cards dealt otherwise is the same.
  // (Both are given the options in one fixed order: greedy's dice go to the options in the order they come, and the
  // engine lists a Rune Pouch's targets in deck order. That is greedy's own way, and nothing to do with capes.)
  const fixed = (legal) => legal.slice().sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
  let asked = 0, changed = 0;
  for (let s = 1; s <= 6; s++) {
    const r = L.rollCape('Air Mage', 'normal', s / 7);
    const twin = L.makeBot('normal', s, { focus: true });
    const rng = new R.RNG(s * 31 + 7);
    const peek = async (g, i, a) => {
      const t = L.cloneGame(g, i, new R.RNG(rng.randrange(0x7fffffff) + 1), g.agents);
      const b = await twin.choose(t, i, fixed(t.legal_actions(i)));
      asked++; if (JSON.stringify(a) !== JSON.stringify(b)) changed++;
    };
    const bot = L.makeBot('normal', s, { focus: true });
    const wrapped = { setup: (g) => { bot.setup(g); twin.setup(g); }, choose: (g, i, legal) => bot.choose(g, i, fixed(legal)), react: (...x) => { twin.react(...x); return bot.react(...x); },
      discard_choice: (...x) => { twin.discard_choice(...x); return bot.discard_choice(...x); } };
    await play(r.cards, r.cape, wrapped, DECK.Melee.cards, 'Attack Cape', new HeuristicBot(s + 9), s, peek);
  }
  ok(asked > 50 && changed === 0, `Guard with focus never uses hidden cards (${asked} choices asked again, ${changed} changed)`);

  // The focus does what it is for: Melee with the Smithing Cape claims it far more often.
  const smith = L.capeChoices('Melee', 'normal').find((c) => c.cape === 'Smithing Cape');
  const tally = { plain: 0, focus: 0 };
  const N = 60;
  for (let s = 1; s <= N; s++) {
    const y = POOL[s % POOL.length];
    for (const [k, bot] of [['plain', new HeuristicBot(s)], ['focus', L.makeBot('normal', s, { focus: true })]]) {
      tally[k] += (await play(smith.cards, 'Smithing Cape', bot, y.cards, y.capes[0], new HeuristicBot(s + 500), s)).claimed;
    }
  }
  ok(tally.focus >= tally.plain * 1.4 && tally.focus >= N * 0.3, `Melee + Smithing Cape: claimed it ${tally.focus}/${N} with focus, ${tally.plain}/${N} without`);

  // ---------- Goblin (2026-11-30): "Need", then "Kill"; easy, but not ridiculous ----------
  ok(L.makeBot('easy', 5).constructor === L.GoblinBot && L.makeBot('easy', 5, { classic: true }).constructor === L.EasyBot, 'Goblin is the new one; classic is the old');
  {
    // the classic Goblin plays exactly as EasyBot always did (story duels and older saves)
    let alike = 0;
    for (let s = 1; s <= 8; s++) {
      const x = POOL[s % POOL.length], y = POOL[(s * 5) % POOL.length];
      const a = await play(x.cards, x.capes[0], new L.EasyBot(s), y.cards, y.capes[0], new HeuristicBot(s + 99), s);
      const b = await play(x.cards, x.capes[0], L.makeBot('easy', s, { classic: true, focus: true }), y.cards, y.capes[0], new HeuristicBot(s + 99), s);
      alike += a.trace === b.trace;
    }
    ok(alike === 8, `the classic Goblin: the same games as before (${alike}/8)`);
  }
  {
    // Need: a ready cape is claimed at once while none is claimed; Kill: never a second cape. Same seed, same game.
    // And its blunders, as greedy judges them, are a fraction of the old Goblin's on the same duels.
    const judge = new HeuristicBot(1, 0);
    const tally = { new: [0, 0], old: [0, 0] };
    let ready = 0, claimedAtOnce = 0, secondClaims = 0, again = 0;
    for (let s = 1; s <= 48; s++) {
      const x = POOL[s % 4], y = POOL[(s >> 2) % 4];
      const r = L.rollCape(x.name, 'easy', (s % 9) / 9);
      for (const kind of ['new', 'old']) {
        const bot = L.makeBot('easy', s, { classic: kind === 'old' });
        const watch = {
          setup: (g) => { bot.setup(g); judge.setup(g); },
          choose: async (g, i, legal) => {
            const pick = await bot.choose(g, i, legal);
            let best = -Infinity;
            for (const a of legal) best = Math.max(best, judge.score(g, i, a));
            tally[kind][0]++;
            if (best - judge.score(g, i, pick) > 10) tally[kind][1]++;
            if (kind === 'new') {
              const none = !Object.keys(g.cape_claimed).length;
              const kill = legal.some((a) => bot.score(g, i, a) >= 900);
              if (none && !kill && legal.some((a) => a[0] === 'claim')) { ready++; claimedAtOnce += pick[0] === 'claim'; }
              if (!none && pick[0] === 'claim') secondClaims++;
            }
            return pick;
          },
          react: (...a) => bot.react(...a), discard_choice: (...a) => bot.discard_choice(...a),
        };
        const game = await play(r.cards, r.cape, watch, y.cards, y.capes[0], new HeuristicBot(s + 7), s);
        if (kind === 'new' && s <= 6) {
          const twice = await play(r.cards, r.cape, L.makeBot('easy', s), y.cards, y.capes[0], new HeuristicBot(s + 7), s);
          const thrice = await play(r.cards, r.cape, L.makeBot('easy', s), y.cards, y.capes[0], new HeuristicBot(s + 7), s);
          again += twice.trace === thrice.trace;
        }
      }
    }
    ok(ready > 5 && claimedAtOnce === ready, `Goblin claims a ready cape at once (${claimedAtOnce} of ${ready})`);
    ok(secondClaims === 0, `Goblin never claims a second cape: once one is claimed it only thinks "Kill" (${secondClaims})`);
    ok(again === 6, `Goblin: same seed, same game (${again}/6)`);
    const rate = (t) => t[1] / Math.max(1, t[0]);
    ok(rate(tally.new) < 0.03 && rate(tally.new) < rate(tally.old) / 2,
      `Goblin's big blunders: ${(100 * rate(tally.new)).toFixed(1)}% of its decisions (the old Goblin ${(100 * rate(tally.old)).toFixed(1)}%)`);
  }

  console.log(fails ? `${fails} of ${checks} checks FAILED` : `all passed (${checks} checks)`);
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.error(e); process.exit(1); });
