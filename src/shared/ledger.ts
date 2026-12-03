import { parseAmount } from './money.ts';

export const TXN_KINDS = ['PAYMENT', 'DISCOUNT', 'RTD_FEE', 'REFUND'] as const;
export type TxnKind = (typeof TXN_KINDS)[number];

export interface TxnLike {
  kind: TxnKind;
  amount: number;
  voided?: boolean | number;
}

/**
 * Course balance = agreed fee - (payments + discounts - refunds).
 * RTD (Road Traffic) fees are collected on behalf of the Directorate and do not affect the course balance.
 */
export function computeBalance(agreedFee: number, txns: TxnLike[]): number {
  let credited = 0;
  for (const t of txns) {
    if (t.voided) continue;
    if (t.kind === 'PAYMENT' || t.kind === 'DISCOUNT') credited += t.amount;
    else if (t.kind === 'REFUND') credited -= t.amount;
  }
  return agreedFee - credited;
}

export interface ParsedPayments {
  txns: { kind: TxnKind; amount: number; source: string }[];
  notes: string[];
  /** Things a person should double-check after import. */
  flags: string[];
}

const DISCOUNT_RE = /^dis(?:c(?:ount)?)?\b\.?\s*:?\s*([\d,]+(?:\.\d+)?)?\s*$/i;
const RTD_RE = /^rtd(?![a-z])\s*:?\s*([\d,]+(?:\.\d+)?)?/i;

/**
 * Interpret the 1st-5th PAYMENTS cells of an old ledger row.
 * - plain numbers are payments
 * - "DISCOUNT"/"Dis"/"disc" marks the next number as a discount ("Dis 10,000" in one cell is a discount too)
 * - "RTD 53,000" is a Road Traffic fee (a bare "RTD" is only a note)
 * - anything else ("Nil", "Bal 10,000", "not paid") becomes a note
 */
export function parsePaymentCells(cells: unknown[]): ParsedPayments {
  const out: ParsedPayments = { txns: [], notes: [], flags: [] };
  let pendingDiscount = false;

  for (const cell of cells) {
    if (cell === null || cell === undefined) continue;
    const text = typeof cell === 'string' ? cell.trim() : String(cell);
    if (text === '' || /^[`'".,\-\s]+$/.test(text)) continue;

    const amount = parseAmount(cell);
    if (amount !== null) {
      if (amount === 0) continue;
      if (typeof cell === 'string') out.flags.push(`amount "${text}" was typed as text (Excel did not count it)`);
      if (pendingDiscount) {
        out.txns.push({ kind: 'DISCOUNT', amount: Math.abs(amount), source: text });
        pendingDiscount = false;
      } else if (amount < 0) {
        out.txns.push({ kind: 'REFUND', amount: -amount, source: text });
        out.flags.push(`negative payment ${text} imported as refund`);
      } else {
        out.txns.push({ kind: 'PAYMENT', amount, source: text });
      }
      continue;
    }

    const dis = DISCOUNT_RE.exec(text);
    if (dis) {
      const a = dis[1] ? parseAmount(dis[1]) : null;
      if (a) {
        out.txns.push({ kind: 'DISCOUNT', amount: a, source: text });
        out.flags.push(`discount written as text "${text}" (Excel did not count it)`);
      } else {
        pendingDiscount = true;
      }
      continue;
    }

    const rtd = RTD_RE.exec(text);
    if (rtd) {
      const a = rtd[1] ? parseAmount(rtd[1]) : null;
      if (a) out.txns.push({ kind: 'RTD_FEE', amount: a, source: text });
      else out.notes.push(text);
      continue;
    }

    if (/\d/.test(text) && /^[\d.,\s-]+$/.test(text)) out.flags.push(`unreadable amount "${text}" kept as a note`);
    out.notes.push(text);
  }

  if (pendingDiscount) out.notes.push('DISCOUNT (no amount)');
  return out;
}

/**
 * Split a RECEIPT No. cell such as "18324, 18406, 18442" or "18939/19042" or "20729, 21134 (receipt)".
 * Receipt books use up to 6 digits; longer numbers (e.g. "2414124142", two numbers typed together) stay in `extra`.
 */
export function parseReceiptCell(cell: unknown): { numbers: number[]; extra: string } {
  if (cell === null || cell === undefined) return { numbers: [], extra: '' };
  const text = typeof cell === 'number' ? String(Math.round(cell)) : String(cell);
  const plausible = (d: string) => d.length >= 3 && d.length <= 6;
  const numbers = [...text.matchAll(/\d+/g)].map((m) => m[0]).filter(plausible).map(Number);
  const extra = text
    .replace(/\d+/g, (d) => (plausible(d) ? '' : d))
    .replace(/[,/;&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { numbers, extra };
}

/** Parse the DATE column: real Date values, "28/06/2022", "24/1/2023", "21/06/22". Returns ISO yyyy-mm-dd or null. */
export function parseLegacyDate(cell: unknown): string | null {
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) return cell.toISOString().slice(0, 10);
  if (typeof cell !== 'string') return null;
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*$/.exec(cell);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}
