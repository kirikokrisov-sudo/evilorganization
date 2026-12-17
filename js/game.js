/* EVIL ORGANIZATION — core game rules (DOM-free, testable in node) */
(function () {
  const C = EO.config;
  const bus = EO.bus;
  const cheb = EO.map.cheb;
  const K = (x, y) => y * C.COLS + x;

  function mkRes() {
    return {
      credits: C.START.credits,
      power: C.START.power,
      intel: C.START.intel,
      ap: 0,
      unlocked: { lab: false, turret: false }
    };
  }

  EO.game = {
    difficulty: 'normal',
    state: null,
    _aiTimer: null,

    /* ---------- setup ---------- */
    init(seed) {
      seed = (seed == null) ? (Math.random() * 1e9 | 0) : (seed | 0);
      if (this._aiTimer) { clearTimeout(this._aiTimer); this._aiTimer = null; }

      const map = EO.map.generate(seed);
      const midY = C.ROWS >> 1;
      const s = {
        seed, turn: 1, phase: 'player', over: null,
        map,
        res: { player: mkRes(), rival: mkRes() },
        entities: [], nextId: 1,
        log: [], stats: { built: 0, destroyed: 0, damage: 0 },
        sel: null, mode: null,
        reach: new Map(),
        rng: EO.mulberry32((seed ^ 0x9E3779B9) >>> 0)
      };
      this.state = s;

      this.spawn('player', 'hq', 3, midY);
      this.spawn('player', 'agent', 4, midY);
      this.spawn('rival', 'hq', C.COLS - 4, midY);
      this.spawn('rival', 'agent', C.COLS - 5, midY);

      this.recomputeVision();
      this.log('Operation commenced. Build your network of evil.', 'sys');
      this.log('Reach ' + C.DOMINATION + ' intel for Global Domination — or raze the rival HQ.', 'sys');
      this.startTurn('player');
      bus.emit('render');
    },

    /* ---------- helpers ---------- */
    tile(x, y) {
      const s = this.state;
      if (!s || x < 0 || y < 0 || x >= C.COLS || y >= C.ROWS) return null;
      return s.map[y][x];
    },
    entityAt(x, y) {
      const s = this.state;
      if (!s) return null;
      for (const e of s.entities) if (e.x === x && e.y === y) return e;
      return null;
    },
    findEntity(id) {
      const s = this.state;
      if (!s) return null;
      return s.entities.find(e => e.id === id) || null;
    },
    bySide(side) {
      return this.state.entities.filter(e => e.side === side);
    },
    kindName(e) {
      if (e.kind === 'hq') return 'Headquarters';
      if (e.kind === 'agent') return 'Field Agent';
      return (C.BUILD[e.kind] || {}).name || e.kind;
    },
    label(e) {
      const who = e.side === 'player' ? 'Your' : 'Rival';
      if (e.kind === 'hq') return who + ' Headquarters';
      return who + ' ' + this.kindName(e);
    },
    res(side) { return this.state.res[side]; },
    apFor(side) {
      if (side === 'player') return C.BASE_AP;
      return (C.DIFFICULTY[this.difficulty] || C.DIFFICULTY.normal).ap;
    },

    spawn(side, kind, x, y) {
      const s = this.state;
      const hp = kind === 'hq' ? C.HQ.hp
        : kind === 'agent' ? C.AGENT_HP
        : (C.BUILD[kind] || {}).hp || 30;
      const e = { id: s.nextId++, side, kind, x, y, hp, maxHp: hp };
      s.entities.push(e);
      return e;
    },

    /* ---------- vision / reach ---------- */
    recomputeVision() {
      const s = this.state;
      if (!s) return;
      for (let y = 0; y < C.ROWS; y++) {
        for (let x = 0; x < C.COLS; x++) s.map[y][x].visP = false;
      }
      for (const e of s.entities) {
        if (e.side !== 'player') continue;
        for (let dy = -C.REVEAL; dy <= C.REVEAL; dy++) {
          for (let dx = -C.REVEAL; dx <= C.REVEAL; dx++) {
            const t = this.tile(e.x + dx, e.y + dy);
            if (t) { t.visP = true; t.knP = true; }
          }
        }
      }
    },

    agentOf(side) {
      return this.state.entities.find(e => e.side === side && e.kind === 'agent') || null;
    },
    passable(x, y) {
      const t = this.tile(x, y);
      if (!t) return false;
      if (!C.TERRAIN[t.t].walk) return false;
      return true;
    },
    freeTile(x, y) {
      return this.passable(x, y) && !this.entityAt(x, y);
    },

    /* BFS of every tile reachable by the player's agent (full paths) */
    computeReach() {
      const s = this.state;
      s.reach = new Map();
      const a = this.agentOf('player');
      if (!a) return;
      const start = K(a.x, a.y);
      const q = [[a.x, a.y]];
      s.reach.set(start, []);
      while (q.length) {
        const [x, y] = q.shift();
        const path = s.reach.get(K(x, y));
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx, ny = y + dy;
            const nk = K(nx, ny);
            if (s.reach.has(nk)) continue;
            if (!this.freeTile(nx, ny)) continue;
            s.reach.set(nk, path.concat([{ x: nx, y: ny }]));
            q.push([nx, ny]);
          }
        }
      }
    },

    /* ---------- logging / feedback ---------- */
    log(msg, cls) {
      const s = this.state;
      if (!s) return;
      s.log.push({ msg, cls: cls || '', t: s.turn });
      if (s.log.length > 80) s.log.shift();
      bus.emit('log', s.log[s.log.length - 1]);
    },
    float(e, text, cls) {
      bus.emit('float', { x: e.x, y: e.y, text, cls: cls || 'up' });
    },
    toast(msg) {
      bus.emit('toast', msg);
    },

    /* ---------- turns ---------- */
    startTurn(side) {
      const s = this.state;
      if (!s || s.over) return;
      s.phase = side;
      const res = this.res(side);
      res.ap = this.apFor(side);
      this.produce(side);
      this.recomputeVision();

      if (res.intel >= C.DOMINATION) { this.victory(side, 'domination'); return; }
      if (side === 'player' && s.turn > C.MAX_TURNS) { this.timeout(); return; }

      this.respawnAgent(side);
      this.computeReach();

      if (side === 'rival') {
        this.log('Rival organization is making its moves…', 'turn');
        bus.emit('render');
        const run = () => {
          if (this.state !== s || s.over || s.phase !== 'rival') return;
          EO.ai.takeTurn();
          this.finishRivalTurn();
        };
        if (EO.env === 'browser') this._aiTimer = setTimeout(run, 520);
        else run();
      } else {
        this.log('Turn ' + s.turn + ' — your move.', 'turn');
        bus.emit('render');
      }
    },

    produce(side) {
      const s = this.state;
      const res = this.res(side);
      const mult = side === 'rival'
        ? (C.DIFFICULTY[this.difficulty] || C.DIFFICULTY.normal).prod
        : 1;
      const icons = { credits: '💰', power: '⚡', intel: '🧠' };
      for (const e of s.entities) {
        if (e.side !== side) continue;
        const def = e.kind === 'hq' ? C.HQ : C.BUILD[e.kind];
        if (!def || !def.prod) continue;
        for (const k in def.prod) {
          const amt = Math.round(def.prod[k] * mult);
          if (!amt) continue;
          res[k] += amt;
          this.float(e, '+' + amt + icons[k], 'up');
        }
      }
    },

    respawnAgent(side) {
      const s = this.state;
      if (this.agentOf(side)) return;
      const hq = s.entities.find(e => e.side === side && e.kind === 'hq');
      if (!hq) return;
      let spot = null;
      outer:
      for (let r = 1; r <= 3 && !spot; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            if (this.freeTile(hq.x + dx, hq.y + dy)) { spot = { x: hq.x + dx, y: hq.y + dy }; break outer; }
          }
        }
      }
      if (!spot) spot = { x: hq.x, y: hq.y }; /* desperate fallback: stack on HQ */
      this.spawn(side, 'agent', spot.x, spot.y);
      this.log((side === 'player' ? 'Your' : 'Rival') + ' field agent resurfaces.', side === 'player' ? 'good' : 'bad');
      this.recomputeVision();
      this.computeReach();
    },

    endTurn() {
      const s = this.state;
      if (!s || s.over || s.phase !== 'player') return false;
      s.mode = null;
      s.sel = null;
      this.fireTurrets('player');
      if (s.over) { bus.emit('render'); return true; }
      this.startTurn('rival');
      return true;
    },

    finishRivalTurn() {
      const s = this.state;
      if (!s || s.over || s.phase !== 'rival') return;
      this.fireTurrets('rival');
      if (s.over) { bus.emit('render'); return; }
      s.turn++;
      this.startTurn('player');
    },

    /* ---------- victory ---------- */
    victory(side, reason) {
      const s = this.state;
      if (!s || s.over) return;
      s.over = { winner: side, reason };
      s.phase = 'over';
      const text = reason === 'domination' ? 'Global Domination achieved — 12 intel hoarded!'
        : reason === 'annihilation' ? 'Enemy headquarters reduced to rubble!'
        : reason === 'timeout' ? 'Superior position at the turn limit.'
        : 'Victory by special directive.';
      this.log((side === 'player' ? 'VICTORY — ' : 'DEFEAT — ') + text, side === 'player' ? 'good' : 'bad');
      bus.emit('gameover', s.over);
      bus.emit('render');
    },

    timeout() {
      const s = this.state;
      const score = (side) => {
        let v = s.res[side].intel * 10;
        for (const e of s.entities) if (e.side === side) {
          v += e.kind === 'hq' ? e.hp : e.kind === 'agent' ? 5 : 15;
        }
        return v;
      };
      const p = score('player'), r = score('rival');
      if (p === r) {
        s.over = { winner: null, reason: 'timeout' };
        s.phase = 'over';
        this.log('Draw — both organizations equally menacing.', 'sys');
        bus.emit('gameover', s.over);
      } else {
        this.victory(p > r ? 'player' : 'rival', 'timeout');
      }
    },

    /* ---------- building ---------- */
    influenceSide(x, y, ignoreEnemyAgent) {
      const s = this.state;
      let p = false, r = false;
      for (const e of s.entities) {
        if (e.kind === 'agent' && ignoreEnemyAgent) { /* not used */ }
        if (cheb(e.x, e.y, x, y) > C.INFLUENCE) continue;
        if (e.side === 'player') p = true; else r = true;
      }
      if (p && r) return 'contested';
      return p ? 'player' : r ? 'rival' : null;
    },

    canBuild(side, x, y, type) {
      const s = this.state;
      const t = this.tile(x, y);
      if (!t) return { ok: false, reason: 'Off the map.' };
      const def = C.BUILD[type];
      if (!def) return { ok: false, reason: 'Unknown structure.' };
      if (!C.TERRAIN[t.t].build) return { ok: false, reason: C.TERRAIN[t.t].name + ' cannot hold a structure.' };
      if (this.entityAt(x, y)) return { ok: false, reason: 'Tile already occupied.' };
      if (side === 'player') {
        if (!t.knP) return { ok: false, reason: 'Unexplored territory.' };
        if (!t.visP) return { ok: false, reason: 'Not currently in view.' };
      }
      const own = this.entitiesWithin(side, x, y, C.INFLUENCE);
      if (!own) return { ok: false, reason: 'Outside your influence — expand with your agent.' };
      const foe = this.entitiesWithin(side === 'player' ? 'rival' : 'player', x, y, C.INFLUENCE);
      if (foe) return { ok: false, reason: 'Contested by rival influence.' };
      return { ok: true, reason: '' };
    },

    entitiesWithin(side, x, y, rad) {
      for (const e of this.state.entities) {
        if (e.side !== side) continue;
        if (cheb(e.x, e.y, x, y) <= rad) return e;
      }
      return null;
    },

    canAfford(side, type) {
      const def = C.BUILD[type];
      const res = this.res(side);
      if (res.credits < def.cost.credits) return { ok: false, reason: 'Need ' + def.cost.credits + '💰 (have ' + res.credits + ').' };
      if (res.power < def.cost.power) return { ok: false, reason: 'Need ' + def.cost.power + '⚡ (have ' + res.power + ').' };
      return { ok: true, reason: '' };
    },

    tryBuild(side, x, y, type) {
      const s = this.state;
      if (!s || s.over) return false;
      if (side === 'player' && s.phase !== 'player') return false;
      const res = this.res(side);
      const def = C.BUILD[type];
      if (!res.unlocked[type] && def.unlock > 0) {
        if (side === 'player') this.toast('Locked — spend ' + def.unlock + '🧠 to unlock ' + def.name + '.');
        return false;
      }
      if (res.ap < def.ap) {
        if (side === 'player') this.toast('Not enough actions (' + def.ap + ' AP needed).');
        return false;
      }
      const place = this.canBuild(side, x, y, type);
      if (!place.ok) { if (side === 'player') this.toast(place.reason); return false; }
      const money = this.canAfford(side, type);
      if (!money.ok) { if (side === 'player') this.toast(money.reason); return false; }

      res.credits -= def.cost.credits;
      res.power -= def.cost.power;
      res.ap -= def.ap;
      const e = this.spawn(side, type, x, y);
      s.stats.built += side === 'player' ? 1 : 0;
      this.float(e, '-' + def.cost.credits + '💰', 'cost');
      this.log((side === 'player' ? 'Constructed ' : 'Rival built ') + def.name + '.', side === 'player' ? 'good' : 'bad');
      this.recomputeVision();
      this.computeReach();
      bus.emit('render');
      return true;
    },

    unlock(side, key) {
      const s = this.state;
      if (!s || s.over) return false;
      if (side === 'player' && s.phase !== 'player') return false;
      const res = this.res(side);
      if (res.unlocked[key]) return false;
      const cost = C.UNLOCK_COST[key];
      if (res.intel < cost) {
        if (side === 'player') this.toast('Need ' + cost + '🧠 to unlock ' + C.BUILD[key].name + '.');
        return false;
      }
      if (res.ap < 1) {
        if (side === 'player') this.toast('No actions left this turn.');
        return false;
      }
      res.intel -= cost;
      res.ap -= 1;
      res.unlocked[key] = true;
      this.log((side === 'player' ? 'Researched ' : 'Rival researched ') + C.BUILD[key].name + ' (−' + cost + '🧠).', side === 'player' ? 'good' : 'bad');
      bus.emit('render');
      return true;
    },

    /* ---------- agent movement & combat ---------- */
    selectAgent() {
      const s = this.state;
      if (!s || s.over || s.phase !== 'player') return false;
      if (!this.agentOf('player')) { this.toast('Your agent is off the field.'); return false; }
      s.sel = s.sel === 'agent' ? null : 'agent';
      if (s.sel) s.mode = null;
      bus.emit('render');
      return true;
    },

    movePlayerTo(x, y) {
      const s = this.state;
      if (!s || s.over || s.phase !== 'player') return false;
      const a = this.agentOf('player');
      if (!a) return false;
      const path = s.reach.get(K(x, y));
      if (!path) return false;
      let steps = 0;
      let px = a.x, py = a.y;
      for (const p of path) {
        if (steps >= s.res.player.ap) break;
        if (this.entityAt(p.x, p.y)) break;
        px = p.x; py = p.y; steps++;
      }
      if (!steps) return false;
      a.x = px; a.y = py;
      s.res.player.ap -= steps;
      this.recomputeVision();
      this.computeReach();
      bus.emit('render');
      return true;
    },

    /* generic single step (used by AI) */
    moveStep(side, nx, ny) {
      const s = this.state;
      const a = this.agentOf(side);
      const res = this.res(side);
      if (!a || res.ap < 1) return false;
      if (cheb(a.x, a.y, nx, ny) !== 1) return false;
      if (!this.freeTile(nx, ny)) return false;
      a.x = nx; a.y = ny;
      res.ap -= 1;
      if (side === 'player') { this.recomputeVision(); this.computeReach(); }
      bus.emit('render');
      return true;
    },

    agentAttack(side, targetId) {
      const s = this.state;
      if (!s || s.over) return false;
      if (side === 'player' && s.phase !== 'player') return false;
      const a = this.agentOf(side);
      const t = this.findEntity(targetId);
      if (!a || !t || t.side === side) return false;
      if (cheb(a.x, a.y, t.x, t.y) > 1) return false;
      if (this.res(side).ap < 1) {
        if (side === 'player') this.toast('No actions left this turn.');
        return false;
      }
      this.res(side).ap -= 1;
      this.damage(t, C.AGENT_DAMAGE, side, 'agent');
      bus.emit('render');
      return true;
    },

    /* click-to-engage: attack if adjacent, else advance along best path */
    agentAdvanceTo(side, target) {
      const s = this.state;
      const a = this.agentOf(side);
      if (!a || !target || target.side === side) return false;
      if (cheb(a.x, a.y, target.x, target.y) <= 1) return this.agentAttack(side, target.id);

      let best = null;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = target.x + dx, ny = target.y + dy;
          if (!this.freeTile(nx, ny)) continue;
          const path = s.reach.get(K(nx, ny));
          if (!path) continue;
          if (!best || path.length < best.length) best = path;
        }
      }
      if (!best || !best.length) { if (side === 'player') this.toast('No path to that target.'); return false; }
      const moved = this.movePlayerTo(best[best.length - 1].x, best[best.length - 1].y);
      if (!moved) { if (side === 'player') this.toast('Could not reach the target.'); return false; }
      const a2 = this.agentOf(side);
      if (a2 && cheb(a2.x, a2.y, target.x, target.y) <= 1 && this.res(side).ap >= 1) {
        this.agentAttack(side, target.id);
      }
      return true;
    },

    /* ---------- damage & turrets ---------- */
    damage(target, amount, bySide, src) {
      const s = this.state;
      if (!s || s.over || target.hp <= 0) return;
      target.hp -= amount;
      if (bySide === 'player') s.stats.damage += amount;
      this.float(target, '−' + amount, 'bad');
      bus.emit('hit', { x: target.x, y: target.y, strong: target.kind === 'hq' });
      const srcName = src === 'turret' ? 'tower fire' : 'agent strike';
      this.log(this.label(target) + ' takes ' + amount + ' (' + srcName + ').',
        bySide === 'player' ? 'good' : 'bad');
      if (target.hp <= 0) {
        const i = s.entities.indexOf(target);
        if (i >= 0) s.entities.splice(i, 1);
        if (target.kind === 'hq') {
          this.log(this.label(target) + ' destroyed!', bySide === 'player' ? 'good' : 'bad');
          this.victory(bySide, 'annihilation');
          return;
        }
        if (target.kind === 'agent') {
          this.log(this.label(target) + ' eliminated.', bySide === 'player' ? 'good' : 'bad');
        } else {
          s.stats.destroyed += bySide === 'player' ? 1 : 0;
          this.log(this.label(target) + ' destroyed.', bySide === 'player' ? 'good' : 'bad');
        }
        this.recomputeVision();
        this.computeReach();
      }
    },

    visibleFor(side, e) {
      if (side === 'rival') return true;           /* the AI sees everything */
      const t = this.tile(e.x, e.y);
      return !!(t && t.visP);
    },

    fireTurrets(side) {
      const s = this.state;
      if (!s || s.over) return;
      const turrets = s.entities.filter(e => e.side === side && e.kind === 'turret');
      for (const tu of turrets) {
        const range = C.TURRET_RANGE;
        const targets = s.entities.filter(e => {
          if (e.side === side || e.hp <= 0) return false;
          if (cheb(tu.x, tu.y, e.x, e.y) > range) return false;
          return this.visibleFor(side, e);
        });
        if (!targets.length) continue;
        targets.sort((a, b) => {
          const pa = a.kind === 'agent' ? 0 : a.kind === 'hq' ? 1 : 2;
          const pb = b.kind === 'agent' ? 0 : b.kind === 'hq' ? 1 : 2;
          if (pa !== pb) return pa - pb;
          const da = cheb(tu.x, tu.y, a.x, a.y), db = cheb(tu.x, tu.y, b.x, b.y);
          return da - db || a.id - b.id;
        });
        this.damage(targets[0], C.TURRET_DAMAGE, side, 'turret');
        if (s.over) return;
      }
    },

    /* ---------- convenience for playtests ---------- */
    give(side, what) {
      const res = this.res(side);
      for (const k in what) if (k in res) res[k] += what[k];
      bus.emit('render');
    },
    status() {
      const s = this.state;
      if (!s) return { state: 'no-game' };
      const pack = (side) => ({
        credits: s.res[side].credits, power: s.res[side].power,
        intel: s.res[side].intel, ap: s.res[side].ap,
        buildings: s.entities.filter(e => e.side === side && e.kind !== 'agent' && e.kind !== 'hq').length,
        hqHp: (s.entities.find(e => e.side === side && e.kind === 'hq') || {}).hp,
        agent: !!this.agentOf(side),
        unlocked: Object.keys(s.res[side].unlocked).filter(k => s.res[side].unlocked[k])
      });
      return {
        seed: s.seed, turn: s.turn, phase: s.phase, over: s.over,
        difficulty: this.difficulty,
        player: pack('player'), rival: pack('rival'),
        stats: s.stats
      };
    }
  };
})();
