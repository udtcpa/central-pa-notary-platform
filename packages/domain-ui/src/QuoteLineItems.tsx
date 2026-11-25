import { ESTIMATE } from '@central-pa-notary/copy';
import { formatCents } from './format';

export interface QuoteLine {
  line_key: string;
  category: 'A' | 'B' | 'C' | 'D' | 'E';
  description: string;
  amount_cents: number | null;
  is_pending: boolean;
  pending_reason?: string | null;
  sort_order: number;
}

export interface QuoteSubtotals {
  subtotal_statutory_cents: number;
  subtotal_electronic_cents: number;
  subtotal_travel_coordination_cents: number;
  subtotal_optional_services_cents: number;
  subtotal_discounts_cents: number;
}

const GROUPS = [
  ['A', 'Statutory notarial fees', 'subtotal_statutory_cents'],
  ['B', 'Electronic notarization', 'subtotal_electronic_cents'],
  ['C', 'Travel and coordination', 'subtotal_travel_coordination_cents'],
  ['D', 'Printing and other services', 'subtotal_optional_services_cents'],
  ['E', 'Discounts and adjustments', 'subtotal_discounts_cents'],
] as const;

export function QuoteLineItems({
  lineItems,
  subtotals,
  totalCents,
  isProvisional,
  pendingMessages = [],
  reviewed = false,
}: {
  lineItems: QuoteLine[];
  subtotals: QuoteSubtotals;
  totalCents: number;
  isProvisional: boolean;
  pendingMessages?: string[];
  reviewed?: boolean;
}) {
  const totalLabel = isProvisional
    ? ESTIMATE.knownSoFar
    : reviewed
      ? 'Estimate'
      : ESTIMATE.preliminary;
  return (
    <div>
      {GROUPS.map(([category, title, key]) => {
        const rows = lineItems.filter((line) => line.category === category);
        if (rows.length === 0) return null;
        return (
          <section key={category} aria-label={title}>
            <h3>
              {category}. {title}
            </h3>
            <table className="cpn-table">
              <tbody>
                {rows.map((line) => (
                  <tr key={line.line_key}>
                    <td>{line.description}</td>
                    <td>
                      {line.is_pending || line.amount_cents === null
                        ? (line.pending_reason ?? 'Pending')
                        : formatCents(line.amount_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>Subtotal {formatCents(subtotals[key])}</p>
          </section>
        );
      })}
      <p aria-live="polite">
        <strong>
          {totalLabel}: {formatCents(totalCents)}
        </strong>
      </p>
      {isProvisional ? pendingMessages.map((message) => <p key={message}>{message}</p>) : null}
    </div>
  );
}
