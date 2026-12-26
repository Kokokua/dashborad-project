// Spot the Scam: the demo game's own small server (D-29, R-27). No dependencies, Node 22.9+ (for --env-file-if-exists).
// It plays the role of "the game team's backend": it knows who logged in, keeps the API key
// off the player's device, and forwards play events to the dashboard's Event API.
//
// Run: `pnpm game` from the repo root (loads .env.local, then mock-game/.env.local).
// Listens on 127.0.0.1 only: the 22 Dec demo runs on one laptop (D-35), so the venue Wi-Fi can't reach it.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.GAME_PORT || 3001);
const DASHBOARD_URL = (process.env.DASHBOARD_URL || "http://localhost:3000").replace(/\/$/, "");
// Mock key seeded by the dashboard (src/lib/seed-scam.ts). A real game keeps its key in a secret store.
// ponytail: runtime key switch is for the 127.0.0.1 laptop demo only; real games keep keys in server env/secrets.
let apiKey = process.env.GAME_API_KEY || "demo-spot-the-scam-key-0001";
const PIN = process.env.DEMO_PIN || "1234";
const ACTIVITY = "spot_the_scam:main";
const PUBLIC = fileURLToPath(new URL("./public/", import.meta.url));

// ponytail: sessions live in memory and vanish on restart; fine for a one-laptop demo.
const sessions = new Map(); // session id -> student code

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".woff2": "font/woff2",
};

const cookie = (req, name) => (req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1);
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
};
async function readJson(req) {
  req.setEncoding("utf8"); // decode as a stream so Thai text split across chunks stays intact
  let raw = "";
  for await (const chunk of req) {
    if (raw.length + chunk.length > 64_000) throw new Error("body too large");
    raw += chunk;
  }
  return JSON.parse(raw || "{}");
}

async function handle(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === "POST" && url.pathname === "/api/login") {
    const { student_code, pin } = await readJson(req);
    // Mock CMU Account: any fictitious student code 67999xxxx with the shared demo PIN.
    // The dashboard rejects codes it doesn't know (the JSON drawer shows why). A known student outside
    // GE-DL101 is stored but appears on no Spot the Scam course page, because those pages filter by game.
    if (typeof student_code !== "string" || !/^67999\d{4}$/.test(student_code) || pin !== PIN) {
      return json(res, 401, { ok: false, reason: "รหัสนักศึกษาหรือ PIN ไม่ถูกต้อง" });
    }
    const sid = randomUUID();
    sessions.set(sid, student_code);
    return json(res, 200, { ok: true, student_code }, { "set-cookie": `game_session=${sid}; HttpOnly; SameSite=Lax; Path=/` });
  }

  if (req.method === "POST" && url.pathname === "/api/logout") {
    sessions.delete(cookie(req, "game_session"));
    return json(res, 200, { ok: true }, { "set-cookie": "game_session=; Max-Age=0; Path=/" });
  }

  if (req.method === "GET" && url.pathname === "/api/me") {
    const code = sessions.get(cookie(req, "game_session"));
    return json(res, code ? 200 : 401, code ? { ok: true, student_code: code, dashboard: DASHBOARD_URL } : { ok: false });
  }

  if (req.method === "GET" && url.pathname === "/api/config") {
    return json(res, 200, { ok: true, has_key: Boolean(apiKey), api_key_hint: apiKey && apiKey.length >= 8 ? apiKey.slice(-4) : null });
  }

  if (req.method === "POST" && url.pathname === "/api/config") {
    const ct = String(req.headers["content-type"] ?? "").toLowerCase();
    if (!ct.startsWith("application/json")) {
      return json(res, 415, { ok: false, reason: "ต้องส่งเป็น application/json" });
    }
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return json(res, 403, { ok: false, reason: "ไม่อนุญาตให้เปลี่ยน key จากเว็บอื่น" });
    }
    const body = await readJson(req);
    const key = typeof body?.api_key === "string" ? body.api_key.trim() : "";
    if (key.length < 8 || key.length > 200 || !/^[\x21-\x7e]+$/.test(key)) {
      return json(res, 400, { ok: false, reason: "API key ต้องยาวอย่างน้อย 8 ตัวอักษรและไม่มีเว้นวรรค" });
    }
    apiKey = key;
    return json(res, 200, { ok: true, api_key_hint: apiKey.slice(-4) });
  }

  if (req.method === "POST" && url.pathname === "/api/send") {
    const code = sessions.get(cookie(req, "game_session"));
    if (!code) return json(res, 401, { ok: false, reason: "ยังไม่ได้เข้าสู่ระบบ" });
    const body = await readJson(req);
    const list = Array.isArray(body) ? body : [body];
    // The server, not the browser, says who played: a player can't send results for someone else.
    const events = list.map((e) => ({ ...e, participant: { student_code: code }, activity: ACTIVITY }));
    try {
      const r = await fetch(`${DASHBOARD_URL}/api/v1/events`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey },
        body: JSON.stringify(events.length === 1 ? events[0] : events),
        signal: AbortSignal.timeout(5000),
      });
      const answer = await r.json().catch(() => ({}));
      return json(res, r.status, { sent: events, status: r.status, answer });
    } catch {
      return json(res, 502, { sent: events, status: 502, answer: { ok: false, reason: "ติดต่อ dashboard ไม่ได้" } });
    }
  }

  if (req.method === "GET") {
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = normalize(join(PUBLIC, path));
    if (!file.startsWith(normalize(PUBLIC))) return json(res, 404, { ok: false });
    try {
      const data = await readFile(file);
      const headers = { "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream" };
      if (path.startsWith("/assets/")) headers["cache-control"] = "public, max-age=3600";
      res.writeHead(200, headers);
      return res.end(data);
    } catch {
      return json(res, 404, { ok: false });
    }
  }
  return json(res, 405, { ok: false });
}

createServer((req, res) => handle(req, res).catch(() => json(res, 400, { ok: false, reason: "คำขอไม่ถูกต้อง" })))
  .listen(PORT, "127.0.0.1", () => console.log(`[game] Spot the Scam on http://localhost:${PORT} → dashboard ${DASHBOARD_URL}`));
