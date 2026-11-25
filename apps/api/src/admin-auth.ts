/**
 * Admin authorization. The request host is not a security boundary.
 * Stored role `readonly` is the staff role. `notary` is accepted when present.
 */

export type AppRole = 'owner' | 'admin' | 'notary' | 'staff';

export interface EnvAuth {
  DB: D1Database;
  ENVIRONMENT?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
}

export interface AdminPrincipal {
  id: string;
  email: string;
  role: AppRole;
}

interface AdminRow {
  id: string;
  email: string;
  role: string;
  is_active: number;
  revoked_at: string | null;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface JwtPayload {
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
}

const JWKS_TTL_MS = 60 * 60 * 1000;
type AccessJwk = JsonWebKey & { kid?: string };

let jwksCache: { url: string; keys: AccessJwk[]; fetchedAt: number } | null = null;

export function clearJwksCache(): void {
  jwksCache = null;
}

export function devBypassAllowed(environment: string | undefined): boolean {
  return environment === 'local';
}

export function toAppRole(dbRole: string): AppRole | null {
  switch (dbRole) {
    case 'owner':
      return 'owner';
    case 'admin':
      return 'admin';
    case 'notary':
      return 'notary';
    case 'staff':
    case 'readonly':
      return 'staff';
    default:
      return null;
  }
}

const OWNER_ONLY = [
  /^\/api\/admin\/users(?:\/|$)/,
  /^\/api\/admin\/exports(?:\/|$)/,
  /^\/api\/admin\/backups(?:\/|$)/,
];
const OWNER_WRITES = [
  /^\/api\/admin\/pricing-settings(?:\/|$)/,
  /^\/api\/admin\/statutory-schedules(?:\/|$)/,
  /^\/api\/admin\/settings(?:\/|$)/,
];

export function roleAllows(method: string, path: string, role: AppRole): boolean {
  if (OWNER_ONLY.some((re) => re.test(path))) return role === 'owner';
  const write = method !== 'GET' && method !== 'HEAD';
  if (write && OWNER_WRITES.some((re) => re.test(path))) return role === 'owner';
  if (role === 'owner') return true;
  if (role === 'staff') return !write;
  return role === 'admin' || role === 'notary';
}

function jsonError(status: 401 | 403 | 503, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

function b64urlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeJson<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(part))) as T;
}

async function loadJwks(url: string): Promise<AccessJwk[]> {
  const now = Date.now();
  if (jwksCache && jwksCache.url === url && now - jwksCache.fetchedAt < JWKS_TTL_MS)
    return jwksCache.keys;
  const response = await fetch(url);
  if (!response.ok) throw new Error('jwks');
  const body = (await response.json()) as { keys?: AccessJwk[] };
  const keys = body.keys ?? [];
  jwksCache = { url, keys, fetchedAt: now };
  return keys;
}

async function verifyAccessJwt(
  token: string,
  teamDomain: string,
  aud: string,
  nowSec: number,
): Promise<JwtPayload> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('shape');
  const [h, p, s] = parts as [string, string, string];
  const header = decodeJson<JwtHeader>(h);
  if (header.alg !== 'RS256') throw new Error('alg');
  const keys = await loadJwks(`https://${teamDomain}/cdn-cgi/access/certs`);
  const jwk = keys.find((key) => key.kid === header.kid) ?? (header.kid ? undefined : keys[0]);
  if (!jwk) throw new Error('kid');
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlToBytes(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new Error('sig');
  const payload = decodeJson<JwtPayload>(p);
  const audOk = payload.aud === aud || (Array.isArray(payload.aud) && payload.aud.includes(aud));
  if (!audOk) throw new Error('aud');
  if (payload.iss !== `https://${teamDomain}`) throw new Error('iss');
  if (payload.exp == null || payload.exp <= nowSec) throw new Error('exp');
  if (payload.nbf != null && payload.nbf > nowSec) throw new Error('nbf');
  if (!payload.email) throw new Error('email');
  return payload;
}

async function loadUser(db: D1Database, email: string): Promise<AdminPrincipal | Response> {
  const row = await db
    .prepare(
      `SELECT id, email, role, is_active, revoked_at FROM admin_users WHERE email = ? COLLATE NOCASE`,
    )
    .bind(email)
    .first<AdminRow>();
  if (!row || row.is_active !== 1 || row.revoked_at) {
    return jsonError(403, 'forbidden', 'Unknown or inactive admin');
  }
  const role = toAppRole(row.role);
  if (!role) return jsonError(403, 'forbidden', 'Unknown role');
  return { id: row.id, email: row.email, role };
}

export async function authorizeAdmin(
  env: EnvAuth,
  request: Request,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<AdminPrincipal | Response> {
  if (devBypassAllowed(env.ENVIRONMENT)) {
    const devEmail = request.headers.get('X-Dev-Admin-Email');
    if (devEmail) return loadUser(env.DB, devEmail);
  }
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return jsonError(503, 'misconfigured', 'Cloudflare Access is not configured');
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return jsonError(401, 'unauthenticated', 'Missing admin JWT');
  let payload: JwtPayload;
  try {
    payload = await verifyAccessJwt(token, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD, nowSec);
  } catch {
    return jsonError(401, 'unauthenticated', 'Invalid admin JWT');
  }
  return loadUser(env.DB, payload.email ?? '');
}
