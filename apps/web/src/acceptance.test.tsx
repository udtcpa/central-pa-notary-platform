import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BookingApp } from './booking/BookingApp';
import { buildPreviewBody, emptyDraft } from './booking/draft';
import { DOCUMENT_NAMES } from './documents/names';
import { NOTARIAL_ACTS } from './booking/choices';
import { AdminApp } from './admin/AdminApp';
import {
  meetupOver991,
  meetupTier990,
  protestElectronicQuote,
  scanningQuote,
  waitingQuote,
} from '@central-pa-notary/api-client/fixtures';
import { QuoteLineItems } from '@central-pa-notary/domain-ui';
import { ALTOONA_16602, isPennsylvaniaSuggestion, searchBoxOptions } from './maps/pennsylvania';
import { mapboxTokenFromConfig, mapsProvider } from './maps/provider';
import { isWrongHost } from './shared/host';

function renderBooking(path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <BookingApp />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('section 23 client flows', () => {
  it('completes a simple mobile request without confirmation language', async () => {
    const siteKeys: string[] = [];
    window.turnstile = {
      render(_element, options) {
        siteKeys.push(options.sitekey);
        options.callback('widget-token');
        return 'widget-1';
      },
      reset() {
        return undefined;
      },
      remove() {
        return undefined;
      },
    };
    const user = userEvent.setup();
    renderBooking('/');
    const mobile = await screen.findByRole('button', { name: /Mobile Notary/ });
    await user.click(mobile);
    await user.click(await screen.findByRole('button', { name: /ASAP/ }));
    await user.type(screen.getByLabelText('Address'), '100 Main St, Altoona, PA');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.type(screen.getByLabelText('Document'), 'Quitclaim');
    await user.click(await screen.findByRole('option', { name: 'Quitclaim Deed' }));
    await user.click(
      within(screen.getByRole('group', { name: 'Notarial acts' })).getByRole('button', {
        name: 'Acknowledgment',
      }),
    );
    expect(screen.queryByRole('button', { name: 'Signer 1' })).not.toBeInTheDocument();
    expect(await screen.findByText(/Estimate \(preliminary\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'See your estimate' }));
    expect(await screen.findByRole('heading', { name: 'Price estimate' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Book' }));
    await user.type(screen.getByLabelText('Full legal name'), 'Ada Lovelace');
    await user.type(screen.getByLabelText('Mobile phone'), '8145550100');
    await user.type(screen.getByLabelText('Email'), 'ada@example.com');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.getByRole('checkbox', { name: /I accept this estimate/ }));
    await user.type(screen.getByLabelText('Full legal name'), 'Ada Lovelace');
    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByRole('heading', { name: 'Request received' })).toBeInTheDocument();
    expect(siteKeys).toEqual(['1x00000000000000000000AA']);
    expect(screen.getByText('This is not a confirmed appointment.')).toBeInTheDocument();
    expect(screen.getByText(/CPN-1001/)).toBeInTheDocument();
    expect(screen.getByText(/Save this link/)).toBeInTheDocument();
  });

  it('offers all four services and the Ultimate Detailing sentence without shop hours', async () => {
    renderBooking('/');
    expect(await screen.findByRole('button', { name: /Local Public Meetup/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remote Online Notarization/ })).toBeInTheDocument();
    expect(screen.getByText(/not a public walk-in notary office/)).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/9 AM/);
    expect(document.body.textContent ?? '').not.toMatch(/Monday/);
  });

  it('reads the Mapbox public token from config and stubs the address field when it is missing', () => {
    expect(mapboxTokenFromConfig(null)).toBeNull();
    expect(mapboxTokenFromConfig({})).toBeNull();
    expect(mapboxTokenFromConfig({ mapbox_public_token: '  ' })).toBeNull();
    expect(mapboxTokenFromConfig({ mapbox_public_token: ' pk.example ' })).toBe('pk.example');
    expect(mapsProvider(null)).toEqual({ name: 'stub', token: null });
    expect(mapsProvider('pk.example')).toEqual({ name: 'mapbox', token: 'pk.example' });
    expect(searchBoxOptions().proximity).toEqual(ALTOONA_16602);
    expect(searchBoxOptions().bbox).toEqual([-80.5199, 39.7198, -74.6895, 42.2698]);
    expect(ALTOONA_16602.lng).toBeLessThan(-78);
    expect(ALTOONA_16602.lat).toBeGreaterThan(40);
    expect(ALTOONA_16602.lat).toBeLessThan(41);
    expect(
      isPennsylvaniaSuggestion({
        context: { region: { region_code: 'PA' }, postcode: { name: '16602' } },
      }),
    ).toBe(true);
    expect(
      isPennsylvaniaSuggestion({
        full_address: '1 Main St, Philadelphia, Pennsylvania 19103',
      }),
    ).toBe(true);
    expect(
      isPennsylvaniaSuggestion({
        context: { region: { region_code: 'OH' }, postcode: { name: '43215' } },
      }),
    ).toBe(false);
    expect(
      isPennsylvaniaSuggestion({
        context: { region: { region_code: 'PA' }, postcode: { name: '10001' } },
      }),
    ).toBe(false);
  });

  it('searches document names once each and still lists every notarial act', async () => {
    expect(new Set(DOCUMENT_NAMES).size).toBe(DOCUMENT_NAMES.length);
    expect(DOCUMENT_NAMES).toContain('Quitclaim Deed');
    expect(DOCUMENT_NAMES).toContain('General Durable Power of Attorney');
    expect(DOCUMENT_NAMES).not.toContain('Powers of Attorney and Authorizations');
    for (const act of NOTARIAL_ACTS) {
      expect(DOCUMENT_NAMES).not.toContain(act.label);
    }
    const user = userEvent.setup();
    renderBooking('/');
    await user.click(await screen.findByRole('button', { name: /Mobile Notary/ }));
    await user.click(await screen.findByRole('button', { name: /ASAP/ }));
    await user.type(screen.getByLabelText('Address'), '100 Main St, Altoona, PA');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(
      screen.getByText(
        'Whether a document needs notarization depends on the receiving party and the law.',
      ),
    ).toBeInTheDocument();
    const acts = screen.getByRole('group', { name: 'Notarial acts' });
    for (const act of NOTARIAL_ACTS) {
      expect(within(acts).getByRole('button', { name: act.label })).toBeInTheDocument();
    }
    expect(within(acts).queryByRole('button', { name: 'Not sure' })).not.toBeInTheDocument();
    expect(
      within(acts).queryByRole('button', { name: 'Administering oath or affirmation' }),
    ).not.toBeInTheDocument();
    expect(
      within(acts).queryByRole('button', { name: 'Protest of negotiable instrument' }),
    ).not.toBeInTheDocument();
    expect(
      within(acts)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(NOTARIAL_ACTS.map((act) => act.label));
    await user.click(within(acts).getByRole('button', { name: 'Acknowledgment' }));
    expect(screen.queryByText('Applies to')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer 1' })).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('How many people need to sign?'));
    await user.type(screen.getByLabelText('How many people need to sign?'), '2');
    expect(screen.getByRole('button', { name: 'Signer 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Signer 2' })).toBeInTheDocument();
    const quantity = screen.getByLabelText('Acknowledgment quantity');
    await user.clear(quantity);
    await user.type(quantity, '2');
    await user.type(screen.getByLabelText('Document'), 'Homemade note');
    expect(screen.getByLabelText('Document')).toHaveValue('Homemade note');
    const body = buildPreviewBody(
      {
        ...emptyDraft(),
        service_type: 'mobile',
        document_description: 'Homemade note',
        acts: ['acknowledgment', 'verification_on_oath', 'witness_signature', 'certified_copy'],
        act_quantities: {
          acknowledgment: 2,
          verification_on_oath: 3,
          witness_signature: 4,
          certified_copy: 5,
        },
        act_signers: {
          acknowledgment: [1],
          verification_on_oath: [1, 2],
          witness_signature: [2],
          certified_copy: [1],
        },
        signers: 2,
      },
      '',
    );
    expect(body.quote_input.documents_count).toBe(1);
    expect(body.quote_input.acts).toEqual({
      kind: 'known',
      acts: [
        {
          act_type: 'acknowledgment',
          document_ref: 'Signer 1',
          certificates: [{ individuals: 1 }, { individuals: 1 }],
        },
        {
          act_type: 'verification_on_oath',
          document_ref: 'Signer 1, Signer 2',
          individuals: 3,
        },
        { act_type: 'witness_signature', document_ref: 'Signer 2', signatures: 4 },
        { act_type: 'certified_copy', document_ref: 'Signer 1', copies: 5 },
      ],
    });
    expect(JSON.stringify(body)).not.toMatch(/amount_cents|unit_rate|oath_affirmation|protest/);
    const solo = buildPreviewBody(
      {
        ...emptyDraft(),
        service_type: 'mobile',
        document_description: 'Homemade note',
        acts: ['acknowledgment'],
        signers: 1,
      },
      '',
    );
    expect(solo.quote_input.acts).toEqual({
      kind: 'known',
      acts: [
        {
          act_type: 'acknowledgment',
          document_ref: 'Signer 1',
          certificates: [{ individuals: 1 }],
        },
      ],
    });
  });

  it('does not offer already being at the location', async () => {
    const user = userEvent.setup();
    renderBooking('/');
    await user.click(await screen.findByRole('button', { name: /Mobile Notary/ }));
    expect(await screen.findByRole('button', { name: /ASAP/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Already at the Requested Location/ }),
    ).not.toBeInTheDocument();
  });

  it('shows the approved server amounts for the meetup jump, scanning, waiting, and one protest e-fee', () => {
    const travel = meetupOver991.line_items
      .filter((line) => line.category === 'C')
      .reduce((sum, line) => sum + (line.amount_cents ?? 0), 0);
    expect(travel).toBe(5253);
    expect(meetupTier990.line_items.find((line) => line.code === 'meetup_tier')?.amount_cents).toBe(
      4000,
    );
    expect(scanningQuote.line_items.find((line) => line.code === 'scanning')?.amount_cents).toBe(
      1000,
    );
    expect(waitingQuote.line_items.find((line) => line.code === 'waiting')?.amount_cents).toBe(
      1500,
    );
    expect(protestElectronicQuote.line_items.find((line) => line.code === 'efee')).toMatchObject({
      quantity: 1,
      amount_cents: 2000,
    });
    render(
      <QuoteLineItems
        lineItems={meetupOver991.line_items}
        subtotals={meetupOver991.subtotals}
        totalCents={meetupOver991.total_cents}
        isProvisional={false}
      />,
    );
    expect(screen.getByText('$7.53')).toBeInTheDocument();
    expect(screen.getByText('$45.00')).toBeInTheDocument();
  });

  it('shows not-found on the wrong host', () => {
    expect(isWrongHost('booking', 'app.centralpanotary.com')).toBe(true);
    expect(isWrongHost('admin', 'book.centralpanotary.com')).toBe(true);
    expect(isWrongHost('booking', 'localhost')).toBe(false);
  });
});

describe('admin shell', () => {
  it('lists requests and can open Busy Detailing', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminApp />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Busy Detailing' }));
    expect(await screen.findByText(/keeps accepting requests/)).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Incoming Requests' }));
    expect(await screen.findByRole('link', { name: /CPN-1001/ })).toBeInTheDocument();
  });
});
