import { isNonNegInt } from './guards.ts';
import type {
  DiscountPreset,
  EngineError,
  OptionalServiceRate,
  PricingFieldHint,
  PricingSettingsVersion,
  Result,
  StatutoryActCode,
} from './types.ts';

export const STATUTORY_ACT_CODES: readonly StatutoryActCode[] = [
  'acknowledgment_first_individual',
  'acknowledgment_additional_individual',
  'oath_affirmation',
  'verification_on_oath',
  'witness_signature',
  'certified_copy',
  'protest_negotiable_instrument',
  'electronic_notarial_additional',
];

const MONEY_FIELDS = [
  'mobile_base_travel_cents',
  'mileage_rate_cents_per_mile',
  'meetup_over_tiers_base_cents',
  'meetup_over_tiers_rate_cents_per_mile',
  'ud_coordination_fee_cents',
  'printing_per_page_per_copy_cents',
  'scanning_package_cents',
  'waiting_per_minute_cents',
  'ron_electronic_fee_per_act_cents',
] as const;

const COUNT_FIELDS = ['waiting_included_minutes', 'review_signer_threshold'] as const;

function invalid(detail: string): EngineError {
  return { code: 'INVALID_SETTINGS', detail };
}

function checkNullableInt(value: unknown, label: string, errors: EngineError[]): void {
  if (value === null) return;
  if (!isNonNegInt(value)) {
    errors.push(invalid(`${label} must be null or a non-negative integer.`));
  }
}

function checkHint(field: string, hint: PricingFieldHint, errors: EngineError[]): void {
  if (typeof hint !== 'object' || hint === null || typeof hint.is_proposed !== 'boolean') {
    errors.push(invalid(`field_hints.${field} needs an is_proposed boolean.`));
  }
}

function checkOptional(service: OptionalServiceRate, errors: EngineError[]): void {
  if (!service.code) errors.push(invalid('An optional service needs a code.'));
  if (service.unit === 'individually_quoted') {
    if (service.rate_cents !== null) {
      errors.push(
        invalid(
          `Optional service ${service.code} is individually quoted, so its rate must be null. The engine will not invent one.`,
        ),
      );
    }
    return;
  }
  checkNullableInt(service.rate_cents, `optional service ${service.code} rate`, errors);
}

function checkPreset(preset: DiscountPreset, errors: EngineError[]): void {
  const category = preset.applies_to_category;
  if (
    category !== null &&
    category !== 'A' &&
    category !== 'B' &&
    category !== 'C' &&
    category !== 'D'
  ) {
    errors.push(invalid(`Discount preset ${preset.code} applies_to_category must be A–D or null.`));
  }
  if (preset.kind === 'fixed') {
    if (!isNonNegInt(preset.amount_cents) || preset.percent_bps !== null) {
      errors.push(
        invalid(
          `Fixed discount preset ${preset.code} needs a non-negative amount_cents and no percent_bps.`,
        ),
      );
    }
    return;
  }
  if (preset.kind === 'percent') {
    if (
      preset.amount_cents !== null ||
      !isNonNegInt(preset.percent_bps) ||
      preset.percent_bps > 10_000
    ) {
      errors.push(
        invalid(
          `Percent discount preset ${preset.code} needs percent_bps from 0 to 10000 and no amount_cents.`,
        ),
      );
    }
    return;
  }
  errors.push(invalid(`Discount preset ${preset.code} has an unknown kind.`));
}

export function validatePricingSettings(s: PricingSettingsVersion): Result<PricingSettingsVersion> {
  const errors: EngineError[] = [];
  if (s.statutory_schedule.id !== s.statutory_fee_schedule_id) {
    errors.push(invalid('statutory_fee_schedule_id must match statutory_schedule.id.'));
  }
  for (const code of STATUTORY_ACT_CODES) {
    const cap = s.statutory_schedule.max_fee_cents[code];
    if (!isNonNegInt(cap)) {
      errors.push(invalid(`Statutory cap for ${code} must be a non-negative integer.`));
    }
  }
  for (const field of MONEY_FIELDS) {
    checkNullableInt(s[field], field, errors);
  }
  for (const field of COUNT_FIELDS) {
    checkNullableInt(s[field], field, errors);
  }

  const electronicCap = s.statutory_schedule.max_fee_cents.electronic_notarial_additional;
  if (
    isNonNegInt(s.ron_electronic_fee_per_act_cents) &&
    isNonNegInt(electronicCap) &&
    s.ron_electronic_fee_per_act_cents > electronicCap
  ) {
    errors.push({
      code: 'ELECTRONIC_FEE_CAP_EXCEEDED',
      attempted_cents: s.ron_electronic_fee_per_act_cents,
      cap_cents: electronicCap,
    });
    errors.push(
      invalid(
        `ron_electronic_fee_per_act_cents ${s.ron_electronic_fee_per_act_cents} exceeds the statutory electronic maximum ${electronicCap}.`,
      ),
    );
  }

  const tiers = [...s.meetup_tiers].sort((a, b) => a.tier_order - b.tier_order);
  let previousOrder: number | null = null;
  let previousMax: number | null = null;
  const seenOrders = new Set<number>();
  const seenMaxes = new Set<number>();
  for (const tier of tiers) {
    if (!isNonNegInt(tier.tier_order) || tier.tier_order < 1) {
      errors.push(invalid('Meetup tier_order must be an integer >= 1.'));
      continue;
    }
    if (!isNonNegInt(tier.max_round_trip_miles_x100) || tier.max_round_trip_miles_x100 < 1) {
      errors.push(invalid('Meetup tier max_round_trip_miles_x100 must be a positive integer.'));
      continue;
    }
    if (!isNonNegInt(tier.fee_cents)) {
      errors.push(invalid('Meetup tier fee_cents must be a non-negative integer.'));
      continue;
    }
    if (seenOrders.has(tier.tier_order) || seenMaxes.has(tier.max_round_trip_miles_x100)) {
      errors.push(invalid('Meetup tiers need unique tier_order and unique upper bounds.'));
    }
    seenOrders.add(tier.tier_order);
    seenMaxes.add(tier.max_round_trip_miles_x100);
    if (previousOrder !== null && tier.tier_order <= previousOrder) {
      errors.push(invalid('Meetup tiers must be strictly ascending by tier_order.'));
    }
    if (previousMax !== null && tier.max_round_trip_miles_x100 <= previousMax) {
      errors.push(invalid('Meetup tier upper bounds must be strictly ascending.'));
    }
    previousOrder = tier.tier_order;
    previousMax = tier.max_round_trip_miles_x100;
  }

  const serviceCodes = new Set<string>();
  for (const service of s.optional_services) {
    if (serviceCodes.has(service.code))
      errors.push(invalid(`Duplicate optional service ${service.code}.`));
    serviceCodes.add(service.code);
    checkOptional(service, errors);
  }
  const presetCodes = new Set<string>();
  for (const preset of s.discount_presets) {
    if (presetCodes.has(preset.code))
      errors.push(invalid(`Duplicate discount preset ${preset.code}.`));
    presetCodes.add(preset.code);
    checkPreset(preset, errors);
  }
  for (const [field, hint] of Object.entries(s.field_hints)) {
    if (hint) checkHint(field, hint, errors);
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: s };
}
