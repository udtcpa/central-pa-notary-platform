/**
 * Maps provider is Mapbox. The Worker secret is MAPBOX_TOKEN. Do not commit it.
 * Server calls are Directions, and temporary geocoding only when coordinates
 * are not already stored. permanent geocoding is not used. No Google.
 * The same token is the browser Search Box token and is returned from
 * GET /api/public/config as mapbox_public_token when the secret is set.
 *
 * Do not cache route distance or duration across requests. Persist the result
 * on the request and the quote version. Daily route cap stops near 80.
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
