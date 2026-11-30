// Colour themes, the Store's third tab (THEMES_BRIEF.md, 2026-11-30), against the stand-in for Supabase.
// node web/test/ui/themes.js     ends "all passed" (about a minute); screenshots in web/test/ui/shots/themes/
//
// Tia plays offline: the Store's Themes tab lists every theme with chips in its own colours; she tries Necromancy on
// (the whole page wears it, nothing is spent), leaves the Store (it comes off), buys it, and wears it on the menu, in
// Settings and in a bot duel, where the card faces and her seat's gold stay Classic. Short of GP she sees how much she
// needs. A reload keeps her theme. Going online, her themes go up with her progress. Val is banked: his theme is bought
// at the server (offline, nothing is spent), and one added by hand is taken back.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const SHOTS = path.join(__dirname, 'shots', 'themes');
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 56300 + Math.floor(Math.random() * 400);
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
    D.p = () => D.A(() => { const p = window.__arena.profile; return { gp: p.gp, theme: p.theme || null, themes: p.themes || [] }; });
    D.attr = () => D.A(() => document.documentElement.getAttribute('data-theme'));
    D.click = async (sel) => { await page.click(sel); await page.waitForTimeout(150); };
    D.color = (sel, prop = 'color') => D.A(([s, p]) => { const el = document.querySelector(s); return el ? getComputedStyle(el)[p] : null; }, [sel, prop]);
    D.settled = () => D.until(() => { const b = window.__arena.bank; return b.banked() && !b.state.busy && !(b.kept().claims || []).length; }, null, 'the bank to settle');
    D.online = async (n) => {
      await page.click('[data-do="online"]');
      await D.until(() => window.__arena.ui.on.state === 'name', null, 'the name box');
      await page.fill('#onname', n);
      await page.click('[data-do="onname"]');
      await D.until(() => window.__arena.ui.screen === 'pick' && window.__arena.ui.pickMode === 'online', null, 'the online deck picker');
      await D.A(() => window.__arena.act('menu'));
    };
    return D;
  }

  try {
    // ---------- Tia, offline: the Themes tab ----------
    const tia = await device('Tia');
    await tia.A(() => { const p = window.__arena.profile; p.gp = 150; p.wins = 3; window.__arena.render(); });
    ok(await tia.attr() === null, 'a new player wears Classic: no data-theme at all');
    ok(/THEMES/.test(await tia.page.locator('[data-do="packs"]').textContent()), 'the menu\'s Store button lists Themes');
    const menuGold = await tia.color('.mi', 'borderTopColor');
    await tia.click('[data-do="packs"]');
    ok(await tia.page.locator('[data-do="storetab"]').count() === 3, 'the Store has three tabs');
    await tia.click('[data-do="storetab"][data-v="themes"]');
    const n = await tia.A(() => Object.keys(window.__arena.THEMES).length);
    ok(n >= 10 && await tia.page.locator('.thr').count() === n, `a row for every theme (${await tia.page.locator('.thr').count()} of ${n})`);
    ok((await tia.page.locator('.thr[data-v="classic"] .lktag').textContent()).trim() === 'WEARING', 'Classic is worn');
    const chip = (id) => tia.color(`.thr[data-v="${id}"] .thsw i:nth-child(2)`, 'backgroundColor');
    ok(await chip('classic') === 'rgb(201, 165, 75)' && await chip('zaros') !== await chip('classic') && await chip('necromancy') !== await chip('zaros'), `each row's chips wear its own theme (${await chip('classic')}, ${await chip('necromancy')}, ${await chip('zaros')})`);
    await tia.shot('01_themes_tab');
    // try Necromancy on: the page wears it, nothing is spent
    await tia.click('[data-do="themepick"][data-v="necromancy"]');
    ok(await tia.attr() === 'necromancy' && (await tia.p()).theme === null && (await tia.p()).gp === 150, 'trying on: the page wears it, the profile doesn\'t, no GP spent');
    ok(await tia.page.locator('[data-do="buytheme"]').count() === 1, 'a Buy button');
    ok(await chip('classic') === 'rgb(201, 165, 75)', 'Classic\'s chips stay Classic inside a themed page');
    await tia.shot('02_trying_on');
    await tia.click('[data-do="storetab"][data-v="icons"]');
    ok(await tia.attr() === null, 'another tab takes it off');
    await tia.click('[data-do="storetab"][data-v="themes"]');
    await tia.click('[data-do="themepick"][data-v="necromancy"]');
    await tia.click('[data-do="menu"]');
    ok(await tia.attr() === null, 'leaving the Store takes it off');
    // buy it
    await tia.click('[data-do="packs"]');
    await tia.click('[data-do="storetab"][data-v="themes"]');
    await tia.click('[data-do="themepick"][data-v="necromancy"]');
    await tia.click('[data-do="buytheme"]');
    let p = await tia.p();
    ok(p.gp === 50 && JSON.stringify(p.themes) === '["necromancy"]' && p.theme === 'necromancy' && await tia.attr() === 'necromancy', `bought for 100 GP and worn: ${JSON.stringify(p)}`);
    ok((await tia.page.locator('.thr[data-v="necromancy"] .lktag').textContent()).trim() === 'WEARING', 'its row says WEARING');
    await tia.click('[data-do="themepick"][data-v="zaros"]');
    ok(await tia.page.locator('[data-do="buytheme"]').count() === 0 && /Need 50 more/.test(await tia.page.locator('body').textContent()), 'not enough GP: no Buy, "Need 50 more"');
    await tia.shot('03_short');
    await tia.click('[data-do="themepick"][data-v="classic"]');
    ok((await tia.p()).theme === 'classic' && await tia.attr() === null, 'Classic is free to wear again');
    await tia.click('[data-do="themepick"][data-v="necromancy"]');
    ok((await tia.p()).theme === 'necromancy' && (await tia.p()).gp === 50, 'an owned theme is worn again for nothing');
    // the menu and Settings wear it
    await tia.click('[data-do="menu"]');
    ok(await tia.attr() === 'necromancy' && await tia.color('.mi', 'borderTopColor') !== menuGold, `the menu wears it (${menuGold} -> ${await tia.color('.mi', 'borderTopColor')})`);
    await tia.shot('04_menu');
    await tia.click('[data-do="settings"]');
    ok(/Colour theme/.test(await tia.page.locator('.modal').textContent()) && /Necromancy/.test(await tia.page.locator('.modal').textContent()), 'Settings names the theme');
    await tia.shot('05_settings');
    await tia.click('.modal [data-do="packs"][data-v="themes"]');
    ok(await tia.A(() => window.__arena.ui.screen === 'packs' && window.__arena.ui.storeTab === 'themes' && !window.__arena.ui.modal), 'Settings\' Themes button opens the Store\'s Themes tab');
    // a bot duel: the chrome wears it; card faces and the seat's gold stay Classic
    await tia.click('[data-do="menu"]');
    await tia.click('[data-do="play"]'); await tia.click('[data-do="start"]');
    await tia.page.waitForTimeout(800);
    if (await tia.page.locator('[data-do="skipintro"]').count()) await tia.click('[data-do="skipintro"]');
    await tia.until(() => window.__arena.ui.screen === 'duel' && document.querySelector('#board .hc .cf-nm'), null, 'the duel');
    ok(await tia.color('#board .hc .cf-nm') === 'rgb(243, 210, 122)', `a card's name is Classic gold (${await tia.color('#board .hc .cf-nm')})`);
    ok(await tia.color('#board .hc .cf-hd', 'backgroundColor') === 'rgb(42, 36, 32)', `a card's header is Classic ink (${await tia.color('#board .hc .cf-hd', 'backgroundColor')})`);
    ok(await tia.color('#board .ab', 'borderTopColor') !== 'rgb(201, 165, 75)', `the action buttons wear the theme (${await tia.color('#board .ab', 'borderTopColor')})`);
    await tia.shot('06_duel');
    await tia.A(() => window.__arena.act('duelmenu'));
    await tia.A(() => window.__arena.act('concede'));
    await tia.page.waitForTimeout(600);
    await tia.A(() => window.__arena.act('menu'));
    // a reload keeps it
    await tia.page.reload();
    await tia.page.waitForFunction(() => window.__arena && window.__arena.ui.screen);
    ok(await tia.attr() === 'necromancy', 'a reload keeps the theme');
    // a theme not owned is never worn (a save edited by hand, or an old one)
    await tia.A(() => { window.__arena.profile.theme = 'zaros'; window.__arena.render(); });
    ok(await tia.attr() === null, 'a theme not owned is worn as Classic');
    await tia.A(() => { window.__arena.profile.theme = 'necromancy'; window.__arena.render(); });
    // ---------- going online: her themes go up with her ----------
    await tia.online('Tiana');
    await tia.settled();
    const st = await tia.A(() => window.__arena.bank.kept());
    ok(JSON.stringify(st.themes) === '["necromancy"]', `her bank holds her theme: ${JSON.stringify(st.themes)}`);
    ok(JSON.stringify((await tia.p()).themes) === '["necromancy"]' && await tia.attr() === 'necromancy', 'and she still wears it');
    const prog = await tia.A(() => window.__arena.cloud.progress());
    ok(!('themes' in prog) && prog.theme === 'necromancy', 'a banked cloud save leaves the themes owned to the bank, and keeps the one worn');

    // ---------- Val: banked, buys at the server (on a phone) ----------
    const val = await device('Val', { width: 892, height: 412 });
    await val.online('Valen');
    await val.settled();
    const valId = await val.A(() => window.__arena.cloud.account().uid);
    await post('/__test/bank', { uid: valId, gp: 300 });
    await val.A(() => window.__arena.bank.sync(true));
    await val.settled();
    await val.click('[data-do="packs"]');
    await val.click('[data-do="storetab"][data-v="themes"]');
    await val.click('[data-do="themepick"][data-v="guthix"]');
    await val.shot('07_phone_trying_on');
    await val.click('[data-do="buytheme"]');
    await val.until(() => (window.__arena.profile.themes || []).includes('guthix') && !window.__arena.ui.themeBusy, null, 'the theme bought at the server');
    ok((await bankOf(valId)).gp === 200 && (await val.p()).gp === 200 && (await val.p()).theme === 'guthix' && await val.attr() === 'guthix', `bought at the server: ${(await bankOf(valId)).gp} GP`);
    ok(JSON.stringify(await val.A(() => window.__arena.bank.kept().themes)) === '["guthix"]', 'the bank lists it');
    await val.shot('08_phone_bought');
    await val.A(() => { window.__arena.profile.themes = ['guthix', 'zaros']; });
    await val.A(() => window.__arena.bank.sync(true));
    await val.settled();
    ok(JSON.stringify((await val.p()).themes) === '["guthix"]', `a theme added by hand is taken back (${JSON.stringify((await val.p()).themes)})`);
    await val.click('[data-do="themepick"][data-v="zamorak"]');
    await val.ctx.setOffline(true);
    await val.click('[data-do="buytheme"]');
    await val.page.waitForTimeout(1500);
    ok((await val.p()).gp === 200 && !(await val.p()).themes.includes('zamorak') && (await val.p()).theme === 'guthix', 'offline, a theme costs nothing and isn\'t given');
    await val.ctx.setOffline(false);
    await val.click('[data-do="menu"]');
    ok(await val.attr() === 'guthix', 'the failed try-on comes off as he leaves');
    await val.shot('09_phone_menu');
  } catch (e) { fail(e.stack || String(e)); }
  ok(!errors.length, `no page errors: ${errors.slice(0, 5).join(' | ')}`);
  await browser.close();
  fake.kill();
  site.close();
  console.log(`${checks} checks; screenshots in ${SHOTS}`);
  console.log(failures ? `${failures} FAILED` : 'all passed');
  process.exit(failures ? 1 : 0);
})();
