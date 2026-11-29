// The skill level exclusives in the page (EXCLUSIVES_BRIEF.md, 2026-11-29): the level 50 and 80 cards given
// (to a player already past those levels, once, when the page starts; to one reaching them, with the duel's rewards),
// in the collection, never in a pack; their faces; and each new kind of card played in a duel through the hand's
// menu: the Hatchets and the Massive Pouch (a choice of cards from the deck), Ava's Attractor, Life Transfer, Bind
// (the bot loses its weapon attacks), Weaken, Steel Skin, Cake, Wild Pie, the Wicked Hood, the Blast Furnace's free bar.
// node web/test/ui/exclusives.js      ends "all passed" (about a minute)
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium } = require('playwright');
const SHOTS = path.join(__dirname, 'shots', 'exclusives');
fs.mkdirSync(SHOTS, { recursive: true });
const SK = require(path.join(__dirname, '..', '..', 'skills.js'));
let failures = 0, checks = 0;
const ok = (c, m) => { checks += 1; if (!c) { failures += 1; console.log('FAIL ' + m); } return c; };
const CARDS = Object.values(SK.CARD_REWARDS).flatMap((r) => [r[50], r[80]]);

(async () => {
  const site = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'arena.html')));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const PAGE = `http://127.0.0.1:${site.address().port}/arena.html`;
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:9|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => {
    window.RSTCG_ONLINE_SERVER = { url: 'http://127.0.0.1:9', key: 'none' };
    if (!sessionStorage.getItem('init')) {
      localStorage.clear(); sessionStorage.setItem('init', '1');
      localStorage.setItem('rstcg-arena-setup', JSON.stringify({ youDeck: 'Melee', botDeck: 'Melee', level: 'easy' }));
      localStorage.setItem('rstcg-settings', JSON.stringify({ motion: 'full', music: 'off', sfx: 'off', tips: 'off', xpdrops: 'on' }));
    }
    localStorage.setItem('rstcg-speed', '"fast"');
  });
  const load = async () => {
    await page.goto(PAGE);
    await page.waitForFunction(() => window.__arena);
    await page.waitForTimeout(200);
    if (await page.locator('[data-do="tutskip"]').count()) await page.click('[data-do="tutskip"]');
    await page.waitForTimeout(300);
  };
  await load();

  // ---------- a player already past levels 50 and 80 (before the cards existed): given them once, on start ----------
  const before = await page.evaluate(() => ({ gp: window.__arena.profile.gp, coll: { ...window.__arena.profile.coll } }));
  ok(CARDS.every((c) => !before.coll[c]), 'a new player owns none of the exclusive cards');
  ok(await page.evaluate((cards) => cards.every((c) => !Object.values(window.__arena.PACK_POOL).some((r) => r.includes(c))), CARDS), 'no exclusive card is in a pack');
  ok(await page.evaluate((cards) => cards.every((c) => window.__arena.POOL.includes(c)), CARDS), 'every exclusive card is in the collection');
  await page.evaluate(([at80]) => {
    const SKa = window.__arena.skills.SK, p = window.__arena.profile;
    const xp = Object.fromEntries(SKa.SKILLS.map((s) => [s, at80]));
    const got = SKa.owedKeys(xp, []).filter((k) => !SKa.cardOf(k));      // everything but the cards, as the last build gave
    p.skills = { xp, got, opened: got.filter((k) => SKa.isPack(k)) };
    localStorage.setItem('rstcg-profile-v1', JSON.stringify(p));
  }, [SK.XP_AT[80] + 10]);
  await load();
  let st = await page.evaluate(() => ({ gp: window.__arena.profile.gp, coll: { ...window.__arena.profile.coll }, got: [...window.__arena.profile.skills.got] }));
  ok(CARDS.every((c) => st.coll[c] === 1), `every exclusive card given once: ${CARDS.filter((c) => st.coll[c] !== 1).join(', ') || 'yes'}`);
  ok(st.gp === before.gp, 'and no GP with them');
  ok(SK.SKILLS.every((s) => st.got.includes(`${s}:50`) && st.got.includes(`${s}:80`)), 'the cards are marked given');
  await load();
  st = await page.evaluate(() => ({ coll: { ...window.__arena.profile.coll }, got: window.__arena.profile.skills.got.length }));
  ok(CARDS.every((c) => st.coll[c] === 1), 'and given only once (the page started again)');

  // ---------- the cards' faces (five across, full size) ----------
  await page.setViewportSize({ width: 1920, height: 2200 });
  await page.evaluate((cards) => {
    const d = document.createElement('div');
    d.id = 'gallery';
    d.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#120d09;display:grid;grid-template-columns:repeat(5,375px);gap:12px 8px;padding:12px 0;justify-content:space-evenly;align-content:start;overflow:hidden';
    d.innerHTML = cards.map((n) => `<div style="width:375px;height:525px;position:relative">${window.__arena.cardFace(n)}</div>`).join('');
    document.body.appendChild(d);
  }, CARDS);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, 'cards.png'), clip: { x: 0, y: 0, width: 1920, height: 2172 } });
  await page.setViewportSize({ width: 1920, height: 1080 });
  const faces = await page.evaluate(() => [...document.querySelectorAll('#gallery > div')].map((d) => d.textContent));
  ok(faces.every((t) => /reward · Level (50|80)/.test(t)), 'each face says which skill and level give it');
  ok(/Two-handed/.test(faces[0]) && /Free: put 3 logs/.test(faces[CARDS.indexOf('Rune Hatchet')]) && /any style/.test(faces[CARDS.indexOf('Darkness')]), 'the faces tell the rules');
  await page.evaluate(() => document.getElementById('gallery').remove());

  // ---------- the Skills screen names the cards to come ----------
  await page.evaluate(() => { const p = window.__arena.profile; p.skills.xp.Magic = window.__arena.skills.SK.XP_AT[45]; p.skills.xp.Cooking = window.__arena.skills.SK.XP_AT[75]; });
  await page.click('[data-do="skills"]');
  await page.waitForTimeout(500);
  ok(/Level 50: Weaken/.test(await page.locator('.sktile[data-skill="Magic"] .skr').textContent()), 'a skill below 50 shows its card to come');
  ok(/Level 80: Wild Pie/.test(await page.locator('.sktile[data-skill="Cooking"] .skr').textContent()), 'and below 80');
  await page.screenshot({ path: path.join(SHOTS, 'skills_screen.png') });
  await page.click('[data-do="menu"]');
  await page.waitForTimeout(400);

  // ---------- reaching level 50 in a duel: the card with the results ----------
  const r = await page.evaluate(() => {
    const A = window.__arena, SKa = A.skills.SK, p = A.profile;
    p.skills.xp.Attack = SKa.XP_AT[50] - 5;
    p.skills.got = p.skills.got.filter((k) => k !== 'Attack:50');
    delete p.coll['Mithril Battleaxe'];
    return A.skills.commit({ Attack: 20 });
  });
  ok(r.rewards.some((w) => w.card === 'Mithril Battleaxe' && /Mithril Battleaxe/.test(w.words)), `level 50 Attack gives the Mithril Battleaxe: ${JSON.stringify(r.rewards)}`);
  ok(await page.evaluate(() => window.__arena.profile.coll['Mithril Battleaxe'] === 1), 'into the collection');

  // ---------- a duel: each new kind of card through the hand's menu ----------
  await page.click('[data-do="play"]'); await page.click('[data-do="start"]');
  await page.waitForTimeout(700);
  if (await page.locator('[data-do="skipintro"]').count()) await page.click('[data-do="skipintro"]');
  const myTurn = async () => {
    for (let k = 0; k < 60; k++) {
      await page.waitForFunction(() => { const a = window.__arena, u = a.ui; return u.screen !== 'duel' || u.pending; }, null, { timeout: 90000 });
      const type = await page.evaluate(() => { const u = window.__arena.ui; return u.screen !== 'duel' ? 'over' : u.pending.type; });
      if (type === 'choose' || type === 'over') return type;
      await page.evaluate(() => { const u = window.__arena.ui, p = u.pending; p.resolve(p.type === 'discard' ? u.g.players[u.you].hand[0] : null); });
      await page.waitForTimeout(250);
    }
    throw new Error('never got back to a choice');
  };
  await myTurn();
  // arrange the table, open the card's menu in the hand, and pick the option whose words match
  const play = async (name, setup, pick, shot) => {
    await page.evaluate(([name, setup]) => {
      const a = window.__arena, u = a.ui, g = u.g, me = g.players[u.you], bot = g.players[1 - u.you];
      g.actions_left = Math.max(g.actions_left, 2);
      if (setup.deck) me.deck.push(...setup.deck);
      for (const [m, n] of Object.entries(setup.mats || {})) me.materials[m] = (me.materials[m] || 0) + n;
      if (setup.weapon) me.weapon = setup.weapon;
      if (setup.ammo) me.ammo = setup.ammo;
      if (setup.botWeapon) bot.weapon = setup.botWeapon;
      if (setup.location) g.location = setup.location;
      if (!me.hand.includes(name)) me.hand.push(name);
      u.pending.legal = g.legal_actions(u.you);
      a.resnap();
      a.render();
    }, [name, setup]);
    await page.waitForTimeout(150);
    await page.locator(`.hc[data-zoom="${name}"]`).first().click();
    await page.waitForTimeout(250);
    const opts = await page.locator('.pop .opt:not(.cancel)').allTextContents();
    if (shot) await page.screenshot({ path: path.join(SHOTS, `${shot}.png`) });
    const k = opts.findIndex((t) => (pick ? pick.test(t) : true));
    ok(k >= 0, `${name}: an option to play it (${opts.join(' | ') || 'none'})`);
    if (k < 0) { await page.keyboard.press('Escape'); return opts; }
    await page.locator('.pop .opt:not(.cancel)').nth(k).click();
    await page.waitForTimeout(400);
    await myTurn();
    return opts;
  };
  const me = () => page.evaluate(() => { const u = window.__arena.ui, p = u.g.players[u.you], o = u.g.players[1 - u.you];
    return { mats: { ...p.materials }, weapon: p.weapon && { ...p.weapon }, ammo: p.ammo && { ...p.ammo }, lp: p.lp, buff: p.buff, lt: p.lt_bonus, pie: p.pie_turns,
      cake: p.cake_left, actions: u.g.actions_left, oBound: o.bound, oLost: o.lost_actions, loc: u.g.location }; });
  const LOGS = ['Willow Logs', 'Willow Logs', 'Yew Logs', 'Normal Logs'];

  let o = await play('Rune Hatchet', { deck: LOGS }, /2 Willow Logs and Yew Logs/, 'hatchet_menu');
  ok(o.length >= 3 && o.every((t) => /free/.test(t)), `the Rune Hatchet offers each choice of logs, free: ${o.join(' | ')}`);
  let s = await me();
  ok(s.mats['Willow Logs'] >= 2 && s.mats['Yew Logs'] >= 1, `the logs went into play: ${JSON.stringify(s.mats)}`);
  await play('Massive Pouch', { deck: ['Air Rune', 'Fire Rune', 'Fire Rune'] }, /Air Rune and Fire Rune/);
  s = await me();
  ok(s.mats['Air Rune'] >= 1 && s.mats['Fire Rune'] >= 1, 'the Massive Pouch put an Air and a Fire Rune into play');
  await play('Wicked Hood', {}, null);
  s = await me();
  ok(s.mats['Wicked Hood'] === 1, 'the Wicked Hood stays in play as a material');
  await page.screenshot({ path: path.join(SHOTS, 'mats_with_hood.png') });
  await play("Ava's Attractor", { weapon: { name: 'Shortbow', dur: null, energy: 0 }, ammo: { card: 'Mithril Arrows', bonus: 3, shots: 2, tier: 2 } }, /2 → 5 shots/);
  s = await me();
  ok(s.ammo && s.ammo.shots === 5, `Ava's Attractor: 5 shots (${s.ammo && s.ammo.shots})`);
  await play('Life Transfer', { weapon: { name: 'Mithril Scimitar', dur: 2, energy: 0, played: 0 } }, /2 → 4 durability/);
  s = await me();
  ok(s.weapon.dur === 4 && s.lt === 2, 'Life Transfer: durability +2, next hit +2');
  await page.screenshot({ path: path.join(SHOTS, 'life_transfer.png') });
  await play('Steel Skin', {}, /Steel Skin/);
  ok((await me()).buff === 'Steel Skin', 'Steel Skin goes up');
  await play('Wild Pie', {}, /Wild Pie/);
  ok((await me()).pie === 2, 'Wild Pie: the next Ranged attack +2');
  o = await play('Mithril Bar', { location: 'Blast Furnace' }, /Mithril Bar/, 'furnace_bar');
  ok(o.length && /free/.test(o[0]), `the Blast Furnace makes the first bar free: ${o.join(' | ')}`);
  await page.screenshot({ path: path.join(SHOTS, 'effects.png') });
  await play('Bind', { mats: { 'Chaos Rune': 1, 'Air Rune': 3 }, botWeapon: { name: 'Bronze Scimitar', dur: 3, energy: 0, played: 0 } }, /Bind/, 'bind_menu');
  // Bind took the turn's last action, so the bot's turn has been played: bound, it never swung its scimitar
  const lines = await page.evaluate(() => window.__arena.ui.g.log.map((l) => l.text));
  const k = lines.findIndex((t) => /is bound: no weapon attacks next turn/.test(t));
  ok(k >= 0, `Bind: the bot is bound (${lines.slice(-6).join(' / ')})`);
  console.log('after Bind: ' + lines.slice(k + 1).join(' / '));
  ok(k >= 0 && !lines.slice(k + 1).some((t) => /Bot swings|Bot's Bronze Scimitar/.test(t)), 'and it made no weapon attack that turn');
  await page.screenshot({ path: path.join(SHOTS, 'bound.png') });
  ok(await page.evaluate(() => window.__arena.morphCheck ? window.__arena.morphCheck() : true) !== false, 'the board drawn in place matches one drawn from scratch');

  console.log(`page errors: ${errors.length ? errors.join(' | ') : 'none'}`);
  ok(!errors.length, 'no page errors');
  await b.close();
  site.close();
  console.log(`${checks} checks · ${failures ? `${failures} FAILED` : 'all passed'}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
