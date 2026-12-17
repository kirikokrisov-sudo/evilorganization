/* EVIL ORGANIZATION — map generation */
(function () {
  const C = EO.config;

  /* Chebyshev distance */
  function cheb(ax, ay, bx, by) {
    return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
  }

  function generate(seed) {
    const rng = EO.mulberry32(seed >>> 0);
    const { COLS, ROWS } = C;
    const midY = ROWS >> 1;

    /* 1. random water */
    const map = [];
    for (let y = 0; y < ROWS; y++) {
      const row = [];
      for (let x = 0; x < COLS; x++) {
        row.push({ t: rng() < 0.40 ? 'water' : 'grass', x, y, knP: false, visP: false });
      }
      map.push(row);
    }

    /* 2. cellular-automata smoothing (out of bounds counts as water) */
    const waterCount = (grid, x, y) => {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) { n++; continue; }
          if (grid[ny][nx].t === 'water') n++;
        }
      }
      return n;
    };
    for (let pass = 0; pass < 4; pass++) {
      const next = map.map(r => r.slice());
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const w = waterCount(map, x, y);
          next[y][x].t = (w >= 5) ? 'water' : (w <= 2 ? 'grass' : map[y][x].t);
        }
      }
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) map[y][x].t = next[y][x].t;
    }

    /* 3. water frame around the island */
    for (let x = 0; x < COLS; x++) { map[0][x].t = 'water'; map[ROWS - 1][x].t = 'water'; }
    for (let y = 0; y < ROWS; y++) { map[y][0].t = 'water'; map[y][COLS - 1].t = 'water'; }

    /* 4. decorate land */
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (map[y][x].t === 'water') continue;
        const r = rng();
        if (r < 0.09) map[y][x].t = 'rock';
        else if (r < 0.26) map[y][x].t = 'forest';
      }
    }

    /* 5. clear landing zones for both headquarters */
    const HQ_P = { x: 3, y: midY };
    const HQ_R = { x: COLS - 4, y: midY };
    const clear = (cx, cy, rad) => {
      for (let y = cy - rad; y <= cy + rad; y++) {
        for (let x = cx - rad; x <= cx + rad; x++) {
          if (x > 0 && y > 0 && x < COLS - 1 && y < ROWS - 1) map[y][x].t = 'grass';
        }
      }
    };
    clear(HQ_P.x, HQ_P.y, 2);
    clear(HQ_R.x, HQ_R.y, 2);

    /* 6. guarantee connectivity between the two bases */
    if (!connected(map, HQ_P, HQ_R)) {
      /* winding land bridge */
      for (let x = HQ_P.x; x <= HQ_R.x; x++) {
        const y = Math.round(HQ_P.y + Math.sin((x - HQ_P.x) / 2.4) * 2.2);
        if (x > 0 && y > 0 && x < COLS - 1 && y < ROWS - 1) map[y][x].t = 'grass';
      }
      if (!connected(map, HQ_P, HQ_R)) {
        /* brute force: straight road */
        for (let x = HQ_P.x; x <= HQ_R.x; x++) map[HQ_P.y][x].t = 'grass';
      }
    }

    return map;
  }

  function connected(map, from, to) {
    const { COLS, ROWS } = C;
    const seen = new Uint8Array(COLS * ROWS);
    const q = [[from.x, from.y]];
    seen[from.y * COLS + from.x] = 1;
    while (q.length) {
      const [x, y] = q.pop();
      if (x === to.x && y === to.y) return true;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
          const i = ny * COLS + nx;
          if (seen[i]) continue;
          if (!EO.config.TERRAIN[map[ny][nx].t].walk) continue;
          seen[i] = 1;
          q.push([nx, ny]);
        }
      }
    }
    return false;
  }

  EO.map = { generate, cheb };
})();
