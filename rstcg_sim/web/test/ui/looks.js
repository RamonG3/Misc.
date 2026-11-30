// Player portraits and the Store (ICONS_BRIEF.md, 2026-11-30), against the stand-in for Supabase.
// node web/test/ui/looks.js     ends "all passed" (about a minute); screenshots in web/test/ui/shots/looks/
//
// Lou plays offline: the menu's Store has Packs and Icons tabs; she picks a face and a tone, tries on an outfit,
// buys two with her own GP, can't afford a third, wears the free hood again, and her portrait is on her nameplate in
// a bot duel (the bot wears a hood, never her own). Going online, her outfits go up with her progress. Max is
// banked: his outfit is bought at the server (offline, nothing is spent). Lou and Max duel online and each sees the
// other's portrait; Max's claim to an outfit he doesn't own shows as the hood.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const SHOTS = path.join(__dirname, 'shots', 'looks');
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 55900 + Math.floor(Math.random() * 400);
const SERVER = `http://127.0.0.1:${PORT}`;
const PAGE = `http://127.0.0.1:${PORT + 1}/arena.html`;
const site = require('http').createServer((req, res) => {
  if (!req.url.startsWith('/arena.html')) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'arena.html')));
});
let failures = 0, checks = 0;
const fail = (m) => { failures += 1; console.log('FAIL', m); };
const ok = (c, m) => { checks += 1; if (!c) fail(m); return c; };
const post = (p, b) => fetch(SERVER + p, { method: 'POST', body: JSON.stringify(b || {}) }).then((r) => r.json());
const db = () => fetch(SERVER + '/__test/db').then((r) => r.json());
const bankOf = async (uid) => (await db()).bank.find((b) => b.user_id === uid);

(async () => {
  const fake = spawn('node', [path.join(__dirname, '..', '..', '..', 'server', 'fake_supabase.mjs'), String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res, rej) => { fake.stdout.on('data', (d) => { if (/listening/.test(String(d))) res(); }); fake.on('exit', () => rej(new Error('the fake server stopped'))); });
  await new Promise((res) => site.listen(PORT + 1, '127.0.0.1', res));
  const browser = await chromium.launch();
  const errors = [];
  async function device(name, viewport = { width: 1920, height: 1080 }) {
    const ctx = await browser.newContext({ viewport });
    await ctx.addInitScript((srv) => { window.RSTCG_ONLINE_SERVER = { url: srv, key: 'sb_publishable_fake' }; localStorage.setItem('rstcg-speed', '"fast"'); localStorage.setItem('rstcg-settings', JSON.stringify({ motion: 'reduced', music: 'off', sfx: 'off', tips: 'off' })); }, SERVER);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
    await page.goto(PAGE);
    await page.waitForFunction(() => window.__arena && window.__arena.ui.screen);
    if (await page.locator('[data-do="tutskip"]').count()) await page.click('[data-do="tutskip"]');
    const D = { name, ctx, page, A: (f, x) => page.evaluate(f, x) };
    D.shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: path.join(SHOTS, `${n}.png`) }); };
    D.until = async (f, x, what, ms = 15000) => { try { await page.waitForFunction(f, x, { timeout: ms }); return true; } catch (e) { fail(`${name}: waited for ${what}`); return false; } };
    D.p = () => D.A(() => { const p = window.__arena.profile; return { gp: p.gp, look: p.look || null, looks: p.looks || [] }; });
    D.click = async (sel) => { await page.click(sel); await page.waitForTimeout(150); };
    D.settled = () => D.until(() => { const b = window.__arena.bank; return b.banked() && !b.state.busy && !(b.kept().claims || []).length; }, null, 'the bank to settle');
    D.online = async (n) => {
      await page.click('[data-do="online"]');
      await D.until(() => window.__arena.ui.on.state === 'name', null, 'the name box');
      await page.fill('#onname', n);
      await page.click('[data-do="onname"]');
      await D.until(() => window.__arena.ui.screen === 'pick' && window.__arena.ui.pickMode === 'online', null, 'the online deck picker');
      await D.A(() => window.__arena.act('menu'));
    };
    D.plates = () => D.A(() => [...document.querySelectorAll('#board .np-pic')].map((el) => { const img = el.querySelector('img.pt'); return img ? img.src.slice(0, 80) : el.querySelector('svg.pi') ? 'svg' : 'other'; }));
    return D;
  }
  const looks = await (async () => { const b = await browser.newPage(); await b.goto(PAGE); const k = await b.evaluate(() => Object.keys(window.ARENA_LOOKS || {})); await b.close(); return k; })();
  const keyOf = (D) => D.A(() => window.RSTCGPacks.lookKey(window.__arena.profile.look));
  const srcOf = (D, key) => D.A((k) => (window.ARENA_LOOKS[k] || '').slice(0, 80), key);

  try {
    ok(looks.length >= 4 && looks.includes('hooded_A_light'), `the build has the portraits: ${looks.join(', ')} (python web/arena_looks.py, then build)`);
    // ---------- Lou, offline: the Store's Icons tab ----------
    const lou = await device('Lou');
    await lou.A(() => { const p = window.__arena.profile; p.gp = 250; p.wins = 3; window.__arena.render(); });
    ok(/Store/.test(await lou.page.locator('[data-do="packs"]').textContent()), 'the menu says Store');
    await lou.click('[data-do="packs"]');
    ok(await lou.page.locator('[data-do="buypack"]').count() === 1 && await lou.page.locator('[data-do="storetab"]').count() === 3, 'the Store opens on Packs, with three tabs');
    await lou.shot('01_store_packs');
    await lou.click('[data-do="storetab"][data-v="icons"]');
    ok(await lou.page.locator('.lk').count() === 5, `five outfits (${await lou.page.locator('.lk').count()})`);
    ok(await lou.page.locator('.lkbig img.pt').count() === 1 && await keyOf(lou) === 'hooded_A_light', `a new player is hooded, face A, lighter (${await keyOf(lou)})`);
    await lou.click('[data-do="lookface"][data-v="B"]');
    await lou.click('[data-do="looktone"][data-v="dark"]');
    ok(await keyOf(lou) === 'hooded_B_dark', `face B, darker (${await keyOf(lou)})`);
    ok((await lou.page.locator('.lkbig img.pt').getAttribute('src')).slice(0, 80) === await srcOf(lou, 'hooded_B_dark'), 'the big portrait shows it');
    await lou.shot('02_icons');
    // try on the wizard robes, then buy them
    await lou.click('[data-do="lookpick"][data-v="wizard"]');
    ok((await lou.p()).look.outfit === 'hooded' && await lou.page.locator('[data-do="buylook"]').count() === 1, 'an outfit not owned is only tried on, with a Buy button');
    ok((await lou.page.locator('.lkbig img.pt').getAttribute('src')).slice(0, 80) === await srcOf(lou, 'wizard_B_dark'), 'trying on: the big portrait wears it, in her face and tone');
    await lou.shot('03_trying_on');
    await lou.click('[data-do="buylook"]');
    let p = await lou.p();
    ok(p.gp === 150 && JSON.stringify(p.looks) === '["wizard"]' && p.look.outfit === 'wizard', `bought for 100 GP and worn: ${JSON.stringify(p)}`);
    ok((await lou.page.locator('.lk[data-v="wizard"] .lktag').textContent()).trim() === 'WEARING', 'the tile says WEARING');
    await lou.click('[data-do="lookpick"][data-v="leather"]');
    await lou.click('[data-do="buylook"]');
    await lou.click('[data-do="lookpick"][data-v="bronze"]');
    p = await lou.p();
    ok(p.gp === 50 && JSON.stringify(p.looks) === '["leather","wizard"]', `a second outfit: ${JSON.stringify(p)}`);
    ok(await lou.page.locator('[data-do="buylook"]').count() === 0 && /Need 50 more/.test(await lou.page.locator('body').textContent()), 'not enough GP: no Buy, "Need 50 more"');
    await lou.shot('04_short');
    await lou.click('[data-do="lookpick"][data-v="hooded"]');
    ok((await lou.p()).look.outfit === 'hooded', 'the hood is free to wear again');
    await lou.click('[data-do="lookpick"][data-v="necromancer"]');
    ok(/hides the face/.test(await lou.page.locator('body').textContent()), 'a covered face says so');
    await lou.click('[data-do="lookpick"][data-v="wizard"]');
    ok((await lou.p()).look.outfit === 'wizard' && (await lou.p()).gp === 50, 'an owned outfit is worn again for nothing');
    // a bot duel: her portrait on her plate, a hood (never hers) on the bot's
    await lou.click('[data-do="menu"]');
    await lou.click('[data-do="play"]'); await lou.click('[data-do="start"]');
    await lou.page.waitForTimeout(800);
    if (await lou.page.locator('[data-do="skipintro"]').count()) await lou.click('[data-do="skipintro"]');
    await lou.until(() => window.__arena.ui.screen === 'duel' && document.querySelectorAll('#board .np-pic').length === 2, null, 'the duel');
    const plates = await lou.plates(), you = await lou.A(() => window.__arena.ui.you);
    const botKey = await lou.A(() => { const pics = [...document.querySelectorAll('#board .np-pic img.pt')].map((i) => i.src); return Object.entries(window.ARENA_LOOKS).filter(([, v]) => pics.includes(v)).map(([k]) => k); });
    ok(plates.length === 2 && plates.every((x) => x !== 'svg'), `both plates show a portrait (${JSON.stringify(plates)})`);
    ok(botKey.includes('wizard_B_dark') && botKey.some((k) => k.startsWith('hooded_') && k !== 'hooded_B_dark'), `hers, and a hood that isn't her face (${botKey}, you are seat ${you})`);
    await lou.shot('05_duel_plates');
    await lou.A(() => { window.__arena.act('duelmenu'); });
    await lou.A(() => window.__arena.act('concede'));
    await lou.page.waitForTimeout(600);
    await lou.A(() => window.__arena.act('menu'));
    // ---------- going online: her outfits go up with her ----------
    await lou.online('Lou');
    await lou.settled();
    const louId = await lou.A(() => window.__arena.cloud.account().uid);
    let st = await lou.A(() => window.__arena.bank.kept());
    ok(JSON.stringify(st.looks) === '["leather","wizard"]', `her bank holds her outfits: ${JSON.stringify(st.looks)}`);
    ok(JSON.stringify((await lou.p()).looks) === '["leather","wizard"]' && (await lou.p()).look.outfit === 'wizard', 'and she still wears the robes');
    ok(!('looks' in (await lou.A(() => window.__arena.cloud.progress()))), 'a banked cloud save leaves the outfits to the bank');

    // ---------- Max: banked, buys at the server ----------
    const max = await device('Max', { width: 892, height: 412 });
    await max.online('Maxim');
    await max.settled();
    const maxId = await max.A(() => window.__arena.cloud.account().uid);
    await post('/__test/bank', { uid: maxId, gp: 300 });
    await max.A(() => window.__arena.bank.sync(true));
    await max.settled();
    ok((await max.p()).gp === 300, `Max has 300 GP from the server (${(await max.p()).gp})`);
    await max.click('[data-do="packs"]');
    await max.click('[data-do="storetab"][data-v="icons"]');
    await max.click('[data-do="lookpick"][data-v="necromancer"]');
    await max.shot('06_phone_trying_on');
    await max.click('[data-do="buylook"]');
    await max.until(() => (window.__arena.profile.looks || []).includes('necromancer') && !window.__arena.ui.lookBusy, null, 'the outfit bought at the server');
    ok((await bankOf(maxId)).gp === 200 && (await max.p()).gp === 200 && (await max.p()).look.outfit === 'necromancer', `bought at the server: ${(await bankOf(maxId)).gp} GP`);
    ok(JSON.stringify(await max.A(() => window.__arena.bank.kept().looks)) === '["necromancer"]', 'the bank lists it');
    await max.shot('07_phone_bought');
    // buying by hand in the browser doesn't stick: the bank's list wins
    await max.A(() => { window.__arena.profile.looks = ['bronze', 'necromancer']; });
    await max.A(() => window.__arena.bank.sync(true));
    await max.settled();
    ok(JSON.stringify((await max.p()).looks) === '["necromancer"]', `an outfit added by hand is taken back (${JSON.stringify((await max.p()).looks)})`);
    // offline: nothing is spent
    await max.click('[data-do="lookpick"][data-v="leather"]');
    await max.ctx.setOffline(true);
    await max.click('[data-do="buylook"]');
    await max.page.waitForTimeout(1500);
    ok((await max.p()).gp === 200 && !(await max.p()).looks.includes('leather'), 'offline, an outfit costs nothing and isn\'t given');
    await max.ctx.setOffline(false);
    await max.A(() => window.__arena.bank.sync(true));
    await max.settled();

    // ---------- Lou and Max duel online: each sees the other's portrait ----------
    // Max claims the wizard robes (not his): the server shows him hooded
    await lou.click('[data-do="online"]');
    await lou.until(() => window.__arena.ui.screen === 'pick', null, 'Lou: the online picker');
    await lou.click('[data-do="onchallenge"]');
    await lou.until(() => window.__arena.ui.on.state === 'waiting', null, 'Lou: the waiting room');
    const code = await lou.A(() => [...document.querySelectorAll('.oncode b')].map((b) => b.textContent).join(''));
    await max.page.goto(`${PAGE}#duel-${code}`);
    await max.page.reload();
    await max.page.waitForFunction(() => window.__arena && window.__arena.ui.screen);
    await max.A(() => { window.__arena.profile.look = { face: 'A', tone: 'light', outfit: 'wizard' }; });
    await max.until(() => window.__arena.ui.screen === 'pick' && window.__arena.ui.on.join, null, 'Max: the challenge found', 20000);
    await max.click('[data-do="onaccept"]');
    for (const D of [lou, max]) await D.until(() => window.__arena.ui.screen === 'duel' && window.__arena.ui.od && document.querySelectorAll('#board .np-pic img.pt').length === 2, null, `${D.name}: the online duel with two portraits`, 30000);
    const seen = async (D) => D.A(() => { const pics = [...document.querySelectorAll('#board .np-pic img.pt')].map((i) => i.src); return Object.entries(window.ARENA_LOOKS).filter(([, v]) => pics.includes(v)).map(([k]) => k).sort(); });
    const louSees = await seen(lou), maxSees = await seen(max);
    ok(JSON.stringify(louSees) === JSON.stringify(['hooded_A_light', 'wizard_B_dark']), `Lou sees herself and Max hooded: ${louSees}`);
    ok(JSON.stringify(maxSees) === JSON.stringify(['hooded_A_light', 'wizard_B_dark']), `Max sees the same two: ${maxSees}`);
    await lou.shot('08_online_lou');
    await max.shot('09_online_max');
    void louId;
  } catch (e) { fail(e.stack || String(e)); }
  ok(!errors.length, `no page errors: ${errors.slice(0, 5).join(' | ')}`);
  await browser.close();
  fake.kill();
  site.close();
  console.log(`${checks} checks; screenshots in ${SHOTS}`);
  console.log(failures ? `${failures} FAILED` : 'all passed');
  process.exit(failures ? 1 : 0);
})();
