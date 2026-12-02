// Tournament Mode (TOURNAMENT_BRIEF.md, 2026-12-02) in the page: entering, the bracket, tournament duels (no GP, by
// name, the entrant's portrait), leaving and resuming, going out (by losing, conceding, withdrawing, or leaving a duel
// for another), winning it all and the prize packs in the Store, the track and its second layer before the final,
// a reload, and the bracket on a phone.
// node web/test/ui/tourney.js      ends "all passed" (about two minutes)
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium } = require('playwright');
const SHOTS = path.join(__dirname, 'shots', 'tourney');
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, m) => { checks += 1; if (!c) { failures += 1; console.log('FAIL ' + m); } return c; };

(async () => {
  const site = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'arena.html')));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const PAGE = `http://127.0.0.1:${site.address().port}/arena.html`;
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const open = async (w = 1920, h = 1080) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:9|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
    await page.addInitScript(() => {
      window.RSTCG_ONLINE_SERVER = { url: 'http://127.0.0.1:9', key: 'none' };
      if (!sessionStorage.getItem('init')) {
        localStorage.clear(); sessionStorage.setItem('init', '1');
        localStorage.setItem('rstcg-settings', JSON.stringify({ motion: 'reduced', music: 'low', sfx: 'low', tips: 'off', xpdrops: 'off', levelups: 'off' }));
      }
      localStorage.setItem('rstcg-speed', '"fast"');
    });
    await page.goto(PAGE);
    await page.waitForFunction(() => window.__arena);
    await page.waitForTimeout(200);
    if (await page.locator('[data-do="tutskip"]').count()) await page.click('[data-do="tutskip"]');
    await page.waitForTimeout(300);
    return page;
  };
  const A = (page, what, v) => page.evaluate(([what, v]) => window.__arena.act(what, v), [what, v]);
  const screen = (page) => page.evaluate(() => window.__arena.ui.screen);
  const T = (page) => page.evaluate(() => window.__arena.tourney.get());
  const settled = (page) => page.waitForFunction(() => !window.__arena.tourney.busy(), null, { timeout: 30000 });
  const inDuel = (page) => page.waitForFunction(() => window.__arena.ui.screen === 'duel' && window.__arena.ui.pending, null, { timeout: 30000 });
  const end = async (page, won) => { await page.evaluate((won) => window.__arena.tourney.end(won), won); await page.waitForTimeout(400); };
  const bracket = async (page) => { await A(page, 'tourney'); await settled(page); await page.evaluate(() => window.__arena.render()); await page.waitForTimeout(250); };

  const page = await open();
  await page.mouse.click(1500, 600);                                   // sound on
  await page.waitForFunction(() => window.RSAudio.ready);
  // ---------- entering ----------
  ok(await page.locator('[data-do="tourney"]').count() === 1, 'the main menu has a Tournament button');
  await page.click('[data-do="tourney"]');
  await page.waitForTimeout(700);
  ok(await screen(page) === 'pick' && await page.locator('[data-do="tnenter"]').count() === 1, 'no tournament under way: the Tournament screen, to enter one');
  const prizes = await page.$$eval('[data-do="tnlevel"]', (bs) => bs.map((x) => `${x.dataset.v}:${x.querySelector('.tnprize b').textContent}`));
  ok(prizes.join(' ') === 'easy:3 normal:4 hard:6', `the three difficulties and their prizes (${prizes})`);
  ok(await page.locator('[data-do="start"]').count() === 0, 'no opponent to pick: the draw does that');
  await page.waitForTimeout(600);
  ok(await page.evaluate(() => window.RSAudio.playing) === 'Into the Arena', `the tournament track plays (${await page.evaluate(() => window.RSAudio.playing)})`);
  await page.click('[data-do="tnlevel"][data-v="normal"]');
  const gp0 = await page.evaluate(() => window.__arena.profile.gp);
  await page.click('[data-do="tnenter"]');
  await page.waitForTimeout(700);
  let t = await T(page);
  ok(await screen(page) === 'tourney' && t && t.level === 'normal' && t.entrants.length === 8 && t.prize === 4, 'entered: a Guard tournament of eight, for 4 packs');
  ok(t.entrants[0].deck === 'Melee' && t.entrants[0].cape === 'Attack Cape', 'your deck and cape are locked in');
  ok(await page.locator('.tnp:not(.tbd)').count() === 8 && await page.locator('.tnp .tnc').count() === 8, 'the bracket shows all eight, each with a cape');
  const names = await page.$$eval('.tnp .tnn', (xs) => xs.map((x) => x.textContent));
  ok(t.entrants.every((e) => names.includes(e.name)), 'and each by name');
  ok(await page.locator('.tnm.next .tnp.you').count() === 1, 'your match is marked next');
  ok(await page.evaluate(() => (window.RSAudio.layers || {}).intense) < 0.05, 'no second layer before the quarter-final');
  await page.screenshot({ path: path.join(SHOTS, 'bracket.png') });

  // ---------- a tournament duel ----------
  let y = t.slots.indexOf(0), opp = t.entrants[t.slots[y ^ 1]];
  await page.click('[data-do="tnplay"]');
  await inDuel(page);
  const c = await page.evaluate(() => window.__arena.ui.config);
  ok(c.tourney && c.tourney.round === 0 && c.tourney.name === opp.name && c.botDeck === opp.deck && c.botCape === opp.cape && c.level === 'normal', `the duel is against ${opp.name}'s deck and cape, at Guard level`);
  ok(JSON.stringify(c.youCards) === JSON.stringify(t.entrants[0].cards), 'with your locked-in list');
  ok((await page.locator('.np-nm').allTextContents()).some((n) => n.trim() === opp.name), 'the nameplate names the entrant');
  ok(!/\bbot\b/i.test(await page.locator('#board').innerText()), 'never "Bot"');
  await page.screenshot({ path: path.join(SHOTS, 'duel.png') });
  await end(page, true);
  ok(await screen(page) === 'result' && /Through to the semi-final/i.test(await page.locator('body').textContent()), 'a win: through to the semi-final');
  ok(await page.locator('#gpnow').count() === 0 && await page.evaluate(() => window.__arena.profile.gp) === gp0, 'no GP for a tournament duel');
  ok(await page.evaluate(() => window.__arena.tourney.data().duels) === 1, 'the duel is counted (for the XP check)');
  await page.screenshot({ path: path.join(SHOTS, 'result_through.png') });
  await page.click('[data-do="tourney"]');
  await settled(page); await page.evaluate(() => window.__arena.render());
  t = await T(page);
  ok(t.round === 1 && t.results[0].filter(Boolean).length === 4, 'the other quarter-finals have been played');
  const sf = window_yours(t);
  ok(sf && sf.opp === t.results[0][(y >> 1) ^ 1].winner, 'your semi-final opponent won the quarter-final beside yours');
  ok(await page.locator('.tnp.lost').count() === 4, 'the four who went out are struck through');

  // ---------- leaving a duel half-played, and coming back to it ----------
  await page.click('[data-do="tnplay"]');
  await inDuel(page);
  const seed = await page.evaluate(() => window.__arena.ui.config.seed);
  await A(page, 'menu');
  await page.waitForTimeout(500);
  ok(/Tournament · vs /.test(await page.locator('[data-do="resume"]').textContent()), 'the menu offers to resume the tournament duel');
  await A(page, 'tourney'); await page.waitForTimeout(400);
  ok(/Resume the semi-final/i.test(await page.locator('[data-do="tnplay"]').textContent()), 'the bracket says Resume');
  await A(page, 'tnplay');
  await inDuel(page);
  ok(await page.evaluate(() => window.__arena.ui.config.seed) === seed, 'the same duel, carried on');
  await end(page, true);
  await bracket(page);
  t = await T(page);
  ok(t.round === 2 && window_yours(t).r === 2, 'into the final');
  await page.waitForTimeout(2200);
  ok(await page.evaluate(() => (window.RSAudio.layers || {}).intense) > 0.5, `before the final, the track's second layer (${await page.evaluate(() => JSON.stringify(window.RSAudio.layers))})`);
  await page.screenshot({ path: path.join(SHOTS, 'before_final.png') });
  await A(page, 'tnplay');
  await inDuel(page);
  ok(await page.evaluate(() => window.RSAudio.playing) !== 'Into the Arena', 'the duel plays a battle song');
  await page.waitForTimeout(4500);
  ok(await page.evaluate(() => (window.RSAudio.layers || {}).intense) < 0.05, 'and the bracket\'s second layer doesn\'t follow you into it');
  await end(page, true);
  ok(/TOURNAMENT WON/.test(await page.locator('body').textContent()) && /4 packs wait/.test(await page.locator('body').textContent()), 'the final won: the prize');
  await page.screenshot({ path: path.join(SHOTS, 'result_won.png') });
  t = await T(page);
  ok(t.won && await page.evaluate(() => window.__arena.tourney.owed().length) === 4, 'four prize packs to open');
  ok(JSON.stringify(await page.evaluate(() => window.__arena.tourney.record())) === JSON.stringify({ easy: 0, normal: 1, hard: 0 }), 'the record: one Guard tournament won');
  ok(await page.evaluate(() => window.__arena.profile.gp) === gp0, 'still no GP');
  await bracket(page);
  ok(/You won the tournament/.test(await page.locator('.tnbar').textContent()) && await page.locator('.tnchamp.you').count() === 1, 'the bracket crowns you');
  // ---------- the prize packs ----------
  await A(page, 'packs'); await page.waitForTimeout(500);
  ok(/4 from winning a tournament/.test(await page.locator('body').textContent()), 'the Store has them');
  const coll0 = await page.evaluate(() => Object.values(window.__arena.profile.coll).reduce((a, b) => a + b, 0));
  await page.click('[data-do="tnpack"]');
  await page.waitForTimeout(800);
  ok(await screen(page) === 'open', 'a prize pack opens');
  ok(await page.evaluate(() => window.__arena.tourney.owed().length) === 3 && await page.evaluate(() => window.__arena.tourney.data().opened.length) === 1, 'once');
  ok(await page.evaluate(() => Object.values(window.__arena.profile.coll).reduce((a, b) => a + b, 0)) === coll0 + 6 && await page.evaluate(() => window.__arena.profile.gp) === gp0, 'six cards, for nothing');

  // ---------- going out ----------
  await A(page, 'tourney'); await page.waitForTimeout(300);
  await A(page, 'tnnew'); await page.waitForTimeout(300);
  ok(await screen(page) === 'pick', 'New tournament: back to the Tournament screen');
  await A(page, 'tnlevel', 'easy'); await A(page, 'tnenter'); await page.waitForTimeout(300);
  await A(page, 'tnplay'); await inDuel(page);
  await end(page, false);
  ok(/out of the tournament/i.test(await page.locator('body').textContent()), 'a loss: out');
  await page.screenshot({ path: path.join(SHOTS, 'result_out.png') });
  await bracket(page);
  t = await T(page);
  ok(t.out && [0, 1, 2].every((r) => (t.results[r] || []).filter(Boolean).length === 4 >> r), 'the rest of the tournament is played without you');
  const champ = t.results[2][0].winner;
  ok(new RegExp(`${t.entrants[champ].name} won the tournament`).test(await page.locator('.tnbar').textContent()), 'and the bracket says who won it');
  ok(await page.evaluate(() => window.__arena.tourney.owed().length) === 3, 'no prize for going out');
  await page.screenshot({ path: path.join(SHOTS, 'bracket_out.png') });
  // conceding is going out
  await A(page, 'tnnew'); await A(page, 'tnenter'); await page.waitForTimeout(300);
  await A(page, 'tnplay'); await inDuel(page);
  await A(page, 'concede'); await page.waitForTimeout(400);
  ok((await T(page)).out && await page.evaluate(() => window.__arena.profile.gp) === gp0, 'conceding puts you out, and pays nothing');
  // leaving a tournament duel for another duel is going out
  await settled(page);
  await A(page, 'tourney'); await A(page, 'tnnew'); await A(page, 'tnenter'); await page.waitForTimeout(300);
  await A(page, 'tnplay'); await inDuel(page);
  await A(page, 'menu'); await A(page, 'play'); await page.waitForTimeout(400);
  ok(/ends your tournament duel/.test(await page.locator('body').textContent()), 'starting another duel warns it ends the tournament duel');
  await A(page, 'start'); await inDuel(page);
  await A(page, 'menu');
  await bracket(page);
  t = await T(page);
  ok(t.out && t.left && /left your duel/.test(await page.locator('.tnbar').textContent()), 'and it does: out');
  // withdrawing
  await A(page, 'tnnew'); await A(page, 'tnenter'); await page.waitForTimeout(300);
  await A(page, 'tnwithdraw');
  ok(!(await T(page)).out && /Withdraw\? You'll be out/.test(await page.locator('.tnbar').textContent()), 'Withdraw asks first');
  await A(page, 'tnwithdraw'); await settled(page); await page.evaluate(() => window.__arena.render());
  ok((await T(page)).out && /You withdrew/.test(await page.locator('.tnbar').textContent()), 'then you are out');

  // ---------- a reload ----------
  await A(page, 'tnnew'); await A(page, 'tnlevel', 'hard'); await A(page, 'tnenter'); await page.waitForTimeout(300);
  const id = (await T(page)).id;
  await page.reload();
  await page.waitForFunction(() => window.__arena);
  await page.waitForTimeout(300);
  await A(page, 'tourney'); await page.waitForTimeout(400);
  ok(await screen(page) === 'tourney' && (await T(page)).id === id && (await T(page)).level === 'hard', 'a tournament under way survives a reload');
  await page.close();

  // ---------- a phone ----------
  const ph = await open(892, 412);
  await A(ph, 'tourney'); await A(ph, 'tnenter'); await ph.waitForTimeout(500);
  await A(ph, 'tnplay'); await inDuel(ph); await end(ph, true);
  await bracket(ph);
  const geo = await ph.evaluate(() => {
    const st = document.getElementById('stage').getBoundingClientRect(), bar = document.querySelector('.tnbar').getBoundingClientRect();
    const plates = [...document.querySelectorAll('.tnm, .tnchamp')].map((e) => e.getBoundingClientRect());
    const btns = [...document.querySelectorAll('#board button')].map((e) => e.getBoundingClientRect());
    return { st: [st.left, st.top, st.right, st.bottom], barTop: bar.top, lowest: Math.max(...plates.map((r) => r.bottom)),
      out: btns.filter((r) => r.left < st.left - 1 || r.right > st.right + 1 || r.top < st.top - 1 || r.bottom > st.bottom + 1).length };
  });
  ok(geo.lowest <= geo.barTop && geo.out === 0, `on a phone the bracket clears the bar and every button is on screen (${JSON.stringify(geo)})`);
  await ph.screenshot({ path: path.join(SHOTS, 'bracket_phone.png') });
  await ph.close();

  ok(!errors.length, `no page errors (${errors.slice(0, 3).join(' | ')})`);
  console.log(errors.length ? '' : 'no page errors');
  console.log(failures ? `${failures} of ${checks} checks failed` : `all passed (${checks} checks)`);
  await b.close(); site.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL the test stopped: ' + e.message); process.exit(1); });

// your next match, worked out from the saved tournament as tourney.js does (yourMatch)
function window_yours(t) {
  if (t.out || t.won) return null;
  let list = t.slots.slice();
  for (let k = 0; k < t.round; k++) list = list.filter((_, i) => i % 2 === 0).map((a, m) => (t.results[k][m] ? t.results[k][m].winner : null));
  const at = list.indexOf(0);
  return at < 0 ? null : { r: t.round, m: at >> 1, opp: list[at ^ 1] };
}
