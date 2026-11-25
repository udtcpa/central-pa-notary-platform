import { Component, type ReactNode } from 'react';
import { mapApiError, type MappedApiError } from '@central-pa-notary/api-client/errors';

export function ApiErrorNotice({ error, response }: { error: unknown; response?: Response }) {
  const mapped: MappedApiError = mapApiError(
    error && typeof error === 'object' && 'error' in (error as object)
      ? error
      : { error: { code: 'internal', message: 'Request failed' } },
    response?.headers.get('Retry-After'),
  );
  const body = isEnvelope(error) ? error : undefined;
  const view = body ? mapApiError(body, response?.headers.get('Retry-After')) : mapped;
  return (
    <div className="error" role="alert">
      <p>{view.userMessage}</p>
      {view.code === 'rate_limited' && view.retryAfterSeconds ? (
        <p>Please wait {view.retryAfterSeconds} seconds.</p>
      ) : null}
      {view.requestId ? <p>Support reference: {view.requestId}</p> : null}
    </div>
  );
}

function isEnvelope(
  value: unknown,
): value is { error: { code: string; message: string; request_id?: string } } {
  return Boolean(value && typeof value === 'object' && 'error' in value);
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (this.state.failed) return <p role="alert">Something went wrong. Reload this page.</p>;
    return this.props.children;
  }
}
