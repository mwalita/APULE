import { audit, tx, type DB } from '../db/db.ts';
import { HttpError } from './ledger.ts';

/**
 * Removing students, courses, prices and users.
 * Money already received is never made to disappear: anything that would leave a gap in the receipt book
 * or in the activity log is refused (students) or kept for history (users).
 */

interface Actor {
  id: number;
}

export interface StudentRemovalCheck {
  canDelete: boolean;
  receipts: number;
  enrolments: number;
  payments: number;
  reason?: string;
}

export function studentRemovalCheck(db: DB, id: number): StudentRemovalCheck {
  const s = db.prepare('SELECT full_name FROM students WHERE id = ?').get(id) as { full_name: string } | undefined;
  if (!s) throw new HttpError(404, 'Student not found');
  const n = (sql: string) => (db.prepare(sql).get(id) as { n: number }).n;
  const receipts = n('SELECT COUNT(*) AS n FROM receipts WHERE student_id = ?');
  const enrolments = n('SELECT COUNT(*) AS n FROM enrolments WHERE student_id = ?');
  const payments = n('SELECT COUNT(*) AS n FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id WHERE e.student_id = ?');
  return receipts
    ? {
        canDelete: false,
        receipts,
        enrolments,
        payments,
        reason:
          `${s.full_name} has ${receipts} receipt${receipts === 1 ? '' : 's'} in the receipt book, and receipts can never be removed. ` +
          'If they are not continuing, cancel their courses instead so they no longer show as owing.',
      }
    : { canDelete: true, receipts, enrolments, payments };
}

/** Permanently deletes a student with their courses and (imported) payments. A full copy goes into the activity log. */
export function deleteStudent(db: DB, actor: Actor, id: number, reason: string): void {
  tx(db, () => {
    const check = studentRemovalCheck(db, id);
    if (!check.canDelete) throw new HttpError(409, check.reason!);
    const student = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
    const enrolments = db.prepare('SELECT * FROM enrolments WHERE student_id = ?').all(id);
    const transactions = db
      .prepare('SELECT t.* FROM transactions t JOIN enrolments e ON e.id = t.enrolment_id WHERE e.student_id = ?')
      .all(id);
    db.prepare('DELETE FROM payment_reminders WHERE student_id = ?').run(id);
    db.prepare('DELETE FROM demand_notices WHERE student_id = ?').run(id);
    db.prepare('DELETE FROM transactions WHERE enrolment_id IN (SELECT id FROM enrolments WHERE student_id = ?)').run(id);
    db.prepare('DELETE FROM enrolments WHERE student_id = ?').run(id);
    db.prepare('DELETE FROM students WHERE id = ?').run(id);
    audit(db, actor.id, 'delete', 'student', id, { student, enrolments, transactions }, { reason });
  });
}

/** A course can only be deleted while nobody has ever enrolled on it; otherwise it is switched off ("Stop offering"). */
export function deleteCourse(db: DB, actor: Actor, id: number): void {
  tx(db, () => {
    const course = db.prepare('SELECT * FROM course_types WHERE id = ?').get(id) as { name: string } | undefined;
    if (!course) throw new HttpError(404, 'Course not found');
    const used = (db.prepare('SELECT COUNT(*) AS n FROM enrolments WHERE course_type_id = ?').get(id) as { n: number }).n;
    if (used) {
      throw new HttpError(
        409,
        `${course.name} is on ${used} student record${used === 1 ? '' : 's'}, so it can't be deleted. Use "Stop offering" to hide it from new enrolments instead.`,
      );
    }
    const prices = db.prepare('SELECT * FROM price_list WHERE course_type_id = ?').all(id);
    db.prepare('DELETE FROM price_list WHERE course_type_id = ?').run(id);
    db.prepare('DELETE FROM course_types WHERE id = ?').run(id);
    audit(db, actor.id, 'delete', 'course', id, { course, prices });
  });
}

/** Deletes one entry from a course's price history. Fees already agreed with students are not affected. */
export function deletePrice(db: DB, actor: Actor, priceId: number): { courseTypeId: number } {
  return tx(db, () => {
    const p = db.prepare('SELECT * FROM price_list WHERE id = ?').get(priceId) as { course_type_id: number } | undefined;
    if (!p) throw new HttpError(404, 'Price not found');
    const left = (db.prepare('SELECT COUNT(*) AS n FROM price_list WHERE course_type_id = ?').get(p.course_type_id) as { n: number }).n;
    if (left <= 1) throw new HttpError(409, 'A course needs at least one price. Add the correct price first, or delete the whole course.');
    db.prepare('DELETE FROM price_list WHERE id = ?').run(priceId);
    audit(db, actor.id, 'delete', 'price', priceId, p);
    return { courseTypeId: p.course_type_id };
  });
}

/**
 * Removes a staff account. An account that never recorded anything is deleted outright; one that did is
 * kept (blocked and hidden from the list) so receipts and the activity log still show who did what.
 * The username is freed either way.
 */
export function removeUser(db: DB, actor: Actor, id: number): { deleted: boolean } {
  return tx(db, () => {
    if (id === actor.id) throw new HttpError(400, "You can't remove your own account. Ask another administrator.");
    const u = db.prepare('SELECT * FROM users WHERE id = ? AND removed_at IS NULL').get(id) as
      | { id: number; username: string; full_name: string; role: string; active: number }
      | undefined;
    if (!u) throw new HttpError(404, 'User not found');
    if (u.role === 'ADMIN' && u.active) {
      const admins = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND active = 1 AND removed_at IS NULL").get() as { n: number }).n;
      if (admins <= 1) throw new HttpError(400, 'There must always be at least one active administrator');
    }
    const before = { username: u.username, fullName: u.full_name, role: u.role };
    db.prepare('DELETE FROM notification_reads WHERE user_id = ?').run(id);
    let deleted = true;
    try {
      db.exec('SAVEPOINT remove_user');
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      db.exec('RELEASE remove_user');
    } catch (e) {
      db.exec('ROLLBACK TO remove_user');
      db.exec('RELEASE remove_user');
      if (!/FOREIGN KEY/i.test(String((e as Error).message))) throw e;
      // has recorded work: keep the name for history, block the login and free the username
      deleted = false;
      db.prepare("UPDATE users SET active = 0, removed_at = datetime('now'), username = username || '~removed~' || id WHERE id = ?").run(id);
    }
    audit(db, actor.id, 'delete', 'user', id, before, { keptForHistory: !deleted });
    return { deleted };
  });
}
