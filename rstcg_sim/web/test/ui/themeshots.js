// Screenshots of the screens a colour theme touches, in one theme: node web/test/ui/themeshots.js [theme=classic] [W=1920] [H=1080] [page]
// Not pass/fail: it is for looking at a theme (and for comparing Classic before and after a change, pixel by pixel).
// Shots go to web/test/ui/shots/theme_<theme>_<W>x<H>/.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const theme = process.argv[2] || 'classic', W = +(process.argv[3] || 1920), H = +(process.argv[4] || 1080);
const PAGE = process.argv[5] || path.join(__dirname, '..', '..', 'dist', 'arena.html');
const SHOTS = path.join(__dirname, 'shots', `theme_${theme}_${W}x${H}`);
fs.mkdirSync(SHOTS, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: W < 1200, isMobile: W < 1200 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('init')) { localStorage.clear(); sessionStorage.setItem('init', '1'); }
    localStorage.setItem('rstcg-speed', '"fast"');
    localStorage.setItem('rstcg-settings', JSON.stringify({ motion: 'reduced', music: 'off', sfx: 'off', tips: 'off' }));
    Math.random = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; })();   // the same pack and the same tour every run
    window.RSTCG_ONLINE_SERVER = { url: 'http://127.0.0.1:9', key: 'x' };
  });
  await page.goto('file://' + PAGE);
  await page.waitForFunction(() => window.__arena);
  await page.waitForTimeout(400);
  const A = (what, v) => page.evaluate(([w, x]) => window.__arena.act(w, x), [what, v]);
  const shot = async (n, wait = 450) => { await page.waitForTimeout(wait); await page.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await page.evaluate((t) => {
    const a = window.__arena; a.profile.gp = 1000;
    if (t !== 'classic') { if (a.theme) { a.profile.themes = Object.keys(a.THEMES || {}); a.theme.wear(t); } else document.documentElement.dataset.theme = t; }
  }, theme);
  await shot('00_welcome');
  await A('tutskip');
  await A('menu'); await shot('01_menu');
  await A('settings'); await shot('02_settings'); await A('closemodal');
  await A('how'); await shot('03_how'); await A('closemodal');
  await A('play'); await shot('04_pick');
  await A('opp'); await shot('05_pick_opp'); await A('opp');
  await A('decks'); await shot('06_decks');
  await A('edit'); await shot('07_editor');
  await A('edback'); await A('wizard'); await shot('08_wizard');
  await A('wizback'); await A('menu');
  await A('packs'); await shot('10_store_packs');
  await A('storetab', 'icons'); await shot('10b_store_icons');
  await A('storetab', 'themes'); await shot('10c_store_themes');
  await A('storetab', 'packs');
  await A('buypack'); await shot('11_open', 1500);
  await A('revealall'); await shot('12_open_all', 2500);
  await A('packsum'); await shot('13_summary', 800);
  await A('menu'); await A('account'); await shot('13b_account', 800);
  await A('menu'); await A('skills'); await shot('16_skills');
  await A('menu'); await A('story'); await shot('17_story');
  await A('stnew'); await shot('17b_scene', 2500);
  await A('menu'); await A('online'); await shot('15_online', 1500);
  await A('menu'); await A('play'); await A('start');
  await page.waitForTimeout(500);
  if (await page.$('[data-do="skipintro"]')) await A('skipintro');
  await page.waitForFunction(() => { const u = window.__arena.ui; return u.pending && u.pending.type === 'choose'; }, null, { timeout: 60000 });
  await shot('14_duel', 800);
  await page.evaluate(() => { const el = document.querySelector('[data-do="log"]'); if (el) el.click(); });
  await shot('14b_duel_log', 600);
  console.log(errs.length ? errs : 'no page errors');
  await b.close();
})();
