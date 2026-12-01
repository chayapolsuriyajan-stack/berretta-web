/* Berretta LAN multiplayer server.  `node web/server.mjs [port]`
 *
 * Serves the game and relays player state.
 *
 * Transport is `ws`, the one runtime dependency in this repo. The framing was
 * originally hand-rolled to keep the project npm-free, and the handshake was
 * provably correct — the Sec-WebSocket-Accept digest matched Chrome's own key
 * byte for byte, and a raw TCP client completed the upgrade cleanly — yet Chrome
 * still rejected it with "Incorrect Sec-WebSocket-Accept". Rather than keep
 * paying for protocol archaeology instead of game work, this uses the library.
 * The game itself remains dependency-free; this affects the dev server only.
 *
 * The server does NOT simulate the game. Each client simulates only itself —
 * the sim is not reproducible across machines (Math.sin/cos are not bit-exact,
 * and resolvePenetration picks its push-out axis by comparing near-equal floats),
 * so lockstep is off the table. The server owns identity, the roster, and HP.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.argv[2] || 8124);
const TICK_HZ = 30;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
};

// Weapon reach used only for plausibility checks. Kept generous — these exist to
// reject nonsense, not to referee a duel. See the hit-authority note below.
const WEAPON_MAX_RANGE = { katana: 8, revolver: 1200, bullet: 1e9 };
const WEAPON_DAMAGE = { katana: 20, revolver: 60, bullet: 15 };
const WEAPON_COOLDOWN = { katana: 0.3, revolver: 0.4, bullet: 0 };
const PLAYER_MAX_HP = 100;
const RESPAWN_DELAY = 3.0;

const SPAWNS = [
  [0, 1.0, 22], [6, 1.0, -20], [-8, 1.0, -46], [8, 1.0, -74],
  [-38, 1.0, -70], [4, 1.0, -140], [-40, 1.0, -156], [-2, 1.0, 4],
];

/* ── Player registry ───────────────────────────────────────────────────── */
let nextId = 1;
const clients = new Map();      // id → { id, sock, name, faction, state, hp, ... }

function send(c, obj) {
  if (c.sock.readyState !== 1) return;          // 1 === OPEN
  try { c.sock.send(JSON.stringify(obj)); } catch { /* dropped */ }
}
function broadcast(obj, exceptId = null) {
  for (const c of clients.values()) if (c.id !== exceptId) send(c, obj);
}
const now = () => Date.now() / 1000;

function roster() {
  return [...clients.values()].map(c => ({
    id: c.id, name: c.name, faction: c.faction, hp: c.hp, kills: c.kills, deaths: c.deaths,
  }));
}

function addClient(sock) {
  const id = nextId++;
  const spawn = SPAWNS[(id - 1) % SPAWNS.length];
  const c = {
    id, sock,
    name: "Outlaw-" + id,
    // Every player is mutually hostile: distinct faction ids from REMOTE_BASE up.
    faction: 10 + id,
    hp: PLAYER_MAX_HP,
    kills: 0, deaths: 0,
    respawnAt: 0,
    state: {
      pos: spawn.slice(), vel: [0, 0, 0], yaw: 0, pitch: 0,
      moveState: "air", height: 2.0, anchor: null,
    },
    lastFire: {},
    token: randomUUID(),
  };
  clients.set(id, c);

  send(c, { t: "welcome", id, faction: c.faction, spawn, tickRate: TICK_HZ, roster: roster() });
  broadcast({ t: "join", player: { id, name: c.name, faction: c.faction, hp: c.hp } }, id);
  console.log(`+ ${c.name} joined (${clients.size} online)`);
  return c;
}

function dropClient(c) {
  if (!clients.has(c.id)) return;
  clients.delete(c.id);
  broadcast({ t: "leave", id: c.id });
  console.log(`- ${c.name} left (${clients.size} online)`);
}

/* Hit authority.
 *
 * Shooter-authoritative: the client hit-tests against the position it actually
 * rendered, which is interpolated ~2 ticks behind live. That is what makes "I hit
 * what I saw" true for the shooter — the cost is paid by the victim, who can be
 * hit shortly after breaking line of sight. The server only rejects nonsense
 * (unknown target, same faction, dead target, weapon spam, absurd range).
 *
 * This IS trivially cheatable by a modified client. That is an accepted trade for
 * LAN play with people you know, not an oversight. */
function handleHitClaim(c, m) {
  const target = clients.get(m.target);
  if (!target || target.id === c.id) return;
  if (target.hp <= 0) return;
  if (!canHarm(c.faction, target.faction)) return;

  const weapon = String(m.weapon || "");
  const dmg = WEAPON_DAMAGE[weapon];
  if (!dmg) return;

  const tNow = now();
  const cd = WEAPON_COOLDOWN[weapon] ?? 0.25;
  if (tNow - (c.lastFire[weapon] || 0) < cd * 0.85) return;   // 15% clock slack
  c.lastFire[weapon] = tNow;

  const a = c.state.pos, b = target.state.pos;
  const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Generous: the claim was made against a position we no longer hold, and both
  // players may have moved since. Reject only the implausible.
  if (dist > WEAPON_MAX_RANGE[weapon] + 6) return;

  target.hp = Math.max(0, target.hp - dmg);
  broadcast({
    t: "damage", target: target.id, attacker: c.id,
    amount: dmg, hp: target.hp, weapon,
    point: m.point && m.point.length === 3 ? m.point : null,
  });

  if (target.hp <= 0) {
    c.kills++; target.deaths++;
    target.respawnAt = tNow + RESPAWN_DELAY;
    broadcast({ t: "died", id: target.id, by: c.id, kills: c.kills, deaths: target.deaths });
    console.log(`  ${c.name} downed ${target.name}`);
  }
}

function canHarm(a, b) { return a !== b; }

function handleMessage(c, raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m.t !== "string") return;

  switch (m.t) {
    case "state": {
      const s = m.s;
      if (!s || !Array.isArray(s.pos) || s.pos.length !== 3) return;
      if (!s.pos.every(Number.isFinite)) return;
      c.state.pos = s.pos;
      c.state.vel = Array.isArray(s.vel) && s.vel.length === 3 && s.vel.every(Number.isFinite)
        ? s.vel : [0, 0, 0];
      c.state.yaw = Number.isFinite(s.yaw) ? s.yaw : 0;
      c.state.pitch = Number.isFinite(s.pitch) ? s.pitch : 0;
      c.state.moveState = typeof s.moveState === "string" ? s.moveState : "air";
      c.state.height = Number.isFinite(s.height) ? s.height : 2.0;
      // Lasso anchor, so a remote's rope can be drawn instead of the player
      // just reading as generically airborne. null while not grappling.
      c.state.anchor = Array.isArray(s.anchor) && s.anchor.length === 3 && s.anchor.every(Number.isFinite)
        ? s.anchor : null;
      break;
    }
    case "event":
      // Animation triggers: katana swing, revolver fire, parry. Pure cosmetics
      // — relayed untouched so remote bodies animate. Whitelisted rather than
      // "any string" so a modified client can't use this as a free-form
      // broadcast channel.
      if (m.kind === "katana" || m.kind === "revolver" || m.kind === "parry") {
        broadcast({ t: "event", id: c.id, kind: m.kind }, c.id);
      }
      break;
    case "hitclaim":
      handleHitClaim(c, m);
      break;
    case "name":
      if (typeof m.name === "string" && m.name.trim()) {
        c.name = m.name.trim().slice(0, 20);
        broadcast({ t: "renamed", id: c.id, name: c.name });
      }
      break;
    default: break;
  }
}

/* ── Tick: snapshot fan-out + respawns ─────────────────────────────────── */
setInterval(() => {
  const tNow = now();
  for (const c of clients.values()) {
    if (c.hp <= 0 && c.respawnAt && tNow >= c.respawnAt) {
      c.hp = PLAYER_MAX_HP;
      c.respawnAt = 0;
      const spawn = SPAWNS[Math.floor(Math.random() * SPAWNS.length)];
      c.state.pos = spawn.slice();
      c.state.vel = [0, 0, 0];
      send(c, { t: "respawn", spawn });
      broadcast({ t: "hp", id: c.id, hp: c.hp });
    }
  }
  if (!clients.size) return;
  const players = [...clients.values()].map(c => ({
    id: c.id,
    pos: c.state.pos, vel: c.state.vel,
    yaw: c.state.yaw, pitch: c.state.pitch,
    moveState: c.state.moveState, height: c.state.height,
    anchor: c.state.anchor,
    hp: c.hp,
  }));
  // Each client gets everyone but itself; its own body is locally simulated.
  for (const c of clients.values()) {
    send(c, { t: "snap", time: tNow, players: players.filter(p => p.id !== c.id) });
  }
}, 1000 / TICK_HZ);

/* ── HTTP + upgrade ────────────────────────────────────────────────────── */
const server = createServer(async (req, res) => {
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
});

// game messages are a few hundred bytes; the library default would accept 100 MB
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
wss.on("connection", sock => {
  sock.binaryType = "nodebuffer";
  const c = addClient(sock);
  sock.on("message", raw => handleMessage(c, raw.toString("utf8")));
  sock.on("close", () => dropClient(c));
  sock.on("error", e => { console.log(`  (${c.name} socket error: ${e.message})`); dropClient(c); });
});

server.listen(PORT, () => {
  console.log(`berretta server → http://localhost:${PORT}/`);
  console.log(`  multiplayer:   http://localhost:${PORT}/?mp=localhost:${PORT}`);
  console.log(`  LAN: replace localhost with this machine's IP for other players.`);
});
