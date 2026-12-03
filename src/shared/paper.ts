/** Paper sizes for receipts. A4 is the default; the size can be changed per receipt or in Settings → Printouts. */
export type ReceiptPaper = 'A4' | 'A5' | 'Letter' | '80mm';

export interface PaperSpec {
  value: ReceiptPaper;
  label: string;
  /** CSS @page size used when printing */
  css: string;
  /** CSS @page margin */
  margin: string;
  /** Electron printToPDF page size: a named size or width/height in inches */
  pdf: 'A4' | 'A5' | 'Letter' | { width: number; height: number };
  /** PDF margin in inches */
  pdfMargin: number;
}

export const RECEIPT_PAPERS: PaperSpec[] = [
  { value: 'A4', label: 'A4 (210 × 297 mm)', css: 'A4 portrait', margin: '14mm', pdf: 'A4', pdfMargin: 0.55 },
  { value: 'A5', label: 'A5 (148 × 210 mm)', css: 'A5 portrait', margin: '10mm', pdf: 'A5', pdfMargin: 0.4 },
  { value: 'Letter', label: 'Letter (8.5 × 11 in)', css: 'letter portrait', margin: '14mm', pdf: 'Letter', pdfMargin: 0.55 },
  { value: '80mm', label: '80 mm receipt roll', css: '80mm 297mm', margin: '4mm', pdf: { width: 3.15, height: 11.69 }, pdfMargin: 0.15 },
];

export const DEFAULT_RECEIPT_PAPER: ReceiptPaper = 'A4';

export function paperSpec(value: string | null | undefined): PaperSpec {
  return RECEIPT_PAPERS.find((p) => p.value === value) ?? RECEIPT_PAPERS[0]!;
}
