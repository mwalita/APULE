/**
 * Demand notices: a formal printed letter asking a student who owes money to pay by a date.
 * Each notice is numbered and kept (with exactly what was printed) so it can be reprinted and followed up.
 * Repeat notices escalate: first notice, second notice, then final demand.
 */
import { z } from 'zod';
import type { AuthUser } from '../auth.ts';
import { audit, getSetting, tx, type DB } from '../db/db.ts';
import { HttpError } from './ledger.ts';
import { paged } from './table.ts';

export const DEFAULT_DEMAND_DAYS = 7;

export const BulkDemandBody = z.object({ studentIds: z.array(z.number().int().positive()).min(1).max(500) });

export interface DemandItem {
  courseName: string;
  enrolDate: string | null;
  fee: number;
  paid: number;
  balance: number;
}

export interface DemandNoticeDTO {
  id: number;
  noticeNo: string;
  issuedAt: string;
  issuedBy: string | null;
  level: number;
  /** "Demand notice", "Second demand notice" or "Final demand notice" */
  title: string;
  amount: number;
  dueDate: string;
  daysToPay: number;
  lastPayment: string | null;
  daysSincePayment: number | null;
  previous: { noticeNo: string; issuedAt: string; amount: number }[];
  items: DemandItem[];
  student: { id: number; fullName: string; phone: string | null; trn: string | null };
  school: { name: string; address: string; phone: string };
}

export const noticeNo = (id: number) => `DN-${String(id).padStart(6, '0')}`;
export const noticeTitle = (level: number) => (level <= 1 ? 'Demand notice' : level === 2 ? 'Second demand notice' : 'Final demand notice');

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function demandDays(db: DB): number {
  const n = Number(getSetting(db, 'demand_days'));
  return Number.isInteger(n) && n > 0 && n <= 90 ? n : DEFAULT_DEMAND_DAYS;
}

/** What the student owes now, per course still running or completed (cancelled courses are not demanded). */
function owing(db: DB, studentId: number) {
  const items = db
    .prepare(
      `SELECT c.name AS courseName, e.enrol_date AS enrolDate, e.agreed_fee AS fee, b.balance
       FROM enrolments e JOIN course_types c ON c.id = e.course_type_id JOIN enrolment_balances b ON b.enrolment_id = e.id
       WHERE e.student_id = ? AND e.status <> 'CANCELLED' AND b.balance > 0 ORDER BY e.id`,
    )
    .all(studentId) as { courseName: string; enrolDate: string | null; fee: number; balance: number }[];
  const lastPayment = (
    db
      .prepare(
        `SELECT MAX(t.txn_date) AS d FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id
         WHERE e.student_id = ? AND t.voided = 0 AND t.kind = 'PAYMENT' AND t.txn_date IS NOT NULL`,
      )
      .get(studentId) as { d: string | null }
  ).d;
  return { items: items.map((i) => ({ ...i, paid: i.fee - i.balance })), total: items.reduce((a, i) => a + i.balance, 0), lastPayment };
}

export function issueDemandNotice(db: DB, user: AuthUser, studentId: number): DemandNoticeDTO {
  const id = tx(db, () => {
    const s = db.prepare('SELECT id, full_name FROM students WHERE id = ?').get(studentId) as { id: number; full_name: string } | undefined;
    if (!s) throw new HttpError(404, 'Student not found');
    const o = owing(db, studentId);
    if (o.total <= 0) throw new HttpError(400, `${s.full_name} does not owe anything, so no demand notice is needed`);
    const level = (db.prepare('SELECT COUNT(*) AS n FROM demand_notices WHERE student_id = ?').get(studentId) as { n: number }).n + 1;
    const days = demandDays(db);
    const due = new Date();
    due.setDate(due.getDate() + days);
    const r = db
      .prepare('INSERT INTO demand_notices(student_id, issued_by, level, amount, due_date, details_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(studentId, user.id, level, o.total, isoDay(due), JSON.stringify({ items: o.items, lastPayment: o.lastPayment, daysToPay: days }));
    const id = Number(r.lastInsertRowid);
    // the late-payment reminder is dealt with until the due date
    db.prepare(
      `INSERT INTO payment_reminders(student_id, snoozed_until, note, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(student_id) DO UPDATE SET snoozed_until = excluded.snoozed_until, note = excluded.note,
         updated_by = excluded.updated_by, updated_at = datetime('now')`,
    ).run(studentId, isoDay(due), `${noticeTitle(level)} ${noticeNo(id)} issued, pay by ${isoDay(due)}`, user.id);
    audit(db, user.id, 'create', 'demand_notice', id, undefined, { studentId, level, amount: o.total, dueDate: isoDay(due) });
    return id;
  });
  return getDemandNotice(db, id);
}

export function getDemandNotice(db: DB, id: number): DemandNoticeDTO {
  const n = db
    .prepare(
      `SELECT d.*, u.full_name AS issued_by_name, s.full_name, s.phone, s.trn FROM demand_notices d
       JOIN students s ON s.id = d.student_id LEFT JOIN users u ON u.id = d.issued_by WHERE d.id = ?`,
    )
    .get(id) as any;
  if (!n) throw new HttpError(404, 'Demand notice not found');
  const details = JSON.parse(n.details_json) as { items: DemandItem[]; lastPayment: string | null; daysToPay: number };
  const issuedDay = n.issued_at.slice(0, 10);
  const previous = (
    db.prepare('SELECT id, issued_at, amount FROM demand_notices WHERE student_id = ? AND id < ? ORDER BY id').all(n.student_id, id) as any[]
  ).map((p) => ({ noticeNo: noticeNo(p.id), issuedAt: p.issued_at, amount: p.amount }));
  return {
    id: n.id,
    noticeNo: noticeNo(n.id),
    issuedAt: n.issued_at,
    issuedBy: n.issued_by_name,
    level: n.level,
    title: noticeTitle(n.level),
    amount: n.amount,
    dueDate: n.due_date,
    daysToPay: details.daysToPay,
    lastPayment: details.lastPayment,
    daysSincePayment: details.lastPayment ? Math.round((Date.parse(issuedDay) - Date.parse(details.lastPayment)) / 86_400_000) : null,
    previous,
    items: details.items,
    student: { id: n.student_id, fullName: n.full_name, phone: n.phone, trn: n.trn },
    school: {
      name: getSetting(db, 'school_name') || 'APULE Driving School',
      address: getSetting(db, 'school_address') ?? '',
      phone: getSetting(db, 'school_phone') ?? '',
    },
  };
}

/** Issue notices for several students at once (e.g. everyone on the late-payments list). Students who owe nothing are skipped. */
export function issueDemandNotices(db: DB, user: AuthUser, studentIds: number[]): { notices: DemandNoticeDTO[]; skipped: number } {
  const notices: DemandNoticeDTO[] = [];
  let skipped = 0;
  for (const id of [...new Set(studentIds)]) {
    try {
      notices.push(issueDemandNotice(db, user, id));
    } catch (e) {
      if (e instanceof HttpError && (e.status === 400 || e.status === 404)) skipped++;
      else throw e;
    }
  }
  return { notices, skipped };
}

export interface DemandRegisterRow {
  id: number;
  noticeNo: string;
  issuedDate: string;
  studentId: number;
  studentName: string;
  level: number;
  amount: number;
  dueDate: string;
  issuedBy: string | null;
  balanceNow: number;
  status: 'PAID' | 'OPEN' | 'OVERDUE';
}

/** The register of demand notices with what the student owes now: paid, still open, or past the due date. */
export function listDemandNotices(db: DB, query: Record<string, unknown>, studentId?: number) {
  const inner = `
    SELECT d.id, printf('DN-%06d', d.id) AS noticeNo, date(d.issued_at, 'localtime') AS issuedDate, d.student_id AS studentId,
           s.full_name AS studentName, d.level, d.amount, d.due_date AS dueDate, u.full_name AS issuedBy,
           COALESCE((SELECT SUM(b.balance) FROM enrolment_balances b WHERE b.student_id = d.student_id AND b.status <> 'CANCELLED'), 0) AS balanceNow,
           CASE WHEN COALESCE((SELECT SUM(b.balance) FROM enrolment_balances b WHERE b.student_id = d.student_id AND b.status <> 'CANCELLED'), 0) <= 0 THEN 'PAID'
                WHEN d.due_date < date('now', 'localtime') THEN 'OVERDUE' ELSE 'OPEN' END AS status
    FROM demand_notices d JOIN students s ON s.id = d.student_id LEFT JOIN users u ON u.id = d.issued_by
    ${studentId ? 'WHERE d.student_id = ?' : ''}`;
  return paged<DemandRegisterRow>(
    db,
    inner,
    studentId ? [studentId] : [],
    query,
    { noticeNo: 'text', issuedDate: 'date', studentName: 'text', level: 'number', amount: 'number', dueDate: 'date', issuedBy: 'text', balanceNow: 'number', status: 'enum' },
    'id DESC',
    ['amount'],
  );
}
