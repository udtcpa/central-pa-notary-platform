import { useEffect, useMemo, useState } from 'react';
import { Field } from '@central-pa-notary/ui';
import { isPennsylvaniaSuggestion, searchBoxOptions, type AddressSuggestion } from './pennsylvania';

interface Suggestion extends AddressSuggestion {
  mapbox_id?: string;
  name: string;
  full_address?: string;
}

export function MapboxAddress({
  token,
  label,
  value,
  onAddress,
}: {
  token: string;
  label: string;
  value: string;
  onAddress: (address: string) => void;
}) {
  const session = useMemo(() => crypto.randomUUID(), []);
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<Suggestion[]>([]);

  useEffect(() => {
    const query = value.trim();
    if (query.length < 2) {
      setMatches([]);
      return;
    }
    const controller = new AbortController();
    const handle = window.setTimeout(() => {
      const options = searchBoxOptions();
      const params = new URLSearchParams({
        q: query,
        access_token: token,
        language: options.language,
        country: options.country,
        proximity: `${options.proximity.lng},${options.proximity.lat}`,
        bbox: options.bbox.join(','),
        limit: '10',
        session_token: session,
      });
      void fetch(`https://api.mapbox.com/search/searchbox/v1/suggest?${params}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) return { suggestions: [] as Suggestion[] };
          return (await response.json()) as { suggestions?: Suggestion[] };
        })
        .then((body) => {
          setMatches((body.suggestions ?? []).filter(isPennsylvaniaSuggestion));
          setOpen(true);
        })
        .catch(() => {
          if (!controller.signal.aborted) setMatches([]);
        });
    }, 250);
    return () => {
      window.clearTimeout(handle);
      controller.abort();
    };
  }, [session, token, value]);

  return (
    <div className="document-search">
      <Field
        label={label}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && matches.length > 0}
        autoComplete="off"
        placeholder="Search for an address"
        value={value}
        onChange={(event) => {
          onAddress(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      />
      {open && matches.length > 0 ? (
        <ul className="document-matches" role="listbox" aria-label="Matching addresses">
          {matches.map((match) => {
            const address = match.full_address || match.name;
            return (
              <li key={match.mapbox_id || address}>
                <button
                  type="button"
                  role="option"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onAddress(address);
                    setOpen(false);
                  }}
                >
                  {address}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
