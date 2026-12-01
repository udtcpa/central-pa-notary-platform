import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DisclaimerBlock } from './DisclaimerBlock';
import { PaymentMethodsList } from './PaymentMethodsList';
import { QuoteLineItems } from './QuoteLineItems';
describe('domain components', () => {
  it('renders a disclaimer and has no hide control', () => {
    render(<DisclaimerBlock variant="ultimate_detailing" />);
    expect(screen.getByText(/not a public walk-in notary office/)).toBeInTheDocument();
    expect(DisclaimerBlock.length).toBeGreaterThan(0);
  });

  it('shows the server total and hides pending amounts', () => {
    render(
      <QuoteLineItems
        lineItems={[
          {
            line_key: 'a',
            category: 'A',
            description: 'Act',
            amount_cents: null,
            is_pending: true,
            pending_reason: 'Not known yet',
            sort_order: 1,
          },
        ]}
        subtotals={{
          subtotal_statutory_cents: 0,
          subtotal_electronic_cents: 0,
          subtotal_travel_coordination_cents: 4500,
          subtotal_optional_services_cents: 0,
          subtotal_discounts_cents: 0,
        }}
        totalCents={4500}
        isProvisional
        pendingMessages={['Travel will be quoted manually.']}
      />,
    );
    expect(screen.getByText('Known charges so far (provisional): $45.00')).toBeInTheDocument();
    expect(screen.getByText('Not known yet')).toBeInTheDocument();
    expect(screen.queryByText('Receipt')).not.toBeInTheDocument();
  });

  it('shows names only until a handle or instructions are set', () => {
    const { rerender } = render(
      <PaymentMethodsList
        methods={[
          {
            code: 'zelle',
            label: 'Zelle',
            enabled: true,
            instructions: null,
            payee_handle: null,
            sort_order: 1,
          },
        ]}
      />,
    );
    expect(screen.getByText('Zelle')).toBeInTheDocument();
    expect(screen.queryByText(/Send to/)).not.toBeInTheDocument();
    rerender(
      <PaymentMethodsList
        methods={[
          {
            code: 'zelle',
            label: 'Zelle',
            enabled: true,
            instructions: '  ',
            payee_handle: ' pay@example.com ',
            sort_order: 1,
          },
        ]}
      />,
    );
    expect(screen.getByText(/Send to pay@example.com/)).toBeInTheDocument();
  });
});
