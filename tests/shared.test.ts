import { describe, expect, it } from 'vitest';
import { normaliseCourseCode } from '../src/shared/courses.ts';
import { computeBalance, parseLegacyDate, parsePaymentCells, parseReceiptCell } from '../src/shared/ledger.ts';
import { parseAmount } from '../src/shared/money.ts';

describe('parseAmount', () => {
  it('handles numbers and formatted strings', () => {
    expect(parseAmount(200000)).toBe(200000);
    expect(parseAmount('200,000.00')).toBe(200000);
    expect(parseAmount('-45,000.00')).toBe(-45000);
    expect(parseAmount('Nil')).toBeNull();
    expect(parseAmount('Bal 10,000.00')).toBeNull();
  });
});

describe('normaliseCourseCode', () => {
  it.each([
    ['CURRENT C1 40 DAYS', 'C1-40', 'CURRENT'],
    ['CURRENT  B 40 DAYS', 'B-40', 'CURRENT'],
    ['New-B 20 DAYS', 'B-20', 'NEW_DASH'],
    ['NEW-B 30 DAYS', 'B-30', 'NEW_DASH'],
    ['NEW B 30 DAYS', 'B-30', 'NEW'],
    ['New B 30 DAYS', 'B-30', 'NEW'],
    ['C1 40 DAYS', 'C1-40', 'ORIGINAL'],
    ['A1', 'A1', 'ORIGINAL'],
    ['New A1 5 DAYS', 'A1-5', 'NEW'],
    ['CURRENT HighwayCode', 'HIGHWAY_CODE', 'CURRENT'],
    ['HIGHWAY CODE', 'HIGHWAY_CODE', 'ORIGINAL'],
    ['HIGHWAYCODE*', 'HIGHWAY_CODE', 'ORIGINAL'],
    ['ASSESSMENT*', 'ASSESSMENT', 'ORIGINAL'],
    ['New-Assessment', 'ASSESSMENT', 'NEW_DASH'],
    ['KABAZA PROG', 'KABAZA', 'ORIGINAL'],
    ['INSTRUCTORS', 'INSTRUCTORS', 'ORIGINAL'],
  ])('%s -> %s', (code, key, gen) => {
    const c = normaliseCourseCode(code);
    expect(c?.key).toBe(key);
    expect(c?.generation).toBe(gen);
  });

  it('returns null for unknown codes', () => {
    expect(normaliseCourseCode('')).toBeNull();
    expect(normaliseCourseCode('Something else')).toBeNull();
  });
});

describe('parsePaymentCells', () => {
  it('plain payments', () => {
    const r = parsePaymentCells([130000, '30,000', 40000, null, null]);
    expect(r.txns.map((t) => [t.kind, t.amount])).toEqual([
      ['PAYMENT', 130000],
      ['PAYMENT', 30000],
      ['PAYMENT', 40000],
    ]);
  });

  it('DISCOUNT marker makes the next number a discount', () => {
    const r = parsePaymentCells([190000, 'DISCOUNT ', 10000, null, null]);
    expect(r.txns.map((t) => [t.kind, t.amount])).toEqual([
      ['PAYMENT', 190000],
      ['DISCOUNT', 10000],
    ]);
  });

  it('discount marker variants and later payments', () => {
    const r = parsePaymentCells([130000, 'Dis', 20000, 100000, 100000]);
    expect(r.txns.map((t) => t.kind)).toEqual(['PAYMENT', 'DISCOUNT', 'PAYMENT', 'PAYMENT']);
  });

  it('discount written with amount in one cell', () => {
    const r = parsePaymentCells([100000, 'Dis 5,000']);
    expect(r.txns[1]).toMatchObject({ kind: 'DISCOUNT', amount: 5000 });
    expect(r.flags.length).toBe(1);
  });

  it('RTD fees with and without a space', () => {
    const r = parsePaymentCells([725000, 'RTD90,000.00', 'RTD 53,000.00']);
    expect(r.txns.map((t) => [t.kind, t.amount])).toEqual([
      ['PAYMENT', 725000],
      ['RTD_FEE', 90000],
      ['RTD_FEE', 53000],
    ]);
  });

  it('bare RTD is only a note and does not swallow the next payment', () => {
    const r = parsePaymentCells(['RTD', 150000, 'Did C1 TOO']);
    expect(r.txns).toEqual([{ kind: 'PAYMENT', amount: 150000, source: '150000' }]);
    expect(r.notes).toEqual(['RTD', 'Did C1 TOO']);
  });

  it('text notes are kept, junk ignored', () => {
    const r = parsePaymentCells([300000, 50000, null, null, 'Bal 10,000.00']);
    expect(r.txns.length).toBe(2);
    expect(r.notes).toEqual(['Bal 10,000.00']);
    expect(parsePaymentCells(['`', 'Nil']).notes).toEqual(['Nil']);
  });
});

describe('computeBalance', () => {
  it('ignores RTD fees and voided transactions', () => {
    expect(
      computeBalance(200000, [
        { kind: 'PAYMENT', amount: 100000 },
        { kind: 'DISCOUNT', amount: 20000 },
        { kind: 'RTD_FEE', amount: 53000 },
        { kind: 'PAYMENT', amount: 50000, voided: 1 },
        { kind: 'REFUND', amount: 10000 },
      ]),
    ).toBe(90000);
  });
});

describe('parseReceiptCell', () => {
  it('splits lists', () => {
    expect(parseReceiptCell('18324, 18406, 18442').numbers).toEqual([18324, 18406, 18442]);
    expect(parseReceiptCell('18939/19042').numbers).toEqual([18939, 19042]);
    expect(parseReceiptCell('20729, 21134, 21184 (receipt)')).toEqual({
      numbers: [20729, 21134, 21184],
      extra: '(receipt)',
    });
    expect(parseReceiptCell(18441).numbers).toEqual([18441]);
  });
});

describe('parseLegacyDate', () => {
  it('parses common formats', () => {
    expect(parseLegacyDate('28/06/2022')).toBe('2022-06-28');
    expect(parseLegacyDate('24/1/2023')).toBe('2023-01-24');
    expect(parseLegacyDate('21/06/22')).toBe('2022-06-21');
    expect(parseLegacyDate('550,')).toBeNull();
    expect(parseLegacyDate('31/02/2023')).toBeNull();
  });
});

describe('malformed amounts from the old ledger', () => {
  it('rejects bad thousands grouping', () => {
    expect(parseAmount('80,000,00')).toBeNull();
    expect(parseAmount('195.000.00')).toBeNull();
    expect(parseAmount('1,234,567.50')).toBe(1234568);
  });

  it('keeps them as flagged notes instead of payments', () => {
    const r = parsePaymentCells([60000, 60000, '80,000,00', 80000]);
    expect(r.txns.map((t) => t.amount)).toEqual([60000, 60000, 80000]);
    expect(r.notes).toEqual(['80,000,00']);
    expect(r.flags[0]).toMatch(/unreadable amount/);
  });

  it('flags numbers typed as text', () => {
    expect(parsePaymentCells(['30,000']).flags[0]).toMatch(/typed as text/);
  });

  it('maps New* codes', () => {
    expect(normaliseCourseCode('New*C1 20 DAYS')?.key).toBe('C1-20');
    expect(normaliseCourseCode('NEW*B 30 DAYS')?.generation).toBe('NEW');
  });
});

describe('receipt numbers from the old ledger', () => {
  it('ignores implausibly long numbers', () => {
    expect(parseReceiptCell('2414124142')).toEqual({ numbers: [], extra: '2414124142' });
    expect(parseReceiptCell(24141)).toEqual({ numbers: [24141], extra: '' });
  });
});

describe('receiptStart', () => {
  it('uses recent rows and ignores typos', async () => {
    const { receiptStart } = await import('../src/server/import/excel.ts');
    expect(receiptStart([[18000], [24900], [225090, 24910], [24982, 24984]])).toBe(24985);
    expect(receiptStart([])).toBe(1);
  });
});

describe('amountInWords', () => {
  it('writes amounts the way receipts do', async () => {
    const { amountInWords } = await import('../src/shared/money.ts');
    expect(amountInWords(153000)).toBe('One hundred and fifty-three thousand kwacha only');
    expect(amountInWords(1050)).toBe('One thousand and fifty kwacha only');
    expect(amountInWords(950000)).toBe('Nine hundred and fifty thousand kwacha only');
    expect(amountInWords(1250500)).toBe('One million two hundred and fifty thousand five hundred kwacha only');
    expect(amountInWords(0)).toBe('Zero kwacha only');
  });
});
