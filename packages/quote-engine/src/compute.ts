/**
 * Quote engine implementation of docs/quote-engine/RULES_SPEC.md.
 * Rates are the settings row the API passes in (seed defaults: mobile $45 + $0.76/mi,
 * meetup tiers through 9.90 mi, then $45 + $0.76 on all miles — $40.00 at 9.90 and
 * $52.53 at 9.91). Scanning $10/package, waiting $1/min after 10 minutes, and the
 * $20 e-fee (one per protest, not per page) are used only when those settings say so.
 * packages/quote-engine on main was types only; this is that contract, implemented.
 */

import type {
  ActEntry,
  ActsInput,
  AdminEdits,
  Cents,
  EngineError,
  LineDiff,
  MilesX100,
  PendingComponent,
  PricingSettingsVersion,
  Qty,
  QuoteInput,
  QuoteLineItem,
  QuoteResult,
  Result,
  ReviewFlag,
  RevisionClass,
  RevisionContext,
  RevisionPayload,
  RouteInput,
  StatutoryActCode,
  StatutoryFeeSchedule,
  Subtotals,
  VersionSnapshot,
} from './index.ts';

const GROUP_FLAGS: readonly ReviewFlag[] = [
  'signers_over_threshold',
  'group_signing',
  'many_attendees',
  'document_requirements_unclear',
  'payer_unidentified',
  'signer_readiness_uncertain',
  'witness_arrangements_incomplete',
  'acts_not_reliably_calculable',
  'act_not_sure',
];

export function mileageCents(t: MilesX100, rate_cents_per_mile: Cents): Cents {
  return Math.floor((t * rate_cents_per_mile + 50) / 100);
}

/** Sum both legs, then round half-up once to 0.01 mile. RULES_SPEC D-2. */
export function roundTripMilesX100FromMeters(outbound_m: number, return_m: number): MilesX100 {
  const meters = outbound_m + return_m;
  return Math.floor((2 * meters * 100000 + 1609344) / 3218688);
}

function fail(errors: EngineError[]): Result<never> {
  return { ok: false, errors };
}

function cap(s: PricingSettingsVersion, code: StatutoryActCode): Cents {
  return s.statutory_schedule.max_fee_cents[code];
}

class Lines {
  readonly lines: QuoteLineItem[] = [];
  readonly pending: PendingComponent[] = [];
  private n = 0;

  add(partial: Omit<QuoteLineItem, 'sort_order'> & { sort_order?: number }): QuoteLineItem {
    const line: QuoteLineItem = { ...partial, sort_order: partial.sort_order ?? this.n };
    this.n += 1;
    this.lines.push(line);
    return line;
  }

  pend(
    component: PendingComponent,
    line: Omit<QuoteLineItem, 'sort_order' | 'is_pending' | 'amount_cents'>,
  ): void {
    const created = this.add({ ...line, is_pending: true, amount_cents: null });
    this.pending.push({ ...component, line_key: component.line_key ?? created.line_key });
  }
}

function routeMiles(
  route: RouteInput | undefined,
): { miles: MilesX100 } | { pending: true } | { missing: true } {
  if (!route) return { missing: true };
  if (route.status === 'unavailable') return { pending: true };
  if (route.status === 'admin_corrected') return { miles: route.round_trip_miles_x100 };
  return { miles: roundTripMilesX100FromMeters(route.outbound_meters, route.return_meters) };
}

function travelPending(bag: Lines, key: string): void {
  bag.pend(
    {
      code: 'travel_route_unavailable',
      category: 'C',
      line_key: key,
      message: 'Travel is pending manual quotation. Mileage was not invented.',
    },
    {
      line_key: key,
      category: 'C',
      code: 'travel',
      description: 'Travel (pending route)',
      quantity: null,
      quantity_unit: 'mile_x100',
      unit_rate_cents: null,
    },
  );
}

export function mobileTravelLines(
  route: RouteInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] } {
  const bag = new Lines();
  const resolved = routeMiles(route);
  if ('pending' in resolved || 'missing' in resolved) {
    travelPending(bag, 'travel');
    return { lines: bag.lines, pending: bag.pending };
  }
  const base = s.mobile_base_travel_cents;
  const rate = s.mileage_rate_cents_per_mile;
  if (base == null || rate == null) {
    travelPending(bag, 'travel');
    return { lines: bag.lines, pending: bag.pending };
  }
  const miles = resolved.miles;
  bag.add({
    line_key: 'mobile_base',
    category: 'C',
    code: 'mobile_base',
    description: 'Mobile travel base',
    quantity: 1,
    quantity_unit: 'each',
    unit_rate_cents: base,
    amount_cents: base,
    is_pending: false,
  });
  bag.add({
    line_key: 'mileage',
    category: 'C',
    code: 'mileage',
    description: 'Mileage for the full round trip',
    quantity: miles,
    quantity_unit: 'mile_x100',
    unit_rate_cents: rate,
    amount_cents: mileageCents(miles, rate),
    is_pending: false,
  });
  return { lines: bag.lines, pending: bag.pending };
}

export function meetupTravelLines(
  route: RouteInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] } {
  const bag = new Lines();
  const resolved = routeMiles(route);
  if ('pending' in resolved || 'missing' in resolved) {
    travelPending(bag, 'travel');
    return { lines: bag.lines, pending: bag.pending };
  }
  const miles = resolved.miles;
  const tiers = [...s.meetup_tiers].sort((a, b) => a.tier_order - b.tier_order);
  const tier = tiers.find((row) => miles <= row.max_round_trip_miles_x100);
  if (tier) {
    bag.add({
      line_key: 'meetup_tier',
      category: 'C',
      code: 'meetup_tier',
      description: 'Public meetup travel',
      quantity: 1,
      quantity_unit: 'each',
      unit_rate_cents: tier.fee_cents,
      amount_cents: tier.fee_cents,
      is_pending: false,
    });
    return { lines: bag.lines, pending: bag.pending };
  }
  const base = s.meetup_over_tiers_base_cents;
  const rate = s.meetup_over_tiers_rate_cents_per_mile;
  if (base == null || rate == null) {
    travelPending(bag, 'travel');
    return { lines: bag.lines, pending: bag.pending };
  }
  bag.add({
    line_key: 'meetup_base',
    category: 'C',
    code: 'meetup_base',
    description: 'Public meetup travel base over 9.9 miles',
    quantity: 1,
    quantity_unit: 'each',
    unit_rate_cents: base,
    amount_cents: base,
    is_pending: false,
  });
  bag.add({
    line_key: 'mileage',
    category: 'C',
    code: 'mileage',
    description: 'Mileage for the full round trip',
    quantity: miles,
    quantity_unit: 'mile_x100',
    unit_rate_cents: rate,
    amount_cents: mileageCents(miles, rate),
    is_pending: false,
  });
  return { lines: bag.lines, pending: bag.pending };
}

export function udCoordinationLine(s: PricingSettingsVersion): QuoteLineItem {
  const fee = s.ud_coordination_fee_cents;
  return {
    line_key: 'ud_coord',
    sort_order: 0,
    category: 'C',
    code: 'ud_coord',
    description: 'Ultimate Detailing coordination',
    quantity: fee == null ? null : 1,
    quantity_unit: 'each',
    unit_rate_cents: fee,
    amount_cents: fee,
    is_pending: fee == null,
  };
}

export function waitingTimeLine(
  w: NonNullable<QuoteInput['waiting']>,
  s: PricingSettingsVersion,
): QuoteLineItem | null {
  if (!w.admin_approved_charge) return null;
  const included = s.waiting_included_minutes;
  const rate = s.waiting_per_minute_cents;
  if (included == null || rate == null) return null;
  const billable = Math.max(0, Math.floor(w.minutes) - included);
  if (billable === 0) return null;
  return {
    line_key: 'waiting',
    sort_order: 0,
    category: 'C',
    code: 'waiting',
    description: 'Waiting time beyond the included minutes',
    quantity: billable,
    quantity_unit: 'minute',
    unit_rate_cents: rate,
    amount_cents: billable * rate,
    is_pending: false,
    reason: w.reason,
  };
}

function qtyKnown(value: Qty): value is number {
  return value != null;
}

function statutoryPriced(
  bag: Lines,
  key: string,
  code: string,
  description: string,
  act: StatutoryActCode,
  quantity: Qty,
  s: PricingSettingsVersion,
  noCharge: string | undefined,
): void {
  const max = cap(s, act);
  if (!qtyKnown(quantity)) {
    bag.pend(
      {
        code: 'act_quantity_unknown',
        category: 'A',
        line_key: key,
        message: 'Quantity is unknown, so this statutory fee is pending.',
      },
      {
        line_key: key,
        category: 'A',
        code,
        description,
        quantity: null,
        quantity_unit: 'each',
        unit_rate_cents: max,
        statutory_act_code: act,
        statutory_cap_cents: max,
      },
    );
    return;
  }
  if (quantity === 0) return;
  if (noCharge) {
    bag.add({
      line_key: key,
      category: 'A',
      code,
      description,
      quantity,
      quantity_unit: 'each',
      unit_rate_cents: 0,
      amount_cents: 0,
      is_pending: false,
      statutory_act_code: act,
      statutory_cap_cents: max,
      reason: noCharge,
    });
    return;
  }
  bag.add({
    line_key: key,
    category: 'A',
    code,
    description,
    quantity,
    quantity_unit: act === 'protest_negotiable_instrument' ? 'page' : 'each',
    unit_rate_cents: max,
    amount_cents: quantity * max,
    is_pending: false,
    statutory_act_code: act,
    statutory_cap_cents: max,
  });
}

export function statutoryLines(
  acts: ActsInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] } {
  const bag = new Lines();
  if (acts.kind === 'not_sure') {
    bag.pend(
      {
        code: 'act_type_unknown',
        category: 'A',
        line_key: 'acts_pending',
        message: 'Notarial act type is not sure.',
      },
      {
        line_key: 'acts_pending',
        category: 'A',
        code: 'acts_pending',
        description: 'Notarial act (type not sure)',
        quantity: null,
        quantity_unit: 'each',
        unit_rate_cents: null,
        statutory_act_code: 'acknowledgment_first_individual',
        statutory_cap_cents: cap(s, 'acknowledgment_first_individual'),
      },
    );
    return { lines: bag.lines, pending: bag.pending };
  }
  let ackFirst = 0;
  let ackAdditional = 0;
  let ackUnknown = false;
  let ackNoCharge: string | undefined;
  for (const act of acts.acts) {
    if (act.act_type === 'acknowledgment') {
      if (act.no_charge_reason) ackNoCharge = act.no_charge_reason;
      if (act.certificates == null) {
        ackUnknown = true;
        continue;
      }
      for (const certificate of act.certificates) {
        if (!qtyKnown(certificate.individuals)) ackUnknown = true;
        else if (certificate.individuals >= 1) {
          ackFirst += 1;
          ackAdditional += certificate.individuals - 1;
        }
      }
      continue;
    }
    if (act.act_type === 'oath_affirmation' || act.act_type === 'verification_on_oath') {
      statutoryPriced(
        bag,
        act.act_type,
        act.act_type,
        act.act_type === 'oath_affirmation'
          ? 'Oath or affirmation'
          : 'Verification on oath or affirmation',
        act.act_type,
        act.individuals,
        s,
        act.no_charge_reason,
      );
      continue;
    }
    if (act.act_type === 'witness_signature') {
      statutoryPriced(
        bag,
        'witness_signature',
        'witness_signature',
        'Witnessing or attesting a signature',
        'witness_signature',
        act.signatures,
        s,
        act.no_charge_reason,
      );
      continue;
    }
    if (act.act_type === 'certified_copy') {
      statutoryPriced(
        bag,
        'certified_copy',
        'certified_copy',
        'Certifying or attesting a copy',
        'certified_copy',
        act.copies,
        s,
        act.no_charge_reason,
      );
      continue;
    }
    if (act.act_type === 'protest_negotiable_instrument') {
      statutoryPriced(
        bag,
        'protest',
        'protest',
        'Protest of a negotiable instrument',
        'protest_negotiable_instrument',
        act.pages,
        s,
        act.no_charge_reason,
      );
    }
  }
  if (ackUnknown) {
    statutoryPriced(
      bag,
      'ack_first',
      'ack_first',
      'Acknowledgment',
      'acknowledgment_first_individual',
      null,
      s,
      undefined,
    );
  } else if (ackFirst > 0) {
    statutoryPriced(
      bag,
      'ack_first',
      'ack_first',
      'Acknowledgment — first individual',
      'acknowledgment_first_individual',
      ackFirst,
      s,
      ackNoCharge,
    );
    if (ackAdditional > 0 && !ackNoCharge) {
      statutoryPriced(
        bag,
        'ack_additional',
        'ack_additional',
        'Acknowledgment — additional individual',
        'acknowledgment_additional_individual',
        ackAdditional,
        s,
        undefined,
      );
    }
  }
  return { lines: bag.lines, pending: bag.pending };
}

export function qualifyingElectronicActCount(act: ActEntry): number | null {
  if (act.electronic !== true) return 0;
  if (act.act_type === 'protest_negotiable_instrument') return 1;
  if (act.act_type === 'acknowledgment') {
    if (act.certificates == null) return null;
    return act.certificates.length;
  }
  if (act.act_type === 'oath_affirmation' || act.act_type === 'verification_on_oath') {
    return act.individuals;
  }
  if (act.act_type === 'witness_signature') return act.signatures;
  if (act.act_type === 'certified_copy') return act.copies;
  return null;
}

export function electronicFeeLines(
  acts: ActsInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] } {
  const bag = new Lines();
  if (acts.kind === 'not_sure') return { lines: [], pending: [] };
  const fee = s.ron_electronic_fee_per_act_cents;
  const max = cap(s, 'electronic_notarial_additional');
  let count = 0;
  let unknown = false;
  for (const act of acts.acts) {
    const n = qualifyingElectronicActCount(act);
    if (n == null) unknown = true;
    else count += n;
  }
  if (!unknown && count === 0) return { lines: [], pending: [] };
  if (unknown || fee == null) {
    bag.pend(
      {
        code: unknown ? 'ron_act_details_unknown' : 'ron_platform_charge_unknown',
        category: 'B',
        line_key: 'efee',
        message: 'Electronic notarial fee is pending.',
      },
      {
        line_key: 'efee',
        category: 'B',
        code: 'efee',
        description: 'Additional electronic notarial fee',
        quantity: unknown ? null : count,
        quantity_unit: 'each',
        unit_rate_cents: fee,
        statutory_act_code: 'electronic_notarial_additional',
        statutory_cap_cents: max,
      },
    );
    return { lines: bag.lines, pending: bag.pending };
  }
  bag.add({
    line_key: 'efee',
    category: 'B',
    code: 'efee',
    description: 'Additional electronic notarial fee',
    quantity: count,
    quantity_unit: 'each',
    unit_rate_cents: fee,
    amount_cents: count * fee,
    is_pending: false,
    statutory_act_code: 'electronic_notarial_additional',
    statutory_cap_cents: max,
  });
  return { lines: bag.lines, pending: bag.pending };
}

export function printingLine(
  p: NonNullable<QuoteInput['printing']>,
  s: PricingSettingsVersion,
): { line: QuoteLineItem | null; pending: PendingComponent[] } {
  const rate = s.printing_per_page_per_copy_cents;
  let pages = 0;
  for (const job of p.jobs) {
    if (!qtyKnown(job.pages) || !qtyKnown(job.copies)) {
      return {
        line: {
          line_key: 'printing',
          sort_order: 0,
          category: 'D',
          code: 'printing',
          description: 'Printing (quantity unknown)',
          quantity: null,
          quantity_unit: 'page',
          unit_rate_cents: rate,
          amount_cents: null,
          is_pending: true,
        },
        pending: [
          {
            code: 'printing_quantity_unknown',
            category: 'D',
            line_key: 'printing',
            message: 'Printing quantity is unknown.',
          },
        ],
      };
    }
    pages += job.pages * job.copies;
  }
  if (pages === 0 || rate == null) return { line: null, pending: [] };
  return {
    line: {
      line_key: 'printing',
      sort_order: 0,
      category: 'D',
      code: 'printing',
      description: 'Printing',
      quantity: pages,
      quantity_unit: 'page',
      unit_rate_cents: rate,
      amount_cents: pages * rate,
      is_pending: false,
    },
    pending: [],
  };
}

export function scanningLine(packages: number, s: PricingSettingsVersion): QuoteLineItem | null {
  if (packages <= 0) return null;
  const rate = s.scanning_package_cents;
  if (rate == null) {
    return {
      line_key: 'scanning',
      sort_order: 0,
      category: 'D',
      code: 'scanning',
      description: 'Scanning',
      quantity: packages,
      quantity_unit: 'each',
      unit_rate_cents: null,
      amount_cents: null,
      is_pending: true,
    };
  }
  return {
    line_key: 'scanning',
    sort_order: 0,
    category: 'D',
    code: 'scanning',
    description: 'Scanning',
    quantity: packages,
    quantity_unit: 'each',
    unit_rate_cents: rate,
    amount_cents: packages * rate,
    is_pending: false,
  };
}

export function shippingLine(sh: NonNullable<QuoteInput['shipping']>): {
  line: QuoteLineItem;
  pending: PendingComponent[];
} {
  if (sh.actual_rate_cents != null) {
    return {
      line: {
        line_key: 'shipping',
        sort_order: 0,
        category: 'D',
        code: 'shipping',
        description: 'Shipping',
        quantity: 1,
        quantity_unit: 'each',
        unit_rate_cents: sh.actual_rate_cents,
        amount_cents: sh.actual_rate_cents,
        is_pending: false,
      },
      pending: [],
    };
  }
  return {
    line: {
      line_key: 'shipping',
      sort_order: 0,
      category: 'D',
      code: 'shipping',
      description: 'Shipping (carrier rate pending)',
      quantity: 1,
      quantity_unit: 'each',
      unit_rate_cents: null,
      amount_cents: null,
      is_pending: true,
    },
    pending: [
      {
        code: 'shipping_rate_pending',
        category: 'D',
        line_key: 'shipping',
        message: 'Shipping stays pending until an actual carrier rate is entered.',
      },
    ],
  };
}

export function ronPlatformLine(r: NonNullable<QuoteInput['ron']>): {
  line: QuoteLineItem | null;
  pending: PendingComponent[];
} {
  if (r.platform_charge.status === 'none') return { line: null, pending: [] };
  if (r.platform_charge.status === 'known') {
    return {
      line: {
        line_key: 'ron_platform',
        sort_order: 0,
        category: 'D',
        code: 'ron_platform',
        description: 'Remote online notarization platform charge',
        quantity: 1,
        quantity_unit: 'each',
        unit_rate_cents: r.platform_charge.amount_cents,
        amount_cents: r.platform_charge.amount_cents,
        is_pending: false,
      },
      pending: [],
    };
  }
  return {
    line: {
      line_key: 'ron_platform',
      sort_order: 0,
      category: 'D',
      code: 'ron_platform',
      description: 'Remote online notarization platform charge (pending)',
      quantity: null,
      quantity_unit: 'each',
      unit_rate_cents: null,
      amount_cents: null,
      is_pending: true,
    },
    pending: [
      {
        code: 'ron_platform_charge_unknown',
        category: 'D',
        line_key: 'ron_platform',
        message: 'Platform charge is pending review.',
      },
    ],
  };
}

export function summarize(lines: QuoteLineItem[]): { subtotals: Subtotals; total_cents: Cents } {
  const subtotals: Subtotals = {
    subtotal_statutory_cents: 0,
    subtotal_electronic_cents: 0,
    subtotal_travel_coordination_cents: 0,
    subtotal_optional_services_cents: 0,
    subtotal_discounts_cents: 0,
  };
  for (const line of lines) {
    if (line.is_pending || line.amount_cents == null) continue;
    if (line.category === 'A') subtotals.subtotal_statutory_cents += line.amount_cents;
    else if (line.category === 'B') subtotals.subtotal_electronic_cents += line.amount_cents;
    else if (line.category === 'C')
      subtotals.subtotal_travel_coordination_cents += line.amount_cents;
    else if (line.category === 'D') subtotals.subtotal_optional_services_cents += line.amount_cents;
    else subtotals.subtotal_discounts_cents += line.amount_cents;
  }
  const total_cents =
    subtotals.subtotal_statutory_cents +
    subtotals.subtotal_electronic_cents +
    subtotals.subtotal_travel_coordination_cents +
    subtotals.subtotal_optional_services_cents +
    subtotals.subtotal_discounts_cents;
  return { subtotals, total_cents };
}

export function detectReviewFlags(input: QuoteInput, s: PricingSettingsVersion): ReviewFlag[] {
  const flags: ReviewFlag[] = [];
  const threshold = s.review_signer_threshold ?? 3;
  if (input.signers_expected != null && input.signers_expected > threshold)
    flags.push('signers_over_threshold');
  if (input.review_signals?.described_as_group_signing) flags.push('group_signing');
  if (input.attendees_expected != null && input.attendees_expected > threshold)
    flags.push('many_attendees');
  if (input.review_signals?.document_requirements_unclear)
    flags.push('document_requirements_unclear');
  if (input.review_signals?.payer_unidentified) flags.push('payer_unidentified');
  if (input.review_signals?.signer_readiness_uncertain) flags.push('signer_readiness_uncertain');
  if (input.review_signals?.witness_arrangements_incomplete)
    flags.push('witness_arrangements_incomplete');
  if (input.acts.kind === 'not_sure') flags.push('act_not_sure');
  const unknownQty =
    input.acts.kind === 'known' &&
    input.acts.acts.some((act) => {
      if (act.act_type === 'acknowledgment') {
        return act.certificates == null || act.certificates.some((c) => c.individuals == null);
      }
      if (act.act_type === 'oath_affirmation' || act.act_type === 'verification_on_oath')
        return act.individuals == null;
      if (act.act_type === 'witness_signature') return act.signatures == null;
      if (act.act_type === 'certified_copy') return act.copies == null;
      if (act.act_type === 'protest_negotiable_instrument') return act.pages == null;
      return false;
    });
  if (unknownQty) flags.push('acts_not_reliably_calculable');
  return flags;
}

export function enforceStatutoryCaps(
  lines: QuoteLineItem[],
  schedule: StatutoryFeeSchedule,
): EngineError[] {
  const errors: EngineError[] = [];
  for (const line of lines) {
    if (line.is_pending || line.amount_cents == null || line.quantity == null) continue;
    if (line.category !== 'A' && line.category !== 'B') continue;
    const code = line.statutory_act_code;
    if (!code) continue;
    const max = schedule.max_fee_cents[code];
    const rate = line.unit_rate_cents ?? 0;
    if (rate > max || line.amount_cents > line.quantity * max) {
      if (code === 'electronic_notarial_additional') {
        errors.push({ code: 'ELECTRONIC_FEE_CAP_EXCEEDED', attempted_cents: rate, cap_cents: max });
      } else {
        errors.push({
          code: 'STATUTORY_CAP_EXCEEDED',
          line_key: line.line_key,
          attempted_cents: rate,
          cap_cents: max,
        });
      }
    }
    const net =
      line.amount_cents +
      lines
        .filter((e) => e.category === 'E' && e.adjusts_line_key === line.line_key)
        .reduce((sum, e) => sum + (e.amount_cents ?? 0), 0);
    if (net < 0) {
      errors.push({ code: 'ADJUSTMENT_EXCEEDS_LINE', detail: line.line_key });
    }
  }
  return errors;
}

function retotal(line: QuoteLineItem): QuoteLineItem {
  if (line.is_pending || line.quantity == null || line.unit_rate_cents == null) return line;
  const amount =
    line.quantity_unit === 'mile_x100'
      ? mileageCents(line.quantity, line.unit_rate_cents)
      : line.quantity * line.unit_rate_cents;
  return { ...line, amount_cents: amount };
}

export function applyAdminEdits(
  lines: QuoteLineItem[],
  edits: AdminEdits,
  s: PricingSettingsVersion,
): Result<QuoteLineItem[]> {
  const errors: EngineError[] = [];
  let next = lines.map((line) => ({ ...line }));
  for (const override of edits.rate_overrides ?? []) {
    if (!override.reason.trim())
      errors.push({ code: 'REASON_REQUIRED', detail: override.line_key });
    const line = next.find((row) => row.line_key === override.line_key);
    if (!line) {
      errors.push({ code: 'UNKNOWN_LINE_KEY', detail: override.line_key });
      continue;
    }
    if (line.statutory_act_code) {
      const max = cap(s, line.statutory_act_code);
      if (override.unit_rate_cents > max) {
        if (line.statutory_act_code === 'electronic_notarial_additional') {
          errors.push({
            code: 'ELECTRONIC_FEE_CAP_EXCEEDED',
            attempted_cents: override.unit_rate_cents,
            cap_cents: max,
          });
        } else {
          errors.push({
            code: 'STATUTORY_CAP_EXCEEDED',
            line_key: line.line_key,
            attempted_cents: override.unit_rate_cents,
            cap_cents: max,
          });
        }
        continue;
      }
    }
    line.unit_rate_cents = override.unit_rate_cents;
    line.reason = override.reason;
    Object.assign(line, retotal(line));
  }
  for (const adjustment of edits.adjustments ?? []) {
    if (!adjustment.reason.trim())
      errors.push({ code: 'REASON_REQUIRED', detail: adjustment.adjusts_line_key });
    if (adjustment.amount_cents >= 0) {
      errors.push({ code: 'ADJUSTMENT_NOT_NEGATIVE', detail: adjustment.adjusts_line_key });
      continue;
    }
    const target = next.find((row) => row.line_key === adjustment.adjusts_line_key);
    if (!target || target.amount_cents == null) {
      errors.push({ code: 'UNKNOWN_LINE_KEY', detail: adjustment.adjusts_line_key });
      continue;
    }
    if (Math.abs(adjustment.amount_cents) > target.amount_cents) {
      errors.push({ code: 'ADJUSTMENT_EXCEEDS_LINE', detail: adjustment.adjusts_line_key });
      continue;
    }
    next.push({
      line_key: `e_${adjustment.adjusts_line_key}_${adjustment.kind}`,
      sort_order: next.length,
      category: 'E',
      code: adjustment.kind,
      description: adjustment.kind === 'waiver' ? 'Waiver' : 'Reduction',
      quantity: 1,
      quantity_unit: 'each',
      unit_rate_cents: null,
      amount_cents: adjustment.amount_cents,
      is_pending: false,
      adjusts_line_key: adjustment.adjusts_line_key,
      reason: adjustment.reason,
    });
  }
  for (const added of edits.added_services ?? []) {
    if (!added.reason.trim()) errors.push({ code: 'REASON_REQUIRED', detail: added.code });
    next.push({
      line_key: `added_${added.code}`,
      sort_order: next.length,
      category: added.category,
      code: added.code,
      description: added.description,
      quantity: added.quantity,
      quantity_unit: 'each',
      unit_rate_cents: added.unit_rate_cents,
      amount_cents: added.quantity * added.unit_rate_cents,
      is_pending: false,
      reason: added.reason,
    });
  }
  for (const removed of edits.removed_line_keys ?? []) {
    if (!removed.reason.trim()) errors.push({ code: 'REASON_REQUIRED', detail: removed.line_key });
    if (!next.some((row) => row.line_key === removed.line_key)) {
      errors.push({ code: 'UNKNOWN_LINE_KEY', detail: removed.line_key });
      continue;
    }
    next = next.filter((row) => row.line_key !== removed.line_key);
  }
  if (errors.length) return fail(errors);
  return { ok: true, value: next };
}

export function validatePricingSettings(s: PricingSettingsVersion): Result<PricingSettingsVersion> {
  const errors: EngineError[] = [];
  const numeric = [
    s.mobile_base_travel_cents,
    s.mileage_rate_cents_per_mile,
    s.meetup_over_tiers_base_cents,
    s.meetup_over_tiers_rate_cents_per_mile,
    s.ud_coordination_fee_cents,
    s.printing_per_page_per_copy_cents,
    s.scanning_package_cents,
    s.waiting_included_minutes,
    s.waiting_per_minute_cents,
    s.ron_electronic_fee_per_act_cents,
    s.review_signer_threshold,
  ];
  if (numeric.some((value) => value != null && value < 0)) {
    errors.push({ code: 'INVALID_SETTINGS', detail: 'negative rate' });
  }
  const efee = s.ron_electronic_fee_per_act_cents;
  const max = s.statutory_schedule.max_fee_cents.electronic_notarial_additional;
  if (efee != null && efee > max) {
    errors.push({ code: 'ELECTRONIC_FEE_CAP_EXCEEDED', attempted_cents: efee, cap_cents: max });
  }
  const tiers = [...s.meetup_tiers].sort((a, b) => a.tier_order - b.tier_order);
  for (let i = 1; i < tiers.length; i += 1) {
    const prev = tiers[i - 1];
    const curr = tiers[i];
    if (!prev || !curr || curr.max_round_trip_miles_x100 <= prev.max_round_trip_miles_x100) {
      errors.push({ code: 'INVALID_SETTINGS', detail: 'meetup tiers must ascend' });
      break;
    }
  }
  if (errors.length) return fail(errors);
  return { ok: true, value: s };
}

function renumber(lines: QuoteLineItem[]): QuoteLineItem[] {
  return lines.map((line, sort_order) => ({ ...line, sort_order }));
}

export function computeQuote(
  input: QuoteInput,
  settings: PricingSettingsVersion,
): Result<QuoteResult> {
  const valid = validatePricingSettings(settings);
  if (!valid.ok) return valid;
  const bag = new Lines();
  if (input.service_type === 'mobile') {
    if (!input.route) return fail([{ code: 'ROUTE_REQUIRED', detail: 'mobile' }]);
    const travel = mobileTravelLines(input.route, settings);
    for (const line of travel.lines) bag.lines.push({ ...line, sort_order: bag.lines.length });
    bag.pending.push(...travel.pending);
  } else if (input.service_type === 'public_meetup') {
    if (!input.route) return fail([{ code: 'ROUTE_REQUIRED', detail: 'public_meetup' }]);
    const travel = meetupTravelLines(input.route, settings);
    for (const line of travel.lines) bag.lines.push({ ...line, sort_order: bag.lines.length });
    bag.pending.push(...travel.pending);
  } else if (input.service_type === 'ultimate_detailing') {
    const ud = udCoordinationLine(settings);
    bag.lines.push({ ...ud, sort_order: bag.lines.length });
    if (ud.is_pending) {
      bag.pending.push({
        code: 'travel_route_unavailable',
        category: 'C',
        line_key: 'ud_coord',
        message: 'Coordination fee is not configured.',
      });
    }
  }
  const statutory = statutoryLines(input.acts, settings);
  for (const line of statutory.lines) bag.lines.push({ ...line, sort_order: bag.lines.length });
  bag.pending.push(...statutory.pending);
  const electronic = electronicFeeLines(input.acts, settings);
  for (const line of electronic.lines) bag.lines.push({ ...line, sort_order: bag.lines.length });
  bag.pending.push(...electronic.pending);
  if (input.printing) {
    const printed = printingLine(input.printing, settings);
    if (printed.line) bag.lines.push({ ...printed.line, sort_order: bag.lines.length });
    bag.pending.push(...printed.pending);
  }
  if (input.scanning_packages) {
    const scan = scanningLine(input.scanning_packages, settings);
    if (scan) {
      bag.lines.push({ ...scan, sort_order: bag.lines.length });
      if (scan.is_pending) {
        bag.pending.push({
          code: 'printing_quantity_unknown',
          category: 'D',
          line_key: 'scanning',
          message: 'Scanning rate is not configured.',
        });
      }
    }
  }
  if (input.shipping?.requested) {
    const shipped = shippingLine(input.shipping);
    bag.lines.push({ ...shipped.line, sort_order: bag.lines.length });
    bag.pending.push(...shipped.pending);
  }
  if (input.ron) {
    const platform = ronPlatformLine(input.ron);
    if (platform.line) bag.lines.push({ ...platform.line, sort_order: bag.lines.length });
    bag.pending.push(...platform.pending);
  }
  if (input.waiting) {
    const waiting = waitingTimeLine(input.waiting, settings);
    if (waiting) bag.lines.push({ ...waiting, sort_order: bag.lines.length });
  }
  let lines = renumber(bag.lines);
  if (input.admin) {
    const edited = applyAdminEdits(lines, input.admin, settings);
    if (!edited.ok) return edited;
    lines = renumber(edited.value);
  }
  const capErrors = enforceStatutoryCaps(lines, settings.statutory_schedule);
  if (capErrors.length) return fail(capErrors);
  const flags = detectReviewFlags(input, settings);
  if (bag.pending.some((item) => item.code === 'travel_route_unavailable'))
    flags.push('travel_pending_review');
  const { subtotals, total_cents } = summarize(lines);
  const is_provisional = bag.pending.length > 0 || flags.some((flag) => GROUP_FLAGS.includes(flag));
  return {
    ok: true,
    value: {
      line_items: lines,
      subtotals,
      total_cents,
      is_provisional,
      pending_components: bag.pending,
      review_flags: flags,
      assumptions: [],
      pricing_settings_version_id: settings.id,
      statutory_schedule_id: settings.statutory_fee_schedule_id,
    },
  };
}

function sameQty(a: Qty | undefined, b: Qty | undefined): boolean {
  return (a ?? null) === (b ?? null);
}

export function diffLines(before: QuoteLineItem[], after: QuoteLineItem[]): LineDiff[] {
  const diffs: LineDiff[] = [];
  const afterByKey = new Map(after.map((line) => [line.line_key, line]));
  const beforeByKey = new Map(before.map((line) => [line.line_key, line]));
  for (const line of before) {
    const next = afterByKey.get(line.line_key);
    if (!next) {
      diffs.push({
        line_key: line.line_key,
        change: 'removed',
        before: {
          quantity: line.quantity,
          unit_rate_cents: line.unit_rate_cents,
          amount_cents: line.amount_cents,
          is_pending: line.is_pending,
        },
      });
      continue;
    }
    if (
      !sameQty(line.quantity, next.quantity) ||
      line.unit_rate_cents !== next.unit_rate_cents ||
      line.amount_cents !== next.amount_cents ||
      line.is_pending !== next.is_pending
    ) {
      diffs.push({
        line_key: line.line_key,
        change: 'changed',
        before: {
          quantity: line.quantity,
          unit_rate_cents: line.unit_rate_cents,
          amount_cents: line.amount_cents,
          is_pending: line.is_pending,
        },
        after: {
          quantity: next.quantity,
          unit_rate_cents: next.unit_rate_cents,
          amount_cents: next.amount_cents,
          is_pending: next.is_pending,
        },
      });
    }
  }
  for (const line of after) {
    if (!beforeByKey.has(line.line_key)) {
      diffs.push({
        line_key: line.line_key,
        change: 'added',
        after: {
          quantity: line.quantity,
          unit_rate_cents: line.unit_rate_cents,
          amount_cents: line.amount_cents,
          is_pending: line.is_pending,
        },
      });
    }
  }
  return diffs;
}

export function classifyRevision(
  prev: VersionSnapshot,
  prevCtx: RevisionContext,
  next: QuoteResult,
  nextInput: QuoteInput,
  nextCtx: RevisionContext,
): RevisionClass {
  if (nextInput.service_type !== prev.input.service_type) return 'material';
  if ((prevCtx.location_ref ?? null) !== (nextCtx.location_ref ?? null)) return 'material';
  if ((prevCtx.appointment_at ?? null) !== (nextCtx.appointment_at ?? null)) return 'material';
  if (next.total_cents >= prev.result.total_cents) return 'material';
  const before = new Map(prev.result.line_items.map((line) => [line.line_key, line]));
  const after = new Map(next.line_items.map((line) => [line.line_key, line]));
  for (const [key, line] of before) {
    const updated = after.get(key);
    if (!updated) {
      if (line.category !== 'E') return 'material';
      continue;
    }
    if (line.is_pending !== updated.is_pending) return 'material';
    if (!sameQty(line.quantity, updated.quantity)) return 'material';
    if (line.category !== 'E') {
      if ((updated.unit_rate_cents ?? 0) > (line.unit_rate_cents ?? 0)) return 'material';
      if ((updated.amount_cents ?? 0) > (line.amount_cents ?? 0)) return 'material';
    }
  }
  for (const [key, line] of after) {
    if (before.has(key)) continue;
    if (line.category !== 'E') return 'material';
    if ((line.amount_cents ?? 0) > 0) return 'material';
  }
  return 'decrease_only';
}

export function reviseQuote(
  prev: VersionSnapshot,
  prevCtx: RevisionContext,
  newInput: QuoteInput,
  newCtx: RevisionContext,
  settings: PricingSettingsVersion,
  reason: string,
): Result<RevisionPayload> {
  if (!reason.trim())
    return fail([{ code: 'REASON_REQUIRED', detail: 'revision reason is required' }]);
  const computed = computeQuote(newInput, settings);
  if (!computed.ok) return computed;
  const revision_class = classifyRevision(prev, prevCtx, computed.value, newInput, newCtx);
  const decrease = revision_class === 'decrease_only';
  return {
    ok: true,
    value: {
      quote_id: prev.quote_id,
      version_number: prev.version_number + 1,
      supersedes_version_id: prev.id,
      pricing_settings_version_id: settings.id,
      result: computed.value,
      revision_reason: reason,
      previous_total_cents: prev.result.total_cents,
      revised_total_cents: computed.value.total_cents,
      diff: diffLines(prev.result.line_items, computed.value.line_items),
      revision_class,
      requires_reacceptance: !decrease,
      customer_notification_required: true,
      initial_status: decrease ? 'accepted' : 'sent',
      acceptance_basis: decrease ? 'prior_acceptance_decrease_only' : 'own_acceptance_required',
      relies_on_acceptance_id: decrease ? prev.id : undefined,
      supersede_previous_on: decrease ? 'this_version_issued' : 'this_version_accepted',
    },
  };
}

export function billableStatutoryLines(
  performed: ActEntry[],
  s: PricingSettingsVersion,
  _acceptedVersion: VersionSnapshot,
): Result<QuoteLineItem[]> {
  const statutory = statutoryLines({ kind: 'known', acts: performed }, s);
  if (statutory.pending.length) {
    return fail([
      { code: 'INVALID_QUANTITY', detail: 'performed acts must have known quantities' },
    ]);
  }
  return {
    ok: true,
    value: statutory.lines.filter((line) => line.category === 'A' && (line.amount_cents ?? 0) >= 0),
  };
}
