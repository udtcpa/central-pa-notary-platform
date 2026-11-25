import {
  computeQuote,
  type ActEntry,
  type ActsInput,
  type PricingSettingsVersion,
  type QuoteInput,
  type QuoteLineItem,
  type QuoteResult,
  type Result,
  type StatutoryFeeSchedule,
  type VersionSnapshot,
} from '../src/index.ts';

export const SCHEDULE_ID = '01JQUOTEENGINESTATUTE00001';
export const SETTINGS_ID = '01JQUOTEENGINESETTINGS0001';
export const ACCEPTANCE_ID = '01JQUOTEENGINEACCEPT000001';

let passed = 0;
let failed = 0;

export function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed += 1;
    console.log('  PASS', name);
    return;
  }
  failed += 1;
  console.log('  FAIL', name, detail);
}

export function eq(name: string, actual: unknown, expected: unknown): void {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  check(
    name,
    same,
    same ? '' : `expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`,
  );
}

export function passCount(): number {
  return passed;
}

export function failCount(): number {
  return failed;
}

export function s1(): PricingSettingsVersion {
  const schedule: StatutoryFeeSchedule = {
    id: SCHEDULE_ID,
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
  return {
    id: SETTINGS_ID,
    version_number: 1,
    statutory_fee_schedule_id: SCHEDULE_ID,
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
    optional_services: [
      {
        code: 'shipping',
        display_name: 'Document shipping (rate pending actual carrier quote)',
        unit: 'individually_quoted',
        rate_cents: null,
      },
    ],
    discount_presets: [],
    field_hints: {
      scanning_package_cents: {
        is_proposed: true,
        label: 'Proposed, pending owner confirmation',
        source_ref: 'v1.2 §7.2',
      },
      waiting_included_minutes: {
        is_proposed: true,
        label: 'Proposed, pending owner confirmation',
        source_ref: 'v1.2 §7.4',
      },
      waiting_per_minute_cents: {
        is_proposed: true,
        label: 'Proposed, pending owner confirmation',
        source_ref: 'v1.2 §7.4',
      },
      ron_electronic_fee_per_act_cents: {
        is_proposed: true,
        label: 'Default $20 (statutory max), pending owner confirmation',
        source_ref: 'v1.2 §5.4, §6',
      },
    },
  };
}

export function settings(patch: Partial<PricingSettingsVersion> = {}): PricingSettingsVersion {
  const copy = JSON.parse(JSON.stringify(s1())) as PricingSettingsVersion;
  return { ...copy, ...patch };
}

export function oneAck(
  individuals: number | null = 1,
  extra: { electronic?: boolean; document_ref?: string; no_charge_reason?: string } = {},
): ActsInput {
  const act: ActEntry = {
    act_type: 'acknowledgment',
    certificates: [{ individuals }],
    ...extra,
  };
  return { kind: 'known', acts: [act] };
}

export function knownActs(acts: ActEntry[]): ActsInput {
  return { kind: 'known', acts };
}

export function mobile(
  milesX100: number,
  acts: ActsInput,
  extra: Partial<QuoteInput> = {},
): QuoteInput {
  return {
    service_type: 'mobile',
    route: {
      status: 'admin_corrected',
      round_trip_miles_x100: milesX100,
      reason: 'route snapshot',
    },
    acts,
    documents_count: 1,
    signers_expected: 1,
    ...extra,
  };
}

export function meetup(
  milesX100: number,
  acts: ActsInput,
  extra: Partial<QuoteInput> = {},
): QuoteInput {
  return {
    service_type: 'public_meetup',
    route: {
      status: 'admin_corrected',
      round_trip_miles_x100: milesX100,
      reason: 'route snapshot',
    },
    acts,
    documents_count: 1,
    signers_expected: 1,
    ...extra,
  };
}

export function ud(acts: ActsInput, extra: Partial<QuoteInput> = {}): QuoteInput {
  return {
    service_type: 'ultimate_detailing',
    acts,
    documents_count: 1,
    signers_expected: 1,
    ...extra,
  };
}

export function ron(acts: ActsInput, extra: Partial<QuoteInput> = {}): QuoteInput {
  return {
    service_type: 'ron',
    acts,
    documents_count: 1,
    signers_expected: 1,
    ron: { platform_charge: { status: 'none' } },
    ...extra,
  };
}

export function priced(input: QuoteInput, version: PricingSettingsVersion = s1()): QuoteResult {
  const result = computeQuote(input, version);
  if (!result.ok) throw new Error(JSON.stringify(result.errors, null, 2));
  const quote = result.value;
  const parts = quote.subtotals;
  const sum =
    parts.subtotal_statutory_cents +
    parts.subtotal_electronic_cents +
    parts.subtotal_travel_coordination_cents +
    parts.subtotal_optional_services_cents +
    parts.subtotal_discounts_cents;
  if (sum !== quote.total_cents) {
    throw new Error(`unbalanced total ${quote.total_cents} vs ${sum}`);
  }
  for (const line of quote.line_items) {
    if (line.amount_cents !== null && !Number.isSafeInteger(line.amount_cents)) {
      throw new Error(`non-integer amount on ${line.line_key}`);
    }
    if (line.is_pending !== (line.amount_cents === null)) {
      throw new Error(`pending flag mismatch on ${line.line_key}`);
    }
  }
  const known = quote.line_items.reduce((total, line) => total + (line.amount_cents ?? 0), 0);
  if (known !== quote.total_cents)
    throw new Error(`line sum ${known} vs total ${quote.total_cents}`);
  return quote;
}

export function must<T>(result: Result<T>, label: string): T {
  if (!result.ok) throw new Error(`${label}\n${JSON.stringify(result.errors, null, 2)}`);
  return result.value;
}

export function lines(quote: QuoteResult, code: string): QuoteLineItem[] {
  return quote.line_items.filter((line) => line.code === code);
}

export function only(quote: QuoteResult, code: string): QuoteLineItem {
  const found = lines(quote, code);
  if (found.length !== 1) throw new Error(`${code} appeared ${found.length} times`);
  const line = found[0];
  if (!line) throw new Error(`${code} missing`);
  return line;
}

export function sumCode(quote: QuoteResult, code: string): number {
  return lines(quote, code).reduce((total, line) => total + (line.amount_cents ?? 0), 0);
}

export function hasError(result: Result<unknown>, code: string): boolean {
  return !result.ok && result.errors.some((error) => error.code === code);
}

export const place = { location_ref: 'place-a', appointment_at: '2026-12-01T15:00:00.000Z' };

export function acceptedSnap(
  input: QuoteInput,
  version: PricingSettingsVersion = s1(),
): VersionSnapshot {
  return {
    id: '01JQUOTEENGINEVERSION00001',
    quote_id: '01JQUOTEENGINEQUOTE0000001',
    version_number: 1,
    status: 'accepted',
    pricing_settings_version_id: version.id,
    input,
    result: priced(input, version),
    acceptance_id: ACCEPTANCE_ID,
  };
}
