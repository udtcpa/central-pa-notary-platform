import {
  reviseQuote,
  type QuoteInput,
  type QuoteLineItem,
  type QuoteResult,
  type VersionSnapshot,
} from '@central-pa-notary/quote-engine';
import { jsonError, many, nowIso, one, runBatch, sha256Hex, stable, ulid } from './kit.ts';
import { loadPricing } from './pricing.ts';

interface VersionRow {
  id: string;
  quote_id: string;
  version_number: number;
  status: string;
  is_material: number;
  total_cents: number;
  is_provisional: number;
  pricing_settings_version_id: string;
  statutory_fee_schedule_id: string;
  inputs_json: string;
  pending_components: string;
  review_flags: string;
  subtotal_statutory_cents: number;
  subtotal_electronic_cents: number;
  subtotal_travel_coordination_cents: number;
  subtotal_optional_services_cents: number;
  subtotal_discounts_cents: number;
  relies_on_acceptance_id: string | null;
  route_round_trip_miles_x100: number | null;
}

interface LineRow {
  line_key: string;
  category: QuoteLineItem['category'];
  code: string;
  description: string;
  quantity: number | null;
  quantity_unit: QuoteLineItem['quantity_unit'];
  unit_rate_cents: number | null;
  amount_cents: number | null;
  is_pending: number;
  statutory_act_code: QuoteLineItem['statutory_act_code'];
  statutory_cap_cents: number | null;
  reason: string | null;
  adjusts_line_key: string | null;
  sort_order: number;
}

interface EditBody {
  revision_reason?: string;
  send?: boolean;
  admin_edits?: QuoteInput['admin'];
  input_changes?: Partial<QuoteInput>;
  pricing_basis?: 'snapshot' | 'current_settings';
  message_to_customer?: string;
}

async function acceptedVersion(db: D1Database, quoteId: string): Promise<VersionRow | null> {
  return one<VersionRow>(
    db,
    `SELECT * FROM quote_versions WHERE quote_id = ? AND status = 'accepted'`,
    quoteId,
  );
}

async function linesFor(db: D1Database, versionId: string): Promise<QuoteLineItem[]> {
  const rows = await many<LineRow>(
    db,
    'SELECT * FROM quote_line_items WHERE quote_version_id = ? ORDER BY sort_order',
    versionId,
  );
  return rows.map((row) => ({
    line_key: row.line_key,
    sort_order: row.sort_order,
    category: row.category,
    code: row.code,
    description: row.description,
    quantity: row.quantity,
    quantity_unit: row.quantity_unit,
    unit_rate_cents: row.unit_rate_cents,
    amount_cents: row.amount_cents,
    is_pending: row.is_pending === 1,
    statutory_act_code: row.statutory_act_code ?? undefined,
    statutory_cap_cents: row.statutory_cap_cents ?? undefined,
    reason: row.reason ?? undefined,
    adjusts_line_key: row.adjusts_line_key ?? undefined,
  }));
}

function resultOf(version: VersionRow, lineItems: QuoteLineItem[]): QuoteResult {
  return {
    line_items: lineItems,
    subtotals: {
      subtotal_statutory_cents: version.subtotal_statutory_cents,
      subtotal_electronic_cents: version.subtotal_electronic_cents,
      subtotal_travel_coordination_cents: version.subtotal_travel_coordination_cents,
      subtotal_optional_services_cents: version.subtotal_optional_services_cents,
      subtotal_discounts_cents: version.subtotal_discounts_cents,
    },
    total_cents: version.total_cents,
    is_provisional: version.is_provisional === 1,
    pending_components: JSON.parse(version.pending_components) as QuoteResult['pending_components'],
    review_flags: JSON.parse(version.review_flags) as QuoteResult['review_flags'],
    assumptions: [],
    pricing_settings_version_id: version.pricing_settings_version_id,
    statutory_schedule_id: version.statutory_fee_schedule_id,
  };
}

async function planRevision(db: D1Database, quoteId: string, body: EditBody) {
  const reason = body.revision_reason?.trim() ?? '';
  if (!reason) return jsonError(422, 'validation_failed', 'revision_reason is required');
  const current = await acceptedVersion(db, quoteId);
  if (!current) return jsonError(409, 'conflict', 'No accepted quote version to revise');
  const request = await one<{
    id: string;
    location_address: string | null;
    location_id: string | null;
    requested_start_at: string | null;
    status: string;
    customer_email: string;
  }>(
    db,
    `SELECT r.id, r.location_address, r.location_id, r.requested_start_at, r.status, cu.email AS customer_email
     FROM quotes q JOIN appointment_requests r ON r.id = q.request_id
     JOIN customers cu ON cu.id = r.customer_id WHERE q.id = ?`,
    quoteId,
  );
  if (!request) return jsonError(404, 'not_found', 'Quote not found');
  const stored = JSON.parse(current.inputs_json) as QuoteInput;
  const nextInput: QuoteInput = {
    ...stored,
    ...(body.input_changes ?? {}),
    admin: body.admin_edits,
  };
  const settings = await loadPricing(
    db,
    body.pricing_basis === 'current_settings' ? undefined : current.pricing_settings_version_id,
  );
  if (!settings) return jsonError(503, 'misconfigured', 'Pricing settings are missing');
  const lineItems = await linesFor(db, current.id);
  const snapshot: VersionSnapshot = {
    id: current.id,
    quote_id: quoteId,
    version_number: current.version_number,
    status: 'accepted',
    pricing_settings_version_id: current.pricing_settings_version_id,
    input: stored,
    result: resultOf(current, lineItems),
  };
  const ctx = {
    location_ref: request.location_id ?? request.location_address,
    appointment_at: request.requested_start_at,
  };
  const revised = reviseQuote(snapshot, ctx, nextInput, ctx, settings, reason);
  if (!revised.ok) {
    const cap = revised.errors.find(
      (error) =>
        error.code === 'STATUTORY_CAP_EXCEEDED' || error.code === 'ELECTRONIC_FEE_CAP_EXCEEDED',
    );
    if (cap) return jsonError(422, 'statutory_cap_exceeded', cap.code);
    return jsonError(422, 'validation_failed', revised.errors.map((error) => error.code).join(','));
  }
  const acceptance = await one<{ id: string }>(
    db,
    'SELECT id FROM quote_acceptances WHERE quote_version_id = ?',
    current.id,
  );
  return {
    revised: revised.value,
    settingsId: settings.id,
    scheduleId: settings.statutory_fee_schedule_id,
    request,
    priorId: current.id,
    reliesOn: current.relies_on_acceptance_id ?? acceptance?.id ?? null,
    miles: current.route_round_trip_miles_x100,
    nextInput,
  };
}

function versionJson(
  quoteId: string,
  versionId: string,
  status: string,
  plan: Exclude<Awaited<ReturnType<typeof planRevision>>, Response>,
) {
  const value = plan.revised.result;
  return {
    quote_id: quoteId,
    quote_version_id: versionId,
    version_number: plan.revised.version_number,
    status,
    total_cents: value.total_cents,
    is_material: plan.revised.revision_class === 'material',
    is_provisional: value.is_provisional,
    line_items: value.line_items,
    subtotals: value.subtotals,
    previous_total_cents: plan.revised.previous_total_cents,
    revised_total_cents: plan.revised.revised_total_cents,
    created_at: nowIso(),
  };
}

export async function previewQuoteRevision(
  db: D1Database,
  quoteId: string,
  body: EditBody,
): Promise<Response> {
  const plan = await planRevision(db, quoteId, body);
  if (plan instanceof Response) return plan;
  return Response.json({
    ...versionJson(quoteId, 'preview', 'draft', plan),
    classification: plan.revised.revision_class,
    is_material: plan.revised.revision_class === 'material',
    diff: { changes: plan.revised.diff },
    persisted: false,
  });
}

export async function createQuoteRevision(
  db: D1Database,
  quoteId: string,
  adminId: string,
  body: EditBody,
): Promise<Response> {
  const plan = await planRevision(db, quoteId, body);
  if (plan instanceof Response) return plan;
  const at = nowIso();
  const versionId = ulid();
  const value = plan.revised.result;
  const material = plan.revised.revision_class === 'material';
  const present = body.send === true;
  const decreaseNow = present && !material;
  const sendNow = present && material;
  const snapshot = await sha256Hex(
    stable({
      total: value.total_cents,
      lines: value.line_items.map((line) => ({
        k: line.line_key,
        a: line.amount_cents,
        q: line.quantity,
        p: line.is_pending,
      })),
    }),
  );
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO quote_versions (
        id, quote_id, version_number, status, supersedes_version_id, pricing_settings_version_id,
        statutory_fee_schedule_id, engine_version, inputs_json, subtotal_statutory_cents,
        subtotal_electronic_cents, subtotal_travel_coordination_cents, subtotal_optional_services_cents,
        subtotal_discounts_cents, total_cents, is_provisional, pending_components, review_flags,
        revision_reason, previous_total_cents, revised_total_cents, is_material, created_at,
        created_by_type, created_by_user_id, route_round_trip_miles_x100
      ) VALUES (?, ?, ?, 'draft', ?, ?, ?, 'rules-spec-1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?, ?)`,
      )
      .bind(
        versionId,
        quoteId,
        plan.revised.version_number,
        plan.priorId,
        plan.settingsId,
        plan.scheduleId,
        JSON.stringify(plan.nextInput),
        value.subtotals.subtotal_statutory_cents,
        value.subtotals.subtotal_electronic_cents,
        value.subtotals.subtotal_travel_coordination_cents,
        value.subtotals.subtotal_optional_services_cents,
        value.subtotals.subtotal_discounts_cents,
        value.total_cents,
        value.is_provisional ? 1 : 0,
        JSON.stringify(value.pending_components),
        JSON.stringify(value.review_flags),
        plan.revised.revision_reason,
        plan.revised.previous_total_cents,
        value.total_cents,
        material ? 1 : 0,
        at,
        adminId,
        plan.miles,
      ),
  ];
  for (const line of value.line_items) {
    statements.push(
      db
        .prepare(
          `INSERT INTO quote_line_items (
          id, quote_version_id, line_key, category, code, description, quantity, quantity_unit,
          unit_rate_cents, amount_cents, is_pending, statutory_act_code, statutory_cap_cents,
          reason, adjusts_line_key, sort_order, is_no_charge
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          ulid(),
          versionId,
          line.line_key,
          line.category,
          line.code,
          line.description,
          line.quantity,
          line.quantity_unit,
          line.unit_rate_cents,
          line.amount_cents,
          line.is_pending ? 1 : 0,
          line.statutory_act_code ?? null,
          line.statutory_cap_cents ?? null,
          line.reason ?? null,
          line.adjusts_line_key ?? null,
          line.sort_order,
          line.amount_cents === 0 && line.category === 'A' && line.reason ? 1 : 0,
        ),
    );
  }
  let status = 'draft';
  if (sendNow) {
    status = 'sent';
    statements.push(
      db
        .prepare(
          `UPDATE quote_versions SET status = 'sent', sent_at = ?, snapshot_sha256 = ? WHERE id = ?`,
        )
        .bind(at, snapshot, versionId),
    );
  } else if (decreaseNow) {
    if (!plan.reliesOn)
      return jsonError(409, 'conflict', 'Accepted version has no acceptance to rely on');
    status = 'accepted';
    statements.push(
      db
        .prepare(
          `UPDATE quote_versions SET status = 'superseded', superseded_by_version_id = ?, superseded_at = ? WHERE id = ?`,
        )
        .bind(versionId, at, plan.priorId),
      db
        .prepare(
          `UPDATE quote_versions SET status = 'accepted', acceptance_basis = 'decrease_only_prior_acceptance',
         relies_on_acceptance_id = ?, accepted_at = ?, snapshot_sha256 = ? WHERE id = ?`,
        )
        .bind(plan.reliesOn, at, snapshot, versionId),
      db
        .prepare(
          `INSERT INTO notifications (
          id, channel, recipient_type, recipient_address, event_type, template, request_id, quote_version_id,
          payload_json, status, suppressed_reason, dedupe_key, created_at
        ) VALUES (?, 'email', 'customer', ?, 'quote_revised_decrease', 'quote_revised_decrease', ?, ?, '{}', 'suppressed', 'feature_flag_off', ?, ?)`,
        )
        .bind(
          ulid(),
          plan.request.customer_email,
          plan.request.id,
          versionId,
          `decrease:${versionId}`,
          at,
        ),
    );
  }
  statements.push(
    db
      .prepare('UPDATE quotes SET current_version_id = ?, updated_at = ? WHERE id = ?')
      .bind(versionId, at, quoteId),
  );
  if (sendNow) {
    const allowed = await one<{ ok: number }>(
      db,
      `SELECT 1 AS ok FROM appointment_status_transitions WHERE from_status = ? AND to_status = 'revised_quote_sent' AND actor_type = 'admin'`,
      plan.request.status,
    );
    if (allowed) {
      statements.push(
        db
          .prepare(
            `UPDATE appointment_requests SET status = 'revised_quote_sent', status_actor_type = 'admin', status_actor_id = ?, status_changed_at = ? WHERE id = ?`,
          )
          .bind(adminId, at, plan.request.id),
      );
    }
  }
  const failed = await runBatch(db, statements);
  if (failed) return failed;
  return Response.json(
    { ...versionJson(quoteId, versionId, status, plan), persisted: true },
    { status: 201 },
  );
}

export async function sendQuoteRevision(
  db: D1Database,
  quoteId: string,
  versionNumber: number,
): Promise<Response> {
  const version = await one<VersionRow>(
    db,
    'SELECT * FROM quote_versions WHERE quote_id = ? AND version_number = ?',
    quoteId,
    versionNumber,
  );
  if (!version) return jsonError(404, 'not_found', 'Version not found');
  if (version.status !== 'draft')
    return jsonError(409, 'conflict', 'Only a draft version can be sent');
  const lineItems = await linesFor(db, version.id);
  const at = nowIso();
  const snapshot = await sha256Hex(
    stable({
      total: version.total_cents,
      lines: lineItems.map((line) => ({
        k: line.line_key,
        a: line.amount_cents,
        q: line.quantity,
        p: line.is_pending,
      })),
    }),
  );
  const statements: D1PreparedStatement[] = [];
  let status = 'sent';
  if (version.is_material === 0) {
    const prior = await one<{ id: string; relies_on_acceptance_id: string | null }>(
      db,
      'SELECT id, relies_on_acceptance_id FROM quote_versions WHERE id = ?',
      version.id,
    );
    const superseded = await one<{ id: string; relies_on_acceptance_id: string | null }>(
      db,
      `SELECT id, relies_on_acceptance_id FROM quote_versions WHERE quote_id = ? AND status = 'accepted'`,
      quoteId,
    );
    const acceptance = superseded
      ? await one<{ id: string }>(
          db,
          'SELECT id FROM quote_acceptances WHERE quote_version_id = ?',
          superseded.id,
        )
      : null;
    const reliesOn = superseded?.relies_on_acceptance_id ?? acceptance?.id ?? null;
    if (!superseded || !reliesOn || !prior)
      return jsonError(409, 'conflict', 'No acceptance to rely on');
    status = 'accepted';
    const request = await one<{ id: string; email: string }>(
      db,
      `SELECT r.id, cu.email FROM quotes q JOIN appointment_requests r ON r.id = q.request_id JOIN customers cu ON cu.id = r.customer_id WHERE q.id = ?`,
      quoteId,
    );
    statements.push(
      db
        .prepare(
          `UPDATE quote_versions SET status = 'superseded', superseded_by_version_id = ?, superseded_at = ? WHERE id = ?`,
        )
        .bind(version.id, at, superseded.id),
      db
        .prepare(
          `UPDATE quote_versions SET status = 'accepted', acceptance_basis = 'decrease_only_prior_acceptance', relies_on_acceptance_id = ?, accepted_at = ?, snapshot_sha256 = ? WHERE id = ?`,
        )
        .bind(reliesOn, at, snapshot, version.id),
    );
    if (request) {
      statements.push(
        db
          .prepare(
            `INSERT INTO notifications (
            id, channel, recipient_type, recipient_address, event_type, template, request_id, quote_version_id,
            payload_json, status, suppressed_reason, dedupe_key, created_at
          ) VALUES (?, 'email', 'customer', ?, 'quote_revised_decrease', 'quote_revised_decrease', ?, ?, '{}', 'suppressed', 'feature_flag_off', ?, ?)`,
          )
          .bind(ulid(), request.email, request.id, version.id, `decrease:${version.id}`, at),
      );
    }
  } else {
    statements.push(
      db
        .prepare(
          `UPDATE quote_versions SET status = 'sent', sent_at = ?, snapshot_sha256 = ? WHERE id = ?`,
        )
        .bind(at, snapshot, version.id),
    );
  }
  statements.push(
    db
      .prepare('UPDATE quotes SET current_version_id = ?, updated_at = ? WHERE id = ?')
      .bind(version.id, at, quoteId),
  );
  const failed = await runBatch(db, statements);
  if (failed) return failed;
  const stored = await one<{ status: string }>(
    db,
    'SELECT status FROM quote_versions WHERE id = ?',
    version.id,
  );
  return Response.json({
    quote_id: quoteId,
    quote_version_id: version.id,
    version_number: versionNumber,
    status: stored?.status ?? status,
    total_cents: version.total_cents,
    persisted: true,
  });
}

export async function correctInvoice(
  db: D1Database,
  invoiceId: string,
  adminId: string,
  reason: string,
): Promise<Response> {
  if (!reason.trim()) return jsonError(422, 'validation_failed', 'reason is required');
  const original = await one<Record<string, unknown>>(
    db,
    'SELECT * FROM invoices WHERE id = ?',
    invoiceId,
  );
  if (!original) return jsonError(404, 'not_found', 'Invoice not found');
  if (original.status !== 'issued')
    return jsonError(409, 'conflict', 'Only an issued invoice can be corrected');
  const lines = await many<Record<string, unknown>>(
    db,
    'SELECT * FROM invoice_line_items WHERE invoice_id = ? ORDER BY sort_order',
    invoiceId,
  );
  const at = nowIso();
  const id = ulid();
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE invoices SET status = 'void', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ? AND status = 'issued'`,
      )
      .bind(at, adminId, reason, invoiceId),
    db
      .prepare(
        `INSERT INTO invoices (
        id, status, request_id, customer_id, quote_version_id, statutory_fee_schedule_id, business_settings_version_id,
        bill_to_name, bill_to_email, customer_name, subtotal_statutory_cents, subtotal_electronic_cents,
        subtotal_travel_coordination_cents, subtotal_optional_services_cents, subtotal_discounts_cents, total_cents,
        created_at, created_by, corrects_invoice_id
      ) VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        original.request_id,
        original.customer_id,
        original.quote_version_id,
        original.statutory_fee_schedule_id,
        original.business_settings_version_id,
        original.bill_to_name,
        original.bill_to_email,
        original.customer_name,
        original.subtotal_statutory_cents,
        original.subtotal_electronic_cents,
        original.subtotal_travel_coordination_cents,
        original.subtotal_optional_services_cents,
        original.subtotal_discounts_cents,
        original.total_cents,
        at,
        adminId,
        invoiceId,
      ),
  ];
  for (const line of lines) {
    statements.push(
      db
        .prepare(
          `INSERT INTO invoice_line_items (
          id, invoice_id, line_key, category, code, description, quantity, quantity_unit, unit_rate_cents,
          amount_cents, billing_confirmed_by_admin, statutory_act_code, reason, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          ulid(),
          id,
          line.line_key,
          line.category,
          line.code,
          line.description,
          line.quantity,
          line.quantity_unit,
          line.unit_rate_cents,
          line.amount_cents,
          line.billing_confirmed_by_admin,
          line.statutory_act_code,
          line.reason,
          line.sort_order,
        ),
    );
  }
  const failed = await runBatch(db, statements);
  if (failed) return failed;
  const stored = await one<{ status: string; corrects_invoice_id: string }>(
    db,
    'SELECT status, corrects_invoice_id FROM invoices WHERE id = ?',
    id,
  );
  const voided = await one<{ status: string }>(
    db,
    'SELECT status FROM invoices WHERE id = ?',
    invoiceId,
  );
  return Response.json(
    {
      id,
      status: stored?.status,
      corrects_invoice_id: stored?.corrects_invoice_id,
      original_status: voided?.status,
      line_count: lines.length,
    },
    { status: 201 },
  );
}
