// Two real clients: A fires the revolver, swings the katana, and grapples,
// while B (spectator) checks its RemotePlayer for A reflects each event —
// held weapon visible, pose changing, and (for the lasso) a drawn rope with a
// plausible anchor. Field values alone would pass even if the pose math were
// wrong, so this also screenshots for visual confirmation.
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
  browser = await step("launch", () => launch());
  const mk = async (name) => step("open " + name, async () => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p.on("pageerror", e => errs.push(e.message));
    await p.goto(URL, { waitUntil: "load", timeout: 6000 });
    return { p, errs };
  });

  const A = await mk("A"), B = await mk("B");
  const waitConnected = p => p.waitForFunction(() => window.__net?.id != null, { timeout: 5000 });
  await step("wait A", () => waitConnected(A.p));
  await step("wait B", () => waitConnected(B.p));

  // Click A's start card so its inputs register.
  await step("focus A", () => A.p.bringToFront());
  const box = await step("bbox", () => A.p.locator("#start").boundingBox());
  await step("click", async () => {
    await A.p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await A.p.mouse.down(); await sleep(30); await A.p.mouse.up();
  });
  await step("settle", () => sleep(800));

  await step("place both, open ground", () => Promise.all([
    A.p.evaluate(() => {
      const g = window.__berretta, p = g.player;
      p.pos.set(34, 0, -40); p.vel.set(0, 0, 0); p.yaw = 0; p.pitch = 0;
      p.dashCharges = 3; p.grappleCharges = 2;
    }),
    B.p.evaluate(() => {
      const g = window.__berretta, p = g.player;
      p.pos.set(30, 0, -42); p.vel.set(0, 0, 0);
      p.yaw = Math.atan2(4, 2); p.pitch = -0.05;   // look toward A
    }),
  ]));

  const aId = await step("A's id", () => A.p.evaluate(() => window.__net.id));

  const readB = () => B.p.evaluate((id) => {
    const g = window.__berretta;
    const r = window.__net.remotes.get(id);
    if (!r) return { error: "no remote", ids: [...window.__net.remotes.keys()] };
    return {
      katanaVisible: r.body.userData.heldKatana.visible,
      revolverVisible: r.body.userData.heldRevolver.visible,
      armRShX: +r.body.userData.armR.sh.rotation.x.toFixed(2),
      ropeVisible: r.rope.visible,
      swingT: r.swingT, fireT: r.fireT, parryT: r.parryT,
    };
  }, aId);

  const before = await step("read B (idle)", readB);

  // Katana swing.
  await step("A swings", () => A.p.evaluate(() => {
    const g = window.__berretta;
    g.katanaNextReady = -1;
    if (g.trySwingKatana()) g.net.send({ t: "event", kind: "katana" });
  }));
  await sleep(100);
  const duringSwing = await step("read B (mid-swing)", readB);

  await step("wait swing decay", () => sleep(900));
  const afterSwing = await step("read B (post-swing)", readB);

  // Revolver.
  await step("A fires", () => A.p.evaluate(() => {
    const g = window.__berretta;
    g.revNextReady = -1; g.revCharges = 3;
    if (g.tryFireRevolver()) g.net.send({ t: "event", kind: "revolver" });
  }));
  await sleep(100);
  const duringFire = await step("read B (mid-fire)", readB);

  /* Lasso: fake a grapple state + send one state frame with an anchor.
     grappleTimeLeft must be set too, or the very next real sim frame's
     updateGrapple() sees timeLeft<=0 and immediately ends the grapple — my
     first attempt at this hit exactly that and read back a stale null anchor.
     Freezing with testMode stops Game.step (and the automatic per-frame
     Net.step inside it) from running again and clobbering the one manual send. */
  await step("A grapples", () => A.p.evaluate(() => {
    const g = window.__berretta, p = g.player;
    p.grappling = true;
    p.state = "lasso";   // real field set by tryGrapple(), not derived from `grappling`
    p.grapplePoint.set(34, 8, -60);
    p.grappleTimeLeft = 2.0;
    g.testMode = true;
    g.net.sendAcc = 999;
    g.net.step(0.02);
  }));
  await sleep(500);
  const duringGrapple = await step("read B (grapple)", readB);
  const grappleInfo = await step("read B rope geometry", () => B.p.evaluate((id) => {
    const r = window.__net.remotes.get(id);
    const a = r.rope.geometry.attributes.position.array;
    return { anchorField: r.anchor ? [r.anchor.x, r.anchor.y, r.anchor.z] : null, ropeEnd: [a[3], a[4], a[5]] };
  }, aId));

  await step("screenshot", () => B.p.screenshot({ path: `${OUT}/mp_anim.png` }));

  console.log(JSON.stringify({
    before, duringSwing, afterSwing, duringFire, duringGrapple, grappleInfo,
    errsA: A.errs, errsB: B.errs,
  }, null, 2));
  ok = duringSwing.katanaVisible && !afterSwing.katanaVisible
    && duringFire.revolverVisible
    && duringGrapple.ropeVisible
    && grappleInfo.anchorField?.[0] === grappleInfo.ropeEnd[0]
    && !A.errs.length && !B.errs.length;
} catch (e) {
  console.log(JSON.stringify({ fatal: e.message }));
} finally {
  if (browser) await Promise.race([browser.close(), sleep(4000)]);
  process.exit(ok ? 0 : 1);
}
