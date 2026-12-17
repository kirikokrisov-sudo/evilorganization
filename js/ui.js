/* EVIL ORGANIZATION — DOM rendering & interaction */
(function () {
  const C = EO.config;
  const bus = EO.bus;
  const cheb = EO.map.cheb;
  const $ = (sel) => document.querySelector(sel);

  const TYPES = ['factory', 'reactor', 'lab', 'turret'];
  const TRANSIENT = new Set(['hit']);

  const ui = EO.ui = {
    hover: null,
    _logLen: -1,
    _palette: []
  };

  /* ---------- grid construction ---------- */
  const gridEl = $('#grid');
  const tileEls = [];

  function buildGrid() {
    gridEl.innerHTML = '';
    tileEls.length = 0;
    for (let y = 0; y < C.ROWS; y++) {
      for (let x = 0; x < C.COLS; x++) {
        const d = document.createElement('div');
        d.className = 'tile fog';
        d.dataset.x = x;
        d.dataset.y = y;
        d.innerHTML = '<span class="icon"></span><span class="hp"><i></i></span><span class="fx"></span>';
        gridEl.appendChild(d);
        tileEls.push(d);
      }
    }
  }
  const tileEl = (x, y) => tileEls[y * C.COLS + x];

  function buildPalette() {
    const wrap = $('#build-palette');
    wrap.innerHTML = '';
    ui._palette = [];
    for (const type of TYPES) {
      const def = C.BUILD[type];
      const b = document.createElement('button');
      b.className = 'build-btn';
      b.dataset.type = type;
      b.title = def.desc;
      b.innerHTML =
        '<span class="ico">' + def.icon + '</span>' +
        '<span class="nm">' + def.name + '</span>' +
        '<span class="meta"></span>';
      b.addEventListener('click', () => onPalette(type));
      wrap.appendChild(b);
      ui._palette.push(b);
    }
  }

  function onPalette(type) {
    const g = EO.game, s = g.state;
    if (!s || s.over) return;
    if (s.phase !== 'player') { g.toast('The rival is operating — hold.'); return; }
    const def = C.BUILD[type];
    const res = s.res.player;
    if (!res.unlocked[type] && def.unlock > 0) {
      if (g.unlock('player', type)) g.toast(def.name + ' unlocked. Build away.');
      return;
    }
    s.sel = null;
    s.mode = (s.mode && s.mode.type === type) ? null : { type };
    render();
  }

  /* ---------- income helpers ---------- */
  function incomeOf(side) {
    const s = EO.game.state;
    const out = { credits: 0, power: 0, intel: 0 };
    for (const e of s.entities) {
      if (e.side !== side) continue;
      const def = e.kind === 'hq' ? C.HQ : C.BUILD[e.kind];
      if (!def || !def.prod) continue;
      for (const k in def.prod) out[k] += def.prod[k];
    }
    return out;
  }

  /* ---------- rendering ---------- */
  function render() {
    const g = EO.game, s = g.state;
    if (!s) return;

    /* --- tiles --- */
    const agentP = g.agentOf('player');
    const selAgent = s.sel === 'agent' && agentP;
    const ap = s.res.player.ap;

    for (let y = 0; y < C.ROWS; y++) {
      for (let x = 0; x < C.COLS; x++) {
        const el = tileEls[y * C.COLS + x];
        const t = s.map[y][x];
        const e = g.entityAt(x, y);

        /* preserve transient animation classes across re-renders */
        const keep = [];
        for (const c of el.classList) if (TRANSIENT.has(c)) keep.push(c);

        let cls = 'tile ' + C.TERRAIN[t.t].cls;
        if (!t.knP) {
          cls += ' fog';
        } else {
          if (!t.visP) cls += ' dim';
          /* influence */
          const pInf = !!g.entitiesWithin('player', x, y, C.INFLUENCE);
          const rInf = !!g.entitiesWithin('rival', x, y, C.INFLUENCE);
          if (pInf) cls += ' inf-p';
          if (rInf && t.visP) cls += ' inf-r';
          /* entities (rival only if currently visible) */
          if (e && (e.side === 'player' || t.visP)) {
            cls += e.side === 'player' ? ' side-p' : ' side-r';
            if (e.kind === 'hq') cls += ' is-hq';
            if (e.kind === 'agent') cls += ' is-agent';
            if (e.hp < e.maxHp) cls += ' hurt';
          }
        }

        /* interaction states */
        const key = y * C.COLS + x;
        if (selAgent && e && e.side === 'player' && e.kind === 'agent') cls += ' sel';
        if (selAgent && t.knP && !e) {
          const path = s.reach.get(key);
          if (path && path.length <= ap) cls += ' reach';
        }
        if (selAgent && e && e.side === 'rival' && cheb(agentP.x, agentP.y, x, y) <= 1) cls += ' atk';

        if (s.mode && s.mode.type) {
          if (t.knP) {
            const ok = g.canBuild('player', x, y, s.mode.type).ok &&
                       g.canAfford('player', s.mode.type).ok &&
                       s.res.player.ap >= C.BUILD[s.mode.type].ap;
            cls += ok ? ' bvalid' : ' bblocked';
          }
        }

        if (keep.length) cls += ' ' + keep.join(' ');
        el.className = cls;

        /* content */
        const icon = el.firstChild;
        let iconText = '';
        if (e && (e.side === 'player' || t.visP)) {
          iconText = iconFor(e);
        }
        if (icon.textContent !== iconText) icon.textContent = iconText;

        const hpBar = el.querySelector('.hp i');
        const hpPct = e ? Math.max(0, Math.round(e.hp / e.maxHp * 100)) : 100;
        if (hpBar.style.width !== hpPct + '%') hpBar.style.width = hpPct + '%';
      }
    }

    /* turret range preview (needs tiles marked after main pass) */
    if (ui.hover) {
      const he = g.entityAt(ui.hover.x, ui.hover.y);
      if (he && he.side === 'player' && he.kind === 'turret' && he.hp > 0) {
        const r = C.TURRET_RANGE;
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const el = tileEl(he.x + dx, he.y + dy);
            if (el && !el.classList.contains('fog')) el.classList.add('rng');
          }
        }
      }
    }

    /* --- HUD --- */
    const inc = incomeOf('player');
    setRes('res-credits', '💰', s.res.player.credits, '+' + inc.credits);
    setRes('res-power', '⚡', s.res.player.power, '+' + inc.power);
    setRes('res-intel', '🧠', s.res.player.intel, '+' + inc.intel);
    $('#res-intel').classList.toggle('low', s.res.player.intel >= C.DOMINATION - 3);

    $('#turn-label').textContent = 'Turn ' + Math.min(s.turn, C.MAX_TURNS) + ' / ' + C.MAX_TURNS;

    const maxAp = g.apFor('player');
    const pips = $('#ap-pips');
    if (pips.childElementCount !== maxAp) {
      pips.innerHTML = '';
      for (let i = 0; i < maxAp; i++) {
        const p = document.createElement('span');
        p.className = 'pip';
        pips.appendChild(p);
      }
    }
    [...pips.children].forEach((p, i) => p.classList.toggle('on', i < s.res.player.ap));

    $('#diff-badge').textContent = (C.DIFFICULTY[g.difficulty] || C.DIFFICULTY.normal).label;

    const endBtn = $('#btn-end');
    endBtn.disabled = s.phase !== 'player' || !!s.over;
    endBtn.textContent = s.over ? 'Game over' : s.phase === 'rival' ? 'Rival thinking…' : 'End Turn ⏎';

    /* --- palette --- */
    const res = s.res.player;
    for (const b of ui._palette) {
      const type = b.dataset.type;
      const def = C.BUILD[type];
      const locked = !res.unlocked[type] && def.unlock > 0;
      const afford = g.canAfford('player', type).ok;
      b.classList.toggle('locked', locked);
      b.classList.toggle('active', !!(s.mode && s.mode.type === type));
      b.classList.toggle('disabled', !locked && (!afford || res.ap < def.ap || s.phase !== 'player'));
      const meta = b.querySelector('.meta');
      let text;
      if (locked) {
        text = '🔒 ' + C.UNLOCK_COST[type] + '🧠 · 1 AP' + (res.intel >= C.UNLOCK_COST[type] ? ' — ready!' : '');
      } else {
        const cost = '💰' + def.cost.credits + (def.cost.power ? ' ⚡' + def.cost.power : '');
        const prod = def.prod.credits ? '+' + def.prod.credits + '💰/t'
          : def.prod.power ? '+' + def.prod.power + '⚡/t'
          : def.prod.intel ? '+' + def.prod.intel + '🧠/t'
          : '🗼 range ' + C.TURRET_RANGE;
        text = cost + ' · ' + def.ap + ' AP · ' + prod;
      }
      if (meta.textContent !== text) meta.textContent = text;
    }

    /* --- objectives --- */
    renderObjectives();

    /* --- inspector & selection --- */
    if (ui.hover) $('#inspector').innerHTML = inspect(ui.hover.x, ui.hover.y);
    $('#sel-info').innerHTML = selInfo();

    /* --- hint --- */
    $('#hint').innerHTML = hintText();

    /* --- log --- */
    if (ui._logLen !== s.log.length) {
      ui._logLen = s.log.length;
      const logEl = $('#log');
      logEl.innerHTML = '';
      for (let i = s.log.length - 1; i >= 0; i--) {
        const entry = s.log[i];
        const d = document.createElement('div');
        d.className = 'log-e ' + (entry.cls || '');
        d.innerHTML = '<span class="tn">T' + entry.t + '</span>' + escapeHtml(entry.msg);
        logEl.appendChild(d);
      }
    }
  }

  function iconFor(e) {
    if (e.kind === 'hq') return e.side === 'player' ? C.HQ.icon : C.HQ.rivalIcon;
    if (e.kind === 'agent') return e.side === 'player' ? '🕵️' : '🤵';
    return (C.BUILD[e.kind] || {}).icon || '?';
  }

  function setRes(id, icon, val, delta) {
    const el = $('#' + id);
    const html = icon + ' ' + val + ' <i>' + delta + '</i>';
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function renderObjectives() {
    const g = EO.game, s = g.state;
    const pRes = s.res.player, rRes = s.res.rival;
    const pHq = s.entities.find(e => e.side === 'player' && e.kind === 'hq');
    const rHq = s.entities.find(e => e.side === 'rival' && e.kind === 'hq');
    const pHp = pHq ? pHq.hp : 0, rHp = rHq ? rHq.hp : 0;
    const pB = s.entities.filter(e => e.side === 'player' && e.kind !== 'hq' && e.kind !== 'agent').length;
    const rB = s.entities.filter(e => e.side === 'rival' && e.kind !== 'hq' && e.kind !== 'agent').length;
    const pct = (v) => Math.min(100, Math.round(v / C.DOMINATION * 100));

    const html =
      bar('Your Domination', pRes.intel + '/' + C.DOMINATION, 'p', pct(pRes.intel)) +
      bar('Rival Domination', rRes.intel + '/' + C.DOMINATION, 'r', pct(rRes.intel)) +
      '<div class="divider"></div>' +
      bar('Your HQ', pHp + '/' + C.HQ.hp, 'g', pHp / C.HQ.hp * 100) +
      bar('Rival HQ', rHp + '/' + C.HQ.hp, 'r', rHp / C.HQ.hp * 100) +
      '<div class="divider"></div>' +
      '<div class="obj-row"><span class="lbl">Structures</span><span class="val">' + pB + ' — ' + rB + '</span></div>' +
      '<div class="obj-row"><span class="lbl">Your actions</span><span class="val">' + pRes.ap + ' AP</span></div>' +
      '<div class="obj-row"><span class="lbl">Turn limit</span><span class="val">' + Math.min(s.turn, C.MAX_TURNS) + '/' + C.MAX_TURNS + '</span></div>';
    $('#objectives').innerHTML = html;
  }

  function bar(label, val, cls, pct) {
    return '<div class="bar-label"><span>' + label + '</span><span>' + val + '</span></div>' +
      '<div class="bar ' + cls + '"><i style="width:' + Math.max(0, Math.min(100, pct)) + '%"></i></div>';
  }

  function inspect(x, y) {
    const g = EO.game, s = g.state;
    const t = g.tile(x, y);
    if (!t) return '—';
    if (!t.knP) return '<b>(' + x + ',' + y + ')</b><br>Unexplored. Send your🕵️ agent.';
    let html = '<b>' + C.TERRAIN[t.t].name + '</b> <span class="tag n">(' + x + ',' + y + ')</span><br>';
    const inf = g.influenceSide(x, y);
    html += inf === 'player' ? '<span class="tag p">your influence</span>'
      : inf === 'rival' ? '<span class="tag r">rival influence</span>'
      : inf === 'contested' ? '<span class="tag r">contested</span>'
      : '<span class="tag n">neutral</span>';
    const e = g.entityAt(x, y);
    if (e && (e.side === 'player' || t.visP)) {
      html += '<br><b>' + g.label(e) + '</b> — ' + e.hp + '/' + e.maxHp + ' HP';
      if (e.kind === 'turret') html += '<br>Range ' + C.TURRET_RANGE + ', ' + C.TURRET_DAMAGE + ' dmg/turn.';
      if (e.kind === 'agent') html += '<br>1 AP per step. Attacks adjacent enemies for ' + C.AGENT_DAMAGE + '.';
    } else if (!t.visP) {
      html += '<br>Out of view (memory only).';
    } else {
      html += '<br>Empty.';
    }
    if (e && e.side === 'player' && s.mode && s.mode.type) html += '<br><i>Occupied — pick another tile.</i>';
    return html;
  }

  function selInfo() {
    const g = EO.game, s = g.state;
    if (s.sel !== 'agent') return 'Nothing selected.<br>Click your🕵️ agent to select it.';
    const a = g.agentOf('player');
    if (!a) return 'Agent KIA — respawning at HQ next turn.';
    const reachable = [...s.reach.values()].filter(p => p.length > 0 && p.length <= s.res.player.ap).length;
    return '<b>🕵️ Field Agent</b><br>HP ' + a.hp + '/' + a.maxHp +
      ' · AP ' + s.res.player.ap + '<br>' + reachable + ' tiles reachable · click to move or engage.';
  }

  function hintText() {
    const s = EO.game.state;
    if (s.over) return 'Operation concluded.';
    if (s.phase === 'rival') return '<b style="color:#ff4d6d">Rival turn</b> — OmniSynth is making its moves…';
    if (s.mode && s.mode.type) {
      const def = C.BUILD[s.mode.type];
      return 'Placing <b>' + def.name + '</b> — click a <span style="color:#7cfc9a">green</span> tile. <i>Esc / right-click to cancel.</i>';
    }
    if (s.sel === 'agent') {
      return 'Agent selected — click a <span style="color:#7cfc9a">green</span> tile to move (1 AP/step) or click an enemy to engage.';
    }
    return 'Select a build order, then click a highlighted tile. Click your 🕵️ to move or fight.';
  }

  /* ---------- input ---------- */
  function cancelModes() {
    const s = EO.game.state;
    if (!s) return;
    s.mode = null;
    s.sel = null;
    render();
  }

  function onTileClick(x, y) {
    const g = EO.game, s = g.state;
    if (!s || s.over) return;
    if (s.phase !== 'player') { g.toast('The rival is operating — hold.'); return; }

    if (s.mode && s.mode.type) {
      g.tryBuild('player', x, y, s.mode.type);
      return;
    }

    const ent = g.entityAt(x, y);

    if (s.sel === 'agent') {
      if (ent && ent.side === 'player' && ent.kind === 'agent') { g.selectAgent(); return; }
      if (ent && ent.side === 'rival') { g.agentAdvanceTo('player', ent); return; }
      if (ent && ent.side === 'player') { s.sel = null; render(); return; }
      if (g.movePlayerTo(x, y)) return;
      if (!g.passable(x, y)) return;
      g.toast('Out of reach this turn.');
      return;
    }

    if (ent && ent.side === 'player' && ent.kind === 'agent') { g.selectAgent(); return; }
  }

  gridEl.addEventListener('click', (ev) => {
    const t = ev.target.closest('.tile');
    if (!t) return;
    onTileClick(+t.dataset.x, +t.dataset.y);
  });
  gridEl.addEventListener('mouseover', (ev) => {
    const t = ev.target.closest('.tile');
    if (!t) return;
    const x = +t.dataset.x, y = +t.dataset.y;
    if (!ui.hover || ui.hover.x !== x || ui.hover.y !== y) {
      ui.hover = { x, y };
      render();
    }
  });
  gridEl.addEventListener('mouseleave', () => { ui.hover = null; render(); });
  gridEl.addEventListener('contextmenu', (ev) => { ev.preventDefault(); cancelModes(); });

  $('#btn-end').addEventListener('click', () => EO.game.endTurn());

  document.addEventListener('keydown', (ev) => {
    if (ev.target && ev.target.tagName === 'INPUT') return;
    if (!$('#overlay-start').classList.contains('hidden')) return;
    const s = EO.game.state;
    if (ev.key === '`') { toggleDebug(); return; }
    if (!s || s.over) return;
    if (ev.key === 'Escape') { cancelModes(); return; }
    if (ev.key === 'e' || ev.key === 'E' || ev.key === 'Enter') {
      if (s.phase === 'player') EO.game.endTurn();
      return;
    }
    if (ev.key === 'm' || ev.key === 'M') { EO.game.selectAgent(); return; }
    if (ev.key >= '1' && ev.key <= '4') {
      onPalette(TYPES[+ev.key - 1]);
    }
  });

  /* ---------- toasts / floats / hits ---------- */
  bus.on('toast', (msg) => {
    const wrap = $('#toast-wrap');
    const d = document.createElement('div');
    d.className = 'toast';
    d.textContent = msg;
    wrap.appendChild(d);
    setTimeout(() => d.classList.add('out'), 1600);
    setTimeout(() => d.remove(), 2000);
    while (wrap.children.length > 3) wrap.firstChild.remove();
  });

  bus.on('float', ({ x, y, text, cls }) => {
    const el = tileEl(x, y);
    if (!el) return;
    const f = document.createElement('span');
    f.className = 'floater ' + (cls || 'up');
    f.textContent = text;
    el.querySelector('.fx').appendChild(f);
    setTimeout(() => f.remove(), 1000);
  });

  bus.on('hit', ({ x, y, strong }) => {
    const el = tileEl(x, y);
    if (el) {
      el.classList.remove('hit');
      void el.offsetWidth;           /* restart animation */
      el.classList.add('hit');
      setTimeout(() => el.classList.remove('hit'), 420);
    }
    if (strong) {
      gridEl.classList.remove('shake');
      void gridEl.offsetWidth;
      gridEl.classList.add('shake');
      setTimeout(() => gridEl.classList.remove('shake'), 360);
    }
  });

  bus.on('render', render);

  /* ---------- overlays ---------- */
  function readDifficulty() {
    const checked = document.querySelector('input[name="diff"]:checked');
    return checked ? checked.value : 'normal';
  }

  $('#btn-start').addEventListener('click', () => {
    const seedRaw = $('#seed-input').value.trim();
    let seed;
    if (seedRaw) {
      seed = /^\d+$/.test(seedRaw) ? parseInt(seedRaw, 10) : hashSeed(seedRaw);
    } else {
      seed = (Math.random() * 1e9) | 0;
    }
    EO.game.difficulty = readDifficulty();
    $('#overlay-start').classList.add('hidden');
    $('#overlay-end').classList.add('hidden');
    EO.game.init(seed);
  });

  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function showEnd(over) {
    const s = EO.game.state;
    const win = over.winner === 'player';
    const draw = over.winner == null;
    $('#end-title').textContent = draw ? 'STALEMATE' : win ? 'VICTORY' : 'DEFEAT';
    $('#end-title').style.filter = draw ? 'grayscale(.6)' : win ? 'none' : 'hue-rotate(140deg) saturate(1.4)';
    $('#end-kicker').textContent = draw ? 'MUTUALLY DETERRING' : win ? 'THE WORLD TREMBLES' : 'THEY LAUGHED EVILLY';
    const reasons = {
      domination: 'Global Domination — 12 intel hoarded while the world slept.',
      annihilation: 'The enemy headquarters is rubble. Their empire is yours.',
      timeout: 'At the turn limit, your organization held the stronger position.',
      debug: 'Victory declared by the playtest console.'
    };
    $('#end-reason').textContent = reasons[over.reason] || 'Operation concluded.';
    $('#end-stats').innerHTML =
      stat(s.turn > C.MAX_TURNS ? C.MAX_TURNS : s.turn, 'Turns') +
      stat(s.stats.built, 'Built') +
      stat(s.stats.destroyed, 'Razed') +
      stat(s.stats.damage, 'Damage') +
      stat(s.res.player.intel, 'Intel') +
      stat('#' + s.seed, 'Seed');
    $('#overlay-end').classList.remove('hidden');
  }

  function stat(v, k) {
    return '<div class="stat"><div class="v">' + v + '</div><div class="k">' + k + '</div></div>';
  }

  bus.on('gameover', showEnd);

  $('#btn-again').addEventListener('click', () => {
    $('#overlay-end').classList.add('hidden');
    EO.game.init((Math.random() * 1e9) | 0);
  });
  $('#btn-replay').addEventListener('click', () => {
    const seed = EO.game.state ? EO.game.state.seed : (Math.random() * 1e9) | 0;
    $('#overlay-end').classList.add('hidden');
    EO.game.init(seed);
  });

  /* ---------- debug console ---------- */
  function toggleDebug() {
    $('#debug').classList.toggle('hidden');
  }
  $('#dbg-close').addEventListener('click', toggleDebug);
  document.querySelectorAll('#debug [data-act]').forEach((b) => {
    b.addEventListener('click', () => {
      const fn = EO.pt && EO.pt[b.dataset.act];
      if (fn) fn();
    });
  });

  /* ---------- boot ---------- */
  buildGrid();
  buildPalette();
  render();
})();
