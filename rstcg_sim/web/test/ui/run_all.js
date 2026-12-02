// Every browser regression test against web/dist/arena.html (and the app in web/dist/netlify), one after
// another. Build first:
//   python web/build_arena.py && python web/build_netlify.py && node web/test/ui/run_all.js
// A test passes when it exits cleanly and prints "no errors" / "no page errors" (or, for the ones that run in
// node alone, "all passed"). Takes about a quarter of an hour.
const { spawnSync } = require('child_process');
const path = require('path');
const T = (f) => path.join(__dirname, f);
const tests = [
  ['duels by mouse (arena_play)', [path.join(__dirname, '..', 'arena_play.js'), '2']],
  ['menus end to end (flow)', [T('flow.js')]],
  ['controller (padtest)', [T('padtest.js')]],
  ['audio (audioflow)', [T('audioflow.js')]],
  ['cape ticks (capetick)', [T('capetick.js')]],
  ['tutorial, PC (tuttest)', [T('tuttest.js'), 'pc']],
  ['tutorial, phone (tuttest)', [T('tuttest.js'), 'phone']],
  ['deck wizard, PC (wizui)', [T('wizui.js')]],
  ['deck wizard, phone (wizui)', [T('wizui.js'), '892', '412']],
  ['fingers on a phone (touch)', [T('touch.js')]],
  ['the phone flicker: no layers torn up on the table or the screen, the intro\'s board kept, no repainting pulse (flicker)', [T('flicker.js')]],
  ['every screen shape (layouts)', [T('layouts.js')]],
  ['the menu\'s tour of places (menutour)', [T('menutour.js')]],
  ['recorded spell sounds (spellsound)', [T('spellsound.js')]],
  ['skills: XP drops, level-ups, jingles, rewards (skills)', [T('skills.js')]],
  ['skills: the curve, the table, XP counted beside real duels, in node (skills_test)', [path.join(__dirname, '..', 'skills_test.js')]],
  ['skill level exclusive cards: given, faces, played in a duel (exclusives)', [T('exclusives.js')]],
  ['skill exclusives: each rule the same in both engines (exclusive_rules)', [path.join(__dirname, '..', 'exclusive_rules.js'), '--compare']],
  ['Necromancy: each rule the same in both engines (necro_rules)', [path.join(__dirname, '..', 'necro_rules.js'), '--compare']],
  ['the bots\' capes: the versions, the roll, the focus, in node (bot_capes_test)', [path.join(__dirname, '..', 'bot_capes_test.js')]],
  ['the bots\' capes in the page: rolled, saved, resumed, story duels plain (botcapes)', [T('botcapes.js')]],
  ['the online referee, in node (referee_test)', [path.join(__dirname, '..', 'referee_test.js')]],
  ['installable app (pwa)', [T('pwa.js')]],
  ['online duels, two browsers (online)', [T('online.js'), '40']],
  ['the cloud save, in node (cloud_test)', [path.join(__dirname, '..', 'cloud_test.js'), '3000']],
  ['account calls, in node (accounts_test)', [path.join(__dirname, '..', 'accounts_test.js')]],
  ['accounts, several devices (accounts)', [T('accounts.js')]],
  ['the bank in the page (bank)', [T('bank.js')]],
  ['a starter deck added later, given once (gift)', [T('gift.js')]],
  ['player portraits and the Store: bought offline and at the bank, shown in duels and online (looks)', [T('looks.js')]],
  ['colour themes: the palettes read and differ (themes_test)', [path.join(__dirname, '..', 'themes_test.js')]],
  ['colour themes: tried on, bought offline and at the bank, worn everywhere but the cards (themes)', [T('themes.js')]],
  ['Tournament Mode, in node: the draw, the bracket, the bots\' matches (tourney_test)', [path.join(__dirname, '..', 'tourney_test.js')]],
  ['Tournament Mode in the page: entering, duels, going out, winning, the prize, the music (tourney)', [T('tourney.js')]],
  ['Story Mode, in node (story_test)', [path.join(__dirname, '..', 'story_test.js')]],
  ['Story Mode, both roads (story)', [T('story.js')]],
  ['Story Mode chapter 2, both roads, from an old save (story2)', [T('story2.js')]],
  ['Story Mode chapter 3, both roads, the rack and the end of Act 1 (story3)', [T('story3.js')]],
  ['NPCs taking a card back from the discard pile are seen, both sides (recover)', [T('recover.js')]],
  ['Story Mode with a controller: A plays the story, never leaves it (storypad)', [T('storypad.js')]],
  ['Story Mode music, music off, spell loudness (storyaudio)', [T('storyaudio.js')]],
  ['Large card text: every card still fits (cardtext)', [T('cardtext.js')]],
  ['Story Mode: changes of place, the stranger, place music, boss rematches (storyscene)', [T('storyscene.js')]],
  ['the server: duel function and bank, in node (test_local)', [path.join(__dirname, '..', '..', '..', 'server', 'test_local.mjs')]],
  ['the database: migrations in a real Postgres (sql_test)', [path.join(__dirname, '..', '..', '..', 'server', 'sql_test.mjs')]],
];
let bad = 0;
for (const [name, args] of tests) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 600000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = r.status === 0 && /no (page )?errors|all passed/.test(out) && !/ERRORS|Error:|FAILED/.test(out.replace(/no (page )?errors/g, ''));
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  if (!ok) console.log(out.split('\n').slice(-15).map((l) => '      ' + l).join('\n'));
}
console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
