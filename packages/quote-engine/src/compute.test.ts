import assert from 'node:assert/strict';
import {
  billableStatutoryLines,
  computeQuote,
  mileageCents,
  reviseQuote,
  roundTripMilesX100FromMeters,
  type ActEntry,
  type PricingSettingsVersion,
  type QuoteInput,
  type VersionSnapshot,
} from './index.ts';

const schedule = {
  id: '01JDEFAULTSTATSCHEDULE0001',
  version_label: 'PA-v1.2-spec',
  max_fee_cents: {
    acknowledgment_first_individual: 500,
    acknowledgment_additional_individual: 200,
    oath_affirmation: 500,
    verification_on_oath: 500,
    witness_signature: 500,
    certified_copy: 500,
    protest_negotiable_instrument: 300,
    electronic_notarial_additional: 2000,
  },
};

const S1: PricingSettingsVersion = {
  id: '01JDEFAULTPRICING000000001',
  version_number: 1,
  statutory_fee_schedule_id: schedule.id,
  statutory_schedule: schedule,
  mobile_base_travel_cents: 4500,
  mileage_rate_cents_per_mile: 76,
  meetup_tiers: [
    { tier_order: 1, max_round_trip_miles_x100: 330, fee_cents: 2000 },
    { tier_order: 2, max_round_trip_miles_x100: 660, fee_cents: 3000 },
    { tier_order: 3, max_round_trip_miles_x100: 990, fee_cents: 4000 },
  ],
  meetup_over_tiers_base_cents: 4500,
  meetup_over_tiers_rate_cents_per_mile: 76,
  ud_coordination_fee_cents: 2000,
  printing_per_page_per_copy_cents: 25,
  scanning_package_cents: 1000,
  waiting_included_minutes: 10,
  waiting_per_minute_cents: 100,
  ron_electronic_fee_per_act_cents: 2000,
  review_signer_threshold: 3,
  optional_services: [],
  discount_presets: [],
  field_hints: {},
};

function miles(x100: number): QuoteInput['route'] {
  return { status: 'admin_corrected', round_trip_miles_x100: x100, reason: 'fixture' };
}

function ack(individuals: number | null, extra: Partial<ActEntry> = {}): ActEntry {
  return {
    act_type: 'acknowledgment',
    certificates: individuals == null ? [{ individuals: null }] : [{ individuals }],
    ...extra,
  };
}

function quote(partial: Partial<QuoteInput> & Pick<QuoteInput, 'service_type'>): QuoteInput {
  return {
    acts: { kind: 'known', acts: [ack(1)] },
    documents_count: 1,
    signers_expected: 1,
    ...partial,
  };
}

function must(input: QuoteInput) {
  const result = computeQuote(input, S1);
  assert.equal(result.ok, true, JSON.stringify(result));
  if (!result.ok) throw new Error('unreachable');
  return result.value;
}

const checks: Array<[string, () => void]> = [
  ['mileage half-up', () => assert.equal(mileageCents(1420, 76), 1079)],
  ['9.91 miles is $52.53 travel', () => assert.equal(4500 + mileageCents(991, 76), 5253)],
  ['meters 32347 -> 20.10', () => assert.equal(roundTripMilesX100FromMeters(16093, 16254), 2010)],
  ['meters 5318 -> 3.30', () => assert.equal(roundTripMilesX100FromMeters(5318, 0), 330)],
  ['meters 5319 -> 3.31', () => assert.equal(roundTripMilesX100FromMeters(5319, 0), 331)],
  ['meters 15940 -> 9.90', () => assert.equal(roundTripMilesX100FromMeters(15940, 0), 990)],
  ['meters 15941 -> 9.91', () => assert.equal(roundTripMilesX100FromMeters(15941, 0), 991)],
  [
    '20 mobile $65.20',
    () =>
      assert.equal(must(quote({ service_type: 'mobile', route: miles(2000) })).total_cents, 6520),
  ],
  [
    '20b close mobile not meetup',
    () => {
      const value = must({
        service_type: 'mobile',
        route: miles(200),
        acts: { kind: 'known', acts: [] },
        documents_count: 0,
        signers_expected: 1,
      });
      assert.equal(value.total_cents, 4652);
      assert.equal(
        value.line_items.some((line) => line.code === 'meetup_tier'),
        false,
      );
    },
  ],
  [
    '21 meetup thresholds',
    () => {
      const totals = [330, 331, 660, 661, 990].map(
        (distance) =>
          must(quote({ service_type: 'public_meetup', route: miles(distance) })).total_cents,
      );
      assert.deepEqual(totals, [2500, 3500, 3500, 4500, 4500]);
    },
  ],
  [
    '22 over 9.9',
    () => {
      assert.equal(
        must(quote({ service_type: 'public_meetup', route: miles(1000) })).total_cents,
        5760,
      );
      assert.equal(
        must(quote({ service_type: 'public_meetup', route: miles(1420) })).total_cents,
        6079,
      );
      assert.equal(
        must(quote({ service_type: 'public_meetup', route: miles(991) })).subtotals
          .subtotal_travel_coordination_cents,
        5253,
      );
    },
  ],
  [
    '23 printing 8x2',
    () =>
      assert.equal(
        must(
          quote({
            service_type: 'ultimate_detailing',
            printing: { jobs: [{ pages: 8, copies: 2 }] },
          }),
        ).total_cents,
        2900,
      ),
  ],
  [
    '24 additional individuals',
    () =>
      assert.equal(
        must(quote({ service_type: 'ultimate_detailing', acts: { kind: 'known', acts: [ack(3)] } }))
          .total_cents,
        2900,
      ),
  ],
  [
    '24b two certificates',
    () =>
      assert.equal(
        must(
          quote({
            service_type: 'ultimate_detailing',
            acts: {
              kind: 'known',
              acts: [
                {
                  act_type: 'acknowledgment',
                  certificates: [{ individuals: 1 }, { individuals: 1 }],
                },
              ],
            },
          }),
        ).total_cents,
        3000,
      ),
  ],
  [
    '25 cap and negative adjustment',
    () => {
      const base = quote({ service_type: 'ultimate_detailing' });
      const over = computeQuote(
        {
          ...base,
          admin: {
            rate_overrides: [{ line_key: 'ack_first', unit_rate_cents: 600, reason: 'no' }],
          },
        },
        S1,
      );
      assert.equal(over.ok, false);
      const ok = computeQuote(
        {
          ...base,
          admin: {
            rate_overrides: [{ line_key: 'ack_first', unit_rate_cents: 300, reason: 'discount' }],
          },
        },
        S1,
      );
      assert.equal(ok.ok, true);
      if (ok.ok)
        assert.equal(
          ok.value.line_items.find((line) => line.line_key === 'ack_first')?.amount_cents,
          300,
        );
      const efee = computeQuote(
        {
          ...base,
          admin: { rate_overrides: [{ line_key: 'efee', unit_rate_cents: 2500, reason: 'no' }] },
        },
        S1,
      );
      assert.equal(efee.ok, false);
      const positive = computeQuote(
        {
          ...base,
          admin: {
            adjustments: [
              { adjusts_line_key: 'ack_first', amount_cents: 100, kind: 'reduction', reason: 'up' },
            ],
          },
        },
        S1,
      );
      assert.equal(positive.ok, false);
      const badSettings = computeQuote(base, { ...S1, ron_electronic_fee_per_act_cents: 2100 });
      assert.equal(badSettings.ok, false);
    },
  ],
  [
    '26 unknown quantity',
    () => {
      const value = must(
        quote({
          service_type: 'mobile',
          route: miles(2000),
          acts: { kind: 'known', acts: [ack(null)] },
        }),
      );
      assert.equal(value.is_provisional, true);
      assert.equal(value.total_cents, 6020);
      assert.ok(value.pending_components.some((item) => item.code === 'act_quantity_unknown'));
    },
  ],
  [
    '27 RON acts',
    () => {
      const value = must({
        service_type: 'ron',
        documents_count: 2,
        signers_expected: 2,
        acts: {
          kind: 'known',
          acts: [
            { act_type: 'acknowledgment', certificates: [{ individuals: 2 }], electronic: true },
            { act_type: 'verification_on_oath', individuals: 2, electronic: true },
          ],
        },
        ron: { platform_charge: { status: 'none' } },
      });
      assert.equal(value.total_cents, 7700);
      assert.equal(value.subtotals.subtotal_electronic_cents, 6000);
    },
  ],
  [
    '27 protest e-fee is one per protest',
    () => {
      const value = must({
        service_type: 'ron',
        documents_count: 1,
        signers_expected: 1,
        acts: {
          kind: 'known',
          acts: [{ act_type: 'protest_negotiable_instrument', pages: 4, electronic: true }],
        },
        ron: { platform_charge: { status: 'none' } },
      });
      assert.equal(value.subtotals.subtotal_statutory_cents, 1200);
      assert.equal(value.subtotals.subtotal_electronic_cents, 2000);
    },
  ],
  [
    '27b platform unknown',
    () => {
      const value = must({
        service_type: 'ron',
        documents_count: 1,
        signers_expected: 1,
        acts: { kind: 'known', acts: [{ ...ack(1), electronic: true }] },
        ron: { platform_charge: { status: 'unknown' } },
      });
      assert.equal(value.total_cents, 2500);
      assert.equal(value.is_provisional, true);
    },
  ],
  [
    '11 UD $25',
    () => assert.equal(must(quote({ service_type: 'ultimate_detailing' })).total_cents, 2500),
  ],
  [
    'waiting 25 approved is $15',
    () => {
      const value = must(
        quote({
          service_type: 'ultimate_detailing',
          waiting: { minutes: 25, admin_approved_charge: true, reason: 'delay' },
        }),
      );
      assert.equal(value.line_items.find((line) => line.code === 'waiting')?.amount_cents, 1500);
    },
  ],
  [
    'waiting not approved has no line',
    () => {
      const value = must(
        quote({
          service_type: 'ultimate_detailing',
          waiting: { minutes: 25, admin_approved_charge: false, reason: 'tracked' },
        }),
      );
      assert.equal(
        value.line_items.some((line) => line.code === 'waiting'),
        false,
      );
    },
  ],
  [
    'scanning package is $10',
    () =>
      assert.equal(
        must(quote({ service_type: 'ultimate_detailing', scanning_packages: 1 })).total_cents,
        3500,
      ),
  ],
  [
    '32 material revision',
    () => {
      const v1 = must(quote({ service_type: 'ultimate_detailing' }));
      const snap: VersionSnapshot = {
        id: 'V1',
        quote_id: 'Q1',
        version_number: 1,
        status: 'accepted',
        pricing_settings_version_id: S1.id,
        input: quote({ service_type: 'ultimate_detailing' }),
        result: v1,
      };
      const revised = reviseQuote(
        snap,
        { location_ref: 'ud', appointment_at: null },
        quote({ service_type: 'ultimate_detailing', acts: { kind: 'known', acts: [ack(3)] } }),
        { location_ref: 'ud', appointment_at: null },
        S1,
        '3 signers on one acknowledgment',
      );
      assert.equal(revised.ok, true);
      if (!revised.ok) return;
      assert.equal(revised.value.revision_class, 'material');
      assert.equal(revised.value.revised_total_cents, 2900);
      assert.equal(revised.value.requires_reacceptance, true);
    },
  ],
  [
    '32b decrease-only waiver',
    () => {
      const input = quote({ service_type: 'ultimate_detailing' });
      const v1 = must(input);
      const snap: VersionSnapshot = {
        id: 'V1',
        quote_id: 'Q1',
        version_number: 1,
        status: 'accepted',
        pricing_settings_version_id: S1.id,
        input,
        result: v1,
      };
      const revised = reviseQuote(
        snap,
        { location_ref: 'ud', appointment_at: null },
        {
          ...input,
          admin: {
            adjustments: [
              {
                adjusts_line_key: 'ud_coord',
                amount_cents: -2000,
                kind: 'waiver',
                reason: 'already at the shop',
              },
            ],
          },
        },
        { location_ref: 'ud', appointment_at: null },
        S1,
        'customer already at shop for detailing',
      );
      assert.equal(revised.ok, true);
      if (!revised.ok) return;
      assert.equal(revised.value.revision_class, 'decrease_only');
      assert.equal(revised.value.revised_total_cents, 500);
      assert.equal(revised.value.requires_reacceptance, false);
    },
  ],
  [
    '32c location change is material',
    () => {
      const input = quote({ service_type: 'public_meetup', route: miles(330) });
      const v1 = must(input);
      const snap: VersionSnapshot = {
        id: 'V1',
        quote_id: 'Q1',
        version_number: 1,
        status: 'accepted',
        pricing_settings_version_id: S1.id,
        input,
        result: v1,
      };
      const revised = reviseQuote(
        snap,
        { location_ref: 'place-a', appointment_at: null },
        {
          ...quote({ service_type: 'public_meetup', route: miles(200) }),
          admin: {
            adjustments: [
              {
                adjusts_line_key: 'meetup_tier',
                amount_cents: -500,
                kind: 'waiver',
                reason: 'courtesy',
              },
            ],
          },
        },
        { location_ref: 'place-b', appointment_at: null },
        S1,
        'moved the meeting',
      );
      assert.equal(revised.ok, true);
      if (!revised.ok) return;
      assert.equal(revised.value.revision_class, 'material');
      assert.equal(revised.value.revised_total_cents, 2000);
    },
  ],
  [
    '33 group flag',
    () => {
      const value = must({
        service_type: 'mobile',
        route: miles(2000),
        documents_count: 5,
        signers_expected: 5,
        acts: {
          kind: 'known',
          acts: [
            {
              act_type: 'acknowledgment',
              certificates: Array.from({ length: 5 }, () => ({ individuals: 1 })),
            },
          ],
        },
      });
      assert.equal(value.total_cents, 8520);
      assert.ok(value.review_flags.includes('signers_over_threshold'));
      assert.equal(value.is_provisional, true);
    },
  ],
  [
    '34 unperformed acts are not billed from the quote',
    () => {
      const accepted = must(
        quote({
          service_type: 'ultimate_detailing',
          acts: {
            kind: 'known',
            acts: [
              {
                act_type: 'acknowledgment',
                certificates: [{ individuals: 1 }, { individuals: 1 }, { individuals: 1 }],
              },
            ],
          },
        }),
      );
      assert.equal(accepted.total_cents, 3500);
      const snap: VersionSnapshot = {
        id: 'V1',
        quote_id: 'Q1',
        version_number: 1,
        status: 'accepted',
        pricing_settings_version_id: S1.id,
        input: quote({ service_type: 'ultimate_detailing' }),
        result: accepted,
      };
      const two = billableStatutoryLines([ack(1), ack(1)], S1, snap);
      assert.equal(two.ok, true);
      if (two.ok)
        assert.equal(
          two.value.reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
          1000,
        );
      const none = billableStatutoryLines([], S1, snap);
      assert.equal(none.ok, true);
      if (none.ok)
        assert.equal(
          none.value.reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
          0,
        );
    },
  ],
  [
    'unavailable route does not invent miles',
    () => {
      const value = must(quote({ service_type: 'mobile', route: { status: 'unavailable' } }));
      assert.equal(value.total_cents, 500);
      assert.equal(value.is_provisional, true);
      assert.equal(
        value.line_items.some((line) => line.code === 'mileage'),
        false,
      );
    },
  ],
];

let failed = 0;
for (const [name, run] of checks) {
  try {
    run();
    console.log('PASS', name);
  } catch (error) {
    failed += 1;
    console.error('FAIL', name, error);
  }
}
if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log(`${checks.length} quote engine checks passed`);
