/* EVIL ORGANIZATION — rival AI ("OmniSynth Industries") */
(function () {
  const C = EO.config;
  const cheb = EO.map.cheb;
  const K = (x, y) => y * C.COLS + x;

  function nearestEnemyDist(g, side, x, y) {
    let best = 1e9;
    for (const e of g.state.entities) {
      if (e.side === side) continue;
      best = Math.min(best, cheb(e.x, e.y, x, y));
    }
    return best;
  }

  function threatened(s) {
    const mine = s.entities.filter(e => e.side === 'rival');
    const foes = s.entities.filter(e => e.side === 'player');
    for (const a of mine) for (const b of foes) {
      if (cheb(a.x, a.y, b.x, b.y) <= 6) return true;
    }
    return false;
  }

  function pickSite(g, type) {
    const s = g.state;
    const hq = s.entities.find(e => e.side === 'rival' && e.kind === 'hq');
    let best = null, bestScore = -1e9;
    for (let y = 0; y < C.ROWS; y++) {
      for (let x = 0; x < C.COLS; x++) {
        if (!g.canBuild('rival', x, y, type).ok) continue;
        if (!g.canAfford('rival', type).ok) continue;
        let score = s.rng() * 2;
        /* compactness: hug existing structures */
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const e = g.entityAt(x + dx, y + dy);
            if (e && e.side === 'rival' && e.kind !== 'agent') score += 2;
          }
        }
        const toHome = hq ? cheb(hq.x, hq.y, x, y) : 0;
        score -= toHome * 0.15;
        const toFoe = nearestEnemyDist(g, 'player', x, y);
        if (type === 'turret') {
          score -= toFoe * 0.8;                    /* push towers forward */
          if (toFoe <= 4) score += 3;
        } else {
          score -= toFoe * 0.1;                    /* slight caution */
        }
        if (score > bestScore) { bestScore = score; best = { x, y }; }
      }
    }
    return best;
  }

  /* Dijkstra toward any tile adjacent to `target`, avoiding turret kill-zones */
  function pathToAdjacent(g, from, target, dangerSide) {
    const s = g.state;
    const danger = new Set();
    for (const e of s.entities) {
      if (e.side !== dangerSide || e.kind !== 'turret') continue;
      const r = C.TURRET_RANGE;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) danger.add(K(e.x + dx, e.y + dy));
      }
    }
    const goal = (x, y) => cheb(x, y, target.x, target.y) <= 1;
    if (goal(from.x, from.y)) return [];
    const dist = new Map([[K(from.x, from.y), 0]]);
    const prev = new Map();
    const frontier = [{ x: from.x, y: from.y, d: 0 }];
    const seen = new Set();
    while (frontier.length) {
      frontier.sort((a, b) => a.d - b.d);
      const cur = frontier.shift();
      const ck = K(cur.x, cur.y);
      if (seen.has(ck)) continue;
      seen.add(ck);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cur.x + dx, ny = cur.y + dy;
          const nk = K(nx, ny);
          if (nx < 0 || ny < 0 || nx >= C.COLS || ny >= C.ROWS) continue;
          const isGoal = goal(nx, ny);
          if (!isGoal && !g.freeTile(nx, ny)) continue;
          if (isGoal && (!g.passable(nx, ny) || g.entityAt(nx, ny))) continue;
          const step = danger.has(nk) ? 6 : 1;
          const nd = cur.d + step;
          if (!dist.has(nk) || nd < dist.get(nk)) {
            dist.set(nk, nd);
            prev.set(nk, ck);
            frontier.push({ x: nx, y: ny, d: nd });
          }
          if (isGoal) {
            /* reconstruct */
            const path = [];
            let k = nk;
            while (k !== K(from.x, from.y)) {
              const px = k % C.COLS, py = (k / C.COLS) | 0;
              path.unshift({ x: px, y: py });
              k = prev.get(k);
              if (k == null) return [];
            }
            return path;
          }
        }
      }
    }
    return null; /* unreachable */
  }

  function chooseTarget(g) {
    const s = g.state;
    const foes = s.entities.filter(e => e.side === 'player');
    if (!foes.length) return null;
    const myAgent = g.agentOf('rival');
    const home = s.entities.find(e => e.side === 'rival' && e.kind === 'hq');
    if (myAgent && home && myAgent.hp <= 6) return home;   /* retreat */
    let best = null, bestScore = 1e9;
    for (const e of foes) {
      const d = myAgent ? cheb(myAgent.x, myAgent.y, e.x, e.y) : 99;
      if (d > 16 && e.kind !== 'hq') continue;
      let score = d;
      if (e.kind === 'agent') score -= 4;
      if (e.kind === 'hq') score -= 1;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best || s.entities.find(e => e.side === 'player' && e.kind === 'hq') || null;
  }

  EO.ai = {
    takeTurn() {
      const g = EO.game;
      const s = g.state;
      if (!s || s.over || s.phase !== 'rival') return;
      const res = s.res.rival;

      /* --- research --- */
      const nearWin = res.intel >= 9;
      if (!nearWin) {
        if (!res.unlocked.lab && res.intel >= C.UNLOCK_COST.lab) g.unlock('rival', 'lab');
        const wantTurret = threatened(s) || s.turn >= 6;
        if (!res.unlocked.turret && wantTurret && res.intel >= C.UNLOCK_COST.turret) g.unlock('rival', 'turret');
      }

      /* --- construction --- */
      const count = (kind) => s.entities.filter(e => e.side === 'rival' && e.kind === kind).length;
      let guard = 0;
      while (res.ap >= 2 && guard++ < 12) {
        const powerIncome = (() => {
          let p = 0;
          for (const e of s.entities) {
            if (e.side !== 'rival') continue;
            const def = e.kind === 'hq' ? C.HQ : C.BUILD[e.kind];
            if (def && def.prod && def.prod.power) p += def.prod.power;
          }
          return p;
        })();
        const order = [];
        if ((res.power < 30 || powerIncome < 4) && count('reactor') < 4) order.push('reactor');
        if (res.unlocked.turret && count('turret') < 5 && (threatened(s) || s.turn >= 8)) order.push('turret');
        if (res.unlocked.lab && count('lab') < (g.difficulty === 'hard' ? 2 : 1)) order.push('lab');
        if (count('factory') < 8) order.push('factory');
        if (!order.length) break;
        let built = false;
        for (const type of order) {
          const site = pickSite(g, type);
          if (site && g.tryBuild('rival', site.x, site.y, type)) { built = true; break; }
        }
        if (!built) break;
      }

      /* --- agent maneuver --- */
      let target = chooseTarget(g);
      const agent = g.agentOf('rival');
      if (agent && target) {
        let path = pathToAdjacent(g, agent, target, 'player');
        let steps = 0;
        while (res.ap > 0 && !s.over && steps++ < 12) {
          const ag = g.agentOf('rival');
          if (!ag) break;
          if (!target || target.hp <= 0) {
            target = chooseTarget(g);
            if (!target) break;
          }
          if (cheb(ag.x, ag.y, target.x, target.y) <= 1 &&
              !(target.kind === 'hq' && ag.hp <= 6)) {
            g.agentAttack('rival', target.id);
            continue;
          }
          if (!path || !path.length) {
            path = pathToAdjacent(g, ag, target, 'player');
            if (!path || !path.length) break;
          }
          const next = path[0];
          if (!g.moveStep('rival', next.x, next.y)) { path = null; continue; }
          path.shift();
        }
      }
    }
  };
})();
