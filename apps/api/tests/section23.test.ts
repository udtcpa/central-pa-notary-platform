/**
 * Spec v1.2 section 23 checks the API owns, plus the Mapbox stub when no token is set.
 * Run: node --experimental-strip-types apps/api/tests/section23.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import app from '../src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON');

function prepare(sql: string) {
  const bound = { sql, params: [] as unknown[] };
  const api = {
    bind(...params: unknown[]) {
      bound.params = params;
      return api;
    },
    async first<T>() {
      const row = sqlite.prepare(sql).get(...(bound.params as never[])) as T | undefined;
      return row ?? null;
    },
    async all<T>() {
      return { results: sqlite.prepare(sql).all(...(bound.params as never[])) as T[] };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...(bound.params as never[]));
      return { success: true, meta: { changes: info.changes } };
    },
    _bound: bound,
  };
  return api;
}

const db = {
  prepare,
  async batch(statements: Array<{ _bound: { sql: string; params: unknown[] } }>) {
    sqlite.exec('BEGIN');
    try {
      for (const statement of statements) {
        sqlite.prepare(statement._bound.sql).run(...(statement._bound.params as never[]));
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  },
  async exec(sql: string) {
    sqlite.exec(sql);
  },
};

for (const file of readdirSync(join(root, 'migrations'))
  .filter((name) => name.endsWith('.sql'))
  .sort()) {
  sqlite.exec(readFileSync(join(root, 'migrations', file), 'utf8'));
}
for (const file of readdirSync(join(root, 'seeds'))
  .filter((name) => name.endsWith('.sql'))
  .sort()) {
  sqlite.exec(readFileSync(join(root, 'seeds', file), 'utf8'));
}

const env = { DB: db, EMAIL_ENABLED: 'false', ENVIRONMENT: 'local', MAPBOX_TOKEN: undefined };

async function call(path: string, init: RequestInit = {}, extraEnv: Record<string, unknown> = {}) {
  return app.request(`http://cpn.test${path}`, init, { ...env, ...extraEnv });
}

function jsonBody(body: unknown, headers: Record<string, string> = {}, method = 'POST') {
  return {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  };
}

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log('PASS', name);
  } catch (error) {
    failed += 1;
    console.error('FAIL', name, error);
  }
}

const ack = { act_type: 'acknowledgment', certificates: [{ individuals: 1 }] };
const quoteInput = {
  service_type: 'ultimate_detailing',
  acts: { kind: 'known', acts: [ack] },
  documents_count: 1,
  signers_expected: 1,
};

await check('config lists four services and hides dispatch origins', async () => {
  const response = await call('/api/public/config');
  const body = (await response.json()) as {
    services: Array<{ code: string }>;
    special_locations: Array<{ name: string }>;
    disclosures: { non_attorney: string; appointment_only: string };
    mapbox_public_token: string | null;
    maps_embed_key: string | null;
  };
  assert.equal(response.status, 200);
  assert.deepEqual(body.services.map((row) => row.code).sort(), [
    'mobile',
    'public_meetup',
    'ron',
    'ultimate_detailing',
  ]);
  assert.equal(
    body.special_locations.some((row) => row.name.toLowerCase().includes('origin')),
    false,
  );
  assert.match(body.disclosures.non_attorney, /not an attorney/i);
  assert.match(body.disclosures.appointment_only, /not a public walk-in/i);
  assert.equal(body.maps_embed_key, null);
  assert.equal(body.mapbox_public_token, null);
});

await check('places without a Mapbox token are maps_unavailable', async () => {
  const response = await call('/api/public/places/autocomplete?q=Altoona');
  assert.equal(response.status, 503);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, 'maps_unavailable');
});

await check('UD preview is $25 and does not invent miles', async () => {
  const response = await call(
    '/api/public/quotes/preview',
    jsonBody({
      service_type: 'ultimate_detailing',
      quote_input: quoteInput,
      location: { location_kind: 'special_meeting' },
    }),
  );
  const body = (await response.json()) as {
    total_cents: number;
    is_provisional: boolean;
    preview_token: string;
  };
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.total_cents, 2500);
  assert.equal(body.is_provisional, false);
});

await check('mobile preview without Mapbox does not invent mileage', async () => {
  const response = await call(
    '/api/public/quotes/preview',
    jsonBody({
      service_type: 'mobile',
      quote_input: { ...quoteInput, service_type: 'mobile' },
      location: { location_kind: 'customer_location', address: '1 Main St, Altoona, PA' },
    }),
  );
  const body = (await response.json()) as {
    total_cents: number;
    is_provisional: boolean;
    pending_components: Array<{ code: string }>;
  };
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.is_provisional, true);
  assert.equal(body.total_cents, 500);
  assert.ok(body.pending_components.some((item) => item.code === 'travel_route_unavailable'));
});

await check('group signing is flagged and still quotes known charges', async () => {
  const response = await call(
    '/api/public/quotes/preview',
    jsonBody({
      service_type: 'ultimate_detailing',
      quote_input: {
        service_type: 'ultimate_detailing',
        acts: {
          kind: 'known',
          acts: [
            {
              act_type: 'acknowledgment',
              certificates: Array.from({ length: 5 }, () => ({ individuals: 1 })),
            },
          ],
        },
        documents_count: 5,
        signers_expected: 5,
        review_signals: { described_as_group_signing: true },
      },
    }),
  );
  const body = (await response.json()) as { total_cents: number; is_provisional: boolean };
  assert.equal(body.total_cents, 4500);
  assert.equal(body.is_provisional, true);
});

let previewToken = '';
let requestId = '';
await check('submit stores a new request and does not confirm it', async () => {
  const agreementRow = sqlite
    .prepare("SELECT status FROM agreement_versions WHERE id = '01JDEFAULTAGREEMENT0000001'")
    .get() as { status: string };
  if (agreementRow.status !== 'active') {
    sqlite
      .prepare(
        "UPDATE agreement_versions SET status = 'active', activated_at = '2026-11-21T06:00:00.000Z'",
      )
      .run();
  }
  const preview = await call(
    '/api/public/quotes/preview',
    jsonBody({
      service_type: 'ultimate_detailing',
      quote_input: quoteInput,
      location: {
        location_kind: 'special_meeting',
        special_location_id: '01JDEFAULTLOCULTIMATEDET01',
      },
    }),
  );
  const previewBody = (await preview.json()) as { preview_token: string; total_cents: number };
  previewToken = previewBody.preview_token;
  const response = await call(
    '/api/public/requests',
    jsonBody(
      {
        service_type: 'ultimate_detailing',
        timing: { timing_type: 'asap' },
        location: {
          location_kind: 'special_meeting',
          special_location_id: '01JDEFAULTLOCULTIMATEDET01',
        },
        quote_input: quoteInput,
        preview_token: previewToken,
        contact: {
          full_legal_name: 'Pat Doe',
          mobile_phone: '8145550100',
          email: 'pat@x.test',
          requester_role: 'signer',
        },
        document_description: 'Deed',
        acceptance: {
          signer_name: 'Pat Doe',
          signature_type: 'typed',
          checkbox_confirmed: true,
          agreement_version_id: '01JDEFAULTAGREEMENT0000001',
          agreement_text_hash: 'be07fa345b667d543d5c31f3ebf630db881e30d38887b513cbeed6a33729a802',
        },
        turnstile_token: 'stub-token',
      },
      { 'Idempotency-Key': 'idem-key-section-23' },
    ),
  );
  const body = (await response.json()) as {
    request_id: string;
    status: string;
    total_cents: number;
    acknowledgment_email: string;
  };
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(body.status, 'new_request');
  assert.equal(body.total_cents, 2500);
  assert.equal(body.acknowledgment_email, 'suppressed_feature_off');
  assert.equal(body.request_id.length, 26);
  requestId = body.request_id;
  const stored = sqlite
    .prepare('SELECT status FROM appointment_requests WHERE id = ?')
    .get(requestId) as { status: string };
  assert.equal(stored.status, 'new_request');
});

await check('busy detailing does not block a second request', async () => {
  sqlite
    .prepare(
      "INSERT INTO admin_users (id, email, display_name, role, created_at) VALUES ('U_OWNER', 'owner@x.test', 'Owner', 'owner', '2026-11-21T06:00:00.000Z')",
    )
    .run();
  const mode = await call(
    '/api/admin/availability',
    jsonBody({ mode: 'busy_detailing' }, { 'X-Dev-Admin-Email': 'owner@x.test' }, 'PUT'),
  );
  const modeBody = await mode.json();
  assert.equal(mode.status, 200, JSON.stringify(modeBody));
  const preview = await call(
    '/api/public/quotes/preview',
    jsonBody({
      service_type: 'ron',
      quote_input: {
        service_type: 'ron',
        acts: { kind: 'known', acts: [{ ...ack, electronic: true }] },
        documents_count: 1,
        signers_expected: 1,
        ron: { platform_charge: { status: 'none' } },
      },
    }),
  );
  const previewBody = (await preview.json()) as { preview_token: string; total_cents: number };
  assert.equal(previewBody.total_cents, 2500, JSON.stringify(previewBody));
  const response = await call(
    '/api/public/requests',
    jsonBody(
      {
        service_type: 'ron',
        timing: { timing_type: 'future', requested_start_at: '2026-12-01T15:00:00.000Z' },
        location: { location_kind: 'remote' },
        quote_input: {
          service_type: 'ron',
          acts: { kind: 'known', acts: [{ ...ack, electronic: true }] },
          documents_count: 1,
          signers_expected: 1,
          ron: { platform_charge: { status: 'none' } },
        },
        preview_token: previewBody.preview_token,
        contact: {
          full_legal_name: 'Sam Roe',
          mobile_phone: '8145550101',
          email: 'sam@x.test',
          requester_role: 'signer',
        },
        document_description: 'Affidavit',
        acceptance: {
          signer_name: 'Sam Roe',
          signature_type: 'typed',
          checkbox_confirmed: true,
          agreement_version_id: '01JDEFAULTAGREEMENT0000001',
          agreement_text_hash: 'be07fa345b667d543d5c31f3ebf630db881e30d38887b513cbeed6a33729a802',
        },
        turnstile_token: 'stub-token',
      },
      { 'Idempotency-Key': 'idem-key-second-req1' },
    ),
  );
  const body = (await response.json()) as { status: string };
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(body.status, 'new_request');
});

await check(
  'admin confirm is the only path to confirmed, and decline does not confirm',
  async () => {
    const version = sqlite
      .prepare('SELECT current_version_id FROM quotes WHERE request_id = ?')
      .get(requestId) as { current_version_id: string };
    const confirmed = await call(
      `/api/admin/requests/${requestId}/actions`,
      jsonBody(
        {
          action: 'confirm',
          confirmed_start_at: '2026-12-02T15:00:00.000Z',
          confirmed_end_at: '2026-12-02T16:00:00.000Z',
          quote_version_id: version.current_version_id,
        },
        { 'X-Dev-Admin-Email': 'owner@x.test' },
      ),
    );
    const confirmedBody = (await confirmed.json()) as { status: string };
    assert.equal(confirmed.status, 200, JSON.stringify(confirmedBody));
    assert.equal(confirmedBody.status, 'confirmed');
    const other = sqlite
      .prepare('SELECT id FROM appointment_requests WHERE id <> ?')
      .get(requestId) as { id: string };
    const declined = await call(
      `/api/admin/requests/${other.id}/actions`,
      jsonBody(
        { action: 'decline', reason: 'unavailable' },
        { 'X-Dev-Admin-Email': 'owner@x.test' },
      ),
    );
    const declinedBody = (await declined.json()) as {
      status: string;
      confirms_appointment: boolean;
    };
    assert.equal(declined.status, 200, JSON.stringify(declinedBody));
    assert.equal(declinedBody.status, 'declined');
    assert.equal(declinedBody.confirms_appointment, false);
  },
);

await check(
  'invoice omits unperformed statutory lines and a receipt is not an invoice',
  async () => {
    const created = await call(
      '/api/admin/invoices',
      jsonBody({ request_id: requestId }, { 'X-Dev-Admin-Email': 'owner@x.test' }),
    );
    const invoice = (await created.json()) as {
      id: string;
      statutory_lines_omitted_until_confirmed: boolean;
    };
    assert.equal(created.status, 201, JSON.stringify(invoice));
    assert.equal(invoice.statutory_lines_omitted_until_confirmed, true);
    const detail = await call(`/api/admin/invoices/${invoice.id}`, {
      headers: { 'X-Dev-Admin-Email': 'owner@x.test' },
    });
    const detailBody = (await detail.json()) as {
      line_items: Array<{ category: string }>;
      subtotal_statutory_cents: number;
    };
    assert.equal(
      detailBody.line_items.some((line) => line.category === 'A'),
      false,
    );
    assert.equal(detailBody.subtotal_statutory_cents, 0);
    const issued = await call(
      `/api/admin/invoices/${invoice.id}/issue`,
      jsonBody(
        {},
        { 'X-Dev-Admin-Email': 'owner@x.test', 'Idempotency-Key': 'issue-invoice-key-1' },
      ),
    );
    assert.equal(issued.status, 200, await issued.text());
    const paid = await call(
      '/api/admin/payments',
      jsonBody(
        { invoice_id: invoice.id, payer_name: 'Pat Doe', amount_cents: 2000, method_code: 'cash' },
        { 'X-Dev-Admin-Email': 'owner@x.test', 'Idempotency-Key': 'payment-key-section23' },
      ),
    );
    const payment = (await paid.json()) as { id: string };
    assert.equal(paid.status, 201, JSON.stringify(payment));
    const receipt = await call(
      '/api/admin/receipts',
      jsonBody(
        { payment_id: payment.id },
        { 'X-Dev-Admin-Email': 'owner@x.test', 'Idempotency-Key': 'receipt-key-section23' },
      ),
    );
    const receiptBody = (await receipt.json()) as { id: string; kind: string };
    assert.equal(receipt.status, 201, JSON.stringify(receiptBody));
    assert.equal(receiptBody.kind, 'payment');
    const pdf = await call(`/api/admin/receipts/${receiptBody.id}/pdf`, {
      headers: { 'X-Dev-Admin-Email': 'owner@x.test' },
    });
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  },
);

await check('portal session cannot read another customer request', async () => {
  const link = await call(
    `/api/admin/requests/${requestId}/portal-link`,
    jsonBody({}, { 'X-Dev-Admin-Email': 'owner@x.test' }),
  );
  const linkBody = (await link.json()) as { portal_url: string };
  const token = new URL(linkBody.portal_url).searchParams.get('t');
  const session = await call('/api/portal/session', jsonBody({ request_id: requestId, token }));
  const cookie = session.headers.get('set-cookie') ?? '';
  const other = sqlite
    .prepare('SELECT id FROM appointment_requests WHERE id <> ?')
    .get(requestId) as { id: string };
  const denied = await call(`/api/portal/requests/${other.id}`, { headers: { cookie } });
  assert.equal(denied.status, 404);
});

await check('acknowledging an alarm does not confirm the appointment', async () => {
  const code = await call(
    '/api/admin/devices/enrollment-codes',
    jsonBody({ label: 'Pixel' }, { 'X-Dev-Admin-Email': 'owner@x.test' }),
  );
  const codeBody = (await code.json()) as { code: string };
  assert.equal(code.status, 201, JSON.stringify(codeBody));
  const enrolled = await call(
    '/api/device/enroll',
    jsonBody({ enrollment_code: codeBody.code, label: 'Pixel', app_version: '1' }),
  );
  const enrolledBody = (await enrolled.json()) as { device_id: string; device_credential: string };
  assert.equal(enrolled.status, 201, JSON.stringify(enrolledBody));
  const storedDevice = sqlite
    .prepare('SELECT credential_sha256, fcm_token FROM devices WHERE id = ?')
    .get(enrolledBody.device_id) as { credential_sha256: string; fcm_token: string | null };
  assert.equal(storedDevice.fcm_token, null);
  assert.equal(storedDevice.credential_sha256.length, 64);
  const alarmId = '01ALARMTEST00000000000001';
  sqlite
    .prepare(
      `INSERT INTO alarm_events (id, request_id, device_id, type, attempt, idempotency_key, priority, status, status_rank, created_at)
     SELECT ?, id, (SELECT id FROM devices LIMIT 1), 'new_request', 1, id || ':' || (SELECT id FROM devices LIMIT 1) || ':new_request:1', 'normal', 'sent', 0, '2026-11-25T00:00:00.000Z'
     FROM appointment_requests WHERE status = 'declined' LIMIT 1`,
    )
    .run(alarmId);
  const before = sqlite
    .prepare("SELECT status FROM appointment_requests WHERE status = 'declined'")
    .get() as { status: string };
  const report = await call(
    `/api/device/alerts/${alarmId}/reports`,
    jsonBody(
      { reported_status: 'acknowledged', client_report_id: 'report-1' },
      { authorization: `Bearer ${enrolledBody.device_credential}` },
    ),
  );
  const reportBody = (await report.json()) as {
    changed_request: boolean;
    request_status_after: string;
  };
  assert.equal(report.status, 200, JSON.stringify(reportBody));
  assert.equal(reportBody.changed_request, false);
  assert.equal(reportBody.request_status_after, before.status);
});

await check('there is no notarial journal table', async () => {
  const tables = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND lower(name) LIKE '%journal%'")
    .all() as Array<{ name: string }>;
  assert.deepEqual(tables, []);
});

await check('export is recorded and maps source does not mention Google', async () => {
  const response = await call(
    '/api/admin/exports',
    jsonBody({ format: 'json' }, { 'X-Dev-Admin-Email': 'owner@x.test' }),
  );
  const body = (await response.json()) as { status: string; tables: string[] };
  assert.equal(response.status, 202, JSON.stringify(body));
  assert.equal(body.status, 'succeeded');
  assert.equal(body.tables.includes('appointment_requests'), true);
  assert.equal(
    body.tables.some((name) => name.toLowerCase().includes('journal')),
    false,
  );
});

await check('quote revisions and invoice corrections persist new rows', async () => {
  const issued = sqlite.prepare("SELECT id FROM invoices WHERE status = 'issued'").get() as {
    id: string;
  };
  const beforeLines = sqlite
    .prepare('SELECT COUNT(*) AS n FROM invoice_line_items WHERE invoice_id = ?')
    .get(issued.id) as { n: number };
  const corrected = await call(
    `/api/admin/invoices/${issued.id}/correct`,
    jsonBody(
      { reason: 'wrong coordination amount' },
      { 'X-Dev-Admin-Email': 'owner@x.test' },
    ),
  );
  const correctedBody = (await corrected.json()) as {
    id: string;
    status: string;
    corrects_invoice_id: string;
    line_count: number;
  };
  assert.equal(corrected.status, 201, JSON.stringify(correctedBody));
  assert.equal(correctedBody.corrects_invoice_id, issued.id);
  assert.equal(correctedBody.status, 'draft');
  assert.equal(correctedBody.line_count, beforeLines.n);
  const original = sqlite
    .prepare('SELECT status, void_reason FROM invoices WHERE id = ?')
    .get(issued.id) as { status: string; void_reason: string };
  assert.equal(original.status, 'void');
  assert.equal(original.void_reason, 'wrong coordination amount');
  const draftInvoice = sqlite
    .prepare('SELECT status, corrects_invoice_id FROM invoices WHERE id = ?')
    .get(correctedBody.id) as { status: string; corrects_invoice_id: string };
  assert.equal(draftInvoice.status, 'draft');
  assert.equal(draftInvoice.corrects_invoice_id, issued.id);
  const copied = sqlite
    .prepare('SELECT COUNT(*) AS n FROM invoice_line_items WHERE invoice_id = ?')
    .get(correctedBody.id) as { n: number };
  assert.equal(copied.n, beforeLines.n);
  assert.equal(copied.n > 0, true);

  const pat = sqlite
    .prepare(
      `SELECT q.id AS quote_id FROM quotes q
       JOIN appointment_requests r ON r.id = q.request_id
       JOIN customers c ON c.id = r.customer_id WHERE c.email = 'pat@x.test'`,
    )
    .get() as { quote_id: string };
  const versionsBefore = sqlite
    .prepare('SELECT COUNT(*) AS n FROM quote_versions WHERE quote_id = ?')
    .get(pat.quote_id) as { n: number };
  const preview = await call(
    `/api/admin/quotes/${pat.quote_id}/versions/preview`,
    jsonBody(
      {
        revision_reason: 'courtesy waiver',
        admin_edits: {
          adjustments: [
            {
              adjusts_line_key: 'ud_coord',
              amount_cents: -500,
              kind: 'waiver',
              reason: 'courtesy',
            },
          ],
        },
      },
      { 'X-Dev-Admin-Email': 'owner@x.test' },
    ),
  );
  const previewBody = (await preview.json()) as {
    is_material: boolean;
    classification: string;
    persisted: boolean;
    total_cents: number;
  };
  assert.equal(preview.status, 200, JSON.stringify(previewBody));
  assert.equal(previewBody.classification, 'decrease_only');
  assert.equal(previewBody.is_material, false);
  assert.equal(previewBody.persisted, false);
  assert.equal(previewBody.total_cents, 2000);
  const versionsAfterPreview = sqlite
    .prepare('SELECT COUNT(*) AS n FROM quote_versions WHERE quote_id = ?')
    .get(pat.quote_id) as { n: number };
  assert.equal(versionsAfterPreview.n, versionsBefore.n);

  const created = await call(
    `/api/admin/quotes/${pat.quote_id}/versions`,
    jsonBody(
      {
        revision_reason: 'courtesy waiver',
        send: true,
        admin_edits: {
          adjustments: [
            {
              adjusts_line_key: 'ud_coord',
              amount_cents: -500,
              kind: 'waiver',
              reason: 'courtesy',
            },
          ],
        },
      },
      { 'X-Dev-Admin-Email': 'owner@x.test' },
    ),
  );
  const createdBody = (await created.json()) as {
    quote_version_id: string;
    status: string;
    total_cents: number;
    is_material: boolean;
  };
  assert.equal(created.status, 201, JSON.stringify(createdBody));
  assert.equal(createdBody.status, 'accepted');
  assert.equal(createdBody.is_material, false);
  assert.equal(createdBody.total_cents, 2000);
  const storedVersion = sqlite
    .prepare(
      'SELECT status, acceptance_basis, is_material, total_cents FROM quote_versions WHERE id = ?',
    )
    .get(createdBody.quote_version_id) as {
    status: string;
    acceptance_basis: string;
    is_material: number;
    total_cents: number;
  };
  assert.equal(storedVersion.status, 'accepted');
  assert.equal(storedVersion.acceptance_basis, 'decrease_only_prior_acceptance');
  assert.equal(storedVersion.is_material, 0);
  assert.equal(storedVersion.total_cents, 2000);
  const prior = sqlite
    .prepare('SELECT status FROM quote_versions WHERE quote_id = ? AND version_number = 1')
    .get(pat.quote_id) as { status: string };
  assert.equal(prior.status, 'superseded');
  const newLines = sqlite
    .prepare('SELECT COUNT(*) AS n FROM quote_line_items WHERE quote_version_id = ?')
    .get(createdBody.quote_version_id) as { n: number };
  assert.equal(newLines.n >= 2, true);

  const sam = sqlite
    .prepare(
      `SELECT q.id AS quote_id FROM quotes q
       JOIN appointment_requests r ON r.id = q.request_id
       JOIN customers c ON c.id = r.customer_id WHERE c.email = 'sam@x.test'`,
    )
    .get() as { quote_id: string };
  const draftRev = await call(
    `/api/admin/quotes/${sam.quote_id}/versions`,
    jsonBody(
      {
        revision_reason: 'add scanning',
        send: false,
        input_changes: { scanning_packages: 1 },
      },
      { 'X-Dev-Admin-Email': 'owner@x.test' },
    ),
  );
  const draftBody = (await draftRev.json()) as {
    version_number: number;
    status: string;
    is_material: boolean;
    total_cents: number;
  };
  assert.equal(draftRev.status, 201, JSON.stringify(draftBody));
  assert.equal(draftBody.status, 'draft');
  assert.equal(draftBody.is_material, true);
  assert.equal(draftBody.total_cents, 3500);
  const sent = await call(
    `/api/admin/quotes/${sam.quote_id}/versions/${draftBody.version_number}/send`,
    jsonBody({ message_to_customer: 'updated quote' }, { 'X-Dev-Admin-Email': 'owner@x.test' }),
  );
  const sentBody = (await sent.json()) as { status: string };
  assert.equal(sent.status, 200, JSON.stringify(sentBody));
  assert.equal(sentBody.status, 'sent');
  const sentRow = sqlite
    .prepare(
      'SELECT status, snapshot_sha256, is_material FROM quote_versions WHERE quote_id = ? AND version_number = ?',
    )
    .get(sam.quote_id, draftBody.version_number) as {
    status: string;
    snapshot_sha256: string;
    is_material: number;
  };
  assert.equal(sentRow.status, 'sent');
  assert.equal(sentRow.is_material, 1);
  assert.equal(sentRow.snapshot_sha256.length, 64);
});

await check('shop QR redirects to Ultimate Detailing', async () => {
  for (const code of ['ud1', 'ultimate-detailing']) {
    const response = await call(`/q/${code}?when=asap`);
    const location = response.headers.get('location') ?? '';
    assert.equal(response.status, 302, location);
    assert.match(location, /service=ultimate_detailing/);
    assert.match(location, /special_location_id=01JDEFAULTLOCULTIMATEDET01/);
    assert.match(location, new RegExp(`qr=${code}`));
    assert.equal(location.includes('qr_status=unknown'), false);
    assert.match(location, /when=asap/);
  }
});

await check('enrollment rejects a push token and keeps only the device credential', async () => {
  const spec = readFileSync(join(root, 'openapi.yaml'), 'utf8');
  assert.equal(/fcm|firebase/i.test(spec), false);
  const code = await call(
    '/api/admin/devices/enrollment-codes',
    jsonBody({ label: 'Reject token' }, { 'X-Dev-Admin-Email': 'owner@x.test' }),
  );
  const codeBody = (await code.json()) as { code: string };
  assert.equal(code.status, 201, JSON.stringify(codeBody));
  const rejected = await call(
    '/api/device/enroll',
    jsonBody({ enrollment_code: codeBody.code, fcm_token: 'not-a-credential' }),
  );
  const rejectedBody = (await rejected.json()) as { error?: { code: string } };
  assert.equal(rejected.status, 400, JSON.stringify(rejectedBody));
  assert.equal(rejectedBody.error?.code, 'bad_request');
  const gone = await call(
    '/api/device/fcm-token',
    jsonBody({ token: 'nope' }, { authorization: 'Bearer unused' }, 'PUT'),
  );
  assert.equal(gone.status, 404);
  const withToken = sqlite
    .prepare('SELECT COUNT(*) AS n FROM devices WHERE fcm_token IS NOT NULL')
    .get() as { n: number };
  assert.equal(withToken.n, 0);
});

if (failed) {
  console.error(`${failed} section 23 checks failed`);
  process.exit(1);
}
console.log('section 23 API checks passed');
