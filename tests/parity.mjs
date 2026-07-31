// Runs the built-in ?test=1 parity suite (movement/combat unit assertions
// embedded in berretta.html) and fails the process if anything didn't pass.
import { launch, sleep, BASE_URL } from "./_lib.mjs";

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
const logs = [], errs = [];
page.on("console", m => logs.push(m.text()));
page.on("pageerror", e => errs.push(e.message));
await page.goto(BASE_URL + "?test=1", { waitUntil: "load" });
await sleep(9000);
console.log(logs.join("\n"));
if (errs.length) console.log("PAGE ERRORS:\n" + errs.join("\n"));
await browser.close();
const passed = logs.some(l => /ALL PASSED/.test(l));
process.exit(passed && !errs.length ? 0 : 1);
