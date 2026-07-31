// Produces berretta.artifact.html: the same game with three.js inlined, so the
// page makes ZERO external requests. Artifact hosting enforces a strict CSP
// that blocks every CDN, font, and XHR, so the dev build's `import ... from
// "https://unpkg.com/..."` cannot survive there.
//
// The swap works because the game imports three by NAMED bindings and keeps all
// of its own code inside an IIFE. Dropping the three.module.js source in place
// of the import line puts those same names in module scope, and nothing the
// game declares can collide with three's internals.
//
//   node web/build-artifact.mjs
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const SRC = join(DIR, "berretta.html");
const OUT = join(DIR, "berretta.artifact.html");
const CACHE = join(DIR, ".cache");

const IMPORT_RE = /^import\s*\{([\s\S]*?)\}\s*from\s*"(https:\/\/[^"]+)";\s*$/m;

const html = await readFile(SRC, "utf8");
const m = html.match(IMPORT_RE);
if (!m) {
  console.error("Could not find the three.js import in berretta.html.");
  process.exit(1);
}
const [importLine, names, url] = m;

await mkdir(CACHE, { recursive: true });

// Cache downloads so repeat builds are offline and instant.
async function grab(fileUrl) {
  const cached = join(CACHE, fileUrl.split("/").pop());
  if (existsSync(cached)) {
    const s = await readFile(cached, "utf8");
    console.log(`  ${fileUrl.split("/").pop()} from cache (${(s.length / 1024).toFixed(0)} KB)`);
    return s;
  }
  console.log(`  downloading ${fileUrl} …`);
  const res = await fetch(fileUrl);
  if (!res.ok) { console.error(`download failed: ${res.status} ${fileUrl}`); process.exit(1); }
  const s = await res.text();
  await writeFile(cached, s);
  console.log(`  cached ${(s.length / 1024).toFixed(0)} KB`);
  return s;
}

// Which three build to inline. NOT three.module.js: since r150-ish that file is
// a thin wrapper that imports and re-exports ./three.core.js, and a bare
// "./three.core.js" specifier cannot resolve inside an inline module. Naively
// concatenating the two halves does not work either — they are bundled
// separately, so internal temporaries collide (both declare `_m1$1`).
//
// three.cjs is the one self-contained build: no require(), no import, just
// `exports.Foo = Foo` at the end. Wrapping it in an IIFE with a local `exports`
// object turns it into a namespace with no global leakage and no collisions.
const cjsUrl = url.replace(/three\.module\.js$/, "three.cjs");
const cjs = await grab(cjsUrl);

if (/\brequire\s*\(/.test(cjs) || /^\s*import\s/m.test(cjs)) {
  console.error("three.cjs is no longer self-contained — build needs revisiting.");
  process.exit(1);
}

const wantedNames = names.split(",").map(s => s.trim()).filter(Boolean);
const absent = wantedNames.filter(n => !new RegExp(`\\bexports\\.${n}\\s*=`).test(cjs));
if (absent.length) {
  console.error(`✗ three.cjs does not export: ${absent.join(", ")}`);
  process.exit(1);
}

const three =
  `const { ${wantedNames.join(", ")} } = /* @__PURE__ */ (function () {\n` +
  `const exports = {};\n${cjs}\nreturn exports;\n})();`;

const wanted = wantedNames;

const banner = `/* three.js r${(three.match(/REVISION\s*=\s*['"]([^'"]+)['"]/) || [, "?"])[1]}` +
  ` — inlined by web/build-artifact.mjs so this page loads nothing externally. */`;
// Replacer FUNCTION, not a string: three's source contains `$'` and `$&`, which
// String.replace would interpret as substitution patterns and splice the
// document into itself.
const out = html.replace(importLine, () => `${banner}\n${three}`);
await writeFile(OUT, out);
console.log(`wrote ${OUT} (${(out.length / 1024 / 1024).toFixed(2)} MB), ` +
  `${wanted.length} three bindings inlined`);

// Guard: only URLs in LOADABLE positions matter. three.js ships plenty of URLs
// inside comments; those never hit the network and must not fail the build.
const loadable = [
  /\bfrom\s*["'](https?:)?\/\//gi,      // import … from "https://…"
  /\bimport\s*\(\s*["'](https?:)?\/\//gi,
  /\b(?:src|href)\s*=\s*["'](https?:)?\/\//gi,
  /\bfetch\s*\(\s*["'](https?:)?\/\//gi,
  /\burl\s*\(\s*["']?(https?:)?\/\//gi,  // CSS url()
];
const leaks = loadable.flatMap(re => [...out.matchAll(re)].map(x => x[0].trim()));
if (leaks.length) {
  console.error(`✗ ${leaks.length} external load(s) remain: ${leaks.slice(0, 5).join(" | ")}`);
  process.exitCode = 1;
} else {
  console.log("✓ no external loads — safe for the artifact CSP");
}
