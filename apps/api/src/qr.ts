/** GET /q/{code}. Always 302 or 429. Never 404. */

export const QR_RATE_LIMIT_PER_MINUTE = 120;

const WHEN_VALUES = new Set(['asap', 'already_here', 'future']);

export type QrOutcome = 'redirect' | 'unknown' | 'location_inactive';

export interface QrCodeRow {
  id: string;
  code_active: number;
  service_type_code: string;
  location_id: string;
  location_active: number;
}

export function qrLocationPath(
  code: string,
  row: QrCodeRow | null,
  when: string | null,
): { path: string; outcome: QrOutcome } {
  const whenParam = when && WHEN_VALUES.has(when) ? when : null;
  if (!row || row.code_active !== 1) {
    const params = new URLSearchParams({ qr: code, qr_status: 'unknown' });
    return { path: `/book?${params.toString()}`, outcome: 'unknown' };
  }
  const params = new URLSearchParams({
    service: row.service_type_code,
    special_location_id: row.location_id,
    source: 'qr',
    qr: code,
  });
  if (row.location_active !== 1) params.set('qr_status', 'location_inactive');
  if (whenParam) params.set('when', whenParam);
  return {
    path: `/book?${params.toString()}`,
    outcome: row.location_active === 1 ? 'redirect' : 'location_inactive',
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function minuteWindow(now: Date): string {
  return now.toISOString().slice(0, 16);
}

export async function handleQrRequest(
  db: D1Database,
  code: string,
  when: string | null,
  ip: string,
  now = new Date(),
): Promise<Response> {
  const windowStart = minuteWindow(now);
  const ipHash = await sha256Hex(`q:${ip}`);
  const bucket = await db
    .prepare(
      `INSERT INTO rate_limit_buckets (bucket_key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(bucket_key, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(ipHash, windowStart)
    .first<{ count: number }>();
  if ((bucket?.count ?? 1) > QR_RATE_LIMIT_PER_MINUTE) {
    return Response.json(
      { error: { code: 'rate_limited', message: 'Too many QR scans' } },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }
  const row = await db
    .prepare(
      `SELECT q.id, q.is_active AS code_active, q.service_type_code, q.location_id,
              l.is_active AS location_active
       FROM qr_codes q
       JOIN locations l ON l.id = q.location_id
       WHERE q.code = ?`,
    )
    .bind(code)
    .first<QrCodeRow>();
  const target = qrLocationPath(code, row, when);
  await db
    .prepare(
      `INSERT INTO qr_scan_log (id, code, qr_code_id, outcome, scanned_at, ip_hash)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), code, row?.id ?? null, target.outcome, now.toISOString(), ipHash)
    .run();
  return new Response(null, { status: 302, headers: { Location: target.path } });
}
