/* Difficulty levels for the Arena's computer opponent.
 *
 *   makeBot(level, seed, opts)   an agent for engine.js: 'easy' | 'normal' | 'hard'; opts.focus: play towards its cape
 *   LEVELS                       the three levels, in order, with the names the page shows
 *   rollCape(deck, level, u)     the cape a bot deck brings and the list it brings for it (web/bot_decks.json)
 *
 * Normal is the greedy HeuristicBot from bot.js, untouched: the balance numbers were measured with it. In a Quick
 * Duel it plays towards the cape it brought (GuardBot, focus); without focus it is greedy exactly.
 * Easy (Goblin) is greedy with a beginner's judgement: it hungers for capes until one is claimed, then thinks only
 * of attacking (GoblinBot, since 2026-11-30). The old Goblin, which overlooked half its options and forgot capes
 * and reactions, is EasyBot: story duels and duels saved before it keep it (opts.classic).
 * Hard looks ahead. For each decision it copies the game, deals out again everything it can't see, and
 * plays its best few choices to the end on the same deals, dropping the ones that fall clearly behind.
 *
 * No peeking. A bot here never reads the other player's hand or the order of either deck. Hard's copies
 * pool the opponent's hand and deck and deal them back at random, and shuffle its own deck. (Like greedy,
 * the bots do know both deck lists, the way players do when lists are open.)
 * Same seed, same game. Every random number comes from the engine's seeded RNG. A search is bounded by how
 * many turns it simulates, never by the clock, and Hard keeps nothing between decisions: its dice for a
 * decision come from the seed and the position. The live game is only read, never changed.
 *
 * Measure and check with web/test/bot_ladder.js and web/test/bot_selftest.js.
 */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const R = node ? require('./engine.js') : root.RSTCG;
  const { HeuristicBot } = node ? require('./bot.js') : root.RSTCGBot;
  const { CARDS, RNG } = R;

  const LEVELS = [
    { id: 'easy', name: 'Goblin', blurb: 'Still learning. Makes mistakes.' },
    { id: 'normal', name: 'Guard', blurb: 'A fair fight.' },
    { id: 'hard', name: 'Champion', blurb: 'Thinks ahead. Plays to win.' },
  ];

  const key = (a) => JSON.stringify(a);
  const NOOP = () => {};

  // ---------- the engine without its waiting ----------
  // engine.js waits on every agent so a person can take their time. Playouts ask only bots, so they run on a
  // copy of the same source with the async/await words taken out: the same rules, word for word, about a
  // fifth faster. Node makes the copy here; the page is given one by build_arena.py (window.RSTCGSync).
  // Without it the playouts use engine.js itself: slower, same answers.
  function unwait(source) {
    return source.replace(/\basync\s+/g, '').replace(/\bawait\s+/g, '');
  }
  let FAST = null;
  function fastEngine() {
    if (FAST) return FAST;
    let api = root.RSTCGSync || null;
    if (!api && node) {
      try {
        const src = require('fs').readFileSync(require('path').join(__dirname, 'engine.js'), 'utf8');
        const m = { exports: {} };
        new Function('module', 'window', unwait(src))(m, {});
        api = m.exports;
      } catch (e) { api = null; }
    }
    if (api && api.Game) api.setData({ cards: R.CARDS, capes: R.CAPES, decks: R.DECKS });
    FAST = api && api.Game ? { Game: api.Game.prototype, Player: api.Player.prototype, sync: true }
      : { Game: R.Game.prototype, Player: R.Player.prototype, sync: false };
    return FAST;
  }

  // Let the page draw and take taps in the middle of a long think. (A message, not a zero timeout: browsers
  // make a run of zero timeouts wait 4 ms each.)
  let port = null;
  const waiting = [];
  function breathe() {
    if (typeof MessageChannel === 'undefined') return new Promise((res) => setTimeout(res, 0));
    if (!port) {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => { const res = waiting.shift(); if (res) res(); };
      if (ch.port1.unref) ch.port1.unref();
      port = ch.port2;
    }
    return new Promise((res) => { waiting.push(res); port.postMessage(0); });
  }

  // One number from several, well mixed (so nearby inputs give unrelated seeds).
  function mix(...xs) {
    let h = 0x811c9dc5;
    for (const x of xs) {
      h ^= x | 0;
      h = Math.imul(h, 0x01000193);
      h ^= h >>> 15;
      h = Math.imul(h, 0x2c1b3c6d);
      h ^= h >>> 12;
    }
    return (h >>> 0) || 1;
  }

  // ---------- a copy of the game to try moves on ----------
  function copyPlayer(p, rng, proto) {
    const q = Object.create(proto || Object.getPrototypeOf(p));
    for (const k in p) {
      const v = p[k];
      q[k] = v === null || typeof v !== 'object' || k === 'decklist' || k === 'rng' ? v : Array.isArray(v) ? v.slice() : { ...v };
    }
    q.rng = rng;
    return q;
  }

  // What seat `view` can't see, in a fixed order, so a copy depends on which cards are hidden and never on
  // where they happen to sit: their own deck, and the opponent's hand and deck as one pile.
  function hiddenFrom(g, view) {
    const me = g.players[view];
    const op = g.players[1 - view];
    return { deck: me.deck.slice().sort(), pool: op.hand.concat(op.deck).sort(), hand: op.hand.length };
  }

  // The copy has its own RNG and agents, and none of the page's wrappers. With `view`, everything that seat
  // can't see is dealt again at random; without it the copy is exact (for tests). `protos` makes the copy a
  // game of another build of the same engine (the one without the waiting).
  function cloneGame(g, view, rng, agents, hidden, protos) {
    const s = Object.create(protos ? protos.Game : Object.getPrototypeOf(g));
    for (const k in g) if (typeof g[k] !== 'function') s[k] = g[k];      // the page's wrappers (functions) stay behind
    s.rng = rng;
    s.players = [copyPlayer(g.players[0], rng, protos && protos.Player), copyPlayer(g.players[1], rng, protos && protos.Player)];
    s.agents = agents;
    s.stats = [{}, {}];
    s.log = [];
    s.events = [];
    s.cape_claimed = { ...g.cape_claimed };
    if (view !== null && view !== undefined) {
      const h = hidden || hiddenFrom(g, view);
      const me = s.players[view];
      const op = s.players[1 - view];
      me.deck = h.deck.slice();
      rng.shuffle(me.deck);
      const pool = h.pool.slice();
      rng.shuffle(pool);
      op.hand = pool.slice(0, h.hand);
      op.deck = pool.slice(h.hand);
    }
    return s;
  }

  // ---------- the greedy bot without its dice: what the playouts are played with ----------
  class SteadyBot extends HeuristicBot {
    constructor() { super(1, 0); }
    choose(g, i, legal) {
      let best = null;
      let bestV = -Infinity;
      for (const a of legal) {
        const v = this.score(g, i, a);
        if (v > bestV) { best = a; bestV = v; }
      }
      return best;
    }
    discard_choice(g, i) {
      let best = null;
      let bestV = Infinity;
      for (const n of g.players[i].hand) {
        const v = this.keep_value(g, i, n);
        if (v < bestV) { best = n; bestV = v; }
      }
      return best;
    }
  }

  // ---------- playing towards the cape it brought (2026-11-30, BOT_CAPES_BRIEF.md) ----------
  // Greedy values a step towards any cape on the table the same, its own or the other side's. With `focus`, a step
  // towards the cape this seat brought counts `own` times what greedy thinks, and a step towards theirs `other`
  // times. Both capes are face up from the start of a duel, so this reads nothing hidden, and it rolls no dice.
  // Guard and Champion play this way in Quick Duels. Goblin never does (Ramon: it sees "Cape" and thinks "Need"),
  // and nor do story opponents (their fights were tuned without it).
  const FOCUS = { own: 2.5, other: 0.75 };
  const CAPE_TICK = 4.0;               // greedy's (bot.js): what a step that finishes a cape is worth

  function focusBonus(bot, g, i, a) {  // greedy's cape_bonus, each cape weighted by whose it is
    const p = g.players[i];
    const ev = bot.cape_events(g, i, a);
    if (!ev.length) return 0.0;
    const mine = (g.rules.capes || [])[i];
    let v = 0.0;
    for (const cape of g.cape_table) {
      if (cape in g.cape_claimed) continue;
      const what = R.CAPES[cape].what;
      let ticks = 0;
      for (const [e, n] of ev) if (e === what) ticks += n;
      if (!ticks) continue;
      const [have, need] = g.progress(p, cape);
      const left = need - have;
      if (left <= 0) continue;
      v += (cape === mine ? bot.focus.own : bot.focus.other) * CAPE_TICK * Math.min(ticks, left) / left;
    }
    return v;
  }

  // Greedy counts a quest's QP at 3.5 a point (6 when it finishes the Quest Point Cape) while that cape is on the
  // table and nobody wears one. With focus, that part is weighted the same way.
  function focusQuest(bot, g, i, c, v) {
    const p = g.players[i];
    if (!bot.capes[i] || p.cape !== null || 'Quest Point Cape' in g.cape_claimed) return v;
    const each = p.qp + c.qp >= g.progress(p, 'Quest Point Cape')[1] ? 6.0 : 3.5;
    const k = (g.rules.capes || [])[i] === 'Quest Point Cape' ? bot.focus.own : bot.focus.other;
    return v + (k - 1) * c.qp * each;
  }

  const Focused = (Base) => class extends Base {
    cape_bonus(g, i, a) { return this.focus ? focusBonus(this, g, i, a) : super.cape_bonus(g, i, a); }
    quest_worth(g, i, c) { const v = super.quest_worth(g, i, c); return this.focus ? focusQuest(this, g, i, c, v) : v; }
  };

  // Guard: greedy (bot.js, untouched), and with focus, playing towards its cape. Without focus it is greedy exactly.
  class GuardBot extends Focused(HeuristicBot) {
    constructor(seed, focus) {
      super(seed);
      this.focus = focus || null;
    }
  }

  // ---------- which cape a bot deck brings, and the list it brings for it ----------
  // web/bot_decks.json (made by export_cards.py from bot_capes.py): for each bot deck, the capes it may bring, in
  // order, each with the version of its list built for that cape (none: the deck's own list). A cape marked "hard"
  // is Champion's alone (the Quest Point Cape). A deck it doesn't list brings its own capes from cards.json.
  let BOT_DECKS = null;
  function botDecks() {
    if (BOT_DECKS) return BOT_DECKS;
    BOT_DECKS = root.RSTCG_BOT_DECKS || null;
    if (!BOT_DECKS && node) { try { BOT_DECKS = require('./bot_decks.json'); } catch (e) { BOT_DECKS = null; } }
    return BOT_DECKS || {};
  }
  function capeChoices(deck, level) {
    const d = R.DECKS.find((x) => x.name === deck);
    const rows = botDecks()[deck];
    if (!rows) return d ? d.capes.map((cape) => ({ cape, cards: d.cards })) : [];
    return rows.filter((r) => !r.hard || level === 'hard').map((r) => ({ cape: r.cape, cards: r.cards || d.cards }));
  }
  // One of them, evenly: u is a number in [0, 1). The page passes Math.random() and saves the result with the
  // duel (config.botCape, config.botCards), so a resumed duel never rolls again.
  function rollCape(deck, level, u) {
    const cs = capeChoices(deck, level);
    return cs.length ? cs[Math.min(cs.length - 1, Math.floor(u * cs.length))] : null;
  }

  // ---------- greedy that knows the game is a race ----------
  // The first player to claim a cape wins three turns later unless they are killed first. Greedy plays as
  // if it didn't know: it claims when it is already too late, keeps building while the clock runs, and only
  // sees a kill that takes one action. This bot fixes those, and nothing else about greedy's judgement.
  const SHARP = {
    tick: 2.0,                         // how much more a step towards a cape is worth than greedy thinks
    race: { 2: [1.6, 3.0, 2.5], 3: [1.3, 1.0, 1.0] },   // they wear a cape, N of my turns left: damage x a + b, the rest - c
    guard: [1.5, 0.6, 2.0],            // I wear a cape: drawing costs this, damage is worth x this, defence + this
  };
  const ATTACK = new Set(['spell', 'ability', 'rapid', 'longrange', 'destroy']);
  function isAttack(g, i, a) {       // a move that hits the other side now
    const p = g.players[i];
    if (a[0] === 'punch' || a[0] === 'swing' || a[0] === 'free_swing') return true;
    if (a[0] === 'spec') return !R.FREE_SPECS.has(p.weapon_card().spec);
    if (a[0] !== 'play') return false;
    const c = CARDS[a[1]];
    return ATTACK.has(c.kind) && (c.kind !== 'spell' && c.kind !== 'destroy' || c.damage > 0);
  }
  const DEFENCE = new Set(['shield', 'armor', 'food']);

  class SharpBot extends Focused(SteadyBot) {
    constructor(tune) {
      super();
      this.k = Object.assign({}, SHARP, tune || {});
    }

    attacks(g, i, a) { return isAttack(g, i, a); }

    defends(g, i, a) {
      const p = g.players[i];
      if (a[0] === 'varrock') return true;
      if (a[0] === 'spec') return R.FREE_SPECS.has(p.weapon_card().spec);
      if (a[0] !== 'play') return false;
      const c = CARDS[a[1]];
      return DEFENCE.has(c.kind) || c.kind === 'longrange' || c.effect === 'redemption' || a[1] === 'Lumbridge';
    }

    score(g, i, a) {
      const p = g.players[i];
      const o = g.opp(i);
      const theirs = o.cape === null ? 0 : g.rules.cape_turns - o.cape;    // my turns left before their cape wins
      if (a[0] === 'claim') return theirs ? -10.0 : super.score(g, i, a);  // the second to claim is too late
      if (theirs === 1) {                                                   // last turn: greedy's all-out rule, for every attack
        const v = this.base_score(g, i, a);
        return this.attacks(g, i, a) ? v * 2.0 + 5.0 : v - 4.0;
      }
      if (theirs) {
        const [mul, add, sub] = this.k.race[theirs] || this.k.race[3];
        const v = this.base_score(g, i, a);
        return this.attacks(g, i, a) ? v * mul + add : v - sub;
      }
      if (p.cape !== null) {                                                // I'm on the clock: stay alive
        const [draw, hit, def] = this.k.guard;
        const v = this.base_score(g, i, a);
        if (v >= 900) return v;
        if (a[0] === 'draw') return v - draw;
        if (this.defends(g, i, a)) return v + def;
        return this.attacks(g, i, a) ? v * hit : v;
      }
      const v = this.base_score(g, i, a);
      if (v >= 900) return v;
      return g.cape_table.length ? v + this.k.tick * this.cape_bonus(g, i, a) : v;
    }

    // What a move does to the opponent right now, before their shield, and how often it can be made this turn.
    strike(g, i, a, left) {
      const p = g.players[i];
      const w = p.weapon_card();
      const hit = (amount, style, src, ia, ip) => { const [to, so] = g.compute_damage(i, amount, style, !!ia, !!ip, src); return to + so; };
      if (a[0] === 'punch') return [hit(g.rules.punch_damage, 'melee', 'punch', true, true), left];
      if (a[0] === 'swing' || a[0] === 'free_swing') {
        const once = a[0] === 'free_swing' ? 1 : left;
        if (w.kind === 'bow') {
          return a[1] === 'ranged' ? [hit(w.hit + p.ammo.bonus, 'ranged', 'bow'), Math.min(once, p.ammo.shots)]
            : [hit(w.bash_hit, 'melee', 'weapon'), Math.min(once, p.weapon.dur)];
        }
        const src = w.kind === 'thrown' ? 'thrown' : w.kind === 'staff' ? 'autocast' : 'weapon';
        return [hit(w.hit, a[1], src) * w.hits, Math.min(once, p.weapon.dur)];
      }
      if (a[0] === 'spec') {
        switch (w.spec) {
          case 'war_god': return [hit(w.hit, 'melee', 'spec'), 1];
          case 'sunder': return [hit(w.hit + w.spec_val, 'melee', 'spec'), 1];
          case 'snapshot': return [hit(w.hit + p.ammo.bonus, 'ranged', 'spec') * Math.min(2, p.ammo.shots), 1];
          case 'soulshot': return [hit(w.hit + p.ammo.bonus + w.spec_val, 'ranged', 'spec', true), 1];
          case 'iban': return [hit(w.spec_val, 'magic', 'spec'), 1];
          case 'lightning': return [hit(w.hit, 'melee', 'spec') + hit(w.spec_val, 'magic', 'spec'), 1];
          default: return [0, 0];
        }
      }
      if (a[0] !== 'play') return [0, 0];
      const c = CARDS[a[1]];
      let copies = 0;
      for (const x of p.hand) if (x === a[1]) copies++;
      if (c.kind === 'spell' && c.damage) return [hit(c.damage, 'magic', 'spell'), copies];
      if (c.kind === 'ability') return [hit(w.hit + c.damage, 'melee', 'ability', c.ignores_armor), Math.min(copies, p.weapon.dur)];
      if (c.kind === 'destroy' && c.damage) return [hit(c.damage, ['melee', 'ranged', 'magic'].includes(c.style) ? c.style : 'none', 'spell'), copies];
      if (c.kind === 'rapid' || c.kind === 'longrange') {
        const thrown = w.kind === 'thrown';
        const shots = Math.min(c.kind === 'rapid' ? 2 : 1, thrown ? p.weapon.dur : p.ammo.shots);
        return [hit(w.hit + (thrown ? 0 : p.ammo.bonus) + (c.kind === 'longrange' ? -1 : 0), 'ranged', 'ability') * shots, copies];
      }
      return [0, 0];
    }

    // The first move of a kill this turn, when the moves I have left add up to one.
    kill(g, i, legal) {
      const o = g.opp(i);
      const left = g.actions_left;
      if (o.lp > 36 || (g.location === 'Lumbridge' && !o.lumbridge_used)) return null;      // more than a turn can do
      const hits = [];
      for (const a of legal) {
        const [amount, times] = this.strike(g, i, a, left);
        if (amount > 0 && times > 0) hits.push({ a, amount, times, free: a[0] === 'free_swing' });
      }
      hits.sort((x, y) => y.amount - x.amount);
      let total = 0;
      let used = 0;
      let first = null;
      for (const h of hits) {
        const n = h.free ? 1 : Math.min(h.times, left - used);
        if (n <= 0) continue;
        total += n * h.amount;
        if (!h.free) used += n;
        first = first || h.a;
      }
      return first && total - (o.shield ? o.shield.soak : 0) >= o.lp ? first : null;
    }

    choose(g, i, legal) {
      let best = null;
      let bestV = -Infinity;
      for (const a of legal) {
        const v = this.score(g, i, a);
        if (v > bestV) { best = a; bestV = v; }
      }
      return bestV >= 900 ? best : this.kill(g, i, legal) || best;
    }
  }

  // ---------- Hard ----------
  const HARD = {
    turns: 3500,             // the most turns of play one decision may simulate, over all its playouts
    opening: [1500, 2500],   // ... and less on each player's first and second turn, when a playout is longest and tells least
    width: 6,                // how many of its top choices it tries
    batch: 4,                // deals given to every move still in the running before the standings are checked
    wait: 8,                 // deals played before any move is dropped
    z: 2.0,                  // a move this many standard errors behind the leader is dropped
    stay: 3.0,               // ... but its first choice has to be this far behind
    edge: 1.0,               // and when the budget runs out, another move replaces the first choice only if it is this far ahead
    same: 12,                // a move that has matched a better-ranked one on this many deals is taken to be the same move
    horizon: 80,             // turns a playout may run before it counts as a draw
    pause: 0,                // let the page breathe after this many playouts (0: never; the answer is the same either way)
  };

  // In a playout the opponent is played by greedy and Hard's own seat by SharpBot, which is also what picks
  // and orders the moves it tries. Reactions and discards follow greedy's rules: searching them gained nothing.
  class HardBot extends HeuristicBot {
    constructor(seed, opts) {
      super(seed);
      this.seed = seed >>> 0;
      this.opt = Object.assign({}, HARD, opts || {});
      this.searches = 0;       // for the tests: decisions searched, playouts played, turns simulated
      this.played = 0;
      this.spent = 0;
    }

    setup(g) {
      super.setup(g);
      this.greedy = new SteadyBot();
      this.greedy.setup(g);
      this.sharp = new SharpBot();
      this.sharp.setup(g);
      this.sharp.focus = this.focus || null;      // its own seat plays towards its cape; its model of you stays greedy
      this.forced = null;
    }

    // My seat in a playout: the one move being tried, then the usual play.
    seat() {
      const sharp = this.sharp;
      return {
        choose: (g, i, legal) => { const f = this.forced; if (f) { this.forced = null; return f; } return sharp.choose(g, i, legal); },
        react: (g, j, amount, style, src, opts) => sharp.react(g, j, amount, style, src, opts),
        discard_choice: (g, i) => sharp.discard_choice(g, i),
      };
    }

    // Every decision gets its own dice, from the seed and what anyone at the table can see.
    dice(g, i) {
      const p = g.players[i];
      const o = g.players[1 - i];
      return new RNG(mix(this.seed, g.turn, g.actions_left, g.free_plays_used, p.hand.length, p.lp, o.lp, 1));
    }

    // Race the moves: deal the same hidden cards to every move still in the running, play each one out, and
    // after every few deals drop the moves that are clearly behind. Returns the index of the move left standing.
    async search(g, i, moves) {
      const o = this.opt;
      const rng = this.dice(g, i);
      const fast = fastEngine();
      const hidden = hiddenFrom(g, i);
      const mine = this.seat();
      const agents = i === 0 ? [mine, this.greedy] : [this.greedy, mine];
      const cap = g.turn < 2 ? o.opening[0] : g.turn < 4 ? o.opening[1] : o.turns;
      const won = moves.map(() => []);            // each move's results, deal by deal
      const total = (k) => { let t = 0; for (const v of won[k]) t += v; return t; };
      const behind = (k, lead) => {               // how far move k trails the leader, in standard errors
        let sum = 0;
        let sq = 0;
        const n = won[k].length;
        for (let r = 0; r < n; r++) { const d = won[lead][r] - won[k][r]; sum += d; sq += d * d; }
        const mean = sum / n;
        const se = Math.sqrt(Math.max(0, sq / n - mean * mean) / n);
        return mean <= 0 ? 0 : se === 0 ? Infinity : mean / se;
      };
      let alive = moves.map((_, k) => k);
      let spent = 0;
      let deals = 0;
      let since = 0;
      while (alive.length > 1 && spent < cap) {
        for (let b = 0; b < o.batch; b++) {
          const seed = rng.randrange(0x7fffffff) + 1;
          for (const k of alive) {
            const s = cloneGame(g, i, new RNG(seed), agents, hidden, fast);
            s.note = NOOP;                          // nothing in the rules reads the log, the events or the stats
            s.emit = NOOP;
            s.stat = NOOP;
            this.forced = moves[k];
            await s.resume_turn(g.actions_left, g.free_plays_used);
            const end = s.turn + o.horizon;
            while (s.winner === null && s.turn < end) await s.play_turn();
            this.forced = null;
            won[k].push(s.winner === i ? 1 : s.winner === null ? 0.5 : 0);
            spent += s.turn - g.turn + 1;
            this.played++;
            if (o.pause && ++since >= o.pause) { since = 0; await breathe(); }
          }
          deals++;
        }
        let lead = alive[0];
        for (const k of alive) if (total(k) > total(lead)) lead = k;      // ties go to the better-ranked move
        const kept = [];
        for (const k of alive) {
          if (k !== lead) {
            if (deals >= o.wait && behind(k, lead) > (k === 0 ? o.stay : o.z)) continue;                   // clearly behind
            if (deals >= o.same && kept.some((q) => won[q].every((v, r) => v === won[k][r]))) continue;   // a copy
          }
          kept.push(k);
        }
        alive = kept;
      }
      let best = alive[0];
      for (const k of alive) if (total(k) > total(best)) best = k;
      if (best !== 0 && alive[0] === 0 && behind(0, best) < o.edge) best = 0;    // not clearly better than the first choice
      this.searches++;
      this.spent += spent;
      return best;
    }

    // The moves in the order SharpBot likes them, ties in a fixed order (so the order the engine lists moves
    // in doesn't matter), and a kill that takes the whole turn at the front.
    ranked(g, i, legal) {
      const order = legal.map((a) => ({ a, k: key(a), s: this.sharp.score(g, i, a) }))
        .sort((x, y) => y.s - x.s || (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
      if (order[0].s < 900) {
        const first = this.sharp.kill(g, i, legal);
        const at = first ? order.findIndex((x) => x.a === first) : -1;
        if (at > 0) order.unshift(order.splice(at, 1)[0]);
      }
      return order;
    }

    async choose(g, i, legal) {
      if (legal.length === 1) return legal[0];
      const order = this.ranked(g, i, legal);
      if (order[0].s >= 900) return order[0].a;            // a kill is a kill
      const moves = order.slice(0, this.opt.width).map((x) => x.a);
      return moves[await this.search(g, i, moves)];
    }

    discard_choice(g, i) {                                 // greedy's choice, without its dice
      const names = [...new Set(g.players[i].hand)];
      return names.sort((x, y) => this.keep_value(g, i, x) - this.keep_value(g, i, y) || (x < y ? -1 : 1))[0];
    }
  }

  // ---------- Easy ----------
  const EASY = {
    overlook: 0.5,        // chance it doesn't notice any one of its options this action
    overlook_claim: 0.8,  // the same for a cape that is ready to claim: new players forget capes
    noise: 1.0,           // how far it misjudges the options it does notice
    shield_blind: 0.5,    // it counts damage a shield would soak as if it landed (greedy counts about half)
    miss_react: 0.4,      // chance it forgets to react to a hit that wouldn't finish it
  };

  // Easy plays greedy's game with a new player's habits: it doesn't see every option it has (so it takes
  // the best of the ones it noticed), it is slow to claim capes, and it forgets its reactions. It never
  // misses a winning blow or a cape about to win, and it never picks a move greedy thinks is harmful.
  class EasyBot extends HeuristicBot {
    constructor(seed, opts) {
      super(seed);
      this.opt = Object.assign({}, EASY, opts || {});
    }

    // How much of this attack the opponent's shield would take.
    soaked(g, i, a) {
      const p = g.players[i];
      if (a[0] === 'swing' || a[0] === 'free_swing') {
        const w = p.weapon_card();
        const amount = w.kind !== 'bow' ? w.hit : a[1] === 'ranged' ? w.hit + p.ammo.bonus : w.bash_hit;
        return g.compute_damage(i, amount, a[1], false, false, 'weapon')[1] * w.hits;
      }
      if (a[0] === 'play' && CARDS[a[1]].kind === 'spell' && CARDS[a[1]].damage) {
        return g.compute_damage(i, CARDS[a[1]].damage, 'magic', false, false, 'weapon')[1];
      }
      return 0;
    }

    choose(g, i, legal) {
      const o = g.opp(i);
      const doomed = o.cape !== null && o.cape >= g.rules.cape_turns - 1;
      const order = legal.map((a) => ({ a, k: key(a), s: this.score(g, i, a) }))
        .sort((x, y) => y.s - x.s || (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
      if (order[0].s >= 900 || doomed) return order[0].a;  // it doesn't miss a kill, or a cape about to win
      const swing = Math.max(-Infinity, ...order.filter((x) => x.a[0] === 'swing' || x.a[0] === 'free_swing').map((x) => x.s));
      let best = null;
      let bestV = -Infinity;
      for (const x of order) {
        const blink = this.rng.random();
        const roll = this.rng.random();
        if (blink < (x.a[0] === 'claim' ? this.opt.overlook_claim : this.opt.overlook)) continue;
        if (x.s <= 0 && order[0].s > 0) continue;          // not a move that only does harm
        if (x.a[0] === 'punch' && swing > x.s) continue;   // nor a punch with a better weapon in its hand
        const v = x.s + this.opt.shield_blind * this.soaked(g, i, x.a) + roll * this.opt.noise;   // a hit on a shield still feels like a hit
        if (v > bestV) { best = x.a; bestV = v; }
      }
      return best || order[0].a;
    }

    react(g, j, amount, style, src, opts) {
      const me = g.players[j];
      const [incoming] = g.compute_damage(1 - j, amount, style);
      const forget = this.rng.random() < this.opt.miss_react;
      if (forget && incoming < me.lp) return null;
      return super.react(g, j, amount, style, src, opts);
    }

    discard_choice(g, i) {
      const names = [...new Set(g.players[i].hand)].sort();
      let best = null;
      let bestV = Infinity;
      for (const n of names) {
        const v = this.keep_value(g, i, n) + this.rng.random() * this.opt.noise;
        if (v < bestV) { best = n; bestV = v; }
      }
      return best;
    }
  }

  // ---------- Goblin, since 2026-11-30: "Need", then "Kill" ----------
  // Ramon: "It's the player that sees 'Cape' and thinks 'Need' until one is claimed. Then all it thinks is 'Kill'."
  // And: easy, but not ridiculous. The old Goblin (EasyBot) could miss any of its options each action, so it drew
  // cards with the rune it needed in hand, and it left a ready cape unclaimed three times in four. This one:
  //   - until a cape is claimed, a step towards a cape (either one) looms large, and a ready cape is claimed at once;
  //   - once one is claimed, by either side, capes are forgotten: it attacks with all it has and neglects its defence;
  //   - it doesn't think of every move (its best one included), but never takes one clearly worse than its best
  //     (`close`); among the rest it misjudges (noise), counts a hit on a shield as if it landed, and sometimes
  //     forgets a reaction.
  // Measured against greedy with the Quick Duel cape roll: 34.1% on the starter pairings (the old Goblin 31.9%),
  // 36.6% over every bot deck (32.9%), with a fifth of the old one's big blunders (moves greedy rates 10 or more
  // below its best: 1.5% of its decisions, was 8.3%; 6 or more: 7.3%, was 13.8%).
  // Like the old Goblin it never misses a winning blow or a cape about to win, and never picks a move greedy thinks
  // is harmful (EasyBot.choose). The old Goblin stays for story duels and duels saved before (makeBot's `classic`).
  const GOBLIN = {
    need: 2.0,              // before a claim: a step towards a cape is worth this many times what greedy thinks
    kill: [1.5, 2.0, 3.0],  // after one: an attack's value x a + b, anything else - c
    overlook: 0.65,         // chance it doesn't think of a move, its best included (the old Goblin: 0.5)...
    close: 10.0,            // ...but it only ever weighs moves within this much of its best (the old Goblin: any)
    noise: 6.0,             // how far it misjudges them (greedy: 0.25, the old Goblin: 1.0)
    shield_blind: 0.5,      // a hit on a shield feels like a hit
    miss_react: 0.4,        // chance it forgets to react to a hit that wouldn't finish it
  };
  class GoblinBot extends EasyBot {
    constructor(seed, opts) { super(seed, Object.assign({}, GOBLIN, opts || {})); }
    score(g, i, a) {
      const p = g.players[i];
      const o = g.opp(i);
      const claimed = Object.keys(g.cape_claimed).length > 0;
      if (a[0] === 'claim') return claimed ? -10.0 : 60.0;     // Need (a winning blow still comes first)
      const v = this.base_score(g, i, a);
      if (v >= 900) return v;
      if (claimed) {                                            // Kill
        const doomed = o.cape !== null && o.cape >= g.rules.cape_turns - 1;
        const [mul, add, sub] = doomed ? [2.0, 5.0, 4.0] : this.opt.kill;
        return isAttack(g, i, a) ? v * mul + add : v - sub;
      }
      return g.cape_table.length && p.cape === null ? v + this.opt.need * this.cape_bonus(g, i, a) : v;
    }

    // It weighs only the moves that look nearly as good as its best (within `close`), and misjudges which of
    // those is best (noise), counting a hit on a shield as if it landed. A move clearly worse than its best it
    // sees is worse: those were the old Goblin's ridiculous ones. A winning blow, or the last turn before the
    // other side's cape wins, gets its best move.
    choose(g, i, legal) {
      const o = g.opp(i);
      const doomed = o.cape !== null && o.cape >= g.rules.cape_turns - 1;
      const order = legal.map((a) => ({ a, k: key(a), s: this.score(g, i, a) }))
        .sort((x, y) => y.s - x.s || (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
      if (order[0].s >= 900 || doomed) return order[0].a;
      const swing = Math.max(-Infinity, ...order.filter((x) => x.a[0] === 'swing' || x.a[0] === 'free_swing').map((x) => x.s));
      let best = null;
      let bestV = -Infinity;
      for (const x of order) {
        const blink = this.rng.random();
        const roll = this.rng.random();
        if (order[0].s - x.s > this.opt.close) continue;              // clearly worse: it can tell
        if (x.a[0] === 'punch' && swing > x.s) continue;               // nor a punch with a better weapon in its hand
        if (blink < this.opt.overlook) continue;                       // didn't think of it (its best too, sometimes)
        if (x.s <= 0 && order[0].s > 0) continue;                      // nor a move that only does harm
        const v = x.s + this.opt.shield_blind * this.soaked(g, i, x.a) + roll * this.opt.noise;
        if (v > bestV) { best = x.a; bestV = v; }
      }
      return best || order[0].a;
    }
  }

  // opts.focus: play towards the cape it brought (Guard and Champion). opts.classic: the Goblin before 2026-11-30.
  function makeBot(level, seed, opts) {
    const { focus, classic, ...tune } = opts || {};
    const f = focus === true ? FOCUS : focus || null;
    if (level === 'easy') return classic ? new EasyBot(seed, tune) : new GoblinBot(seed, tune);
    if (level === 'hard') { const b = new HardBot(seed, tune); b.focus = f; return b; }
    return f ? new GuardBot(seed, f) : new HeuristicBot(seed);
  }

  const api = { LEVELS, makeBot, EasyBot, GoblinBot, HardBot, SteadyBot, SharpBot, GuardBot, cloneGame, hiddenFrom, mix, unwait, fastEngine,
    FOCUS, capeChoices, rollCape, botDecks };
  if (node) module.exports = api;
  root.RSTCGLevels = api;
})(typeof window !== 'undefined' ? window : globalThis);
