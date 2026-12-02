import assert from "node:assert/strict";

// In-memory mock of `telemetry_logs` (`id`, `device_id`, `timestamp`, `data`)
function createMockD1() {
  const rows = [];
  let nextId = 1;

  return {
    rows,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim().toUpperCase();
      return {
        params: [],
        bind(...args) {
          this.params = args;
          return this;
        },
        async run() {
          if (normalized.startsWith("INSERT INTO TELEMETRY_LOGS")) {
            const [deviceId, timestamp, data] = this.params;
            rows.push({
              id: nextId++,
              device_id: deviceId ?? null,
              timestamp: timestamp ?? Date.now(),
              data: data ?? null,
            });
            return { success: true };
          }
          throw new Error(`Unsupported mock SQL in run(): ${sql}`);
        },
        async all() {
          if (normalized.startsWith("SELECT * FROM TELEMETRY_LOGS")) {
            const sorted = [...rows]
              .sort((a, b) => Number(b.timestamp) - Number(a.timestamp))
              .slice(0, 50);
            return { results: sorted };
          }
          throw new Error(`Unsupported mock SQL in all(): ${sql}`);
        },
      };
    },
  };
}

// Reference implementation matching `aura-worker/index.ts` routes:
// - `/api/edge-health`
// - telemetry ingest (`INSERT INTO telemetry_logs (device_id, timestamp, data)`) -> `{ success: true, routeTo: 'edge-d1-buffer' }`
// - `GET /api/telemetry-list` checking `X-Aura-Device-Token` against `env.AURA_SECRET_TOKEN`
async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (url.pathname === "/api/edge-health" && request.method === "GET") {
    return new Response("Aura Edge Worker Online", { status: 200 });
  }

  if (url.pathname === "/api/telemetry-list" && request.method === "GET") {
    const clientToken = request.headers.get("X-Aura-Device-Token");
    if (!clientToken || clientToken !== env.AURA_SECRET_TOKEN) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const { results } = await env.AURA_DB.prepare(
      "SELECT * FROM telemetry_logs ORDER BY timestamp DESC LIMIT 50"
    ).all();

    return Response.json({ success: true, results });
  }

  if (request.method === "POST") {
    try {
      const payload = await request.json();
      const { deviceId, timestamp, telemetry } = payload;

      await env.AURA_DB.prepare(
        "INSERT INTO telemetry_logs (device_id, timestamp, data) VALUES (?, ?, ?)"
      )
        .bind(deviceId, timestamp || Date.now(), JSON.stringify(telemetry))
        .run();

      return Response.json({ success: true, routeTo: "edge-d1-buffer" });
    } catch (err) {
      return Response.json(
        { success: false, error: err.message },
        { status: 400 }
      );
    }
  }

  return new Response("Not Found", { status: 404 });
}

const env = {
  AURA_DB: createMockD1(),
  AURA_SECRET_TOKEN: "test-secret-token",
};

// 1. Health check
const healthRes = await handleRequest(
  new Request("http://localhost/api/edge-health"),
  env
);
assert.equal(healthRes.status, 200);
assert.equal(await healthRes.text(), "Aura Edge Worker Online");

// 2. Unauthorized telemetry list
const unauthRes = await handleRequest(
  new Request("http://localhost/api/telemetry-list"),
  env
);
assert.equal(unauthRes.status, 401);
assert.deepEqual(await unauthRes.json(), { error: "Unauthorized" });

// 3. Telemetry POST ingestion
const ingestRes = await handleRequest(
  new Request("http://localhost/api/telemetry", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      deviceId: "aura-pi5-01",
      timestamp: 1733090000000,
      telemetry: { cpuTemp: 52.4, status: "ok" },
    }),
  }),
  env
);
assert.equal(ingestRes.status, 200);
assert.deepEqual(await ingestRes.json(), {
  success: true,
  routeTo: "edge-d1-buffer",
});

// 4. Authorized telemetry list
const listRes = await handleRequest(
  new Request("http://localhost/api/telemetry-list", {
    headers: { "X-Aura-Device-Token": "test-secret-token" },
  }),
  env
);
assert.equal(listRes.status, 200);
const listBody = await listRes.json();
assert.equal(listBody.success, true);
assert.equal(listBody.results.length, 1);
assert.equal(listBody.results[0].device_id, "aura-pi5-01");

console.log("All local mock worker tests passed.");
