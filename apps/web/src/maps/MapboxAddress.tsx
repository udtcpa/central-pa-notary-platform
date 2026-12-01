import type { ComponentType } from 'react';
import { SearchBox } from '@mapbox/search-js-react';

/** Approximate center of ZIP 16602, Altoona, PA. Longitude first, matching Mapbox. */
export const ALTOONA_16602 = { lng: -78.4012, lat: 40.5089 };

export function searchBoxOptions() {
  return {
    language: 'en',
    country: 'US',
    proximity: ALTOONA_16602,
  };
}

const Box = SearchBox as unknown as ComponentType<{
  accessToken: string;
  value?: string;
  placeholder?: string;
  options?: ReturnType<typeof searchBoxOptions>;
  onChange?: (value: string) => void;
  onRetrieve?: (result: {
    features: { properties?: { full_address?: string; name?: string } }[];
  }) => void;
}>;

export function MapboxAddress({
  token,
  value,
  onAddress,
}: {
  token: string;
  value: string;
  onAddress: (address: string) => void;
}) {
  return (
    <Box
      accessToken={token}
      value={value}
      placeholder="Search for an address"
      options={searchBoxOptions()}
      onChange={onAddress}
      onRetrieve={(result) => {
        const properties = result.features[0]?.properties;
        const address = properties?.full_address || properties?.name || '';
        if (address) onAddress(address);
      }}
    />
  );
}
