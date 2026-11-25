export interface PaymentMethodRow {
  code: string;
  label: string;
  enabled: boolean;
  instructions: string | null;
  payee_handle?: string | null;
  sort_order: number;
}

const SEND_TO = new Set(['zelle', 'venmo', 'cash_app', 'paypal', 'x_money']);

function handleLabel(code: string): string {
  if (SEND_TO.has(code)) return 'Send to';
  if (code === 'check') return 'Make checks payable to';
  return 'Pay to';
}

export function PaymentMethodsList({ methods }: { methods: PaymentMethodRow[] }) {
  const rows = methods
    .filter((method) => method.enabled)
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order);
  return (
    <ul>
      {rows.map((method) => {
        const handle = method.payee_handle?.trim() ?? '';
        const instructions = method.instructions?.trim() ?? '';
        return (
          <li key={method.code}>
            <span>{method.label}</span>
            {handle ? (
              <span>
                {' '}
                {handleLabel(method.code)} {handle}
              </span>
            ) : null}
            {instructions ? <span> {instructions}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
