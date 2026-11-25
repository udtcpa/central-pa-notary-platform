import { describe, expect, it } from 'vitest';
import { idempotencyKey } from './idempotency';
import { mapApiError } from './errors';

describe('idempotency and errors', () => {
  it('reuses a key until the body changes', () => {
    const first = idempotencyKey('intent', { a: 1 });
    const retry = idempotencyKey('intent', { a: 1 });
    const changed = idempotencyKey('intent', { a: 2 });
    expect(first).toBe(retry);
    expect(first).not.toBe(changed);
    expect(first.length).toBeGreaterThanOrEqual(16);
  });

  it('maps contract errors without confirming that a record exists', () => {
    expect(
      mapApiError({ error: { code: 'rate_limited', message: 'slow', request_id: 'ray' } }, '12')
        .userMessage,
    ).toBe('Please wait');
    expect(
      mapApiError({ error: { code: 'not_found', message: 'missing request 1' } }).userMessage,
    ).toBe('That page is not available.');
    expect(mapApiError({ error: { code: 'link_expired', message: 'gone' } }).redirectTo).toBe(
      '/r/expired',
    );
    expect(
      mapApiError({ error: { code: 'unauthenticated', message: 'no' } }).userMessage,
    ).toContain('session expired');
  });
});
