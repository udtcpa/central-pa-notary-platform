import type { ComponentType } from 'react';
import { SearchBox } from '@mapbox/search-js-react';

const Box = SearchBox as unknown as ComponentType<{
  accessToken: string;
  value?: string;
  placeholder?: string;
  options?: { language?: string; country?: string };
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
      options={{ language: 'en', country: 'US' }}
      onChange={onAddress}
      onRetrieve={(result) => {
        const properties = result.features[0]?.properties;
        const address = properties?.full_address || properties?.name || '';
        if (address) onAddress(address);
      }}
    />
  );
}
