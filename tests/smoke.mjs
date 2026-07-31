// Fast sanity check: page loads, no console/page errors, game object exists.
// Not a substitute for parity.mjs (the ?test=1 in-game suite) — this just
// catches "the file doesn't parse" before running anything slower.
import { launch, openGame, sleep } from "./_lib.mjs";

const browser = await launch();
const { page, errs } = await openGame(browser);
await sleep(300);
const state = await page.evaluate(() => ({
  hasGame: !!window.__berretta,
  hasBody: !!window.__berretta?.body,
  bodyWidth: window.__T?.bodyWidth,
}));
console.log(JSON.stringify({ state, errs }, null, 2));
await browser.close();
process.exit(errs.length ? 1 : 0);
