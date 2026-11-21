import { Hono } from 'hono';

export interface Env {
  DB: D1Database;
  /** Off unless the string is exactly "true". Email also requires the DB feature flags. */
  EMAIL_ENABLED: string;
}

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', async (c) => {
  await c.env.DB.prepare('SELECT 1 AS ok').first();
  return c.json({
    ok: true,
    service: 'central-pa-notary-api',
    email_enabled: c.env.EMAIL_ENABLED === 'true',
  });
});

export default app;
