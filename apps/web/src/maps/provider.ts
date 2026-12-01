/** Browser map provider. Mapbox Search Box only. No map, no directions, no Google. */

export interface MapsProvider {
  name: 'mapbox' | 'stub';
  token: string | null;
}

/** Public token from GET /api/public/config. Not a committed secret. */
export function mapboxTokenFromConfig(config: object | null | undefined): string | null {
  if (!config || !('mapbox_public_token' in config)) return null;
  const token = (config as { mapbox_public_token?: unknown }).mapbox_public_token;
  if (typeof token !== 'string') return null;
  const trimmed = token.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function mapsProvider(token: string | null | undefined): MapsProvider {
  const value = token?.trim() ?? '';
  if (!value) return { name: 'stub', token: null };
  return { name: 'mapbox', token: value };
}
