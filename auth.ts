export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function generatePairingCode(length = 6): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function generateSessionToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function extractClientToken(request: Request): string | null {
  const auth = request.headers.get("Authorization");
  if (auth && auth.startsWith("Bearer ")) {
    return auth.slice("Bearer ".length).trim();
  }
  return request.headers.get("X-Aura-Device-Token");
}

export async function authorizeRequest(
  request: Request,
  env: { AURA_DB: any; AURA_SECRET_TOKEN?: string },
  requiredScope: string
): Promise<boolean> {
  const token = extractClientToken(request);
  if (!token) return false;

  if (env.AURA_SECRET_TOKEN && token === env.AURA_SECRET_TOKEN) {
    return true;
  }

  const tokenHash = await sha256Hex(token);
  const session = await env.AURA_DB.prepare(
    "SELECT scopes, expires_at FROM device_sessions WHERE token_hash = ?"
  )
    .bind(tokenHash)
    .first();

  if (!session || Number(session.expires_at) <= Date.now()) {
    return false;
  }

  const granted: string[] = JSON.parse(session.scopes || "[]");
  return granted.includes(requiredScope);
}
