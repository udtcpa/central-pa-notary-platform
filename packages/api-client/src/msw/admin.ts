import { http, HttpResponse } from 'msw';
import { ID, paymentMethodsNamesOnly, ultimateDetailingQuote } from '../fixtures';

let mode = 'available';
let status = 'new_request';

export function resetAdminMocks() {
  mode = 'available';
  status = 'new_request';
}

const summary = () => ({
  request_id: ID.request,
  request_reference: 'CPN-1001',
  admin_url: `https://app.centralpanotary.com/requests/${ID.request}`,
  customer_name: 'Ada Lovelace',
  service_type: 'mobile',
  timing_type: 'asap',
  requested_start_at: null,
  location_display: '100 Main St, Altoona, PA',
  signer_count: 1,
  quoted_total_cents: 6520,
  quote_is_provisional: false,
  quote_acceptance_status: 'accepted',
  urgency: 'asap',
  status,
  needs_review: false,
  review_flags: [],
  received_at: '2026-11-25T14:00:00.000Z',
});

const detail = () => ({
  summary: summary(),
  customer: {
    id: ID.user,
    full_legal_name: 'Ada Lovelace',
    mobile_phone: '814-555-0100',
    email: 'ada@example.com',
  },
  intake: { document_description: 'Deed' },
  location: { location_kind: 'customer_location', location_address: '100 Main St, Altoona, PA' },
  quote: {
    quote_id: ID.quote,
    current_version_id: ID.version,
    accepted_version_id: ID.version,
    versions: [
      {
        quote_id: ID.quote,
        quote_version_id: ID.version,
        version_number: 1,
        status: 'accepted',
        line_items: ultimateDetailingQuote.line_items,
        subtotals: ultimateDetailingQuote.subtotals,
        total_cents: 2500,
        is_provisional: false,
        is_material: false,
        created_at: '2026-11-25T14:00:00.000Z',
      },
    ],
  },
  allowed_actions: ['confirm', 'decline', 'propose', 'request_info', 'complete'],
  conflicts: [],
});

export const adminHandlers = [
  http.get('/api/admin/me', () =>
    HttpResponse.json({
      user: {
        id: ID.user,
        email: 'owner@example.com',
        display_name: 'Owner',
        role: 'owner',
        is_active: true,
        created_at: '2026-11-21T06:00:00.000Z',
        revoked_at: null,
        last_login_at: null,
      },
      permissions: ['write'],
    }),
  ),
  http.get('/api/admin/requests', () =>
    HttpResponse.json({
      items: [summary()],
      page: { next_cursor: null, total: 1 },
      availability_mode: mode,
    }),
  ),
  http.get('/api/admin/requests/:id/feasibility', () =>
    HttpResponse.json({
      estimated_gross_revenue_cents: 6520,
      statutory_subtotal_cents: 500,
      travel_admin_subtotal_cents: 6020,
      round_trip_miles_x100: 2000,
      estimated_travel_minutes: 30,
      expected_duration_minutes: 30,
      total_time_commitment_minutes: 60,
      departure: { location_id: null, type: 'home_base', label: 'Private dispatch' },
      route_source: 'unavailable',
      conflicts: [],
      private_value_target_cents: 15000,
      meets_value_target: false,
    }),
  ),
  http.get('/api/admin/requests/:id', () => HttpResponse.json(detail())),
  http.post('/api/admin/requests/:id/actions', async ({ request }) => {
    const body = (await request.json()) as { action?: string };
    if (body.action === 'confirm') status = 'confirmed';
    if (body.action === 'decline') status = 'declined';
    const next = detail();
    if (status === 'confirmed') next.summary.status = 'confirmed';
    return HttpResponse.json(next);
  }),
  http.post('/api/admin/requests/:id/portal-link', () =>
    HttpResponse.json({
      portal_url: `https://book.centralpanotary.com/r/${ID.request}?t=fresh`,
      expires_at: '2026-12-25T18:00:00.000Z',
      portal_token_id: ID.version,
      emailed: 'not_requested',
    }),
  ),
  http.post('/api/admin/requests/:id/resend-acknowledgment', () =>
    HttpResponse.json({ notification_id: ID.version, status: 'suppressed_feature_off' }),
  ),
  http.get('/api/admin/availability', () => HttpResponse.json({ mode, history: [] })),
  http.put('/api/admin/availability', async ({ request }) => {
    const body = (await request.json()) as { mode?: string };
    mode = body.mode ?? mode;
    return HttpResponse.json({ mode, history: [] });
  }),
  http.get('/api/admin/quotes', () =>
    HttpResponse.json({ items: [], page: { next_cursor: null, total: 0 } }),
  ),
  http.get('/api/admin/calendar', () =>
    HttpResponse.json({
      appointments: [],
      requested: [],
      blocks: [],
      conflicts: [{ request_id: ID.request, start_at: '2026-11-26T15:00:00.000Z' }],
    }),
  ),
  http.get('/api/admin/invoices', () =>
    HttpResponse.json({ items: [], page: { next_cursor: null, total: 0 } }),
  ),
  http.get('/api/admin/receipts', () =>
    HttpResponse.json({ items: [], page: { next_cursor: null, total: 0 } }),
  ),
  http.get('/api/admin/pricing-settings', () =>
    HttpResponse.json({
      items: [
        {
          id: ID.pricing,
          version_number: 1,
          status: 'active',
          ud_coordination_fee_cents: 2000,
          scanning_package_cents: 1000,
          waiting_included_minutes: 10,
          waiting_per_minute_cents: 100,
          ron_electronic_fee_per_act_cents: 2000,
        },
      ],
    }),
  ),
  http.get('/api/admin/settings/payment-methods', () =>
    HttpResponse.json({ methods: paymentMethodsNamesOnly }),
  ),
  http.get('/api/admin/qr-codes', () =>
    HttpResponse.json({
      items: [
        {
          id: ID.version,
          code: 'ud1',
          label: 'Counter sign',
          url: 'https://book.centralpanotary.com/q/ud1',
          is_active: true,
        },
      ],
    }),
  ),
  http.get('/api/admin/settings/alarm', () => HttpResponse.json({ asap_only: false })),
  http.put('/api/admin/settings/alarm', async ({ request }) =>
    HttpResponse.json(await request.json()),
  ),
  http.get('/api/admin/settings/feature-flags', () =>
    HttpResponse.json({ flags: [{ key: 'email_customer_acknowledgment', enabled: false }] }),
  ),
  http.get('/api/admin/backups', () =>
    HttpResponse.json({
      items: [
        {
          id: ID.version,
          kind: 'restore_test',
          status: 'succeeded',
          created_at: '2026-11-21T06:00:00.000Z',
        },
      ],
    }),
  ),
  http.post('/api/admin/exports', () =>
    HttpResponse.json({ backup_run_id: ID.version, status: 'queued' }, { status: 202 }),
  ),
  http.put('/api/admin/requests/:id/checklist', async ({ request }) =>
    HttpResponse.json(await request.json()),
  ),
  http.put('/api/admin/requests/:id/outcome', async ({ request }) =>
    HttpResponse.json(await request.json()),
  ),
  http.post('/api/admin/quotes/:id/versions/preview', () =>
    HttpResponse.json({
      ...ultimateDetailingQuote,
      total_cents: 500,
      is_material: false,
      classification: 'decrease_only',
      previous_total_cents: 2500,
      diff: {
        changes: [{ kind: 'waiver', description: 'Coordination fee waived', is_material: false }],
      },
    }),
  ),
];
