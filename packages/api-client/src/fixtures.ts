import type { Schemas } from './public';

/** Contract-valid ULIDs (Crockford alphabet). Amounts below are the approved RULES_SPEC results, stored here as server fixtures. The UI must display them and must not recalculate them. */
export const ID = {
  request: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
  quote: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
  version: '01ARZ3NDEKTSV4RRFFQ69G5FAX',
  version2: '01ARZ3NDEKTSV4RRFFQ69G5FAY',
  agreement: '01ARZ3NDEKTSV4RRFFQ69G5FAZ',
  pricing: '01ARZ3NDEKTSV4RRFFQ69G5FB0',
  statutory: '01ARZ3NDEKTSV4RRFFQ69G5FB1',
  invoice: '01ARZ3NDEKTSV4RRFFQ69G5FB2',
  payment: '01ARZ3NDEKTSV4RRFFQ69G5FB3',
  receipt: '01ARZ3NDEKTSV4RRFFQ69G5FB4',
  user: '01ARZ3NDEKTSV4RRFFQ69G5FB5',
  location: '01ARZ3NDEKTSV4RRFFQ69G5FB6',
  line: '01ARZ3NDEKTSV4RRFFQ69G5FB7',
} as const;

export const AGREEMENT_BODY = `I acknowledge that I have reviewed the itemized estimate for the services requested.

I understand that Pennsylvania statutory notarial fees are separate from applicable administrative, travel, printing, and other service charges.

I agree to the disclosed charges for the requested services, subject to applicable law and any final changes requiring my acceptance.

I understand that accepting this estimate and submitting my request does not constitute a confirmed appointment.

Central PA Notary LLC must review and explicitly confirm the appointment before service.

I understand that a notarial act may be declined when legal requirements are not satisfied.

Any material changes to the agreed scope or financial obligation will be presented for my review and acceptance before additional charges are incurred.`;

export const agreement: Schemas['AgreementPublic'] = {
  agreement_version_id: ID.agreement,
  version_label: 'fee-agreement-v1.2-proposed',
  body_text: AGREEMENT_BODY,
  body_sha256: 'be07fa345b667d543d5c31f3ebf630db881e30d38887b513cbeed6a33729a802',
};

const METHODS = [
  ['stripe_card', 'Card via Stripe', 1],
  ['tap_to_pay', 'Tap to Pay', 2],
  ['cash', 'Cash', 3],
  ['zelle', 'Zelle', 4],
  ['venmo', 'Venmo', 5],
  ['x_money', 'X Money', 6],
  ['cash_app', 'Cash App', 7],
  ['paypal', 'PayPal', 8],
  ['check', 'Check', 9],
] as const;

export const paymentMethodsNamesOnly: Schemas['PaymentMethod'][] = METHODS.map(
  ([code, label, sort_order]) => ({
    code,
    label,
    enabled: true,
    instructions: null,
    payee_handle: null,
    sort_order,
  }),
);

export const paymentMethodsWithHandles: Schemas['PaymentMethod'][] = paymentMethodsNamesOnly.map(
  (method) => {
    if (method.code === 'zelle') {
      return {
        ...method,
        payee_handle: 'pay@example.com',
        instructions: 'Include your request reference.',
      };
    }
    if (method.code === 'check') {
      return { ...method, payee_handle: 'Central PA Notary LLC', instructions: null };
    }
    return method;
  },
);

function subs(a: number, b: number, c: number, d: number, e: number): Schemas['Subtotals'] {
  return {
    subtotal_statutory_cents: a,
    subtotal_electronic_cents: b,
    subtotal_travel_coordination_cents: c,
    subtotal_optional_services_cents: d,
    subtotal_discounts_cents: e,
  };
}

function item(
  input: Pick<
    Schemas['QuoteLineItem'],
    | 'line_key'
    | 'category'
    | 'code'
    | 'description'
    | 'quantity'
    | 'quantity_unit'
    | 'unit_rate_cents'
    | 'amount_cents'
    | 'is_pending'
    | 'sort_order'
  > &
    Partial<Schemas['QuoteLineItem']>,
): Schemas['QuoteLineItem'] {
  return { pending_reason: null, ...input };
}

const ack = item({
  line_key: 'A:ack:0:first',
  category: 'A',
  code: 'ack_first',
  description: 'Acknowledgment, first individual',
  quantity: 1,
  quantity_unit: 'each',
  unit_rate_cents: 500,
  amount_cents: 500,
  is_pending: false,
  sort_order: 1,
  statutory_act_code: 'acknowledgment_first_individual',
  statutory_cap_cents: 500,
});

export const mobileQuote: Schemas['QuotePreview'] = {
  line_items: [
    ack,
    item({
      line_key: 'C:mobile_base',
      category: 'C',
      code: 'mobile_base',
      description: 'Mobile travel base',
      quantity: 1,
      quantity_unit: 'flat',
      unit_rate_cents: 4500,
      amount_cents: 4500,
      is_pending: false,
      sort_order: 2,
    }),
    item({
      line_key: 'C:mileage',
      category: 'C',
      code: 'mileage',
      description: 'Mileage, 20.00 round-trip miles',
      quantity: 2000,
      quantity_unit: 'mile_x100',
      unit_rate_cents: 76,
      amount_cents: 1520,
      is_pending: false,
      sort_order: 3,
    }),
  ],
  subtotals: subs(500, 0, 6020, 0, 0),
  total_cents: 6520,
  is_provisional: false,
  pending_components: [],
  customer_notices: ['All appointments require confirmation.'],
  pricing_settings_version_id: ID.pricing,
  statutory_fee_schedule_id: ID.statutory,
  agreement,
  preview_token: 'preview-mobile-20',
  preview_expires_at: '2026-11-25T18:00:00.000Z',
};

/** Two signers: server adds a second acknowledgment. The client only displays this response. */
export const mobileQuoteTwoSigners: Schemas['QuotePreview'] = {
  ...mobileQuote,
  line_items: [
    ack,
    item({
      line_key: 'A:ack:1:first',
      category: 'A',
      code: 'ack_first',
      description: 'Acknowledgment, first individual',
      quantity: 1,
      quantity_unit: 'each',
      unit_rate_cents: 500,
      amount_cents: 500,
      is_pending: false,
      sort_order: 2,
    }),
    ...mobileQuote.line_items.slice(1).map((line, index) => ({ ...line, sort_order: index + 3 })),
  ],
  subtotals: subs(1000, 0, 6020, 0, 0),
  total_cents: 7020,
  preview_token: 'preview-mobile-two',
};

/** Meetup at exactly 9.90 miles stays on the $40 tier. */
export const meetupTier990: Schemas['QuotePreview'] = {
  ...mobileQuote,
  line_items: [
    ack,
    item({
      line_key: 'C:meetup',
      category: 'C',
      code: 'meetup_tier',
      description: 'Public meetup travel, 9.90 round-trip miles',
      quantity: 990,
      quantity_unit: 'mile_x100',
      unit_rate_cents: 4000,
      amount_cents: 4000,
      is_pending: false,
      sort_order: 2,
    }),
  ],
  subtotals: subs(500, 0, 4000, 0, 0),
  total_cents: 4500,
  preview_token: 'preview-meetup-990',
};

/** Approved jump: 9.91 miles is $45.00 plus mileage on the full round trip = $52.53 travel. */
export const meetupOver991: Schemas['QuotePreview'] = {
  ...mobileQuote,
  line_items: [
    ack,
    item({
      line_key: 'C:meetup_base',
      category: 'C',
      code: 'meetup_base',
      description: 'Meetup travel base',
      quantity: 1,
      quantity_unit: 'flat',
      unit_rate_cents: 4500,
      amount_cents: 4500,
      is_pending: false,
      sort_order: 2,
    }),
    item({
      line_key: 'C:mileage',
      category: 'C',
      code: 'mileage',
      description: 'Mileage, 9.91 round-trip miles',
      quantity: 991,
      quantity_unit: 'mile_x100',
      unit_rate_cents: 76,
      amount_cents: 753,
      is_pending: false,
      sort_order: 3,
    }),
  ],
  subtotals: subs(500, 0, 5253, 0, 0),
  total_cents: 5753,
  preview_token: 'preview-meetup-991',
};

export const ultimateDetailingQuote: Schemas['QuotePreview'] = {
  ...mobileQuote,
  line_items: [
    ack,
    item({
      line_key: 'C:ud_coord',
      category: 'C',
      code: 'ud_coord',
      description: 'Special Appointment Coordination Fee',
      quantity: 1,
      quantity_unit: 'flat',
      unit_rate_cents: 2000,
      amount_cents: 2000,
      is_pending: false,
      sort_order: 2,
    }),
  ],
  subtotals: subs(500, 0, 2000, 0, 0),
  total_cents: 2500,
  preview_token: 'preview-ud',
};

export const scanningQuote: Schemas['QuotePreview'] = {
  ...ultimateDetailingQuote,
  line_items: [
    ...ultimateDetailingQuote.line_items,
    item({
      line_key: 'D:scanning',
      category: 'D',
      code: 'scanning',
      description: 'High-resolution scanning',
      quantity: 1,
      quantity_unit: 'flat',
      unit_rate_cents: 1000,
      amount_cents: 1000,
      is_pending: false,
      sort_order: 3,
    }),
  ],
  subtotals: subs(500, 0, 2000, 1000, 0),
  total_cents: 3500,
  preview_token: 'preview-scanning',
};

export const waitingQuote: Schemas['QuotePreview'] = {
  ...ultimateDetailingQuote,
  line_items: [
    ...ultimateDetailingQuote.line_items,
    item({
      line_key: 'C:waiting',
      category: 'C',
      code: 'waiting',
      description: 'Waiting time, 15 minutes after 10 included',
      quantity: 15,
      quantity_unit: 'minute',
      unit_rate_cents: 100,
      amount_cents: 1500,
      is_pending: false,
      sort_order: 3,
    }),
  ],
  subtotals: subs(500, 0, 3500, 0, 0),
  total_cents: 4000,
  preview_token: 'preview-waiting',
};

/** One $20 electronic fee per protest, not per page. Four pages are statutory only. */
export const protestElectronicQuote: Schemas['QuotePreview'] = {
  ...mobileQuote,
  line_items: [
    item({
      line_key: 'A:protest',
      category: 'A',
      code: 'protest',
      description: 'Protest of negotiable instrument, 4 pages',
      quantity: 4,
      quantity_unit: 'page',
      unit_rate_cents: 300,
      amount_cents: 1200,
      is_pending: false,
      sort_order: 1,
      statutory_act_code: 'protest_negotiable_instrument',
      statutory_cap_cents: 300,
    }),
    item({
      line_key: 'B:efee',
      category: 'B',
      code: 'efee',
      description: 'Additional electronic notarial fee, 1 protest',
      quantity: 1,
      quantity_unit: 'each',
      unit_rate_cents: 2000,
      amount_cents: 2000,
      is_pending: false,
      sort_order: 2,
      statutory_act_code: 'electronic_notarial_additional',
      statutory_cap_cents: 2000,
    }),
  ],
  subtotals: subs(1200, 2000, 0, 0, 0),
  total_cents: 3200,
  preview_token: 'preview-protest-efee',
};

export const provisionalQuote: Schemas['QuotePreview'] = {
  ...mobileQuote,
  line_items: [
    item({
      line_key: 'A:unknown',
      category: 'A',
      code: 'ack_first',
      description: 'Notarial act',
      quantity: null,
      quantity_unit: 'each',
      unit_rate_cents: null,
      amount_cents: null,
      is_pending: true,
      pending_reason: 'Act type is not known yet',
      sort_order: 1,
    }),
    item({
      line_key: 'C:travel',
      category: 'C',
      code: 'mobile_base',
      description: 'Travel',
      quantity: null,
      quantity_unit: 'flat',
      unit_rate_cents: null,
      amount_cents: null,
      is_pending: true,
      pending_reason: 'Travel will be quoted manually',
      sort_order: 2,
    }),
    ...(mobileQuote.line_items[1] ? [mobileQuote.line_items[1]] : []),
  ],
  subtotals: subs(0, 0, 4500, 0, 0),
  total_cents: 4500,
  is_provisional: true,
  pending_components: [
    { code: 'act_type_unknown', category: 'A', message: 'The notarial act is not known yet.' },
    { code: 'travel_route_unavailable', category: 'C', message: 'Travel will be quoted manually.' },
  ],
  preview_token: 'preview-provisional',
};

export const printingQuote: Schemas['QuotePreview'] = {
  ...ultimateDetailingQuote,
  line_items: [
    ...ultimateDetailingQuote.line_items,
    item({
      line_key: 'D:printing',
      category: 'D',
      code: 'printing',
      description: 'Printing, 8 pages × 2 copies',
      quantity: 16,
      quantity_unit: 'page',
      unit_rate_cents: 25,
      amount_cents: 400,
      is_pending: false,
      sort_order: 3,
    }),
  ],
  subtotals: subs(500, 0, 2000, 400, 0),
  total_cents: 2900,
  preview_token: 'preview-printing',
};

export function config(mapsEmbedKey: string | null): Schemas['PublicConfig'] {
  return {
    services: [
      {
        code: 'mobile',
        display_name: 'Mobile Notary — We Come to You',
        public_description: 'We come to you.',
        is_primary: true,
        sort_order: 1,
      },
      {
        code: 'public_meetup',
        display_name: 'Local Public Meetup',
        public_description: null,
        is_primary: false,
        sort_order: 2,
      },
      {
        code: 'ultimate_detailing',
        display_name: 'Ultimate Detailing & Tint — W Plank Rd',
        public_description: 'By appointment only',
        is_primary: false,
        sort_order: 3,
      },
      {
        code: 'ron',
        display_name: 'Remote Online Notarization',
        public_description: null,
        is_primary: false,
        sort_order: 4,
      },
    ],
    special_locations: [
      {
        id: ID.location,
        name: 'Ultimate Detailing & Tint — W Plank Rd',
        address: '220 W Plank Rd, Altoona, PA',
        public_description: 'By appointment only',
        qr_slug: 'ultimate-detailing',
      },
    ],
    disclosures: {
      appointment_only:
        'Central PA Notary LLC is a mobile, in-person, and remote online appointment-only notary service. Our registered business address is not a public walk-in location. All appointments are subject to confirmation.',
      non_attorney:
        'I am not an attorney licensed to practice law in this Commonwealth. I am not allowed to draft legal records, give advice on legal matters, including immigration, or charge a fee for those activities.',
      penndot: null,
      requested_time_notice: 'Requested times are not confirmed availability.',
    },
    agreement,
    routes_available: false,
    turnstile_site_key: '1x00000000000000000000AA',
    maps_embed_key: mapsEmbedKey,
    business: {
      legal_name: 'Central PA Notary LLC',
      address_lines: ['2223 2nd Ave', 'Altoona, PA 16602'],
      phone: '814-327-9863',
      notary_commission_number: '1437406',
      website: 'centralpanotary.com',
    },
    pricing_settings_version_number: 1,
    optional_services: [],
  };
}

export const submitResult = {
  request_id: ID.request,
  request_reference: 'CPN-1001',
  status: 'new_request' as const,
  quote_id: ID.quote,
  quote_version_id: ID.version,
  total_cents: 6520,
  is_provisional: false,
  portal_url: `https://book.centralpanotary.com/r/${ID.request}?t=one-time-token`,
  portal_link_expires_at: '2026-12-25T18:00:00.000Z',
  acknowledgment_email: 'suppressed_feature_off' as const,
  message: 'Request received — awaiting administrator review. This is not a confirmed appointment.',
};

export const submitResultQueued = {
  ...submitResult,
  acknowledgment_email: 'queued' as const,
};
