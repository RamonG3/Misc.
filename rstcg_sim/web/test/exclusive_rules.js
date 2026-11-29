// The skill level exclusives' rules (2026-11-29, EXCLUSIVES_BRIEF.md), one scripted situation each, in engine.js:
// the same as web/test/exclusive_rules.py.
//   node web/test/exclusive_rules.js             prints the JSON
//   node web/test/exclusive_rules.js --compare   runs the Python side too and diffs them; ends "all passed"
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const R = require('../engine.js');
R.setData(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.json'), 'utf8')));
const CARDS = R.CARDS;

const key = (a) => a.map((x) => (x === null || x === undefined ? '' : String(x))).join('/');
class Rec {          // takes the first action of `plan` that is legal (else draws), and writes down what was legal
  constructor(plan = [], react = null) { this.plan = [...plan]; this.seen = []; this.reacted = []; this._react = react; }
  choose(g, i, legal) {
    this.seen.push(legal.map(key).sort());
    for (const want of this.plan) {
      const a = legal.find((x) => key(x) === want);
      if (a) { this.plan.splice(this.plan.indexOf(want), 1); return a; }
    }
    return ['draw'];
  }
  discard_choice(g, i) { return g.players[i].hand.slice().sort()[0]; }
  react(g, j, amount, style, src, opts) { this.reacted.push(opts.slice().sort()); return opts.includes(this._react) ? this._react : null; }
}

function fresh(loc = null, agents = [{}, {}]) {
  const g = new R.Game([{ 'Bronze Bar': 60 }, { 'Bronze Bar': 60 }], agents, 3, {});
  for (const q of g.players) { q.hand = []; q.deck = Array(20).fill('Bronze Bar'); q.discard = Array(10).fill('Bronze Bar'); q.materials = {}; }
  g.location = loc;
  g.turn = 4;
  return [g, g.players[0], g.players[1]];
}
const sortObj = (o) => Object.fromEntries(Object.entries(o).filter(([, n]) => n).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const snap = (g) => {
  const out = { loc: g.location };
  g.players.forEach((q, k) => {
    out['p' + k] = { lp: q.lp, weapon: q.weapon && { name: q.weapon.name, dur: q.weapon.dur },
      shield: q.shield && { name: q.shield.name, soak: q.shield.soak },
      ammo: q.ammo && { card: q.ammo.card, shots: q.ammo.shots },
      armor: q.armor, buff: q.buff, hand: q.hand.slice().sort(), discard: q.discard.slice().sort(), mats: sortObj(q.materials),
      lost: q.lost_actions, bound: q.bound, cake: [q.cake_left, q.cake_heal], pie: q.pie_turns, lt: q.lt_bonus,
      furnace: q.furnace_used, cape: sortObj(q.cape_prog) };
  });
  return out;
};
// after eating: healing took random cards from the discard (each engine its own dice); set the piles both agree on
function norm(p, card) {
  p.deck = Array(p.deck.length).fill('Bronze Bar');
  const n = p.discard.length - (p.discard.includes(card) ? 1 : 0);
  p.discard = [card, ...Array(n).fill('Bronze Bar')];
}
const acts = (g, i, name) => g.card_actions(i, CARDS[name], false).map((a) => (a[2] === null || a[2] === undefined ? '' : a[2])).sort();
const add = (m, o) => { for (const [k, n] of Object.entries(o)) m[k] = (m[k] || 0) + n; };

async function run() {
  const R_ = {};
  let g, p, o, rec;
  // Battleaxes: two-handed (the shield goes), no shield while it's held; Slash and Crush take them
  [g, p, o] = fresh();
  add(p.materials, { 'Bronze Bar': 1, 'Mithril Bar': 2 });
  p.shield = { name: 'Kiteshield', soak: 8 };
  R_.axe_legal = acts(g, 0, 'Mithril Battleaxe');
  await g.apply_card(0, 'Mithril Battleaxe', null);
  R_.axe = snap(g);
  R_.axe_shield = acts(g, 0, 'Mithril Towershield');
  R_.axe_slash = acts(g, 0, 'Slash'); R_.axe_crush = acts(g, 0, 'Crush');
  await g.apply_card(0, 'Slash', null);
  R_.axe_slashed = snap(g);
  // Towershields cost bars in play
  [g, p, o] = fresh();
  R_.tower_none = acts(g, 0, 'Rune Towershield');
  add(p.materials, { 'Rune Bar': 1 });
  R_.tower_rune = acts(g, 0, 'Rune Towershield');
  await g.apply_card(0, 'Rune Towershield', null);
  await g.deal(1, 18, 'melee', 'weapon', { unreactable: true });
  R_.tower_hit = snap(g);
  // Ava's Attractor: a bow with arrows (or its own shots), +3
  [g, p, o] = fresh();
  R_.ava_nobow = acts(g, 0, "Ava's Attractor");
  p.weapon = { name: 'Shortbow', dur: null, energy: 0 };
  p.ammo = { card: 'Mithril Arrows', bonus: 3, shots: 1, tier: 2 };
  R_.ava_bow = acts(g, 0, "Ava's Attractor");
  await g.apply_card(0, "Ava's Attractor", null);
  R_.ava = snap(g);
  R_.ava_free = g.is_free(0, ['play', "Ava's Attractor", null], 0);
  // Weaken: 5 damage and a lost action (twice in a turn: still one); Bind: 8 damage, no weapon attacks next turn
  [g, p, o] = fresh();
  add(p.materials, { 'Chaos Rune': 1, 'Air Rune': 3 });
  await g.apply_card(0, 'Weaken', null);
  await g.apply_card(0, 'Weaken', null);
  R_.weaken = snap(g);
  await g.apply_card(0, 'Bind', null);
  R_.bind = snap(g);
  // Bind and Weaken on the opponent's turn: what they may do, and how many actions they get
  rec = new Rec(['play/Slash/', 'play/Mithril Battleaxe/']);
  [g, p, o] = fresh(null, [{}, rec]);
  o.hand = ['Slash', 'Mithril Battleaxe', 'Rapid'];
  add(o.materials, { 'Bronze Bar': 1, 'Mithril Bar': 2 });
  o.weapon = { name: 'Mithril Scimitar', dur: 3, energy: 2, played: 0 };
  o.bound = true; o.lost_actions = 1;
  g.active = 1; g.turn = 5;
  await g.play_turn();
  R_.bound_turn = { seen: rec.seen, after: snap(g), turn: g.turn };
  rec = new Rec();
  [g, p, o] = fresh(null, [{}, rec]);
  o.weapon = { name: 'Mithril Scimitar', dur: 3, energy: 2, played: 0 };
  g.active = 1; g.turn = 5;
  await g.play_turn();
  R_.free_turn = { seen: rec.seen, turn: g.turn };
  // Steel Skin: damage you take -2, any style but none; elite (3 turns)
  [g, p, o] = fresh();
  await g.apply_card(1, 'Steel Skin', null);
  R_.steel = [...['melee', 'ranged', 'magic', 'necrotic', 'none'].map((s) => g.compute_damage(0, 10, s)), g.compute_damage(0, 1, 'melee')];
  R_.steel_snap = snap(g);
  // Protect Item: the killing blow leaves 3 cards; not twice a round, not in the Duel Arena
  for (const [k, loc] of [[0, null], [1, 'Duel Arena'], [2, 'Lumbridge']]) {
    [g, p, o] = fresh(loc);
    o.hand = ['Protect Item'];
    o.deck = Array(6).fill('Bronze Bar');
    await g.deal(0, 9, 'melee', 'weapon', { unreactable: true });
    R_[`protect_${k}`] = { snap: snap(g), winner: g.winner };
  }
  [g, p, o] = fresh();
  o.hand = ['Protect Item'];
  o.deck = Array(6).fill('Bronze Bar');
  o.reacted_round = Math.floor(g.turn / 2);
  await g.deal(0, 9, 'melee', 'weapon', { unreactable: true });
  R_.protect_reacted = { snap: snap(g), winner: g.winner };
  [g, p, o] = fresh();
  o.hand = ['Protect Item'];
  o.deck = Array(2).fill('Bronze Bar');
  await g.deal(0, 9, 'melee', 'weapon', { unreactable: true });
  R_.protect_two = { snap: snap(g), winner: g.winner };
  // Cake: 2 now, 2 at the start of each of the next two turns; Wild Pie: +2 on the next Ranged attack, this turn or next
  rec = new Rec();
  [g, p, o] = fresh(null, [rec, rec]);
  p.deck = Array(20).fill('Bronze Bar');
  g.active = 0; g.turn = 4;
  await g.apply_card(0, 'Cake', null);
  norm(p, 'Cake');
  {
    const a = snap(g);
    const seen = [a.p0.lp];
    for (let k = 0; k < 3; k++) { g.active = 0; await g.play_turn(); seen.push([g.players[0].lp, g.players[0].cake_left]); }
    R_.cake = [a, seen];
  }
  [g, p, o] = fresh();
  p.weapon = { name: 'Shortbow', dur: null, energy: 0 };
  p.ammo = { card: null, bonus: 0, shots: 4, tier: 1 };
  await g.apply_card(0, 'Wild Pie', null);
  norm(p, 'Wild Pie');
  R_.pie_bonus = [g.attack_bonus(0, 'ranged', 'bow'), g.attack_bonus(0, 'melee', 'weapon'), g.attack_bonus(0, 'ranged', 'punch')];
  await g.shoot(0);
  R_.pie_shot = snap(g);
  R_.pie_after = g.attack_bonus(0, 'ranged', 'bow');
  rec = new Rec();
  [g, p, o] = fresh(null, [rec, rec]);
  p.weapon = { name: 'Shortbow', dur: null, energy: 0 };
  await g.apply_card(0, 'Wild Pie', null);
  {
    const out = [];
    for (let k = 0; k < 2; k++) { g.active = 0; await g.play_turn(); out.push([g.players[0].pie_turns, g.attack_bonus(0, 'ranged', 'bow')]); }
    R_.pie_expires = out;
  }
  // Hatchets and the Massive Pouch: every choice of logs (runes) from the deck
  [g, p, o] = fresh();
  p.deck = ['Willow Logs', 'Normal Logs', 'Willow Logs', 'Bronze Bar', 'Yew Logs', 'Air Rune', 'Fire Rune', 'Fire Rune', 'Death Rune'];
  R_.hatchet_m = acts(g, 0, 'Mithril Hatchet'); R_.hatchet_r = acts(g, 0, 'Rune Hatchet'); R_.pouch_l = acts(g, 0, 'Massive Pouch');
  await g.apply_card(0, 'Rune Hatchet', 'Normal Logs|Willow Logs|Willow Logs');
  await g.apply_card(0, 'Massive Pouch', 'Air Rune|Fire Rune');
  R_.gathered = snap(g);
  R_.gather_short = [acts(g, 0, 'Mithril Hatchet'), acts(g, 0, 'Massive Pouch')];
  p.deck = ['Bronze Bar'];
  R_.gather_none = [acts(g, 0, 'Mithril Hatchet'), acts(g, 0, 'Massive Pouch')];
  // Blast Furnace: the first bar each turn is free, outside the cap; other materials and the second bar are not
  [g, p, o] = fresh('Blast Furnace');
  const bar = ['play', 'Mithril Bar', null], log = ['play', 'Normal Logs', null];
  R_.furnace = [g.is_free(0, bar, 3), g.is_free(0, log, 0), g.spend(0, bar, 2, 3), g.is_free(0, bar, 0), g.spend(0, bar, 2, 0), g.is_free(1, bar, 0)];
  [g, p, o] = fresh();
  R_.no_furnace = [g.is_free(0, bar, 0), g.spend(0, bar, 2, 0)];
  // Masterwork Armour
  [g, p, o] = fresh();
  o.armor = 'Masterwork Armour';
  p.armor = 'Masterwork Armour';
  R_.masterwork = ['melee', 'ranged', 'magic', 'necrotic'].map((s) => g.compute_damage(0, 10, s, false, false, 'weapon'));
  // the Wicked Hood: one rune of any kind, wherever it's short, but never a bar
  [g, p, o] = fresh();
  add(p.materials, { 'Wicked Hood': 1, 'Chaos Rune': 1, 'Air Rune': 1 });
  R_.hood = [p.meets(CARDS.Weaken.req), p.meets(CARDS.Bind.req), p.meets([['Death Rune', 1], ['Chaos Rune', 1]]),
    p.meets([['Death Rune', 2]]), p.meets([['Bronze Bar', 1]]), p.family_count('rune'), p.family_count('any'),
    acts(g, 0, 'Weaken'), acts(g, 0, 'Bind')];
  // Life Transfer: needs a weapon with durability (or a bow with arrows) and more deck than it costs
  [g, p, o] = fresh();
  R_.lt_none = acts(g, 0, 'Life Transfer');
  p.weapon = { name: 'Mithril Scimitar', dur: 1, energy: 0, played: 0 };
  R_.lt_sword = acts(g, 0, 'Life Transfer');
  await g.apply_card(0, 'Life Transfer', null);
  {
    const a = snap(g);
    const b = g.attack_bonus(0, 'melee', 'weapon');
    await g.do_swing(0, 'melee');
    R_.lt = [a, b, snap(g), g.attack_bonus(0, 'melee', 'weapon')];
  }
  [g, p, o] = fresh();
  p.weapon = { name: 'Shortbow', dur: null, energy: 0 };
  p.ammo = { card: null, bonus: 0, shots: 1, tier: 1 };
  await g.apply_card(0, 'Life Transfer', null);
  R_.lt_bow = snap(g);
  p.deck = Array(2).fill('Bronze Bar');
  R_.lt_short = acts(g, 0, 'Life Transfer');
  // Darkness: blocks an attack of any style, once a round; not a Punch; not in the Duel Arena
  const out = {};
  for (const style of ['melee', 'ranged', 'magic', 'necrotic']) {
    rec = new Rec([], 'Darkness');
    [g, p, o] = fresh(null, [{}, rec]);
    o.hand = ['Darkness', 'Protect from Melee'];
    const dealt = await g.deal(0, 9, style, 'weapon');
    out[style] = [rec.reacted, dealt, snap(g).p1.lp, o.hand.slice().sort()];
  }
  rec = new Rec([], 'Darkness');
  [g, p, o] = fresh(null, [{}, rec]);
  o.hand = ['Darkness'];
  await g.deal(0, 2, 'melee', 'punch', { ignore_armor: true, ignore_prayer: true });
  out.punch = rec.reacted;
  [g, p, o] = fresh('Duel Arena', [{}, rec]);
  o.hand = ['Darkness'];
  await g.deal(0, 9, 'magic', 'spell');
  out.arena = [rec.reacted, o.lp];
  R_.darkness = out;
  return R_;
}

const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((kk) => [kk, v[kk]])) : v));
run().then((js) => {
  if (!process.argv.includes('--compare')) { console.log(canon(js)); return; }
  const py = JSON.parse(execFileSync('python3', [path.join(__dirname, 'exclusive_rules.py')], { encoding: 'utf8' }));
  const bad = Object.keys({ ...py, ...js }).filter((k) => canon(py[k]) !== canon(js[k]));
  for (const k of bad) console.log(`DIFFERS: ${k}\n  py ${canon(py[k])}\n  js ${canon(js[k])}`);
  console.log(`${Object.keys(py).length} situations · ${bad.length ? 'FAILED' : 'all passed'}`);
  process.exitCode = bad.length ? 1 : 0;
});
