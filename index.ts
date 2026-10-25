import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  try {
    // If you are connecting directly to Cloudflare D1 via an external API or binding
    // Alternatively, fetch from your worker endpoint if exposed securely:
    const workerRes = await fetch('https://powerdreams.top/api/telemetry-list', {
      headers: {
        'X-Aura-Device-Token': process.env.AURA_SECRET_TOKEN || '',
      },
    });

    if (!workerRes.ok) {
      throw new Error('Failed to fetch telemetry from edge worker');
    }

    const data = await workerRes.json();
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
    // 4. Retrieve stored telemetry logs for the dashboard
    if (url.pathname === '/api/telemetry-list' && request.method === 'GET') {
      const clientToken = request.headers.get('X-Aura-Device-Token');
      if (!clientToken || clientToken !== env.AURA_SECRET_TOKEN) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      }

      // Query latest 50 telemetry logs from D1 SQLite
      const { results } = await env.AURA_DB.prepare(
        `SELECT * FROM telemetry_logs ORDER BY timestamp DESC LIMIT 50`
      ).all();

      return Response.json({ success: true, results });
    }

