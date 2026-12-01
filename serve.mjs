// Tiny static file server for local dev. `node web/serve.mjs [port]`
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.argv[2] || 8123);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
};

createServer(async (req, res) => {
  try {
    // inside the try: a malformed %-escape throws, and must not take the server down
    const path = decodeURIComponent(req.url.split("?")[0]);
    const rel = normalize(path === "/" ? "/berretta.html" : path).replace(/^(\.\.[/\\])+/, "");
    if (rel.split(/[/\\]/).some(p => p.startsWith("."))) throw new Error("dotfiles are not served");
    const file = join(ROOT, rel);
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`berretta dev server → http://localhost:${PORT}/`));
