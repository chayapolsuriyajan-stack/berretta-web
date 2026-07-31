// Verifies: (1) warning triangles fade in as the player nears a wall, (2) the
// invisible collider actually stops movement, (3) pos.y < -30 never fires.
import { launch, openGame, sleep } from "./_lib.mjs";
const OUT = process.env.OUT || ".";
const browser = await launch();
const { page, errs } = await openGame(browser);

const info = await page.evaluate(() => {
  const g = window.__berretta, p = g.player;
  g.testMode = true;
  const T = window.__T;

  const out = { flagCount: g.boundaryFlags.length };

  // Far from any wall: all flags should read ~0 opacity.
  p.pos.set(0, 1, -60); p.vel.set(0, 0, 0);
  for (let i = 0; i < 30; i++) g.stepBoundaryWarnings(1 / 60);
  out.opacityFar = Math.max(...g.boundaryFlags.map(f => f.mesh.material.opacity));

  // Right at the east wall (x1): nearby flags should have ramped up.
  p.pos.set(T.boundMaxX - 2, 1, 0);
  for (let i = 0; i < 60; i++) g.stepBoundaryWarnings(1 / 60);
  out.opacityNear = Math.max(...g.boundaryFlags.map(f => f.mesh.material.opacity));

  // Drive INTO the east wall with real collision resolution (not testMode-frozen
  // teleport) and confirm the player is actually stopped by it, not passed through.
  g.testMode = false;
  p.pos.set(T.boundMaxX - 5, 1, 0); p.vel.set(200, 0, 0);
  return out;
});

// Let real sim frames run the player into the wall.
await sleep(1500);
const after = await page.evaluate(() => {
  const p = window.__berretta.player;
  return { x: +p.pos.x.toFixed(1), boundMaxX: window.__T.boundMaxX, y: +p.pos.y.toFixed(1) };
});

console.log(JSON.stringify({ info, after, errs }, null, 2));
await page.screenshot({ path: `${OUT}/boundary.png` });
await browser.close();

const blocked = after.x < after.boundMaxX + 1 && after.y > -5;   // stopped, didn't fall out
const ok = blocked && info.opacityFar === 0 && info.opacityNear > info.opacityFar && !errs.length;
process.exit(ok ? 0 : 1);
