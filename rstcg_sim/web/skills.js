/* Skills and level-ups (SKILLS_BRIEF.md, Ramon's design, 2026-11-29).
 *
 * Playing cards earns XP in the skill each card belongs to; 99 is the top level. Nothing here changes the
 * rules: XP is counted beside a duel, never inside it, so engine.js and engine.py are untouched.
 *
 *   const SK = RSTCGSkills
 *   SK.SKILLS                  the ten, in the Skills screen's order
 *   SK.XP_TABLE[name]          { tier, skills: [...], how: 'play' | 'swing' | 'shield' } for every card that gives XP
 *   SK.xpOf(name)              [{ skill, xp }] a card gives (when played, or per attack: see `how`)
 *   SK.watch(g)                count a Game's XP as it is played: it emits { type: 'xp', who, skill, xp, card, at }
 *                              into g.events (at: 'play' | 'weapon' | 'block'). Works on the page's engine (async)
 *                              and the referee's (async/await taken out). Only this game: the hard bot's copies
 *                              (cloneGame) leave the wrappers behind, as they do the page's.
 *   SK.tally(events, who)      { skill: xp } of the xp events for one seat
 *   SK.XP_AT[L]                XP to reach level L (L = 1..99; XP_AT[1] = 0)
 *   SK.levelOf(xp)             1..99
 *   SK.progress(xp)            { level, into, need, frac }: how far into the level (need: XP from this level to the next)
 *   SK.REWARDS[L]              the reward for reaching level L (10, 20, ... 90, 99): { gp } | { packs } | { card } | { icon }
 *   SK.rewardsBetween(a, b)    the reward levels passed going from a XP to b XP: [L, ...]
 *   SK.rewardKeys(skill, L)    the bank's keys for one reward: 'Attack:10' (GP), 'Attack:60:1' and 'Attack:60:2' (packs),
 *                              'Attack:50' (the level's exclusive card)
 *   SK.gpOf(key), SK.isPack(key), SK.cardOf(key)   what a key is worth
 *   SK.CARD_REWARDS[skill]     { 50: card, 80: card }: each skill's exclusive cards (EXCLUSIVES_BRIEF.md, 2026-11-29)
 *   SK.allowed(xp)             { gp, packs, cards }: what the rewards of these XP totals give in all (for packs.js plausible())
 *   SK.owedKeys(xp, got)       the reward keys these XP totals have earned that `got` lacks (a reward added later)
 *
 * Where XP comes from (Ramon): cards played give their skill's XP; weapons give it per attack (a swing, a shot, a
 * throw, a staff's cast), landed or not; a shield block gives the defender Defence XP (BLOCK per point blocked);
 * hybrid cards give both skills; NPCs, quests, Locations and the like give none. XP = tier x the skill's STEP.
 * A reaction (a Protect prayer, a reversal, Protect Item, Darkness) gives its XP when it's played, from the 'react' event.
 */
(function (root) {
  'use strict';
  const SKILLS = ['Attack', 'Defence', 'Ranged', 'Prayer', 'Magic', 'Necromancy', 'Runecrafting', 'Smithing', 'Woodcutting', 'Cooking'];
  // XP per tier, by skill (tuned in the simulator to about 100 XP a duel in the skill a deck is built around)
  const STEP = { Attack: 10, Ranged: 7, Magic: 10, Necromancy: 8, Defence: 10, Prayer: 30, Cooking: 40, Smithing: 20, Woodcutting: 20, Runecrafting: 15 };
  const BLOCK = 3;                     // Defence XP per point of damage a shield blocks
  const ROWS = [                       // [tier, skills, how, cards]
    [1, 'Attack', 'swing', ['Bronze Dagger', 'Bronze Scimitar', 'Bronze Mace']],
    [2, 'Attack', 'swing', ['Mithril Sword', 'Mithril Scimitar', 'Mithril Mace', 'Ancient Mace', 'Excalibur', 'Barrelchest Anchor', 'Kinshra Sword']],
    [2, 'Attack', 'play', ['Slash', 'Stab', 'Crush', 'Parry', "Gunnar's Crusade"]],
    [3, 'Attack', 'swing', ['Rune Dagger', 'Rune Scimitar', 'Rune Mace']],
    [4, 'Attack', 'swing', ['Dragon Dagger', 'Granite Maul']],
    [2, 'Attack+Magic', 'swing', ['Magical Longsword', 'Saradomin Sword']],
    [1, 'Cooking', 'play', ['Shrimp', 'Karambwan']],
    [2, 'Cooking', 'play', ['Lobster']],
    [3, 'Cooking', 'play', ['Swordfish']],
    [4, 'Cooking', 'play', ['Shark']],
    [1, 'Defence', 'play', ['Wizard Robe', 'Leather Body', 'Bronze Platebody', 'Deathwarden Robe']],
    [1, 'Defence', 'shield', ['Wooden Shield']],
    [2, 'Defence', 'play', ["Green D'hide Body", 'Mithril Platebody', 'Mystic Robe Top', 'Adept Deathwarden Robe', 'Void Knight Top', 'White Knight Armor']],
    [2, 'Defence', 'shield', ['Kiteshield', 'Shield of Arrav']],
    [3, 'Defence', 'play', ['Infinity Top', "Black D'hide Body", 'Rune Platebody', 'Master Deathwarden Robe', 'Cabbage Armor']],
    [3, 'Defence', 'shield', ['Anti-dragon Shield']],
    [3, 'Defence+Necromancy', 'play', ['Master Deathdealer Robe']],
    [3, 'Defence+Necromancy', 'shield', ['Bone Shield']],
    [4, 'Defence+Necromancy', 'play', ['Robes of the First Necromancer']],
    [1, 'Magic', 'swing', ['Staff of Air', 'Staff of Water', 'Staff of Earth', 'Staff of Fire']],
    [1, 'Magic', 'play', ['Air Strike', 'Water Strike', 'Earth Strike', 'Fire Strike']],
    [2, 'Magic', 'swing', ['Air Battlestaff', 'Kinshra Battlestaff']],
    [2, 'Magic', 'play', ['Air Bolt', 'Water Bolt', 'Earth Bolt', 'Fire Bolt', 'Smoke Flurry', 'Mist Flurry', 'Dust Flurry', 'Steam Flurry', 'Mud Flurry', 'Lava Flurry', 'Mirror Shield']],
    [3, 'Magic', 'swing', ["Iban's Staff", 'Staff of Light']],
    [3, 'Magic', 'play', ['Air Blast', 'Water Blast', 'Earth Blast', 'Fire Blast']],
    [4, 'Magic', 'swing', ['Staff of the Dead']],
    [4, 'Magic', 'play', ['Air Wave', 'Water Wave', 'Earth Wave', 'Fire Wave', 'Claws of Guthix']],
    [2, 'Magic+Smithing', 'play', ['Superheat']],
    [1, 'Necromancy', 'play', ['Touch of Death']],
    [2, 'Necromancy', 'play', ['Ectoplasm', 'Finger of Death', "Rasial's Greed", 'Skull Lantern', 'Necromancy Ritual']],
    [3, 'Necromancy', 'play', ['Spectral Scythe']],
    [4, 'Necromancy', 'play', ['Death Skulls']],
    [2, 'Necromancy+Attack', 'swing', ['Skeleton Warrior', 'Phantom Guardian']],
    [2, 'Necromancy+Magic', 'swing', ['Vengeful Ghost']],
    [2, 'Necromancy+Ranged', 'swing', ['Putrid Zombie']],
    [1, 'Prayer', 'play', ['Burst of Strength', 'Sharp Eye', 'Mystic Will', 'Decay']],
    [2, 'Prayer', 'play', ['Protect from Magic', 'Protect from Missiles', 'Protect from Melee', 'Protect from Necromancy']],
    [3, 'Prayer', 'play', ['Smite', 'Redemption']],
    [4, 'Prayer', 'play', ['Piety', 'Rigour', 'Augury', 'Accelerated Decay']],
    [1, 'Ranged', 'swing', ['Shortbow', 'Bronze Darts', 'Bronze Knives', 'Bronze Throwing Axe']],
    [1, 'Ranged', 'play', ['Bronze Arrows']],
    [2, 'Ranged', 'swing', ['Willow Shortbow', 'Magic Shortbow', 'Seercull', 'Kinshra Shortbow', 'Shieldbow', 'Mithril Darts', 'Mithril Knives', 'Mithril Throwing Axe']],
    [2, 'Ranged', 'play', ['Mithril Arrows', 'Rapid', 'Longrange', 'Ricochet']],
    [3, 'Ranged', 'swing', ['Yew Shortbow', 'Rune Darts', 'Rune Knives', 'Rune Throwing Axe']],
    [3, 'Ranged', 'play', ['Rune Arrows']],
    [4, 'Ranged', 'swing', ['Dark Bow']],
    [1, 'Runecrafting', 'play', ['Air Rune', 'Water Rune', 'Earth Rune', 'Fire Rune', 'Spirit Rune']],
    [2, 'Runecrafting', 'play', ['Chaos Rune', 'Dust Rune', 'Smoke Rune', 'Steam Rune', 'Mud Rune', 'Mist Rune', 'Lava Rune', 'Bone Rune', 'Rune Pouch']],
    [3, 'Runecrafting', 'play', ['Death Rune', 'Flesh Rune']],
    [4, 'Runecrafting', 'play', ['Blood Rune', 'Miasma Rune']],
    [1, 'Smithing', 'play', ['Bronze Bar']],
    [2, 'Smithing', 'play', ['Mithril Bar', "Smith's Hammer"]],
    [3, 'Smithing', 'play', ['Rune Bar']],
    [4, 'Smithing', 'play', ['Enchanted Bar', 'Mithril Grapple']],
    [1, 'Woodcutting', 'play', ['Normal Logs']],
    [2, 'Woodcutting', 'play', ['Willow Logs', 'Tinderbox']],
    [3, 'Woodcutting', 'play', ['Yew Logs']],
    [4, 'Woodcutting', 'play', ['Enchanted Logs']],
    // the skill level exclusives (2026-11-29): level 50 cards at tier 2, level 80 at tier 3
    [2, 'Attack', 'swing', ['Mithril Battleaxe']],
    [3, 'Attack', 'swing', ['Rune Battleaxe']],
    [2, 'Defence', 'shield', ['Mithril Towershield']],
    [3, 'Defence', 'shield', ['Rune Towershield']],
    [2, 'Ranged', 'play', ["Ava's Attractor"]],
    [3, 'Ranged', 'swing', ['Rune Crossbow']],
    [2, 'Magic', 'play', ['Weaken']],
    [3, 'Magic', 'play', ['Bind']],
    [2, 'Prayer', 'play', ['Steel Skin']],
    [3, 'Prayer', 'play', ['Protect Item']],
    [2, 'Cooking', 'play', ['Cake']],
    [3, 'Cooking', 'play', ['Wild Pie']],
    [2, 'Woodcutting', 'play', ['Mithril Hatchet']],
    [3, 'Woodcutting', 'play', ['Rune Hatchet']],
    [3, 'Defence+Smithing', 'play', ['Masterwork Armour']],
    [2, 'Runecrafting', 'play', ['Massive Pouch']],
    [3, 'Runecrafting', 'play', ['Wicked Hood']],
    [2, 'Necromancy', 'play', ['Life Transfer']],
    [3, 'Necromancy', 'play', ['Darkness']],
  ];
  const XP_TABLE = {};
  for (const [tier, sk, how, names] of ROWS) for (const n of names) XP_TABLE[n] = { tier, skills: sk.split('+'), how };
  const xpOf = (name) => { const e = XP_TABLE[name]; return e ? e.skills.map((skill) => ({ skill, xp: e.tier * STEP[skill] })) : []; };

  // ---------- the curve: each level costs about 4% more than the last, 30,000 XP to 99 (about 300 duels) ----------
  const MAX = 99, TOTAL = 30000, GROWTH = 1.0396;
  const XP_AT = [0, 0];
  {
    const a = TOTAL * (GROWTH - 1) / (Math.pow(GROWTH, MAX - 1) - 1);
    let sum = 0;
    for (let L = 1; L < MAX; L++) { sum += a * Math.pow(GROWTH, L - 1); XP_AT[L + 1] = Math.round(sum); }
  }
  function levelOf(xp) {
    xp = +xp || 0;
    let L = 1;
    while (L < MAX && xp >= XP_AT[L + 1]) L++;
    return L;
  }
  function progress(xp) {
    xp = +xp || 0;
    const level = levelOf(xp);
    if (level >= MAX) return { level, into: xp - XP_AT[MAX], need: 0, frac: 1 };
    const need = XP_AT[level + 1] - XP_AT[level], into = xp - XP_AT[level];
    return { level, into, need, frac: into / need };
  }

  // ---------- rewards (Ramon's track, the same for every skill) ----------
  const REWARDS = { 10: { gp: 50 }, 20: { gp: 100 }, 30: { gp: 150 }, 40: { packs: 1 }, 50: { card: true }, 60: { packs: 2 },
    70: { gp: 1000 }, 80: { card: true }, 90: { gp: 2000 }, 99: { icon: true } };
  const REWARD_LEVELS = Object.keys(REWARDS).map(Number);
  function rewardsBetween(a, b) {
    const la = levelOf(a), lb = levelOf(b);
    return REWARD_LEVELS.filter((L) => L > la && L <= lb);
  }
  // levels 50 and 80: each skill's exclusive cards (EXCLUSIVES_BRIEF.md; cards.py gives each card its skill too).
  // The Blast Furnace is a Location, so it gives no XP, but it's still Smithing's level 50 card.
  const CARD_REWARDS = {
    Attack: { 50: 'Mithril Battleaxe', 80: 'Rune Battleaxe' }, Defence: { 50: 'Mithril Towershield', 80: 'Rune Towershield' },
    Ranged: { 50: "Ava's Attractor", 80: 'Rune Crossbow' }, Prayer: { 50: 'Steel Skin', 80: 'Protect Item' },
    Magic: { 50: 'Weaken', 80: 'Bind' }, Necromancy: { 50: 'Life Transfer', 80: 'Darkness' },
    Runecrafting: { 50: 'Massive Pouch', 80: 'Wicked Hood' }, Smithing: { 50: 'Blast Furnace', 80: 'Masterwork Armour' },
    Woodcutting: { 50: 'Mithril Hatchet', 80: 'Rune Hatchet' }, Cooking: { 50: 'Cake', 80: 'Wild Pie' },
  };
  // the bank's keys: one per GP reward, one per pack, one per card (the icons aren't given yet: "coming soon")
  function rewardKeys(skill, L) {
    const r = REWARDS[L];
    if (!r) return [];
    if (r.gp || r.card) return [`${skill}:${L}`];
    if (r.packs) return Array.from({ length: r.packs }, (_, k) => `${skill}:${L}:${k + 1}`);
    return [];
  }
  const KEY = /^([A-Za-z]+):(\d+)(?::(\d))?$/;
  function parseKey(key) {
    const m = typeof key === 'string' ? KEY.exec(key) : null;
    if (!m || !SKILLS.includes(m[1]) || !REWARDS[+m[2]]) return null;
    const r = REWARDS[+m[2]];
    if (r.gp && m[3] === undefined) return { skill: m[1], level: +m[2], gp: r.gp };
    if (r.card && m[3] === undefined) return { skill: m[1], level: +m[2], card: CARD_REWARDS[m[1]][+m[2]] };
    if (r.packs && m[3] !== undefined && +m[3] >= 1 && +m[3] <= r.packs) return { skill: m[1], level: +m[2], pack: +m[3] };
    return null;
  }
  const gpOf = (key) => { const p = parseKey(key); return p && p.gp ? p.gp : 0; };
  const isPack = (key) => { const p = parseKey(key); return !!(p && p.pack); };
  const cardOf = (key) => { const p = parseKey(key); return p && p.card ? p.card : null; };
  function allowed(xp) {           // what reaching these levels gives in all
    let gp = 0, packs = 0;
    const cards = {};
    for (const s of SKILLS) {
      for (const L of rewardsBetween(0, xp && xp[s])) {
        const r = REWARDS[L];
        gp += r.gp || 0; packs += r.packs || 0;
        if (r.card) cards[CARD_REWARDS[s][L]] = 1;
      }
    }
    return { gp, packs, cards };
  }
  // the reward keys these XP totals have earned that `got` lacks: a reward added after a level was reached
  // (the exclusive cards, 2026-11-29: a player past level 50 before then had been told "coming soon")
  function owedKeys(xp, got) {
    const have = new Set(got || []), out = [];
    for (const s of SKILLS) for (const L of rewardsBetween(0, xp && xp[s])) for (const k of rewardKeys(s, L)) if (!have.has(k)) out.push(k);
    return out;
  }
  // A duel can't honestly give more than this in all (about 460 is a busy one; a long duel a few times that).
  const DUEL_MAX = 4000;

  // ---------- counting a duel ----------
  function tally(events, who) {
    const out = {};
    for (const e of events || []) if (e && e.type === 'xp' && e.who === who) out[e.skill] = (out[e.skill] || 0) + e.xp;
    return out;
  }
  const after = (res, fn) => (res && typeof res.then === 'function' ? res.then((v) => { fn(); return v; }) : (fn(), res));
  function watch(g) {
    if (!g || g.__xpWatched) return g;
    // the wrappers are the game's own, but not enumerable: no field the referee sorts, nothing a copy of the game takes
    const own = (k, v) => Object.defineProperty(g, k, { value: v, writable: true, configurable: true, enumerable: false });
    own('__xpWatched', true);
    const emit = g.emit.bind(g);
    const give = (who, name, at, only) => {
      for (const { skill, xp } of xpOf(name)) if (!only || only === skill) emit({ type: 'xp', who, skill, xp, card: name, at });
    };
    const kindOf = (name) => { const e = XP_TABLE[name]; return e ? e.how : null; };
    // a shield block: Defence XP for the defender, after the hit
    own('emit', (ev) => {
      emit(ev);
      // a reaction is played from the hand without apply_card: its XP comes from its event
      if (ev && ev.type === 'react' && ev.card && kindOf(ev.card) === 'play') give(ev.who, ev.card, 'play');
      if (ev && ev.type === 'hit' && ev.soaked > 0 && ev.src !== 'reversal') {
        const o = g.players[ev.target];
        const shield = ev.broke || (o && o.shield && o.shield.name) || null;
        emit({ type: 'xp', who: ev.target, skill: 'Defence', xp: ev.soaked * BLOCK, card: shield, at: 'block' });
      }
    });
    // a card played from the hand (weapons give theirs per attack instead)
    const apply = g.apply_card.bind(g);
    own('apply_card', (i, name, target) => {
      if (kindOf(name) !== 'swing') give(i, name, 'play');
      return apply(i, name, target);
    });
    // an attack with the weapon in hand: every swing, cast or throw wears it once; a bow's shot uses an arrow
    let byOpponent = false;
    const wear = g.wear.bind(g), wearOpp = g.wear_opponent.bind(g), shoot = g.shoot.bind(g);
    own('wear_opponent', (i, k) => { byOpponent = true; try { return wearOpp(i, k); } finally { byOpponent = false; } });
    own('wear', (i) => {
      const w = g.players[i].weapon_card();
      if (!byOpponent && w && w.kind !== 'bow' && kindOf(w.name) === 'swing') give(i, w.name, 'weapon');
      return wear(i);
    });
    own('shoot', (i, ...rest) => {
      const p = g.players[i];
      if (p.ammo && p.ammo.shots > 0) { const w = p.weapon_card(); if (w) give(i, w.name, 'weapon'); }
      return shoot(i, ...rest);
    });
    // the Shieldbow's bash is a melee swing that wears the bow: it counts as an attack with the bow
    const swing = g.do_swing.bind(g);
    own('do_swing', (i, style) => {
      const w = g.players[i].weapon_card();
      if (w && w.kind === 'bow' && style !== 'ranged') give(i, w.name, 'weapon');
      return swing(i, style);
    });
    return g;
  }

  const api = { SKILLS, STEP, BLOCK, XP_TABLE, xpOf, XP_AT, MAX, levelOf, progress, REWARDS, REWARD_LEVELS, rewardsBetween,
    rewardKeys, parseKey, gpOf, isPack, cardOf, CARD_REWARDS, allowed, owedKeys, DUEL_MAX, tally, watch, after };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RSTCGSkills = api;
})(typeof window !== 'undefined' ? window : globalThis);
