import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeQuote,
  mileageCents,
  printingLine,
  qualifyingElectronicActCount,
  reviseQuote,
  roundTripMilesX100FromMeters,
  statutoryLines,
  validatePricingSettings,
  waitingTimeLine,
  type ActEntry,
} from '../src/index.ts';
import {
  acceptedSnap,
  check,
  eq,
  hasError,
  knownActs,
  meetup,
  mobile,
  must,
  oneAck,
  only,
  place,
  priced,
  ron,
  s1,
  settings,
  sumCode,
  ud,
} from './helpers.ts';

function travelOnly(milesX100: number): number {
  return priced(mobile(milesX100, knownActs([]), { documents_count: null, signers_expected: null }))
    .total_cents;
}

export function runExamples(): void {
  eq('example M1', travelOnly(2000), 6020);
  eq('example M1 mileage cents', mileageCents(2000, 76), 1520);
  eq('example M2', travelOnly(2030), 6043);
  eq('example M2 mileage cents', mileageCents(2030, 76), 1543);
  const legs = priced({
    service_type: 'mobile',
    route: { status: 'ok', outbound_meters: 16093, return_meters: 16254 },
    acts: knownActs([]),
    documents_count: null,
    signers_expected: null,
  });
  eq('example M3 miles', roundTripMilesX100FromMeters(16093, 16254), 2010);
  eq('example M3 mileage', only(legs, 'mileage').amount_cents, 1528);
  eq('example M3 travel', legs.total_cents, 6028);
  eq('example M4', travelOnly(3740), 7342);
  eq('example M4 mileage cents', mileageCents(3740, 76), 2842);
  eq('example M5', travelOnly(200), 4652);
  const down = priced(mobile(0, oneAck(), { route: { status: 'unavailable' } }));
  eq('example M6 known total', down.total_cents, 500);
  eq('example M6 ack', only(down, 'ack_first').amount_cents, 500);
  eq('example M6 travel pending', only(down, 'mobile_travel').is_pending, true);
  eq('example M6 travel amount', only(down, 'mobile_travel').amount_cents, null);
  eq(
    'example M6 pending',
    down.pending_components.map((item) => item.code),
    ['travel_route_unavailable'],
  );
  eq('example M6 flag', down.review_flags, ['travel_pending_review']);
  eq('example M6 provisional', down.is_provisional, true);

  const table: [string, number, number][] = [
    ['0.8', 80, 2000],
    ['3.30', 330, 2000],
    ['3.31', 331, 3000],
    ['3.4', 340, 3000],
    ['6.60', 660, 3000],
    ['6.61', 661, 4000],
    ['6.7', 670, 4000],
    ['9.90', 990, 4000],
  ];
  for (const [label, miles, fee] of table) {
    eq(
      `example 8.2 ${label}`,
      only(
        priced(meetup(miles, knownActs([]), { documents_count: null, signers_expected: null })),
        'meetup_tier',
      ).amount_cents,
      fee,
    );
  }
  const justOver = priced(
    meetup(991, knownActs([]), { documents_count: null, signers_expected: null }),
  );
  eq('example 8.2 9.91 base', only(justOver, 'meetup_over_base').amount_cents, 4500);
  eq('example 8.2 9.91 mileage', only(justOver, 'mileage').amount_cents, 753);
  eq('example 8.2 9.91 travel', justOver.total_cents, 5253);
  const ten = priced(
    meetup(1000, knownActs([]), { documents_count: null, signers_expected: null }),
  );
  eq('example 8.2 10.0 travel', ten.total_cents, 5260);
  const fourteen = priced(
    meetup(1420, knownActs([]), { documents_count: null, signers_expected: null }),
  );
  eq('example 8.2 14.2 travel', fourteen.total_cents, 5579);

  eq('example D-2 round once', roundTripMilesX100FromMeters(8, 8), 1);
  eq('example D-2 each leg alone rounds to zero', roundTripMilesX100FromMeters(8, 0), 0);
  eq('example 8.2 raw 5318 miles', roundTripMilesX100FromMeters(5318, 0), 330);
  eq('example 8.2 raw 5319 miles', roundTripMilesX100FromMeters(5319, 0), 331);
  eq('example 8.2 raw 15940 miles', roundTripMilesX100FromMeters(15940, 0), 990);
  eq('example 8.2 raw 15941 miles', roundTripMilesX100FromMeters(15941, 0), 991);
  const rawLow = priced({
    service_type: 'public_meetup',
    route: { status: 'ok', outbound_meters: 5318, return_meters: 0 },
    acts: knownActs([]),
    documents_count: null,
    signers_expected: null,
  });
  eq('example 8.2 raw 5318 fee', only(rawLow, 'meetup_tier').amount_cents, 2000);
  const rawHigh = priced({
    service_type: 'public_meetup',
    route: { status: 'ok', outbound_meters: 5319, return_meters: 0 },
    acts: knownActs([]),
    documents_count: null,
    signers_expected: null,
  });
  eq('example 8.2 raw 5319 fee', only(rawHigh, 'meetup_tier').amount_cents, 3000);
  const raw990 = priced({
    service_type: 'public_meetup',
    route: { status: 'ok', outbound_meters: 15940, return_meters: 0 },
    acts: knownActs([]),
    documents_count: null,
    signers_expected: null,
  });
  eq('example 8.2 raw 15940 fee', only(raw990, 'meetup_tier').amount_cents, 4000);
  const raw991 = priced({
    service_type: 'public_meetup',
    route: { status: 'ok', outbound_meters: 15941, return_meters: 0 },
    acts: knownActs([]),
    documents_count: null,
    signers_expected: null,
  });
  eq('example 8.2 raw 15941 travel', raw991.total_cents, 5253);

  const ud1 = priced(ud(oneAck()));
  eq('example UD1 total', ud1.total_cents, 2500);
  eq('example UD1 ack', only(ud1, 'ack_first').amount_cents, 500);
  eq('example UD1 fee', only(ud1, 'ud_coord').amount_cents, 2000);
  const udKey = only(ud1, 'ud_coord').line_key;
  const ud2 = priced(
    ud(oneAck(), {
      admin: {
        adjustments: [
          {
            adjusts_line_key: udKey,
            amount_cents: -1000,
            kind: 'reduction',
            reason: 'reduced coordination',
          },
        ],
      },
    }),
  );
  eq('example UD2 total', ud2.total_cents, 1500);
  eq('example UD2 reduction', only(ud2, 'adjustment').amount_cents, -1000);
  const ud3 = priced(
    ud(oneAck(), {
      admin: {
        adjustments: [
          { adjusts_line_key: udKey, amount_cents: -2000, kind: 'waiver', reason: 'waived' },
        ],
      },
    }),
  );
  eq('example UD3 total', ud3.total_cents, 500);
  eq('example UD3 waiver', only(ud3, 'adjustment').amount_cents, -2000);

  const s2 = settings({
    id: '01JQUOTEENGINESETTINGS0002',
    version_number: 2,
    ud_coordination_fee_cents: 2500,
  });
  const frozen = priced(ud(oneAck()), s1());
  const again = priced(ud(oneAck()), s1());
  const fresh = priced(ud(oneAck()), s2);
  eq('example UD4 v1', frozen.total_cents, 2500);
  eq('example UD4 v1 again', again.total_cents, 2500);
  eq('example UD4 v1 settings', frozen.pricing_settings_version_id, s1().id);
  eq('example UD4 new total', fresh.total_cents, 3000);
  eq('example UD4 new fee', only(fresh, 'ud_coord').amount_cents, 2500);

  const ud5 = priced(ud(oneAck(), { printing: { jobs: [{ pages: 8, copies: 2 }] } }));
  eq('example UD5 total', ud5.total_cents, 2900);
  eq('example UD5 printing', only(ud5, 'printing').amount_cents, 400);
  const udSnap = acceptedSnap(ud(oneAck()));
  const ud6 = must(
    reviseQuote(
      udSnap,
      place,
      ud(oneAck(), {
        admin: {
          adjustments: [
            {
              adjusts_line_key: udKey,
              amount_cents: -1000,
              kind: 'reduction',
              reason: 'reduced after acceptance',
            },
          ],
        },
      }),
      place,
      s1(),
      'reduced after acceptance',
    ),
    'example UD6',
  );
  eq('example UD6 total', ud6.result.total_cents, 1500);
  eq('example UD6 class', ud6.revision_class, 'decrease_only');
  eq('example UD6 reacceptance', ud6.requires_reacceptance, false);
  eq('example UD6 notify', ud6.customer_notification_required, true);
  eq('example UD6 supersede when', ud6.supersede_previous_on, 'this_version_issued');
  const ud7 = must(
    reviseQuote(
      udSnap,
      place,
      ud(oneAck(), { printing: { jobs: [{ pages: 8, copies: 1 }] } }),
      place,
      s1(),
      'printing added',
    ),
    'example UD7',
  );
  eq('example UD7 total', ud7.result.total_cents, 2700);
  eq('example UD7 printing', only(ud7.result, 'printing').amount_cents, 200);
  eq('example UD7 class', ud7.revision_class, 'material');
  eq('example UD7 reacceptance', ud7.requires_reacceptance, true);

  const sCases = statutoryLines(
    knownActs([{ act_type: 'acknowledgment', certificates: [{ individuals: 3 }] }]),
    s1(),
  );
  eq(
    'example S1',
    sCases.lines.reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
    900,
  );
  const s2lines = statutoryLines(
    knownActs([
      { act_type: 'acknowledgment', certificates: [{ individuals: 1 }, { individuals: 1 }] },
    ]),
    s1(),
  );
  eq(
    'example S2',
    s2lines.lines.reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
    1000,
  );
  const s3 = statutoryLines(
    knownActs([
      { act_type: 'oath_affirmation', individuals: 2 },
      { act_type: 'witness_signature', signatures: 3 },
    ]),
    s1(),
  );
  eq(
    'example S3',
    s3.lines.reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
    2500,
  );
  const s4 = statutoryLines(
    knownActs([{ act_type: 'protest_negotiable_instrument', pages: 4 }]),
    s1(),
  );
  eq(
    'example S4',
    s4.lines.reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
    1200,
  );
  eq('example S4 quantity', s4.lines[0]?.quantity, 4);
  const s5 = statutoryLines(
    knownActs([
      {
        act_type: 'oath_affirmation',
        individuals: 1,
        no_charge_reason: 'Legally required no-charge act',
      },
    ]),
    s1(),
  );
  eq('example S5 amount', s5.lines[0]?.amount_cents, 0);
  eq('example S5 no charge', s5.lines[0]?.is_no_charge, true);
  eq('example S5 reason', s5.lines[0]?.reason, 'Legally required no-charge act');

  const r1 = priced(ron(oneAck(1, { electronic: true })));
  eq('example R1 total', r1.total_cents, 2500);
  eq('example R1 e-fee', only(r1, 'efee').amount_cents, 2000);
  const r2 = priced(
    ron(oneAck(1, { electronic: true })),
    settings({ ron_electronic_fee_per_act_cents: 1500 }),
  );
  eq('example R2 total', r2.total_cents, 2000);
  eq('example R2 e-fee', only(r2, 'efee').amount_cents, 1500);
  const r3 = priced(ron(oneAck(3, { electronic: true })));
  eq('example R3 statutory', r3.subtotals.subtotal_statutory_cents, 900);
  eq('example R3 e-fee quantity', only(r3, 'efee').quantity, 1);
  eq('example R3 e-fee', only(r3, 'efee').amount_cents, 2000);
  eq('example R3 total', r3.total_cents, 2900);
  const r4 = priced(
    ron(knownActs([{ act_type: 'witness_signature', signatures: 3, electronic: true }])),
  );
  eq('example R4 statutory', sumCode(r4, 'witness_signature'), 1500);
  eq('example R4 e-fee quantity', only(r4, 'efee').quantity, 3);
  eq('example R4 total', r4.total_cents, 7500);
  const r5 = priced(
    ron(
      knownActs([
        {
          act_type: 'acknowledgment',
          document_ref: 'doc1',
          electronic: true,
          certificates: [{ individuals: 1 }],
        },
        {
          act_type: 'acknowledgment',
          document_ref: 'doc2',
          electronic: true,
          certificates: [{ individuals: 1 }],
        },
      ]),
    ),
  );
  eq('example R5 statutory', r5.subtotals.subtotal_statutory_cents, 1000);
  eq('example R5 e-fee quantity', only(r5, 'efee').quantity, 2);
  eq('example R5 total', r5.total_cents, 5000);
  const r6key = only(r1, 'efee').line_key;
  const r6 = priced(
    ron(oneAck(1, { electronic: true }), {
      admin: {
        rate_overrides: [{ line_key: r6key, unit_rate_cents: 1000, reason: 'reduced e-fee' }],
      },
    }),
  );
  eq('example R6 total', r6.total_cents, 1500);
  eq('example R6 e-fee', only(r6, 'efee').amount_cents, 1000);
  const r7 = computeQuote(
    ron(oneAck(1, { electronic: true }), {
      admin: { rate_overrides: [{ line_key: r6key, unit_rate_cents: 2500, reason: 'over cap' }] },
    }),
    s1(),
  );
  check('example R7 rejected', hasError(r7, 'ELECTRONIC_FEE_CAP_EXCEEDED'));

  const protest: ActEntry = {
    act_type: 'protest_negotiable_instrument',
    pages: 4,
    electronic: true,
  };
  eq('example D-7 protest count', qualifyingElectronicActCount(protest), 1);
  eq(
    'example D-7 protest count ignores unknown pages',
    qualifyingElectronicActCount({ ...protest, pages: null }),
    1,
  );
  eq(
    'example D-7 not electronic',
    qualifyingElectronicActCount({ ...protest, electronic: false }),
    null,
  );
  eq(
    'example D-7 ack certificate not individuals',
    qualifyingElectronicActCount({
      act_type: 'acknowledgment',
      electronic: true,
      certificates: [{ individuals: 3 }],
    }),
    1,
  );
  const protestQuote = priced(ron(knownActs([protest])));
  eq('example D-7 protest statutory', only(protestQuote, 'protest').amount_cents, 1200);
  eq('example D-7 protest e-fee', only(protestQuote, 'efee').amount_cents, 2000);
  eq('example D-7 protest e-fee quantity', only(protestQuote, 'efee').quantity, 1);
  eq('example D-7 protest total', protestQuote.total_cents, 3200);

  const p1 = printingLine({ jobs: [{ pages: 8, copies: 2 }] }, s1());
  eq('example P1', p1.line?.amount_cents, 400);
  const p2 = printingLine({ jobs: [{ pages: 8, copies: 1 }] }, s1());
  eq('example P2', p2.line?.amount_cents, 200);
  const p3 = priced(ud(oneAck(), { printing: null }));
  check('example P3 no printing line', !p3.line_items.some((line) => line.code === 'printing'));
  eq('example P3 total', p3.total_cents, 2500);
  const p4 = priced(ud(oneAck(), { printing: { jobs: [{ pages: null, copies: 2 }] } }));
  eq('example P4 printing pending', only(p4, 'printing').is_pending, true);
  eq('example P4 printing amount', only(p4, 'printing').amount_cents, null);
  eq(
    'example P4 pending',
    p4.pending_components.map((item) => item.code),
    ['printing_quantity_unknown'],
  );
  eq('example P4 known total', p4.total_cents, 2500);
  eq('example P4 provisional', p4.is_provisional, true);

  const n1 = priced(ud({ kind: 'not_sure', description: 'customer is not sure' }));
  eq('example N1 known total', n1.total_cents, 2000);
  eq(
    'example N1 pending',
    n1.pending_components.map((item) => item.code),
    ['act_type_unknown'],
  );
  eq('example N1 flag', n1.review_flags, ['act_not_sure']);
  eq('example N1 provisional', n1.is_provisional, true);
  const n2input = mobile(2000, oneAck(), {
    shipping: { requested: true, destination: '1 Main St, Altoona, PA' },
  });
  const n2 = priced(n2input);
  eq('example N2 known total', n2.total_cents, 6520);
  eq('example N2 shipping pending', only(n2, 'shipping').is_pending, true);
  eq('example N2 shipping amount', only(n2, 'shipping').amount_cents, null);
  eq(
    'example N2 pending',
    n2.pending_components.map((item) => item.code),
    ['shipping_rate_pending'],
  );
  eq('example N2 provisional', n2.is_provisional, true);
  const carrierCents = 1234;
  const n2snap = acceptedSnap(n2input);
  const n2next = mobile(2000, oneAck(), {
    shipping: {
      requested: true,
      destination: '1 Main St, Altoona, PA',
      actual_rate_cents: carrierCents,
    },
  });
  const n2v2 = must(
    reviseQuote(n2snap, place, n2next, place, s1(), 'carrier rate entered'),
    'example N2-v2',
  );
  eq('example N2-v2 total', n2v2.result.total_cents, 6520 + carrierCents);
  eq('example N2-v2 shipping', only(n2v2.result, 'shipping').amount_cents, carrierCents);
  eq('example N2-v2 pending', n2v2.result.pending_components, []);
  eq('example N2-v2 provisional', n2v2.result.is_provisional, false);
  eq('example N2-v2 class', n2v2.revision_class, 'material');
  eq('example N2-v2 reacceptance', n2v2.requires_reacceptance, true);
  const n3 = priced(mobile(0, oneAck(), { route: { status: 'unavailable' } }));
  eq('example N3 known total', n3.total_cents, 500);
  eq(
    'example N3 pending',
    n3.pending_components.map((item) => item.code),
    ['travel_route_unavailable'],
  );

  const extraAck = ud(oneAck(3));
  const extraKey = only(priced(extraAck), 'ack_additional').line_key;
  const extraOver = computeQuote(
    {
      ...extraAck,
      admin: {
        rate_overrides: [
          { line_key: extraKey, unit_rate_cents: 300, reason: 'above additional cap' },
        ],
      },
    },
    s1(),
  );
  check('example 8.7 additional $3 rejected', hasError(extraOver, 'STATUTORY_CAP_EXCEEDED'));
  if (!extraOver.ok) {
    const error = extraOver.errors.find((item) => item.code === 'STATUTORY_CAP_EXCEEDED');
    eq('example 8.7 additional cap', error && 'cap_cents' in error ? error.cap_cents : null, 200);
  }
  const witnessInput = ud(knownActs([{ act_type: 'witness_signature', signatures: 1 }]));
  const witnessKey = only(priced(witnessInput), 'witness_signature').line_key;
  const witnessOk = priced({
    ...witnessInput,
    admin: { rate_overrides: [{ line_key: witnessKey, unit_rate_cents: 500, reason: 'at cap' }] },
  });
  eq('example 8.7 witness at cap', only(witnessOk, 'witness_signature').amount_cents, 500);
  const oathInput = ud(knownActs([{ act_type: 'oath_affirmation', individuals: 1 }]));
  const oathKey = only(priced(oathInput), 'oath_affirmation').line_key;
  const oathOk = priced({
    ...oathInput,
    admin: { rate_overrides: [{ line_key: oathKey, unit_rate_cents: 400, reason: 'discount' }] },
  });
  eq('example 8.7 oath $4', only(oathOk, 'oath_affirmation').amount_cents, 400);
  const oathCut = priced({
    ...oathInput,
    admin: {
      adjustments: [
        { adjusts_line_key: oathKey, amount_cents: -100, kind: 'reduction', reason: 'discount' },
      ],
    },
  });
  eq('example 8.7 oath E line net', oathCut.total_cents, priced(oathInput).total_cents - 100);
  const tooLow = computeQuote(
    {
      ...oathInput,
      admin: {
        adjustments: [
          { adjusts_line_key: oathKey, amount_cents: -600, kind: 'waiver', reason: 'too much' },
        ],
      },
    },
    s1(),
  );
  check('example 8.7 adjustment below zero', hasError(tooLow, 'ADJUSTMENT_EXCEEDS_LINE'));
  const settings2500 = validatePricingSettings(
    settings({ ron_electronic_fee_per_act_cents: 2500 }),
  );
  check('example 8.7 settings 2500 invalid', hasError(settings2500, 'INVALID_SETTINGS'));
  check('example 8.7 settings 2500 cap', hasError(settings2500, 'ELECTRONIC_FEE_CAP_EXCEEDED'));

  const waitLong = waitingTimeLine(
    { minutes: 25, admin_approved_charge: true, reason: 'signer delayed' },
    s1(),
  );
  eq('example 8.8 25 approved', waitLong?.amount_cents, 1500);
  eq('example 8.8 25 quantity', waitLong?.quantity, 15);
  eq('example 8.8 25 category', waitLong?.category, 'C');
  const quotedWait = priced(
    ud(oneAck(), {
      waiting: { minutes: 25, admin_approved_charge: true, reason: 'signer delayed' },
    }),
  );
  eq('example 8.8 on a quote', only(quotedWait, 'waiting').amount_cents, 1500);
  eq('example 8.8 quote total', quotedWait.total_cents, 4000);
  eq(
    'example 8.8 8 minutes',
    waitingTimeLine({ minutes: 8, admin_approved_charge: true, reason: 'short wait' }, s1()),
    null,
  );
  eq(
    'example 8.8 not approved',
    waitingTimeLine({ minutes: 25, admin_approved_charge: false, reason: 'tracked only' }, s1()),
    null,
  );
  const tracked = priced(
    ud(oneAck(), {
      waiting: { minutes: 25, admin_approved_charge: false, reason: 'tracked only' },
    }),
  );
  check(
    'example 8.8 not approved has no line',
    !tracked.line_items.some((line) => line.code === 'waiting'),
  );

  const scan = priced(ud(oneAck(), { scanning_packages: 2 }));
  eq('example scanning two packages', only(scan, 'scanning').amount_cents, 2000);
  eq('example scanning unit', only(scan, 'scanning').quantity_unit, 'package');
  eq('example scanning total', scan.total_cents, 4500);

  const nullMiles = settings({ mileage_rate_cents_per_mile: null });
  const pendingRate = priced(mobile(2000, oneAck()), nullMiles);
  eq('example null mileage amount', only(pendingRate, 'mileage').amount_cents, null);
  eq('example null mileage pending', only(pendingRate, 'mileage').is_pending, true);
  eq('example null mileage base still known', only(pendingRate, 'mobile_base').amount_cents, 4500);
  eq('example null mileage total', pendingRate.total_cents, 5000);
  eq(
    'example null mileage code',
    pendingRate.pending_components.map((item) => item.code),
    ['rate_not_configured'],
  );
  const zeroRate = settings({ mileage_rate_cents_per_mile: 0 });
  const zeroMiles = priced(mobile(2000, oneAck()), zeroRate);
  eq('example zero mileage is a known zero', only(zeroMiles, 'mileage').amount_cents, 0);
  eq('example zero mileage not pending', only(zeroMiles, 'mileage').is_pending, false);

  const custom = settings({
    mobile_base_travel_cents: 1000,
    mileage_rate_cents_per_mile: 100,
    meetup_tiers: [
      { tier_order: 1, max_round_trip_miles_x100: 330, fee_cents: 1111 },
      { tier_order: 2, max_round_trip_miles_x100: 660, fee_cents: 2222 },
      { tier_order: 3, max_round_trip_miles_x100: 990, fee_cents: 3333 },
    ],
    meetup_over_tiers_base_cents: 4444,
    meetup_over_tiers_rate_cents_per_mile: 50,
    ud_coordination_fee_cents: 777,
    printing_per_page_per_copy_cents: 7,
    scanning_package_cents: 333,
    waiting_included_minutes: 5,
    waiting_per_minute_cents: 20,
    ron_electronic_fee_per_act_cents: 123,
  });
  eq(
    'example rates from settings mobile',
    priced(mobile(100, knownActs([]), { documents_count: null, signers_expected: null }), custom)
      .total_cents,
    1100,
  );
  eq(
    'example rates from settings meetup',
    only(
      priced(meetup(100, knownActs([]), { documents_count: null, signers_expected: null }), custom),
      'meetup_tier',
    ).amount_cents,
    1111,
  );
  eq(
    'example rates from settings over tier',
    priced(meetup(1000, knownActs([]), { documents_count: null, signers_expected: null }), custom)
      .total_cents,
    4944,
  );
  const customUd = priced(
    ud(oneAck(), {
      printing: { jobs: [{ pages: 2, copies: 3 }] },
      scanning_packages: 2,
      waiting: { minutes: 8, admin_approved_charge: true, reason: 'wait' },
    }),
    custom,
  );
  eq('example rates from settings ud', only(customUd, 'ud_coord').amount_cents, 777);
  eq('example rates from settings printing', only(customUd, 'printing').amount_cents, 42);
  eq('example rates from settings scanning', only(customUd, 'scanning').amount_cents, 666);
  eq('example rates from settings waiting', only(customUd, 'waiting').amount_cents, 60);
  const customRon = priced(ron(oneAck(1, { electronic: true })), custom);
  eq('example rates from settings e-fee', only(customRon, 'efee').amount_cents, 123);
  eq('example rates from settings ron total', customRon.total_cents, 623);

  const lowCap = settings({
    statutory_schedule: {
      ...s1().statutory_schedule,
      max_fee_cents: {
        ...s1().statutory_schedule.max_fee_cents,
        acknowledgment_first_individual: 400,
      },
    },
  });
  eq(
    'example statutory cap from schedule',
    only(priced(ud(oneAck()), lowCap), 'ack_first').amount_cents,
    400,
  );
  const lowKey = only(priced(ud(oneAck()), lowCap), 'ack_first').line_key;
  const lowOver = computeQuote(
    {
      ...ud(oneAck()),
      admin: {
        rate_overrides: [{ line_key: lowKey, unit_rate_cents: 401, reason: 'over the schedule' }],
      },
    },
    lowCap,
  );
  check(
    'example statutory cap from schedule rejects 401',
    hasError(lowOver, 'STATUTORY_CAP_EXCEEDED'),
  );
  if (!lowOver.ok) {
    const error = lowOver.errors.find((item) => item.code === 'STATUTORY_CAP_EXCEEDED');
    eq('example statutory cap value', error && 'cap_cents' in error ? error.cap_cents : null, 400);
  }

  const flipped = settings({
    meetup_tiers: [
      { tier_order: 1, max_round_trip_miles_x100: 660, fee_cents: 2000 },
      { tier_order: 2, max_round_trip_miles_x100: 330, fee_cents: 3000 },
    ],
  });
  check(
    'example non-ascending tiers',
    hasError(validatePricingSettings(flipped), 'INVALID_SETTINGS'),
  );
  check(
    'example negative base',
    hasError(
      validatePricingSettings(settings({ mobile_base_travel_cents: -1 })),
      'INVALID_SETTINGS',
    ),
  );
  check(
    'example shipping rate in settings rejected',
    hasError(
      validatePricingSettings(
        settings({
          optional_services: [
            {
              code: 'shipping',
              display_name: 'Shipping',
              unit: 'individually_quoted',
              rate_cents: 999,
            },
          ],
        }),
      ),
      'INVALID_SETTINGS',
    ),
  );

  const hinted = settings({
    field_hints: {
      ...s1().field_hints,
      scanning_package_cents: { is_proposed: false, label: 'confirmed by owner' },
    },
  });
  eq(
    'example field hints do not change the price',
    priced(ud(oneAck(), { scanning_packages: 1 }), hinted).total_cents,
    priced(ud(oneAck(), { scanning_packages: 1 })).total_cents,
  );
  const kept = validatePricingSettings(hinted);
  eq(
    'example field hints preserved',
    kept.ok && kept.value.field_hints.scanning_package_cents?.is_proposed,
    false,
  );

  const same = mobile(2000, oneAck());
  eq('example deterministic', JSON.stringify(priced(same)), JSON.stringify(priced(same)));

  eq(
    'example §8 three signers',
    priced(mobile(2000, oneAck(), { signers_expected: 3 })).review_flags,
    [],
  );
  const four = priced(mobile(2000, oneAck(), { signers_expected: 4 }));
  eq('example §8 four signers flag', four.review_flags, ['signers_over_threshold']);
  eq('example §8 four signers provisional', four.is_provisional, true);
  eq('example §8 four signers total', four.total_cents, 6520);
  eq(
    'example §8 many attendees',
    priced(mobile(2000, oneAck(), { attendees_expected: 4 })).review_flags,
    ['many_attendees'],
  );
  eq(
    'example null review threshold',
    priced(
      mobile(2000, oneAck(), { signers_expected: 10 }),
      settings({ review_signer_threshold: null }),
    ).review_flags,
    [],
  );

  check(
    'example route required',
    hasError(
      computeQuote(
        { service_type: 'mobile', acts: oneAck(), documents_count: 1, signers_expected: 1 },
        s1(),
      ),
      'ROUTE_REQUIRED',
    ),
  );

  const shorter = must(
    reviseQuote(
      acceptedSnap(mobile(2000, oneAck())),
      place,
      mobile(1000, oneAck()),
      place,
      s1(),
      'shorter measured trip',
    ),
    'example D-5 shorter trip',
  );
  check(
    'example D-5 shorter trip total fell',
    shorter.revised_total_cents < shorter.previous_total_cents,
  );
  eq('example D-5 shorter trip class', shorter.revision_class, 'material');
  eq('example D-5 shorter trip reacceptance', shorter.requires_reacceptance, true);

  const ackSnap = acceptedSnap(ud(oneAck()));
  const lowerRate = must(
    reviseQuote(
      ackSnap,
      place,
      ud(oneAck(), {
        admin: {
          rate_overrides: [
            {
              line_key: only(ackSnap.result, 'ack_first').line_key,
              unit_rate_cents: 300,
              reason: 'discount',
            },
          ],
        },
      }),
      place,
      s1(),
      'lower statutory rate',
    ),
    'example D-5 lower statutory rate',
  );
  eq('example D-5 lower statutory rate class', lowerRate.revision_class, 'decrease_only');
  eq('example D-5 lower statutory rate total', lowerRate.revised_total_cents, 2300);
  eq('example D-5 lower statutory rate reacceptance', lowerRate.requires_reacceptance, false);
  eq('example D-5 lower statutory rate notify', lowerRate.customer_notification_required, true);

  const offset = must(
    reviseQuote(
      ackSnap,
      place,
      ud(oneAck(), {
        admin: {
          rate_overrides: [
            { line_key: udKey, unit_rate_cents: 2500, reason: 'higher coordination' },
          ],
          adjustments: [
            {
              adjusts_line_key: udKey,
              amount_cents: -1000,
              kind: 'waiver',
              reason: 'partial waiver',
            },
          ],
        },
      }),
      place,
      s1(),
      'rate up and waiver',
    ),
    'example D-5 increase offset by waiver',
  );
  eq('example D-5 increase offset total', offset.revised_total_cents, 2000);
  eq('example D-5 increase offset class', offset.revision_class, 'material');

  const dated = must(
    reviseQuote(
      ackSnap,
      place,
      ud(oneAck(), {
        admin: {
          adjustments: [
            { adjusts_line_key: udKey, amount_cents: -500, kind: 'reduction', reason: 'courtesy' },
          ],
        },
      }),
      { location_ref: place.location_ref, appointment_at: '2026-12-02T15:00:00.000Z' },
      s1(),
      'date moved',
    ),
    'example D-5 appointment change',
  );
  check(
    'example D-5 appointment change total fell',
    dated.revised_total_cents < dated.previous_total_cents,
  );
  eq('example D-5 appointment change class', dated.revision_class, 'material');

  const switched = must(
    reviseQuote(
      acceptedSnap(meetup(330, oneAck())),
      place,
      ud(oneAck(), {
        admin: {
          adjustments: [
            {
              adjusts_line_key: udKey,
              amount_cents: -100,
              kind: 'reduction',
              reason: 'service change',
            },
          ],
        },
      }),
      place,
      s1(),
      'service changed',
    ),
    'example D-5 service change',
  );
  eq('example D-5 service change class', switched.revision_class, 'material');
  eq('example D-5 service change reacceptance', switched.requires_reacceptance, true);

  const identical = must(
    reviseQuote(ackSnap, place, ud(oneAck()), place, s1(), 'no price change'),
    'example D-5 equal total',
  );
  eq('example D-5 equal total', identical.revised_total_cents, identical.previous_total_cents);
  eq('example D-5 equal total class', identical.revision_class, 'material');

  const freeElectronic = priced(
    ron(
      knownActs([
        {
          act_type: 'oath_affirmation',
          individuals: 1,
          electronic: true,
          no_charge_reason: 'required by law',
        },
      ]),
    ),
  );
  eq(
    'example no-charge keeps e-fee statutory',
    only(freeElectronic, 'oath_affirmation').amount_cents,
    0,
  );
  eq(
    'example no-charge keeps e-fee flag',
    only(freeElectronic, 'oath_affirmation').is_no_charge,
    true,
  );
  eq('example no-charge keeps e-fee', only(freeElectronic, 'efee').amount_cents, 2000);

  const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
  const banned = [
    'Date.now',
    'new Date',
    'Math.random',
    'Math.round',
    'fetch(',
    'setTimeout',
    'setInterval',
    'node:',
    'process.',
    'require(',
    'toFixed',
  ];
  const offenders: string[] = [];
  for (const file of readdirSync(srcDir)) {
    if (!file.endsWith('.ts')) continue;
    const text = readFileSync(join(srcDir, file), 'utf8');
    for (const token of banned) {
      if (text.includes(token)) offenders.push(`${file} ${token}`);
    }
  }
  eq('example workers purity', offenders, []);
}
