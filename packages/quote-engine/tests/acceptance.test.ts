import { computeQuote, reviseQuote, billableStatutoryLines } from '../src/index.ts';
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
  ud,
} from './helpers.ts';

export function runAcceptance(): void {
  const ack = priced(mobile(2000, oneAck()));
  eq('test 20 total', ack.total_cents, 6520);
  eq('test 20 ack', only(ack, 'ack_first').amount_cents, 500);
  eq('test 20 base', only(ack, 'mobile_base').amount_cents, 4500);
  eq('test 20 mileage', only(ack, 'mileage').amount_cents, 1520);
  eq('test 20 mileage quantity', only(ack, 'mileage').quantity, 2000);
  eq('test 20 mileage unit', only(ack, 'mileage').quantity_unit, 'mile_x100');
  eq('test 20 mileage rate', only(ack, 'mileage').unit_rate_cents, 76);
  check(
    'test 20 mileage is not quantity times rate',
    only(ack, 'mileage').quantity !== null &&
      only(ack, 'mileage').unit_rate_cents !== null &&
      (only(ack, 'mileage').quantity ?? 0) * (only(ack, 'mileage').unit_rate_cents ?? 0) !==
        only(ack, 'mileage').amount_cents,
  );
  eq('test 20 statutory subtotal', ack.subtotals.subtotal_statutory_cents, 500);
  eq('test 20 travel subtotal', ack.subtotals.subtotal_travel_coordination_cents, 6020);
  eq('test 20 provisional', ack.is_provisional, false);
  eq('test 20 pending', ack.pending_components, []);

  const close = priced(
    mobile(200, knownActs([]), { documents_count: null, signers_expected: null }),
  );
  eq('test 20b total', close.total_cents, 4652);
  eq('test 20b base', only(close, 'mobile_base').amount_cents, 4500);
  eq('test 20b mileage', only(close, 'mileage').amount_cents, 152);
  check('test 20b not a meetup fee', !close.line_items.some((line) => line.amount_cents === 2000));
  eq('test 20b provisional', close.is_provisional, false);

  const tiers: [string, number, number, number][] = [
    ['3.30', 330, 2000, 2500],
    ['3.31', 331, 3000, 3500],
    ['6.60', 660, 3000, 3500],
    ['6.61', 661, 4000, 4500],
    ['9.90', 990, 4000, 4500],
  ];
  for (const [label, miles, travel, total] of tiers) {
    const quote = priced(meetup(miles, oneAck()));
    eq(`test 21 ${label} travel`, only(quote, 'meetup_tier').amount_cents, travel);
    eq(`test 21 ${label} ack`, only(quote, 'ack_first').amount_cents, 500);
    eq(`test 21 ${label} total`, quote.total_cents, total);
    eq(`test 21 ${label} provisional`, quote.is_provisional, false);
  }

  const ten = priced(meetup(1000, oneAck()));
  eq('test 22 10.0 base', only(ten, 'meetup_over_base').amount_cents, 4500);
  eq('test 22 10.0 mileage', only(ten, 'mileage').amount_cents, 760);
  eq('test 22 10.0 ack', only(ten, 'ack_first').amount_cents, 500);
  eq('test 22 10.0 total', ten.total_cents, 5760);
  const fourteen = priced(meetup(1420, oneAck()));
  eq('test 22 14.2 base', only(fourteen, 'meetup_over_base').amount_cents, 4500);
  eq('test 22 14.2 mileage', only(fourteen, 'mileage').amount_cents, 1079);
  eq('test 22 14.2 total', fourteen.total_cents, 6079);
  check(
    'test 22 14.2 is not the above-9.9-only formula',
    fourteen.subtotals.subtotal_travel_coordination_cents !== 4827,
  );

  const printed = priced(ud(oneAck(), { printing: { jobs: [{ pages: 8, copies: 2 }] } }));
  eq('test 23 printing', only(printed, 'printing').amount_cents, 400);
  eq('test 23 printing quantity', only(printed, 'printing').quantity, 16);
  eq('test 23 printing unit', only(printed, 'printing').quantity_unit, 'page_copy');
  eq('test 23 printing rate', only(printed, 'printing').unit_rate_cents, 25);
  eq('test 23 total', printed.total_cents, 2900);
  const oneCopy = priced(ud(oneAck(), { printing: { jobs: [{ pages: 8, copies: 1 }] } }));
  eq('test 23 8x1 printing', only(oneCopy, 'printing').amount_cents, 200);
  eq('test 23 8x1 total', oneCopy.total_cents, 2700);

  const three = priced(ud(oneAck(3)));
  eq('test 24 first', only(three, 'ack_first').amount_cents, 500);
  eq('test 24 additional', only(three, 'ack_additional').amount_cents, 400);
  eq('test 24 additional quantity', only(three, 'ack_additional').quantity, 2);
  eq('test 24 ud', only(three, 'ud_coord').amount_cents, 2000);
  eq('test 24 statutory', three.subtotals.subtotal_statutory_cents, 900);
  eq('test 24 total', three.total_cents, 2900);
  const twoCerts = priced(
    ud(
      knownActs([
        { act_type: 'acknowledgment', certificates: [{ individuals: 1 }, { individuals: 1 }] },
      ]),
    ),
  );
  eq('test 24b ack lines', linesOf(twoCerts, 'ack_first').length, 2);
  eq('test 24b statutory', twoCerts.subtotals.subtotal_statutory_cents, 1000);
  eq('test 24b total', twoCerts.total_cents, 3000);

  const baseAck = ud(oneAck());
  const ackKey = only(priced(baseAck), 'ack_first').line_key;
  const overCap = computeQuote(
    {
      ...baseAck,
      admin: { rate_overrides: [{ line_key: ackKey, unit_rate_cents: 600, reason: 'above cap' }] },
    },
    s1(),
  );
  check('test 25a rejected', hasError(overCap, 'STATUTORY_CAP_EXCEEDED'));
  if (!overCap.ok) {
    const error = overCap.errors.find((item) => item.code === 'STATUTORY_CAP_EXCEEDED');
    eq(
      'test 25a attempted',
      error && 'attempted_cents' in error ? error.attempted_cents : null,
      600,
    );
    eq('test 25a cap', error && 'cap_cents' in error ? error.cap_cents : null, 500);
    eq('test 25a line', error && 'line_key' in error ? error.line_key : null, ackKey);
  }
  const discounted = priced({
    ...baseAck,
    admin: { rate_overrides: [{ line_key: ackKey, unit_rate_cents: 300, reason: 'discount' }] },
  });
  eq('test 25b ack', only(discounted, 'ack_first').amount_cents, 300);
  eq('test 25b rate', only(discounted, 'ack_first').unit_rate_cents, 300);

  const ronBase = ron(oneAck(1, { electronic: true }));
  const efeeKey = only(priced(ronBase), 'efee').line_key;
  const efeeOver = computeQuote(
    {
      ...ronBase,
      admin: {
        rate_overrides: [{ line_key: efeeKey, unit_rate_cents: 2500, reason: 'above e-fee cap' }],
      },
    },
    s1(),
  );
  check('test 25c 2500 rejected', hasError(efeeOver, 'ELECTRONIC_FEE_CAP_EXCEEDED'));
  const efeeOk = priced({
    ...ronBase,
    admin: { rate_overrides: [{ line_key: efeeKey, unit_rate_cents: 1500, reason: 'owner rate' }] },
  });
  eq('test 25c 1500 e-fee', only(efeeOk, 'efee').amount_cents, 1500);
  eq('test 25c 1500 total', efeeOk.total_cents, 2000);

  const highFee = settings({ ron_electronic_fee_per_act_cents: 2100 });
  const saved = computeQuote(ronBase, highFee);
  check('test 25d settings rejected', hasError(saved, 'INVALID_SETTINGS'));
  check('test 25d cap code', hasError(saved, 'ELECTRONIC_FEE_CAP_EXCEEDED'));

  const positive = computeQuote(
    {
      ...baseAck,
      admin: {
        adjustments: [
          { adjusts_line_key: ackKey, amount_cents: 100, kind: 'discount', reason: 'wrong sign' },
        ],
      },
    },
    s1(),
  );
  check('test 25e positive adjustment', hasError(positive, 'ADJUSTMENT_NOT_NEGATIVE'));

  const withClientTotal = Object.assign(mobile(2000, oneAck()), {
    total_cents: 100,
    customer_total_cents: 100,
  });
  const ignored = priced(withClientTotal);
  eq('test 25f recomputed total', ignored.total_cents, 6520);
  check('test 25f ignores the posted dollar', ignored.total_cents !== 100);

  const unknownPeople = priced(mobile(2000, oneAck(null)));
  eq('test 26 total', unknownPeople.total_cents, 6020);
  eq('test 26 provisional', unknownPeople.is_provisional, true);
  eq('test 26 ack pending', only(unknownPeople, 'ack_first').is_pending, true);
  eq('test 26 ack amount', only(unknownPeople, 'ack_first').amount_cents, null);
  eq(
    'test 26 pending code',
    unknownPeople.pending_components.map((item) => item.code),
    ['act_quantity_unknown'],
  );
  eq('test 26 base', only(unknownPeople, 'mobile_base').amount_cents, 4500);
  eq('test 26 mileage', only(unknownPeople, 'mileage').amount_cents, 1520);

  const multi = priced(
    ron(
      knownActs([
        {
          act_type: 'acknowledgment',
          document_ref: 'doc1',
          electronic: true,
          certificates: [{ individuals: 2 }],
        },
        {
          act_type: 'verification_on_oath',
          document_ref: 'doc2',
          electronic: true,
          individuals: 2,
        },
      ]),
      { signers_expected: 2 },
    ),
  );
  eq('test 27 ack first', only(multi, 'ack_first').amount_cents, 500);
  eq('test 27 ack additional', only(multi, 'ack_additional').amount_cents, 200);
  eq('test 27 verification', only(multi, 'verification_on_oath').amount_cents, 1000);
  eq('test 27 verification quantity', only(multi, 'verification_on_oath').quantity, 2);
  eq('test 27 e-fee', only(multi, 'efee').amount_cents, 6000);
  eq('test 27 e-fee quantity', only(multi, 'efee').quantity, 3);
  eq('test 27 e-fee unit', only(multi, 'efee').quantity_unit, 'act');
  eq('test 27 statutory', multi.subtotals.subtotal_statutory_cents, 1700);
  eq('test 27 electronic', multi.subtotals.subtotal_electronic_cents, 6000);
  eq('test 27 total', multi.total_cents, 7700);
  check('test 27 no platform line', !multi.line_items.some((line) => line.code === 'ron_platform'));
  eq('test 27 provisional', multi.is_provisional, false);

  const platform = priced(
    ron(oneAck(1, { electronic: true }), {
      ron: { platform_charge: { status: 'unknown' } },
      signers_expected: 1,
    }),
  );
  eq('test 27b known total', platform.total_cents, 2500);
  eq('test 27b ack', only(platform, 'ack_first').amount_cents, 500);
  eq('test 27b e-fee', only(platform, 'efee').amount_cents, 2000);
  eq('test 27b platform pending', only(platform, 'ron_platform').is_pending, true);
  eq('test 27b platform amount', only(platform, 'ron_platform').amount_cents, null);
  eq('test 27b provisional', platform.is_provisional, true);
  eq(
    'test 27b pending',
    platform.pending_components.map((item) => item.code),
    ['ron_platform_charge_unknown'],
  );

  const original = ud(oneAck());
  const version1 = acceptedSnap(original);
  const before = JSON.stringify({
    status: version1.status,
    total: version1.result.total_cents,
    lines: version1.result.line_items,
  });
  const expanded = must(
    reviseQuote(version1, place, ud(oneAck(3)), place, s1(), '3 signers on one acknowledgment'),
    'test 32',
  );
  eq('test 32 version', expanded.version_number, 2);
  eq('test 32 supersedes', expanded.supersedes_version_id, version1.id);
  eq('test 32 previous', expanded.previous_total_cents, 2500);
  eq('test 32 revised', expanded.revised_total_cents, 2900);
  eq('test 32 total', expanded.result.total_cents, 2900);
  eq('test 32 additional', only(expanded.result, 'ack_additional').amount_cents, 400);
  check(
    'test 32 diff adds additional',
    expanded.diff.some(
      (change) => change.change === 'added' && change.line_key.includes('additional'),
    ),
  );
  eq('test 32 class', expanded.revision_class, 'material');
  eq('test 32 is_material', expanded.is_material, true);
  eq('test 32 reacceptance', expanded.requires_reacceptance, true);
  eq('test 32 notify', expanded.customer_notification_required, true);
  eq('test 32 status', expanded.initial_status, 'sent');
  eq('test 32 basis', expanded.acceptance_basis, null);
  eq('test 32 relies', expanded.relies_on_acceptance_id, undefined);
  eq('test 32 supersede when', expanded.supersede_previous_on, 'this_version_accepted');
  eq(
    'test 32 v1 untouched',
    JSON.stringify({
      status: version1.status,
      total: version1.result.total_cents,
      lines: version1.result.line_items,
    }),
    before,
  );
  check(
    'test 32 does not confirm the appointment',
    expanded.initial_status === 'sent' && !('appointment_status' in expanded),
  );

  const udKey = only(version1.result, 'ud_coord').line_key;
  const waivedInput = {
    ...original,
    admin: {
      adjustments: [
        {
          adjusts_line_key: udKey,
          amount_cents: -2000,
          kind: 'waiver' as const,
          reason: 'customer already at shop for detailing',
        },
      ],
    },
  };
  const waived = must(
    reviseQuote(
      version1,
      place,
      waivedInput,
      place,
      s1(),
      'customer already at shop for detailing',
    ),
    'test 32b',
  );
  eq('test 32b total', waived.result.total_cents, 500);
  eq('test 32b ack', only(waived.result, 'ack_first').amount_cents, 500);
  eq('test 32b ud gross', only(waived.result, 'ud_coord').amount_cents, 2000);
  eq('test 32b waiver', only(waived.result, 'adjustment').amount_cents, -2000);
  eq('test 32b adjusts', only(waived.result, 'adjustment').adjusts_line_key, udKey);
  eq('test 32b previous', waived.previous_total_cents, 2500);
  eq('test 32b revised', waived.revised_total_cents, 500);
  eq('test 32b class', waived.revision_class, 'decrease_only');
  eq('test 32b is_material', waived.is_material, false);
  eq('test 32b reacceptance', waived.requires_reacceptance, false);
  eq('test 32b notify', waived.customer_notification_required, true);
  eq('test 32b status', waived.initial_status, 'accepted');
  eq('test 32b basis', waived.acceptance_basis, 'decrease_only_prior_acceptance');
  eq('test 32b relies', waived.relies_on_acceptance_id, version1.acceptance_id);
  eq('test 32b supersede when', waived.supersede_previous_on, 'this_version_issued');

  const meet = meetup(330, oneAck());
  const meetSnap = acceptedSnap(meet);
  const meetKey = only(meetSnap.result, 'meetup_tier').line_key;
  const moved = meetup(200, oneAck(), {
    admin: {
      adjustments: [
        { adjusts_line_key: meetKey, amount_cents: -500, kind: 'waiver', reason: 'travel waiver' },
      ],
    },
  });
  const movedQuote = must(
    reviseQuote(
      meetSnap,
      place,
      moved,
      { location_ref: 'place-b', appointment_at: place.appointment_at },
      s1(),
      'meeting moved',
    ),
    'test 32c',
  );
  eq('test 32c total', movedQuote.result.total_cents, 2000);
  eq('test 32c class', movedQuote.revision_class, 'material');
  eq('test 32c reacceptance', movedQuote.requires_reacceptance, true);
  eq('test 32c status', movedQuote.initial_status, 'sent');
  eq('test 32c basis', movedQuote.acceptance_basis, null);
  eq('test 32c supersede when', movedQuote.supersede_previous_on, 'this_version_accepted');

  const group = priced(
    mobile(
      2000,
      knownActs([
        {
          act_type: 'acknowledgment',
          certificates: Array.from({ length: 5 }, () => ({ individuals: 1 })),
        },
      ]),
      { signers_expected: 5, documents_count: 5 },
    ),
  );
  eq('test 33 statutory', group.subtotals.subtotal_statutory_cents, 2500);
  eq('test 33 travel', group.subtotals.subtotal_travel_coordination_cents, 6020);
  eq('test 33 total', group.total_cents, 8520);
  eq('test 33 flags', group.review_flags, ['signers_over_threshold']);
  eq('test 33 provisional', group.is_provisional, true);
  eq('test 33 pending', group.pending_components, []);

  const unsure = priced(
    meetup(
      300,
      { kind: 'not_sure' },
      {
        review_signals: { described_as_group_signing: true },
        signers_expected: null,
        documents_count: null,
      },
    ),
  );
  eq('test 33b total', unsure.total_cents, 2000);
  eq('test 33b meetup', only(unsure, 'meetup_tier').amount_cents, 2000);
  eq('test 33b act pending', only(unsure, 'act_unknown').is_pending, true);
  eq(
    'test 33b pending',
    unsure.pending_components.map((item) => item.code),
    ['act_type_unknown'],
  );
  eq('test 33b flags', unsure.review_flags, ['act_not_sure', 'group_signing']);
  eq('test 33b provisional', unsure.is_provisional, true);

  const threeCerts = ud(
    knownActs([
      {
        act_type: 'acknowledgment',
        certificates: [{ individuals: 1 }, { individuals: 1 }, { individuals: 1 }],
      },
    ]),
  );
  const completed = acceptedSnap(threeCerts);
  eq('test 34 quoted total', completed.result.total_cents, 3500);
  for (const line of completed.result.line_items) {
    if (line.category === 'A' && line.amount_cents !== null) line.amount_cents = 99999;
  }
  const performed = must(
    billableStatutoryLines(
      [
        { act_type: 'acknowledgment', certificates: [{ individuals: 1 }] },
        { act_type: 'acknowledgment', certificates: [{ individuals: 1 }] },
      ],
      s1(),
      completed,
    ),
    'test 34a',
  );
  const billedA = performed.filter((line) => line.category === 'A');
  eq('test 34a statutory lines', billedA.length, 2);
  eq(
    'test 34a statutory',
    billedA.reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
    1000,
  );
  check(
    'test 34a ignores the quote statutory amounts',
    billedA.every((line) => line.amount_cents === 500),
  );
  const reviewUd = performed.find((line) => line.code === 'ud_coord');
  eq('test 34a ud returned', reviewUd?.amount_cents, 2000);
  check('test 34a ud not auto-billed', (reviewUd?.reason ?? '').includes('not auto-billed'));

  const none = acceptedSnap(threeCerts);
  const unperformed = must(billableStatutoryLines([], s1(), none), 'test 34b');
  eq(
    'test 34b statutory',
    unperformed
      .filter((line) => line.category === 'A')
      .reduce((sum, line) => sum + (line.amount_cents ?? 0), 0),
    0,
  );
  eq('test 34b no statutory lines', unperformed.filter((line) => line.category === 'A').length, 0);
  eq(
    'test 34b ud returned',
    unperformed.find((line) => line.code === 'ud_coord')?.amount_cents,
    2000,
  );
}

function linesOf(quote: { line_items: { code: string }[] }, code: string): { code: string }[] {
  return quote.line_items.filter((line) => line.code === code);
}
