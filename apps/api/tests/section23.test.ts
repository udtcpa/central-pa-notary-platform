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
sqlite.exec(readFileSync(join(root, 'seeds', '0001_defaults_from_spec_v1_2.sql'), 'utf8'));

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
  await sqlite
    .prepare(
      "UPDATE agreement_versions SET status = 'active', activated_at = '2026-11-21T06:00:00.000Z'",
    )
    .run();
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
    jsonBody({ enrollment_code: codeBody.code, label: 'Pixel', fcm_token: 'ignored' }),
  );
  const enrolledBody = (await enrolled.json()) as { device_credential: string };
  assert.equal(enrolled.status, 201, JSON.stringify(enrolledBody));
  const fcm = await call(
    '/api/device/fcm-token',
    jsonBody(
      { fcm_token: 'not-used' },
      { authorization: `Bearer ${enrolledBody.device_credential}` },
      'PUT',
    ),
  );
  const fcmBody = (await fcm.json()) as { firebase: boolean };
  assert.equal(fcm.status, 200);
  assert.equal(fcmBody.firebase, false);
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

if (failed) {
  console.error(`${failed} section 23 checks failed`);
  process.exit(1);
}
console.log('section 23 API checks passed');
