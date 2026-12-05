import {
  authorizeRequest,
  generatePairingCode,
  generateSessionToken,
  sha256Hex,
} from "./auth";
export interface Env {
  AURA_DB: D1Database;
  AURA_SECRET_TOKEN: string;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // 1. Health check route
    if (url.pathname === '/api/edge-health') {
      return Response.json({ status: 'Aura Edge Worker Online', timestamp: Date.now() });
    }

    // 2. Ingest telemetry from Raspberry Pi / ROS 2 nodes
    if (url.pathname === '/api/telemetry' && request.method === 'POST') {
      const clientToken = request.headers.get('X-Aura-Device-Token');
      if (!clientToken || clientToken !== env.AURA_SECRET_TOKEN) {
        return new Response(JSON.stringify({ error: 'Unauthorized Edge Node' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      try {
        const payload: any = await request.json();
        const { deviceId, timestamp, telemetry } = payload;

        await env.AURA_DB.prepare(
          `INSERT INTO telemetry_logs (device_id, timestamp, data) VALUES (?, ?, ?)`
        )
        .bind(deviceId, timestamp || Date.now(), JSON.stringify(telemetry))
        .run();

        return Response.json({ success: true, routedTo: 'edge-d1-buffer' });
      } catch (err: any) {
        return Response.json({ success: false, error: err.message }, { status: 400 });
      }
    }

        // Create a one-time capability-scoped pairing code (master token required)
    if (url.pathname === "/api/pair/create" && request.method === "POST") {
      const masterToken = request.headers.get("X-Aura-Device-Token");
      if (!env.AURA_SECRET_TOKEN || masterToken !== env.AURA_SECRET_TOKEN) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }

      const body: any = await request.json().catch(() => ({}));
      const scopes: string[] =
        Array.isArray(body.scopes) && body.scopes.length > 0
          ? body.scopes
          : ["telemetry:read"];
      const ttlSeconds = Number(body.ttlSeconds) > 0 ? Number(body.ttlSeconds) : 300;
      const code = generatePairingCode(6);
      const expiresAt = Date.now() + ttlSeconds * 1000;

      await env.AURA_DB.prepare(
        "INSERT INTO pairing_codes (code, scopes, expires_at, used) VALUES (?, ?, ?, 0)"
      )
        .bind(code, JSON.stringify(scopes), expiresAt)
        .run();

      return Response.json({ success: true, code, scopes, expiresAt });
    }

    // Exchange a pairing code for a scoped session token
    if (url.pathname === "/api/pair/exchange" && request.method === "POST") {
      const body: any = await request.json().catch(() => ({}));
      const code = String(body.code || "").trim().toUpperCase();
      const deviceLabel = String(body.deviceLabel || "aura-client").trim();

      if (!code) {
        return Response.json({ error: "Missing pairing code" }, { status: 400 });
      }

      const row = await env.AURA_DB.prepare(
        "SELECT code, scopes, expires_at, used FROM pairing_codes WHERE code = ?"
      )
        .bind(code)
        .first();

      if (!row || Number(row.used) === 1 || Number(row.expires_at) <= Date.now()) {
        return Response.json({ error: "Invalid or expired pairing code" }, { status: 401 });
      }

      await env.AURA_DB.prepare("UPDATE pairing_codes SET used = 1 WHERE code = ?")
        .bind(code)
        .run();

      const rawToken = generateSessionToken();
      const tokenHash = await sha256Hex(rawToken);
      const now = Date.now();
      const expiresAt = now + 7 * 24 * 60 * 60 * 1000;

      await env.AURA_DB.prepare(
        "INSERT INTO device_sessions (token_hash, device_label, scopes, created_at, expires_at) VALUES (?, ?, ?, ?, ?)"
      )
        .bind(tokenHash, deviceLabel, row.scopes, now, expiresAt)
        .run();

      return Response.json({
        success: true,
        token: rawToken,
        scopes: JSON.parse(row.scopes),
        expiresAt,
      });
    }

    // 3. Retrieve stored telemetry logs for the dashboard
    if (url.pathname === '/api/telemetry-list' && request.method === 'GET') {
      const authorized = await authorizeRequest(request, env, "telemetry:read");
      if (!authorized) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }

      const { results } = await env.AURA_DB.prepare(
        `SELECT * FROM telemetry_logs ORDER BY timestamp DESC LIMIT 50`
      ).all();

      return Response.json({ success: true, results });
    }

    // 4. Fallback proxy
    return fetch(request);
  },
};
