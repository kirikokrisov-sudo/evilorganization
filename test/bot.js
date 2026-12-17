/* EVIL ORGANIZATION — winnability check (node test/bot.js)
 *
 * Plays a heuristic strategy for the player against the built-in rival AI
 * and asserts the game is winnable at each difficulty.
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

const C = EO.config;
const G = EO.game;
const cheb = EO.map.cheb;
let rng = EO.mulberry32(12345);

const counts = (side, kind) => G.state.entities.filter(e => e.side === side && e.kind === kind).length;
const income = (side, key) => {
  let n = 0;
  for (const e of G.state.entities) {
    if (e.side !== side) continue;
    const def = e.kind === 'hq' ? C.HQ : C.BUILD[e.kind];
    if (def && def.prod && def.prod[key]) n += def.prod[key];
  }
  return n;
};
const enemyOf = (side) => side === 'player' ? 'rival' : 'player';
const nearestFoeDist = (side, x, y) => {
  let d = 1e9;
  for (const e of G.state.entities) if (e.side === enemyOf(side)) d = Math.min(d, cheb(e.x, e.y, x, y));
  return d;
};
const threatened = (side) => {
  for (const a of G.state.entities) if (a.side === side)
    for (const b of G.state.entities) if (b.side !== side && cheb(a.x, a.y, b.x, b.y) <= 6) return true;
  return false;
};

function pickSite(side, type) {
  const hq = G.state.entities.find(e => e.side === side && e.kind === 'hq');
  let best = null, bestScore = -1e9;
  for (let y = 0; y < C.ROWS; y++) {
    for (let x = 0; x < C.COLS; x++) {
      if (!G.canBuild(side, x, y, type).ok) continue;
      if (!G.canAfford(side, type).ok) continue;
      let score = rng() * 2;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const e = G.entityAt(x + dx, y + dy);
        if (e && e.side === side && e.kind !== 'agent') score += 2;
      }
      score -= cheb(hq.x, hq.y, x, y) * 0.15;
      const foe = nearestFoeDist(side, x, y);
      if (type === 'turret') { score -= foe * 0.7; if (foe <= 5) score += 3; }
      else score -= foe * 0.1;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
  }
  return best;
}

function inEnemyTurretRange(x, y) {
  for (const e of G.state.entities) {
    if (e.side !== 'rival' || e.kind !== 'turret') continue;
    if (cheb(e.x, e.y, x, y) <= C.TURRET_RANGE) return true;
  }
  return false;
}

function playTurn() {
  const s = G.state, res = s.res.player;
  const threat = threatened('player');

  /* research */
  if (!res.unlocked.lab && res.intel >= C.UNLOCK_COST.lab && res.intel < 9) G.unlock('player', 'lab');
  if (!res.unlocked.turret && res.intel >= C.UNLOCK_COST.turret && res.intel < 9 &&
      (threat || s.turn >= 6)) G.unlock('player', 'turret');

  /* construction */
  let guard = 0;
  while (res.ap >= 2 && guard++ < 8) {
    const order = [];
    if (res.power < 30 || income('player', 'power') < 4) order.push('reactor');
    if (res.unlocked.turret && counts('player', 'turret') < 4 && (threat || s.turn >= 8)) order.push('turret');
    if (res.unlocked.lab && counts('player', 'lab') < 1) order.push('lab');
    if (counts('player', 'factory') < 6) order.push('factory');
    if (!order.length) break;
    let built = false;
    for (const type of order) {
      const site = pickSite('player', type);
      if (site && G.tryBuild('player', site.x, site.y, type)) { built = true; break; }
    }
    if (!built) break;
  }

  /* agent: engage adjacent, else advance toward the nearest foe (or its HQ) */
  const a = G.agentOf('player');
  if (a && res.ap > 0 && !s.over) {
    const foes = s.entities.filter(e => e.side === 'rival');
    if (!foes.length) return;
    let target = foes[0], bd = 1e9;
    for (const f of foes) {
      let d = cheb(a.x, a.y, f.x, f.y);
      if (f.kind === 'agent') d -= 3;
      if (d < bd) { bd = d; target = f; }
    }
    if (cheb(a.x, a.y, target.x, target.y) <= 1) {
      while (res.ap > 0 && !s.over && target.hp > 0) G.agentAttack('player', target.id);
      return;
    }
    /* retreat if badly hurt */
    const goal = a.hp <= 8
      ? s.entities.find(e => e.side === 'player' && e.kind === 'hq')
      : target;
    let bestPath = null, bestD = 1e9, bestDanger = 1e9;
    for (const [k, pathArr] of s.reach) {
      if (!pathArr.length || pathArr.length > res.ap) continue;
      const x = k % C.COLS, y = (k / C.COLS) | 0;
      const d = cheb(x, y, goal.x, goal.y);
      const danger = inEnemyTurretRange(x, y) ? 1 : 0;
      if (danger > bestDanger || (danger === bestDanger && d < bestD)) continue;
      if (danger < bestDanger) { bestDanger = danger; bestD = 1e9; }
      if (d < bestD) { bestD = d; bestPath = pathArr; }
    }
    if (bestPath && bestDanger === 0) {
      const last = bestPath[bestPath.length - 1];
      G.movePlayerTo(last.x, last.y);
      const a2 = G.agentOf('player');
      if (a2 && target.hp > 0 && cheb(a2.x, a2.y, target.x, target.y) <= 1 && res.ap > 0) {
        while (res.ap > 0 && !s.over && target.hp > 0) G.agentAttack('player', target.id);
      }
    } else if (bestPath) {
      /* all paths are dangerous — take the least dangerous anyway if healthy */
      if (a.hp > 12) {
        const last = bestPath[bestPath.length - 1];
        G.movePlayerTo(last.x, last.y);
      }
    }
  }
}

/* ---------- run matches ---------- */
let pass = 0, fail = 0;
const REPORT = [];
for (const diff of ['easy', 'normal', 'hard']) {
  let wins = 0, games = 0;
  for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
    G.difficulty = diff;
    G.init(seed);
    rng = EO.mulberry32(seed ^ 0x5f5f);
    let guard = 0;
    while (!G.state.over && guard++ < 50) {
      if (G.state.phase === 'player') { playTurn(); G.endTurn(); }
      else break; /* node: endTurn runs the rival synchronously */
    }
    games++;
    if (G.state.over && G.state.over.winner === 'player') wins++;
    REPORT.push(`${diff} seed ${seed}: turn ${Math.min(G.state.turn, 40)} → ` +
      (G.state.over ? `${G.state.over.winner || 'draw'} by ${G.state.over.reason}` : 'NO RESULT'));
  }
  const rate = wins / games;
  const need = diff === 'easy' ? 0.75 : diff === 'normal' ? 0.5 : 0.25;
  const okWin = rate >= need;
  console.log(`  ${okWin ? '✓' : '✗ FAIL'} ${diff}: bot wins ${wins}/${games} (need ≥${Math.round(need * 100)}%)`);
  okWin ? pass++ : fail++;
}

console.log('\nMatch details:');
for (const line of REPORT) console.log('  ' + line);
console.log('\n' + (fail ? `FAILED ${fail}` : 'BOT CHECK PASSED'));
process.exit(fail ? 1 : 0);
