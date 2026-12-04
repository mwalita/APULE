/** Figures and lists for the Dashboard (home page). */
import type { DB } from '../db/db.ts';
import { findLatePayers } from './notifications.ts';

const CLASS_NAME: Record<string, string> = {
  A1: 'A1 motorcycle',
  B: 'B car',
  C1: 'C1 truck',
  ASSESSMENT: 'Assessment',
  HIGHWAY_CODE: 'Highway Code',
  INSTRUCTORS: 'Instructors',
  KABAZA: 'Kabaza Programme',
  OTHER: 'Other',
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

function cashIn(db: DB, from: string, to: string): { cashIn: number; receipts: number } {
  return db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN kind IN ('PAYMENT','RTD_FEE') THEN amount WHEN kind = 'REFUND' THEN -amount END), 0) AS cashIn,
              COUNT(DISTINCT receipt_no) AS receipts
       FROM transactions WHERE voided = 0 AND legacy = 0 AND txn_date BETWEEN ? AND ?`,
    )
    .get(from, to) as { cashIn: number; receipts: number };
}

/** Percentage change, or null when there is nothing to compare with. */
const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

export function dashboard(db: DB) {
  const now = new Date();
  const today = iso(now);
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const yesterday = iso(y);
  const monthStart = today.slice(0, 8) + '01';
  // Same span of days last month, e.g. 1-12 Nov vs 1-12 Dec.
  const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthStart = iso(new Date(Date.UTC(lm.getFullYear(), lm.getMonth(), 1)));
  const lastMonthSameDay = iso(new Date(Date.UTC(lm.getFullYear(), lm.getMonth(), Math.min(now.getDate(), new Date(lm.getFullYear(), lm.getMonth() + 1, 0).getDate()))));

  const t = cashIn(db, today, today);
  const yd = cashIn(db, yesterday, yesterday);
  const m = cashIn(db, monthStart, today);
  const lmv = cashIn(db, lastMonthStart, lastMonthSameDay);

  const newStudents = (from: string, to: string) =>
    (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM students s WHERE date(s.created_at) BETWEEN ? AND ?
             AND NOT EXISTS (SELECT 1 FROM enrolments e WHERE e.student_id = s.id AND e.legacy_row IS NOT NULL)`,
        )
        .get(from, to) as { n: number }
    ).n;

  const owing = db
    .prepare(
      `SELECT COUNT(*) AS count, COALESCE(SUM(bal), 0) AS total FROM (
         SELECT SUM(balance) AS bal FROM enrolment_balances WHERE status <> 'CANCELLED' GROUP BY student_id HAVING SUM(balance) > 0)`,
    )
    .get() as { count: number; total: number };
  const late = findLatePayers(db);

  // Recent movements recorded in APULE (payments, discounts, RTD, refunds), newest first.
  const recentMoney = db
    .prepare(
      `SELECT t.id, t.kind, t.amount, t.receipt_no AS receiptNo, t.created_at AS at, t.voided,
              s.id AS studentId, s.full_name AS studentName, c.name AS courseName, u.full_name AS byUser
       FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id JOIN students s ON s.id = e.student_id
       JOIN course_types c ON c.id = e.course_type_id LEFT JOIN users u ON u.id = t.created_by
       WHERE t.legacy = 0 ORDER BY t.id DESC LIMIT 12`,
    )
    .all();
  const recentEnrolments = db
    .prepare(
      `SELECT e.id, e.created_at AS at, e.agreed_fee AS fee, s.id AS studentId, s.full_name AS studentName, c.name AS courseName, u.full_name AS byUser
       FROM enrolments e JOIN students s ON s.id = e.student_id JOIN course_types c ON c.id = e.course_type_id
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.legacy_row IS NULL ORDER BY e.id DESC LIMIT 8`,
    )
    .all();

  // Prices that came from the old ledger import and have not been confirmed by an administrator yet.
  const pricesToReview = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM course_types c WHERE c.active = 1 AND (
           SELECT p.label FROM price_list p WHERE p.course_type_id = c.id AND p.effective_from <= date('now')
           ORDER BY p.effective_from DESC, p.id DESC LIMIT 1) LIKE '%please review%'`,
      )
      .get() as { n: number }
  ).n;

  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - 6 + i);
    const day = iso(d);
    const r = db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN kind = 'PAYMENT' THEN amount WHEN kind = 'REFUND' THEN -amount END), 0) AS payments,
                COALESCE(SUM(CASE WHEN kind = 'RTD_FEE' THEN amount END), 0) AS rtdFees
         FROM transactions WHERE voided = 0 AND legacy = 0 AND txn_date = ?`,
      )
      .get(day) as { payments: number; rtdFees: number };
    return { day, ...r };
  });

  // Breakdowns for the pie / bar cards
  const monthByKind = db
    .prepare(
      `SELECT kind, COALESCE(SUM(amount), 0) AS amount FROM transactions
       WHERE voided = 0 AND legacy = 0 AND txn_date BETWEEN ? AND ? GROUP BY kind`,
    )
    .all(monthStart, today) as { kind: string; amount: number }[];
  const owedByClass = db
    .prepare(
      `SELECT c.licence_class AS cls, COALESCE(SUM(b.balance), 0) AS amount, COUNT(DISTINCT b.student_id) AS students
       FROM enrolment_balances b JOIN enrolments e ON e.id = b.enrolment_id JOIN course_types c ON c.id = e.course_type_id
       WHERE b.status <> 'CANCELLED' AND b.balance > 0 GROUP BY c.licence_class ORDER BY amount DESC`,
    )
    .all() as { cls: string; amount: number; students: number }[];
  const enrolByClass = db
    .prepare(
      `SELECT c.licence_class AS cls, COUNT(*) AS count FROM enrolments e JOIN course_types c ON c.id = e.course_type_id
       WHERE e.legacy_row IS NULL AND date(e.created_at) BETWEEN ? AND ? GROUP BY c.licence_class ORDER BY count DESC`,
    )
    .all(monthStart, today) as { cls: string; count: number }[];
  const coursesByStatus = db.prepare('SELECT status, COUNT(*) AS count FROM enrolments GROUP BY status').all() as { status: string; count: number }[];

  return {
    monthByKind,
    owedByClass: owedByClass.map((r) => ({ label: CLASS_NAME[r.cls] ?? r.cls, amount: r.amount, students: r.students })),
    enrolByClass: enrolByClass.map((r) => ({ label: CLASS_NAME[r.cls] ?? r.cls, count: r.count })),
    coursesByStatus,
    today: { ...t, change: change(t.cashIn, yd.cashIn), yesterday: yd.cashIn },
    month: { ...m, change: change(m.cashIn, lmv.cashIn), lastMonthSamePeriod: lmv.cashIn },
    newStudents: { month: newStudents(monthStart, today), lastMonth: newStudents(lastMonthStart, lastMonthSameDay) },
    owing,
    late: { count: late.late.length, total: late.total, days: late.days },
    pricesToReview,
    week,
    recentMoney,
    recentEnrolments,
  };
}
