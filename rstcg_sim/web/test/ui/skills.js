// Skills and level-ups (SKILLS_BRIEF.md, 2026-11-29): XP drops, level-ups and their jingles, the results' XP and
// rewards, free packs, the Skills screen, and a resumed duel that shows nothing twice.
// node web/test/ui/skills.js      ends "all passed" (about a minute and a half)
//
// A duel against the easy bot, with the table arranged by hand: a Bronze Bar played (+20 Smithing, rising off its
// chip in the Materials row, and level 10 with its jingle and the rest of the sound ducked), a weapon played (no XP:
// weapons give theirs per attack) and swung (+10 Attack off the weapon, level 40, then a free pack waiting), level 50
// in another skill playing the high jingle, two level-ups in a row waiting their turn. Then the duel is conceded: its
// XP joins the skills, the results show it with the rewards (50 GP for Smithing 10, paid though conceding pays
// nothing), and the free pack opens on the Packs screen, once. XP drops turned off in Settings show nothing. A duel
// left and resumed works its XP out again and shows no drop or level-up for what it had already shown.
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium } = require('playwright');
const SHOTS = path.join(__dirname, 'shots', 'skills');
fs.mkdirSync(SHOTS, { recursive: true });
const SK = require(path.join(__dirname, '..', '..', 'skills.js'));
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

  const open = async ({ drops = 'on', levelups = 'during', w = 1920, h = 1080 } = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:9|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
    await page.addInitScript(([drops, levelups]) => {
      window.RSTCG_ONLINE_SERVER = { url: 'http://127.0.0.1:9', key: 'none' };
      if (!sessionStorage.getItem('init')) {
        localStorage.clear(); sessionStorage.setItem('init', '1');
        localStorage.setItem('rstcg-arena-setup', JSON.stringify({ youDeck: 'Melee', botDeck: 'Air Mage', level: 'easy' }));
        localStorage.setItem('rstcg-settings', JSON.stringify({ motion: 'full', music: 'low', sfx: 'high', tips: 'off', xpdrops: drops, levelups }));
      }
      localStorage.setItem('rstcg-speed', '"fast"');
    }, [drops, levelups]);
    await page.goto(PAGE);
    await page.waitForFunction(() => window.__arena);
    await page.waitForTimeout(200);
    if (await page.locator('[data-do="tutskip"]').count()) await page.click('[data-do="tutskip"]');
    await page.waitForTimeout(300);
    return page;
  };
  const myTurn = async (page) => {
    for (let k = 0; k < 40; k++) {
      await page.waitForFunction(() => { const a = window.__arena, u = a.ui; return u.screen !== 'duel' || (u.pending && a.online.idle()); }, null, { timeout: 90000 });
      const type = await page.evaluate(() => { const u = window.__arena.ui; return u.screen !== 'duel' ? 'over' : u.pending.type; });
      if (type === 'choose' || type === 'over') return type;
      await page.evaluate(() => { const u = window.__arena.ui, p = u.pending; p.resolve(p.type === 'discard' ? u.g.players[u.you].hand[0] : null); });
      await page.waitForTimeout(250);
    }
    throw new Error('never got back to a choice');
  };
  const startDuel = async (page) => {
    await page.click('[data-do="play"]'); await page.click('[data-do="start"]');
    await page.waitForTimeout(700);
    if (await page.locator('[data-do="skipintro"]').count()) await page.click('[data-do="skipintro"]');
    await myTurn(page);
  };
  // put XP on the profile before a duel (as if earned before)
  const setXP = (page, xp) => page.evaluate((xp) => { const p = window.__arena.profile; p.skills = { xp: { ...xp }, got: [], opened: [] }; }, xp);
  // arrange the table, do one thing, and catch the XP drops as they appear
  const act = async (page, setup, action) => {
    await page.evaluate(() => {
      window.__drops = [];
      if (!window.__obs) {
        window.__obs = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('xpd')) {
          const r = n.getBoundingClientRect(); window.__drops.push({ skill: n.dataset.skill, text: n.textContent, x: r.left + r.width / 2, y: r.bottom, still: n.classList.contains('still') }); } });
        window.__obs.observe(document.getElementById('fx'), { childList: true });
      }
    });
    await page.evaluate(([setup, action]) => {
      const a = window.__arena, u = a.ui, g = u.g, me = g.players[u.you];
      for (const c of setup.hand || []) me.hand.push(c);
      for (const [m, n] of Object.entries(setup.mats || {})) me.materials[m] = (me.materials[m] || 0) + n;
      a.resnap();
      u.pending.resolve(action);
    }, [setup, action]);
    await page.waitForTimeout(250);
    await myTurn(page);
    await page.waitForTimeout(350);
    return page.evaluate(() => window.__drops.slice());
  };
  const clips = (page) => page.evaluate(() => window.RSAudio.clipLog.map((c) => c.name));
  const rect = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);

  // ---------- the menu and the Skills screen ----------
  let page = await open();
  await page.mouse.click(1500, 600);
  await page.waitForFunction(() => window.RSAudio.ready);
  ok(await page.locator('[data-do="skills"]').count() === 1, 'the main menu has a Skills button');
  ok((await page.locator('[data-do="skills"] .side').textContent()).trim() === '10', 'a new player has a total level of 10');
  const jingles = await page.evaluate(() => window.ARENA_SKILLS && Object.keys(window.ARENA_SKILLS.jingles).length);
  const icons = await page.evaluate(() => window.ARENA_SKILLS && Object.keys(window.ARENA_SKILLS.icons).length);
  const folder = path.join(__dirname, '..', '..', '..', 'art', 'skills');
  if (fs.existsSync(folder)) ok(jingles === 10 && icons === 10, `the build has all ten skills' icons and jingles (${icons} icons, ${jingles} skills' jingles): python web/arena_skills.py, then build`);
  console.log(jingles ? `${jingles} skills' jingles and ${icons} icons packed` : 'no jingles packed in this build: the level-up plays the synthesized fanfare');

  // ---------- how loud a jingle is (Ramon, 2026-12-02: everything on Low, then a jingle "at full blast") ----------
  // Measured through the mixer, unheard. A jingle sits with the effects: no louder than an average spell, turned
  // down by the Sound effects setting exactly as a spell is, and silent with it Off. `st` is the loudest 400 ms.
  {
    const lv = await page.evaluate(async () => {
      const A = window.RSAudio, C = window.__arena.CARDS, J = (window.ARENA_SKILLS && window.ARENA_SKILLS.jingles) || {};
      const spells = A.clips.filter((n) => C[n] && C[n].kind === 'spell'), js = [];
      for (const s of Object.keys(J)) for (const w of ['lo', 'hi']) if (J[s][w]) js.push([s, w]);
      await A.warm(spells.concat(js.map(([s, w]) => `jingle:${s}:${w}`)));
      const o = { spells: {}, jingles: {} };
      for (const n of spells) o.spells[n] = await A.measure(() => A.clip(n, { v: window.__arena.clipV(n) }), 5);
      for (const [s, w] of js) o.jingles[`${s} ${w}`] = await A.measure(() => A.jingle(s, w === 'hi'), 10);
      const keep = window.ARENA_SKILLS && window.ARENA_SKILLS.jingles;          // the stand-in, as a page without them plays it
      if (keep) window.ARENA_SKILLS.jingles = {};
      o.fanfare = await A.measure(() => A.jingle('Attack', false), 4);
      if (keep) window.ARENA_SKILLS.jingles = keep;
      const one = js.length ? () => A.jingle(js[0][0], js[0][1] === 'hi') : () => A.jingle('Attack', false), sp = spells[0];
      for (const set of ['med', 'low']) {
        const sfx = { med: 0.8, low: 0.4 }[set];
        o['jingle ' + set] = await A.measure(one, 10, { sfx });
        if (sp) o['spell ' + set] = await A.measure(() => A.clip(sp), 5, { sfx });
      }
      o.off = await A.measure(one, 10, { sfx: 0 });
      o.logged = A.clipLog.length; o.ducked = A.ducked;
      return o;
    });
    const avg = (o, k) => { const v = Object.values(o).map((x) => x[k]); return v.reduce((a, b) => a + b, 0) / Math.max(v.length, 1); };
    const sm = avg(lv.spells, 'st'), names = Object.keys(lv.jingles), jm = avg(lv.jingles, 'st');
    if (names.length) {
      console.log(`jingles' loudest 400 ms: ${jm.toFixed(1)} dB on average (${Math.min(...names.map((n) => lv.jingles[n].st))} to ${Math.max(...names.map((n) => lv.jingles[n].st))}); the spells ${sm.toFixed(1)} dB`);
      if (Object.keys(lv.spells).length) {
        ok(jm <= sm && jm > sm - 5, `the jingles should sit with the effects, a little under an average spell (jingles ${jm.toFixed(1)} dB, spells ${sm.toFixed(1)} dB)`);
        ok(names.every((n) => lv.jingles[n].st < sm + 1.5), `a jingle is louder than an average spell: ${names.filter((n) => lv.jingles[n].st >= sm + 1.5).map((n) => `${n} ${lv.jingles[n].st}`).join(', ')}`);
      }
      ok(names.every((n) => lv.jingles[n].peak < -1), `a jingle peaks too high: ${names.filter((n) => lv.jingles[n].peak >= -1).map((n) => `${n} ${lv.jingles[n].peak}`).join(', ')}`);
    }
    if (Object.keys(lv.spells).length) ok(lv.fanfare.st <= sm + 1.5 && lv.fanfare.st > sm - 6, `the stand-in fanfare should sit with the effects too (${lv.fanfare.st} dB, spells ${sm.toFixed(1)} dB)`);
    const jd = lv['jingle med'].rms - lv['jingle low'].rms;
    ok(Math.abs(jd - 6) < 1.5, `Sound effects Low should take a jingle 6 dB under Medium, as it does every effect (${jd.toFixed(1)} dB${lv['spell med'] ? `; a spell ${(lv['spell med'].rms - lv['spell low'].rms).toFixed(1)} dB` : ''})`);
    ok(lv.off.st < -100, `Sound effects Off should silence a jingle (${lv.off.st} dB)`);
    ok(lv.logged === 0 && !lv.ducked, 'measuring a jingle counted as playing it');
    console.log(`at Sound effects Low: a jingle ${lv['jingle low'].st} dB, ${lv['spell low'] ? `a spell ${lv['spell low'].st} dB` : 'no spells packed'}`);
  }
  // the page hands the Sound effects setting to the jingles' bus: Low in Settings is Low for them
  ok(await page.evaluate(() => window.RSAudio.volumes().sfx) === 1, 'this test starts with Sound effects on High');
  await page.evaluate(() => window.__arena.act('set', 'sfx:low'));
  ok(await page.evaluate(() => window.RSAudio.volumes().sfx) === 0.4, 'Sound effects Low sets the effects (and jingles) to Low');
  await page.evaluate(() => window.__arena.act('set', 'sfx:high'));
  await setXP(page, { Attack: SK.XP_AT[23] + 40, Magic: 30000 });
  await page.click('[data-do="skills"]');
  await page.waitForTimeout(500);
  ok(await page.locator('.sktile').count() === 10, 'the Skills screen shows ten skills');
  ok((await page.locator('.sktile[data-skill="Attack"] .skl b').textContent()) === '23', 'Attack shows its level');
  ok(/Every reward/.test(await page.locator('.sktile[data-skill="Magic"] .skr').textContent()), 'a 99 shows every reward earned');
  ok(/Total level 130/.test(await page.locator('body').textContent()), 'the total level');
  await page.screenshot({ path: path.join(SHOTS, 'skills_screen.png') });
  await setXP(page, {});
  await page.click('[data-do="menu"]');
  await page.waitForTimeout(400);

  // ---------- a duel: drops, level-ups, jingles ----------
  await setXP(page, { Smithing: SK.XP_AT[10] - 5, Attack: SK.XP_AT[40] - 5, Defence: 100 });
  await startDuel(page);
  const gp0 = await page.evaluate(() => window.__arena.profile.gp);
  let drops = await act(page, { hand: ['Bronze Bar'] }, ['play', 'Bronze Bar']);
  ok(drops.length === 1 && drops[0].skill === 'Smithing' && /\+20/.test(drops[0].text), `a Bronze Bar gives +20 Smithing (${JSON.stringify(drops)})`);
  const chip = await rect(page, `#board [data-at="${await page.evaluate(() => window.__arena.ui.you)}:mt:Bronze Bar"]`);
  ok(chip && drops[0] && Math.abs(drops[0].x - (chip.x + chip.w / 2)) < 60 && drops[0].y < chip.y + 20 && drops[0].y > chip.y - 120, `the drop rises off the Bronze Bar's chip (${JSON.stringify(drops[0])} vs ${JSON.stringify(chip)})`);
  await page.waitForSelector('.lvup[data-skill="Smithing"]', { timeout: 5000 }).catch(() => {});
  ok(await page.locator('.lvup[data-skill="Smithing"][data-level="10"]').count() === 1, 'Smithing level 10: the notice shows');
  await page.screenshot({ path: path.join(SHOTS, 'levelup.png') });
  await page.waitForTimeout(300);
  if (jingles) {
    ok((await clips(page)).includes('jingle:Smithing:lo'), `level 10 plays Smithing's low jingle (${(await clips(page)).slice(-4)})`);
    ok(await page.evaluate(() => window.RSAudio.ducked), 'the game is ducked under the jingle');
  }
  ok(JSON.stringify(await page.evaluate(() => window.__arena.skills.live())) === JSON.stringify({ Smithing: 20 }), 'the duel counts +20 Smithing');

  // a weapon gives nothing when played, and XP each swing
  drops = await act(page, { hand: ['Bronze Scimitar'], mats: { 'Bronze Bar': 2 } }, ['play', 'Bronze Scimitar']);
  ok(drops.length === 0, `playing a weapon gives no XP (${JSON.stringify(drops)})`);
  const legal = await page.evaluate(() => window.__arena.ui.pending.legal.map((x) => x.join(':')));
  if (ok(legal.includes('swing:melee'), `the scimitar can swing (${legal})`)) {
    drops = await act(page, {}, ['swing', 'melee']);
    ok(drops.some((d) => d.skill === 'Attack' && /\+10/.test(d.text)), `a Bronze Scimitar's swing gives +10 Attack (${JSON.stringify(drops)})`);
    const wpn = await rect(page, `#board [data-at="${await page.evaluate(() => window.__arena.ui.you)}:weapon"]`);
    const d = drops.find((x) => x.skill === 'Attack');
    ok(d && wpn && Math.abs(d.x - (wpn.x + wpn.w / 2)) < 80, `the swing's drop rises off the weapon (${JSON.stringify(d)} vs ${JSON.stringify(wpn)})`);
    // two level-ups queue: Smithing's notice is still up (its jingle runs a few seconds), Attack 40 waits its turn
    const q = await page.evaluate(() => ({ busy: window.__arena.skills.queue.busy, waiting: window.__arena.skills.queue.queue.map((x) => `${x.skill}:${x.level}`), shown: [...document.querySelectorAll('.lvup')].map((e) => e.dataset.skill) }));
    ok(q.shown.length <= 1, `one level-up notice at a time (${JSON.stringify(q)})`);
    await page.waitForSelector('.lvup[data-skill="Attack"][data-level="40"]', { timeout: 15000 }).catch(() => {});
    ok(await page.locator('.lvup[data-skill="Attack"][data-level="40"]').count() === 1, 'Attack level 40 shows after Smithing\'s');
    if (jingles) { await page.waitForTimeout(300); ok((await clips(page)).includes('jingle:Attack:lo'), 'level 40 plays the low jingle'); }
  }

  // level 50: the high jingle
  await page.evaluate((x) => { window.__arena.ui.xpBase.Cooking = x; }, SK.XP_AT[50] - 10);
  drops = await act(page, { hand: ['Lobster'] }, ['play', 'Lobster']);
  ok(drops.some((d) => d.skill === 'Cooking' && /\+80/.test(d.text)), `a Lobster gives +80 Cooking (${JSON.stringify(drops)})`);
  await page.waitForSelector('.lvup[data-skill="Cooking"][data-level="50"]', { timeout: 20000 }).catch(() => {});
  ok(await page.locator('.lvup[data-skill="Cooking"][data-level="50"]').count() === 1, 'Cooking level 50 shows');
  if (jingles) { await page.waitForTimeout(400); ok((await clips(page)).includes('jingle:Cooking:hi'), 'level 50 plays the high jingle'); }
  await page.evaluate(() => { window.__arena.ui.xpBase.Cooking = 0; });      // (back as the profile has it)

  // ---------- conceding: the XP joins the skills, the rewards are given ----------
  const live = await page.evaluate(() => window.__arena.skills.live());
  const tally = await page.evaluate(() => window.__arena.skills.SK.tally(window.__arena.ui.g.events, window.__arena.ui.you));
  ok(JSON.stringify(live) === JSON.stringify(tally), `what was shown matches the duel's own count (${JSON.stringify(live)} / ${JSON.stringify(tally)})`);
  await page.evaluate(() => window.__arena.act('concede'));
  await page.waitForFunction(() => window.__arena.ui.screen === 'result');
  await page.waitForTimeout(2600);
  const prof = await page.evaluate(() => JSON.parse(JSON.stringify(window.__arena.profile.skills)));
  ok(prof.xp.Smithing === SK.XP_AT[10] - 5 + (tally.Smithing || 0), `the duel's Smithing XP joined the skill (${prof.xp.Smithing})`);
  ok(prof.got.includes('Smithing:10'), `Smithing 10's reward is given (${prof.got})`);
  const gp1 = await page.evaluate(() => window.__arena.profile.gp);
  ok(gp1 === gp0 + 50, `conceding pays nothing, but Smithing 10 pays 50 GP (${gp0} -> ${gp1})`);
  ok(await page.locator('.rxpanel .rxrow[data-skill="Smithing"]').count() === 1, 'the results show the Smithing XP');
  ok(/50 GP/.test(await page.locator('.rxpanel.gold').textContent().catch(() => '')), 'the results show the level reward');
  await page.screenshot({ path: path.join(SHOTS, 'result.png') });
  // the free pack from Attack 40 (if the swing happened)
  if (prof.got.includes('Attack:40:1')) {
    ok(JSON.stringify(await page.evaluate(() => window.__arena.skills.owed())) === '["Attack:40:1"]', 'Attack 40 leaves a free pack to open');
    await page.evaluate(() => window.__arena.act('packs'));
    await page.waitForTimeout(500);
    ok(await page.locator('[data-do="skillpack"]').count() === 1, 'the Packs screen offers the free pack');
    await page.screenshot({ path: path.join(SHOTS, 'packs.png') });
    const packs0 = await page.evaluate(() => window.__arena.profile.packs || 0);
    await page.click('[data-do="skillpack"]');
    await page.waitForFunction(() => window.__arena.ui.screen === 'open');
    ok(await page.evaluate(() => window.__arena.profile.gp) === gp1, 'a free pack costs no GP');
    ok(await page.evaluate(() => window.__arena.profile.packs) === packs0 + 1, 'it counts as a pack opened');
    ok((await page.evaluate(() => window.__arena.skills.owed())).length === 0, 'and is opened once');
  }
  // the duel's XP is committed once: going back to the menu and on adds nothing
  await page.evaluate(() => window.__arena.act('menu'));
  await page.waitForTimeout(300);
  ok((await page.evaluate(() => window.__arena.profile.skills.xp.Smithing)) === prof.xp.Smithing, 'the XP was counted once');
  ok((await page.locator('[data-do="skills"] .side').textContent()).trim() === String(await page.evaluate(() => window.__arena.skills.totalLevel())), 'the menu shows the new total level');
  await page.context().close();

  // ---------- XP drops off ----------
  page = await open({ drops: 'off' });
  await startDuel(page);
  drops = await act(page, { hand: ['Bronze Bar'] }, ['play', 'Bronze Bar']);
  ok(drops.length === 0, `with XP drops off, none show (${JSON.stringify(drops)})`);
  ok(JSON.stringify(await page.evaluate(() => window.__arena.skills.live())) === JSON.stringify({ Smithing: 20 }), '... but the XP still counts');
  await page.context().close();

  // ---------- level-ups after the duel (Settings > Level-ups, Ramon 2026-11-30) ----------
  // Nothing mid-duel; on the results screen one notice per skill, at its new level (Cooking 5 -> 7 is one "level 7").
  page = await open({ levelups: 'after' });
  await page.mouse.click(1500, 600);
  await page.waitForFunction(() => window.RSAudio.ready);
  await setXP(page, { Smithing: SK.XP_AT[10] - 5, Cooking: SK.XP_AT[5] });
  await startDuel(page);
  await page.evaluate(() => { window.__lv = []; window.__lvr = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('lvup')) { window.__lv.push(`${n.dataset.skill}:${n.dataset.level}`); const r = n.querySelector('.lvr'); window.__lvr.push(r ? r.textContent : ''); } }).observe(document.getElementById('fx'), { childList: true }); });
  drops = await act(page, { hand: ['Bronze Bar'] }, ['play', 'Bronze Bar']);
  drops = drops.concat(await act(page, { hand: ['Lobster'] }, ['play', 'Lobster']));
  await page.waitForTimeout(1500);
  const cookTo = SK.levelOf(SK.XP_AT[5] + ((await page.evaluate(() => window.__arena.skills.live())).Cooking || 0));
  ok(cookTo >= 7, `the Lobster takes Cooking from 5 to ${cookTo}: several levels at once`);
  ok(drops.length >= 2 && (await page.evaluate(() => window.__lv)).length === 0, `"after": levels reached mid-duel show no notice (${JSON.stringify(await page.evaluate(() => window.__lv))}); the drops still rise (${drops.length})`);
  await page.evaluate(() => window.__arena.act('concede'));
  await page.waitForFunction(() => window.__arena.ui.screen === 'result');
  await page.waitForFunction((n) => window.__lv.length >= n, 2, { timeout: 25000 }).catch(() => {});
  const lv = await page.evaluate(() => window.__lv.slice());
  ok(JSON.stringify(lv.slice().sort()) === JSON.stringify([`Cooking:${cookTo}`, 'Smithing:10']), `on the results screen, one notice per skill at its new level (${JSON.stringify(lv)})`);
  await page.waitForTimeout(800);
  if (jingles) ok((await clips(page)).filter((c) => c.startsWith('jingle:Cooking')).length === 1, `one Cooking jingle, not ${cookTo - 5} (${(await clips(page)).slice(-6)})`);
  await page.screenshot({ path: path.join(SHOTS, 'levelup_after.png') });
  const lvr = await page.evaluate(() => window.__lvr.slice());
  ok(lvr.includes('Reward: 50 GP'), `a reward on the results screen drops "after the duel" (${JSON.stringify(lvr)})`);
  // "off": no notice at all, the results' panel still shows the levels
  await page.evaluate(() => window.__arena.act('set', 'levelups:off'));
  await page.evaluate(() => { window.__lv = []; window.__arena.skills.after({ gains: [{ skill: 'Attack', xp: 400, from: 5, to: 10 }] }); });
  await page.waitForTimeout(2500);
  ok((await page.evaluate(() => window.__lv)).length === 0, '"off": no level-up notice after the duel either');
  ok(/Lv 5 → 10|Lv \d+ → \d+/.test(await page.locator('.rxpanel').first().textContent()), 'the results\' XP panel still shows the levels gained');
  await page.context().close();

  // ---------- a duel left and resumed: nothing shown twice ----------
  page = await open();
  await page.mouse.click(1500, 600);
  await setXP(page, { Smithing: SK.XP_AT[10] - 5 });
  await startDuel(page);
  await act(page, { hand: ['Bronze Bar'] }, ['play', 'Bronze Bar']);
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => window.__arena.skills.live());
  // (the table was arranged by hand, which a resume can't replay: play on by the rules for a turn first, then leave)
  await page.evaluate(() => { const u = window.__arena.ui; u.pending.resolve(['pass']); });
  await myTurn(page);
  await page.evaluate(() => {
    const a = window.__arena, u = a.ui, C = a.CARDS;
    const pick = u.pending.legal.find((x) => x[0] === 'play' && C[x[1]].kind === 'material') || ['pass'];
    u.pending.resolve(pick);
  });
  await myTurn(page);
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => !!localStorage.getItem('rstcg-arena-duel-v1'));
  ok(saved, 'the duel is saved');
  await page.reload();
  await page.waitForFunction(() => window.__arena);
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.__drops = [];
    window.__obs = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && (n.classList.contains('xpd') || n.classList.contains('lvup'))) window.__drops.push(n.className); });
    window.__obs.observe(document.getElementById('fx'), { childList: true });
  });
  if (await page.locator('[data-do="resume"]').count()) {
    await page.click('[data-do="resume"]');
    await myTurn(page);
    await page.waitForTimeout(800);
    const shown = await page.evaluate(() => window.__drops.slice());
    ok(!shown.length, `resuming shows no XP drop or level-up again (${JSON.stringify(shown)})`);
    const after = await page.evaluate(() => ({ live: window.__arena.skills.live(), tally: window.__arena.skills.SK.tally(window.__arena.ui.g.events, window.__arena.ui.you) }));
    ok(JSON.stringify(after.live) === JSON.stringify(after.tally), `the resumed duel's XP is its own count (${JSON.stringify(after)}; before leaving ${JSON.stringify(before)})`);
  } else ok(false, 'no Resume button after reloading');
  await page.context().close();

  // ---------- the Skills screen on a phone held sideways ----------
  page = await open({ w: 892, h: 412 });
  await page.click('[data-do="skills"]');
  await page.waitForTimeout(500);
  const off = await page.evaluate(() => { const st = document.getElementById('stage').getBoundingClientRect(); return [...document.querySelectorAll('.sktile, .skchip, [data-do="menu"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > st.right + 1 || r.bottom > st.bottom + 1 || r.left < st.left - 1 || r.top < st.top - 1; }).length; });
  ok(off === 0, `the Skills screen fits a phone (${off} things off screen)`);
  await page.screenshot({ path: path.join(SHOTS, 'skills_phone.png') });
  await page.context().close();

  await b.close();
  site.close();
  ok(!errors.length, `page errors:\n  ${errors.join('\n  ')}`);
  console.log(failures ? `${failures} of ${checks} checks failed` : `all passed (${checks} checks)`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
