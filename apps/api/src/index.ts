import { Hono } from 'hono';
import { authorizeAdmin, roleAllows, type AdminPrincipal, type EnvAuth } from './admin-auth.ts';
import { mountAdmin } from './mount-admin.ts';
import { mountPublic } from './mount-public.ts';
import { handleQrRequest } from './qr.ts';

export interface Env extends EnvAuth {
  DB: D1Database;
  /** Off unless the string is exactly "true". Email also requires the DB feature flags. Resend is not called. */
  EMAIL_ENABLED: string;
  /** Mapbox public token. Set with `wrangler secret put MAPBOX_TOKEN`. Never commit it. */
  MAPBOX_TOKEN?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  PREVIEW_TOKEN_KEY?: string;
  ASSETS?: Fetcher;
}

type Vars = { adminUser: AdminPrincipal };

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.get('/api/health', async (c) => {
  await c.env.DB.prepare('SELECT 1 AS ok').first();
  return c.json({
    ok: true,
    service: 'cpn-api',
    email_enabled: c.env.EMAIL_ENABLED === 'true',
  });
});

app.get('/q/:code', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') ?? c.req.header('x-forwarded-for') ?? 'unknown';
  return handleQrRequest(c.env.DB, c.req.param('code'), c.req.query('when') ?? null, ip);
});

app.use('/api/admin/*', async (c, next) => {
  const auth = await authorizeAdmin(c.env, c.req.raw);
  if (auth instanceof Response) return auth;
  if (!roleAllows(c.req.method, c.req.path, auth.role)) {
    return c.json({ error: { code: 'forbidden', message: 'Role not permitted' } }, 403);
  }
  c.set('adminUser', auth);
  await next();
});

app.get('/api/admin/me', (c) => {
  const user = c.get('adminUser');
  return c.json({ user: { id: user.id, email: user.email, role: user.role } });
});

mountPublic(app as never);
mountAdmin(app as never);

/**
 * Booking HTML is only for the public host. Admin HTML is only for the Access-protected host.
 * These are the canonical asset paths, not the index.html files. With
 * html_handling = drop-trailing-slash, /book/index.html 307s to /book and
 * /admin/index.html 307s to /admin. Returning that redirect makes the browser
 * request the folder path, which this Worker would rewrite to index.html again.
 */
export function htmlEntry(host: string): '/book' | '/admin' | null {
  const name = host.split(':')[0];
  if (name === 'book.centralpanotary.com') return '/book';
  if (name === 'app.centralpanotary.com') return '/admin';
  return null;
}

/** Hashed bundles stay on /assets/*. Every other host path is that host's SPA entry. */
export function staticPath(host: string, path: string): string | null {
  const entry = htmlEntry(host);
  if (!entry) return null;
  if (path === '/assets' || path.startsWith('/assets/')) return path;
  return entry;
}

app.all('*', async (c) => {
  const path = c.req.path;
  if (path.startsWith('/api') || path.startsWith('/q/') || path === '/q') {
    return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  }
  const host = c.req.header('host') || new URL(c.req.url).host;
  const assetPath = staticPath(host, path);
  if (!assetPath) {
    return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  }
  if (!c.env.ASSETS) return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  const url = new URL(c.req.url);
  url.pathname = assetPath;
  return c.env.ASSETS.fetch(new Request(url.toString(), c.req.raw));
});

export default app;
