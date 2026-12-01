import type { Schemas } from './public';
import { api } from './http';

const key = (idempotencyKey: string) => ({ header: { 'Idempotency-Key': idempotencyKey } });

export const adminApi = {
  me: () => api.GET('/api/admin/me'),
  requests: (query?: Record<string, string | number | boolean | undefined>) =>
    api.GET('/api/admin/requests', { params: { query } }),
  request: (requestId: string) =>
    api.GET('/api/admin/requests/{request_id}', { params: { path: { request_id: requestId } } }),
  feasibility: (requestId: string) =>
    api.GET('/api/admin/requests/{request_id}/feasibility', {
      params: { path: { request_id: requestId } },
    }),
  action: (requestId: string, body: Schemas['AdminAction'], idempotencyKey: string) =>
    api.POST('/api/admin/requests/{request_id}/actions', {
      params: { path: { request_id: requestId }, ...key(idempotencyKey) },
      body,
    }),
  portalLink: (requestId: string, body: { revoke_existing?: boolean; send_email?: boolean }) =>
    api.POST('/api/admin/requests/{request_id}/portal-link', {
      params: { path: { request_id: requestId } },
      body,
    }),
  resendAcknowledgment: (requestId: string, idempotencyKey: string) =>
    api.POST('/api/admin/requests/{request_id}/resend-acknowledgment', {
      params: { path: { request_id: requestId }, ...key(idempotencyKey) },
    }),
  availability: () => api.GET('/api/admin/availability'),
  setAvailability: (body: {
    mode: 'available' | 'busy' | 'busy_detailing' | 'reviewing_requests' | 'unavailable' | 'custom';
    custom_label?: string;
  }) => api.PUT('/api/admin/availability', { body }),
  quotes: () => api.GET('/api/admin/quotes'),
  quote: (quoteId: string) =>
    api.GET('/api/admin/quotes/{quote_id}', { params: { path: { quote_id: quoteId } } }),
  previewRevision: (quoteId: string, body: Schemas['AdminQuoteEdit']) =>
    api.POST('/api/admin/quotes/{quote_id}/versions/preview', {
      params: { path: { quote_id: quoteId } },
      body,
    }),
  calendar: (from: string, to: string) =>
    api.GET('/api/admin/calendar', { params: { query: { from, to } } }),
  invoices: () => api.GET('/api/admin/invoices'),
  invoice: (invoiceId: string) =>
    api.GET('/api/admin/invoices/{invoice_id}', { params: { path: { invoice_id: invoiceId } } }),
  recordPayment: (body: Record<string, unknown>, idempotencyKey: string) =>
    api.POST('/api/admin/payments', {
      params: key(idempotencyKey),
      body: body as never,
    }),
  receipts: () => api.GET('/api/admin/receipts'),
  pricing: () => api.GET('/api/admin/pricing-settings'),
  paymentMethods: () => api.GET('/api/admin/settings/payment-methods'),
  savePaymentMethods: (body: { payment_methods: Schemas['PaymentMethod'][] }) =>
    api.PUT('/api/admin/settings/payment-methods', { body }),
  qrCodes: () => api.GET('/api/admin/qr-codes'),
  alarm: () => api.GET('/api/admin/settings/alarm'),
  saveAlarm: (body: Record<string, unknown>) =>
    api.PUT('/api/admin/settings/alarm', { body: body as never }),
  featureFlags: () => api.GET('/api/admin/settings/feature-flags'),
  exports: () => api.POST('/api/admin/exports', { body: { format: 'json' } }),
  backups: () => api.GET('/api/admin/backups'),
  checklist: (requestId: string, body: Record<string, unknown>) =>
    api.PUT('/api/admin/requests/{request_id}/checklist', {
      params: { path: { request_id: requestId } },
      body: body as never,
    }),
  outcome: (requestId: string, body: Record<string, unknown>) =>
    api.PUT('/api/admin/requests/{request_id}/outcome', {
      params: { path: { request_id: requestId } },
      body: body as never,
    }),
};

export { api as adminClient };
