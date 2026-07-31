# Berretta (web) — project notes for Claude

Self-contained Three.js browser port of a Godot 4 FPS prototype. No build
step, no external assets besides Three.js itself. LAN multiplayer lives in
`server.mjs`.

The Godot source this was ported from — and the tuning/design spec — lives in
a separate repo: https://github.com/chayapolsuriyajan-stack/berretta. Movement
tuning constants and per-frame ordering here were ported 1:1 from there; don't
retune without checking that repo's `player/player.gd` first.

**Live single-player build:** https://claude.ai/code/artifact/312b0fa3-f33f-49d5-933f-d7faca3e1deb

## Running things

```bash
npm install
npm run serve    # single-player, http://localhost:8124
npm run mp       # LAN multiplayer, http://localhost:8124/?mp=localhost:8124
npm run artifact # rebuilds berretta.artifact.html (Three.js inlined, zero network)
npm test         # full Playwright suite — see tests/run-all.mjs
```

`npm test` starts both servers itself; don't have other instances bound to
8124/8125 when running it.

## Hard constraints, learned the expensive way

- **The published artifact is single-player only.** Its CSP forbids every
  external request (no capability for shared state or sockets exists), so
  networking must stay strictly opt-in behind `?mp=<host>` — with no param the
  net subsystem never even constructs a `WebSocket`. Never make the
  multiplayer code path run unconditionally.
- **The sim is not deterministic across machines.** `Math.sin/cos` aren't
  bit-exact across JS engines, and `resolvePenetration` picks its push-out axis
  by comparing near-equal floats. Lockstep is off the table — each client
  simulates only its own player; remotes are snapshot-interpolated, never
  simulated. Don't ever call `Player.step()` on a `RemotePlayer` — several
  `Player` methods share module-level scratch `Vector3`s that are only safe
  because exactly one `Player` steps at a time, non-reentrantly.
- **Hit-stop must stay visual-only.** `Game.step()` must never read
  `hitstopUntil` — it's consumed exclusively inside `render()`/
  `updateViewModels()`. If a bhop chain loses speed across a hit-stop window,
  something leaked into the sim step.
- **`?test=1` parity suite must keep passing** (18 assertions — ground/air
  accel, bhop, dodge-roll, the lasso soft cap, outlaw/parry state machine).
  Run via `node tests/parity.mjs` or as part of `npm test`. Any change to
  movement/combat math should be checked against it before anything else.
- **Playwright screenshots default to `OUT="."`.** Test scripts that call
  `page.screenshot()` read `process.env.OUT`; `run-all.mjs` sets it to a temp
  dir. If you run a test script standalone, pass `OUT=/some/tmp/dir` or it
  will dump PNGs into the repo root.

## Where things are

| Need to change | Look at |
|---|---|
| Movement tuning | `T` object at the top of `berretta.html` |
| The cowboy body / remote animation | `buildCowboy()`, `poseCowboy()` in `berretta.html` |
| Multiplayer protocol | `class Net`, `class RemotePlayer` in `berretta.html`; `handleMessage`/snapshot builder in `server.mjs` |
| Combat (katana/revolver/parry/outlaws) | `trySwingKatana`, `resolveRevolverShot`, `tryParry`, `class Outlaw` |
| Map geometry / bounds | `buildTown()`, `buildBoundary()` |
| Tests | `tests/*.mjs`, run via `npm test` — add new ones as `tests/<name>.mjs` (no leading underscore, or `run-all.mjs` won't pick them up; helpers/libs *should* use a leading underscore so they're skipped) |
