/* Packs, the starting collection and what a duel pays, in one place: the Arena and the server's bank both use this.
 *
 *   const P = RSTCGPacks.make(CARDS, set1, decks, skills)   // set1: { name: { rarity } } (arena_assets.js); decks: cards.json's;
 *                           skills: RSTCGSkills (skills.js; the page's window.RSTCGSkills when left out)
 *   P.POOL                  every card you can own (Set 1, no capes, nothing cut), by name
 *   P.BY_RARITY             { C, U, R, L }: the cards a pack can hold (never basic materials)
 *   P.roll(rnd)             one pack: [{ name, rar }]. rnd() -> [0, 1): Math.random on the page, crypto on the server
 *   P.starter()             { coll, decks }: the starter decks, and the collection they make
 *   P.gift(name)            the cards a starter deck added later gives a player who began before it (GIFTS)
 *   P.plausible(p)          could honest play have made this progress? -> { ok, why, gp, coll, packs }
 *                           (the numbers cleaned: only real cards, whole numbers, nothing below zero). Skill level
 *                           rewards (p.skills.xp, skills.js) count: their GP, their free packs, and the level 50 and
 *                           80 exclusive cards (one copy each, like a story reward; never in packs)
 *   PACK_COST, PAY, SLOTS, LEGEND_ODDS
 *   STORY_REWARDS          { 'ch1:A': card }: the card each Story Mode road gives, once (STORY_BRIEF.md). They're never
 *                          in packs; a collection may hold each once a profile's story.claimed says it was given
 *   OUTFITS                the player portraits' outfits (ICONS_BRIEF.md, 2026-11-30): { id: { name, price, one? } }.
 *                          price 0: everyone has it; one: a single painting (the face is covered), else one per face
 *                          (A, B) and tone (light, dark). Bought once each for LOOK_COST; the bank logs look:<id>.
 *                          A profile lists the ones it owns in `looks`; P.plausible counts what they cost
 *   THEMES                 the colour themes (THEMES_BRIEF.md, 2026-11-30): { id: { name, note, price } }. Classic is free;
 *                          the rest THEME_COST each, once; the bank logs theme:<id>; a profile lists them in `themes`
 *   ownedThemes(list)      a list of theme ids cleaned to the bought ones; cleanTheme(id) -> an id that exists
 *   lookKey(look)          the portrait to show for { face, tone, outfit } ('wizard_A_light', 'necromancer')
 *   TOURNEY_PRIZE          Tournament Mode (TOURNAMENT_BRIEF.md, 2026-12-02): the packs winning one gives, by difficulty
 *                          (the bot level). Each prize pack has a key, '<tournament id>:<level>:<n>' (n from 1; tourneyKeys),
 *                          listed in a profile's tourney.got when won and tourney.opened when opened; at the bank, pack
 *                          { tourney: key } opens it, once ever (tpack:<key>). tourneyPack(key) -> { id, level, n } or null
 *   GIFTS                  starter decks added after the game began (Necromancy, 2026-11-27; Ramon: players who began
 *                          before it get it too): each is given once, the deck and its cards (not basic materials).
 *                          The bank logs it as gift:<deck>; a profile lists the ones it has had in `gifts`
 *
 * A pack is 3 Commons, 2 Uncommons and a Rare that is a Legendary about one time in eight, with no card twice.
 * Basic materials (the common ones) are unlimited, so they are never in packs or in a collection.
 */
(function (root) {
  'use strict';
  const SLOTS = ['C', 'C', 'C', 'U', 'U', 'R'];
  const LEGEND_ODDS = 1 / 8;
  const PACK_COST = 200;
  const PAY = { win: 100, loss: 50 };
  const SLACK_GP = 500;                 // draws pay 50 and aren't counted anywhere; and a little room besides
  const TOURNEY_PRIZE = { easy: 3, normal: 4, hard: 6 };   // Ramon, 2026-12-02: Goblin 3, Guard 4, Champion 6
  // a tournament's id is 't' and its seed; a 16-player one (for later) adds 'x16'
  function tourneyPack(key) {
    const m = typeof key === 'string' && /^(t\d{1,10}(?:x16)?):(easy|normal|hard):(\d{1,2})$/.exec(key);
    return m && +m[3] >= 1 && +m[3] <= TOURNEY_PRIZE[m[2]] ? { id: m[1], level: m[2], n: +m[3] } : null;
  }
  const tourneyKeys = (id, level) => Array.from({ length: TOURNEY_PRIZE[level] || 0 }, (_, k) => `${id}:${level}:${k + 1}`);
  // chapter 3 is keyed by the card, not the road: Lord Daquarius's rack gives one per win, either road (story.js rewardBy)
  const STORY_REWARDS = { 'ch1:A': 'Claws of Guthix', 'ch1:B': 'Shield of Arrav', 'ch2:A': 'White Knight Armor', 'ch2:B': 'Cabbage Armor',
    'ch3:bow': 'Kinshra Shortbow', 'ch3:sword': 'Kinshra Sword', 'ch3:staff': 'Kinshra Battlestaff' };
  const GIFTS = ['Necromancy'];
  // Player portraits: the outfits, in the Store's order. Earned ones (the 99 skillcapes, Act 1's Kinshra helm) will
  // have price null: never sold.
  const LOOK_COST = 100;
  const OUTFITS = {
    hooded: { name: 'Hooded', price: 0 },
    bronze: { name: 'Bronze Armour', price: LOOK_COST },
    leather: { name: 'Leather Armour', price: LOOK_COST },
    wizard: { name: 'Wizard Robes', price: LOOK_COST },
    necromancer: { name: 'Necromancer', price: LOOK_COST, one: true },
  };
  const FACES = ['A', 'B'], TONES = ['light', 'dark'];
  // Colour themes (THEMES_BRIEF.md, 2026-11-30): the Store's third tab. Bought once each for THEME_COST, logged
  // theme:<id>; a profile lists the ones it owns in `themes`, and wears one (`theme`, a preference). Classic is free.
  // The colours themselves are in web/themes.py; a theme here must have a palette there.
  const THEME_COST = 100;
  const THEMES = {
    classic: { name: 'Classic', note: 'Gold on dark wood, as the Arena has always looked.', price: 0 },
    necromancy: { name: 'Necromancy', note: 'Violet and teal, after the skill.', price: THEME_COST },
    dungeon: { name: 'The Dungeon', note: 'Red, black and white, for RPG Dungeons.', price: THEME_COST },
    ranged: { name: 'Ranged', note: 'Olive and copper, after the skill cape.', price: THEME_COST },
    magic: { name: 'Magic', note: 'Slate and indigo, after the skill cape.', price: THEME_COST },
    firecape: { name: 'Fire Cape', note: 'Ember and gold, after the TzHaar cape.', price: THEME_COST },
    saradomin: { name: 'Saradomin', note: 'Silver, royal blue and gold, after the god of order.', price: THEME_COST },
    guthix: { name: 'Guthix', note: 'Forest, bark and amber, after the god of balance.', price: THEME_COST },
    zamorak: { name: 'Zamorak', note: 'Crimson and gold on black, after the god of chaos.', price: THEME_COST },
    zaros: { name: 'Zaros', note: 'Indigo, gold and verdigris, after the Empty Lord.', price: THEME_COST },
  };
  const has = (o, id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(o, id);
  const themeBuyable = (id) => has(THEMES, id) && THEMES[id].price > 0;
  // the themes a list says are owned, cleaned: bought ones only (never Classic), each once, in the Store's order
  function ownedThemes(list) { const s = new Set(Array.isArray(list) ? list : []); return Object.keys(THEMES).filter((id) => themeBuyable(id) && s.has(id)); }
  const cleanTheme = (id) => (has(THEMES, id) ? id : 'classic');
  // a look, cleaned: an outfit that exists, face A or B, tone light or dark (anything else: the defaults)
  function cleanLook(l) {
    l = l && typeof l === 'object' ? l : {};
    return { face: FACES.includes(l.face) ? l.face : 'A', tone: TONES.includes(l.tone) ? l.tone : 'light',
      outfit: Object.prototype.hasOwnProperty.call(OUTFITS, l.outfit) ? l.outfit : 'hooded' };
  }
  function lookKey(l) { l = cleanLook(l); return OUTFITS[l.outfit].one ? l.outfit : `${l.outfit}_${l.face}_${l.tone}`; }
  // the outfits a list says are owned, cleaned: bought ones only (never the free ones), each once, in the Store's order
  const buyable = (id) => Object.prototype.hasOwnProperty.call(OUTFITS, id) && OUTFITS[id].price > 0;
  function ownedLooks(list) { const s = new Set(Array.isArray(list) ? list : []); return Object.keys(OUTFITS).filter((id) => buyable(id) && s.has(id)); }

  function make(CARDS, set1, decks, skills) {
    const rarityOf = (n) => (set1[n] ? set1[n].rarity : 'C');
    const isBasic = (n) => !!CARDS[n] && CARDS[n].kind === 'material' && !CARDS[n].skill && (!set1[n] || set1[n].rarity === 'C');
    const POOL = Object.keys(CARDS).filter((n) => set1[n] && CARDS[n].kind !== 'cape' && !/\(cut/.test(n)).sort();
    const inPool = new Set(POOL);
    const BY_RARITY = { C: [], U: [], R: [], L: [] };
    for (const n of POOL) if (!isBasic(n)) BY_RARITY[rarityOf(n)].push(n);

    function roll(rnd) {
      const picked = new Set();
      const draw = (r) => { const pool = BY_RARITY[r].filter((n) => !picked.has(n)); const n = pool[Math.floor(rnd() * pool.length)]; picked.add(n); return n; };
      return SLOTS.map((r) => {
        const rar = r === 'R' && rnd() < LEGEND_ODDS && BY_RARITY.L.length ? 'L' : r;
        return { name: draw(rar), rar };
      });
    }

    const STARTERS = (decks || []).filter((d) => d.group === 'Starter decks');
    function starter() {
      const coll = {};
      for (const d of STARTERS) for (const [n, k] of Object.entries(d.cards)) if (!isBasic(n)) coll[n] = (coll[n] || 0) + k;
      return { coll, decks: STARTERS.map((d) => ({ name: d.name, cards: { ...d.cards }, cape: d.capes[0] })) };
    }
    const START = starter().coll;
    function gift(name) {
      const d = STARTERS.find((x) => x.name === name), coll = {};
      if (d) for (const [n, k] of Object.entries(d.cards)) if (!isBasic(n)) coll[n] = (coll[n] || 0) + k;
      return coll;
    }

    const whole = (x) => (typeof x === 'number' && isFinite(x) && x > 0 ? Math.floor(x) : 0);
    function plausible(p) {
      p = p && typeof p === 'object' ? p : {};
      const coll = {};
      const given = {}, story = [];                 // Story Mode rewards this profile says it was given
      const claimed = p.story && p.story.claimed && typeof p.story.claimed === 'object' ? p.story.claimed : {};
      for (const [key, card] of Object.entries(claimed)) if (STORY_REWARDS[key] === card) { given[card] = (given[card] || 0) + 1; story.push(key); }
      // skill levels (skills.js, SKILLS_BRIEF.md): their GP, free packs and cards, if the XP could have come from the duels
      const SK = skills || root.RSTCGSkills || (typeof require === 'function' ? (() => { try { return require('./skills.js'); } catch (e) { return null; } })() : null);
      const on = p.online && typeof p.online === 'object' ? p.online : {};
      const duels = whole(p.wins) + whole(p.losses) + whole(on.wins) + whole(on.losses);
      const why = [];
      let rewardGP = 0, rewardPacks = 0;
      // Tournament Mode: its duels pay no GP but give XP; a won tournament's prize packs count like a skill's free packs
      const tn = p.tourney && typeof p.tourney === 'object' ? p.tourney : {};
      const tDuels = whole(tn.duels), tKeys = [...new Set(Array.isArray(tn.got) ? tn.got : [])].map(tourneyPack).filter(Boolean);
      const tWon = new Set(tKeys.map((k) => k.id)).size;
      if (tWon * 3 > tDuels) why.push(`${tWon} tournaments won from ${tDuels} tournament duels`);
      else rewardPacks += tKeys.length;
      const xp = p.skills && typeof p.skills === 'object' && p.skills.xp && typeof p.skills.xp === 'object' ? p.skills.xp : {};
      if (SK) {
        const clean = {};
        let total = 0;
        for (const s of SK.SKILLS) { clean[s] = whole(xp[s]); total += clean[s]; }
        if (total > SK.DUEL_MAX * (duels + tDuels) + SK.DUEL_MAX) why.push(`${total} XP from ${duels + tDuels} duels`);
        else {
          const a = SK.allowed(clean);
          rewardGP = a.gp; rewardPacks += a.packs;
          for (const card of Object.keys(a.cards || {})) given[card] = (given[card] || 0) + 1;
        }
      }
      for (const [n, k] of Object.entries(p.coll && typeof p.coll === 'object' ? p.coll : {})) {
        if (inPool.has(n) && !isBasic(n) && whole(k)) coll[n] = whole(k);
        else if (given[n] && whole(k)) coll[n] = Math.min(whole(k), given[n]);
      }
      const gp = whole(p.gp), packs = whole(p.packs), looks = ownedLooks(p.looks), themes = ownedThemes(p.themes);
      const spent = looks.reduce((t, id) => t + OUTFITS[id].price, 0) + themes.reduce((t, id) => t + THEMES[id].price, 0);
      let extra = 0;
      for (const [n, k] of Object.entries(coll)) if (inPool.has(n)) extra += Math.max(0, k - (START[n] || 0));
      if (extra > SLOTS.length * packs) why.push(`${extra} cards beyond the starter decks from ${packs} packs`);
      if (gp + spent + PACK_COST * Math.max(0, packs - 1 - rewardPacks) > PAY.win * duels + SLACK_GP + rewardGP) why.push(`${gp} GP, ${packs} packs${looks.length ? ` and ${looks.length} outfits` : ''}${themes.length ? ` and ${themes.length} themes` : ''} from ${duels} duels`);
      return { ok: !why.length, why: why.join('; '), gp, coll, packs, looks, themes, story: story.filter((k) => coll[STORY_REWARDS[k]]) };
    }
    return { POOL, BY_RARITY, roll, starter, gift, plausible, rarityOf, isBasic, STORY_REWARDS, GIFTS, OUTFITS, LOOK_COST, cleanLook, lookKey, ownedLooks, buyable,
      THEMES, THEME_COST, ownedThemes, themeBuyable, cleanTheme };
  }

  const api = { make, SLOTS, LEGEND_ODDS, PACK_COST, PAY, STORY_REWARDS, TOURNEY_PRIZE, tourneyPack, tourneyKeys, GIFTS, OUTFITS, LOOK_COST, FACES, TONES, cleanLook, lookKey, ownedLooks, buyable,
    THEMES, THEME_COST, ownedThemes, themeBuyable, cleanTheme };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RSTCGPacks = api;
})(typeof window !== 'undefined' ? window : globalThis);
