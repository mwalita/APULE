import ExcelJS from 'exceljs';
import officeCrypto from 'officecrypto-tool';
import { normaliseCourseCode, type PriceGeneration } from '../../shared/courses.ts';
import { computeBalance, parseLegacyDate, parsePaymentCells, parseReceiptCell } from '../../shared/ledger.ts';
import { parseAmount } from '../../shared/money.ts';
import { audit, setSetting, tx, type DB } from '../db/db.ts';
import { addPrice, ensureCourse } from '../services/courses.ts';

export interface ImportRowIssue {
  row: number;
  name: string;
  code: string;
  fee: number;
  excelBalance: number | null;
  computedBalance: number;
  reasons: string[];
}

export interface ImportReport {
  rowsRead: number;
  studentsImported: number;
  templateRowsSkipped: number;
  priceListEntries: number;
  courses: number;
  transactions: number;
  nextReceiptNo: number;
  totals: {
    fees: number;
    payments: number;
    discounts: number;
    rtdFees: number;
    excelBalance: number;
    computedBalance: number;
  };
  /** Rows where our balance differs from the BALANCE column, or which need a human look. */
  issues: ImportRowIssue[];
  unknownCodes: { code: string; rows: number }[];
  possibleDuplicates: { by: 'TRN' | 'phone'; value: string; rows: number[]; names: string[] }[];
}

/** Rough chronological order of the price generations found in the old PRICE_LIST. */
const GENERATION_DATE: Record<PriceGeneration, string> = {
  ORIGINAL: '2020-01-01',
  NEW: '2021-01-01',
  NEW_DASH: '2022-01-01',
  CURRENT: '2023-01-01',
};

/** Unwrap exceljs cell values (formula results, rich text, hyperlinks) into plain values. */
function plain(v: ExcelJS.CellValue): string | number | Date | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string' || v instanceof Date) return v;
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'object') {
    if ('result' in v) return plain((v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ('richText' in v) return (v as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join('');
    if ('text' in v) return String((v as ExcelJS.CellHyperlinkValue).text);
    if ('error' in v) return null;
  }
  return String(v);
}

const str = (v: unknown) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

/** Phone numbers stored as numbers lose their leading 0 (e.g. 999267065). */
export function normalisePhone(v: unknown): string | null {
  const s = str(v).replace(/[\s-]/g, '');
  if (!s) return null;
  if (/^[89]\d{8}$/.test(s)) return '0' + s;
  return s;
}

export async function readWorkbook(file: Buffer, password: string): Promise<ExcelJS.Workbook> {
  let data = file;
  if (officeCrypto.isEncrypted(file)) {
    try {
      data = await officeCrypto.decrypt(file, { password });
    } catch {
      throw new Error('Could not open the workbook: the password is wrong or the file is damaged');
    }
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  return wb;
}

/**
 * One-time import of the old "RECEIPT BOOK - BALANCES CHECK" workbook into an empty ledger.
 * Runs in a single transaction: either everything is imported or nothing is.
 */
export function importLegacyWorkbook(db: DB, wb: ExcelJS.Workbook, userId: number | null): ImportReport {
  const priceSheet = wb.getWorksheet('PRICE_LIST');
  const ledger = wb.getWorksheet('BALANCE');
  if (!priceSheet || !ledger) throw new Error('This does not look like the APULE ledger (sheets PRICE_LIST and BALANCE are required)');

  const existing = (db.prepare('SELECT COUNT(*) AS n FROM students').get() as { n: number }).n;
  if (existing > 0) throw new Error('The ledger already contains students. The old workbook can only be imported into an empty ledger.');

  const report: ImportReport = {
    rowsRead: 0,
    studentsImported: 0,
    templateRowsSkipped: 0,
    priceListEntries: 0,
    courses: 0,
    transactions: 0,
    nextReceiptNo: 1,
    totals: { fees: 0, payments: 0, discounts: 0, rtdFees: 0, excelBalance: 0, computedBalance: 0 },
    issues: [],
    unknownCodes: [],
    possibleDuplicates: [],
  };

  return tx(db, () => {
    // ---------------- price list
    priceSheet.eachRow((row, n) => {
      if (n === 1) return;
      const code = str(plain(row.getCell(1).value));
      const amount = parseAmount(plain(row.getCell(2).value));
      const c = normaliseCourseCode(code);
      if (!c || amount === null) return;
      const id = ensureCourse(db, c.licenceClass, c.durationDays);
      addPrice(db, id, amount, GENERATION_DATE[c.generation], `Old price list: ${code}`, userId);
      report.priceListEntries++;
    });

    // ---------------- ledger rows
    const insStudent = db.prepare('INSERT INTO students(full_name, phone, trn, notes, created_by) VALUES (?, ?, ?, ?, ?)');
    const insEnrol = db.prepare(
      `INSERT INTO enrolments(student_id, course_type_id, agreed_fee, enrol_date, status, notes, legacy_code, legacy_row, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insTxn = db.prepare(
      `INSERT INTO transactions(enrolment_id, kind, amount, receipt_no, txn_date, note, legacy, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    );
    const unknown = new Map<string, number>();
    const byTrn = new Map<string, { row: number; name: string }[]>();
    const byPhone = new Map<string, { row: number; name: string }[]>();
    const lastFee = new Map<number, { fee: number; row: number }>();
    const receiptsByRow: { row: number; name: string; numbers: number[] }[] = [];

    ledger.eachRow((row, n) => {
      if (n === 1) return;
      report.rowsRead++;
      const cell = (i: number) => plain(row.getCell(i).value);
      const name = str(cell(3)).replace(/\s+/g, ' ');
      if (!name) {
        report.templateRowsSkipped++;
        return;
      }

      const notes: string[] = [];
      const reasons: string[] = [];
      const code = str(cell(4));
      const course = normaliseCourseCode(code);
      let courseId: number;
      if (course) {
        courseId = ensureCourse(db, course.licenceClass, course.durationDays);
      } else {
        courseId = ensureCourse(db, 'OTHER', null);
        unknown.set(code || '(blank)', (unknown.get(code || '(blank)') ?? 0) + 1);
        reasons.push(`unknown course code "${code}"`);
      }

      const feeRaw = cell(5);
      let fee = parseAmount(feeRaw);
      if (fee === null || fee < 0) {
        if (str(feeRaw)) notes.push(`Fee in old ledger: ${str(feeRaw)}`);
        reasons.push('no usable course fee');
        fee = 0;
      }

      const dateRaw = cell(1);
      const enrolDate = parseLegacyDate(dateRaw);
      if (!enrolDate && str(dateRaw)) notes.push(`Date in old ledger: ${str(dateRaw)}`);

      const pay = parsePaymentCells([cell(6), cell(7), cell(8), cell(9), cell(10)]);
      notes.push(...pay.notes);
      reasons.push(...pay.flags);

      const receipts = parseReceiptCell(cell(2));
      if (receipts.extra) notes.push(`Receipt note: ${receipts.extra}`);
      if (receipts.numbers.length) receiptsByRow.push({ row: n, name, numbers: receipts.numbers });

      const extraN = str(cell(14));
      const extraO = str(cell(15));
      if (extraN || extraO) notes.push(`Extra columns: ${[extraN, extraO].filter(Boolean).join(' | ')}`);

      const trn = str(cell(12)) || null;
      const phone = normalisePhone(cell(13));

      const studentId = Number(insStudent.run(name, phone, trn, null, userId).lastInsertRowid);
      const computed = computeBalance(fee, pay.txns);
      const status = computed <= 0 ? 'COMPLETED' : 'ACTIVE';
      const enrolmentId = Number(
        insEnrol.run(studentId, courseId, fee, enrolDate, status, notes.join('\n') || null, code || null, n, userId).lastInsertRowid,
      );

      // Receipt numbers are matched to payments in order; leftovers stay on the first payment's note.
      const nums = [...receipts.numbers];
      for (const t of pay.txns) {
        const receiptNo = t.kind === 'PAYMENT' || t.kind === 'RTD_FEE' ? (nums.shift() ?? null) : null;
        insTxn.run(enrolmentId, t.kind, t.amount, receiptNo, enrolDate, t.source === String(t.amount) ? null : `Old ledger: ${t.source}`, userId);
        report.transactions++;
        if (t.kind === 'PAYMENT') report.totals.payments += t.amount;
        else if (t.kind === 'DISCOUNT') report.totals.discounts += t.amount;
        else if (t.kind === 'RTD_FEE') report.totals.rtdFees += t.amount;
      }
      if (nums.length && pay.txns.length) {
        db.prepare("UPDATE enrolments SET notes = COALESCE(notes || char(10), '') || ? WHERE id = ?").run(
          `Other receipt numbers: ${nums.join(', ')}`,
          enrolmentId,
        );
      }

      const excelBal = parseAmount(cell(11));
      report.studentsImported++;
      report.totals.fees += fee;
      report.totals.computedBalance += computed;
      report.totals.excelBalance += excelBal ?? 0;
      if (excelBal !== null && excelBal !== computed) reasons.push(`Excel balance ${excelBal} differs`);
      if (computed < 0) reasons.push('overpaid (negative balance)');
      if (reasons.length) {
        report.issues.push({ row: n, name, code, fee, excelBalance: excelBal, computedBalance: computed, reasons });
      }

      if (course) {
        const prev = lastFee.get(courseId);
        if (fee > 0 && (!prev || n > prev.row)) lastFee.set(courseId, { fee, row: n });
      }
      if (trn && trn.replace(/\D/g, '').length >= 8) byTrn.set(trn, [...(byTrn.get(trn) ?? []), { row: n, name }]);
      if (phone && phone.replace(/\D/g, '').length >= 9) byPhone.set(phone, [...(byPhone.get(phone) ?? []), { row: n, name }]);
    });

    // The old PRICE_LIST is out of date: the most recent fee typed in the ledger becomes today's price for review.
    const importDay = new Date().toISOString().slice(0, 10);
    for (const [courseId, { fee, row }] of lastFee) {
      addPrice(db, courseId, fee, importDay, `Latest fee in old ledger (row ${row}) - please review`, userId);
    }

    for (const [code, rows] of unknown) report.unknownCodes.push({ code, rows });
    for (const [by, map] of [['TRN', byTrn], ['phone', byPhone]] as const) {
      for (const [value, list] of map) {
        if (list.length > 1) report.possibleDuplicates.push({ by, value, rows: list.map((l) => l.row), names: list.map((l) => l.name) });
      }
    }

    report.nextReceiptNo = receiptStart(receiptsByRow.map((r) => r.numbers));
    for (const r of receiptsByRow) {
      const odd = r.numbers.filter((x) => x >= report.nextReceiptNo);
      if (odd.length) {
        report.issues.push({
          row: r.row,
          name: r.name,
          code: '',
          fee: 0,
          excelBalance: null,
          computedBalance: 0,
          reasons: [`receipt number ${odd.join(', ')} is higher than the receipt book has reached - probably a typo`],
        });
      }
    }
    setSetting(db, 'receipt_start', String(report.nextReceiptNo));
    setSetting(db, 'legacy_import', JSON.stringify({ at: new Date().toISOString(), students: report.studentsImported }));
    report.courses = (db.prepare('SELECT COUNT(*) AS n FROM course_types').get() as { n: number }).n;
    audit(db, userId, 'import', 'legacy_workbook', null, undefined, {
      students: report.studentsImported,
      transactions: report.transactions,
      issues: report.issues.length,
    });
    return report;
  });
}

/** Write the import report as an .xlsx so the office can work through the flagged rows. */
export async function reportToXlsx(report: ImportReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const summary = wb.addWorksheet('Summary');
  summary.columns = [{ width: 34 }, { width: 18 }];
  const rows: [string, number][] = [
    ['Rows read', report.rowsRead],
    ['Students imported', report.studentsImported],
    ['Empty template rows skipped', report.templateRowsSkipped],
    ['Transactions imported', report.transactions],
    ['Course types', report.courses],
    ['Total course fees', report.totals.fees],
    ['Total payments', report.totals.payments],
    ['Total discounts', report.totals.discounts],
    ['Total RTD fees', report.totals.rtdFees],
    ['Outstanding (Excel BALANCE column)', report.totals.excelBalance],
    ['Outstanding (new system)', report.totals.computedBalance],
    ['Rows needing review', report.issues.length],
    ['Next receipt number', report.nextReceiptNo],
  ];
  rows.forEach((r) => summary.addRow(r));
  summary.getColumn(2).numFmt = '#,##0';

  const issues = wb.addWorksheet('Rows to review');
  issues.columns = [
    { header: 'Excel row', key: 'row', width: 10 },
    { header: 'Name', key: 'name', width: 32 },
    { header: 'Code', key: 'code', width: 22 },
    { header: 'Fee', key: 'fee', width: 12, style: { numFmt: '#,##0' } },
    { header: 'Excel balance', key: 'excelBalance', width: 14, style: { numFmt: '#,##0' } },
    { header: 'New balance', key: 'computedBalance', width: 14, style: { numFmt: '#,##0' } },
    { header: 'Why', key: 'reasons', width: 80 },
  ];
  report.issues.forEach((i) => issues.addRow({ ...i, reasons: i.reasons.join('; ') }));

  const dups = wb.addWorksheet('Possible duplicates');
  dups.columns = [
    { header: 'Matched by', key: 'by', width: 12 },
    { header: 'Value', key: 'value', width: 20 },
    { header: 'Excel rows', key: 'rows', width: 24 },
    { header: 'Names', key: 'names', width: 80 },
  ];
  report.possibleDuplicates.forEach((d) => dups.addRow({ ...d, rows: d.rows.join(', '), names: d.names.join(' / ') }));

  for (const ws of [issues, dups]) ws.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Where the receipt book has reached. Ledger rows are in time order, so look at the most recent rows only
 * and ignore typos (e.g. 225090 in a book that is at 25,000).
 */
export function receiptStart(rowsInOrder: number[][]): number {
  const recent = rowsInOrder.slice(-100).flat();
  if (!recent.length) return 1;
  const sorted = [...recent].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const plausible = recent.filter((x) => x <= median * 1.1);
  return Math.max(...plausible) + 1;
}
