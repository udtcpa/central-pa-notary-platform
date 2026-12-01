import type { components } from './generated/schema';
import { api } from './http';

export type Schemas = components['schemas'];

export const publicApi = {
  config: () => api.GET('/api/public/config'),
  preview: (body: {
    service_type: Schemas['ServiceType'];
    location?: Schemas['LocationInput'];
    timing?: Schemas['TimingInput'];
    quote_input: Schemas['QuoteInput'];
  }) => api.POST('/api/public/quotes/preview', { body }),
  submit: (body: Schemas['RequestSubmit'], idempotencyKey: string) =>
    api.POST('/api/public/requests', {
      body,
      params: { header: { 'Idempotency-Key': idempotencyKey } },
    }),
  agreement: (agreementVersionId: string) =>
    api.GET('/api/public/agreements/{agreement_version_id}', {
      params: { path: { agreement_version_id: agreementVersionId } },
    }),
};

export { api as publicClient };
