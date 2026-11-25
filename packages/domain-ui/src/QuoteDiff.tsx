import { formatCents } from './format';

export interface QuoteChange {
  kind: string;
  description: string;
  is_material: boolean;
  before?: string | null;
  after?: string | null;
  amount_before_cents?: number | null;
  amount_after_cents?: number | null;
}

export function QuoteDiff({
  changes,
  previousTotalCents,
  revisedTotalCents,
  revisionReason,
  isMaterial,
  requiresCustomerAcceptance,
}: {
  changes: QuoteChange[];
  previousTotalCents: number | null;
  revisedTotalCents: number | null;
  revisionReason?: string | null;
  isMaterial: boolean;
  requiresCustomerAcceptance: boolean;
}) {
  const decision = requiresCustomerAcceptance
    ? 'Customer must accept this revision'
    : isMaterial
      ? 'Customer must accept this revision'
      : 'Reduction: the customer will be notified, no acceptance needed';
  return (
    <section aria-label="Quote changes">
      <p>{decision}</p>
      {revisionReason ? <p>{revisionReason}</p> : null}
      <ul>
        {changes.map((change) => (
          <li key={`${change.kind}-${change.description}`}>
            {change.description}
            {change.is_material ? ' (material)' : ''}
          </li>
        ))}
      </ul>
      <p>
        Previous total {previousTotalCents === null ? '—' : formatCents(previousTotalCents)} → new
        total {revisedTotalCents === null ? '—' : formatCents(revisedTotalCents)}
      </p>
    </section>
  );
}
