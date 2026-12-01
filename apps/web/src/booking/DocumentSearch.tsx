import { useId, useState } from 'react';
import { Field } from '@central-pa-notary/ui';
import { searchDocuments } from '../documents/search';

export function DocumentSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const matches = open ? searchDocuments(value) : [];
  return (
    <div className="document-search">
      <Field
        label="Document"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={matches.length > 0}
        aria-controls={listId}
        autoComplete="off"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      />
      <p className="notice">
        Whether a document needs notarization depends on the receiving party and the law.
      </p>
      {matches.length > 0 ? (
        <ul id={listId} className="document-matches" role="listbox" aria-label="Matching documents">
          {matches.map((name) => (
            <li key={name}>
              <button
                type="button"
                role="option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onChange(name);
                  setOpen(false);
                }}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
