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

    // 3. Retrieve stored telemetry logs for the dashboard
    if (url.pathname === '/api/telemetry-list' && request.method === 'GET') {
      const clientToken = request.headers.get('X-Aura-Device-Token');
      if (!clientToken || clientToken !== env.AURA_SECRET_TOKEN) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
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
