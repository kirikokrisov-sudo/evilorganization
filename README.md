# ☠ EVIL ORGANIZATION

A tile-based, turn-based strategy game in plain **HTML / CSS / JS** — no frameworks, no build step.
You run a villainous organization on a hostile island; rival AI **OmniSynth Industries** runs its own.
Out-build, out-research and out-gun it before it does the same to you.

## Run it

```bash
# any static server works:
npm start                # python3 -m http.server 8080 --bind 0.0.0.0
# …or simply open index.html in a browser
```

## How to play

| | |
|---|---|
| **💰 Credits / ⚡ Power** | produced by Shadow Factories / Fusion Reactors; pay for structures |
| **🧠 Intel** | produced by Sinister Labs & your HQ. **Hold 12 → Global Domination victory** |
| **AP** | 4 action points per turn: buildings cost 2, agent steps 1, attacks 1, research 1 |
| **🕵️ Agent** | explores fog of war and extends where you may build (influence radius 2) |
| **🗼 Doom Tower** | unlocks at 5🧠; shoots enemies in range 3 at the end of your turn |

**Win:** bank 12 intel, or reduce the rival HQ 🏯 to 0 HP (or lead on score at turn 40).
**Lose:** the rival does either first.

**Controls:** `1–4` select build · `M` select agent · `E`/`Enter` end turn · `Esc`/right-click cancel · <code>&#96;</code> playtest console.
Left panel = construction & inspector · right panel = objectives, comms log, help.

## Playtest functions

Press <code>&#96;</code> in-game for the debug panel, or use the API from devtools — `EO.pt.*`:

| Function | Effect |
|---|---|
| `EO.pt.reveal()` | remove fog of war |
| `EO.pt.giveCredits(500)` / `givePower(200)` / `giveIntel(10)` / `giveAp(4)` | top up resources |
| `EO.pt.unlockAll()` | unlock Lab & Doom Tower for free |
| `EO.pt.setDifficulty('easy'\|'normal'\|'hard')` | rival strength (AP × production) |
| `EO.pt.endTurn()` · `EO.pt.autoplay(10)` | advance turns (watchable, delayed) |
| `EO.pt.damageRivalHQ(30)` · `EO.pt.spawnRivalAgent()` | inject threats |
| `EO.pt.build(x,y,type)` · `EO.pt.move(x,y)` | script actions |
| `EO.pt.win()` / `EO.pt.lose()` | force an ending |
| `EO.pt.reset(seed)` / `EO.pt.status()` | restart with a seed / inspect state |

On the start screen you can also enter a **map seed** for reproducible boards.

## Architecture

```
index.html          shell: top bar, panels, grid, overlays, debug console
css/style.css       theme, terrain tiles, fog, influence, animations, responsive layout
js/config.js        constants, building defs, difficulty, pub/sub bus, seeded RNG
js/map.js           island generation: cellular-automata water, decoration, guaranteed connectivity
js/game.js          DOM-free rules: turns, economy, vision, influence, building, combat, victory
js/ai.js            rival AI: research timing, base planning, danger-avoiding pathfinding, aggression
js/ui.js            rendering, input, toasts/floats, overlays  (subscribes to bus events)
js/playtest.js      EO.pt debug/playtest API (browser + node)
test/smoke.js       58 headless assertions: map, economy, combat, all victory paths, full AI games
test/bot.js         winnability: heuristic bot beats the rival at every difficulty
test/dom.js         jsdom integration: boots the real page, plays through the UI
```

`js/game.js` never touches the DOM — it emits bus events and is fully testable in Node.

## Tests

```bash
npm test          # smoke + bot + dom
```
