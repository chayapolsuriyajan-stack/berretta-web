// Verifies: (1) katana overshoot actually exceeds the nominal end rotation,
// (2) hit-stop from a clash/gun-hit is visual-only — speed must stay flat
// across it, since Game.step must never read hitstopUntil.
import { launch, openGame, sleep } from "./_lib.mjs";
const OUT = process.env.OUT || ".";
const browser = await launch();
const { page, errs } = await openGame(browser);

const info = await page.evaluate(async () => {
  const g = window.__berretta, T = window.__T;
  const out = {};

  // Overshoot: sample katana rz across the swing and confirm it goes past the
  // nominal katanaCut.rz before settling — proof the overshoot term is live.
  g.testMode = true;
  g.player.pos.set(0, 1.2, 8); g.player.yaw = 0; g.player.pitch = 0;
  g.katanaNextReady = -1;
  g.trySwingKatana();
  const rzSamples = [];
  const dur = T.katanaSwingDuration;
  for (let f = 0; f <= 1; f += 0.03) {
    g.katanaT = g.now - f * dur;
    g.updateViewModels(1 / 60);
    rzSamples.push(+g.katana.rotation.z.toFixed(4));
  }
  const nominalCutRz = T.katanaCut.rz * Math.PI / 180 + T.katanaHold.rz * Math.PI / 180;
  out.maxRz = Math.max(...rzSamples);
  out.nominalCutRz = +nominalCutRz.toFixed(4);
  out.overshootConfirmed = out.maxRz > nominalCutRz + 0.02;

  // Hit-stop visual-only: bhop at 40 u/s, force a clash-strength freeze, speed
  // must stay flat across it (auto-bhop needs Space held so friction is skipped).
  g.testMode = false;
  g.player.pos.set(0, 1.2, 8); g.player.yaw = 0; g.player.pitch = 0;
  g.player.vel.set(0, 0, -40);
  g.input.active = true; g.input.keys.add("Space");
  const spd = () => +Math.hypot(g.player.vel.x, g.player.vel.z).toFixed(1);
  const before = [];
  for (let i = 0; i < 4; i++) { await new Promise(r => setTimeout(r, 60)); before.push(spd()); }
  g.hitstopUntil = g.now + T.clashHitstop;
  const during = [];
  for (let i = 0; i < 5; i++) { await new Promise(r => setTimeout(r, 30)); during.push(spd()); }
  g.input.keys.delete("Space");
  out.hitstop = { before, during };

  return out;
});

console.log(JSON.stringify({ info, errs }, null, 2));
await browser.close();

const speedFlat = [...info.hitstop.before, ...info.hitstop.during].every(v => v === 40);
const ok = info.overshootConfirmed && speedFlat && !errs.length;
process.exit(ok ? 0 : 1);
