import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BookingApp } from './booking/BookingApp';
import { buildPreviewBody, emptyDraft } from './booking/draft';
import { AdminApp } from './admin/AdminApp';
import {
  meetupOver991,
  meetupTier990,
  protestElectronicQuote,
  scanningQuote,
  waitingQuote,
} from '@central-pa-notary/api-client/fixtures';
import { QuoteLineItems } from '@central-pa-notary/domain-ui';
import { ALTOONA_16602, searchBoxOptions } from './maps/MapboxAddress';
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
    const documents = screen.getByRole('group', { name: 'Documents' });
    await user.click(within(documents).getByRole('button', { name: 'Acknowledgment' }));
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
    expect(ALTOONA_16602.lng).toBeLessThan(-78);
    expect(ALTOONA_16602.lat).toBeGreaterThan(40);
    expect(ALTOONA_16602.lat).toBeLessThan(41);
  });

  it('lists spec documents and every notarial act, and sends those acts without a client price', async () => {
    const user = userEvent.setup();
    renderBooking('/');
    await user.click(await screen.findByRole('button', { name: /Mobile Notary/ }));
    await user.click(await screen.findByRole('button', { name: /ASAP/ }));
    await user.type(screen.getByLabelText('Address'), '100 Main St, Altoona, PA');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const documents = screen.getByRole('group', { name: 'Documents' });
    const acts = screen.getByRole('group', { name: 'Notarial acts' });
    for (const name of [
      'Acknowledgment',
      'Oath or affirmation',
      'Verification on oath or affirmation',
      'Witnessing or attesting signature',
      'Certified copy or deposition',
      'Protest of negotiable instrument',
      'Title notarization',
      'Something else',
    ]) {
      expect(within(documents).getByRole('button', { name })).toBeInTheDocument();
    }
    for (const name of [
      'Acknowledgment',
      'Administering oath or affirmation',
      'Verification on oath or affirmation',
      'Witnessing or attesting signature',
      'Certifying or attesting copy or deposition',
      'Protest of negotiable instrument',
      'Not sure',
    ]) {
      expect(within(acts).getByRole('button', { name })).toBeInTheDocument();
    }
    await user.click(within(documents).getByRole('button', { name: 'Something else' }));
    await user.type(screen.getByLabelText('Describe the document'), 'School permission form');
    await user.click(
      within(acts).getByRole('button', { name: 'Administering oath or affirmation' }),
    );
    const body = buildPreviewBody(
      {
        ...emptyDraft(),
        service_type: 'mobile',
        documents: ['title_notarization', 'custom', 'oath_affirmation'],
        custom_document: 'School permission form',
        acts: ['oath_affirmation', 'verification_on_oath'],
        signers: 2,
      },
      '',
    );
    expect(body.quote_input.documents_count).toBe(3);
    expect(body.quote_input.acts).toEqual({
      kind: 'known',
      acts: [
        { act_type: 'oath_affirmation', individuals: 2 },
        { act_type: 'verification_on_oath', individuals: 2 },
      ],
    });
    expect(JSON.stringify(body)).not.toMatch(/amount_cents|unit_rate/);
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
