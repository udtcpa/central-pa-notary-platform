import type { Hono } from 'hono';
import type { AdminPrincipal } from './admin-auth.ts';
import { normalizePayeeHandle } from './payee-handle.ts';
import {
  correctInvoice,
  createQuoteRevision,
  previewQuoteRevision,
  sendQuoteRevision,
} from './revisions.ts';
import {
  jsonError,
  many,
  nowIso,
  one,
  pdfResponse,
  runBatch,
  sha256Hex,
  simplePdf,
  ulid,
} from './kit.ts';

interface EnvMaps {
  DB: D1Database;
  EMAIL_ENABLED?: string;
}

type App = Hono<{ Bindings: EnvMaps; Variables: { adminUser: AdminPrincipal } }>;

const ACTION_STATUS: Record<string, string> = {
  mark_reviewing: 'awaiting_admin_review',
  require_revision: 'quote_revision_required',
  start: 'in_progress',
  complete: 'completed',
  no_show: 'no_show',
  await_final_confirmation: 'awaiting_final_confirmation',
  decline: 'declined',
  cancel: 'canceled',
  incomplete: 'incomplete',
  request_info: 'more_info_needed',
};

async function deviceFromBearer(db: D1Database, header: string | undefined) {
  const token = header?.replace(/^Bearer\s+/i, '') ?? '';
  if (!token) return null;
  const hash = await sha256Hex(token);
  return one<{ id: string; revoked_at: string | null }>(
    db,
    'SELECT id, revoked_at FROM devices WHERE credential_sha256 = ?',
    hash,
  );
}

export function mountAdmin(app: App): void {
  app.get('/api/admin/requests', async (c) => {
    const items = await many<Record<string, unknown>>(
      c.env.DB,
      `SELECT r.id AS request_id, r.request_number AS request_reference, r.service_type_code AS service_type,
              r.timing_type, r.requested_start_at, r.location_address AS location_display, r.urgency, r.status,
              r.needs_review, r.review_flags, r.created_at AS received_at, cu.full_legal_name AS customer_name,
              v.total_cents AS quoted_total_cents, v.is_provisional AS quote_is_provisional
       FROM appointment_requests r
       JOIN customers cu ON cu.id = r.customer_id
       LEFT JOIN quotes q ON q.request_id = r.id
       LEFT JOIN quote_versions v ON v.id = q.current_version_id
       ORDER BY CASE r.urgency WHEN 'asap' THEN 0 ELSE 1 END, r.created_at DESC`,
    );
    return c.json({
      items: items.map((row) => ({
        ...row,
        admin_url: `https://app.centralpanotary.com/requests/${String((row as { request_id: string }).request_id)}`,
        request_reference: String((row as { request_reference: number }).request_reference),
        needs_review: (row as { needs_review: number }).needs_review === 1,
        review_flags: JSON.parse(String((row as { review_flags: string }).review_flags ?? '[]')),
        quote_is_provisional:
          (row as { quote_is_provisional: number | null }).quote_is_provisional === 1,
      })),
      page: { next_cursor: null, total: items.length },
    });
  });

  app.get('/api/admin/requests/:request_id', async (c) => {
    const row = await one<Record<string, unknown>>(
      c.env.DB,
      `SELECT r.*, cu.full_legal_name AS customer_name FROM appointment_requests r
       JOIN customers cu ON cu.id = r.customer_id WHERE r.id = ?`,
      c.req.param('request_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Request not found');
    return c.json(row);
  });

  app.get('/api/admin/requests/:request_id/feasibility', async (c) => {
    const row = await one<{
      total_cents: number | null;
      subtotal_statutory_cents: number | null;
      subtotal_travel_coordination_cents: number | null;
      route_round_trip_miles_x100: number | null;
      route_one_way_duration_seconds: number | null;
      expected_duration_minutes: number | null;
      departure_location_id: string | null;
    }>(
      c.env.DB,
      `SELECT v.total_cents, v.subtotal_statutory_cents, v.subtotal_travel_coordination_cents,
              r.route_round_trip_miles_x100, r.route_one_way_duration_seconds, r.expected_duration_minutes,
              r.departure_location_id
       FROM appointment_requests r
       LEFT JOIN quotes q ON q.request_id = r.id
       LEFT JOIN quote_versions v ON v.id = q.current_version_id
       WHERE r.id = ?`,
      c.req.param('request_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Request not found');
    const target = await one<{ private_value_target_cents: number | null }>(
      c.env.DB,
      'SELECT private_value_target_cents FROM business_settings_versions ORDER BY version_number DESC LIMIT 1',
    );
    const origin = await one<{ name: string; dispatch_origin_type: string | null }>(
      c.env.DB,
      'SELECT name, dispatch_origin_type FROM locations WHERE id = ?',
      row.departure_location_id ?? '',
    );
    return c.json({
      estimated_gross_revenue_cents: row.total_cents ?? 0,
      statutory_subtotal_cents: row.subtotal_statutory_cents ?? 0,
      travel_admin_subtotal_cents: row.subtotal_travel_coordination_cents ?? 0,
      round_trip_miles_x100: row.route_round_trip_miles_x100,
      estimated_travel_minutes:
        row.route_one_way_duration_seconds == null
          ? null
          : Math.round(row.route_one_way_duration_seconds / 60),
      expected_duration_minutes: row.expected_duration_minutes,
      total_time_commitment_minutes: row.expected_duration_minutes,
      departure: {
        location_id: row.departure_location_id,
        type: origin?.dispatch_origin_type ?? 'home_base',
        label: origin?.name ?? 'Origin not set',
      },
      route_source: row.route_round_trip_miles_x100 == null ? 'unavailable' : 'admin_manual',
      conflicts: [],
      private_value_target_cents: target?.private_value_target_cents ?? null,
      meets_value_target:
        target?.private_value_target_cents == null || row.total_cents == null
          ? null
          : row.total_cents >= target.private_value_target_cents,
    });
  });

  app.patch('/api/admin/requests/:request_id', async (c) => {
    const body = (await c.req.json()) as Record<string, unknown>;
    const allowed = [
      'location_address',
      'special_instructions',
      'needs_review',
      'expected_duration_minutes',
      'travel_buffer_minutes',
      'departure_location_id',
    ];
    const sets: string[] = [];
    const args: unknown[] = [];
    for (const key of allowed) {
      if (key in body) {
        sets.push(`${key} = ?`);
        args.push(body[key]);
      }
    }
    if (!sets.length) return jsonError(400, 'bad_request', 'No editable fields');
    sets.push('updated_at = ?');
    args.push(nowIso(), c.req.param('request_id'));
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(`UPDATE appointment_requests SET ${sets.join(', ')} WHERE id = ?`).bind(
        ...args,
      ),
    ]);
    if (failed) return failed;
    return c.json({ ok: true });
  });

  app.post('/api/admin/requests/:request_id/actions', async (c) => {
    const body = (await c.req.json()) as Record<string, string>;
    const admin = c.get('adminUser');
    const at = nowIso();
    if (body.action === 'propose') {
      await c.env.DB.prepare(
        `INSERT INTO appointment_proposals (id, request_id, kind, proposed_start_at, proposed_end_at, proposed_location_text, message, status, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?)`,
      )
        .bind(
          ulid(),
          c.req.param('request_id'),
          body.kind,
          body.proposed_start_at ?? null,
          body.proposed_end_at ?? null,
          body.proposed_location_text ?? null,
          body.message ?? null,
          at,
          admin.id,
        )
        .run();
      return c.json({ ok: true, confirms_appointment: false });
    }
    if (body.action === 'confirm') {
      const failed = await runBatch(c.env.DB, [
        c.env.DB.prepare(
          `UPDATE appointment_requests SET status = 'confirmed', status_actor_type = 'admin', status_actor_id = ?,
           confirmed_by = ?, confirmed_at = ?, confirmed_start_at = ?, confirmed_end_at = ?, confirmed_location_text = ?,
           confirmed_instructions = ?, confirmed_quote_version_id = ?, conflict_override_reason = ?, status_changed_at = ?, status_reason = ?
           WHERE id = ?`,
        ).bind(
          admin.id,
          admin.id,
          at,
          body.confirmed_start_at,
          body.confirmed_end_at ?? null,
          body.confirmed_location_text ?? null,
          body.confirmed_instructions ?? null,
          body.quote_version_id,
          body.conflict_override_reason ?? null,
          at,
          body.reason ?? null,
          c.req.param('request_id'),
        ),
      ]);
      if (failed) return failed;
      const status = await one<{ status: string }>(
        c.env.DB,
        'SELECT status FROM appointment_requests WHERE id = ?',
        c.req.param('request_id'),
      );
      return c.json({
        status: status?.status,
        confirms_appointment: status?.status === 'confirmed',
      });
    }
    const next = ACTION_STATUS[body.action ?? ''];
    if (!next) return jsonError(400, 'bad_request', 'Unknown action');
    if (
      (body.action === 'decline' || body.action === 'cancel' || body.action === 'incomplete') &&
      !body.reason
    ) {
      return jsonError(422, 'validation_failed', 'Reason is required');
    }
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE appointment_requests SET status = ?, status_actor_type = 'admin', status_actor_id = ?, status_changed_at = ?, status_reason = ? WHERE id = ?`,
      ).bind(next, admin.id, at, body.reason ?? null, c.req.param('request_id')),
    ]);
    if (failed) return failed;
    return c.json({ status: next, confirms_appointment: false });
  });

  app.post('/api/admin/requests/:request_id/portal-link', async (c) => {
    const row = await one<{ customer_id: string }>(
      c.env.DB,
      'SELECT customer_id FROM appointment_requests WHERE id = ?',
      c.req.param('request_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Request not found');
    const token = ulid() + ulid();
    const at = nowIso();
    const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO portal_tokens (id, request_id, customer_id, token_sha256, kind, created_at, created_by_type, created_by_id, expires_at)
       VALUES (?, ?, ?, ?, 'link', ?, 'admin', ?, ?)`,
    )
      .bind(
        ulid(),
        c.req.param('request_id'),
        row.customer_id,
        await sha256Hex(token),
        at,
        c.get('adminUser').id,
        expires,
      )
      .run();
    return c.json({
      portal_url: `https://book.centralpanotary.com/r/${c.req.param('request_id')}?t=${token}`,
      expires_at: expires,
    });
  });

  app.post('/api/admin/requests/:request_id/resend-acknowledgment', async (c) => {
    const row = await one<{ email: string }>(
      c.env.DB,
      `SELECT cu.email FROM appointment_requests r JOIN customers cu ON cu.id = r.customer_id WHERE r.id = ?`,
      c.req.param('request_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Request not found');
    await c.env.DB.prepare(
      `INSERT INTO notifications (id, channel, recipient_type, recipient_address, event_type, template, request_id, payload_json, status, suppressed_reason, dedupe_key, created_at)
       VALUES (?, 'email', 'customer', ?, 'request_acknowledgment', 'request_acknowledgment', ?, '{}', 'suppressed', 'feature_flag_off', ?, ?)`,
    )
      .bind(ulid(), row.email, c.req.param('request_id'), `resend:${ulid()}`, nowIso())
      .run();
    return c.json({ acknowledgment_email: 'suppressed_feature_off' });
  });

  app.get('/api/admin/requests/:request_id/history', async (c) => {
    const status_history = await many(
      c.env.DB,
      'SELECT * FROM appointment_status_history WHERE request_id = ? ORDER BY changed_at',
      c.req.param('request_id'),
    );
    const audit = await many(
      c.env.DB,
      'SELECT * FROM audit_log WHERE request_id = ? ORDER BY occurred_at',
      c.req.param('request_id'),
    );
    return c.json({ status_history, audit });
  });

  app.get('/api/admin/requests/:request_id/messages', async (c) => {
    const messages = await many(
      c.env.DB,
      'SELECT * FROM messages WHERE request_id = ? ORDER BY created_at',
      c.req.param('request_id'),
    );
    return c.json({ messages });
  });

  app.post('/api/admin/requests/:request_id/messages', async (c) => {
    const body = (await c.req.json()) as { body?: string; kind?: string };
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO messages (id, request_id, sender_type, sender_admin_id, kind, body, created_at) VALUES (?, ?, 'admin', ?, ?, ?, ?)`,
    )
      .bind(
        id,
        c.req.param('request_id'),
        c.get('adminUser').id,
        body.kind ?? 'general',
        body.body ?? '',
        at,
      )
      .run();
    return c.json(
      {
        id,
        sender_type: 'admin',
        kind: body.kind ?? 'general',
        body: body.body ?? '',
        created_at: at,
      },
      201,
    );
  });

  app.post('/api/admin/requests/:request_id/notes', async (c) => {
    const body = (await c.req.json()) as { body?: string };
    const id = ulid();
    await c.env.DB.prepare(
      `INSERT INTO internal_notes (id, request_id, body, author_id, created_at) VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(id, c.req.param('request_id'), body.body ?? '', c.get('adminUser').id, nowIso())
      .run();
    return c.json({ id }, 201);
  });

  app.put('/api/admin/requests/:request_id/checklist', async (c) => {
    const body = (await c.req.json()) as Record<string, unknown>;
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO appointment_checklists (request_id, confirmed_signer_count, total_documents, notarization_count, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(request_id) DO UPDATE SET confirmed_signer_count = excluded.confirmed_signer_count, updated_at = excluded.updated_at`,
    )
      .bind(
        c.req.param('request_id'),
        body.confirmed_signer_count ?? null,
        body.total_documents ?? null,
        body.notarization_count ?? null,
        at,
        c.get('adminUser').id,
      )
      .run();
    return c.json({ ok: true });
  });

  app.put('/api/admin/requests/:request_id/outcome', async (c) => {
    const body = (await c.req.json()) as Record<string, unknown>;
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO appointment_outcomes (request_id, waiting_minutes, incomplete_reason, outcome_notes_internal, waiting_fee_applied, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(request_id) DO UPDATE SET waiting_minutes = excluded.waiting_minutes, incomplete_reason = excluded.incomplete_reason, updated_at = excluded.updated_at`,
    )
      .bind(
        c.req.param('request_id'),
        body.waiting_minutes ?? null,
        body.incomplete_reason ?? null,
        body.outcome_notes_internal ?? null,
        body.waiting_fee_applied ? 1 : 0,
        at,
        c.get('adminUser').id,
      )
      .run();
    const tables = await many<{ name: string }>(
      c.env.DB,
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%journal%'",
    );
    return c.json({ ok: true, journal_tables: tables.map((row) => row.name) });
  });

  app.get('/api/admin/requests/:request_id/parties', async (c) => {
    const parties = await many(
      c.env.DB,
      'SELECT * FROM appointment_parties WHERE request_id = ?',
      c.req.param('request_id'),
    );
    return c.json({ parties });
  });

  app.post('/api/admin/requests/:request_id/parties', async (c) => {
    const body = (await c.req.json()) as {
      role?: string;
      full_name?: string;
      email?: string;
      phone?: string;
      notes?: string;
    };
    const id = ulid();
    await c.env.DB.prepare(
      `INSERT INTO appointment_parties (id, request_id, role, full_name, email, phone, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        c.req.param('request_id'),
        body.role,
        body.full_name ?? null,
        body.email ?? null,
        body.phone ?? null,
        body.notes ?? null,
        nowIso(),
      )
      .run();
    return c.json({ id }, 201);
  });

  app.post('/api/admin/requests/:request_id/shipments', async (c) => {
    const body = (await c.req.json()) as {
      destination?: string;
      carrier?: string;
      tracking_number?: string;
    };
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO shipments (id, request_id, destination, carrier, tracking_number, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        c.req.param('request_id'),
        body.destination ?? '',
        body.carrier ?? null,
        body.tracking_number ?? null,
        at,
        at,
      )
      .run();
    return c.json({ id }, 201);
  });

  app.post(
    '/api/admin/requests/:request_id/change-requests/:change_request_id/resolve',
    async (c) => {
      const body = (await c.req.json()) as { resolution_note?: string };
      await c.env.DB.prepare(
        `UPDATE customer_change_requests SET status = 'resolved', resolved_at = ?, resolved_by = ?, resolution_note = ? WHERE id = ? AND request_id = ?`,
      )
        .bind(
          nowIso(),
          c.get('adminUser').id,
          body.resolution_note ?? null,
          c.req.param('change_request_id'),
          c.req.param('request_id'),
        )
        .run();
      return c.json({ ok: true });
    },
  );

  app.get('/api/admin/quotes', async (c) => {
    const items = await many(
      c.env.DB,
      'SELECT id AS quote_id, request_id, current_version_id, created_at FROM quotes ORDER BY created_at DESC',
    );
    return c.json({ items, page: { next_cursor: null, total: items.length } });
  });

  app.get('/api/admin/quotes/:quote_id', async (c) => {
    const quote = await one<{ request_id: string }>(
      c.env.DB,
      'SELECT request_id FROM quotes WHERE id = ?',
      c.req.param('quote_id'),
    );
    if (!quote) return jsonError(404, 'not_found', 'Quote not found');
    const versions = await many(
      c.env.DB,
      'SELECT * FROM quote_versions WHERE quote_id = ? ORDER BY version_number',
      c.req.param('quote_id'),
    );
    return c.json({ quote_id: c.req.param('quote_id'), request_id: quote.request_id, versions });
  });

  app.post('/api/admin/quotes/:quote_id/versions/preview', async (c) =>
    previewQuoteRevision(c.env.DB, c.req.param('quote_id'), await c.req.json()),
  );
  app.post('/api/admin/quotes/:quote_id/versions', async (c) =>
    createQuoteRevision(
      c.env.DB,
      c.req.param('quote_id'),
      c.get('adminUser').id,
      await c.req.json(),
    ),
  );
  app.post('/api/admin/quotes/:quote_id/versions/:version_number/send', async (c) =>
    sendQuoteRevision(c.env.DB, c.req.param('quote_id'), Number(c.req.param('version_number'))),
  );
  app.post('/api/admin/quotes/:quote_id/versions/:version_number/withdraw', async (c) => {
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE quote_versions SET status = 'withdrawn', withdrawn_at = ? WHERE quote_id = ? AND version_number = ? AND status IN ('draft', 'sent')`,
      ).bind(nowIso(), c.req.param('quote_id'), Number(c.req.param('version_number'))),
    ]);
    if (failed) return failed;
    return c.json({ ok: true });
  });
  app.get('/api/admin/quotes/:quote_id/versions/:version_number/pdf', (c) =>
    pdfResponse(simplePdf('Quote', [c.req.param('quote_id')]), 'quote.pdf'),
  );

  app.get('/api/admin/calendar', async (c) => {
    const appointments = await many(
      c.env.DB,
      `SELECT id, status, confirmed_start_at, confirmed_end_at, requested_start_at FROM appointment_requests WHERE status IN ('confirmed', 'in_progress') OR requested_start_at IS NOT NULL`,
    );
    const blocks = await many(c.env.DB, 'SELECT * FROM calendar_blocks WHERE canceled_at IS NULL');
    return c.json({ appointments, blocks });
  });

  app.post('/api/admin/calendar/blocks', async (c) => {
    const body = (await c.req.json()) as {
      kind?: string;
      starts_at?: string;
      ends_at?: string;
      title?: string;
    };
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO calendar_blocks (id, kind, starts_at, ends_at, title, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        body.kind ?? 'unavailable',
        body.starts_at,
        body.ends_at,
        body.title ?? null,
        c.get('adminUser').id,
        at,
        at,
      )
      .run();
    return c.json({ id }, 201);
  });

  app.patch('/api/admin/calendar/blocks/:block_id', async (c) => {
    await c.env.DB.prepare(
      'UPDATE calendar_blocks SET canceled_at = ?, updated_at = ? WHERE id = ?',
    )
      .bind(nowIso(), nowIso(), c.req.param('block_id'))
      .run();
    return c.json({ ok: true });
  });

  app.get('/api/admin/availability', async (c) => {
    const history = await many(
      c.env.DB,
      'SELECT * FROM availability_mode_events ORDER BY starts_at DESC',
    );
    return c.json({ current: history[0] ?? null, history });
  });

  app.put('/api/admin/availability', async (c) => {
    const body = (await c.req.json()) as { mode?: string; custom_label?: string; note?: string };
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO availability_mode_events (id, mode, custom_label, starts_at, note, set_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        ulid(),
        body.mode,
        body.custom_label ?? null,
        at,
        body.note ?? null,
        c.get('adminUser').id,
        at,
      )
      .run();
    return c.json({ ok: true, blocks_intake: false });
  });

  app.get('/api/admin/customers', async (c) => {
    const items = await many(
      c.env.DB,
      'SELECT id, full_legal_name, mobile_phone, email, created_at, archived_at FROM customers ORDER BY created_at DESC',
    );
    return c.json({ items, page: { next_cursor: null, total: items.length } });
  });

  app.get('/api/admin/customers/:customer_id', async (c) => {
    const customer = await one(
      c.env.DB,
      'SELECT * FROM customers WHERE id = ?',
      c.req.param('customer_id'),
    );
    if (!customer) return jsonError(404, 'not_found', 'Customer not found');
    const requests = await many(
      c.env.DB,
      'SELECT id, status FROM appointment_requests WHERE customer_id = ?',
      c.req.param('customer_id'),
    );
    return c.json({ customer, requests });
  });

  app.patch('/api/admin/customers/:customer_id', async (c) => {
    const body = (await c.req.json()) as { full_legal_name?: string; archived?: boolean };
    if (body.archived) {
      await c.env.DB.prepare('UPDATE customers SET archived_at = ?, updated_at = ? WHERE id = ?')
        .bind(nowIso(), nowIso(), c.req.param('customer_id'))
        .run();
    }
    if (body.full_legal_name) {
      await c.env.DB.prepare(
        'UPDATE customers SET full_legal_name = ?, updated_at = ? WHERE id = ?',
      )
        .bind(body.full_legal_name, nowIso(), c.req.param('customer_id'))
        .run();
    }
    const customer = await one(
      c.env.DB,
      'SELECT * FROM customers WHERE id = ?',
      c.req.param('customer_id'),
    );
    return c.json(customer);
  });

  app.get('/api/admin/customers/:customer_id/export', async (c) => {
    const customer = await one(
      c.env.DB,
      'SELECT * FROM customers WHERE id = ?',
      c.req.param('customer_id'),
    );
    const requests = await many(
      c.env.DB,
      'SELECT * FROM appointment_requests WHERE customer_id = ?',
      c.req.param('customer_id'),
    );
    return c.json({ customer, requests });
  });

  app.get('/api/admin/invoices', async (c) => {
    const items = await many(c.env.DB, 'SELECT * FROM invoices ORDER BY created_at DESC');
    return c.json({ items, page: { next_cursor: null, total: items.length } });
  });

  app.post('/api/admin/invoices', async (c) => {
    const body = (await c.req.json()) as { request_id?: string };
    const request = await one<{ customer_id: string; id: string }>(
      c.env.DB,
      'SELECT id, customer_id FROM appointment_requests WHERE id = ?',
      body.request_id,
    );
    if (!request) return jsonError(404, 'not_found', 'Request not found');
    const customer = await one<{ full_legal_name: string; email: string }>(
      c.env.DB,
      'SELECT full_legal_name, email FROM customers WHERE id = ?',
      request.customer_id,
    );
    const version = await one<{
      id: string;
      statutory_fee_schedule_id: string;
      total_cents: number;
      subtotal_statutory_cents: number;
      subtotal_electronic_cents: number;
      subtotal_travel_coordination_cents: number;
      subtotal_optional_services_cents: number;
      subtotal_discounts_cents: number;
    }>(
      c.env.DB,
      `SELECT v.* FROM quote_versions v JOIN quotes q ON q.id = v.quote_id WHERE q.request_id = ? AND v.status = 'accepted'`,
      request.id,
    );
    if (!version) return jsonError(409, 'conflict', 'No accepted quote');
    const business = await one<{ id: string }>(
      c.env.DB,
      'SELECT id FROM business_settings_versions ORDER BY version_number DESC LIMIT 1',
    );
    const id = ulid();
    const at = nowIso();
    const lines = await many<{
      line_key: string;
      category: string;
      code: string;
      description: string;
      quantity: number | null;
      quantity_unit: string;
      unit_rate_cents: number | null;
      amount_cents: number | null;
      statutory_act_code: string | null;
      reason: string | null;
      sort_order: number;
    }>(
      c.env.DB,
      'SELECT * FROM quote_line_items WHERE quote_version_id = ? AND is_pending = 0 ORDER BY sort_order',
      version.id,
    );
    const included = lines.filter((line) => line.category !== 'A' && line.category !== 'B');
    const sum = (category: string) =>
      included
        .filter((line) => line.category === category)
        .reduce((total, line) => total + (line.amount_cents ?? 0), 0);
    const travel = sum('C');
    const optional = sum('D');
    const discounts = sum('E');
    const statements = [
      c.env.DB.prepare(
        `INSERT INTO invoices (
          id, status, request_id, customer_id, quote_version_id, statutory_fee_schedule_id, business_settings_version_id,
          bill_to_name, bill_to_email, customer_name, subtotal_statutory_cents, subtotal_electronic_cents,
          subtotal_travel_coordination_cents, subtotal_optional_services_cents, subtotal_discounts_cents, total_cents,
          created_at, created_by
        ) VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        request.id,
        request.customer_id,
        version.id,
        version.statutory_fee_schedule_id,
        business?.id,
        customer?.full_legal_name,
        customer?.email,
        customer?.full_legal_name,
        travel,
        optional,
        discounts,
        travel + optional + discounts,
        at,
        c.get('adminUser').id,
      ),
    ];
    for (const line of included) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO invoice_line_items (id, invoice_id, line_key, category, code, description, quantity, quantity_unit, unit_rate_cents, amount_cents, billing_confirmed_by_admin, reason, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        ).bind(
          ulid(),
          id,
          line.line_key,
          line.category,
          line.code,
          line.description,
          line.quantity ?? 1,
          line.quantity_unit,
          line.unit_rate_cents,
          line.amount_cents,
          line.reason,
          line.sort_order,
        ),
      );
    }
    const failed = await runBatch(c.env.DB, statements);
    if (failed) return failed;
    return c.json({ id, status: 'draft', statutory_lines_omitted_until_confirmed: true }, 201);
  });

  app.get('/api/admin/invoices/:invoice_id', async (c) => {
    const invoice = await one(
      c.env.DB,
      'SELECT * FROM invoices WHERE id = ?',
      c.req.param('invoice_id'),
    );
    if (!invoice) return jsonError(404, 'not_found', 'Invoice not found');
    const line_items = await many(
      c.env.DB,
      'SELECT * FROM invoice_line_items WHERE invoice_id = ? ORDER BY sort_order',
      c.req.param('invoice_id'),
    );
    const balance = await one(
      c.env.DB,
      'SELECT * FROM v_invoice_balances WHERE invoice_id = ?',
      c.req.param('invoice_id'),
    );
    return c.json({ ...(invoice as object), line_items, balance });
  });

  app.patch('/api/admin/invoices/:invoice_id', async (c) => {
    const body = (await c.req.json()) as { notes_customer?: string };
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        "UPDATE invoices SET notes_customer = ? WHERE id = ? AND status = 'draft'",
      ).bind(body.notes_customer ?? null, c.req.param('invoice_id')),
    ]);
    if (failed) return failed;
    return c.json({ ok: true });
  });

  app.post('/api/admin/invoices/:invoice_id/issue', async (c) => {
    const methods = await many(
      c.env.DB,
      'SELECT code, label, enabled, instructions, payee_handle, sort_order FROM payment_methods WHERE enabled = 1 ORDER BY sort_order',
    );
    const next = await one<{ n: number }>(
      c.env.DB,
      `SELECT COALESCE(MAX(invoice_number), (SELECT start_value - 1 FROM number_sequences WHERE name = 'invoice')) + 1 AS n FROM invoices`,
    );
    const at = nowIso();
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE invoices SET status = 'issued', invoice_number = ?, issued_at = ?, issued_by = ?, accepted_payment_methods_json = ? WHERE id = ? AND status = 'draft'`,
      ).bind(
        next?.n ?? 1,
        at,
        c.get('adminUser').id,
        JSON.stringify(methods),
        c.req.param('invoice_id'),
      ),
    ]);
    if (failed) return failed;
    return c.json({
      id: c.req.param('invoice_id'),
      status: 'issued',
      invoice_number: next?.n ?? 1,
    });
  });

  app.post('/api/admin/invoices/:invoice_id/void', async (c) => {
    const body = (await c.req.json()) as { reason?: string };
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE invoices SET status = 'void', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?`,
      ).bind(nowIso(), c.get('adminUser').id, body.reason, c.req.param('invoice_id')),
    ]);
    if (failed) return failed;
    return c.json({ status: 'void' });
  });

  app.post('/api/admin/invoices/:invoice_id/correct', async (c) => {
    const body = (await c.req.json()) as { reason?: string };
    return correctInvoice(
      c.env.DB,
      c.req.param('invoice_id'),
      c.get('adminUser').id,
      body.reason ?? '',
    );
  });
  app.get('/api/admin/invoices/:invoice_id/pdf', (c) =>
    pdfResponse(simplePdf('Invoice', [c.req.param('invoice_id')]), 'invoice.pdf'),
  );

  app.get('/api/admin/payments', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM payments ORDER BY created_at DESC') }),
  );
  app.post('/api/admin/payments', async (c) => {
    const body = (await c.req.json()) as {
      invoice_id?: string;
      payer_name?: string;
      amount_cents?: number;
      method_code?: string;
      idempotency_key?: string;
    };
    const header = c.req.header('Idempotency-Key') ?? body.idempotency_key ?? ulid() + ulid();
    const id = ulid();
    const at = nowIso();
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO payments (id, invoice_id, payer_name, amount_cents, method_code, received_at, status, recorded_by, created_at, idempotency_key)
         VALUES (?, ?, ?, ?, ?, ?, 'recorded', ?, ?, ?)`,
      ).bind(
        id,
        body.invoice_id,
        body.payer_name,
        body.amount_cents,
        body.method_code ?? 'cash',
        at,
        c.get('adminUser').id,
        at,
        header,
      ),
    ]);
    if (failed) return failed;
    return c.json({ id, status: 'recorded' }, 201);
  });
  app.post('/api/admin/payments/:payment_id/void', async (c) => {
    const body = (await c.req.json()) as { reason?: string };
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE payments SET status = 'void', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?`,
      ).bind(nowIso(), c.get('adminUser').id, body.reason, c.req.param('payment_id')),
    ]);
    if (failed) return failed;
    return c.json({ status: 'void' });
  });

  app.get('/api/admin/refunds', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM refunds') }),
  );
  app.post('/api/admin/refunds', async (c) => {
    const body = (await c.req.json()) as {
      payment_id?: string;
      amount_cents?: number;
      method_code?: string;
      reason?: string;
    };
    const payment = await one<{ invoice_id: string }>(
      c.env.DB,
      'SELECT invoice_id FROM payments WHERE id = ?',
      body.payment_id,
    );
    if (!payment) return jsonError(404, 'not_found', 'Payment not found');
    const id = ulid();
    const at = nowIso();
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO refunds (id, payment_id, invoice_id, amount_cents, method_code, reason, refunded_at, recorded_by, created_at, idempotency_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        body.payment_id,
        payment.invoice_id,
        body.amount_cents,
        body.method_code ?? 'cash',
        body.reason ?? 'refund',
        at,
        c.get('adminUser').id,
        at,
        ulid() + ulid(),
      ),
    ]);
    if (failed) return failed;
    return c.json({ id }, 201);
  });
  app.post('/api/admin/refunds/:refund_id/void', async (c) => {
    const body = (await c.req.json()) as { reason?: string };
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE refunds SET status = 'void', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?`,
      ).bind(nowIso(), c.get('adminUser').id, body.reason, c.req.param('refund_id')),
    ]);
    if (failed) return failed;
    return c.json({ status: 'void' });
  });

  app.get('/api/admin/receipts', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM receipts') }),
  );
  app.post('/api/admin/receipts', async (c) => {
    const body = (await c.req.json()) as { payment_id?: string };
    const payment = await one<{ id: string; invoice_id: string; amount_cents: number }>(
      c.env.DB,
      "SELECT id, invoice_id, amount_cents FROM payments WHERE id = ? AND status = 'recorded'",
      body.payment_id,
    );
    if (!payment) return jsonError(404, 'not_found', 'Payment not found');
    const next = await one<{ n: number }>(
      c.env.DB,
      `SELECT COALESCE(MAX(receipt_number), (SELECT start_value - 1 FROM number_sequences WHERE name = 'receipt')) + 1 AS n FROM receipts`,
    );
    const methods = await many(
      c.env.DB,
      'SELECT code, label, enabled, instructions, payee_handle, sort_order FROM payment_methods WHERE enabled = 1 ORDER BY sort_order',
    );
    const business = await one<{ id: string }>(
      c.env.DB,
      'SELECT id FROM business_settings_versions ORDER BY version_number DESC LIMIT 1',
    );
    const balance = await one<{ balance_cents: number; paid_cents: number }>(
      c.env.DB,
      'SELECT balance_cents, paid_cents FROM v_invoice_balances WHERE invoice_id = ?',
      payment.invoice_id,
    );
    const id = ulid();
    const at = nowIso();
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO receipts (
          id, receipt_number, kind, invoice_id, payment_id, amount_cents, total_paid_cents, balance_remaining_cents,
          snapshot_json, accepted_payment_methods_json, business_settings_version_id, status, issued_at, issued_by, idempotency_key
        ) VALUES (?, ?, 'payment', ?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)`,
      ).bind(
        id,
        next?.n ?? 1,
        payment.invoice_id,
        payment.id,
        payment.amount_cents,
        balance?.paid_cents ?? payment.amount_cents,
        balance?.balance_cents ?? 0,
        JSON.stringify({ payment_id: payment.id }),
        JSON.stringify(methods),
        business?.id,
        at,
        c.get('adminUser').id,
        ulid() + ulid(),
      ),
    ]);
    if (failed) return failed;
    return c.json({ id, receipt_number: next?.n ?? 1, kind: 'payment' }, 201);
  });
  app.post('/api/admin/receipts/:receipt_id/void', async (c) => {
    const body = (await c.req.json()) as { reason?: string };
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE receipts SET status = 'void', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?`,
      ).bind(nowIso(), c.get('adminUser').id, body.reason, c.req.param('receipt_id')),
    ]);
    if (failed) return failed;
    return c.json({ status: 'void' });
  });
  app.get('/api/admin/receipts/:receipt_id/pdf', (c) =>
    pdfResponse(simplePdf('Receipt', [c.req.param('receipt_id')]), 'receipt.pdf'),
  );
  app.post('/api/admin/print/batch', (_c) =>
    pdfResponse(simplePdf('Batch', ['invoices and receipts']), 'batch.pdf'),
  );

  app.get('/api/admin/pricing-settings', async (c) =>
    c.json({
      items: await many(
        c.env.DB,
        'SELECT * FROM pricing_settings_versions ORDER BY version_number',
      ),
    }),
  );
  app.post('/api/admin/pricing-settings', async (c) => {
    const current = await one<Record<string, unknown>>(
      c.env.DB,
      'SELECT * FROM pricing_settings_versions ORDER BY version_number DESC LIMIT 1',
    );
    if (!current) return jsonError(404, 'not_found', 'No pricing');
    const body = (await c.req.json()) as { ud_coordination_fee_cents?: number };
    const version = Number(current.version_number) + 1;
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO pricing_settings_versions (
        id, version_number, status, statutory_fee_schedule_id, mobile_base_travel_cents, mileage_rate_cents_per_mile,
        meetup_over_tiers_base_cents, meetup_over_tiers_rate_cents_per_mile, ud_coordination_fee_cents,
        printing_per_page_per_copy_cents, scanning_package_cents, waiting_included_minutes, waiting_per_minute_cents,
        ron_electronic_fee_per_act_cents, review_signer_threshold, field_hints, created_at
      ) VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        version,
        current.statutory_fee_schedule_id,
        current.mobile_base_travel_cents,
        current.mileage_rate_cents_per_mile,
        current.meetup_over_tiers_base_cents,
        current.meetup_over_tiers_rate_cents_per_mile,
        body.ud_coordination_fee_cents ?? current.ud_coordination_fee_cents,
        current.printing_per_page_per_copy_cents,
        current.scanning_package_cents,
        current.waiting_included_minutes,
        current.waiting_per_minute_cents,
        current.ron_electronic_fee_per_act_cents,
        current.review_signer_threshold,
        current.field_hints,
        at,
      )
      .run();
    const tiers = await many<{
      tier_order: number;
      max_round_trip_miles_x100: number;
      fee_cents: number;
    }>(
      c.env.DB,
      'SELECT tier_order, max_round_trip_miles_x100, fee_cents FROM pricing_meetup_tiers WHERE pricing_settings_version_id = ?',
      String(current.id),
    );
    for (const tier of tiers) {
      await c.env.DB.prepare(
        'INSERT INTO pricing_meetup_tiers (id, pricing_settings_version_id, tier_order, max_round_trip_miles_x100, fee_cents) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(ulid(), id, tier.tier_order, tier.max_round_trip_miles_x100, tier.fee_cents)
        .run();
    }
    return c.json(
      {
        id,
        version_number: version,
        status: 'draft',
        ud_coordination_fee_cents:
          body.ud_coordination_fee_cents ?? current.ud_coordination_fee_cents,
      },
      201,
    );
  });
  app.get('/api/admin/pricing-settings/:pricing_settings_version_id', async (c) => {
    const row = await one(
      c.env.DB,
      'SELECT * FROM pricing_settings_versions WHERE id = ?',
      c.req.param('pricing_settings_version_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Not found');
    return c.json(row);
  });
  app.patch('/api/admin/pricing-settings/:pricing_settings_version_id', async (c) => {
    const body = (await c.req.json()) as { ud_coordination_fee_cents?: number };
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE pricing_settings_versions SET ud_coordination_fee_cents = ? WHERE id = ? AND status = 'draft'`,
      ).bind(body.ud_coordination_fee_cents, c.req.param('pricing_settings_version_id')),
    ]);
    if (failed) return failed;
    return c.json({ ok: true });
  });
  app.post('/api/admin/pricing-settings/:pricing_settings_version_id/activate', async (c) => {
    const at = nowIso();
    const id = c.req.param('pricing_settings_version_id');
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE pricing_settings_versions SET status = 'retired', retired_at = ? WHERE status = 'active'`,
      ).bind(at),
      c.env.DB.prepare(
        `UPDATE pricing_settings_versions SET status = 'active', activated_at = ?, activated_by = ? WHERE id = ?`,
      ).bind(at, c.get('adminUser').id, id),
    ]);
    if (failed) return failed;
    return c.json({ id, status: 'active' });
  });

  app.get('/api/admin/statutory-schedules', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM statutory_fee_schedules') }),
  );
  app.post('/api/admin/statutory-schedules', async (c) => {
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO statutory_fee_schedules (id, version_label, source_citation, effective_from, created_at) VALUES (?, ?, 'draft', ?, ?)`,
    )
      .bind(id, `draft-${id}`, at, at)
      .run();
    return c.json({ id }, 201);
  });
  app.post('/api/admin/statutory-schedules/:schedule_id/lock', async (c) => {
    await c.env.DB.prepare('UPDATE statutory_fee_schedules SET locked_at = ? WHERE id = ?')
      .bind(nowIso(), c.req.param('schedule_id'))
      .run();
    return c.json({ locked: true });
  });

  app.get('/api/admin/settings/business', async (c) =>
    c.json(
      await one(
        c.env.DB,
        'SELECT * FROM business_settings_versions ORDER BY version_number DESC LIMIT 1',
      ),
    ),
  );
  app.post('/api/admin/settings/business', async (c) => c.json({ ok: true }, 201));
  app.get('/api/admin/settings/agreements', async (c) =>
    c.json({
      items: await many(
        c.env.DB,
        'SELECT id, version_label, status, body_sha256 FROM agreement_versions',
      ),
    }),
  );
  app.post('/api/admin/settings/agreements', async (c) => {
    const body = (await c.req.json()) as { version_label?: string; body_text?: string };
    const id = ulid();
    const hash = await sha256Hex(body.body_text ?? '');
    await c.env.DB.prepare(
      `INSERT INTO agreement_versions (id, version_label, body_text, body_sha256, status, created_at) VALUES (?, ?, ?, ?, 'draft', ?)`,
    )
      .bind(id, body.version_label, body.body_text, hash, nowIso())
      .run();
    return c.json({ id, body_sha256: hash }, 201);
  });
  app.post('/api/admin/settings/agreements/:agreement_version_id/activate', async (c) => {
    const at = nowIso();
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE agreement_versions SET status = 'retired', retired_at = ? WHERE status = 'active'`,
      ).bind(at),
      c.env.DB.prepare(
        `UPDATE agreement_versions SET status = 'active', activated_at = ?, activated_by = ? WHERE id = ?`,
      ).bind(at, c.get('adminUser').id, c.req.param('agreement_version_id')),
    ]);
    if (failed) return failed;
    return c.json({ status: 'active' });
  });
  app.get('/api/admin/settings/locations', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM locations ORDER BY name') }),
  );
  app.post('/api/admin/settings/locations', async (c) => {
    const body = (await c.req.json()) as {
      kind?: string;
      name?: string;
      address_line1?: string;
      is_private?: boolean;
      dispatch_origin_type?: string;
    };
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO locations (id, kind, dispatch_origin_type, name, address_line1, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        body.kind,
        body.dispatch_origin_type ?? null,
        body.name,
        body.address_line1 ?? null,
        body.kind === 'dispatch_origin' ? 1 : 0,
        at,
        at,
      )
      .run();
    return c.json({ id }, 201);
  });
  app.patch('/api/admin/settings/locations/:location_id', async (c) => {
    const body = (await c.req.json()) as { is_active?: boolean; name?: string };
    await c.env.DB.prepare(
      'UPDATE locations SET is_active = ?, name = COALESCE(?, name), updated_at = ? WHERE id = ?',
    )
      .bind(
        body.is_active === false ? 0 : 1,
        body.name ?? null,
        nowIso(),
        c.req.param('location_id'),
      )
      .run();
    return c.json({ ok: true });
  });
  app.get('/api/admin/settings/service-types', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM service_types ORDER BY sort_order') }),
  );
  app.patch('/api/admin/settings/service-types/:code', async (c) => {
    const body = (await c.req.json()) as { display_name?: string };
    await c.env.DB.prepare(
      'UPDATE service_types SET display_name = COALESCE(?, display_name), updated_at = ? WHERE code = ?',
    )
      .bind(body.display_name ?? null, nowIso(), c.req.param('code'))
      .run();
    return c.json({ ok: true });
  });
  app.get('/api/admin/settings/payment-methods', async (c) => {
    const payment_methods = await many(
      c.env.DB,
      'SELECT code, label, enabled, instructions, payee_handle, sort_order FROM payment_methods ORDER BY sort_order',
    );
    return c.json({ payment_methods });
  });
  app.put('/api/admin/settings/payment-methods', async (c) => {
    const body = (await c.req.json()) as {
      payment_methods?: Array<{
        code: string;
        label?: string;
        enabled?: boolean;
        instructions?: string | null;
        payee_handle?: string | null;
        sort_order?: number;
      }>;
    };
    for (const method of body.payment_methods ?? []) {
      const handle = normalizePayeeHandle(method.payee_handle);
      if (!handle.ok) return jsonError(handle.status, handle.code, 'Payee handle was rejected');
      await c.env.DB.prepare(
        'UPDATE payment_methods SET label = COALESCE(?, label), enabled = ?, instructions = ?, payee_handle = ?, sort_order = COALESCE(?, sort_order), updated_at = ? WHERE code = ?',
      )
        .bind(
          method.label ?? null,
          method.enabled === false ? 0 : 1,
          method.instructions ?? null,
          handle.value,
          method.sort_order ?? null,
          nowIso(),
          method.code,
        )
        .run();
    }
    const payment_methods = await many(
      c.env.DB,
      'SELECT code, label, enabled, instructions, payee_handle, sort_order FROM payment_methods ORDER BY sort_order',
    );
    return c.json({ payment_methods });
  });
  app.get('/api/admin/settings/alarm', async (c) => {
    const rows = await many<{
      device_id: string | null;
      enabled: number;
      mode: string;
      quiet_mode: number;
      vibration: number;
      repeat_enabled: number;
    }>(
      c.env.DB,
      'SELECT device_id, enabled, mode, quiet_mode, vibration, repeat_enabled FROM alarm_settings',
    );
    const shape = (row?: {
      enabled: number;
      mode: string;
      quiet_mode: number;
      vibration: number;
      repeat_enabled: number;
    }) => ({
      enabled: (row?.enabled ?? 1) === 1,
      mode: row?.mode ?? 'all',
      quiet_mode: (row?.quiet_mode ?? 0) === 1,
      ringtone_uri: null,
      vibration: (row?.vibration ?? 1) === 1,
      repeat_enabled: (row?.repeat_enabled ?? 1) === 1,
      repeat_interval_seconds: null,
      max_realerts: null,
      alarm_duration_seconds: null,
      snooze_minutes: null,
    });
    const global = rows.find((row) => row.device_id == null);
    const devices: Record<string, ReturnType<typeof shape>> = {};
    for (const row of rows) if (row.device_id) devices[row.device_id] = shape(row);
    return c.json({ global: shape(global), devices });
  });
  app.put('/api/admin/settings/alarm', async (c) => {
    const body = (await c.req.json()) as { device_id?: string; enabled?: boolean; mode?: string };
    const id = ulid();
    const at = nowIso();
    if (body.device_id) {
      await c.env.DB.prepare('DELETE FROM alarm_settings WHERE device_id = ?')
        .bind(body.device_id)
        .run();
      await c.env.DB.prepare(
        `INSERT INTO alarm_settings (id, device_id, enabled, mode, updated_at, updated_by_user_id) VALUES (?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          body.device_id,
          body.enabled === false ? 0 : 1,
          body.mode ?? 'all',
          at,
          c.get('adminUser').id,
        )
        .run();
    } else {
      await c.env.DB.prepare('DELETE FROM alarm_settings WHERE device_id IS NULL').run();
      await c.env.DB.prepare(
        `INSERT INTO alarm_settings (id, device_id, enabled, mode, updated_at, updated_by_user_id) VALUES (?, NULL, ?, ?, ?, ?)`,
      )
        .bind(id, body.enabled === false ? 0 : 1, body.mode ?? 'all', at, c.get('adminUser').id)
        .run();
    }
    return c.json({ enabled: body.enabled !== false, mode: body.mode ?? 'all' });
  });
  app.get('/api/admin/settings/feature-flags', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT key, enabled, description FROM feature_flags') }),
  );
  app.put('/api/admin/settings/feature-flags/:key', async (c) => {
    const body = (await c.req.json()) as { enabled?: boolean };
    await c.env.DB.prepare('UPDATE feature_flags SET enabled = ?, updated_at = ? WHERE key = ?')
      .bind(body.enabled ? 1 : 0, nowIso(), c.req.param('key'))
      .run();
    return c.json({ key: c.req.param('key'), enabled: Boolean(body.enabled) });
  });

  app.get('/api/admin/devices', async (c) =>
    c.json({
      items: await many(
        c.env.DB,
        'SELECT id, label, platform, app_version, enrolled_at, last_seen_at, revoked_at FROM devices',
      ),
    }),
  );
  app.post('/api/admin/devices/enrollment-codes', async (c) => {
    const code = ulid();
    const id = ulid();
    const at = nowIso();
    const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO device_enrollment_codes (id, code_sha256, created_by_user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(id, await sha256Hex(code), c.get('adminUser').id, at, expires)
      .run();
    return c.json({ enrollment_code_id: id, code, expires_at: expires }, 201);
  });
  app.post('/api/admin/devices/:device_id/revoke', async (c) => {
    const body = (await c.req.json()) as { reason?: string };
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE devices SET revoked_at = ?, revoked_by_user_id = ?, revoked_reason = ? WHERE id = ?`,
      ).bind(nowIso(), c.get('adminUser').id, body.reason ?? 'revoked', c.req.param('device_id')),
    ]);
    if (failed) return failed;
    return c.json({ revoked: true });
  });
  app.post('/api/admin/devices/:device_id/test-alarm', async (c) => {
    const id = ulid();
    const at = nowIso();
    await c.env.DB.prepare(
      `INSERT INTO alarm_events (id, device_id, type, attempt, idempotency_key, priority, status, status_rank, created_at, sent_at)
       VALUES (?, ?, 'test', 1, ?, 'normal', 'sent', 0, ?, ?)`,
    )
      .bind(id, c.req.param('device_id'), `test:${id}`, at, at)
      .run();
    return c.json({ id, type: 'test' }, 201);
  });
  app.get('/api/admin/alarm-events', async (c) => {
    const items = await many(c.env.DB, 'SELECT * FROM alarm_events ORDER BY created_at DESC');
    return c.json({ items, page: { next_cursor: null, total: items.length } });
  });
  app.get('/api/admin/qr-codes', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM qr_codes') }),
  );
  app.post('/api/admin/qr-codes', async (c) => {
    const body = (await c.req.json()) as {
      location_id?: string;
      service_type_code?: string;
      label?: string;
    };
    const id = ulid();
    const code = ulid().slice(0, 8).toLowerCase();
    await c.env.DB.prepare(
      `INSERT INTO qr_codes (id, code, location_id, service_type_code, label, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        code,
        body.location_id,
        body.service_type_code,
        body.label ?? null,
        nowIso(),
        c.get('adminUser').id,
      )
      .run();
    return c.json({ id, code, url: `https://book.centralpanotary.com/q/${code}` }, 201);
  });
  app.patch('/api/admin/qr-codes/:qr_code_id', async (c) => {
    const body = (await c.req.json()) as {
      is_active?: boolean;
      label?: string;
      location_id?: string;
    };
    await c.env.DB.prepare(
      'UPDATE qr_codes SET is_active = COALESCE(?, is_active), label = COALESCE(?, label), location_id = COALESCE(?, location_id) WHERE id = ?',
    )
      .bind(
        body.is_active === undefined ? null : body.is_active ? 1 : 0,
        body.label ?? null,
        body.location_id ?? null,
        c.req.param('qr_code_id'),
      )
      .run();
    return c.json({ ok: true });
  });
  app.get('/api/admin/qr-codes/:qr_code_id/sign.pdf', (c) =>
    pdfResponse(
      simplePdf('QR sign', [
        'Appointment only. Not a walk-in office or PennDOT Agent Service.',
        c.req.param('qr_code_id'),
      ]),
      'sign.pdf',
    ),
  );
  app.get('/api/admin/audit', async (c) => {
    const items = await many(
      c.env.DB,
      'SELECT * FROM audit_log ORDER BY occurred_at DESC LIMIT 100',
    );
    return c.json({ items, page: { next_cursor: null, total: items.length } });
  });
  app.get('/api/admin/users', async (c) =>
    c.json({
      items: await many(
        c.env.DB,
        'SELECT id, email, display_name, role, is_active, revoked_at FROM admin_users',
      ),
    }),
  );
  app.post('/api/admin/users', async (c) => {
    const body = (await c.req.json()) as { email?: string; display_name?: string; role?: string };
    if (body.email?.toLowerCase() !== 'maxroland160@gmail.com' && body.role === 'owner') {
      return jsonError(
        422,
        'validation_failed',
        'Access is limited to the owner email already approved',
      );
    }
    const id = ulid();
    await c.env.DB.prepare(
      `INSERT INTO admin_users (id, email, display_name, role, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        body.email,
        body.display_name,
        body.role === 'readonly' ? 'readonly' : body.role === 'admin' ? 'admin' : 'owner',
        nowIso(),
        c.get('adminUser').id,
      )
      .run();
    return c.json({ id, email: body.email, role: body.role }, 201);
  });
  app.patch('/api/admin/users/:user_id', async (c) => {
    const body = (await c.req.json()) as { display_name?: string; role?: string };
    await c.env.DB.prepare(
      'UPDATE admin_users SET display_name = COALESCE(?, display_name), role = COALESCE(?, role) WHERE id = ?',
    )
      .bind(body.display_name ?? null, body.role ?? null, c.req.param('user_id'))
      .run();
    return c.json({ ok: true });
  });
  app.post('/api/admin/users/:user_id/revoke', async (c) => {
    const owners = await one<{ n: number }>(
      c.env.DB,
      `SELECT COUNT(*) AS n FROM admin_users WHERE role = 'owner' AND is_active = 1 AND revoked_at IS NULL`,
    );
    const target = await one<{ role: string }>(
      c.env.DB,
      'SELECT role FROM admin_users WHERE id = ?',
      c.req.param('user_id'),
    );
    if (target?.role === 'owner' && (owners?.n ?? 0) <= 1)
      return jsonError(409, 'conflict', 'Cannot remove the last owner');
    await c.env.DB.prepare(
      `UPDATE admin_users SET is_active = 0, revoked_at = ?, revoked_by = ? WHERE id = ?`,
    )
      .bind(nowIso(), c.get('adminUser').id, c.req.param('user_id'))
      .run();
    return c.json({ revoked: true });
  });
  app.post('/api/admin/exports', async (c) => {
    const id = ulid();
    const at = nowIso();
    const tables = await many<{ name: string }>(
      c.env.DB,
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%' AND name NOT LIKE '_cf%'",
    );
    await c.env.DB.prepare(
      `INSERT INTO backup_runs (id, kind, started_at, finished_at, status, requested_by) VALUES (?, 'business_export', ?, ?, 'succeeded', ?)`,
    )
      .bind(id, at, at, c.get('adminUser').id)
      .run();
    return c.json(
      {
        backup_run_id: id,
        status: 'succeeded',
        download_url: `/api/admin/exports/${id}`,
        tables: tables.map((row) => row.name),
      },
      202,
    );
  });
  app.get('/api/admin/exports/:backup_run_id', async (c) => {
    const row = await one<{ id: string; status: string }>(
      c.env.DB,
      'SELECT id, status FROM backup_runs WHERE id = ?',
      c.req.param('backup_run_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Export not found');
    return c.json({
      backup_run_id: row.id,
      status: row.status,
      download_url: `/api/admin/exports/${row.id}`,
    });
  });
  app.get('/api/admin/backups', async (c) =>
    c.json({ items: await many(c.env.DB, 'SELECT * FROM backup_runs ORDER BY started_at DESC') }),
  );

  app.post('/api/device/enroll', async (c) => {
    const body = (await c.req.json()) as {
      enrollment_code?: string;
      label?: string;
      app_version?: string;
      os_version?: string;
      model?: string;
      fcm_token?: string;
    };
    if (Object.prototype.hasOwnProperty.call(body, 'fcm_token')) {
      return jsonError(400, 'bad_request', 'Enrollment uses the AlarmHub device credential only');
    }
    const code = await one<{
      id: string;
      created_by_user_id: string;
      expires_at: string;
      used_at: string | null;
    }>(
      c.env.DB,
      'SELECT id, created_by_user_id, expires_at, used_at FROM device_enrollment_codes WHERE code_sha256 = ?',
      await sha256Hex(body.enrollment_code ?? ''),
    );
    if (!code || code.used_at || code.expires_at <= nowIso())
      return jsonError(404, 'not_found', 'Enrollment code is not valid');
    const id = ulid();
    const credential = ulid() + ulid();
    const at = nowIso();
    const failed = await runBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO devices (id, label, admin_user_id, enrolled_by_user_id, enrollment_code_id, credential_sha256, app_version, os_version, model, enrolled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        body.label ?? 'Android',
        code.created_by_user_id,
        code.created_by_user_id,
        code.id,
        await sha256Hex(credential),
        body.app_version ?? null,
        body.os_version ?? null,
        body.model ?? null,
        at,
      ),
      c.env.DB.prepare(
        'UPDATE device_enrollment_codes SET used_at = ?, used_by_device_id = ? WHERE id = ?',
      ).bind(at, id, code.id),
    ]);
    if (failed) return failed;
    return c.json(
      { device_id: id, device_credential: credential, settings: { enabled: true, mode: 'all' } },
      201,
    );
  });

  app.post('/api/device/heartbeat', async (c) => {
    const device = await deviceFromBearer(c.env.DB, c.req.header('authorization'));
    if (!device || device.revoked_at)
      return jsonError(401, 'unauthenticated', 'Device credential required');
    const body = (await c.req.json()) as { app_version?: string };
    await c.env.DB.prepare(
      'UPDATE devices SET last_seen_at = ?, app_version = COALESCE(?, app_version) WHERE id = ?',
    )
      .bind(nowIso(), body.app_version ?? null, device.id)
      .run();
    return c.json({
      enabled: true,
      mode: 'all',
      quiet_mode: false,
      ringtone_uri: null,
      vibration: true,
      repeat_enabled: true,
      repeat_interval_seconds: null,
      max_realerts: null,
      alarm_duration_seconds: null,
      snooze_minutes: null,
    });
  });

  app.get('/api/device/settings', async (c) => {
    const device = await deviceFromBearer(c.env.DB, c.req.header('authorization'));
    if (!device || device.revoked_at)
      return jsonError(401, 'unauthenticated', 'Device credential required');
    return c.json({
      enabled: true,
      mode: 'all',
      quiet_mode: false,
      ringtone_uri: null,
      vibration: true,
      repeat_enabled: true,
      repeat_interval_seconds: null,
      max_realerts: null,
      alarm_duration_seconds: null,
      snooze_minutes: null,
    });
  });

  app.get('/api/device/alerts/pending', async (c) => {
    const device = await deviceFromBearer(c.env.DB, c.req.header('authorization'));
    if (!device || device.revoked_at)
      return jsonError(401, 'unauthenticated', 'Device credential required');
    const alerts = await many(
      c.env.DB,
      'SELECT * FROM alarm_events WHERE device_id = ? AND status_rank < 5 ORDER BY created_at',
      device.id,
    );
    return c.json({ alerts, server_time: nowIso() });
  });

  app.post('/api/device/alerts/:alarm_event_id/reports', async (c) => {
    const device = await deviceFromBearer(c.env.DB, c.req.header('authorization'));
    if (!device || device.revoked_at)
      return jsonError(401, 'unauthenticated', 'Device credential required');
    const body = (await c.req.json()) as { reported_status?: string; client_report_id?: string };
    const event = await one<{ request_id: string | null; status_rank: number }>(
      c.env.DB,
      'SELECT request_id, status_rank FROM alarm_events WHERE id = ? AND device_id = ?',
      c.req.param('alarm_event_id'),
      device.id,
    );
    if (!event) return jsonError(404, 'not_found', 'Alarm not found');
    const before = event.request_id
      ? await one<{ status: string }>(
          c.env.DB,
          'SELECT status FROM appointment_requests WHERE id = ?',
          event.request_id,
        )
      : null;
    await c.env.DB.prepare(
      `INSERT INTO alarm_event_reports (id, alarm_event_id, device_id, reported_status, device_occurred_at, received_at, applied, client_report_id)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    )
      .bind(
        ulid(),
        c.req.param('alarm_event_id'),
        device.id,
        body.reported_status ?? 'acknowledged',
        nowIso(),
        nowIso(),
        body.client_report_id ?? ulid(),
      )
      .run();
    const after = event.request_id
      ? await one<{ status: string }>(
          c.env.DB,
          'SELECT status FROM appointment_requests WHERE id = ?',
          event.request_id,
        )
      : null;
    return c.json({
      alarm_event_id: c.req.param('alarm_event_id'),
      request_status_before: before?.status ?? null,
      request_status_after: after?.status ?? null,
      changed_request: before?.status !== after?.status,
    });
  });

  app.get('/api/device/requests/:request_id', async (c) => {
    const device = await deviceFromBearer(c.env.DB, c.req.header('authorization'));
    if (!device || device.revoked_at)
      return jsonError(401, 'unauthenticated', 'Device credential required');
    const row = await one<{
      id: string;
      request_number: number;
      service_type_code: string;
      timing_type: string;
      status: string;
      created_at: string;
    }>(
      c.env.DB,
      'SELECT id, request_number, service_type_code, timing_type, status, created_at FROM appointment_requests WHERE id = ?',
      c.req.param('request_id'),
    );
    if (!row) return jsonError(404, 'not_found', 'Request not found');
    return c.json({
      request_id: row.id,
      request_reference: String(row.request_number),
      service_type: row.service_type_code,
      timing_type: row.timing_type,
      urgency: row.timing_type === 'asap' ? 'asap' : 'normal',
      customer_first_name: '',
      status: row.status,
      received_at: row.created_at,
      admin_url: `https://app.centralpanotary.com/requests/${row.id}`,
    });
  });
}
