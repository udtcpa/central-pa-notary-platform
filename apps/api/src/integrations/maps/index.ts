/**
 * Maps integration stub. The integrations lead implements this.
 * The Worker secret is MAPS_SERVER_KEY. Do not commit a key.
 *
 * Google Maps Platform terms: do not cache route distance or duration across
 * requests. Persist the result on the request and the quote version
 * (miles_x100, duration, computed_at, maps request id). place_id may be kept;
 * lat/lng expire within 30 days (place_cache). No distance or duration columns there.
 *
 * Daily caps (maps_usage_daily template): routes 100, places_autocomplete 300,
 * places_details 300. Stop at about 80 routes a day. At a cap, return
 * pending_review so travel can be priced manually.
 */

export interface RoundTripDestination {
  place_id?: string;
  address?: string;
}

export type RoundTripMilesResult =
  { status: 'ok'; miles_x100: number } | { status: 'pending_review'; reason: string };

export type GetRoundTripMiles = (
  originLocationId: string,
  destination: RoundTripDestination,
) => Promise<RoundTripMilesResult>;
