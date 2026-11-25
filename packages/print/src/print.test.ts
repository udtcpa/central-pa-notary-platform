import { inflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { renderInvoicePdf, renderQrSign, renderQuote, renderReceiptPdf } from './index.ts';

function textOf(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString('latin1');
  const parts = [raw];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    const body = match[1] ?? '';
    try {
      parts.push(inflateSync(Buffer.from(body, 'latin1')).toString('latin1'));
    } catch {
      parts.push(body);
    }
  }
  const joined = parts.join('\n');
  return joined
    .replace(/<([0-9A-Fa-f\s]+)>/g, (_match, hex: string) => {
      const compact = hex.replace(/\s+/g, '');
      if (compact.length % 2 !== 0) return _match;
      let out = '';
      for (let i = 0; i < compact.length; i += 2) {
        out += String.fromCharCode(Number.parseInt(compact.slice(i, i + 2), 16));
      }
      return out;
    })
    .replace(/\0/g, '');
}

describe('print layouts', () => {
  it('renders US Letter quote, invoice, receipt, and QR sign', async () => {
    const quote = await renderQuote({
      version_number: 1,
      total_cents: 2500,
      line_items: [
        {
          description: 'Special Appointment Coordination Fee',
          amount_cents: 2000,
          is_pending: false,
        },
      ],
    });
    const invoice = await renderInvoicePdf({
      invoice_number_display: 'INV-1',
      bill_to_name: 'Ada Lovelace',
      total_cents: 2500,
      accepted_payment_methods: [
        {
          code: 'zelle',
          label: 'Zelle',
          enabled: true,
          instructions: null,
          payee_handle: null,
          sort_order: 4,
        },
      ],
    });
    const receipt = await renderReceiptPdf({
      receipt_number_display: 'RCT-1',
      amount_cents: 1000,
      accepted_payment_methods: [
        {
          code: 'cash',
          label: 'Cash',
          enabled: true,
          instructions: null,
          payee_handle: null,
          sort_order: 3,
        },
      ],
    });
    const sign = await renderQrSign({ code: 'ud1' });
    for (const bytes of [quote, invoice, receipt, sign]) {
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    }
    const quoteText = textOf(quote);
    expect(quoteText).toContain('Estimate');
    expect(quoteText).toContain('Quote v1');
    expect(quoteText.toLowerCase()).not.toContain('receipt');
    const signText = textOf(sign);
    expect(signText).toContain(
      'This is not a public walk-in notary office or PennDOT Agent Service location.',
    );
    expect(signText).toContain('W Plank Rd');
    expect(signText).toContain('https://book.centralpanotary.com/q/ud1');
    expect(signText).not.toMatch(/9 AM/);
    expect(signText).not.toMatch(/Monday/);
    expect(textOf(invoice)).toContain('Invoice');
    expect(textOf(invoice)).toContain('Zelle');
    expect(textOf(invoice)).not.toContain('TBD');
    expect(textOf(receipt)).toContain('Receipt');
  });
});
