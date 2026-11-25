import app from '../src/index.ts';
import { clearJwksCache, devBypassAllowed, roleAllows } from '../src/admin-auth.ts';

const failures: string[] = [];
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log('  PASS', name);
  else {
    failures.push(detail ? `${name} ${detail}` : name);
    console.log('  FAIL', name, detail);
  }
}

check(
  'local is the only bypass environment',
  devBypassAllowed('local') &&
    !devBypassAllowed('staging') &&
    !devBypassAllowed('production') &&
    !devBypassAllowed(undefined),
);
check('staff cannot post users', roleAllows('POST', '/api/admin/users', 'staff') === false);
check('notary cannot post users', roleAllows('POST', '/api/admin/users', 'notary') === false);
check('owner can post users', roleAllows('POST', '/api/admin/users', 'owner') === true);
check('notary can read requests', roleAllows('GET', '/api/admin/requests', 'notary') === true);
check('staff can read requests', roleAllows('GET', '/api/admin/requests', 'staff') === true);
check(
  'staff cannot confirm',
  roleAllows('POST', '/api/admin/requests/abc/actions', 'staff') === false,
);

const team = 'team.cloudflareaccess.com';
const aud = 'aud-expected';
const pair = await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  },
  true,
  ['sign', 'verify'],
);
const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
publicJwk.kid = 'k1';
publicJwk.alg = 'RS256';
publicJwk.use = 'sig';

function b64url(bytes: Uint8Array): string {
  let raw = '';
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}
function part(value: unknown): string {
  return b64url(new TextEncoder().encode(JSON.stringify(value)));
}
async function sign(
  payload: Record<string, unknown>,
  key: CryptoKey = pair.privateKey,
): Promise<string> {
  const h = part({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const p = part(payload);
  const sig = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${h}.${p}`)),
  );
  return `${h}.${p}.${b64url(sig)}`;
}

const users: Record<
  string,
  { id: string; email: string; role: string; is_active: number; revoked_at: string | null }
> = {
  'owner@x.test': {
    id: 'U_OWNER',
    email: 'owner@x.test',
    role: 'owner',
    is_active: 1,
    revoked_at: null,
  },
  'staff@x.test': {
    id: 'U_STAFF',
    email: 'staff@x.test',
    role: 'readonly',
    is_active: 1,
    revoked_at: null,
  },
  'notary@x.test': {
    id: 'U_NOTARY',
    email: 'notary@x.test',
    role: 'notary',
    is_active: 1,
    revoked_at: null,
  },
};

let jwksFetches = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  jwksFetches += 1;
  if (url === `https://${team}/cdn-cgi/access/certs`) {
    return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
  }
  return new Response('no', { status: 404 });
}) as typeof fetch;

function dbFor(emailLookup: typeof users) {
  return {
    prepare(sql: string) {
      const state = { args: [] as unknown[] };
      const stmt = {
        bind(...args: unknown[]) {
          state.args = args;
          return stmt;
        },
        async first() {
          if (sql.includes('admin_users')) {
            const email = String(state.args[0] ?? '').toLowerCase();
            return emailLookup[email] ?? null;
          }
          return { ok: 1 };
        },
      };
      return stmt;
    },
  };
}

const baseEnv = {
  DB: dbFor(users),
  EMAIL_ENABLED: 'false',
  ASSETS: { fetch: () => Promise.resolve(new Response()) },
  ENVIRONMENT: 'production',
  ACCESS_TEAM_DOMAIN: team,
  ACCESS_AUD: aud,
};

async function admin(path: string, init: RequestInit, env: Record<string, unknown> = baseEnv) {
  return app.request(`http://app.centralpanotary.com${path}`, init, env);
}

const now = Math.floor(Date.now() / 1000);
clearJwksCache();
jwksFetches = 0;
const good = await sign({
  email: 'owner@x.test',
  aud,
  iss: `https://${team}`,
  exp: now + 600,
  nbf: now - 10,
});
const happy = await admin('/api/admin/me', { headers: { 'Cf-Access-Jwt-Assertion': good } });
const happyBody = (await happy.json()) as { user: { role: string; email: string } };
check(
  'happy path',
  happy.status === 200 &&
    happyBody.user.role === 'owner' &&
    happyBody.user.email === 'owner@x.test',
  String(happy.status),
);
const again = await admin('/api/admin/me', { headers: { 'Cf-Access-Jwt-Assertion': good } });
check('jwks is cached', again.status === 200 && jwksFetches === 1, String(jwksFetches));

const missing = await admin('/api/admin/me', {});
check('missing JWT is 401', missing.status === 401);

const badAud = await sign({
  email: 'owner@x.test',
  aud: 'other',
  iss: `https://${team}`,
  exp: now + 600,
});
check(
  'bad aud is 401',
  (await admin('/api/admin/me', { headers: { 'Cf-Access-Jwt-Assertion': badAud } })).status === 401,
);

const expired = await sign({ email: 'owner@x.test', aud, iss: `https://${team}`, exp: now - 5 });
check(
  'expired is 401',
  (await admin('/api/admin/me', { headers: { 'Cf-Access-Jwt-Assertion': expired } })).status ===
    401,
);

const unknown = await sign({ email: 'nobody@x.test', aud, iss: `https://${team}`, exp: now + 600 });
check(
  'unknown user is 403',
  (await admin('/api/admin/me', { headers: { 'Cf-Access-Jwt-Assertion': unknown } })).status ===
    403,
);

const staffJwt = await sign({ email: 'staff@x.test', aud, iss: `https://${team}`, exp: now + 600 });
const wrong = await admin('/api/admin/users', {
  method: 'POST',
  headers: { 'Cf-Access-Jwt-Assertion': staffJwt },
});
check('wrong role is 403', wrong.status === 403);
const staffRead = await admin('/api/admin/me', {
  headers: { 'Cf-Access-Jwt-Assertion': staffJwt },
});
check('staff can read', staffRead.status === 200);

const notaryJwt = await sign({
  email: 'notary@x.test',
  aud,
  iss: `https://${team}`,
  exp: now + 600,
});
check(
  'notary cannot manage users',
  (
    await admin('/api/admin/users', {
      method: 'POST',
      headers: { 'Cf-Access-Jwt-Assertion': notaryJwt },
    })
  ).status === 403,
);

const mis = await admin(
  '/api/admin/me',
  {},
  { ...baseEnv, ACCESS_AUD: undefined, ENVIRONMENT: 'production' },
);
check('misconfigured is 503', mis.status === 503);

const bypassProd = await admin(
  '/api/admin/me',
  { headers: { 'X-Dev-Admin-Email': 'owner@x.test' } },
  { ...baseEnv, ENVIRONMENT: 'production' },
);
check('prod ignores dev bypass', bypassProd.status === 401);
const bypassStage = await admin(
  '/api/admin/me',
  { headers: { 'X-Dev-Admin-Email': 'owner@x.test' } },
  { ...baseEnv, ENVIRONMENT: 'staging' },
);
check('staging ignores dev bypass', bypassStage.status === 401);
const bypassLocal = await admin(
  '/api/admin/me',
  { headers: { 'X-Dev-Admin-Email': 'owner@x.test' } },
  { ...baseEnv, ENVIRONMENT: 'local', ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined },
);
check('local bypass works', bypassLocal.status === 200);

globalThis.fetch = realFetch;
clearJwksCache();

if (failures.length) {
  console.error(failures.join('\n'));
  throw new Error(`${failures.length} admin auth test(s) failed`);
}
console.log('admin auth tests passed');
