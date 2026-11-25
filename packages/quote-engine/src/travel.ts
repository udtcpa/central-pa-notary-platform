import { component, knownLine, pendingLine } from './build.ts';
import { isNonEmpty, isNonNegInt } from './guards.ts';
import { formatMilesX100, mileageCents, roundTripMilesX100FromMeters } from './money.ts';
import type {
  EngineError,
  MeetupTier,
  PendingComponent,
  PricingSettingsVersion,
  QuoteLineItem,
  RouteInput,
} from './types.ts';

export interface TravelBuild {
  lines: QuoteLineItem[];
  pending: PendingComponent[];
  errors: EngineError[];
}

function unavailable(code: string, description: string, order: number): TravelBuild {
  const line = pendingLine({
    line_key: `C:${code}`,
    sort_order: order,
    category: 'C',
    code,
    description,
    quantity: null,
    quantity_unit: 'mile_x100',
    unit_rate_cents: null,
    message:
      'Travel is pending because no route distance was available. Mileage was not estimated.',
  });
  return {
    lines: [line],
    pending: [
      component(
        'travel_route_unavailable',
        'C',
        'Travel is pending because no route distance was available. Mileage was not estimated.',
        line.line_key,
      ),
    ],
    errors: [],
  };
}

export function resolveRoundTrip(
  route: RouteInput,
): { miles_x100: number } | { errors: EngineError[] } | { unavailable: true } {
  if (route.status === 'unavailable') return { unavailable: true };
  if (route.status === 'admin_corrected') {
    const errors: EngineError[] = [];
    if (!isNonEmpty(route.reason)) {
      errors.push({
        code: 'REASON_REQUIRED',
        detail: 'An administrator-corrected route needs a reason.',
      });
    }
    if (!isNonNegInt(route.round_trip_miles_x100)) {
      errors.push({
        code: 'INVALID_QUANTITY',
        detail:
          'Corrected round-trip distance must be a non-negative integer in hundredths of a mile.',
      });
    }
    if (errors.length > 0) return { errors };
    return { miles_x100: route.round_trip_miles_x100 };
  }
  if (!isNonNegInt(route.outbound_meters) || !isNonNegInt(route.return_meters)) {
    return {
      errors: [
        {
          code: 'INVALID_QUANTITY',
          detail: 'Route legs must be non-negative integer meters.',
        },
      ],
    };
  }
  return { miles_x100: roundTripMilesX100FromMeters(route.outbound_meters, route.return_meters) };
}

function ratePending(
  line_key: string,
  code: string,
  description: string,
  order: number,
  quantity: number | null,
  quantity_unit: QuoteLineItem['quantity_unit'],
  message: string,
): { line: QuoteLineItem; pending: PendingComponent } {
  const line = pendingLine({
    line_key,
    sort_order: order,
    category: 'C',
    code,
    description,
    quantity,
    quantity_unit,
    unit_rate_cents: null,
    message,
  });
  return { line, pending: component('rate_not_configured', 'C', message, line_key) };
}

export function mobileTravelLines(
  route: RouteInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] } {
  if (route.status === 'unavailable') {
    const built = unavailable('mobile_travel', 'Mobile travel (route unavailable)', 0);
    return { lines: built.lines, pending: built.pending };
  }
  const resolved = resolveRoundTrip(route);
  if ('errors' in resolved || 'unavailable' in resolved) {
    return { lines: [], pending: [] };
  }
  const miles = resolved.miles_x100;
  const lines: QuoteLineItem[] = [];
  const pending: PendingComponent[] = [];
  const milesLabel = formatMilesX100(miles);

  if (s.mobile_base_travel_cents === null) {
    const built = ratePending(
      'C:mobile_base',
      'mobile_base',
      'Mobile base travel fee (rate not configured)',
      0,
      1,
      'flat',
      'The mobile base travel fee is not configured on this pricing version.',
    );
    lines.push(built.line);
    pending.push(built.pending);
  } else {
    lines.push(
      knownLine({
        line_key: 'C:mobile_base',
        sort_order: 0,
        category: 'C',
        code: 'mobile_base',
        description: 'Mobile base travel fee',
        quantity: 1,
        quantity_unit: 'flat',
        unit_rate_cents: s.mobile_base_travel_cents,
        amount_cents: s.mobile_base_travel_cents,
      }),
    );
  }

  if (s.mileage_rate_cents_per_mile === null) {
    const built = ratePending(
      'C:mileage',
      'mileage',
      `Round-trip mileage, ${milesLabel} mi (rate not configured)`,
      1,
      miles,
      'mile_x100',
      'The mileage rate is not configured on this pricing version.',
    );
    lines.push(built.line);
    pending.push(built.pending);
  } else {
    lines.push(
      knownLine({
        line_key: 'C:mileage',
        sort_order: 1,
        category: 'C',
        code: 'mileage',
        description: `Round-trip mileage, ${milesLabel} mi`,
        quantity: miles,
        quantity_unit: 'mile_x100',
        unit_rate_cents: s.mileage_rate_cents_per_mile,
        amount_cents: mileageCents(miles, s.mileage_rate_cents_per_mile),
      }),
    );
  }
  return { lines, pending };
}

function matchingTier(miles: number, tiers: MeetupTier[]): MeetupTier | null {
  const ordered = [...tiers].sort((a, b) => a.tier_order - b.tier_order);
  for (const tier of ordered) {
    if (miles <= tier.max_round_trip_miles_x100) return tier;
  }
  return null;
}

export function meetupTravelLines(
  route: RouteInput,
  s: PricingSettingsVersion,
): { lines: QuoteLineItem[]; pending: PendingComponent[] } {
  if (route.status === 'unavailable') {
    const built = unavailable('meetup_travel', 'Public meetup travel (route unavailable)', 0);
    return { lines: built.lines, pending: built.pending };
  }
  const resolved = resolveRoundTrip(route);
  if ('errors' in resolved || 'unavailable' in resolved) return { lines: [], pending: [] };
  const miles = resolved.miles_x100;
  const milesLabel = formatMilesX100(miles);
  const tier = matchingTier(miles, s.meetup_tiers);
  if (tier) {
    const previous = [...s.meetup_tiers]
      .filter((item) => item.tier_order < tier.tier_order)
      .sort((a, b) => b.tier_order - a.tier_order)[0];
    const lower = previous
      ? `over ${formatMilesX100(previous.max_round_trip_miles_x100)} mi through `
      : 'up to ';
    return {
      lines: [
        knownLine({
          line_key: 'C:meetup_tier',
          sort_order: 0,
          category: 'C',
          code: 'meetup_tier',
          description: `Public meetup travel, ${lower}${formatMilesX100(tier.max_round_trip_miles_x100)} mi round trip (${milesLabel} mi)`,
          quantity: 1,
          quantity_unit: 'flat',
          unit_rate_cents: tier.fee_cents,
          amount_cents: tier.fee_cents,
        }),
      ],
      pending: [],
    };
  }

  const lines: QuoteLineItem[] = [];
  const pending: PendingComponent[] = [];
  const last = [...s.meetup_tiers].sort((a, b) => a.tier_order - b.tier_order).at(-1);
  const overLabel = last
    ? `over ${formatMilesX100(last.max_round_trip_miles_x100)} mi`
    : 'above the configured tiers';

  if (s.meetup_over_tiers_base_cents === null) {
    const built = ratePending(
      'C:meetup_over_base',
      'meetup_over_base',
      `Public meetup travel base, ${overLabel} (rate not configured)`,
      0,
      1,
      'flat',
      'The over-tier meetup base fee is not configured on this pricing version.',
    );
    lines.push(built.line);
    pending.push(built.pending);
  } else {
    lines.push(
      knownLine({
        line_key: 'C:meetup_over_base',
        sort_order: 0,
        category: 'C',
        code: 'meetup_over_base',
        description: `Public meetup travel base (${overLabel}, ${milesLabel} mi round trip)`,
        quantity: 1,
        quantity_unit: 'flat',
        unit_rate_cents: s.meetup_over_tiers_base_cents,
        amount_cents: s.meetup_over_tiers_base_cents,
      }),
    );
  }

  if (s.meetup_over_tiers_rate_cents_per_mile === null) {
    const built = ratePending(
      'C:mileage',
      'mileage',
      `Round-trip mileage, ${milesLabel} mi (rate not configured)`,
      1,
      miles,
      'mile_x100',
      'The over-tier meetup mileage rate is not configured on this pricing version.',
    );
    lines.push(built.line);
    pending.push(built.pending);
  } else {
    lines.push(
      knownLine({
        line_key: 'C:mileage',
        sort_order: 1,
        category: 'C',
        code: 'mileage',
        description: `Round-trip mileage, ${milesLabel} mi`,
        quantity: miles,
        quantity_unit: 'mile_x100',
        unit_rate_cents: s.meetup_over_tiers_rate_cents_per_mile,
        amount_cents: mileageCents(miles, s.meetup_over_tiers_rate_cents_per_mile),
      }),
    );
  }
  return { lines, pending };
}

export function udCoordinationLine(s: PricingSettingsVersion): QuoteLineItem {
  if (s.ud_coordination_fee_cents === null) {
    return pendingLine({
      line_key: 'C:ud_coord',
      sort_order: 0,
      category: 'C',
      code: 'ud_coord',
      description: 'Ultimate Detailing coordination fee (rate not configured)',
      quantity: 1,
      quantity_unit: 'flat',
      unit_rate_cents: null,
      message: 'The Ultimate Detailing coordination fee is not configured on this pricing version.',
    });
  }
  return knownLine({
    line_key: 'C:ud_coord',
    sort_order: 0,
    category: 'C',
    code: 'ud_coord',
    description: 'Ultimate Detailing coordination fee',
    quantity: 1,
    quantity_unit: 'flat',
    unit_rate_cents: s.ud_coordination_fee_cents,
    amount_cents: s.ud_coordination_fee_cents,
  });
}
