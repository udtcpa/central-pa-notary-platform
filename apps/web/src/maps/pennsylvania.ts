/** Approximate center of ZIP 16602, Altoona, PA. Longitude first, matching Mapbox. */
export const ALTOONA_16602 = { lng: -78.4012, lat: 40.5089 };

/** [west, south, east, north]. Keeps the Search Box request inside Pennsylvania. */
export const PENNSYLVANIA_BBOX = [-80.5199, 39.7198, -74.6895, 42.2698] as const;

const PA_ZIP_MIN = 15001;
const PA_ZIP_MAX = 19640;

export function searchBoxOptions() {
  return {
    language: 'en' as const,
    country: 'US' as const,
    proximity: ALTOONA_16602,
    bbox: PENNSYLVANIA_BBOX,
  };
}

export function isPennsylvaniaZip(postcode: string | null | undefined): boolean {
  if (!postcode) return false;
  const match = postcode.trim().match(/^(\d{5})(?:-\d{4})?$/);
  if (!match) return false;
  const zip = Number(match[1]);
  return zip >= PA_ZIP_MIN && zip <= PA_ZIP_MAX;
}

export interface AddressSuggestion {
  name?: string;
  full_address?: string;
  place_formatted?: string;
  context?: {
    region?: { region_code?: string; region_code_full?: string };
    postcode?: { name?: string };
  };
}

function zipFromText(text: string | undefined): string | null {
  if (!text) return null;
  const match = text.match(/\b(?:PA|Pennsylvania)\s+(\d{5})(?:-\d{4})?\b/i);
  return match?.[1] ?? null;
}

/** A suggestion is shown only when its ZIP is in Pennsylvania and it is not another state. */
export function isPennsylvaniaSuggestion(suggestion: AddressSuggestion): boolean {
  const region = suggestion.context?.region?.region_code?.trim().toUpperCase();
  const regionFull = suggestion.context?.region?.region_code_full?.trim().toUpperCase();
  if (region && region !== 'PA') return false;
  if (regionFull && regionFull !== 'US-PA') return false;
  const postcode =
    suggestion.context?.postcode?.name ??
    zipFromText(suggestion.full_address) ??
    zipFromText(suggestion.place_formatted);
  return isPennsylvaniaZip(postcode);
}

export function pennsylvaniaSuggestions<T extends AddressSuggestion>(suggestions: T[]): T[] {
  return suggestions.filter(isPennsylvaniaSuggestion);
}
