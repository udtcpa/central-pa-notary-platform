import {
  computeQuote,
  type PricingSettingsVersion,
  type QuoteInput,
  type RouteInput,
  type StatutoryActCode,
} from '@central-pa-notary/quote-engine';
import { many, one } from './kit.ts';

const ACTS: StatutoryActCode[] = [
  'acknowledgment_first_individual',
  'acknowledgment_additional_individual',
  'oath_affirmation',
  'verification_on_oath',
  'witness_signature',
  'certified_copy',
  'protest_negotiable_instrument',
  'electronic_notarial_additional',
];

interface PricingRow {
  id: string;
  version_number: number;
  status: string;
  statutory_fee_schedule_id: string;
  mobile_base_travel_cents: number | null;
  mileage_rate_cents_per_mile: number | null;
  meetup_over_tiers_base_cents: number | null;
  meetup_over_tiers_rate_cents_per_mile: number | null;
  ud_coordination_fee_cents: number | null;
  printing_per_page_per_copy_cents: number | null;
  scanning_package_cents: number | null;
  waiting_included_minutes: number | null;
  waiting_per_minute_cents: number | null;
  ron_electronic_fee_per_act_cents: number | null;
  review_signer_threshold: number | null;
}

export async function loadPricing(
  db: D1Database,
  id?: string,
): Promise<PricingSettingsVersion | null> {
  const row = id
    ? await one<PricingRow>(db, 'SELECT * FROM pricing_settings_versions WHERE id = ?', id)
    : await one<PricingRow>(
        db,
        `SELECT * FROM pricing_settings_versions
         ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, version_number DESC
         LIMIT 1`,
      );
  if (!row) return null;
  const items = await many<{ act_code: StatutoryActCode; max_fee_cents: number }>(
    db,
    'SELECT act_code, max_fee_cents FROM statutory_fee_items WHERE schedule_id = ?',
    row.statutory_fee_schedule_id,
  );
  const max = Object.fromEntries(ACTS.map((code) => [code, 0])) as Record<StatutoryActCode, number>;
  for (const item of items) max[item.act_code] = item.max_fee_cents;
  const tiers = await many<{
    tier_order: number;
    max_round_trip_miles_x100: number;
    fee_cents: number;
  }>(
    db,
    'SELECT tier_order, max_round_trip_miles_x100, fee_cents FROM pricing_meetup_tiers WHERE pricing_settings_version_id = ? ORDER BY tier_order',
    row.id,
  );
  const schedule = await one<{ version_label: string }>(
    db,
    'SELECT version_label FROM statutory_fee_schedules WHERE id = ?',
    row.statutory_fee_schedule_id,
  );
  return {
    id: row.id,
    version_number: row.version_number,
    statutory_fee_schedule_id: row.statutory_fee_schedule_id,
    statutory_schedule: {
      id: row.statutory_fee_schedule_id,
      version_label: schedule?.version_label ?? '',
      max_fee_cents: max,
    },
    mobile_base_travel_cents: row.mobile_base_travel_cents,
    mileage_rate_cents_per_mile: row.mileage_rate_cents_per_mile,
    meetup_tiers: tiers,
    meetup_over_tiers_base_cents: row.meetup_over_tiers_base_cents,
    meetup_over_tiers_rate_cents_per_mile: row.meetup_over_tiers_rate_cents_per_mile,
    ud_coordination_fee_cents: row.ud_coordination_fee_cents,
    printing_per_page_per_copy_cents: row.printing_per_page_per_copy_cents,
    scanning_package_cents: row.scanning_package_cents,
    waiting_included_minutes: row.waiting_included_minutes,
    waiting_per_minute_cents: row.waiting_per_minute_cents,
    ron_electronic_fee_per_act_cents: row.ron_electronic_fee_per_act_cents,
    review_signer_threshold: row.review_signer_threshold,
    optional_services: [],
    discount_presets: [],
    field_hints: {},
  };
}

export function routeFor(service: string, miles: number | null): RouteInput | undefined {
  if (service !== 'mobile' && service !== 'public_meetup') return undefined;
  if (miles == null) return { status: 'unavailable' };
  return { status: 'admin_corrected', round_trip_miles_x100: miles, reason: 'mapbox' };
}

export function price(input: QuoteInput, settings: PricingSettingsVersion) {
  return computeQuote(input, settings);
}
