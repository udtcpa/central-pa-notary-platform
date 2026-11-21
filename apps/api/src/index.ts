import { Hono } from 'hono';

export interface Env {
  DB: D1Database;
  /** Off unless the string is exactly "true". Email also requires the DB feature flags. */
  EMAIL_ENABLED: string;
  ASSETS: Fetcher;
}

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', async (c) => {
  await c.env.DB.prepare('SELECT 1 AS ok').first();
  return c.json({
    ok: true,
    service: 'cpn-api',
    email_enabled: c.env.EMAIL_ENABLED === 'true',
  });
});

/** Booking HTML is only for the public host. Admin HTML is only for the Access-protected host. */
function htmlEntry(host: string): '/book/index.html' | '/admin/index.html' | null {
  const name = host.split(':')[0];
  if (name === 'book.centralpanotary.com') return '/book/index.html';
  if (name === 'app.centralpanotary.com') return '/admin/index.html';
  return null;
}

app.all('*', async (c) => {
  const path = c.req.path;
  if (path.startsWith('/api') || path.startsWith('/q/') || path === '/q') {
    return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  }
  const entry = htmlEntry(c.req.header('host') ?? '');
  if (!entry) {
    return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  }
  const url = new URL(entry, c.req.url);
  return c.env.ASSETS.fetch(new Request(url.toString(), c.req.raw));
});

export default app;
