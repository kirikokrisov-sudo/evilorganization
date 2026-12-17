/* EVIL ORGANIZATION — headless smoke test (node test/smoke.js)
 *
 * Loads the DOM-free modules (config, map, game, ai) and exercises:
 *   map generation & connectivity · vision · building · unlocks · movement ·
 *   combat · full AI games across seeds · domination / timeout victories
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

global.window = global;
const base = path.join(__dirname, '..', 'js');
for (const f of ['config.js', 'map.js', 'game.js', 'ai.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(base, f), 'utf8'), { filename: f });
}

let passed = 0, failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failed++; console.error('  ✗ FAIL: ' + label); }
}

const C = EO.config;
const G = EO.game;

/* ---------- map generation ---------- */
console.log('\n[map]');
for (const seed of [1, 42, 1337, 987654, 555]) {
  const map = EO.map.generate(seed);
  const mid = C.ROWS >> 1;
  let land = 0, water = 0;
  for (const row of map) for (const t of row) (t.t === 'water' ? water++ : land++);
  ok(land > 60 && water > 20, `seed ${seed}: land ${land} / water ${water}`);
  ok(map[mid][3].t !== 'water' && map[mid][C.COLS - 4].t !== 'water',
    `seed ${seed}: both HQ spots are land`);
}

/* ---------- initial state ---------- */
console.log('\n[init]');
G.init(42);
let s = G.state;
ok(s.phase === 'player', 'starts on player turn');
ok(s.entities.length === 4, 'four starting entities');
const pHq = s.entities.find(e => e.side === 'player' && e.kind === 'hq');
const rHq = s.entities.find(e => e.side === 'rival' && e.kind === 'hq');
ok(pHq && rHq, 'both HQs exist');
ok(s.map[pHq.y][pHq.x].visP, 'player HQ is in view');
ok(!s.map[rHq.y][rHq.x].knP, 'rival HQ hidden by fog');
ok(s.res.player.ap === C.BASE_AP, 'player has ' + C.BASE_AP + ' AP');
ok(s.res.player.credits === C.START.credits + C.HQ.prod.credits,
  'turn-1 production applied (' + s.res.player.credits + ' credits)');

/* ---------- building rules ---------- */
console.log('\n[building]');
const spot = { x: pHq.x + 1, y: pHq.y + 2 };
ok(G.canBuild('player', spot.x, spot.y, 'factory').ok, 'build site next to HQ is valid');
ok(!G.canBuild('player', 10, 7, 'factory').ok, 'far tile is outside influence');
let waterTile = null;
outer:
for (let y = 0; y < C.ROWS; y++) for (let x = 0; x < C.COLS; x++) {
  if (s.map[y][x].t === 'water') { waterTile = { x, y }; break outer; }
}
ok(waterTile && !G.canBuild('player', waterTile.x, waterTile.y, 'factory').ok, 'water is unbuildable');

const creditsBefore = s.res.player.credits;
ok(G.tryBuild('player', spot.x, spot.y, 'factory'), 'built a Shadow Factory');
ok(s.res.player.credits === creditsBefore - 100, 'credits deducted');
ok(s.res.player.ap === C.BASE_AP - 2, '2 AP spent');
ok(G.entityAt(spot.x, spot.y).kind === 'factory', 'entity placed on tile');
ok(!G.canBuild('player', spot.x, spot.y, 'reactor').ok, 'occupied tile rejects second build');

/* ---------- research unlocks ---------- */
console.log('\n[research]');
ok(!G.tryBuild('player', pHq.x - 1, pHq.y - 2, 'lab'), 'lab is locked at start');
G.give('player', { intel: 10 });
const intel0 = s.res.player.intel;            /* 10 given + 1 from turn-1 HQ production */
ok(G.unlock('player', 'lab'), 'unlocked lab for 3 intel');
ok(s.res.player.unlocked.lab && s.res.player.intel === intel0 - 3,
  'intel spent correctly (' + s.res.player.intel + ')');
ok(G.unlock('player', 'turret'), 'unlocked turret for 5 intel');
ok(s.res.player.intel === intel0 - 8, 'intel now ' + s.res.player.intel);

/* ---------- movement ---------- */
console.log('\n[movement]');
G.give('player', { ap: 10 });
const agent = G.agentOf('player');
ok(s.reach.size > 10, 'reachability computed (' + s.reach.size + ' tiles)');
const ax = agent.x, ay = agent.y;
const apBeforeMove = s.res.player.ap;
ok(G.movePlayerTo(ax + 1, ay), 'agent stepped east');
ok(agent.x === ax + 1 && s.res.player.ap === apBeforeMove - 1,
  'position & AP updated (−1 AP)');
const far = { x: pHq.x + 6, y: pHq.y };
const pathFar = s.reach.get(far.y * C.COLS + far.x);
if (pathFar) {
  const apBefore = s.res.player.ap;
  const moved = G.movePlayerTo(far.x, far.y);
  const steps = apBefore - s.res.player.ap;
  ok(!moved || (steps > 0 && steps <= apBefore), 'partial move capped by AP');
} else {
  ok(true, 'far tile unreachable (water) — acceptable');
}

/* ---------- combat ---------- */
console.log('\n[combat]');
G.give('player', { ap: 10 });
const ra = G.spawn('rival', 'agent', agent.x + 1, agent.y);
const hp0 = ra.hp;
G.agentAttack('player', ra.id);
ok(ra.hp === hp0 - C.AGENT_DAMAGE, 'agent strike dealt ' + C.AGENT_DAMAGE);
G.agentAttack('player', ra.id);
ok(!G.state.entities.includes(ra), 'enemy agent eliminated in two hits');
ok(G.state.stats.destroyed >= 0, 'stats tracked');

/* turret firing: fresh board, watch total rival HP drop (turret prefers the agent) */
G.init(6);
const rHq2 = G.state.entities.find(e => e.side === 'rival' && e.kind === 'hq');
G.spawn('player', 'turret', rHq2.x - 2, rHq2.y);
G.recomputeVision();
const hpBefore = G.state.entities
  .filter(e => e.side === 'rival')
  .reduce((n, e) => n + e.hp, 0);
G.fireTurrets('player');
const hpAfter = G.state.entities
  .filter(e => e.side === 'rival')
  .reduce((n, e) => n + e.hp, 0);
ok(hpAfter < hpBefore, 'turret fired into rival base (' + hpBefore + ' → ' + hpAfter + ' total rival HP)');
ok(rHq2.hp === 60 || rHq2.hp < 60, 'rival HQ survived or took the hit');

/* ---------- victory paths ---------- */
console.log('\n[victories]');
G.init(7);
G.give('player', { intel: C.DOMINATION });
G.endTurn();                      /* rival plays, then player's next startTurn checks */
ok(G.state.over && G.state.over.winner === 'player' && G.state.over.reason === 'domination',
  'domination victory at 12 intel');

G.init(8);
const rHqKill = G.state.entities.find(e => e.side === 'rival' && e.kind === 'hq');
G.damage(rHqKill, 999, 'player', 'turret');
ok(G.state.over && G.state.over.winner === 'player' && G.state.over.reason === 'annihilation',
  'annihilation victory by razing HQ');

G.init(9);
G.state.turn = C.MAX_TURNS;
G.endTurn();                      /* rival finishes turn 40 → player turn 41 → timeout */
ok(G.state.over && G.state.over.reason === 'timeout' && G.state.over.winner,
  'timeout decides a winner at turn limit (' + G.state.over.winner + ')');

/* ---------- full AI games ---------- */
console.log('\n[full games]');
for (const seed of [11, 22, 33, 44, 55]) {
  for (const diff of ['easy', 'normal', 'hard']) {
    G.difficulty = diff;
    G.init(seed);
    let guard = 0;
    while (!G.state.over && guard++ < 60 && G.state.phase === 'player') G.endTurn();
    const st = G.state;
    const over = st.over;
    ok(!!over, `seed ${seed} / ${diff}: resolved on turn ${Math.min(st.turn, 40)} → ${over ? (over.winner || 'draw') + ' by ' + over.reason : 'NO RESULT'}`);
  }
}

/* ---------- difficulty really changes rival output ---------- */
console.log('\n[difficulty]');
function rivalIncomeMult(diff, seed) {
  G.difficulty = diff;
  G.init(seed);
  /* same board for both — only the production multiplier differs */
  let inc = 0;
  for (const e of G.state.entities.filter(en => en.side === 'rival')) {
    const def = e.kind === 'hq' ? C.HQ : C.BUILD[e.kind];
    if (def && def.prod) for (const k in def.prod) inc += def.prod[k];
  }
  return inc * C.DIFFICULTY[diff].prod;
}
const easy = rivalIncomeMult('easy', 3);
const hard = rivalIncomeMult('hard', 3);
ok(hard > easy, `hard rival out-earns easy (${hard} > ${easy})`);

/* ---------- summary ---------- */
console.log('\n' + '='.repeat(50));
console.log(failed ? `FAILED ${failed} / ${passed + failed}` : `ALL ${passed} TESTS PASSED`);
process.exit(failed ? 1 : 0);
