/* EVIL ORGANIZATION — playtest / debug API
 *
 * In-game: press ` to toggle the console panel.
 * In devtools: EO.pt.<fn>(...)  e.g. EO.pt.giveIntel(10), EO.pt.reveal(), EO.pt.autoplay(10)
 * In node:    EO.env === 'node' — the same API runs without a DOM (see test/smoke.js).
 */
(function () {
  const g = () => EO.game;
  const s = () => EO.game.state;

  const pt = EO.pt = {

    /* --- information --- */
    reveal() {
      const st = s(); if (!st) return;
      for (const row of st.map) for (const t of row) { t.knP = true; t.visP = true; }
      EO.bus.emit('render');
      console.log('[pt] map revealed');
    },
    status() {
      const out = EO.game.status();
      console.table ? console.table(out) : console.log(out);
      console.log('[pt]', JSON.stringify(out));
      return out;
    },

    /* --- resources & actions --- */
    giveCredits(n = 500) { EO.game.give('player', { credits: n }); },
    givePower(n = 200) { EO.game.give('player', { power: n }); },
    giveIntel(n = 10) { EO.game.give('player', { intel: n }); },
    give(n = { credits: 500, power: 200, intel: 10 }) { EO.game.give('player', n); },
    giveAp(n = 4) { const st = s(); if (st) { st.res.player.ap += n; EO.bus.emit('render'); } },
    unlockAll() {
      const st = s(); if (!st) return;
      st.res.player.unlocked.lab = true;
      st.res.player.unlocked.turret = true;
      EO.game.log('[pt] all structures unlocked', 'sys');
      EO.bus.emit('render');
    },
    setDifficulty(d) {
      if (!EO.config.DIFFICULTY[d]) { console.warn('[pt] unknown difficulty', d); return; }
      EO.game.difficulty = d;
      EO.bus.emit('render');
      console.log('[pt] difficulty →', d);
    },
    cycleDifficulty() {
      const order = ['easy', 'normal', 'hard'];
      const i = order.indexOf(EO.game.difficulty);
      pt.setDifficulty(order[(i + 1) % order.length]);
    },

    /* --- time --- */
    endTurn() { EO.game.endTurn(); },
    autoplay(n = 5, delay = 450) {
      const st = s(); if (!st || st.over) return;
      console.log('[pt] autoplay', n, 'turns');
      if (EO.env === 'node') {
        let i = 0;
        while (i < n && !s().over && s().phase === 'player') { EO.game.endTurn(); i++; }
        return;
      }
      let left = n;
      const step = () => {
        const cur = s();
        if (!cur || cur.over || left <= 0) { console.log('[pt] autoplay done —', pt.status().turn, 'turns, over:', !!cur.over); return; }
        if (cur.phase === 'rival') { setTimeout(step, 180); return; }
        if (cur.phase === 'player') { EO.game.endTurn(); left--; }
        setTimeout(step, delay);
      };
      step();
    },

    /* --- world manipulation --- */
    damageRivalHQ(n = 30) {
      const st = s(); if (!st) return;
      const hq = st.entities.find(e => e.side === 'rival' && e.kind === 'hq');
      if (!hq) return;
      EO.game.damage(hq, n, 'player', 'agent');
      EO.bus.emit('render');
    },
    damageHQ(n = 30) {
      const st = s(); if (!st) return;
      const hq = st.entities.find(e => e.side === 'player' && e.kind === 'hq');
      if (!hq) return;
      EO.game.damage(hq, n, 'rival', 'agent');
      EO.bus.emit('render');
    },
    spawnRivalAgent() {
      const st = s(); if (!st) return;
      const hq = st.entities.find(e => e.side === 'player' && e.kind === 'hq');
      if (!hq) return;
      for (let r = 2; r <= 4; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = hq.x + dx, y = hq.y + dy;
            if (EO.game.freeTile(x, y)) {
              const e = EO.game.spawn('rival', 'agent', x, y);
              EO.game.log('[pt] rival agent inserted at (' + x + ',' + y + ')', 'bad');
              EO.bus.emit('render');
              return e;
            }
          }
        }
      }
    },
    spawnEnemy(kind = 'turret', x = null, y = null) {
      const st = s(); if (!st) return;
      if (x == null || y == null) {
        const hq = st.entities.find(e => e.side === 'player' && e.kind === 'hq');
        x = hq.x + 4; y = hq.y;
      }
      const e = EO.game.spawn('rival', kind, x, y);
      EO.game.recomputeVision();
      EO.bus.emit('render');
      return e;
    },

    /* --- direct actions (scriptable) --- */
    build(x, y, type = 'factory') { return EO.game.tryBuild('player', x, y, type); },
    move(x, y) { return EO.game.movePlayerTo(x, y); },

    /* --- outcomes --- */
    win(reason = 'debug') { EO.game.victory('player', reason); },
    lose(reason = 'debug') { EO.game.victory('rival', reason); },

    /* --- maps --- */
    reset(seed) {
      const st = seed == null ? (Math.random() * 1e9 | 0) : seed;
      document.getElementById('overlay-start').classList.add('hidden');
      document.getElementById('overlay-end').classList.add('hidden');
      EO.game.init(st);
      console.log('[pt] new game, seed', st);
    },
    seed(n) { pt._nextSeed = n; console.log('[pt] next seed =', n, '(call EO.pt.reset() to use it)'); },
    seededReset() { pt.reset(pt._nextSeed != null ? pt._nextSeed : (Math.random() * 1e9 | 0)); }
  };
})();
