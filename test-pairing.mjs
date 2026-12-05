import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

if (!globalThis.crypto) {
  globalThis.crypto = webcrypto;
}

async function sha256Hex(input) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function createMockD1() {
  const pairingCodes = new Map();
  const deviceSessions = new Map();
  const telemetryLogs = [
    { id: 1, device_id: "aura-pi5-01", timestamp: Date.now(), data: '{"temp":48.2}' },
  ];

  return {
    prepare(sql) {
      const q = sql.replace(/\s+/g, " ").trim().toUpperCase();
      return {
        params: [],
        bind(...args) {
          this.params = args;
          return this;
        },
        async run() {
          if (q.startsWith("INSERT INTO PAIRING_CODES")) {
            const [code, scopes, expiresAt, used] = this.params;
            pairingCodes.set(code, { code, scopes, expires_at: expiresAt, used });
            return { success: true };
          }
          if (q.startsWith("UPDATE PAIRING_CODES SET USED = 1")) {
            const [code] = this.params;
            const entry = pairingCodes.get(code);
            if (entry) entry.used = 1;
            return { success: true };
          }
          if (q.startsWith("INSERT INTO DEVICE_SESSIONS")) {
            const [tokenHash, deviceLabel, scopes, createdAt, expiresAt] = this.params;
            deviceSessions.set(tokenHash, {
              token_hash: tokenHash,
              device_label: deviceLabel,
              scopes,
              created_at: createdAt,
              expires_at: expiresAt,
            });
            return { success: true };
          }
          throw new Error(`Unsupported mock SQL run(): ${sql}`);
        },
        async first() {
          if (q.startsWith("SELECT CODE, SCOPES, EXPIRES_AT, USED FROM PAIRING_CODES")) {
            return pairingCodes.get(this.params[0]) ?? null;
          }
          if (q.startsWith("SELECT SCOPES, EXPIRES_AT FROM DEVICE_SESSIONS")) {
            return deviceSessions.get(this.params[0]) ?? null;
          }
          throw new Error(`Unsupported mock SQL first(): ${sql}`);
        },
        async all() {
          if (q.startsWith("SELECT * FROM TELEMETRY_LOGS")) {
            return { results: telemetryLogs };
          }
          throw new Error(`Unsupported mock SQL all(): ${sql}`);
        },
      };
    },
  };
}

async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (url.pathname === "/api/pair/create" && request.method === "POST") {
    const masterToken = request.headers.get("X-Aura-Device-Token");
    if (!env.AURA_SECRET_TOKEN || masterToken !== env.AURA_SECRET_TOKEN) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const scopes = Array.isArray(body.scopes) && body.scopes.length > 0 ? body.scopes : ["telemetry:read"];
    const ttlSeconds = Number(body.ttlSeconds) > 0 ? Number(body.ttlSeconds) : 300;
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const code = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
    const expiresAt = Date.now() + ttlSeconds * 1000;

    await env.AURA_DB.prepare(
      "INSERT INTO pairing_codes (code, scopes, expires_at, used) VALUES (?, ?, ?, 0)"
    ).bind(code, JSON.stringify(scopes), expiresAt).run();

    return Response.json({ success: true, code, scopes, expiresAt });
  }

  if (url.pathname === "/api/pair/exchange" && request.method === "POST") {
    const body = await request.json();
    const code = String(body.code || "").trim().toUpperCase();
    const deviceLabel = String(body.deviceLabel || "client").trim();
    const row = await env.AURA_DB.prepare(
      "SELECT code, scopes, expires_at, used FROM pairing_codes WHERE code = ?"
    ).bind(code).first();

    if (!row || Number(row.used) === 1 || Number(row.expires_at) <= Date.now()) {
      return Response.json({ error: "Invalid or expired pairing code" }, { status: 401 });
    }

    await env.AURA_DB.prepare("UPDATE pairing_codes SET used = 1 WHERE code = ?").bind(code).run();

    const tokenBytes = new Uint8Array(24);
    crypto.getRandomValues(tokenBytes);
    const rawToken = Array.from(tokenBytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const tokenHash = await sha256Hex(rawToken);
    const now = Date.now();
    const expiresAt = now + 86400 * 1000;

    await env.AURA_DB.prepare(
      "INSERT INTO device_sessions (token_hash, device_label, scopes, created_at, expires_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(tokenHash, deviceLabel, row.scopes, now, expiresAt).run();

    return Response.json({ success: true, token: rawToken, scopes: JSON.parse(row.scopes), expiresAt });
  }

  if (url.pathname === "/api/telemetry-list" && request.method === "GET") {
    const auth = request.headers.get("Authorization");
    const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : request.headers.get("X-Aura-Device-Token");
    if (!token) return Response.json({ error: "Unauthorized" }, { status: 401 });

    let allowed = token === env.AURA_SECRET_TOKEN;
    if (!allowed) {
      const session = await env.AURA_DB.prepare(
        "SELECT scopes, expires_at FROM device_sessions WHERE token_hash = ?"
      ).bind(await sha256Hex(token)).first();
      if (session && Number(session.expires_at) > Date.now()) {
        allowed = JSON.parse(session.scopes).includes("telemetry:read");
      }
    }
    if (!allowed) return Response.json({ error: "Unauthorized" }, { status: 401 });

    const { results } = await env.AURA_DB.prepare(
      "SELECT * FROM telemetry_logs ORDER BY timestamp DESC LIMIT 50"
    ).all();
    return Response.json({ success: true, results });
  }

  return new Response("Not Found", { status: 404 });
}

const env = { AURA_DB: createMockD1(), AURA_SECRET_TOKEN: "master-secret" };

const createRes = await handleRequest(
  new Request("http://localhost/api/pair/create", {
    method: "POST",
    headers: { "X-Aura-Device-Token": "master-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ scopes: ["telemetry:read"], ttlSeconds: 120 }),
  }),
  env
);
assert.equal(createRes.status, 200);
const { code } = await createRes.json();

const exchangeRes = await handleRequest(
  new Request("http://localhost/api/pair/exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, deviceLabel: "phone-viewer" }),
  }),
  env
);
assert.equal(exchangeRes.status, 200);
const { token } = await exchangeRes.json();

const replayRes = await handleRequest(
  new Request("http://localhost/api/pair/exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, deviceLabel: "phone-viewer-2" }),
  }),
  env
);
assert.equal(replayRes.status, 401);

const listRes = await handleRequest(
  new Request("http://localhost/api/telemetry-list", {
    headers: { Authorization: `Bearer ${token}` },
  }),
  env
);
assert.equal(listRes.status, 200);
const listBody = await listRes.json();
assert.equal(listBody.results.length, 1);

console.log("Pairing and scoped session tests passed.");
