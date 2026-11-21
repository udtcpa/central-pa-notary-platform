/**
 * PDF layouts for invoices, receipts, quotes, and QR signs.
 * Frontend owns this package. Layouts are pure TypeScript and DOM-free (pdf-lib).
 * The Worker renderer imports these functions. There is no implementation here yet.
 */

export interface PaymentMethodLine {
  code: string;
  label: string;
  enabled: boolean;
  instructions: string | null;
  sort_order: number;
}

export interface InvoicePdfInput {
  invoice_number_display: string;
  bill_to_name: string;
  total_cents: number;
  accepted_payment_methods: PaymentMethodLine[];
}

export interface ReceiptPdfInput {
  receipt_number_display: string;
  amount_cents: number;
  accepted_payment_methods: PaymentMethodLine[];
}

export declare function renderInvoicePdf(input: InvoicePdfInput): Promise<Uint8Array>;

export declare function renderReceiptPdf(input: ReceiptPdfInput): Promise<Uint8Array>;
