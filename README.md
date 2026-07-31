# Berretta (web)

**Momentum is the only stat.**

A fast, momentum-driven first-person shooter where a gunslinger's duel meets
Quake-style movement — a self-contained Three.js browser port with LAN PvP
multiplayer layered on top. No build step, no external assets beyond Three.js
itself.

This is the standalone web build. It's a 1:1 port of the movement/combat from
a Godot 4 prototype — see [chayapolsuriyajan-stack/berretta](https://github.com/chayapolsuriyajan-stack/berretta)
for the original Godot source and full design writeup.

There is no hard speed cap anywhere in the game. Ground friction bleeds speed
every grounded frame *except* the frame you jump — so a jump timed on landing
keeps 100% of your horizontal speed. That one rule is the entire bunny-hop
system: real speed is built and carried through the air, never on the ground.

![Frontier street](docs/screenshots/street.png)

---

## Play it now

**[Play in your browser →](https://claude.ai/code/artifact/312b0fa3-f33f-49d5-933f-d7faca3e1deb)**
(single-player; no install, nothing to build)

Or run it locally:

```bash
npm install
npm run serve       # http://localhost:8124 — single-player
npm run mp          # http://localhost:8124/?mp=localhost:8124 — LAN multiplayer
```

Or open [`berretta.html`](berretta.html) directly as a file — it works offline
except for fetching Three.js from a CDN on first load. For a version with zero
network dependency at all, run `npm run artifact` and open the generated
`berretta.artifact.html`.

---

## Controls

| Key | Action |
|---|---|
| `WASD` | Move |
| `Space` | Jump — **hold to bunny-hop** |
| Mouse | Look / air-strafe |
| `Shift` | Dodge-roll (3 charges, 0.8s regen) |
| `Ctrl` | Slide |
| Right mouse (hold) | Lasso / grapple (2 charges, 1s regen) |
| `Q` | Six-shooter (3 charges, 1.5s regen) |
| Left mouse | Katana |
| `F` | Quick-draw deflect (parry) |
| `R` | Reset to spawn |
| `~` | Debug readout |

---

## The rules

### Movement

- **Ground:** 16 u/s max, 120 accel, friction 5. This is deliberately slow —
  the ground is not where the game happens.
- **Bunny-hop:** hold `Space` and you auto-jump the instant you land. A jump
  buffer (0.12s) and coyote time (0.1s) make the timing forgiving instead of
  frame-perfect.
- **Air-strafe:** release forward, hold a strafe key, and sweep the mouse in
  that direction to keep your input roughly perpendicular to your velocity —
  classic Quake/Source strafe-jumping. No air speed cap: a sustained circle
  keeps building speed indefinitely.
- **Dodge-roll:** momentum-preserving. Dash speed is `max(current, 48)`, so
  rolling while already fast never slows you down — only redirects and tops it
  up. Gravity suspends for the 0.15s dash window.
- **Slide:** a one-shot forward boost on entry, low friction while sliding,
  and downhill acceleration on slopes — sliding down a ramp speeds you up.
  Jumping out of a slide keeps full speed, same as a normal bhop.
- **Wall-run:** automatic. Get airborne, fast enough, near a wall-tagged
  surface, and you latch on with reduced gravity and a speed boost. Jump wall-
  jumps you off, keeping your along-wall momentum.
- **Lasso:** fires from the camera, pulls your velocity toward the anchor
  point — soft-capped at 90 u/s, but never *reducing* momentum above that, so
  a fast enough fling still goes faster than the cap. Releasing adds a boost
  along your travel direction. Grappling into a wall redirects your momentum
  along the wall instead of killing it, so a lasso swing can flow straight
  into a wall-run.

### Combat

- **Six-shooter (`Q`):** 60 damage hitscan. Charge and cooldown are spent the
  instant you press the button; the shot itself resolves 0.2s later and aims
  at *that* moment — a flick mid-flourish moves the shot.
- **Katana (LMB):** 20 damage, instant on click — the swing you see is
  cosmetic, the hit already landed. A wide 180° arc in front of you.
- **Quick-draw deflect (`F`):** an 8m, 45° cone. Deflects the nearest incoming
  bullet back at whoever fired it, and always delays their next shot by 1.5s —
  a guaranteed tempo win whether or not the reflected bullet actually lands.
- **Outlaw targets:** wanted-poster cutouts that shoot back. Hit one and it
  fires after a 0.6s telegraph — long enough to see it coming and parry.

### Multiplayer

Every player is mutually hostile, hit claims are shooter-authoritative (you
hit what *you* saw, which is what makes duels at 90 u/s playable at all), and
the server owns HP/respawn/roster. Remote players get a full animated cowboy
body — held weapons, a swing/fire/parry/grapple pose, and a coloured
**outline visible through walls** so you can actually spot someone at a glance
instead of squinting at geometry.

```bash
npm run mp
# open http://localhost:8124/?mp=localhost:8124 in two browser windows,
# or on two machines with `mp=<host-ip>:8124`
```

---

## Previews

| | |
|---|---|
| ![Cowboy model](docs/screenshots/cowboy-model.png) | ![Through-wall outline](docs/screenshots/through-wall-outline.png) |
| Widened cowboy silhouette — sized to match its own hitbox, not smaller | Remote players read through walls as a coloured outline |
| ![Boundary warning](docs/screenshots/boundary-warning.png) | |
| Warning markers fade in near the map edge, ahead of the hard boundary | |

---

## Project layout

```
berretta.html          The game — single file, no build step
server.mjs             LAN multiplayer server (relay + HP authority, no game sim)
serve.mjs              Plain static server for single-player
build-artifact.mjs     Inlines Three.js for a fully offline single-file build
tests/                 Playwright verification suite (`npm test`)
```

## Verifying changes

```bash
npm test
```

Runs an in-page parity suite (18 assertions against the ported movement/combat
math — ground/air accel, bhop, dodge-roll, the lasso soft cap, the outlaw/parry
state machine) plus a Playwright harness covering hit-box/visual agreement,
through-wall silhouette correctness, two-client interpolation convergence, PvP
damage round-trips, map-boundary collision, and confirming hit-stop never
touches the physics accumulator.

## License

No license file is currently included. All rights reserved to the repo owner
unless stated otherwise.
