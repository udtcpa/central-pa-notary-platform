import { useState } from 'react';
import { Button } from '@central-pa-notary/ui';
import { formatCents, formatDateTimeNewYork } from './format';

export function MoneyText({ cents }: { cents: number }) {
  return <span>{formatCents(cents)}</span>;
}

export function DateTimeText({ iso }: { iso: string }) {
  return <time dateTime={iso}>{formatDateTimeNewYork(iso)}</time>;
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement('textarea');
      area.value = value;
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
  }
  return (
    <div>
      <span>{label}</span>
      <input readOnly value={value} aria-label={label} />
      <Button type="button" onClick={() => void copy()}>
        Copy
      </Button>
      {copied ? <span role="status">Copied</span> : null}
    </div>
  );
}
