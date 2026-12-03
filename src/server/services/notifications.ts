import { z } from 'zod';
import type { Role } from '../../shared/api.ts';
import type { AuthUser } from '../auth.ts';
import { audit, getSetting, tx, type DB } from '../db/db.ts';

export const DEFAULT_LATE_DAYS = 30;

export const MessageBody = z.object({
  body: z.string().trim().min(1).max(1000),
  /** null/undefined = everyone */
  toUserId: z.number().int().positive().nullable().optional(),
});
export const MarkReadBody = z.object({ ids: z.array(z.number().int().positive()).max(500).optional(), all: z.boolean().optional() });
export const SnoozeBody = z.object({ days: z.number().int().min(1).max(90), note: z.string().trim().max(300).optional() });

export interface NotificationDTO {
  id: number;
  at: string;
  kind: 'MESSAGE' | 'ALERT';
  title: string;
  body: string | null;
  link: string | null;
  from: string | null;
  fromUserId: number | null;
  fromComputer: string | null;
  toUserId: number | null;
  toName: string | null;
  read: boolean;
  mine: boolean;
}

/**
 * Record a notification. The person who caused it never gets it as unread.
 * Alerts about money and fees go to administrators; messages go to everyone or one person.
 */
export function addNotification(
  db: DB,
  n: { kind: 'MESSAGE' | 'ALERT'; title: string; body?: string | null; link?: string | null; fromUserId: number | null; toUserId?: number | null; toRole?: Role | null; fromComputer?: string | null },
): number {
  const id = Number(
    db
      .prepare('INSERT INTO notifications(kind, title, body, link, from_user_id, to_user_id, to_role, from_computer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(n.kind, n.title, n.body ?? null, n.link ?? null, n.fromUserId, n.toUserId ?? null, n.toRole ?? null, n.fromComputer ?? null).lastInsertRowid,
  );
  if (n.fromUserId) db.prepare('INSERT OR IGNORE INTO notification_reads(notification_id, user_id) VALUES (?, ?)').run(id, n.fromUserId);
  return id;
}

// You see messages you sent, plus anything addressed to you (or everyone) and your role.
const VISIBLE = `((n.kind = 'MESSAGE' AND n.from_user_id = :uid) OR ((n.to_user_id IS NULL OR n.to_user_id = :uid) AND (n.to_role IS NULL OR n.to_role = :role)))`;

export function listNotifications(db: DB, user: AuthUser, limit = 50): { items: NotificationDTO[]; unread: number } {
  const p = { uid: user.id, role: user.role };
  const rows = db
    .prepare(
      `SELECT n.*, f.full_name AS from_name, t.full_name AS to_name,
              EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = :uid) AS is_read
       FROM notifications n LEFT JOIN users f ON f.id = n.from_user_id LEFT JOIN users t ON t.id = n.to_user_id
       WHERE ${VISIBLE} ORDER BY n.id DESC LIMIT :limit`,
    )
    .all({ ...p, limit }) as any[];
  const unread = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM notifications n WHERE ${VISIBLE}
           AND NOT EXISTS (SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = :uid)`,
      )
      .get(p) as { n: number }
  ).n;
  return {
    unread,
    items: rows.map((r) => ({
      id: r.id,
      at: r.created_at,
      kind: r.kind,
      title: r.title,
      body: r.body,
      link: r.link,
      from: r.from_name,
      fromUserId: r.from_user_id,
      fromComputer: r.from_computer,
      toUserId: r.to_user_id,
      toName: r.to_name,
      read: !!r.is_read,
      mine: r.from_user_id === user.id,
    })),
  };
}

export function markRead(db: DB, user: AuthUser, body: z.infer<typeof MarkReadBody>): void {
  tx(db, () => {
    const ins = db.prepare('INSERT OR IGNORE INTO notification_reads(notification_id, user_id) VALUES (?, ?)');
    if (body.all) {
      const ids = db.prepare(`SELECT n.id FROM notifications n WHERE ${VISIBLE}`).all({ uid: user.id, role: user.role }) as { id: number }[];
      for (const { id } of ids) ins.run(id, user.id);
    } else {
      for (const id of body.ids ?? []) ins.run(id, user.id);
    }
  });
}

export function sendMessage(db: DB, user: AuthUser, body: z.infer<typeof MessageBody>, computer: string | null): NotificationDTO {
  const toUserId = body.toUserId ?? null;
  let toName: string | null = null;
  if (toUserId) {
    const to = db.prepare('SELECT full_name FROM users WHERE id = ? AND active = 1').get(toUserId) as { full_name: string } | undefined;
    if (!to) throw Object.assign(new Error('That person does not exist or is disabled'), { statusCode: 400 });
    toName = to.full_name;
  }
  const id = addNotification(db, {
    kind: 'MESSAGE',
    title: toUserId ? `Message from ${user.fullName} to ${toName}` : `Message from ${user.fullName} to everyone`,
    body: body.body,
    fromUserId: user.id,
    toUserId,
    fromComputer: computer,
  });
  audit(db, user.id, 'create', 'message', id, undefined, { toUserId });
  return listNotifications(db, user, 1).items[0]!;
}

// ------------------------------------------------------------------ late-payment reminders

export interface LatePayer {
  studentId: number;
  studentName: string;
  phone: string | null;
  balance: number;
  lastPayment: string | null;
  lastEnrolment: string | null;
  lastActivity: string;
  daysSince: number;
  snoozedUntil: string | null;
  reminderNote: string | null;
}

export const lateAfterDays = (db: DB) => Number(getSetting(db, 'late_after_days') ?? DEFAULT_LATE_DAYS) || DEFAULT_LATE_DAYS;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Students who owe money and have had no payment (or new enrolment) for `days` days as of `asOf`.
 * Only students with known dates: imported old-ledger rows without dates are counted separately.
 */
export function findLatePayers(db: DB, opts: { asOf?: string; days?: number; includeSnoozed?: boolean } = {}) {
  const asOf = opts.asOf ?? isoDay(new Date());
  const days = opts.days ?? lateAfterDays(db);
  const rows = db
    .prepare(
      `SELECT s.id AS studentId, s.full_name AS studentName, s.phone, SUM(b.balance) AS balance,
              (SELECT MAX(t.txn_date) FROM transactions t JOIN enrolments e2 ON e2.id = t.enrolment_id
                WHERE e2.student_id = s.id AND t.voided = 0 AND t.txn_date IS NOT NULL) AS lastPayment,
              (SELECT MAX(e3.enrol_date) FROM enrolments e3 WHERE e3.student_id = s.id) AS lastEnrolment,
              r.snoozed_until AS snoozedUntil, r.note AS reminderNote
       FROM students s
       JOIN enrolment_balances b ON b.student_id = s.id AND b.status <> 'CANCELLED'
       LEFT JOIN payment_reminders r ON r.student_id = s.id
       GROUP BY s.id HAVING SUM(b.balance) > 0`,
    )
    .all() as Omit<LatePayer, 'lastActivity' | 'daysSince'>[];

  const undated = rows.filter((r) => !r.lastPayment && !r.lastEnrolment);
  const late = rows
    .filter((r) => r.lastPayment || r.lastEnrolment)
    .map((r) => {
      const lastActivity = [r.lastPayment, r.lastEnrolment].filter((x): x is string => !!x).sort().pop()!;
      return { ...r, lastActivity, daysSince: daysBetween(lastActivity, asOf) };
    })
    .filter((r) => r.daysSince >= days)
    .filter((r) => opts.includeSnoozed || !r.snoozedUntil || r.snoozedUntil <= asOf)
    .sort((a, b) => b.balance - a.balance);
  return {
    days,
    asOf,
    late,
    total: late.reduce((a, r) => a + r.balance, 0),
    undated: { count: undated.length, total: undated.reduce((a, r) => a + r.balance, 0) },
  };
}

export function snoozeReminder(db: DB, user: AuthUser, studentId: number, body: z.infer<typeof SnoozeBody>): void {
  const until = new Date();
  until.setDate(until.getDate() + body.days);
  tx(db, () => {
    if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(studentId)) throw Object.assign(new Error('Student not found'), { statusCode: 404 });
    db.prepare(
      `INSERT INTO payment_reminders(student_id, snoozed_until, note, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(student_id) DO UPDATE SET snoozed_until = excluded.snoozed_until, note = excluded.note,
         updated_by = excluded.updated_by, updated_at = datetime('now')`,
    ).run(studentId, isoDay(until), body.note ?? null, user.id);
    audit(db, user.id, 'snooze', 'payment_reminder', studentId, undefined, body);
  });
}
