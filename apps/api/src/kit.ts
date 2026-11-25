/** Shared helpers for the Worker. No Firebase. No Google. */

export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function ulid(now = Date.now()): string {
  let time = '';
  let stamp = now;
  for (let i = 0; i < 10; i += 1) {
    time = CROCKFORD[stamp % 32] + time;
    stamp = Math.floor(stamp / 32);
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let rand = '';
  for (const byte of bytes) rand += CROCKFORD[byte % 32];
  return (time + rand).slice(0, 26);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function jsonError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Response {
  return Response.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });
}

export async function one<T>(db: D1Database, sql: string, ...args: unknown[]): Promise<T | null> {
  const row = await db
    .prepare(sql)
    .bind(...args)
    .first<T>();
  return row ?? null;
}

export async function many<T>(db: D1Database, sql: string, ...args: unknown[]): Promise<T[]> {
  const result = await db
    .prepare(sql)
    .bind(...args)
    .all<T>();
  return result.results ?? [];
}

export function bool(value: number | null | undefined): boolean {
  return value === 1;
}

export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stable(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function dbError(error: unknown): Response | null {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('statutory') || message.includes('e-fee')) {
    return jsonError(422, 'statutory_cap_exceeded', message);
  }
  if (
    message.includes('immutable') ||
    message.includes('frozen') ||
    message.includes('append-only')
  ) {
    return jsonError(409, 'immutable_record', message);
  }
  if (
    message.includes('illegal') ||
    message.includes('overlap') ||
    message.includes('confirmation requires') ||
    message.includes('agreement')
  ) {
    return jsonError(409, 'conflict', message);
  }
  return null;
}

export async function runBatch(
  db: D1Database,
  statements: D1PreparedStatement[],
): Promise<Response | null> {
  try {
    await db.batch(statements);
    return null;
  } catch (error) {
    return (
      dbError(error) ??
      jsonError(500, 'internal', error instanceof Error ? error.message : 'write failed')
    );
  }
}

/** Minimal PDF so invoice, receipt, and quote downloads are real files without the print package. */
export function simplePdf(title: string, lines: string[]): Uint8Array {
  const text = [title, ...lines].join('\n').replace(/[()\\]/g, ' ');
  const stream = `BT /F1 12 Tf 72 720 Td (${text.slice(0, 400)}) Tj ET`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xref = body.length;
  body += `xref\n0 ${offsets.length}\n`;
  body += '0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer << /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}

export function pdfResponse(bytes: Uint8Array, filename: string): Response {
  return new Response(bytes, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${filename}"`,
    },
  });
}

const PREVIEW_STUB_KEY = 'cpn-preview-stub-v1';

export async function signPreview(
  envKey: string | undefined,
  payload: Record<string, unknown>,
): Promise<string> {
  const body = btoa(stable(payload)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(envKey && envKey.length > 0 ? envKey : PREVIEW_STUB_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const mac = btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  return `${body}.${mac}`;
}

export async function readPreview(
  envKey: string | undefined,
  token: string,
): Promise<Record<string, unknown> | null> {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = await signPreview(
    envKey,
    JSON.parse(atob(body.replaceAll('-', '+').replaceAll('_', '/'))),
  );
  if (expected !== token) return null;
  return JSON.parse(atob(body.replaceAll('-', '+').replaceAll('_', '/'))) as Record<
    string,
    unknown
  >;
}
