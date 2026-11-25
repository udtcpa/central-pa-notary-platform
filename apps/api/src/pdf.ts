/**
 * Backend wire-up for PDF rendering.
 * Frontend owns the layouts in @central-pa-notary/print. The Worker calls them
 * when an invoice, receipt, or quote PDF is issued. Not invoked by the health route.
 */
export type { InvoicePdfInput, ReceiptPdfInput } from '@central-pa-notary/print';
