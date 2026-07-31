// Two real clients: B stands behind a facade wall from A's point of view. A
// should see B's outline through the wall, and the LOCAL body (A's own) must
// never show an outline of itself.
//
// Every step is logged and wrapped with a timeout so a hang produces a partial
// trace instead of silence — the first version of this script hung with zero
// output and had to be killed blind.
import { launch, sleep } from "./_lib.mjs";
const URL = "http://localhost:8125/?mp=localhost:8125";
const OUT = process.env.OUT || ".";

const step = async (label, fn, ms = 8000) => {
  console.error("-> " + label);
  const timer = new Promise((_, rej) => setTimeout(() => rej(new Error("TIMEOUT: " + label)), ms));
  const r = await Promise.race([fn(), timer]);
  console.error("   ok: " + label);
  return r;
};

let browser, ok = false;
try {
  browser = await step("launch browser", () => launch());

  const mk = async (name) => step("open page " + name, async () => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p.on("pageerror", e => errs.push(e.message));
    await p.goto(URL, { waitUntil: "load", timeout: 6000 });
    await sleep(1000);
    return { p, errs };
  });

  const A = await mk("A");
  const B = await mk("B");
  await step("settle", () => sleep(800));

  /* Wait for each client's "welcome" round trip before touching its position —
     welcome sets g.player.pos to the server-assigned spawn, so placing a
     player before it arrives is a race: whichever finishes last wins, and my
     first attempt at this test lost that race silently (B's position was
     spawn, not where I'd just set it, with no error to say so). */
  const waitConnected = p => p.waitForFunction(() => window.__net?.id != null, { timeout: 5000 });
  await step("wait A connected", () => waitConnected(A.p));
  await step("wait B connected", () => waitConnected(B.p));

  /* The east facade wall is CENTERED at x=15, 12 wide -> solid from x=9 to
     x=21 (its far face). Placing B at x=15 (my first attempt) put it inside
     solid geometry, which — per the out-of-world failsafe at pos.y<-30 —
     explains the earlier teleport-to-spawn symptom: colliding from inside a
     solid can eject the player hard enough to fall out of the world entirely.
     B needs to stand PAST the wall's far face, not on its center. */
  await step("place B", () => B.p.evaluate(() => {
    const g = window.__berretta, p = g.player;
    p.pos.set(26, 1.0, 4); p.vel.set(0, 0, 0); p.yaw = 0; p.pitch = 0;
  }));
  await step("place A", () => A.p.evaluate(() => {
    const g = window.__berretta, p = g.player;
    p.pos.set(0, 1.4, 4); p.vel.set(0, 0, 0);
    p.yaw = -Math.PI / 2; p.pitch = -0.15;   // face +X, pitched up over the awning
  }));

  await step("focus A", () => A.p.bringToFront());
  const box = await step("get start bbox", () => A.p.locator("#start").boundingBox());
  await step("click start", async () => {
    await A.p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await A.p.mouse.down(); await sleep(30); await A.p.mouse.up();
  });
  await step("wait lock", () => sleep(1000));

  await step("re-assert A + freeze", () => A.p.evaluate(() => {
    const g = window.__berretta, p = g.player;
    g.testMode = true;
    p.pos.set(0, 1.4, 4); p.vel.set(0, 0, 0); p.yaw = -Math.PI / 2; p.pitch = -0.15;
  }));
  await step("settle render", () => sleep(900));

  // Match B by its actual network id rather than "whatever's first in the map"
  // — a server left running across test iterations can carry stale remotes
  // from earlier (forcibly killed) runs, and index [0] would silently grab one
  // of those instead of the client we just placed.
  const bId = await step("get B's net id", () => B.p.evaluate(() => window.__net.id));
  const info = await step("read outline state", (id => () => A.p.evaluate((id) => {
    const g = window.__berretta;
    const r = window.__net.remotes.get(id);
    // renderOrder 15 is the outline clones' marker (see buildOutline) — BackSide
    // isn't a global inside the page, so this is the reliable check available
    // from outside the module.
    const localOutlineMeshCount = (() => {
      let n = 0;
      g.body.traverse(o => { if (o.isMesh && o.renderOrder === 15) n++; });
      return n;
    })();
    return r ? {
      remoteCount: window.__net.remotes.size,
      remotePos: [+r.pos.x.toFixed(1), +r.pos.y.toFixed(1), +r.pos.z.toFixed(1)],
      outlineOpacity: +r.outline.mat.opacity.toFixed(2),
      localOutlineMeshCount,
    } : { error: "no remote with id " + id, remoteIds: [...window.__net.remotes.keys()] };
  }, id))(bId));
  await step("screenshot", () => A.p.screenshot({ path: `${OUT}/silhouette.png` }));

  const bOwnPos = await step("read B's own pos", () => B.p.evaluate(() => {
    const p = window.__berretta.player;
    return { pos: [+p.pos.x.toFixed(2), +p.pos.y.toFixed(2), +p.pos.z.toFixed(2)],
             active: window.__berretta.input.active, testMode: window.__berretta.testMode };
  }));
  console.log(JSON.stringify({ info, bOwnPos, errsA: A.errs, errsB: B.errs }, null, 2));
  ok = info.remoteCount === 1
    && info.outlineOpacity > 0
    && info.localOutlineMeshCount === 0
    && !A.errs.length && !B.errs.length;
} catch (e) {
  console.log(JSON.stringify({ fatal: e.message }));
} finally {
  if (browser) await Promise.race([browser.close(), sleep(4000)]);
  process.exit(ok ? 0 : 1);
}
