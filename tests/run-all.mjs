// Runs every test in tests/ against fresh instances of both servers.
// `npm test`. Exits nonzero if anything failed.
import { spawn } from "node:child_process";
import { readdir, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
// Several tests take debug screenshots; without an explicit OUT they default
// to "." which, run with cwd:ROOT below, dumps PNGs straight into the repo
// root. Route them to the OS temp dir instead.
const OUT = join(tmpdir(), "berretta-test-shots");

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitUp(url, tries = 30) {
  for (let i = 0; i < tries; i++) {
    try { if ((await fetch(url)).ok) return true; } catch { /* not up yet */ }
    await sleep(300);
  }
  throw new Error("server never came up: " + url);
}

function startServer(script, port) {
  const child = spawn(process.execPath, [script, String(port)], { cwd: ROOT, stdio: "ignore" });
  return child;
}

const single = startServer(join(ROOT, "serve.mjs"), 8124);
const multi = startServer(join(ROOT, "server.mjs"), 8125);

let exitCode = 0;
try {
  await mkdir(OUT, { recursive: true });
  await Promise.all([
    waitUp("http://localhost:8124/"),
    waitUp("http://localhost:8125/"),
  ]);

  const files = (await readdir(HERE))
    .filter(f => f.endsWith(".mjs") && !f.startsWith("_") && f !== "run-all.mjs")
    .sort();

  console.log(`Running ${files.length} test(s): ${files.join(", ")}\n`);

  for (const f of files) {
    process.stdout.write(`--- ${f} `.padEnd(60, "-") + "\n");
    const code = await new Promise(resolve => {
      const child = spawn(process.execPath, [join(HERE, f)], {
        cwd: ROOT, stdio: "inherit", env: { ...process.env, OUT },
      });
      child.on("exit", c => resolve(c ?? 1));
    });
    if (code !== 0) {
      console.log(`\nFAIL: ${f} (exit ${code})\n`);
      exitCode = 1;
    } else {
      console.log(`\nOK: ${f}\n`);
    }
  }
} finally {
  single.kill();
  multi.kill();
}

process.exit(exitCode);
