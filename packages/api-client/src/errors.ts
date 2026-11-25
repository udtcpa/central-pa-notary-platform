export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    request_id?: string;
  };
}

export interface MappedApiError {
  code: string;
  message: string;
  userMessage: string;
  requestId?: string;
  retryAfterSeconds?: number;
  redirectTo?: string;
}

const USER_MESSAGES: Record<string, string> = {
  rate_limited: 'Please wait',
  link_expired: 'This link has expired.',
  not_found: 'That page is not available.',
  turnstile_failed: 'Verification failed. Please try again.',
  quote_stale: 'The estimate changed. Review it before submitting again.',
  illegal_transition: 'That action is not available right now.',
  immutable_record: 'This record can no longer be changed.',
  statutory_cap_exceeded: 'That amount is above the statutory maximum.',
  forbidden: "You don't have permission to do that.",
  unauthenticated: 'Your session expired. Reload to sign in again.',
  bad_request: 'Something in the request needs to be corrected.',
  validation_failed: 'Some of the information needs to be corrected.',
  conflict: 'That change conflicts with another record.',
  idempotency_key_reuse: 'This action was already sent with different details.',
  maps_unavailable: 'Address search is unavailable. Enter the address yourself.',
  payee_handle_looks_like_account: 'That value looks like an account number and was not saved.',
  internal: 'Something went wrong. Use the support reference if you contact us.',
};

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (!value || typeof value !== 'object' || !('error' in value)) return false;
  const error = (value as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  const message = (error as { message?: unknown }).message;
  return typeof code === 'string' && typeof message === 'string';
}

export function mapApiError(body: unknown, retryAfterHeader?: string | null): MappedApiError {
  const parsed = isApiErrorBody(body)
    ? body.error
    : { code: 'internal', message: 'Request failed' };
  const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : undefined;
  const userMessage = USER_MESSAGES[parsed.code] ?? parsed.message;
  return {
    code: parsed.code,
    message: parsed.message,
    userMessage: parsed.code === 'rate_limited' ? 'Please wait' : userMessage,
    requestId: parsed.request_id,
    retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
    redirectTo: parsed.code === 'link_expired' ? '/r/expired' : undefined,
  };
}
