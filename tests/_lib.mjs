// Shared Playwright helpers for the repo's own test scripts (tests/*.mjs).
// Run individually with `node tests/<name>.mjs`, or all via `npm test`.
import { chromium } from "playwright";

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const BASE_URL = process.env.BERRETTA_URL || "http://localhost:8124/";

export async function launch(opts = {}) {
  return chromium.launch({ headless: process.env.HEADLESS === "1", ...opts });
}

// Opens a page, loads the game, clicks past the start card, and waits for the
// sim to be up. Returns { page, errs }.
export async function openGame(browser, url = BASE_URL) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on("pageerror", e => errs.push("pageerror: " + e.message));
  page.on("console", m => {
    if (m.type() === "error" && !/404|favicon/.test(m.text())) errs.push("console: " + m.text());
  });
  await page.goto(url, { waitUntil: "load" });
  await sleep(1200);
  const box = await page.locator("#start").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await sleep(30); await page.mouse.up();
  await sleep(400);
  return { page, errs };
}
