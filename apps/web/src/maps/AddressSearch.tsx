import { lazy, Suspense } from 'react';
import { Field } from '@central-pa-notary/ui';
import { mapsProvider } from './provider';

const MapboxAddress = lazy(() =>
  import('./MapboxAddress').then((mod) => ({ default: mod.MapboxAddress })),
);

export function AddressSearch({
  label,
  value,
  onChange,
  token,
  readOnly = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  token?: string | null;
  readOnly?: boolean;
}) {
  const maps = mapsProvider(token);
  if (readOnly || maps.name === 'stub' || !maps.token) {
    return (
      <Field
        label={label}
        value={value}
        readOnly={readOnly}
        autoComplete="street-address"
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <Suspense fallback={<p>Address search</p>}>
      <label>
        <span>{label}</span>
        <MapboxAddress token={maps.token} value={value} onAddress={onChange} />
      </label>
    </Suspense>
  );
}
