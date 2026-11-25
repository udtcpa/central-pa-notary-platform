/** Browser map provider. Mapbox Search Box only. No map, no directions, no Google. */

export interface MapsProvider {
  name: 'mapbox' | 'stub';
  token: string | null;
}

export function mapsProvider(token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN): MapsProvider {
  const value = token?.trim() ?? '';
  if (!value) return { name: 'stub', token: null };
  return { name: 'mapbox', token: value };
}
