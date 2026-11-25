import type { Schemas } from './public';
import { api } from './http';

export const portalApi = {
  openSession: (body: { request_id: string; token: string }) =>
    api.POST('/api/portal/session', { body }),
  signOut: () => api.DELETE('/api/portal/session'),
  request: (requestId: string) =>
    api.GET('/api/portal/requests/{request_id}', { params: { path: { request_id: requestId } } }),
  quotes: (requestId: string) =>
    api.GET('/api/portal/requests/{request_id}/quotes', {
      params: { path: { request_id: requestId } },
    }),
  acceptQuote: (
    quoteId: string,
    versionNumber: number,
    body: Schemas['SignatureInput'],
    idempotencyKey: string,
  ) =>
    api.POST('/api/portal/quotes/{quote_id}/versions/{version_number}/accept', {
      params: {
        path: { quote_id: quoteId, version_number: versionNumber },
        header: { 'Idempotency-Key': idempotencyKey },
      },
      body,
    }),
  declineQuote: (quoteId: string, versionNumber: number, idempotencyKey: string, reason?: string) =>
    api.POST('/api/portal/quotes/{quote_id}/versions/{version_number}/decline', {
      params: {
        path: { quote_id: quoteId, version_number: versionNumber },
        header: { 'Idempotency-Key': idempotencyKey },
      },
      body: reason ? { reason } : {},
    }),
  changeRequest: (
    requestId: string,
    body: { kind: 'reschedule' | 'cancel' | 'other'; details: string; preferred_start_at?: string },
    idempotencyKey: string,
  ) =>
    api.POST('/api/portal/requests/{request_id}/change-requests', {
      params: { path: { request_id: requestId }, header: { 'Idempotency-Key': idempotencyKey } },
      body,
    }),
  invoices: (requestId: string) =>
    api.GET('/api/portal/requests/{request_id}/invoices', {
      params: { path: { request_id: requestId } },
    }),
  invoice: (invoiceId: string) =>
    api.GET('/api/portal/invoices/{invoice_id}', { params: { path: { invoice_id: invoiceId } } }),
  receipts: (requestId: string) =>
    api.GET('/api/portal/requests/{request_id}/receipts', {
      params: { path: { request_id: requestId } },
    }),
  receipt: (receiptId: string) =>
    api.GET('/api/portal/receipts/{receipt_id}', { params: { path: { receipt_id: receiptId } } }),
  paymentMethods: () => api.GET('/api/portal/payment-methods'),
  respondProposal: (
    requestId: string,
    proposalId: string,
    body: { response: 'accept' | 'decline'; note?: string },
    idempotencyKey: string,
  ) =>
    api.POST('/api/portal/requests/{request_id}/proposals/{proposal_id}/respond', {
      params: {
        path: { request_id: requestId, proposal_id: proposalId },
        header: { 'Idempotency-Key': idempotencyKey },
      },
      body,
    }),
};

export { api as portalClient };
