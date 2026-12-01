import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { NON_ATTORNEY_DISCLAIMER, ULTIMATE_DETAILING_DISCLOSURE } from './copy-text.ts';

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;
const FIXED = new Date('2026-01-01T00:00:00Z');

export interface PdfLine {
  description: string;
  amount: string;
}

async function blank(title: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor('Central PA Notary LLC');
  doc.setCreationDate(FIXED);
  doc.setModificationDate(FIXED);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, font, bold };
}

function draw(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size = 11) {
  page.drawText(text, { x, y, size, font, color: rgb(0.08, 0.13, 0.2) });
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export async function renderSimplePdf(title: string, paragraphs: string[]): Promise<Uint8Array> {
  const { doc, font, bold } = await blank(title);
  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  const write = (text: string, size: number, face: PDFFont) => {
    for (const line of wrap(face, text, size, PAGE_W - MARGIN * 2)) {
      if (y < MARGIN + 24) {
        page = doc.addPage([PAGE_W, PAGE_H]);
        y = PAGE_H - MARGIN;
      }
      draw(page, face, line, MARGIN, y, size);
      y -= size + 4;
    }
  };
  write(title, 18, bold);
  y -= 8;
  for (const paragraph of paragraphs) {
    write(paragraph, 11, font);
    y -= 6;
  }
  const pages = doc.getPages();
  pages.forEach((item, index) => {
    draw(item, font, `Page ${index + 1} of ${pages.length}`, MARGIN, 36, 9);
  });
  return doc.save({ useObjectStreams: false });
}

export async function renderQrSignPdf(code: string): Promise<Uint8Array> {
  const url = `https://book.centralpanotary.com/q/${code}`;
  const { doc, font, bold } = await blank('Ultimate Detailing sign');
  const page = doc.addPage([PAGE_W, PAGE_H]);
  draw(page, bold, 'Central PA Notary LLC', MARGIN, 720, 18);
  draw(page, bold, 'Ultimate Detailing & Tint — W Plank Rd', MARGIN, 690, 14);
  draw(page, font, 'By appointment only', MARGIN, 666, 12);
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const cell = 8;
  const originX = MARGIN;
  const originY = 640 - size * cell;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (qr.modules.get(x, y)) {
        page.drawRectangle({
          x: originX + x * cell,
          y: originY + (size - 1 - y) * cell,
          width: cell,
          height: cell,
          color: rgb(0, 0, 0),
        });
      }
    }
  }
  let cursor = originY - 24;
  for (const text of [
    url,
    ULTIMATE_DETAILING_DISCLOSURE,
    'Being at the shop does not guarantee service.',
    NON_ATTORNEY_DISCLAIMER,
  ]) {
    for (const line of wrap(font, text, 11, PAGE_W - MARGIN * 2)) {
      draw(page, font, line, MARGIN, cursor, 11);
      cursor -= 15;
    }
    cursor -= 8;
  }
  draw(page, font, 'Page 1 of 1', MARGIN, 36, 9);
  return doc.save({ useObjectStreams: false });
}
