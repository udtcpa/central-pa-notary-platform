import { http, HttpResponse } from 'msw';
import { ID, agreement, paymentMethodsNamesOnly, ultimateDetailingQuote } from '../fixtures';
import type { Schemas } from '../public';

const quote: Schemas['QuoteVersionPublic'] = {
  quote_id: ID.quote,
  quote_version_id: ID.version2,
  version_number: 2,
  status: 'sent',
  line_items: ultimateDetailingQuote.line_items,
  subtotals: ultimateDetailingQuote.subtotals,
  total_cents: 2900,
  is_provisional: false,
  pending_components: [],
  revision_reason: 'Three people on one acknowledgment',
  previous_total_cents: 2500,
  revised_total_cents: 2900,
  diff: {
    changes: [
      {
        kind: 'quantity',
        description: 'Additional individuals on the acknowledgment',
        is_material: true,
        amount_before_cents: 0,
        amount_after_cents: 400,
      },
    ],
  },
  is_material: true,
  acceptance_basis: null,
  requires_customer_acceptance: true,
  agreement,
  accepted_at: null,
  created_at: '2026-11-25T15:00:00.000Z',
  sent_at: '2026-11-25T15:05:00.000Z',
  pricing_settings_version_number: 1,
  pdf_url: `/api/portal/quotes/${ID.quote}/versions/2/pdf`,
};

const decrease: Schemas['QuoteVersionPublic'] = {
  ...quote,
  quote_version_id: ID.version,
  version_number: 1,
  status: 'accepted',
  total_cents: 2500,
  previous_total_cents: null,
  revised_total_cents: null,
  diff: null,
  is_material: false,
  acceptance_basis: 'own_acceptance',
  requires_customer_acceptance: false,
  agreement: null,
  accepted_at: '2026-11-25T14:00:00.000Z',
  pdf_url: `/api/portal/quotes/${ID.quote}/versions/1/pdf`,
};

export const portalRequest: Schemas['PortalRequest'] = {
  request_id: ID.request,
  request_reference: 'CPN-1001',
  status: 'revised_quote_sent',
  status_label: 'Revised quote sent',
  status_timeline: [{ status: 'new_request', at: '2026-11-25T14:00:00.000Z' }],
  service_type: 'ultimate_detailing',
  requested_time: {
    timing_type: 'asap',
    requested_start_at: null,
    label: 'Requested — not confirmed',
  },
  confirmed: null,
  location_display: '220 W Plank Rd, Altoona, PA',
  current_quote: quote,
  action_required: 'accept_revised_quote',
  open_proposals: [],
  business_contact: { phone: '814-327-9863', email: null },
};

export const portalHandlers = [
  http.post('/api/portal/session', () => new HttpResponse(null, { status: 204 })),
  http.delete('/api/portal/session', () => new HttpResponse(null, { status: 204 })),
  http.get('/api/portal/requests/:requestId', ({ params }) => {
    if (params.requestId !== ID.request) {
      return HttpResponse.json(
        { error: { code: 'not_found', message: 'Not found' } },
        { status: 404 },
      );
    }
    return HttpResponse.json(portalRequest);
  }),
  http.get('/api/portal/requests/:requestId/quotes', () =>
    HttpResponse.json({ items: [decrease, quote] }),
  ),
  http.post('/api/portal/quotes/:quoteId/versions/:version/accept', () =>
    HttpResponse.json({
      ...portalRequest,
      status: 'quote_accepted',
      status_label: 'Quote accepted',
      action_required: null,
    }),
  ),
  http.post('/api/portal/requests/:requestId/change-requests', () =>
    HttpResponse.json({ id: ID.version, status: 'open' }),
  ),
  http.get('/api/portal/payment-methods', () =>
    HttpResponse.json({ methods: paymentMethodsNamesOnly }),
  ),
  http.get('/api/portal/requests/:requestId/invoices', () => HttpResponse.json({ items: [] })),
  http.get('/api/portal/requests/:requestId/receipts', () => HttpResponse.json({ items: [] })),
];
