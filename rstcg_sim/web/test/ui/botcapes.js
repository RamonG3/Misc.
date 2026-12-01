// The bots' capes in the real page (2026-11-30, BOT_CAPES_BRIEF.md): node web/test/ui/botcapes.js [path/to/arena.html]
//
//   - a Quick Duel rolls the bot's cape from its deck's capes for that level, and brings the version of its list
//     built for it (bot_decks.json); the Quest Point Cape is Champion's alone
//   - Guard and Champion play towards the cape they brought; Goblin and story opponents don't
//   - Goblin is the new one (Need, then Kill) in Quick Duels; story duels and older saves keep the old one
//   - a rematch rolls again for the same deck and level
//   - a duel with a cape version resumes on the same position
//   - a duel saved before this existed (no capeFocus, no botCards) resumes with the deck's own list, as plain greedy
//   - a full duel against a cape version finishes, with no page errors
// Ends "no page errors" and "all passed", or exits 1. Screenshot: web/test/ui/shots/botcapes_*.png.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');

const built = process.argv[2] || path.join(__dirname, '..', '..', 'dist', 'arena.html');
const out = path.join(__dirname, 'shots');
fs.mkdirSync(out, { recursive: true });
const html = '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">'
  + '<style>:root{color-scheme:light}body{margin:0;padding:0;font:14px sans-serif;background:#fff;color:#000}img{max-width:100%}</style></head><body>\n'
  + fs.readFileSync(built, 'utf8') + '\n</body></html>';
const SAVE = 'rstcg-arena-duel-v1';

const quiet = () => {
  if (!localStorage.getItem('rstcg-settings')) localStorage.setItem('rstcg-settings', JSON.stringify({ motion: 'reduced', music: 'off', sfx: 'off', tips: 'off' }));
  if (!localStorage.getItem('rstcg-speed')) localStorage.setItem('rstcg-speed', JSON.stringify('fast'));
};
const helpers = () => {
  // every bot the page makes, and what it was given
  window.__bots = [];
  const LV = window.RSTCGLevels;
  const make = LV.makeBot;
  LV.makeBot = function (level, seed, opts) { const b = make.call(this, level, seed, opts); window.__bots.push({ level, focus: b.focus || null, kind: b.constructor.name }); return b; };
  window.__auto = async function (maxMs, stopAfter) {
    const A = window.__arena;
    const t0 = performance.now();
    let bot = null, game = null, n = 0;
    while (performance.now() - t0 < maxMs) {
      const ui = A.ui;
      if (ui.screen === 'result') return { done: true, n };
      const p = ui.pending;
      if (p && ui.g && !ui.replaying) {
        if (stopAfter && n >= stopAfter) return { done: false, n };
        if (game !== ui.g) { bot = new window.RSTCGBot.HeuristicBot(4242); bot.setup(ui.g); game = ui.g; }
        const v = p.type === 'choose' ? bot.choose(ui.g, ui.you, p.legal.filter((a) => a[0] !== 'pass'))
          : p.type === 'react' ? bot.react(ui.g, ui.you, p.amount, p.style, p.src, p.opts) : bot.discard_choice(ui.g, ui.you);
        n++;
        p.resolve(v);
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    return { done: false, n, timedOut: true };
  };
  window.__position = () => { const g = window.__arena.ui.g; return g ? JSON.stringify([g.turn, g.active, g.winner, g.players.map((p) => [p.deck, p.hand, p.discard, p.materials, p.weapon, p.cape, p.cape_prog])]) : null; };
  // what the bot's side should be, from the page's own data
  window.__want = (deck, level) => window.RSTCGLevels.capeChoices(deck, level);
};

let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${text}`); if (!ok) failed++; };
const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());

(async () => {
  const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); }).listen(0, '127.0.0.1');
  await new Promise((ready) => server.once('listening', ready));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await context.addInitScript(quiet);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const boot = async () => {
    await page.waitForFunction(() => window.__arena && document.querySelector('#stage'));
    await page.waitForTimeout(500);
    const skip = await page.$('[data-do="tutskip"]');
    if (skip) await skip.click();
    await page.evaluate(helpers);
  };
  await page.goto(url); await boot();

  // Start a Quick Duel against `deck` at `level`, with Math.random answering `u` (the cape roll, among others).
  const start = async (deck, level, u) => {
    const c = await page.evaluate(([deck, level, u]) => {
      const A = window.__arena;
      if (A.ui.g && A.ui.g.winner === null) A.act('leave');
      localStorage.removeItem('rstcg-arena-duel-v1');
      A.ui.setup.botDeck = deck; A.ui.setup.level = level;
      window.__bots.length = 0;
      const real = Math.random;
      Math.random = () => u;
      try { A.act('start'); } finally { Math.random = real; }
      const cf = A.ui.config;
      return { botDeck: cf.botDeck, botCape: cf.botCape, botCards: cf.botCards, capeFocus: cf.capeFocus, level: cf.level, bots: window.__bots.slice(), want: window.__want(deck, level) };
    }, [deck, level, u]);
    await page.waitForTimeout(150);
    return c;
  };

  // ---------- the roll ----------
  for (const [deck, level] of [['Melee', 'easy'], ['Melee', 'normal'], ['Melee', 'hard'], ['Ranged', 'normal'], ['Mage/Ranged+', 'normal'], ['Ghost Mage', 'hard']]) {
    for (const u of [0, 0.999]) {
      const c = await start(deck, level, u);
      const w = u === 0 ? c.want[0] : c.want[c.want.length - 1];
      check(c.botCape === w.cape && same(c.botCards, w.cards) && c.capeFocus === 1,
        `${deck}, ${level}, roll ${u}: brings the ${c.botCape} and its list for it (${c.want.length} capes to roll from)`);
    }
  }
  {
    const easy = await start('Melee', 'easy', 0.999), guard = await start('Melee', 'normal', 0.999), champ = await start('Melee', 'hard', 0.999);
    check(easy.botCape !== 'Quest Point Cape' && guard.botCape !== 'Quest Point Cape' && champ.botCape === 'Quest Point Cape',
      `the Quest Point Cape is Champion's alone (Goblin ${easy.botCape}, Guard ${guard.botCape}, Champion ${champ.botCape})`);
    check(easy.bots[0] && easy.bots[0].focus === null && easy.bots[0].kind === 'GoblinBot', 'Goblin: the new Goblin (Need, then Kill), no focus');
    check(guard.bots[0] && guard.bots[0].kind === 'GuardBot' && guard.bots[0].focus && guard.bots[0].focus.own > 1, 'Guard: plays towards its cape');
    check(champ.bots[0] && champ.bots[0].kind === 'HardBot' && champ.bots[0].focus && champ.bots[0].focus.own > 1, 'Champion: plays towards its cape');
    await page.screenshot({ path: path.join(out, 'botcapes_champion_quest.png') });
  }

  // ---------- resuming a duel against a cape version ----------
  {
    const c = await start('Ranged', 'normal', 0.999);              // the Cooking Cape's version
    const r = await page.evaluate(() => window.__auto(120000, 6));
    await page.waitForTimeout(300);
    const before = await page.evaluate((key) => ({ position: window.__position(), save: JSON.parse(localStorage.getItem(key)) }), SAVE);
    check(!r.done && before.save && before.save.config.botCape === c.botCape && same(before.save.config.botCards, c.botCards) && before.save.config.capeFocus === 1,
      `the save holds the bot's cape (${c.botCape}), its list and the focus`);
    await page.reload(); await boot();
    await page.evaluate(() => window.__arena.act('resume'));
    const back = await page.waitForFunction(() => { const u = window.__arena.ui; return u.g && !u.replaying && u.pending; }, null, { timeout: 120000 }).then(() => true, () => false);
    const after = await page.evaluate(() => ({ position: window.__position(), bots: window.__bots.slice() }));
    check(back && after.position === before.position && after.bots[0].kind === 'GuardBot', 'it resumes on the same position, Guard still playing towards its cape');
  }

  // ---------- a duel saved before this existed ----------
  {
    await start('Ranged', 'normal', 0);
    await page.evaluate(() => window.__auto(120000, 4));
    await page.waitForTimeout(300);
    await page.evaluate((key) => { const s = JSON.parse(localStorage.getItem(key)); delete s.config.capeFocus; delete s.config.botCards; s.config.botCape = 'Defence Cape'; localStorage.setItem(key, JSON.stringify(s)); }, SAVE);
    await page.reload(); await boot();
    await page.evaluate(() => window.__arena.act('resume'));
    const back = await page.waitForFunction(() => { const u = window.__arena.ui; return u.g && !u.replaying && u.pending; }, null, { timeout: 120000 }).then(() => true, () => false);
    const info = await page.evaluate(() => { const u = window.__arena.ui; const bot = u.g.players[1 - u.you]; const d = window.RSTCG.DECKS.find((x) => x.name === 'Ranged');
      const all = {}; for (const n of [...bot.deck, ...bot.hand, ...bot.discard]) all[n] = (all[n] || 0) + 1; return { bots: window.__bots.slice(), own: Object.keys(all).every((n) => d.cards[n]) }; });
    check(back && info.bots[0] && info.bots[0].kind === 'HeuristicBot' && info.own, 'an older save resumes with plain greedy and the deck\'s own list');
  }

  // ---------- an older Goblin duel keeps the old Goblin ----------
  {
    await start('Melee', 'easy', 0);
    await page.evaluate(() => window.__auto(120000, 4));
    await page.waitForTimeout(300);
    const before = await page.evaluate((key) => { const s = JSON.parse(localStorage.getItem(key)); delete s.config.goblin; localStorage.setItem(key, JSON.stringify(s)); return s.config.level; }, SAVE);
    await page.reload(); await boot();
    await page.evaluate(() => window.__arena.act('resume'));
    await page.waitForFunction(() => { const u = window.__arena.ui; return u.g && !u.replaying && u.pending; }, null, { timeout: 120000 }).catch(() => {});
    const bots = await page.evaluate(() => window.__bots.slice());
    check(before === 'easy' && bots[0] && bots[0].kind === 'EasyBot', 'a Goblin duel saved before the new Goblin resumes with the old one');
    await page.evaluate(() => window.__arena.act('leave'));
  }

  // ---------- a story duel never focuses ----------
  {
    await page.evaluate((key) => {
      const A = window.__arena;
      const s = JSON.parse(localStorage.getItem(key)) || {};
      localStorage.setItem(key, JSON.stringify({ config: Object.assign({}, s.config, { botDeck: 'Bandit', botCards: null, botCape: 'Attack Cape', capeFocus: 1, level: 'normal',
        story: { slot: null, opp: 'bandit', name: 'Bandit', ch: 'ch1', location: null, rematch: true } }), decisions: [] }));
    }, SAVE);
    await page.reload(); await boot();
    await page.evaluate(() => window.__arena.act('resume'));
    await page.waitForFunction(() => { const u = window.__arena.ui; return u.g && !u.replaying && u.pending; }, null, { timeout: 120000 }).catch(() => {});
    const bots = await page.evaluate(() => window.__bots.slice());
    check(bots[0] && bots[0].kind === 'HeuristicBot' && bots[0].focus === null, 'a story opponent plays as it was tuned (no focus), even if its config said otherwise');
    await page.evaluate(() => window.__arena.act('leave'));
    // a story opponent at Goblin's level (the Highwayman) keeps the old Goblin
    await page.evaluate((key) => {
      const s = JSON.parse(localStorage.getItem(key)) || {};
      localStorage.setItem(key, JSON.stringify({ config: Object.assign({}, s.config, { botDeck: 'Highwayman', botCards: null, botCape: 'Ranged Cape', capeFocus: 1, goblin: 2, level: 'easy',
        story: { slot: null, opp: 'highwayman', name: 'Highwayman', ch: 'ch1', location: null, rematch: true } }), decisions: [] }));
    }, SAVE);
    await page.reload(); await boot();
    await page.evaluate(() => window.__arena.act('resume'));
    await page.waitForFunction(() => { const u = window.__arena.ui; return u.g && !u.replaying && u.pending; }, null, { timeout: 120000 }).catch(() => {});
    const gob = await page.evaluate(() => window.__bots.slice());
    check(gob[0] && gob[0].kind === 'EasyBot', 'a story opponent at Goblin\'s level keeps the old Goblin');
    await page.evaluate(() => window.__arena.act('leave'));
  }

  // ---------- a full duel against a cape version, then a rematch ----------
  {
    const c = await start('Necromancy', 'normal', 0.6);           // the Defence Cape's version
    const t0 = Date.now();
    const r = await page.evaluate(() => window.__auto(300000));
    await page.waitForTimeout(2600);
    await page.screenshot({ path: path.join(out, 'botcapes_result.png') });
    check(r.done, `a full duel against Necromancy with the ${c.botCape} finishes (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    const m = await page.evaluate(() => {
      const A = window.__arena;
      window.__bots.length = 0;
      const real = Math.random;
      Math.random = () => 0.999;
      try { A.act('rematch'); } finally { Math.random = real; }
      const cf = A.ui.config;
      return { botDeck: cf.botDeck, botCape: cf.botCape, botCards: cf.botCards, capeFocus: cf.capeFocus, level: cf.level, bots: window.__bots.slice(), want: window.__want('Necromancy', 'normal') };
    });
    const w = m.want[m.want.length - 1];
    check(m.botDeck === 'Necromancy' && m.level === 'normal' && m.botCape === w.cape && same(m.botCards, w.cards) && m.capeFocus === 1 && m.bots[0].kind === 'GuardBot',
      `a rematch rolls again for the same deck and level (${m.botCape})`);
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__arena.act('leave'));
  }

  await browser.close();
  server.close();
  console.log(errors.length ? `PAGE ERRORS (${errors.length}):\n  ` + errors.slice(0, 10).join('\n  ') : 'no page errors');
  console.log(failed || errors.length ? `${failed} check(s) FAILED` : 'all passed');
  process.exit(failed || errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
