import type { CourseDTO } from '../../shared/api.ts';
import { courseKey, courseName, type LicenceClass } from '../../shared/courses.ts';
import type { DB } from '../db/db.ts';

interface CourseRow {
  id: number;
  key: string;
  licence_class: string;
  duration_days: number | null;
  name: string;
  active: number;
  current_price: number | null;
}

const CURRENT_PRICE_SQL = `(SELECT p.amount FROM price_list p
   WHERE p.course_type_id = c.id AND p.effective_from <= date('now')
   ORDER BY p.effective_from DESC, p.id DESC LIMIT 1)`;

function toDTO(r: CourseRow): CourseDTO {
  return {
    id: r.id,
    key: r.key,
    licenceClass: r.licence_class,
    durationDays: r.duration_days,
    name: r.name,
    active: !!r.active,
    currentPrice: r.current_price,
  };
}

export function listCourses(db: DB, includeInactive = false): CourseDTO[] {
  const rows = db
    .prepare(
      `SELECT c.*, ${CURRENT_PRICE_SQL} AS current_price FROM course_types c
       ${includeInactive ? '' : 'WHERE c.active = 1'}
       ORDER BY c.licence_class, c.duration_days`,
    )
    .all() as unknown as CourseRow[];
  return rows.map(toDTO);
}

export function getCourse(db: DB, id: number): CourseDTO | undefined {
  const r = db
    .prepare(`SELECT c.*, ${CURRENT_PRICE_SQL} AS current_price FROM course_types c WHERE c.id = ?`)
    .get(id) as CourseRow | undefined;
  return r && toDTO(r);
}

export function findCourseByKey(db: DB, key: string): { id: number } | undefined {
  return db.prepare('SELECT id FROM course_types WHERE key = ?').get(key) as { id: number } | undefined;
}

export function ensureCourse(
  db: DB,
  licenceClass: LicenceClass,
  durationDays: number | null,
  name?: string,
): number {
  const key = courseKey(licenceClass, durationDays);
  const existing = findCourseByKey(db, key);
  if (existing) return existing.id;
  const r = db
    .prepare('INSERT INTO course_types(key, licence_class, duration_days, name) VALUES (?, ?, ?, ?)')
    .run(key, licenceClass, durationDays, name ?? courseName(licenceClass, durationDays));
  return Number(r.lastInsertRowid);
}

export function addPrice(
  db: DB,
  courseTypeId: number,
  amount: number,
  effectiveFrom: string,
  label: string | null,
  userId: number | null,
): number {
  const r = db
    .prepare(
      'INSERT INTO price_list(course_type_id, amount, effective_from, label, created_by) VALUES (?, ?, ?, ?, ?)',
    )
    .run(courseTypeId, amount, effectiveFrom, label, userId);
  return Number(r.lastInsertRowid);
}

export function priceHistory(db: DB, courseTypeId: number) {
  return db
    .prepare(
      `SELECT id, amount, effective_from AS effectiveFrom, label, created_at AS createdAt
       FROM price_list WHERE course_type_id = ? ORDER BY effective_from DESC, id DESC`,
    )
    .all(courseTypeId);
}
