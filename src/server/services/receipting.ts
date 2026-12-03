/** Receipt book and student statements of account. */
import { z } from 'zod';
import type { AuthUser } from '../auth.ts';
import { getSetting, tx, type DB } from '../db/db.ts';
import { HttpError, voidTransaction } from './ledger.ts';
import { paged } from './table.ts';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const ReceiptListQuery = z.object({
  q: z.string().trim().optional().default(''),
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export interface ReceiptListRow {
  receiptNo: number;
  issuedAt: string;
  date: string | null;
  studentId: number;
  studentName: string;
  items: string;
  total: number;
  method: string;
  issuedBy: string | null;
  status: 'OK' | 'VOID' | 'PART_VOID';
}

/** The receipt book: every receipt issued in the new system, newest first. */
/** The receipt book: every receipt issued in APULE, newest first, with column filters and paging. */
export function listReceipts(db: DB, q: z.infer<typeof ReceiptListQuery>, query: Record<string, unknown>): { total: number; sum: number; rows: ReceiptListRow[] } {
  const where: string[] = [];
  const p: (string | number)[] = [];
  if (q.q) {
    if (/^\d+$/.test(q.q)) {
      where.push('(r.receipt_no = ? OR s.full_name LIKE ?)');
      p.push(Number(q.q), `%${q.q}%`);
    } else {
      for (const w of q.q.split(/\s+/)) {
        where.push('s.full_name LIKE ?');
        p.push(`%${w}%`);
      }
    }
  }
  if (q.from) {
    where.push("date(r.issued_at, 'localtime') >= ?");
    p.push(q.from);
  }
  if (q.to) {
    where.push("date(r.issued_at, 'localtime') <= ?");
    p.push(q.to);
  }
  const inner = `
    SELECT r.receipt_no AS receiptNo, r.issued_at AS issuedAt, date(r.issued_at, 'localtime') AS issuedDate,
           r.student_id AS studentId, s.full_name AS studentName, r.total AS total, r.method AS method, u.full_name AS issuedBy,
           (SELECT MIN(t.txn_date) FROM transactions t WHERE t.receipt_no = r.receipt_no AND t.legacy = 0) AS date,
           (SELECT GROUP_CONCAT(CASE t.kind WHEN 'PAYMENT' THEN 'Payment' WHEN 'RTD_FEE' THEN 'RTD fee' WHEN 'DISCOUNT' THEN 'Discount' ELSE 'Refund' END
                                || ' - ' || c.name, '; ')
              FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id JOIN course_types c ON c.id = e.course_type_id
             WHERE t.receipt_no = r.receipt_no AND t.legacy = 0) AS items,
           CASE (SELECT COUNT(*) FROM transactions t WHERE t.receipt_no = r.receipt_no AND t.legacy = 0 AND t.voided = 1)
             WHEN 0 THEN 'OK'
             WHEN (SELECT COUNT(*) FROM transactions t WHERE t.receipt_no = r.receipt_no AND t.legacy = 0) THEN 'VOID'
             ELSE 'PART_VOID' END AS status
    FROM receipts r JOIN students s ON s.id = r.student_id LEFT JOIN users u ON u.id = r.issued_by
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
  const r = paged<ReceiptListRow>(
    db,
    inner,
    p,
    query,
    { receiptNo: 'number', issuedDate: 'date', studentName: 'text', items: 'text', method: 'enum', total: 'number', issuedBy: 'text', status: 'enum' },
    'receiptNo DESC',
    ['total'],
  );
  return { total: r.total, sum: r.sums.total ?? 0, rows: r.rows };
}

/** Cancel a whole receipt (every entry on it), keeping it in the book marked VOID. */
export function voidReceipt(db: DB, user: AuthUser, receiptNo: number, reason: string): number {
  return tx(db, () => {
    const r = db.prepare('SELECT student_id FROM receipts WHERE receipt_no = ?').get(receiptNo) as { student_id: number } | undefined;
    if (!r) throw new HttpError(404, 'Receipt not found');
    const open = db.prepare('SELECT id FROM transactions WHERE receipt_no = ? AND legacy = 0 AND voided = 0').all(receiptNo) as { id: number }[];
    if (!open.length) throw new HttpError(400, 'This receipt is already void');
    for (const t of open) voidTransaction(db, user, t.id, `Receipt ${receiptNo} voided: ${reason}`);
    return r.student_id;
  });
}

// ------------------------------------------------------------------ statement of account

export interface StatementLine {
  date: string | null;
  description: string;
  ref: string | null;
  debit: number;
  credit: number;
  balance: number;
}

export interface StatementAccount {
  enrolmentId: number;
  courseName: string;
  status: string;
  enrolDate: string | null;
  completedAt: string | null;
  legacy: boolean;
  lines: StatementLine[];
  rtd: { date: string | null; ref: string | null; amount: number }[];
  totals: { charged: number; paid: number; discounts: number; refunds: number; balance: number; rtd: number };
  voidedEntries: number;
}

export interface Statement {
  generatedAt: string;
  generatedBy: string;
  school: { name: string; address: string; phone: string };
  student: { id: number; fullName: string; phone: string | null; trn: string | null };
  accounts: StatementAccount[];
  balance: number;
}

/**
 * Statement of account for a student: each course is charged its fee (and any later fee change),
 * then credited with payments and discounts, with a running balance up to today or until the course was completed.
 * RTD fees are listed separately because they are paid on to the Road Traffic Directorate.
 */
export function studentStatement(db: DB, studentId: number, generatedBy: string, enrolmentId?: number): Statement {
  const s = db.prepare('SELECT id, full_name, phone, trn FROM students WHERE id = ?').get(studentId) as any;
  if (!s) throw new HttpError(404, 'Student not found');
  const enrols = db
    .prepare(
      `SELECT e.*, c.name AS course_name FROM enrolments e JOIN course_types c ON c.id = e.course_type_id
       WHERE e.student_id = ? ${enrolmentId ? 'AND e.id = ?' : ''} ORDER BY e.id`,
    )
    .all(...(enrolmentId ? [studentId, enrolmentId] : [studentId])) as any[];
  if (enrolmentId && !enrols.length) throw new HttpError(404, 'Course not found for this student');

  const accounts: StatementAccount[] = enrols.map((e) => {
    // Fee changes after enrolment, from the activity log, so the statement shows the original fee and each adjustment.
    const changes = (
      db
        .prepare(`SELECT at, before_json, after_json FROM audit_log WHERE entity = 'enrolment' AND action = 'update' AND entity_id = ? ORDER BY id`)
        .all(e.id) as any[]
    )
      .map((a) => ({ at: a.at as string, before: JSON.parse(a.before_json ?? '{}'), after: JSON.parse(a.after_json ?? '{}') }))
      .filter((a) => a.after.agreedFee !== undefined && a.after.agreedFee !== a.before.agreed_fee)
      .map((a) => ({ date: a.at.slice(0, 10), from: a.before.agreed_fee as number, to: a.after.agreedFee as number, reason: (a.after.feeReason ?? '') as string }));
    const originalFee = changes.length ? changes[0]!.from : e.agreed_fee;

    type Entry = { date: string | null; order: number; description: string; ref: string | null; debit: number; credit: number };
    const entries: Entry[] = [
      { date: e.enrol_date, order: 0, description: `Course fee - ${e.course_name}`, ref: null, debit: originalFee, credit: 0 },
      ...changes.map((c, i) => ({
        date: c.date,
        order: 1 + i,
        description: `Fee ${c.to > c.from ? 'increased' : 'reduced'}${c.reason ? ` (${c.reason})` : ''}`,
        ref: null,
        debit: Math.max(0, c.to - c.from),
        credit: Math.max(0, c.from - c.to),
      })),
    ];
    const txns = db.prepare('SELECT * FROM transactions WHERE enrolment_id = ? ORDER BY id').all(e.id) as any[];
    const rtd: StatementAccount['rtd'] = [];
    let voidedEntries = 0;
    for (const t of txns) {
      if (t.voided) {
        voidedEntries++;
        continue;
      }
      const ref = t.receipt_no ? `Rcpt ${t.receipt_no}` : null;
      const legacyNote = t.legacy ? ' (old ledger)' : '';
      const base = { date: t.txn_date, order: 1000 + t.id, ref };
      if (t.kind === 'PAYMENT') entries.push({ ...base, description: `Payment${t.method ? ` - ${t.method.toLowerCase()}` : ''}${legacyNote}`, debit: 0, credit: t.amount });
      else if (t.kind === 'DISCOUNT') entries.push({ ...base, description: `Discount${t.note ? ` (${t.note})` : ''}${legacyNote}`, debit: 0, credit: t.amount });
      else if (t.kind === 'REFUND') entries.push({ ...base, description: `Refund paid to student${legacyNote}`, debit: t.amount, credit: 0 });
      else rtd.push({ date: t.txn_date, ref, amount: t.amount });
    }
    // Dated entries in date order; entries without a date (old ledger) keep their recorded order after the fee.
    entries.sort((a, b) => {
      if (a.order === 0 || b.order === 0) return a.order - b.order;
      if (a.date && b.date && a.date !== b.date) return a.date < b.date ? -1 : 1;
      return a.order - b.order;
    });
    let bal = 0;
    const lines = entries.map((x) => {
      bal += x.debit - x.credit;
      return { date: x.date, description: x.description, ref: x.ref, debit: x.debit, credit: x.credit, balance: bal };
    });
    const sum = (k: 'debit' | 'credit', pred: (d: string) => boolean) => entries.filter((x) => pred(x.description)).reduce((a, x) => a + x[k], 0);
    return {
      enrolmentId: e.id,
      courseName: e.course_name,
      status: e.status,
      enrolDate: e.enrol_date,
      completedAt: e.completed_at,
      legacy: e.legacy_row !== null,
      lines,
      rtd,
      totals: {
        charged: entries.reduce((a, x) => a + (x.description.startsWith('Course fee') || x.description.startsWith('Fee ') ? x.debit - x.credit : 0), 0),
        paid: sum('credit', (d) => d.startsWith('Payment')),
        discounts: sum('credit', (d) => d.startsWith('Discount')),
        refunds: sum('debit', (d) => d.startsWith('Refund')),
        balance: bal,
        rtd: rtd.reduce((a, r) => a + r.amount, 0),
      },
      voidedEntries,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    generatedBy,
    school: {
      name: getSetting(db, 'school_name') || 'APULE Driving School',
      address: getSetting(db, 'school_address') ?? '',
      phone: getSetting(db, 'school_phone') ?? '',
    },
    student: { id: s.id, fullName: s.full_name, phone: s.phone, trn: s.trn },
    accounts,
    balance: accounts.filter((a) => a.status !== 'CANCELLED').reduce((x, a) => x + a.totals.balance, 0),
  };
}

// ------------------------------------------------------------------ chart data for the Reports overview

export function reportsOverview(db: DB) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const from = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  const rows = db
    .prepare(
      `SELECT substr(txn_date, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN kind = 'PAYMENT' THEN amount END), 0) AS payments,
              COALESCE(SUM(CASE WHEN kind = 'RTD_FEE' THEN amount END), 0) AS rtdFees,
              COALESCE(SUM(CASE WHEN kind = 'REFUND' THEN amount END), 0) AS refunds
       FROM transactions WHERE voided = 0 AND txn_date >= ? GROUP BY 1`,
    )
    .all(from) as { month: string; payments: number; rtdFees: number; refunds: number }[];
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const r = rows.find((x) => x.month === month) ?? { payments: 0, rtdFees: 0, refunds: 0 };
    return { month, payments: r.payments, rtdFees: r.rtdFees, refunds: r.refunds, cashIn: r.payments + r.rtdFees - r.refunds };
  });
  const byMethod = db
    .prepare(
      `SELECT COALESCE(method, 'Unknown') AS method,
              SUM(CASE WHEN kind IN ('PAYMENT','RTD_FEE') THEN amount WHEN kind = 'REFUND' THEN -amount ELSE 0 END) AS cashIn
       FROM transactions WHERE voided = 0 AND legacy = 0 AND txn_date >= ? GROUP BY 1 ORDER BY 2 DESC`,
    )
    .all(from);
  const outstandingByCourse = db
    .prepare(
      `SELECT c.name AS courseName, COUNT(*) AS students, SUM(b.balance) AS balance
       FROM enrolment_balances b JOIN enrolments e ON e.id = b.enrolment_id JOIN course_types c ON c.id = e.course_type_id
       WHERE b.status <> 'CANCELLED' AND b.balance > 0 GROUP BY c.id ORDER BY balance DESC`,
    )
    .all();
  const enrolmentsByCourse = db
    .prepare(
      `SELECT c.name AS courseName, COUNT(*) AS enrolments, SUM(e.agreed_fee) AS fees
       FROM enrolments e JOIN course_types c ON c.id = e.course_type_id
       WHERE e.status <> 'CANCELLED' AND e.enrol_date >= ? GROUP BY c.id ORDER BY enrolments DESC`,
    )
    .all(from);
  return { from, monthly, byMethod, outstandingByCourse, enrolmentsByCourse };
}
