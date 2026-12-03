import { z } from 'zod';
import type { DB } from '../db/db.ts';
import { enrolmentsReport, takings } from './reports.ts';

export const WeeklyQuery = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing `iso`. */
export function weekStart(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  return addDays(iso, -((d.getUTCDay() + 6) % 7));
}

const STALE_DAYS = 30;

/**
 * Everything that moved in one week (Monday-Sunday), plus the things that need someone's attention.
 * Imported old-ledger entries have no dates, so they only appear in the "as at today" figures.
 */
export function weeklyReport(db: DB, fromInput: string, generatedBy: string) {
  const from = weekStart(fromInput);
  const to = addDays(from, 6);
  const range = [from, to] as const;
  const one = <T>(sql: string, ...p: (string | number)[]) => db.prepare(sql).get(...p) as T;

  const t = takings(db, from, to, 'day');
  const byDay = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(from, i);
    return t.rows.find((r) => r.period === day) ?? { period: day, payments: 0, rtdFees: 0, refunds: 0, discounts: 0, cashIn: 0, count: 0 };
  });

  const transactions = db
    .prepare(
      `SELECT t.id, t.txn_date AS date, t.receipt_no AS receiptNo, s.id AS studentId, s.full_name AS studentName,
              c.name AS courseName, t.kind, t.amount, t.method, t.voided, t.void_reason AS voidReason,
              u.full_name AS userName
       FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id JOIN students s ON s.id = e.student_id
       JOIN course_types c ON c.id = e.course_type_id LEFT JOIN users u ON u.id = t.created_by
       WHERE t.legacy = 0 AND t.txn_date BETWEEN ? AND ?
       ORDER BY t.txn_date, t.receipt_no, t.id`,
    )
    .all(...range) as any[];

  // Students brought in from the old Excel ledger are not new sign-ups.
  const newStudents = one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM students s WHERE date(s.created_at) BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.student_id = s.id AND e.legacy_row IS NOT NULL)`,
    ...range,
  ).n;
  const enrolments = enrolmentsReport(db, from, to) as { courseName: string; enrolments: number; fees: number; fullyPaid: number }[];

  // ---------------------------------------------------------------- issues
  const voided = db
    .prepare(
      `SELECT a.at, u.full_name AS byUser, t.id, t.kind, t.amount, t.receipt_no AS receiptNo, t.void_reason AS reason,
              s.full_name AS studentName
       FROM audit_log a JOIN transactions t ON t.id = a.entity_id
       JOIN enrolments e ON e.id = t.enrolment_id JOIN students s ON s.id = e.student_id
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.action = 'void' AND a.entity = 'transaction' AND date(a.at) BETWEEN ? AND ? ORDER BY a.at`,
    )
    .all(...range);

  const refunds = transactions.filter((x) => x.kind === 'REFUND' && !x.voided);
  const discounts = transactions.filter((x) => x.kind === 'DISCOUNT' && !x.voided);

  const feeOverrides = db
    .prepare(
      `SELECT * FROM (
         SELECT e.id, e.enrol_date AS enrolDate, s.id AS studentId, s.full_name AS studentName, c.name AS courseName,
                e.agreed_fee AS agreedFee, e.notes, u.full_name AS byUser,
                COALESCE(
                  (SELECT p.amount FROM price_list p WHERE p.course_type_id = e.course_type_id AND p.effective_from <= e.enrol_date
                    ORDER BY p.effective_from DESC, p.id DESC LIMIT 1),
                  -- back-dated enrolment before the first recorded price: compare with the earliest price
                  (SELECT p.amount FROM price_list p WHERE p.course_type_id = e.course_type_id
                    ORDER BY p.effective_from, p.id LIMIT 1)) AS listPrice
         FROM enrolments e JOIN students s ON s.id = e.student_id JOIN course_types c ON c.id = e.course_type_id
         LEFT JOIN users u ON u.id = e.created_by
         WHERE e.legacy_row IS NULL AND e.enrol_date BETWEEN ? AND ?)
       WHERE listPrice IS NOT NULL AND agreedFee <> listPrice ORDER BY enrolDate`,
    )
    .all(...range);

  const enrolmentChanges = (
    db
      .prepare(
        `SELECT a.at, a.before_json, a.after_json, u.full_name AS byUser, s.full_name AS studentName, c.name AS courseName
         FROM audit_log a JOIN enrolments e ON e.id = a.entity_id JOIN students s ON s.id = e.student_id
         JOIN course_types c ON c.id = e.course_type_id LEFT JOIN users u ON u.id = a.user_id
         WHERE a.entity = 'enrolment' AND a.action = 'update' AND date(a.at) BETWEEN ? AND ? ORDER BY a.at`,
      )
      .all(...range) as any[]
  ).map((r) => ({ ...r, before: JSON.parse(r.before_json ?? '{}'), after: JSON.parse(r.after_json ?? '{}') }));

  const feeChanges = enrolmentChanges
    .filter((r) => r.after.agreedFee !== undefined && r.after.agreedFee !== r.before.agreed_fee)
    .map((r) => ({
      at: r.at as string,
      byUser: r.byUser as string,
      studentName: r.studentName as string,
      courseName: r.courseName as string,
      from: r.before.agreed_fee as number,
      to: r.after.agreedFee as number,
      reason: (r.after.feeReason ?? '') as string,
    }));
  const cancellations = enrolmentChanges
    .filter((r) => r.after.status === 'CANCELLED' && r.before.status !== 'CANCELLED')
    .map((r) => ({ at: r.at as string, byUser: r.byUser as string, studentName: r.studentName as string, courseName: r.courseName as string, fee: r.before.agreed_fee as number }));

  const priceChanges = db
    .prepare(
      `SELECT p.effective_from AS effectiveFrom, p.amount, c.name AS courseName, u.full_name AS byUser, p.created_at AS at,
              (SELECT p2.amount FROM price_list p2 WHERE p2.course_type_id = p.course_type_id AND p2.id < p.id
                ORDER BY p2.effective_from DESC, p2.id DESC LIMIT 1) AS previous
       FROM price_list p JOIN course_types c ON c.id = p.course_type_id LEFT JOIN users u ON u.id = p.created_by
       WHERE (p.label IS NULL OR (p.label NOT LIKE 'Old price list%' AND p.label NOT LIKE 'Latest fee in old ledger%'))
         AND date(p.created_at) BETWEEN ? AND ? ORDER BY p.created_at`,
    )
    .all(...range);

  const overpaidThisWeek = db
    .prepare(
      `SELECT s.id AS studentId, s.full_name AS studentName, SUM(b.balance) AS balance
       FROM students s JOIN enrolment_balances b ON b.student_id = s.id AND b.status <> 'CANCELLED'
       WHERE EXISTS (SELECT 1 FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id
                     WHERE e.student_id = s.id AND t.legacy = 0 AND t.txn_date BETWEEN ? AND ?)
       GROUP BY s.id HAVING SUM(b.balance) < 0 ORDER BY balance`,
    )
    .all(...range);

  // Students who owe money and have not paid anything for a while (only where dates are known).
  const debtors = db
    .prepare(
      `SELECT s.id AS studentId, s.full_name AS studentName, s.phone, SUM(b.balance) AS balance,
              (SELECT MAX(t.txn_date) FROM transactions t JOIN enrolments e2 ON e2.id = t.enrolment_id
                WHERE e2.student_id = s.id AND t.voided = 0 AND t.txn_date IS NOT NULL) AS lastPayment,
              (SELECT MAX(e3.enrol_date) FROM enrolments e3 WHERE e3.student_id = s.id) AS lastEnrolment
       FROM students s JOIN enrolment_balances b ON b.student_id = s.id AND b.status <> 'CANCELLED'
       GROUP BY s.id HAVING SUM(b.balance) > 0`,
    )
    .all() as { studentId: number; studentName: string; phone: string | null; balance: number; lastPayment: string | null; lastEnrolment: string | null }[];
  const staleCutoff = addDays(to, -STALE_DAYS);
  const stale = debtors
    .filter((d) => d.lastPayment || d.lastEnrolment)
    .map((d) => ({ ...d, lastActivity: [d.lastPayment, d.lastEnrolment].filter((x): x is string => !!x).sort().pop()! }))
    .filter((d) => d.lastActivity < staleCutoff)
    .sort((a, b) => b.balance - a.balance);
  const undated = debtors.filter((d) => !d.lastPayment && !d.lastEnrolment);

  const setting = (k: string) => one<{ value: string } | undefined>(`SELECT value FROM settings WHERE key = ?`, k)?.value ?? '';
  const lastBackupAt = Number(setting('last_backup_at') || 0) || null;
  const backupWarning = !lastBackupAt
    ? 'No backup has been made yet.'
    : Date.now() - lastBackupAt > 2 * 86_400_000
      ? `The last backup is more than 2 days old (${new Date(lastBackupAt).toISOString().slice(0, 10)}). Check that the APULE Server is running every day.`
      : null;

  return {
    period: { from, to },
    generatedAt: new Date().toISOString(),
    generatedBy,
    school: { name: setting('school_name') || 'APULE Driving School', address: setting('school_address'), phone: setting('school_phone') },
    summary: {
      ...t.totals,
      receipts: new Set(transactions.filter((x) => !x.voided && x.receiptNo).map((x) => x.receiptNo)).size,
      newStudents,
      newEnrolments: enrolments.reduce((a, r) => a + r.enrolments, 0),
      newEnrolmentFees: enrolments.reduce((a, r) => a + r.fees, 0),
      outstandingTotal: debtors.reduce((a, d) => a + d.balance, 0),
      studentsOwing: debtors.length,
    },
    byDay,
    byUser: t.byUser,
    byMethod: t.byMethod as { method: string; cashIn: number }[],
    enrolments,
    transactions,
    issues: {
      voided,
      refunds,
      discounts,
      feeOverrides,
      feeChanges,
      cancellations,
      priceChanges,
      overpaidThisWeek,
      staleDebtors: { days: STALE_DAYS, count: stale.length, total: stale.reduce((a, d) => a + d.balance, 0), top: stale.slice(0, 25) },
      undatedDebtors: { count: undated.length, total: undated.reduce((a, d) => a + d.balance, 0) },
      backupWarning,
    },
  };
}

export type WeeklyReport = ReturnType<typeof weeklyReport>;
