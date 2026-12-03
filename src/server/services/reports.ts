import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { DB } from '../db/db.ts';
import { paged } from './table.ts';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const RangeQuery = z.object({
  from: isoDate,
  to: isoDate,
  groupBy: z.enum(['day', 'month']).default('day'),
});

export interface TakingsRow {
  period: string;
  payments: number;
  rtdFees: number;
  refunds: number;
  discounts: number;
  /** Money actually received: payments + RTD fees - refunds. */
  cashIn: number;
  count: number;
}

export function takings(db: DB, from: string, to: string, groupBy: 'day' | 'month') {
  const period = groupBy === 'month' ? 'substr(t.txn_date, 1, 7)' : 't.txn_date';
  const sum = (k: string) => `COALESCE(SUM(CASE WHEN t.kind = '${k}' THEN t.amount END), 0)`;
  const select = `${sum('PAYMENT')} AS payments, ${sum('RTD_FEE')} AS rtdFees, ${sum('REFUND')} AS refunds,
                  ${sum('DISCOUNT')} AS discounts, COUNT(*) AS count`;
  const where = `t.voided = 0 AND t.txn_date BETWEEN ? AND ?`;
  const withCash = (r: any): TakingsRow => ({ ...r, cashIn: r.payments + r.rtdFees - r.refunds });

  const rows = (db.prepare(`SELECT ${period} AS period, ${select} FROM transactions t WHERE ${where} GROUP BY 1 ORDER BY 1`).all(from, to) as any[]).map(withCash);
  const byUser = (
    db
      .prepare(
        `SELECT COALESCE(u.full_name, 'Imported') AS userName, ${select}
         FROM transactions t LEFT JOIN users u ON u.id = t.created_by WHERE ${where} GROUP BY 1 ORDER BY 1`,
      )
      .all(from, to) as any[]
  ).map(withCash);
  const byMethod = db
    .prepare(
      `SELECT COALESCE(t.method, 'Unknown') AS method,
              COALESCE(SUM(CASE WHEN t.kind IN ('PAYMENT','RTD_FEE') THEN t.amount WHEN t.kind = 'REFUND' THEN -t.amount END), 0) AS cashIn
       FROM transactions t WHERE ${where} GROUP BY 1 ORDER BY 1`,
    )
    .all(from, to);
  const totals = rows.reduce(
    (a, r) => ({
      period: 'Total',
      payments: a.payments + r.payments,
      rtdFees: a.rtdFees + r.rtdFees,
      refunds: a.refunds + r.refunds,
      discounts: a.discounts + r.discounts,
      cashIn: a.cashIn + r.cashIn,
      count: a.count + r.count,
    }),
    { period: 'Total', payments: 0, rtdFees: 0, refunds: 0, discounts: 0, cashIn: 0, count: 0 } as TakingsRow,
  );
  return { rows, byUser, byMethod, totals };
}

export interface OutstandingRow {
  studentId: number;
  fullName: string;
  phone: string | null;
  trn: string | null;
  courses: string;
  totalFee: number;
  balance: number;
  lastPayment: string | null;
}

export function outstanding(db: DB): { rows: OutstandingRow[]; total: number } {
  const rows = db
    .prepare(
      `SELECT s.id AS studentId, s.full_name AS fullName, s.phone, s.trn,
              GROUP_CONCAT(c.name, ', ') AS courses,
              SUM(e.agreed_fee) AS totalFee, SUM(b.balance) AS balance,
              (SELECT MAX(t.txn_date) FROM transactions t JOIN enrolments e2 ON e2.id = t.enrolment_id
                WHERE e2.student_id = s.id AND t.voided = 0) AS lastPayment
       FROM students s
       JOIN enrolments e ON e.student_id = s.id AND e.status <> 'CANCELLED'
       JOIN enrolment_balances b ON b.enrolment_id = e.id
       JOIN course_types c ON c.id = e.course_type_id
       GROUP BY s.id HAVING SUM(b.balance) > 0
       ORDER BY balance DESC`,
    )
    .all() as unknown as OutstandingRow[];
  return { rows, total: rows.reduce((a, r) => a + r.balance, 0) };
}

/** Outstanding balances for the screen: column filters, paging and the total owed by the filtered rows. */
export function outstandingPaged(db: DB, query: Record<string, unknown>) {
  const inner = `
    SELECT s.id AS studentId, s.full_name AS fullName, s.phone AS phone, s.trn AS trn,
           GROUP_CONCAT(c.name, ', ') AS courses,
           SUM(e.agreed_fee) AS totalFee, SUM(b.balance) AS balance,
           (SELECT MAX(t.txn_date) FROM transactions t JOIN enrolments e2 ON e2.id = t.enrolment_id
             WHERE e2.student_id = s.id AND t.voided = 0) AS lastPayment
    FROM students s
    JOIN enrolments e ON e.student_id = s.id AND e.status <> 'CANCELLED'
    JOIN enrolment_balances b ON b.enrolment_id = e.id
    JOIN course_types c ON c.id = e.course_type_id
    GROUP BY s.id HAVING SUM(b.balance) > 0`;
  const r = paged<OutstandingRow>(
    db,
    inner,
    [],
    query,
    { fullName: 'text', phone: 'text', courses: 'text', totalFee: 'number', balance: 'number', lastPayment: 'date' },
    'balance DESC',
    ['balance'],
  );
  return { rows: r.rows, count: r.total, total: r.sums.balance ?? 0 };
}

export function enrolmentsReport(db: DB, from: string, to: string) {
  return db
    .prepare(
      `SELECT c.name AS courseName, COUNT(*) AS enrolments, SUM(e.agreed_fee) AS fees,
              SUM(CASE WHEN b.balance <= 0 THEN 1 ELSE 0 END) AS fullyPaid
       FROM enrolments e JOIN course_types c ON c.id = e.course_type_id
       JOIN enrolment_balances b ON b.enrolment_id = e.id
       WHERE e.status <> 'CANCELLED' AND e.enrol_date BETWEEN ? AND ?
       GROUP BY c.id ORDER BY enrolments DESC`,
    )
    .all(from, to);
}

// ------------------------------------------------------------------ Excel export

type Col = { header: string; key: string; width?: number; money?: boolean };

function sheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: object[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width ?? (c.money ? 14 : 18),
    style: c.money ? { numFmt: '#,##0' } : {},
  }));
  ws.getRow(1).font = { bold: true };
  ws.addRows(rows);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

export const EXPORTS = ['students', 'transactions', 'outstanding', 'takings', 'enrolments'] as const;
export type ExportKind = (typeof EXPORTS)[number];

export async function exportXlsx(db: DB, kind: ExportKind, query: unknown): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'APULE';
  const takingsCols: Col[] = [
    { header: 'Period', key: 'period' },
    { header: 'Payments', key: 'payments', money: true },
    { header: 'RTD fees', key: 'rtdFees', money: true },
    { header: 'Refunds', key: 'refunds', money: true },
    { header: 'Cash in', key: 'cashIn', money: true },
    { header: 'Discounts given', key: 'discounts', money: true },
    { header: 'Transactions', key: 'count' },
  ];

  switch (kind) {
    case 'students': {
      const rows = db
        .prepare(
          `SELECT s.id, s.full_name, s.phone, s.trn, c.name AS course, e.agreed_fee, e.enrol_date, e.status, b.balance, b.rtd_fees, e.notes
           FROM students s LEFT JOIN enrolments e ON e.student_id = s.id
           LEFT JOIN course_types c ON c.id = e.course_type_id
           LEFT JOIN enrolment_balances b ON b.enrolment_id = e.id ORDER BY s.id, e.id`,
        )
        .all();
      sheet(wb, 'Students', [
        { header: 'Student ID', key: 'id', width: 10 },
        { header: 'Name', key: 'full_name', width: 32 },
        { header: 'Phone', key: 'phone', width: 14 },
        { header: 'TRN', key: 'trn', width: 18 },
        { header: 'Course', key: 'course', width: 20 },
        { header: 'Fee', key: 'agreed_fee', money: true },
        { header: 'Enrolled', key: 'enrol_date', width: 12 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Balance', key: 'balance', money: true },
        { header: 'RTD fees', key: 'rtd_fees', money: true },
        { header: 'Notes', key: 'notes', width: 50 },
      ], rows);
      break;
    }
    case 'transactions': {
      const q = RangeQuery.partial().parse(query);
      const rows = db
        .prepare(
          `SELECT t.id, t.txn_date, t.receipt_no, s.full_name, c.name AS course, t.kind, t.amount, t.method,
                  CASE WHEN t.voided THEN 'VOID: ' || t.void_reason ELSE '' END AS voided, t.note,
                  COALESCE(u.full_name, CASE WHEN t.legacy THEN 'Imported' END) AS user_name
           FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id JOIN students s ON s.id = e.student_id
           JOIN course_types c ON c.id = e.course_type_id LEFT JOIN users u ON u.id = t.created_by
           WHERE (? IS NULL OR t.txn_date >= ?) AND (? IS NULL OR t.txn_date <= ?) ORDER BY t.id`,
        )
        .all(q.from ?? null, q.from ?? null, q.to ?? null, q.to ?? null);
      sheet(wb, 'Transactions', [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Date', key: 'txn_date', width: 12 },
        { header: 'Receipt', key: 'receipt_no', width: 10 },
        { header: 'Student', key: 'full_name', width: 30 },
        { header: 'Course', key: 'course', width: 20 },
        { header: 'Kind', key: 'kind', width: 10 },
        { header: 'Amount', key: 'amount', money: true },
        { header: 'Method', key: 'method', width: 10 },
        { header: 'Voided', key: 'voided', width: 24 },
        { header: 'Note', key: 'note', width: 30 },
        { header: 'Recorded by', key: 'user_name', width: 18 },
      ], rows);
      break;
    }
    case 'outstanding': {
      const { rows } = outstanding(db);
      sheet(wb, 'Outstanding balances', [
        { header: 'Student ID', key: 'studentId', width: 10 },
        { header: 'Name', key: 'fullName', width: 32 },
        { header: 'Phone', key: 'phone', width: 14 },
        { header: 'TRN', key: 'trn', width: 18 },
        { header: 'Courses', key: 'courses', width: 30 },
        { header: 'Total fee', key: 'totalFee', money: true },
        { header: 'Balance', key: 'balance', money: true },
        { header: 'Last payment', key: 'lastPayment', width: 12 },
      ], rows);
      break;
    }
    case 'takings': {
      const q = RangeQuery.parse(query);
      const r = takings(db, q.from, q.to, q.groupBy);
      sheet(wb, `Takings by ${q.groupBy}`, takingsCols, [...r.rows, r.totals]);
      sheet(wb, 'By user', [{ header: 'User', key: 'userName', width: 24 }, ...takingsCols.slice(1)], r.byUser);
      break;
    }
    case 'enrolments': {
      const q = RangeQuery.parse(query);
      sheet(wb, 'Enrolments', [
        { header: 'Course', key: 'courseName', width: 24 },
        { header: 'Enrolments', key: 'enrolments' },
        { header: 'Fees', key: 'fees', money: true },
        { header: 'Fully paid', key: 'fullyPaid' },
      ], enrolmentsReport(db, q.from, q.to));
      break;
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
