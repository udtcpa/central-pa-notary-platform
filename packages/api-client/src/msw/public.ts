import { http, HttpResponse } from 'msw';
import {
  config,
  meetupOver991,
  mobileQuote,
  mobileQuoteTwoSigners,
  provisionalQuote,
  submitResult,
  submitResultQueued,
  ultimateDetailingQuote,
} from '../fixtures';

const seen = new Map<string, typeof submitResult | typeof submitResultQueued>();

export function resetPublicMocks() {
  seen.clear();
}

export const publicHandlers = [
  http.get('/api/public/config', ({ request }) => {
    const key = new URL(request.url).searchParams.get('maps') === 'set' ? 'pk.example' : null;
    return HttpResponse.json(config(key));
  }),
  http.post('/api/public/quotes/preview', async ({ request }) => {
    const body = (await request.json()) as {
      service_type?: string;
      quote_input?: { acts?: { kind?: string }; signers_expected?: number | null };
    };
    if (body.quote_input?.acts?.kind === 'not_sure') return HttpResponse.json(provisionalQuote);
    if (body.service_type === 'ultimate_detailing')
      return HttpResponse.json(ultimateDetailingQuote);
    if (body.service_type === 'public_meetup') return HttpResponse.json(meetupOver991);
    if (body.quote_input?.signers_expected === 2) return HttpResponse.json(mobileQuoteTwoSigners);
    return HttpResponse.json(mobileQuote);
  }),
  http.post('/api/public/requests', async ({ request }) => {
    const idem = request.headers.get('Idempotency-Key') ?? '';
    const queued = new URL(request.url).searchParams.get('email') === 'queued';
    const existing = seen.get(idem);
    if (existing) return HttpResponse.json(existing, { status: 201 });
    const created = queued ? submitResultQueued : submitResult;
    seen.set(idem, created);
    return HttpResponse.json(created, { status: 201 });
  }),
  http.get('/api/public/agreements/:id', () => HttpResponse.json(config(null).agreement)),
];
