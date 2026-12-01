/**
 * Mapbox is the maps provider. The Worker secret is MAPBOX_TOKEN.
 * Directions, and temporary geocoding only when coordinates are not already
 * stored on the request. permanent=false. Nothing is written to place_cache.
 * No Google calls. A missing token leaves travel pending and places return
 * maps_unavailable.
 */

export interface MapEnv {
  MAPBOX_TOKEN?: string;
}

export interface GeoPoint {
  lng: number;
  lat: number;
}

const TEMP_GEOCODE = 'https://api.mapbox.com/search/geocode/v6/forward';
const DIRECTIONS = 'https://api.mapbox.com/directions/v5/mapbox/driving';

export function mapsConfigured(env: MapEnv): boolean {
  return typeof env.MAPBOX_TOKEN === 'string' && env.MAPBOX_TOKEN.length > 0;
}

export async function temporaryGeocode(env: MapEnv, query: string): Promise<GeoPoint | null> {
  if (!mapsConfigured(env) || query.trim() === '') return null;
  const url = new URL(TEMP_GEOCODE);
  url.searchParams.set('q', query);
  url.searchParams.set('permanent', 'false');
  url.searchParams.set('limit', '1');
  url.searchParams.set('access_token', env.MAPBOX_TOKEN ?? '');
  const response = await fetch(url);
  if (!response.ok) return null;
  const body = (await response.json()) as {
    features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
  };
  const coordinates = body.features?.[0]?.geometry?.coordinates;
  if (!coordinates) return null;
  return { lng: coordinates[0], lat: coordinates[1] };
}

export async function drivingLegMeters(
  env: MapEnv,
  from: GeoPoint,
  to: GeoPoint,
): Promise<number | null> {
  if (!mapsConfigured(env)) return null;
  const path = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const url = new URL(`${DIRECTIONS}/${path}`);
  url.searchParams.set('overview', 'false');
  url.searchParams.set('access_token', env.MAPBOX_TOKEN ?? '');
  const response = await fetch(url);
  if (!response.ok) return null;
  const body = (await response.json()) as { routes?: Array<{ distance?: number }> };
  const distance = body.routes?.[0]?.distance;
  return typeof distance === 'number' ? distance : null;
}
