import createClient, { type Client } from 'openapi-fetch';
import type { paths } from './generated/schema';

export type ApiClient = Client<paths>;

export function createApiClient(fetchImpl?: typeof fetch): ApiClient {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1';
  return createClient<paths>({
    baseUrl: origin,
    fetch:
      fetchImpl ??
      ((input: RequestInfo | URL, init?: RequestInit) =>
        globalThis.fetch(input, { ...init, credentials: 'include' })),
  });
}

export const api = createApiClient();
