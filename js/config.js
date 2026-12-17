/* EVIL ORGANIZATION — configuration & shared infrastructure */
window.EO = window.EO || {};

EO.env = (typeof document !== 'undefined') ? 'browser' : 'node';

/* Tiny pub/sub bus so game logic never touches the DOM directly */
EO.bus = {
  _m: Object.create(null),
  on(type, fn) { (this._m[type] || (this._m[type] = [])).push(fn); },
  emit(type, data) {
    const list = this._m[type];
    if (!list) return;
    for (const fn of list) { try { fn(data); } catch (e) { console.error(e); } }
  }
};

EO.config = {
  COLS: 20,
  ROWS: 14,

  BASE_AP: 4,              /* action points per player turn */
  HQ_HP: 60,
  AGENT_HP: 20,
  INFLUENCE: 2,            /* chebyshev radius a friendly entity claims */
  REVEAL: 3,               /* chebyshev vision radius */
  TURRET_RANGE: 3,         /* chebyshev */
  TURRET_DAMAGE: 8,
  AGENT_DAMAGE: 10,
  DOMINATION: 12,          /* intel required for Global Domination victory */
  MAX_TURNS: 40,           /* score comparison after this many full turns */

  START: { credits: 200, power: 60, intel: 0 },

  HQ: {
    name: 'Headquarters',
    icon: '🏰',
    rivalIcon: '🏯',
    hp: 60,
    prod: { credits: 2, power: 1, intel: 1 }
  },

  BUILD: {
    factory: {
      name: 'Shadow Factory', icon: '🏭',
      cost: { credits: 100, power: 0 }, ap: 2, unlock: 0, hp: 30,
      prod: { credits: 6 },
      desc: 'Produces 6 credits per turn.'
    },
    reactor: {
      name: 'Fusion Reactor', icon: '⚛️',
      cost: { credits: 75, power: 0 }, ap: 2, unlock: 0, hp: 25,
      prod: { power: 4 },
      desc: 'Produces 4 power per turn.'
    },
    lab: {
      name: 'Sinister Lab', icon: '🧪',
      cost: { credits: 150, power: 20 }, ap: 2, unlock: 3, hp: 25,
      prod: { intel: 3 },
      desc: '+3 intel per turn. Costs 3 intel to unlock.'
    },
    turret: {
      name: 'Doom Tower', icon: '🗼',
      cost: { credits: 120, power: 30 }, ap: 2, unlock: 5, hp: 35,
      prod: {},
      weapon: { range: 3, dmg: 8 },
      desc: 'Shooting range 3, 8 damage at end of your turn. Costs 5 intel to unlock.'
    }
  },

  UNLOCK_COST: { lab: 3, turret: 5 },

  TERRAIN: {
    water:  { name: 'Open Water', walk: false, build: false, cls: 't-water' },
    grass:  { name: 'Ash Plains', walk: true,  build: true,  cls: 't-grass' },
    forest: { name: 'Blackwood',  walk: true,  build: true,  cls: 't-forest' },
    rock:   { name: 'Iron Crag',  walk: true,  build: true,  cls: 't-rock' }
  },

  /* Difficulty affects the rival only */
  DIFFICULTY: {
    easy:   { label: 'Easy',   ap: 3, prod: 0.8 },
    normal: { label: 'Normal', ap: 4, prod: 1.0 },
    hard:   { label: 'Hard',   ap: 5, prod: 1.25 }
  }
};

/* deterministic RNG (mulberry32) */
EO.mulberry32 = function (a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
