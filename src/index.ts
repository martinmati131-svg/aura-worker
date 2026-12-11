export interface Env {
  AI: Ai;
  DB?: D1Database;
  AUTH_EMAIL?: string;
  AUTH_PASSWORD?: string;
  TOKEN_SECRET?: string;
}

const ALLOWED_ORIGINS = new Set([
  "https://powerdreams.top",
  "https://www.powerdreams.top",
]);

function corsHeaders(origin: string | null): HeadersInit {
  const allowedOrigin = origin && ALLOWED_ORIGINS.has(origin)
    ? origin
    : "https://powerdreams.top";

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Aura-Device-Token",
    "Vary": "Origin",
  };
}

function jsonResponse(data: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(origin),
    },
  });
}

async function createSessionToken(email: string, env: Env): Promise<string> {
  const payload = `${email}:${Date.now()}:${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  const keyData = encoder.encode(env.TOKEN_SECRET || "dev-change-me");
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(payload));
  const sigHex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${btoa(payload)}.${sigHex}`;
}

async function handleLogin(request: Request, env: Env, origin: string | null): Promise<Response> {
  let body: { email?: string; password?: string; remember?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload." }, 400, origin);
  }

  const email = (body.email || "").trim().toLowerCase();
  const password = body.password || "";

  if (!email || !password) {
    return jsonResponse({ error: "Email and password are required." }, 400, origin);
  }

  const expectedEmail = (env.AUTH_EMAIL || "").trim().toLowerCase();
  const expectedPassword = env.AUTH_PASSWORD || "";

  if (!expectedEmail || !expectedPassword) {
    return jsonResponse({ error: "Auth credentials not configured on Worker." }, 500, origin);
  }

  if (email !== expectedEmail || password !== expectedPassword) {
    return jsonResponse({ error: "Invalid email or password." }, 401, origin);
  }

  const token = await createSessionToken(email, env);
  const ttlSeconds = body.remember ? 60 * 60 * 24 * 14 : 60 * 60 * 12;

  if (env.DB) {
    try {
      await env.DB.prepare(
        "INSERT INTO sessions (token, email, expires_at) VALUES (?1, ?2, ?3)"
      )
        .bind(token, email, Math.floor(Date.now() / 1000) + ttlSeconds)
        .run();
    } catch {}
  }

  return jsonResponse(
    {
      ok: true,
      token,
      expiresIn: ttlSeconds,
      user: { email },
    },
    200,
    origin
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (url.pathname === "/api/ai" && request.method === "POST") {
      const body = await request.json().catch(() => ({} as { prompt?: string }));
      const prompt = (body.prompt || "What is the origin of the phrase 'Hello, World'?").trim();
      const answer = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", { prompt });
      return jsonResponse({ ok: true, answer }, 200, origin);
    }

    if (url.pathname === "/api/login" && request.method === "POST") {
      return handleLogin(request, env, origin);
    }

    return jsonResponse({ error: "Not found" }, 404, origin);
  },
};
