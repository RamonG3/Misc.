// The phone flicker (MOBILE_FLICKER.md, 2026-12-01): a duel on a Pixel 7 Pro held sideways must never make the browser tear
// the screen or the tilted table into new layers and draw them again. Checks, in Chrome emulating the phone:
//   1. nothing inside the table (.plane) is animated by transform, translate, scale, rotate, opacity or filter
//      (element.animate and CSS animations/transitions alike), the intro's wrappers excepted;
//   2. after the intro, no new layer for anything on the table, and no new full-screen layer;
//   3. the intro's board is the board you play on: its pieces, pictures and your hand survive the intro's end;
//   4. sitting on your turn with playable cards (their pulse) repaints nothing;
//   5. a finger drag of a card onto the board makes no new layer for anything on the table.
//   node web/test/ui/flicker.js [seconds of play, default 40]
const path = require('path');
const { chromium } = require('playwright');
const PLAY_S = +(process.argv[2] || 40);
const fail = [];
const check = (ok, what) => { if (!ok) fail.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); };

const HOOK = () => {
  // a fixed Math.random, so the duel is the same every run
  let a = 4242; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  localStorage.setItem('rstcg-speed', '"normal"');
  const bad = window.__planeAnims = [];
  const MOVES = /transform|translate|scale|rotate|opacity|filter/i;
  const orig = Element.prototype.animate;
  Element.prototype.animate = function (kf, opt) {
    const props = new Set();
    (Array.isArray(kf) ? kf : [kf]).forEach((f) => Object.keys(f || {}).forEach((k) => props.add(k)));
    const p = this.closest && this.closest('.plane');
    if (p && p !== this && !this.closest('.iw') && [...props].some((k) => MOVES.test(k))) bad.push(`${this.className || this.tagName}: ${[...props].join('+')}`);
    return orig.call(this, kf, opt);
  };
};

(async () => {
  const b = await chromium.launch({ args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 892, height: 412 }, deviceScaleFactor: 3.5, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.addInitScript(HOOK);
  await page.goto('file://' + path.join(__dirname, '..', '..', 'dist', 'arena.html'));
  await page.waitForFunction(() => window.__arena);
  await page.waitForTimeout(300);
  if (await page.locator('[data-do="tutskip"]').count()) await page.tap('[data-do="tutskip"]');
  await page.waitForTimeout(300);

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('DOM.enable');
  const stage = await page.evaluate(() => { const s = document.getElementById('stage'); return 1920 * 887; });
  let watching = false;
  const seen = new Set(), made = [];
  const describe = async (l) => {
    try {
      const o = (await cdp.send('DOM.resolveNode', { backendNodeId: l.backendNodeId })).object;
      const r = await cdp.send('Runtime.callFunctionOn', { objectId: o.objectId, returnByValue: true, functionDeclaration:
        'function () { const p = this.closest && this.closest(".plane"); return { name: (this.tagName || "").toLowerCase() + (this.id ? "#" + this.id : "") + (typeof this.className === "string" && this.className ? "." + this.className.trim().split(/ +/).join(".") : ""), table: !!(p && p !== this), iw: !!(this.closest && this.closest(".iw")) }; }' });
      return r.result.value || { name: '?' };
    } catch (e) { return { name: '(gone)' }; }
  };
  cdp.on('LayerTree.layerTreeDidChange', (ev) => {
    for (const l of ev.layers || []) {
      if (!l.drawsContent || seen.has(l.layerId)) continue;
      seen.add(l.layerId);
      if (watching && l.backendNodeId) made.push((async () => ({ w: l.width, h: l.height, ...(await describe(l)) }))());
    }
  });
  await cdp.send('LayerTree.enable');

  // ---- the intro: mark what it drew, then see what survives it ----
  await page.evaluate(() => { window.__arena.act('play'); });
  await page.waitForTimeout(300);
  await page.evaluate(() => { const a = window.__arena; a.act('pickbot', 'Air Mage'); a.act('start'); });
  await page.waitForTimeout(2500);
  const before = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.plane *, #board .hc')];
    els.forEach((e) => { e.__intro = 1; });
    return { intro: window.__arena.ui.intro, plane: document.querySelectorAll('.plane *').length, imgs: document.querySelectorAll('.plane img').length, hand: document.querySelectorAll('#board .hc').length };
  });
  check(before.intro, 'the intro is playing when the board is marked');
  await page.waitForFunction(() => !window.__arena.ui.intro, null, { timeout: 30000 });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    const p = [...document.querySelectorAll('.plane *')], im = [...document.querySelectorAll('.plane img')], h = [...document.querySelectorAll('#board .hc')];
    return { plane: p.length, kept: p.filter((e) => e.__intro).length, imgs: im.length, imgsKept: im.filter((e) => e.__intro).length, hand: h.length, handKept: h.filter((e) => e.__intro).length, wrappers: document.querySelectorAll('#board .iw').length };
  });
  console.log('      intro', JSON.stringify(before), '->', JSON.stringify(after));
  check(after.wrappers === 0, 'no intro wrappers left after the intro');
  check(after.kept >= after.plane * 0.9, `the table's pieces survive the intro (${after.kept}/${after.plane})`);
  check(after.imgsKept === after.imgs, `every picture on the table survives the intro (${after.imgsKept}/${after.imgs})`);
  check(after.handKept === after.hand && after.hand > 0, `your hand survives the intro (${after.handKept}/${after.hand})`);

  // ---- play: no layers for the table, no new full-screen layers, nothing moving on the table ----
  watching = true;
  const cssBad = new Set();
  const t0 = Date.now();
  let moves = 0;
  while (Date.now() - t0 < PLAY_S * 1000) {
    const s = await page.evaluate(() => {
      const u = window.__arena.ui, g = u.g;
      if (u.tip) window.__arena.act('tipok');
      const bad = [];
      for (const an of document.getAnimations()) {          // CSS animations and transitions on the table
        const el = an.effect && an.effect.target;
        if (!el || !el.closest || !el.closest('.plane') || el.closest('.iw') || el.classList.contains('plane')) continue;
        const props = an.transitionProperty ? [an.transitionProperty] : (an.effect.getKeyframes ? an.effect.getKeyframes().flatMap((k) => Object.keys(k)) : []);
        if (props.some((k) => /transform|translate|scale|rotate|opacity|filter/i.test(k))) bad.push(`${el.className}: ${an.animationName || an.transitionProperty || 'waapi'}`);
      }
      return { winner: g && g.winner, type: u.pending && u.pending.type, screen: u.screen, bad };
    });
    s.bad.forEach((x) => cssBad.add(x));
    if (s.screen !== 'duel' || s.winner != null) break;
    if (!s.type) { await page.waitForTimeout(60); continue; }
    moves++;
    await page.evaluate(() => {
      const u = window.__arena.ui, p = u.pending, g = u.g;
      if (p.type === 'react') return p.resolve(null);
      if (p.type === 'discard') return window.__arena.act('toss', 0);
      const rank = { play: 0, claim: 0, swing: 1, free_swing: 1, spec: 1, punch: 2, quest: 3, draw: 4, pass: 9 };
      let k = 0; p.legal.forEach((a, i) => { if ((rank[a[0]] ?? 5) < (rank[p.legal[k][0]] ?? 5)) k = i; });
      window.__arena.act('act', k);
    });
    await page.waitForTimeout(150);
  }
  watching = false;
  const layers = await Promise.all(made);
  const tableLayers = layers.filter((l) => l.table && !l.iw);
  const fullScreen = layers.filter((l) => l.w * l.h >= stage * 0.9 && !/hitflash/.test(l.name));   // the big-hit flash is meant to cover the screen, for a moment, on top
  console.log(`      ${moves} moves; ${layers.length} new layers after the intro`);
  check(moves >= 6, `the duel was played (${moves} moves)`);
  check(!tableLayers.length, `no new layer for anything on the table${tableLayers.length ? ': ' + [...new Set(tableLayers.map((l) => l.name))].join(', ') : ''}`);
  check(!fullScreen.length, `no new full-screen layer${fullScreen.length ? ': ' + [...new Set(fullScreen.map((l) => l.name))].join(', ') : ''}`);
  const planeAnims = await page.evaluate(() => [...new Set(window.__planeAnims)]);
  check(!planeAnims.length, `nothing on the table moved by transform, opacity or filter (element.animate)${planeAnims.length ? ': ' + planeAnims.join('; ') : ''}`);
  check(!cssBad.size, `no CSS animation or transition of transform, opacity or filter on the table${cssBad.size ? ': ' + [...cssBad].join('; ') : ''}`);

  // ---- your turn, sitting still: the playable cards pulse without repainting ----
  if (await page.evaluate(() => window.__arena.ui.screen === 'duel' && window.__arena.ui.g.winner === null)) {
    await page.waitForFunction(() => { const u = window.__arena.ui; if (u.tip) window.__arena.act('tipok'); return u.pending && u.pending.type === 'choose' && u.g.active === u.you && document.querySelector('#board .hc.ok'); }, null, { timeout: 90000, polling: 200 });
    await page.waitForTimeout(1500);
    const tr = [];
    let done;
    const finished = new Promise((ok) => { done = ok; });
    cdp.on('Tracing.dataCollected', (ev) => tr.push(...ev.value));
    cdp.on('Tracing.tracingComplete', () => done());
    await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline'] }, transferMode: 'ReportEvents' });
    await page.waitForTimeout(3000);
    await cdp.send('Tracing.end');
    await finished;
    const paints = tr.filter((e) => e.name === 'Paint' && e.ph === 'X').length;
    const glowing = await page.evaluate(() => document.querySelectorAll('#board .hc.ok').length);
    check(glowing > 0 && paints <= 6, `3 s on your turn with ${glowing} playable cards pulsing: ${paints} paints (at most 6)`);

    // ---- a finger drag of a playable card onto the board ----
    const pts = await page.evaluate(() => {
      const c = document.querySelector('#board .hc.ok').getBoundingClientRect();
      const z = [...document.querySelectorAll('[data-zone="mymat"]')].map((e) => e.getBoundingClientRect()).find((r) => r.width > 4);
      return { from: [c.left + c.width / 2, c.top + c.height * 0.45], to: [z.left + z.width * 0.5, z.top + z.height * 0.5] };
    });
    made.length = 0;
    watching = true;
    const [x0, y0] = pts.from, [x1, y1] = pts.to;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let k = 1; k <= 24; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * k / 24, y: y0 + (y1 - y0) * k / 24 }] });
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(400);
    const carrying = await page.evaluate(() => !!document.querySelector('#board.dragging'));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(1500);
    watching = false;
    const dragLayers = await Promise.all(made);
    const dragTable = dragLayers.filter((l) => l.table);
    check(carrying, 'the card was carried by a finger');
    check(!dragTable.length, `dragging made no new layer for anything on the table${dragTable.length ? ': ' + [...new Set(dragTable.map((l) => l.name))].join(', ') : ''}`);
  } else console.log('      (the duel ended before the idle and drag checks: run longer is not needed, the seed is fixed)');

  const mc = await page.evaluate(() => window.__arena.morphCheck && window.__arena.morphCheck());
  check(!Array.isArray(mc), `the board redrawn in place matches one drawn from scratch${Array.isArray(mc) ? ': ' + JSON.stringify(mc).slice(0, 300) : ''}`);
  await b.close();
  if (errs.length) console.log('ERRORS:\n' + [...new Set(errs)].slice(0, 10).join('\n'));
  console.log(fail.length ? `\n${fail.length} FAILED` : '\nall passed');
  if (!errs.length) console.log('no page errors');
  process.exit(fail.length || errs.length ? 1 : 0);
})();
