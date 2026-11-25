import type { Cents, MilesX100 } from './types.ts';

/**
 * Sum the two route legs in meters, then round half-up to 0.01 mile once.
 * 1 hundredth-mile = 16.09344 m.
 * round_trip_miles_x100 = floor((2 × meters × 100000 + 1609344) / 3218688)
 * where meters is outbound + return. The same rounded value is used for the tier and the charge.
 */
export function roundTripMilesX100FromMeters(outbound_m: number, return_m: number): MilesX100 {
  const meters = outbound_m + return_m;
  return Math.floor((2 * meters * 100_000 + 1_609_344) / 3_218_688);
}

/** Round half-up to the cent: floor((hundredths × cents_per_mile + 50) / 100). */
export function mileageCents(t: MilesX100, rate_cents_per_mile: Cents): Cents {
  return Math.floor((t * rate_cents_per_mile + 50) / 100);
}

/** Format hundredths of a mile with integer arithmetic, for descriptions only. */
export function formatMilesX100(t: MilesX100): string {
  const whole = Math.trunc(t / 100);
  const frac = Math.abs(t % 100);
  const fracText = frac < 10 ? `0${frac}` : `${frac}`;
  return `${whole}.${fracText}`;
}
