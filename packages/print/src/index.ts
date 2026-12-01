/**
 * PDF layouts for invoices, receipts, quotes, and QR signs.
 * Frontend owns this package. Layouts are pure TypeScript and DOM-free (pdf-lib).
 * The Worker renderer imports these functions.
 */
import { renderQrSignPdf, renderSimplePdf } from './pdf.ts';

export interface PaymentMethodLine {
  code: string;
  label: string;
  enabled: boolean;
  instructions: string | null;
  payee_handle: string | null;
  sort_order: number;
}

/** Text for one method in the invoice or receipt PDF payment-methods block. */
export function paymentMethodPdfLine(method: PaymentMethodLine): string {
  const lines = [method.label];
  if (method.payee_handle) lines.push(method.payee_handle);
  if (method.instructions) lines.push(method.instructions);
  return lines.join('\n');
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

export async function renderInvoicePdf(input: InvoicePdfInput): Promise<Uint8Array> {
  const methods = input.accepted_payment_methods.map((method) => paymentMethodPdfLine(method));
  return renderSimplePdf(`Invoice ${input.invoice_number_display}`, [
    'Invoice',
    `Invoice number ${input.invoice_number_display}`,
    `Customer ${input.bill_to_name}`,
    `Total ${cents(input.total_cents)}`,
    'Accepted payment methods',
    methods.join('\n') || 'Names only',
  ]);
}

export async function renderReceiptPdf(input: ReceiptPdfInput): Promise<Uint8Array> {
  const methods = input.accepted_payment_methods.map((method) => paymentMethodPdfLine(method));
  return renderSimplePdf(`Receipt ${input.receipt_number_display}`, [
    'Receipt',
    `Receipt number ${input.receipt_number_display}`,
    `Amount ${cents(input.amount_cents)}`,
    'Accepted payment methods',
    methods.join('\n'),
  ]);
}

export interface QuotePdfInput {
  version_number: number;
  line_items: { description: string; amount_cents: number | null; is_pending: boolean }[];
  total_cents: number;
}

export async function renderQuote(input: QuotePdfInput): Promise<Uint8Array> {
  return renderSimplePdf(`Estimate Quote v${input.version_number}`, [
    `Estimate`,
    `Quote v${input.version_number}`,
    ...input.line_items.map((line) =>
      line.is_pending || line.amount_cents === null
        ? `${line.description} Pending`
        : `${line.description} ${cents(line.amount_cents)}`,
    ),
    `Total ${cents(input.total_cents)}`,
  ]);
}

export async function renderInvoice(
  input: InvoicePdfInput & Record<string, unknown>,
): Promise<Uint8Array> {
  return renderInvoicePdf(input);
}

export async function renderReceipt(
  input: ReceiptPdfInput & Record<string, unknown>,
): Promise<Uint8Array> {
  return renderReceiptPdf(input);
}

export async function renderQrSign(input: { code: string }): Promise<Uint8Array> {
  return renderQrSignPdf(input.code);
}

function cents(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  return `${sign}$${Math.floor(abs / 100)}.${(abs % 100).toString().padStart(2, '0')}`;
}
