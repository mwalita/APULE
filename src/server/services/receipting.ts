/** Receipt book and student statements of account. */
import { z } from 'zod';
import type { AuthUser } from '../auth.ts';
import { getSetting, tx, type DB } from '../db/db.ts';
import { HttpError, voidTransaction } from './ledger.ts';
import { paged } from './table.ts';
import { enrolmentEvents } from './history.ts';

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
  /** what kind of line it is, so documents can style reversals, cancellations and adjustments */
  type: 'FEE' | 'ADJUSTMENT' | 'PAYMENT' | 'DISCOUNT' | 'REFUND' | 'REVERSAL' | 'CANCELLATION' | 'REINSTATEMENT';
}

export interface StatementAccount {
  enrolmentId: number;
  courseName: string;
  status: string;
  enrolDate: string | null;
  completedAt: string | null;
  legacy: boolean;
  lines: StatementLine[];
  rtd: { date: string | null; ref: string | null; amount: number; reversed: boolean }[];
  totals: {
    /** sum of the Charged column */
    debits: number;
    /** sum of the Paid / credited column */
    credits: number;
    /** net figures (after reversals) */
    fees: number;
    paid: number;
    discounts: number;
    refunds: number;
    writtenOff: number;
    balance: number;
    rtd: number;
  };
  reversals: number;
  adjustments: number;
  cancellation: { date: string; reason: string | null; by: string | null } | null;
}

export interface Statement {
  generatedAt: string;
  generatedBy: string;
  school: { name: string; address: string; phone: string };
  student: { id: number; fullName: string; phone: string | null; trn: string | null };
  accounts: StatementAccount[];
  balance: number;
}

const KIND_WORD: Record<string, string> = { PAYMENT: 'payment', DISCOUNT: 'discount', REFUND: 'refund', RTD_FEE: 'RTD fee' };

/**
 * Statement of account for a student. Each course is charged its fee, then every later change is shown as its own line:
 * fee adjustments, payments, discounts and refunds, reversals of any of those (on the day they were reversed, so the
 * original and the reversal cancel out), and a cancellation, which writes off whatever was still owed (reinstating the
 * course charges it again). Running balance up to today. RTD fees are listed separately because they are passed on
 * to the Road Traffic Directorate.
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
    const events = enrolmentEvents(db, e.id);
    const feeChanges = events.filter((x) => x.type === 'ADJUSTMENT');
    const originalFee = feeChanges.length ? feeChanges[0]!.feeFrom! : e.agreed_fee;

    // sort key: date, then when it was recorded; undated old-ledger entries come straight after the fee
    type Entry = { date: string | null; ts: string; type: StatementLine['type']; description: string; ref: string | null; debit: number; credit: number };
    const entries: Entry[] = [];
    for (const c of feeChanges) {
      const up = c.feeTo! > c.feeFrom!;
      entries.push({
        date: c.date,
        ts: c.at,
        type: 'ADJUSTMENT',
        description: `Adjustment: ${c.title.toLowerCase()}${c.reason ? ` - ${c.reason}` : ''}`,
        ref: null,
        debit: up ? c.feeTo! - c.feeFrom! : 0,
        credit: up ? 0 : c.feeFrom! - c.feeTo!,
      });
    }
    for (const x of events.filter((x) => x.type === 'CANCELLED' || x.type === 'REINSTATED')) {
      // amounts are worked out below from the running balance at that point
      entries.push({
        date: x.date,
        ts: x.at,
        type: x.type === 'CANCELLED' ? 'CANCELLATION' : 'REINSTATEMENT',
        description: x.type === 'CANCELLED' ? `Course cancelled${x.reason ? ` - ${x.reason}` : ''}` : `Course reinstated${x.reason ? ` - ${x.reason}` : ''}`,
        ref: null,
        debit: 0,
        credit: 0,
      });
    }
    const txns = db.prepare('SELECT * FROM transactions WHERE enrolment_id = ? ORDER BY id').all(e.id) as any[];
    const rtd: StatementAccount['rtd'] = [];
    let reversals = 0;
    for (const t of txns) {
      const ref = t.receipt_no ? `Rcpt ${t.receipt_no}` : null;
      if (t.kind === 'RTD_FEE') {
        rtd.push({ date: t.txn_date, ref, amount: t.amount, reversed: !!t.voided });
        if (t.voided) reversals++;
        continue;
      }
      const legacyNote = t.legacy ? ' (old ledger)' : '';
      const base = { date: t.txn_date, ts: t.created_at, ref };
      const isCredit = t.kind !== 'REFUND';
      if (t.kind === 'PAYMENT') entries.push({ ...base, type: 'PAYMENT', description: `Payment${t.method ? ` - ${t.method.toLowerCase()}` : ''}${legacyNote}`, debit: 0, credit: t.amount });
      else if (t.kind === 'DISCOUNT') entries.push({ ...base, type: 'DISCOUNT', description: `Discount${t.note ? ` (${t.note})` : ''}${legacyNote}`, debit: 0, credit: t.amount });
      else entries.push({ ...base, type: 'REFUND', description: `Refund paid to student${legacyNote}`, debit: t.amount, credit: 0 });
      if (t.voided) {
        reversals++;
        const at: string = t.voided_at ?? t.created_at;
        const on = at.slice(0, 10);
        entries.push({
          date: !t.txn_date || on >= t.txn_date ? on : t.txn_date,
          ts: at,
          type: 'REVERSAL',
          description: `Reversal of ${KIND_WORD[t.kind]}${t.receipt_no ? ` (receipt ${t.receipt_no})` : ''}${t.void_reason ? ` - ${t.void_reason}` : ''}`,
          ref,
          debit: isCredit ? t.amount : 0,
          credit: isCredit ? 0 : t.amount,
        });
      }
    }
    entries.sort((a, b) => {
      const da = a.date ?? '', dbb = b.date ?? '';
      if (da !== dbb) return da < dbb ? -1 : 1;
      return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0;
    });
    entries.unshift({ date: e.enrol_date, ts: '', type: 'FEE', description: `Course fee - ${e.course_name}`, ref: null, debit: originalFee, credit: 0 });

    let bal = 0;
    let lastWriteOff = 0;
    let cancellation: StatementAccount['cancellation'] = null;
    const lines: StatementLine[] = entries.map((x) => {
      if (x.type === 'CANCELLATION') {
        lastWriteOff = Math.max(0, bal);
        x.credit = lastWriteOff;
        if (lastWriteOff) x.description = x.description.replace('Course cancelled', 'Course cancelled - balance written off');
      } else if (x.type === 'REINSTATEMENT') {
        x.debit = lastWriteOff;
        if (lastWriteOff) x.description = x.description.replace('Course reinstated', 'Course reinstated - written-off balance charged again');
        lastWriteOff = 0;
      }
      bal += x.debit - x.credit;
      return { date: x.date, description: x.description, ref: x.ref, debit: x.debit, credit: x.credit, balance: bal, type: x.type };
    });
    if (e.status === 'CANCELLED') {
      const c = [...events].reverse().find((x) => x.type === 'CANCELLED');
      cancellation = c ? { date: c.date, reason: c.reason, by: c.by } : { date: '', reason: null, by: null };
    }
    const net = (types: StatementLine['type'][], side: 'debit' | 'credit') => lines.filter((l) => types.includes(l.type)).reduce((a, l) => a + l[side], 0);
    const reversedOf = (kind: string) => txns.filter((t) => t.voided && t.kind === kind).reduce((a, t) => a + t.amount, 0);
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
        debits: lines.reduce((a, l) => a + l.debit, 0),
        credits: lines.reduce((a, l) => a + l.credit, 0),
        fees: net(['FEE', 'ADJUSTMENT'], 'debit') - net(['ADJUSTMENT'], 'credit'),
        paid: net(['PAYMENT'], 'credit') - reversedOf('PAYMENT'),
        discounts: net(['DISCOUNT'], 'credit') - reversedOf('DISCOUNT'),
        refunds: net(['REFUND'], 'debit') - reversedOf('REFUND'),
        writtenOff: net(['CANCELLATION'], 'credit') - net(['REINSTATEMENT'], 'debit'),
        balance: bal,
        rtd: rtd.filter((r) => !r.reversed).reduce((a, r) => a + r.amount, 0),
      },
      reversals,
      adjustments: feeChanges.length,
      cancellation,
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
