/* EVIL ORGANIZATION — DOM integration test (node test/dom.js)
 *
 * Boots the real index.html in jsdom, plays a few actions through the UI,
 * and asserts rendering + wiring behave.
 */
'use strict';
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

let pass = 0, fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.error('  ✗ FAIL: ' + label); }
};

const pageErrors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => {
  /* CSS parse warnings from modern syntax are harmless */
  if (/Could not parse CSS/.test(String(e.message))) return;
  pageErrors.push(e);
});
vc.on('error', (...a) => pageErrors.push(a.join(' ')));

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  const dom = await JSDOM.fromFile(path.join(__dirname, '..', 'index.html'), {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole: vc
  });
  const { window } = dom;
  const { document } = window;

  await new Promise((res) => {
    if (document.readyState === 'complete') res();
    else window.addEventListener('load', res);
  });

  const EO = window.EO;
  console.log('\n[boot]');
  ok(!!EO && !!EO.game && !!EO.ai && !!EO.pt && !!EO.ui, 'all modules loaded');
  ok(document.querySelectorAll('#grid .tile').length === 280, 'grid has 20×14 = 280 tiles');
  ok(document.querySelectorAll('#build-palette .build-btn').length === 4, 'four build buttons');
  ok(!document.getElementById('overlay-start').classList.contains('hidden'), 'start screen visible');
  ok(EO.game.state === null, 'no game before start');

  /* ---------- start a game ---------- */
  console.log('\n[start]');
  document.querySelector('input[name="diff"][value="normal"]').checked = true;
  document.getElementById('seed-input').value = '4242';
  document.getElementById('btn-start').click();
  await sleep(30);

  const s = EO.game.state;
  ok(!!s && s.seed === 4242, 'game started with chosen seed');
  ok(document.getElementById('overlay-start').classList.contains('hidden'), 'start screen hidden');
  ok(EO.game.difficulty === 'normal', 'difficulty applied');
  const fogCount = document.querySelectorAll('#grid .tile.fog').length;
  ok(fogCount > 0 && fogCount < 280, 'fog of war rendered (' + fogCount + ' hidden tiles)');
  ok(document.querySelectorAll('#grid .tile.side-p').length >= 2, 'player entities rendered');
  ok(document.querySelectorAll('#log .log-e').length >= 3, 'log entries rendered');
  ok(document.getElementById('turn-label').textContent.includes('Turn 1'), 'turn label set');
  ok(document.querySelectorAll('#ap-pips .pip.on').length === 4, 'four AP pips lit');

  /* ---------- build through the UI ---------- */
  console.log('\n[build via UI]');
  const factoryBtn = document.querySelector('#build-palette .build-btn[data-type="factory"]');
  factoryBtn.click();
  await sleep(10);
  ok(factoryBtn.classList.contains('active'), 'factory palette button active');
  const validTiles = document.querySelectorAll('#grid .tile.bvalid');
  ok(validTiles.length > 0, validTiles.length + ' valid build tiles highlighted');

  const before = s.entities.length;
  validTiles[0].click();
  await sleep(10);
  ok(s.entities.length === before + 1, 'factory placed by clicking a tile');
  ok(s.res.player.credits === 202 - 100, 'credits deducted (=' + s.res.player.credits + ')');
  ok(s.res.player.ap === 2, 'AP spent (=' + s.res.player.ap + ')');
  ok(document.querySelectorAll('#grid .tile.side-p').length >= 3, 'new building visible on grid');

  /* Esc cancels build mode via keyboard */
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(10);
  ok(!s.mode, 'Escape cancels build mode');

  /* ---------- select & move agent via UI ---------- */
  console.log('\n[agent via UI]');
  const agentTile = [...document.querySelectorAll('#grid .tile.side-p.is-agent')][0];
  ok(!!agentTile, 'agent tile rendered');
  agentTile.click();
  await sleep(10);
  ok(s.sel === 'agent', 'agent selected');
  ok(document.querySelectorAll('#grid .tile.reach').length > 0, 'reachable tiles highlighted');
  const reachTile = document.querySelector('#grid .tile.reach');
  const rx = +reachTile.dataset.x, ry = +reachTile.dataset.y;
  const apBefore = s.res.player.ap;
  reachTile.click();
  await sleep(10);
  const ag = EO.game.agentOf('player');
  ok(ag.x === rx && ag.y === ry, 'agent moved to clicked tile');
  ok(s.res.player.ap < apBefore, 'AP spent on movement');

  /* ---------- locked structure gives feedback ---------- */
  console.log('\n[locks & toasts]');
  const labBtn = document.querySelector('#build-palette .build-btn[data-type="lab"]');
  labBtn.click();
  await sleep(10);
  ok(s.res.player.unlocked.lab === false, 'lab stays locked without intel');
  ok(document.querySelectorAll('#toast-wrap .toast').length > 0, 'toast shown for locked lab');
  ok(labBtn.classList.contains('locked'), 'lab button shows locked style');

  /* ---------- end turn: rival plays, control returns ---------- */
  console.log('\n[turn cycle]');
  document.getElementById('btn-end').click();
  await sleep(30);
  ok(s.phase === 'rival' || s.over, 'rival phase entered');
  ok(document.getElementById('btn-end').disabled, 'end-turn disabled during rival turn');
  let waited = 0;
  while (s.phase !== 'player' && waited < 5000) { await sleep(50); waited += 50; }
  ok(s.phase === 'player', 'control returned to player after ~' + waited + 'ms');
  ok(s.turn === 2, 'advanced to turn 2');
  ok(s.res.rival.entities !== undefined || s.entities.some(e => e.side === 'rival'), 'rival still in game');
  const rivalBuilt = s.entities.filter(e => e.side === 'rival' && e.kind !== 'hq' && e.kind !== 'agent').length;
  ok(rivalBuilt >= 1, 'rival built something on its turn (' + rivalBuilt + ' structures)');

  /* ---------- playtest console ---------- */
  console.log('\n[playtest API]');
  EO.pt.reveal();
  await sleep(10);
  ok(document.querySelectorAll('#grid .tile.fog').length === 0, 'reveal() clears fog');
  const creditsBefore = s.res.player.credits;
  EO.pt.giveCredits(500);
  EO.pt.giveIntel(12);
  await sleep(10);
  ok(s.res.player.credits === creditsBefore + 500, 'giveCredits works');
  const st = EO.pt.status();
  ok(st && st.turn === 2 && st.player.intel >= 12, 'status() returns state');

  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: '`', bubbles: true }));
  await sleep(10);
  ok(!document.getElementById('debug').classList.contains('hidden'), '` toggles debug panel');
  document.getElementById('debug').querySelector('[data-act="givePower"]').click();
  await sleep(10);
  ok(s.res.player.power >= 260, 'debug button gives power');

  /* force a quick victory & check the end screen */
  EO.pt.win();
  await sleep(10);
  ok(!!s.over && s.over.winner === 'player', 'forced victory');
  ok(!document.getElementById('overlay-end').classList.contains('hidden'), 'end screen shown');
  ok(document.getElementById('end-title').textContent === 'VICTORY', 'VICTORY headline');

  /* new operation from end screen */
  document.getElementById('btn-again').click();
  await sleep(30);
  ok(EO.game.state && !EO.game.state.over && EO.game.state.turn === 1, 'new operation restarts');

  /* ---------- page errors ---------- */
  console.log('\n[errors]');
  ok(pageErrors.length === 0, 'no page errors' + (pageErrors.length ? ' — ' + JSON.stringify(pageErrors.slice(0, 3)) : ''));

  console.log('\n' + '='.repeat(50));
  console.log(fail ? `FAILED ${fail} / ${pass + fail}` : `ALL ${pass} DOM TESTS PASSED`);
  window.close();
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
